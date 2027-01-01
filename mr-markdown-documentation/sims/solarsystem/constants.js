// Physical constants, J2000 <-> IAU Galactic transforms, Planck blackbody color,
// and Float64 floating-origin projection math for 1:1 true-scale rendering.

export const AU_KM = 149597870.7;
export const LY_KM = 9460730472580.8;
export const C_KM_S = 299792.458;
export const SUN_RADIUS_KM = 695700.0;
export const EARTH_RADIUS_KM = 6371.0;
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;
export const OBLIQUITY_J2000 = 23.4392911 * DEG2RAD;
export const J2000_JD = 2451545.0;

// Maximum render distance in GPU units before angular-size-preserving far projection.
export const FAR_CLAMP_UNITS = 1e8;

// Convert JavaScript Date or Unix ms to Julian Date.
export function dateToJD(ms) {
  return ms / 86400000 + 2440587.5;
}

// Format a Julian Date as a clean UTC timestamp string.
export function jdToUtcString(jd) {
  const ms = (jd - 2440587.5) * 86400000;
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "J2000.0 UTC";
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi} UTC`;
}

// Convert ICRS/J2000 Equatorial (RA deg, Dec deg) to right-handed Three.js Ecliptic unit vector.
// Frame: +X = Vernal Equinox (lon 0), +Y = North Ecliptic Pole (lat +90), -Z = Ecliptic lon +90.
export function equatorialToEcliptic(raDeg, decDeg) {
  const ra = raDeg * DEG2RAD;
  const dec = decDeg * DEG2RAD;
  const cosD = Math.cos(dec);
  const eqX = cosD * Math.cos(ra);
  const eqY = cosD * Math.sin(ra);
  const eqZ = Math.sin(dec);

  const cosE = Math.cos(OBLIQUITY_J2000);
  const sinE = Math.sin(OBLIQUITY_J2000);
  const eclX = eqX;
  const eclY = eqY * cosE + eqZ * sinE;
  const eclZ = -eqY * sinE + eqZ * cosE;

  // Map standard ecliptic (eclX, eclY, eclZ) -> Three.js Y-up right-handed (X, Y, Z)
  return [eclX, eclZ, -eclY];
}

// Exact IAU 1958/J2000 Galactic -> Equatorial (ICRS) 3x3 matrix (Hipparcos Vol. 1, Eq 1.5.11).
// Columns are Galactic basis in Equatorial coordinates:
// gX = (l=0, b=0), gY = (l=90, b=0), gZ = (b=+90).
const GAL_TO_EQ = [
  [-0.0548755604, +0.4941094279, -0.8676661490],
  [-0.8734370902, -0.4448296300, -0.1980763734],
  [-0.4838350155, +0.7469822445, +0.4559837762],
];

// Convert IAU Galactic (l deg, b deg) to right-handed Three.js J2000 Ecliptic unit vector.
export function galacticLBToEcliptic(lDeg, bDeg) {
  const l = lDeg * DEG2RAD;
  const b = bDeg * DEG2RAD;
  const cosB = Math.cos(b);
  const gx = cosB * Math.cos(l);
  const gy = cosB * Math.sin(l);
  const gz = Math.sin(b);

  const eqX = GAL_TO_EQ[0][0] * gx + GAL_TO_EQ[0][1] * gy + GAL_TO_EQ[0][2] * gz;
  const eqY = GAL_TO_EQ[1][0] * gx + GAL_TO_EQ[1][1] * gy + GAL_TO_EQ[1][2] * gz;
  const eqZ = GAL_TO_EQ[2][0] * gx + GAL_TO_EQ[2][1] * gy + GAL_TO_EQ[2][2] * gz;

  const cosE = Math.cos(OBLIQUITY_J2000);
  const sinE = Math.sin(OBLIQUITY_J2000);
  const eclX = eqX;
  const eclY = eqY * cosE + eqZ * sinE;
  const eclZ = -eqY * sinE + eqZ * cosE;

  return [eclX, eclZ, -eclY];
}

// Build exact Three.js Quaternion aligning our local Galactic sphere (+X = l=0, +Y = b=+90, +Z = l=270)
// into our J2000 Ecliptic scene frame.
export function createGalacticToEclipticQuaternion(THREE) {
  const xAxis = galacticLBToEcliptic(0, 0);
  const yAxis = galacticLBToEcliptic(0, 90);
  const zAxis = galacticLBToEcliptic(270, 0);
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(xAxis[0], xAxis[1], xAxis[2]).normalize(),
    new THREE.Vector3(yAxis[0], yAxis[1], yAxis[2]).normalize(),
    new THREE.Vector3(zAxis[0], zAxis[1], zAxis[2]).normalize(),
  );
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

// Convert ecliptic longitude/latitude (rad) to Three.js J2000 Ecliptic unit vector.
export function eclipticLonLatToVec3(lonRad, latRad) {
  const c = Math.cos(latRad);
  return [c * Math.cos(lonRad), Math.sin(latRad), -c * Math.sin(lonRad)];
}

// Float64 3-vector arithmetic (zero GC allocation helpers).
export function v64Sub(a, b, out) {
  out[0] = a[0] - b[0];
  out[1] = a[1] - b[1];
  out[2] = a[2] - b[2];
  return out;
}

export function v64Add(a, b, out) {
  out[0] = a[0] + b[0];
  out[1] = a[1] + b[1];
  out[2] = a[2] + b[2];
  return out;
}

export function v64Len(v) {
  return Math.hypot(v[0], v[1], v[2]);
}

export function v64Dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

// Camera-relative floating-origin projection from Float64 km to Float32 render units.
// Preserves exact 1:1 geometry inside FAR_CLAMP_UNITS and exact angular diameter beyond.
export function projectToRender(
  targetPosKm,
  anchorPosKm,
  camOffsetKm,
  kmPerUnit,
  outPos,
) {
  const rx = (targetPosKm[0] - anchorPosKm[0]) - camOffsetKm[0];
  const ry = (targetPosKm[1] - anchorPosKm[1]) - camOffsetKm[1];
  const rz = (targetPosKm[2] - anchorPosKm[2]) - camOffsetKm[2];

  const inv = 1.0 / kmPerUnit;
  const ux = rx * inv;
  const uy = ry * inv;
  const uz = rz * inv;
  const distUnits = Math.hypot(ux, uy, uz);

  if (distUnits > FAR_CLAMP_UNITS) {
    const scale = FAR_CLAMP_UNITS / distUnits;
    outPos.set(ux * scale, uy * scale, uz * scale);
    return { distKm: Math.hypot(rx, ry, rz), distUnits, renderScale: scale * inv, clamped: true };
  }

  outPos.set(ux, uy, uz);
  return { distKm: Math.hypot(rx, ry, rz), distUnits, renderScale: inv, clamped: false };
}

// Compute dynamic kmPerUnit from current camera distance to focus target so the focused
// object stays around ~20-120 GPU units regardless of whether it is 20 meters or 100 light-years away.
export function computeKmPerUnit(camOffsetDistKm) {
  // Keep focused object comfortably in [1, 1000] render units.
  return Math.max(1e-5, Math.min(1e12, camOffsetDistKm * 0.015));
}

// Physically accurate Planckian blackbody color (2000K - 40000K) in linear sRGB [0..1].
// Fitted to CIE 1931 2-deg observer with D65 white point (Sun 5778K -> near-pure warm white).
export function kelvinToLinearRGB(tempK) {
  const T = Math.max(1800, Math.min(40000, tempK));
  let x, y;
  if (T <= 4000) {
    x = -0.2661239e9 / (T * T * T) - 0.2343589e6 / (T * T) + 0.8776956e3 / T + 0.179910;
  } else {
    x = -3.0258469e9 / (T * T * T) + 2.1070379e6 / (T * T) + 0.2226347e3 / T + 0.240390;
  }
  if (T <= 2222) {
    y = -1.1063814 * x * x * x - 1.34811020 * x * x + 2.18555832 * x - 0.20219683;
  } else if (T <= 4000) {
    y = -0.9549476 * x * x * x - 1.37418593 * x * x + 2.09137015 * x - 0.16748867;
  } else {
    y = 3.0817580 * x * x * x - 5.87338670 * x * x + 3.75112997 * x - 0.37001483;
  }
  const Y = 1.0;
  const X = (Y / y) * x;
  const Z = (Y / y) * (1 - x - y);

  let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  let g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  let b = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
  r = Math.max(0, r);
  g = Math.max(0, g);
  b = Math.max(0, b);
  const m = Math.max(r, g, b, 1e-6);
  return [r / m, g / m, b / m];
}

export function kelvinToHex(tempK) {
  const [r, g, b] = kelvinToLinearRGB(tempK);
  const toS = (v) => Math.round(Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.2) * 255);
  return (toS(r) << 16) | (toS(g) << 8) | toS(b);
}

// Human-readable physical distance string from km.
export function formatDistanceKm(km) {
  if (!Number.isFinite(km)) return "0 m";
  const a = Math.abs(km);
  if (a < 1.0) return `${Math.round(a * 1000).toLocaleString()} m`;
  if (a < 1e5) return `${Math.round(a).toLocaleString()} km`;
  if (a < 2e7) return `${(a / 1e6).toFixed(2)} M km`;
  if (a < LY_KM * 0.1) return `${(a / AU_KM).toFixed(a < AU_KM * 10 ? 3 : 1)} AU`;
  const ly = a / LY_KM;
  if (ly < 100) return `${ly.toFixed(2)} ly`;
  if (ly < 10000) return `${Math.round(ly).toLocaleString()} ly`;
  return `${(ly / 1000).toFixed(1)} kly`;
}

export function formatLightTimeKm(km) {
  if (!Number.isFinite(km)) return "0 ms";
  const sec = Math.abs(km) / C_KM_S;
  if (sec < 0.01) return `${(sec * 1000).toFixed(2)} ms`;
  if (sec < 90) return `${sec.toFixed(1)} lt-s`;
  if (sec < 5400) return `${(sec / 60).toFixed(1)} lt-min`;
  if (sec < 86400 * 2) return `${(sec / 3600).toFixed(2)} lt-hr`;
  if (sec < 86400 * 365.25) return `${(sec / 86400).toFixed(1)} lt-days`;
  return `${(sec / (86400 * 365.25)).toFixed(2)} ly`;
}
