// True 1:1 physical Solar System planets, dwarf planets, moons, rings,
// multi-step Rayleigh/Mie atmospheres, magnetospheres, comets, debris belts,
// and Keplerian orbit tracks with full 5-band multi-spectral GLSL shaders.

import {
  AU_KM,
  DEG2RAD,
  FAR_CLAMP_UNITS,
  J2000_JD,
  SUN_RADIUS_KM,
  projectToRender,
  v64Len,
} from "./constants.js";
import {
  COMETS,
  MINOR_BODIES,
  PLANETS,
  evalCometPosKm,
  evalKeplerAtNu,
  evalMoonOffsetKm,
  evalStandishOrbit,
  getPlanetPoleEcliptic,
  solarOrbitalSpeedKmS,
  solveKeplerRad,
} from "./ephemeris.js";
import { PLANET_SPECTRAL_GLSL } from "./spectral.js";

// Deterministic PRNG (Mulberry32) for belts, procedural moons, and irregular nuclei.
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fast seamless 3D value noise for spherical procedural moon textures & geometry.
function hash3(ix, iy, iz, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed, 1597334677);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise3D(x, y, z, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const x00 = c000 + (c100 - c000) * ux;
  const x10 = c010 + (c110 - c010) * ux;
  const x01 = c001 + (c101 - c001) * ux;
  const x11 = c011 + (c111 - c011) * ux;

  const y0 = x00 + (x10 - x00) * uy;
  const y1 = x01 + (x11 - x01) * uy;
  return y0 + (y1 - y0) * uz;
}

function fbm3D(x, y, z, seed, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise3D(x * freq, y * freq, z * freq, seed + i * 31);
    norm += amp;
    freq *= 2.05;
    amp *= 0.5;
  }
  return val / norm;
}

function hexToRgb(hex) {
  if (typeof hex === "string") {
    const clean = hex.replace("#", "");
    const n = parseInt(clean, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function mixRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function stringSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSolidTexture(THREE, r, g, b, a = 255) {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function safeLoadTexture(loadTexture, primary, fallback) {
  if (typeof loadTexture !== "function") return null;
  let tex = null;
  if (primary) {
    try {
      tex = loadTexture(primary, fallback);
    } catch (_) {
      tex = null;
    }
  }
  if (!tex && fallback) {
    try {
      tex = loadTexture(fallback);
    } catch (_) {
      tex = null;
    }
  }
  if (tex) {
    tex.wrapS = THREE_WRAP_REPEAT_CACHE;
  }
  return tex;
}

let THREE_WRAP_REPEAT_CACHE = 1000;

// Generate seamless equirectangular 3D-noise canvas textures for procedural moons.
function createProceduralMoonTexture(THREE, moonCfg) {
  const w = 512;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const id = moonCfg.id || "moon";
  const seed = stringSeed(id);
  const rng = makeRng(seed);

  let cBase, cDark, cLight;
  if (moonCfg.palette && moonCfg.palette.length >= 3) {
    cBase = hexToRgb(moonCfg.palette[0]);
    cDark = hexToRgb(moonCfg.palette[1]);
    cLight = hexToRgb(moonCfg.palette[2]);
  } else {
    cBase = hexToRgb(moonCfg.color || 0x8a827a);
    cDark = [cBase[0] * 0.58, cBase[1] * 0.56, cBase[2] * 0.54];
    cLight = [
      Math.min(255, cBase[0] * 1.28),
      Math.min(255, cBase[1] * 1.26),
      Math.min(255, cBase[2] * 1.24),
    ];
  }

  // Pre-generate deterministic craters / hotspots on the unit sphere.
  const craterCount = id === "callisto" ? 42 : id === "io" ? 18 : id === "titan" ? 0 : 26;
  const craters = [];
  for (let i = 0; i < craterCount; i++) {
    const u = rng() * 2 - 1;
    const phi = rng() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    craters.push({
      x: s * Math.cos(phi),
      y: u,
      z: s * Math.sin(phi),
      rad: 0.06 + rng() * (id === "callisto" ? 0.16 : 0.14),
      bright: id === "callisto" && rng() > 0.45,
      volcanic: id === "io" && rng() > 0.35,
    });
  }

  // Great-circle crack planes for Europa lineae & Enceladus tiger stripes.
  const planes = [];
  if (id === "europa" || id === "enceladus") {
    const count = id === "europa" ? 18 : 6;
    for (let i = 0; i < count; i++) {
      let nx = rng() * 2 - 1;
      let ny = id === "enceladus" ? (rng() * 0.35 - 0.175) : (rng() * 2 - 1);
      let nz = rng() * 2 - 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      planes.push({
        nx: nx / len,
        ny: ny / len,
        nz: nz / len,
        width: id === "europa" ? 0.012 + rng() * 0.014 : 0.022 + rng() * 0.012,
      });
    }
  }

  for (let py = 0; py < h; py++) {
    const v = (py + 0.5) / h;
    const lat = (0.5 - v) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);

    for (let px = 0; px < w; px++) {
      const u = (px + 0.5) / w;
      const lon = u * Math.PI * 2;
      const sx = cosLat * Math.cos(lon);
      const sy = sinLat;
      const sz = cosLat * Math.sin(lon);

      const n1 = fbm3D(sx * 2.6, sy * 2.6, sz * 2.6, seed, 4);
      const n2 = fbm3D(sx * 7.5 + 3.1, sy * 7.5 - 1.7, sz * 7.5 + 5.2, seed + 97, 3);
      let col = mixRgb(cDark, cBase, Math.min(1, Math.max(0, (n1 - 0.22) * 1.8)));
      col = mixRgb(col, cLight, Math.min(1, Math.max(0, (n2 - 0.56) * 2.1)));

      if (id === "io") {
        // Sulfurous mottled plains, dark volcanic calderas, orange-red ejecta rings.
        const sulfur = fbm3D(sx * 5.0, sy * 5.0, sz * 5.0, seed + 13, 3);
        col = mixRgb(col, [245, 224, 118], Math.max(0, sulfur - 0.45) * 1.4);
        col = mixRgb(col, [188, 92, 34], Math.max(0, 0.38 - n1) * 1.6);
      } else if (id === "europa") {
        // Icy plains crisscrossed by reddish-brown lineae fractures.
        const warp = (n1 - 0.5) * 0.08;
        let crack = 0;
        for (let k = 0; k < planes.length; k++) {
          const p = planes[k];
          const d = Math.abs(sx * p.nx + sy * p.ny + sz * p.nz + warp);
          if (d < p.width) {
            const c = 1.0 - d / p.width;
            if (c > crack) crack = c;
          }
        }
        col = mixRgb(col, [132, 74, 48], crack * 0.85);
      } else if (id === "ganymede") {
        // Dark ancient Galileo Regio contrasted with lighter grooved sulci.
        const groove = Math.sin((sx * 16 + sy * 11 - sz * 14) + n1 * 9.0) * 0.5 + 0.5;
        if (n1 > 0.52) {
          col = mixRgb(col, cLight, groove * 0.42);
        } else {
          col = mixRgb(col, cDark, 0.55);
        }
      } else if (id === "enceladus") {
        // High-albedo snow-white crust with pale cyan southern tiger stripes.
        if (sy < -0.52) {
          let stripe = 0;
          for (let k = 0; k < planes.length; k++) {
            const p = planes[k];
            const d = Math.abs(sx * p.nx + sy * p.ny + sz * p.nz + (n2 - 0.5) * 0.05);
            if (d < p.width) {
              const c = 1.0 - d / p.width;
              if (c > stripe) stripe = c;
            }
          }
          col = mixRgb(col, [120, 198, 232], stripe * 0.85);
        }
      } else if (id === "titan") {
        // Golden-orange banded photochemical haze with darker polar hood.
        const band = Math.sin(sy * 11.0 + n1 * 2.2) * 0.5 + 0.5;
        col = mixRgb([184, 122, 46], [238, 190, 108], band * 0.7 + n2 * 0.3);
        const polarHood = Math.max(0, Math.abs(sy) - 0.72) * 2.4;
        col = mixRgb(col, [118, 76, 36], Math.min(0.65, polarHood));
      } else if (id === "iapetus") {
        // Iconic two-tone Cassini Regio (dark leading hemisphere vs bright trailing ice).
        const split = sx + (n1 - 0.5) * 0.55;
        const mask = Math.max(0, Math.min(1, (split + 0.12) * 3.2));
        col = mixRgb([44, 34, 28], [222, 218, 210], mask);
        col = mixRgb(col, cLight, (n2 - 0.5) * 0.25);
      } else if (id === "triton") {
        // Pinkish nitrogen ice with cantaloupe dimples and dark cryovolcanic streaks.
        const dimple = Math.sin(sx * 24 + n1 * 6) * Math.sin(sy * 24 + n2 * 6) * Math.sin(sz * 24);
        col = mixRgb(col, [238, 218, 210], Math.max(0, dimple) * 0.32);
        if (sy < -0.25 && n2 < 0.34) {
          col = mixRgb(col, [112, 92, 86], 0.45);
        }
      }

      // Apply craters & volcanic paterae.
      for (let c = 0; c < craters.length; c++) {
        const cr = craters[c];
        const dx = sx - cr.x;
        const dy = sy - cr.y;
        const dz = sz - cr.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < cr.rad * 1.45) {
          const rNorm = dist / cr.rad;
          if (cr.volcanic) {
            if (rNorm < 0.42) {
              col = mixRgb(col, [36, 22, 18], 0.9);
            } else if (rNorm < 0.72) {
              col = mixRgb(col, [224, 96, 24], (0.72 - rNorm) / 0.3 * 0.75);
            } else if (rNorm < 1.35) {
              col = mixRgb(col, [242, 204, 86], (1.35 - rNorm) / 0.63 * 0.4);
            }
          } else if (rNorm < 0.85) {
            const bowl = 1.0 - rNorm / 0.85;
            col = mixRgb(col, cr.bright ? [232, 232, 226] : cDark, bowl * 0.52);
          } else if (rNorm < 1.15) {
            const rim = 1.0 - Math.abs(rNorm - 0.96) / 0.2;
            col = mixRgb(col, cLight, Math.max(0, rim) * (cr.bright ? 0.85 : 0.4));
          } else if (cr.bright && rNorm < 1.45) {
            const ray = (1.45 - rNorm) / 0.3;
            col = mixRgb(col, [225, 222, 216], ray * 0.35);
          }
        }
      }

      const idx = (py * w + px) * 4;
      data[idx] = Math.max(0, Math.min(255, col[0] | 0));
      data[idx + 1] = Math.max(0, Math.min(255, col[1] | 0));
      data[idx + 2] = Math.max(0, Math.min(255, col[2] | 0));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Build irregular triaxial rocky geometry for Phobos, Deimos, and comet nuclei.
function createIrregularBodyGeometry(THREE, scaleTriple, seed, bilobed = false) {
  const geo = new THREE.IcosahedronGeometry(1.0, 4);
  const pos = geo.attributes.position;
  const sx = scaleTriple ? scaleTriple[0] : 1.18;
  const sy = scaleTriple ? scaleTriple[1] : 0.88;
  const sz = scaleTriple ? scaleTriple[2] : 0.92;

  const rng = makeRng(seed + 701);
  const craters = [];
  for (let i = 0; i < 8; i++) {
    const u = rng() * 2 - 1;
    const phi = rng() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    craters.push([s * Math.cos(phi), u, s * Math.sin(phi), 0.22 + rng() * 0.28, 0.08 + rng() * 0.12]);
  }

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n1 = fbm3D(vx * 1.9, vy * 1.9, vz * 1.9, seed, 3);
    const n2 = fbm3D(vx * 4.7 + 2.3, vy * 4.7, vz * 4.7 - 1.4, seed + 41, 2);
    let r = 0.86 + n1 * 0.24 + (n2 - 0.5) * 0.08;

    if (bilobed) {
      // Pinch the waist for 67P/Churyumov-Gerasimenko's bilobed duck silhouette.
      const waist = Math.exp(-vx * vx * 6.5);
      r *= 1.0 - waist * 0.42;
      if (vx > 0.1) r *= 0.88;
    }

    for (let c = 0; c < craters.length; c++) {
      const cr = craters[c];
      const d = Math.hypot(vx - cr[0], vy - cr[1], vz - cr[2]);
      if (d < cr[3]) {
        const k = 1.0 - d / cr[3];
        r -= k * k * cr[4];
      }
    }

    pos.setXYZ(i, vx * sx * r, vy * sy * r, vz * sz * r);
  }
  geo.computeVertexNormals();
  return geo;
}

// Radial-UV RingGeometry so 1D radial ring textures wrap cleanly around 360 degrees.
function createRadialRingGeometry(THREE, innerR, outerR, thetaSegments = 160, phiSegments = 4) {
  const geo = new THREE.RingGeometry(innerR, outerR, thetaSegments, phiSegments);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const span = Math.max(1e-5, outerR - innerR);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const r = Math.hypot(x, y);
    const u = Math.max(0, Math.min(1, (r - innerR) / span));
    const v = (Math.atan2(y, x) + Math.PI) / (Math.PI * 2);
    uv.setXY(i, u, v);
  }
  // Rotate from XY plane into equatorial XZ plane.
  geo.rotateX(-Math.PI * 0.5);
  return geo;
}

// Shared GLSL utilities: ACES filmic tone map, high-precision analytical sphere eclipse,
// and Saturn ring radial optical-depth profile (shared by both ring shading and ring shadow).
const COMMON_SOLAR_GLSL = `
  vec3 acesFilmic(vec3 x) {
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  // High-precision analytical umbra/penumbra shadow from a spherical occluder.
  // Uses chord length ||lSun - lOcc|| instead of acos(dot) to avoid 32-bit float cancellation.
  float sphereEclipse(vec3 P, vec3 sunPos, float sunR, vec3 occPos, float occR, out float umbraDepth) {
    umbraDepth = 0.0;
    if (occR <= 0.0) return 1.0;
    vec3 toSun = sunPos - P;
    vec3 toOcc = occPos - P;
    float dSun = length(toSun);
    float dOcc = length(toOcc);
    if (dOcc >= dSun || dOcc <= 1e-6 || dSun <= 1e-6) return 1.0;
    vec3 lSun = toSun / dSun;
    vec3 lOcc = toOcc / dOcc;
    if (dot(lSun, lOcc) <= 0.0) return 1.0;

    float angSep = 2.0 * asin(clamp(0.5 * length(lSun - lOcc), 0.0, 1.0));
    float angSun = asin(clamp(sunR / dSun, 0.0, 0.99999));
    float angOcc = asin(clamp(occR / dOcc, 0.0, 0.99999));

    if (angSep >= angSun + angOcc) return 1.0;
    if (angOcc >= angSun && angSep <= angOcc - angSun) {
      umbraDepth = clamp(1.0 - angSep / max(angOcc - angSun, 1e-6), 0.0, 1.0);
      return 0.0;
    }
    if (angSun > angOcc && angSep <= angSun - angOcc) {
      float areaRatio = (angOcc * angOcc) / max(angSun * angSun, 1e-10);
      return clamp(1.0 - areaRatio, 0.0, 1.0);
    }
    float t = clamp((angSep - abs(angOcc - angSun)) / max(2.0 * min(angSun, angOcc), 1e-6), 0.0, 1.0);
    float overlap = smoothstep(1.0, 0.0, t);
    float maxBlock = min(1.0, (angOcc * angOcc) / max(angSun * angSun, 1e-10));
    return clamp(1.0 - overlap * maxBlock, 0.0, 1.0);
  }

  // Analytical Saturn ring radial optical depth (C, B, Cassini Division, A, Encke Gap, F ring).
  float saturnRingOpticalDepth(float rNorm) {
    if (rNorm < 1.239 || rNorm > 2.326) return 0.0;
    float tau = 0.0;
    // C ring (crepe ring, translucent): 1.239 - 1.525
    if (rNorm < 1.525) {
      float k = smoothstep(1.239, 1.29, rNorm) * smoothstep(1.525, 1.50, rNorm);
      tau = 0.16 * k * (0.85 + 0.15 * sin(rNorm * 190.0));
    }
    // B ring (bright dense main ring): 1.525 - 1.949
    else if (rNorm < 1.949) {
      float innerFade = smoothstep(1.520, 1.548, rNorm);
      float outerFade = smoothstep(1.954, 1.936, rNorm);
      float ringlets = 0.84 + 0.16 * sin(rNorm * 260.0) * cos(rNorm * 95.0);
      tau = 0.92 * innerFade * outerFade * ringlets;
    }
    // Cassini Division (4,800 km dark gap): 1.949 - 2.025
    else if (rNorm < 2.025) {
      tau = 0.035;
    }
    // A ring (medium density with Encke & Keeler gaps): 2.025 - 2.267
    else if (rNorm < 2.267) {
      float edge = smoothstep(2.022, 2.042, rNorm) * smoothstep(2.269, 2.256, rNorm);
      float ringlets = 0.88 + 0.12 * sin(rNorm * 220.0);
      tau = 0.58 * edge * ringlets;
      // Encke Gap (~133,590 km -> rNorm 2.216)
      float encke = 1.0 - smoothstep(0.002, 0.008, abs(rNorm - 2.216));
      tau *= (1.0 - encke * 0.94);
    }
    // F ring (narrow shepherd strand at ~2.318)
    else {
      float fRing = exp(-pow((rNorm - 2.316) / 0.0045, 2.0));
      tau = 0.28 * fRing;
    }
    return clamp(tau, 0.0, 0.96);
  }
`;

// 1. Unified Physically-Based Planet & Moon Surface Shader (with Tangent-Space Micro-Relief & Ocean Shimmer).
function createPlanetSurfaceMaterial(THREE, opts, spectralBus, fallbackTex) {
  const vertexShader = `
    #include <common>
    #include <logdepthbuf_pars_vertex>

    uniform float uFlatY;
    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec3 vWorldTangent;
    varying vec3 vWorldBitangent;
    varying vec3 vLocalDir;
    varying vec2 vUv;

    void main() {
      vUv = uv;
      vLocalDir = normalize(position);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      // Exact inverse-transpose normal for oblate spheroids scaled by (R, R*uFlatY, R).
      float invFlat2 = 1.0 / max(uFlatY * uFlatY, 0.25);
      vec3 oblateN = vec3(normal.x, normal.y * invFlat2, normal.z);
      mat3 m3 = mat3(modelMatrix);
      vec3 wN = normalize(m3 * oblateN);
      // Local sphere longitude tangent (+U direction) with safe pole fallback.
      vec3 localT = vec3(-position.z, 0.0, position.x);
      if (dot(localT, localT) < 1e-6) localT = vec3(1.0, 0.0, 0.0);
      vec3 wT = normalize(m3 * normalize(localT));
      wT = normalize(wT - wN * dot(wT, wN));
      vec3 wB = normalize(cross(wN, wT));

      vWorldNormal = wN;
      vWorldTangent = wT;
      vWorldBitangent = wB;
      gl_Position = projectionMatrix * viewMatrix * wp;
      #include <logdepthbuf_vertex>
    }
  `;

  const fragmentShader = `
    #include <common>
    #include <logdepthbuf_pars_fragment>

    uniform sampler2D uMap;
    uniform sampler2D uNightMap;
    uniform sampler2D uCloudMap;
    uniform sampler2D uSurfaceMap;
    uniform float uHasNightMap;
    uniform float uHasCloudShadow;
    uniform float uHasSurfaceMap;
    uniform float uCloudDrift;

    uniform int uBodyKind; // 0=generic rocky, 1=earth, 2=venus, 3=mars, 4=jupiter, 5=saturn, 6=ice giant, 7=moon/regolith
    uniform float uRoughness;
    uniform float uAlbedoGain;
    uniform float uBumpStrength;
    uniform float uBaseHeat;
    uniform float uInternalHeat;
    uniform float uAuroraAmp;
    uniform float uIllustrated;
    uniform vec3 uMagPole;

    uniform vec3 uSunPos;
    uniform float uSunRadius;
    uniform float uSolarIrradiance;
    uniform float uExposure;
    uniform float uTime;

    uniform vec3 uPlanetPos;
    uniform vec3 uPlanetPole;
    uniform float uPlanetR;
    uniform float uHasRingShadow;
    uniform float uRingInner;
    uniform float uRingOuter;

    uniform int uOccCount;
    uniform vec3 uOccPos[4];
    uniform float uOccR[4];
    uniform float uIsLunarEclipse;

    uniform vec3 uPlanetShineDir;
    uniform vec3 uPlanetShineColor;
    uniform float uPlanetShineStrength;

    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec3 vWorldTangent;
    varying vec3 vWorldBitangent;
    varying vec3 vLocalDir;
    varying vec2 vUv;

    ${COMMON_SOLAR_GLSL}
    ${PLANET_SPECTRAL_GLSL}

    float texHeight(vec2 p) {
      vec3 c = texture2D(uMap, p).rgb;
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    void main() {
      vec3 geomN = normalize(vWorldNormal);
      vec3 T = normalize(vWorldTangent);
      vec3 B = normalize(vWorldBitangent);
      vec3 toSun = uSunPos - vWorldPos;
      float dSun = length(toSun);
      vec3 L = toSun / max(dSun, 1e-6);
      vec3 V = normalize(cameraPosition - vWorldPos);

      float geomNdl = dot(geomN, L);
      float ndv = max(0.001, dot(geomN, V));
      float lat = asin(clamp(vLocalDir.y, -1.0, 1.0));
      float latAbs = abs(vLocalDir.y);

      // Planet-specific animated UV advection (Venus super-rotation, Jupiter zonal shear).
      vec2 uv = vUv;
      float bandNoise = 0.0;
      if (uBodyKind == 2) {
        // Venus: super-rotating sulfuric cloud bands with Y-shaped UV chevron waves.
        float jet = 1.0 - 0.35 * latAbs;
        uv.x = fract(uv.x + uTime * 0.0042 * jet);
        bandNoise = sin(lat * 18.0 + uv.x * 12.566 - uTime * 0.15) * 0.5;
      } else if (uBodyKind == 4) {
        // Jupiter: subtle micro-shear along alternating zonal jet streams.
        float zonal = sin(lat * 26.0);
        float microShear = zonal * 0.0011 * sin(uTime * 0.4 + lat * 7.0) + zonal * uTime * 0.00035;
        uv.x = fract(uv.x + microShear);
        bandNoise = sin(lat * 32.0 + uv.x * 6.28318) * 0.55;
      } else if (uBodyKind == 5 || uBodyKind == 6) {
        bandNoise = sin(lat * 22.0) * 0.35;
      }

      vec3 texSrgb = texture2D(uMap, uv).rgb;
      vec3 albedo = pow(max(texSrgb, vec3(0.0)), vec3(2.2));

      // Ice giants (Uranus/Neptune): subtle high-altitude methane cirrus streaks & limb richness.
      if (uBodyKind == 6) {
        float lon = atan(vLocalDir.z, vLocalDir.x);
        float band = sin(lat * 28.0 + sin(lon * 3.0) * 0.35) * 0.5 + 0.5;
        float cirrus = pow(max(0.0, sin(lon * 5.0 + uTime * 0.02 + lat * 12.0) * cos(lat * 19.0 - lon * 2.0)), 6.0);
        float midLat = smoothstep(0.12, 0.45, latAbs) * smoothstep(0.82, 0.52, latAbs);
        albedo *= (0.94 + 0.12 * band);
        albedo += vec3(0.14, 0.18, 0.22) * cirrus * midLat * 0.55;
      }

      // Mars: polar CO2 ice cap contrast + subtle ochre dust richness.
      if (uBodyKind == 3) {
        float polarMask = smoothstep(0.84, 0.96, latAbs);
        albedo = mix(albedo, min(vec3(1.0), albedo * 1.28 + vec3(0.15)), polarMask * 0.55);
      }

      // Earth ocean water mask (needed both for land-only bump relief & specular ocean glint).
      float waterMask = 0.0;
      if (uBodyKind == 1) {
        waterMask = smoothstep(0.025, 0.135, texSrgb.b - max(texSrgb.r, texSrgb.g) * 0.89)
                  * smoothstep(0.55, 0.18, texSrgb.r);
      }

      // Tangent-space micro-relief normal perturbation sampled cleanly from 2k surface texture.
      vec3 N = geomN;
      if (uBumpStrength > 0.01) {
        float poleFade = smoothstep(0.995, 0.90, latAbs);
        vec2 du = vec2(1.0 / 2048.0, 0.0);
        vec2 dv = vec2(0.0, 1.0 / 1024.0);
        float hL = texHeight(vec2(fract(uv.x - du.x), uv.y));
        float hR = texHeight(vec2(fract(uv.x + du.x), uv.y));
        float hD = texHeight(vec2(uv.x, clamp(uv.y - dv.y, 0.001, 0.999)));
        float hU = texHeight(vec2(uv.x, clamp(uv.y + dv.y, 0.001, 0.999)));
        float dhdx = (hR - hL);
        float dhdy = (hU - hD);
        float mask = (uBodyKind == 1) ? (1.0 - waterMask) : 1.0;
        float strength = uBumpStrength * poleFade * mask;
        N = normalize(geomN - T * (dhdx * strength) - B * (dhdy * strength));
      }

      // Animated subtle ocean capillary wave normal shimmer on Earth's sunlit seas.
      if (uBodyKind == 1 && waterMask > 0.05) {
        float w1 = sin(vLocalDir.x * 420.0 + vLocalDir.z * 310.0 + uTime * 1.4);
        float w2 = cos(vLocalDir.y * 510.0 - vLocalDir.x * 290.0 - uTime * 1.1);
        N = normalize(N + (T * w1 + B * w2) * (0.014 * waterMask));
      }

      float ndl = dot(N, L);
      // Prevent back-facing perturbed normals from leaking light past the geometric terminator.
      float geoHorizon = smoothstep(-0.08, 0.06, geomNdl);

      // Compute diffuse BRDF: Lommel-Seeliger + Hapke opposition surge for rocky/lunar regolith vs
      // physically limb-darkened Minnaert/Lambert scattering for dense atmospheres.
      float litNdl = max(0.0, ndl) * geoHorizon;
      float lambert = litNdl;
      float lommel = litNdl / (litNdl + ndv + 0.085);
      // Opposition backscatter surge on dusty regolith (Mercury, Moon, Mars, asteroids).
      float cosPhase = max(0.0, dot(V, L));
      float oppSurge = 1.0 + 0.24 * pow(cosPhase, 6.0) * uRoughness;

      float hasThickAtmo = (uBodyKind == 1 || uBodyKind == 2 || uBodyKind == 4 || uBodyKind == 5 || uBodyKind == 6) ? 1.0 : 0.0;
      float atmoWrap = hasThickAtmo * smoothstep(-0.09, 0.20, geomNdl) * 0.055;
      float limbDark = (uBodyKind == 4 || uBodyKind == 5 || uBodyKind == 6) ? pow(ndv, 0.22) : pow(ndv, 0.12);
      float minnaert = pow(max(0.0, litNdl), 0.85) * limbDark;
      float smoothDiff = mix(minnaert, lambert, 0.42) + atmoWrap;
      float rockyDiff = mix(lambert, lommel * 1.88, 0.74) * oppSurge;
      float diffuse = mix(smoothDiff, rockyDiff, uRoughness);

      // Analytical eclipses from up to 4 spherical occluders (Moon on Earth, 4 Galilean moons on Jupiter, host on moons).
      float shadow = 1.0;
      float maxUmbra = 0.0;
      for (int i = 0; i < 4; i++) {
        if (i >= uOccCount) break;
        float umbra = 0.0;
        float s = sphereEclipse(vWorldPos, uSunPos, uSunRadius, uOccPos[i], uOccR[i], umbra);
        shadow *= s;
        maxUmbra = max(maxUmbra, umbra);
      }

      // Analytical Saturn ring shadow projected onto Saturn's cloud tops.
      if (uHasRingShadow > 0.5 && geomNdl > -0.02) {
        float denom = dot(L, uPlanetPole);
        if (abs(denom) > 1e-5) {
          float tHit = -dot(vWorldPos - uPlanetPos, uPlanetPole) / denom;
          if (tHit > 0.0) {
            vec3 hitP = vWorldPos + L * tHit;
            float rNorm = length(hitP - uPlanetPos) / max(uPlanetR, 1e-6);
            if (rNorm >= uRingInner - 0.015 && rNorm <= uRingOuter + 0.015) {
              float sunAng = uSunRadius / max(dSun, 1e-6);
              float penW = clamp(tHit * sunAng / max(uPlanetR, 1e-6), 0.002, 0.025);
              float tau0 = saturnRingOpticalDepth(rNorm);
              float tau1 = saturnRingOpticalDepth(rNorm - penW);
              float tau2 = saturnRingOpticalDepth(rNorm + penW);
              float tau = tau0 * 0.5 + (tau1 + tau2) * 0.25;
              shadow *= (1.0 - tau * 0.92);
            }
          }
        }
      }

      // Earth cloud shadow projected onto ocean/land + physically-based ocean sun glint.
      float cloudCover = 0.0;
      float spec = 0.0;
      if (uHasCloudShadow > 0.5) {
        vec2 cUv = vec2(fract(vUv.x + uCloudDrift), vUv.y);
        // Offset slightly along sun direction in tangent plane for crisp shadow parallax.
        vec2 shadowUv = vec2(fract(cUv.x + 0.0024 * dot(L, T)), clamp(cUv.y - 0.0018 * dot(L, B), 0.002, 0.998));
        cloudCover = texture2D(uCloudMap, cUv).r;
        float shadowCloud = texture2D(uCloudMap, shadowUv).r;
        shadow *= (1.0 - shadowCloud * 0.52 * smoothstep(0.0, 0.24, geomNdl));

        if (uBodyKind == 1 && geomNdl > 0.0) {
          vec3 H = normalize(L + V);
          float ndh = max(0.0, dot(N, H));
          float fresnel = 0.03 + 0.97 * pow(1.0 - max(0.0, dot(N, V)), 4.5);
          // Crisp sun-glint core + broader wave-scattered sheen over open oceans.
          spec = (pow(ndh, 96.0) * 0.95 + pow(ndh, 20.0) * 0.18) * waterMask * (1.0 - cloudCover * 0.88) * fresnel;
        }
      }

      // True inverse-square solar irradiance with physical spacecraft camera shutter compensation.
      float lightEnergy = uSolarIrradiance * uAlbedoGain;
      vec3 direct = (albedo * diffuse + vec3(1.0, 0.96, 0.88) * spec) * shadow * lightEnergy;

      // Atmospheric twilight sunset reddening on Earth & Venus right along the terminator!
      if (uBodyKind == 1) {
        float sunsetBand = exp(-pow((geomNdl - 0.02) / 0.11, 2.0));
        direct += albedo * vec3(1.0, 0.42, 0.16) * sunsetBand * shadow * lightEnergy * 0.22;
        // Subtle Rayleigh aerial perspective blue scatter toward Earth's sunlit limb.
        float limbAir = pow(1.0 - ndv, 3.2) * smoothstep(-0.08, 0.55, geomNdl);
        direct += vec3(0.24, 0.52, 0.98) * limbAir * shadow * lightEnergy * 0.24;
      } else if (uBodyKind == 2) {
        float limbHaze = pow(1.0 - ndv, 2.6) * smoothstep(-0.12, 0.55, geomNdl);
        direct += vec3(0.96, 0.78, 0.46) * limbHaze * shadow * lightEnergy * 0.26;
      } else if (uBodyKind == 3) {
        // Mars dusty warm limb scatter.
        float limb = pow(1.0 - ndv, 2.8);
        direct += vec3(0.84, 0.44, 0.24) * limb * smoothstep(-0.1, 0.6, geomNdl) * shadow * lightEnergy * 0.36;
      }

      // Lunar eclipse copper-red atmospheric refraction inside Earth's umbra (Blood Moon!).
      if (uIsLunarEclipse > 0.5 && geomNdl > -0.02) {
        float eclipseFactor = clamp(1.0 - shadow, 0.0, 1.0);
        float redMask = eclipseFactor * (0.28 + 0.72 * smoothstep(0.0, 0.35, maxUmbra + (1.0 - shadow) * 0.5));
        vec3 copperRefract = albedo * vec3(0.68, 0.11, 0.025) * redMask * smoothstep(-0.02, 0.25, geomNdl) * lightEnergy * 0.42;
        direct += copperRefract;
      }

      // Subtle starlight silhouette floor in Physical mode; warm storybook fill light in Illustrated mode!
      vec3 bounce = albedo * mix(0.0022, 0.34, uIllustrated);
      if (uPlanetShineStrength > 0.0001) {
        float ndp = max(0.0, dot(N, uPlanetShineDir));
        bounce += albedo * uPlanetShineColor * ndp * uPlanetShineStrength * clamp(uSolarIrradiance, 0.25, 2.5);
      }

      // Earth NASA Black Marble city lights on night side.
      vec3 nightEmit = vec3(0.0);
      if (uHasNightMap > 0.5) {
        vec3 cityTex = pow(max(texture2D(uNightMap, vUv).rgb, vec3(0.0)), vec3(1.8));
        float nightMask = smoothstep(0.06, -0.15, geomNdl);
        float cloudAtten = 1.0 - cloudCover * 0.56;
        nightEmit = cityTex * vec3(1.22, 0.90, 0.56) * nightMask * cloudAtten * 1.25 * clamp(sqrt(uExposure), 0.55, 2.2);
      }

      // Polar auroral oval signature for H-alpha and EUV/X-Ray modes.
      float auroraSignal = 0.0;
      if (uAuroraAmp > 0.01) {
        float magLat = abs(dot(geomN, normalize(uMagPole)));
        float oval = exp(-pow((magLat - 0.935) / 0.032, 2.0));
        float az = atan(vLocalDir.z, vLocalDir.x);
        float ripple = 0.62 + 0.38 * sin(az * 7.0 + uTime * 1.3) * cos(az * 13.0 - uTime * 1.9);
        auroraSignal = oval * ripple * uAuroraAmp;
      }

      vec3 visColor = direct + bounce + nightEmit;

      // Multi-spectral transformation (Visible, Infrared, H-alpha, EUV/X-Ray, Coronagraph).
      vec3 specAlbedo = albedo;
      float internalHeat = uInternalHeat;
      if (uBodyKind == 2 && uHasSurfaceMap > 0.5 && uSpecIR > 0.002) {
        // Venus in Infrared: 464 C lower-atmosphere/surface thermal emission peeking through cloud windows!
        vec3 surfTex = pow(max(texture2D(uSurfaceMap, vUv).rgb, vec3(0.0)), vec3(2.0));
        float cloudWindow = 1.0 - dot(albedo, vec3(0.3, 0.5, 0.2));
        float surfLuma = dot(surfTex, vec3(0.33, 0.34, 0.33));
        specAlbedo = mix(albedo, vec3(1.0 - surfLuma * 0.85), 0.72);
        bandNoise += (cloudWindow * 0.9 + (1.0 - surfLuma) * 0.55);
        internalHeat = max(internalHeat, 0.95);
      }

      vec3 spectralCol = applySpectralSurface(
        visColor,
        specAlbedo,
        geomNdl,
        latAbs,
        uBaseHeat,
        internalHeat,
        bandNoise,
        auroraSignal
      );

      vec3 mapped = acesFilmic(spectralCol);
      gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
      #include <logdepthbuf_fragment>
    }
  `;

  const uniforms = {
    uMap: { value: opts.map || fallbackTex },
    uNightMap: { value: opts.nightMap || fallbackTex },
    uCloudMap: { value: opts.cloudMap || fallbackTex },
    uSurfaceMap: { value: opts.surfaceMap || fallbackTex },
    uHasNightMap: { value: opts.nightMap ? 1.0 : 0.0 },
    uHasCloudShadow: { value: opts.cloudMap ? 1.0 : 0.0 },
    uHasSurfaceMap: { value: opts.surfaceMap ? 1.0 : 0.0 },
    uCloudDrift: { value: 0.0 },

    uFlatY: { value: 1.0 - (opts.oblateness || 0) },
    uBodyKind: { value: opts.bodyKind || 0 },
    uRoughness: { value: opts.roughness !== undefined ? opts.roughness : 0.5 },
    uAlbedoGain: { value: opts.albedoGain !== undefined ? opts.albedoGain : 1.5 },
    uBumpStrength: { value: opts.bumpStrength !== undefined ? opts.bumpStrength : 1.6 },
    uBaseHeat: { value: opts.baseHeat !== undefined ? opts.baseHeat : 0.14 },
    uInternalHeat: { value: opts.internalHeat !== undefined ? opts.internalHeat : 0.05 },
    uAuroraAmp: { value: opts.auroraAmp || 0.0 },
    uMagPole: { value: new THREE.Vector3(0, 1, 0) },
    uIllustrated: spectralBus.uniforms.uIllustrated,

    uSunPos: { value: new THREE.Vector3(0, 0, 0) },
    uSunRadius: { value: 1.0 },
    uSolarIrradiance: { value: 1.0 },

    uPlanetPos: { value: new THREE.Vector3(0, 0, 0) },
    uPlanetPole: { value: new THREE.Vector3(0, 1, 0) },
    uPlanetR: { value: 1.0 },
    uHasRingShadow: { value: opts.hasRingShadow ? 1.0 : 0.0 },
    uRingInner: { value: opts.ringInner || 1.239 },
    uRingOuter: { value: opts.ringOuter || 2.326 },

    uOccCount: { value: 0 },
    uOccPos: {
      value: [
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
      ],
    },
    uOccR: { value: [0, 0, 0, 0] },
    uIsLunarEclipse: { value: opts.isLunarEclipse ? 1.0 : 0.0 },

    uPlanetShineDir: { value: new THREE.Vector3(0, 1, 0) },
    uPlanetShineColor: { value: new THREE.Color(opts.planetShineColor || 0x4ea8de) },
    uPlanetShineStrength: { value: 0.0 },

    // Shared spectral bus uniforms by reference.
    uSpecVisible: spectralBus.uniforms.uSpecVisible,
    uSpecIR: spectralBus.uniforms.uSpecIR,
    uSpecHalpha: spectralBus.uniforms.uSpecHalpha,
    uSpecEUV: spectralBus.uniforms.uSpecEUV,
    uSpecCorona: spectralBus.uniforms.uSpecCorona,
    uSensorGain: spectralBus.uniforms.uSensorGain,
    uTime: spectralBus.uniforms.uTime,
    uExposure: spectralBus.uniforms.uExposure,
  };

  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
  });
}

// 2. Earth Cloud Sphere Shader (1.008 * R) with 3D Cloud-Top Relief, Moon Eclipse & Sunset Glow.
function createCloudMaterial(THREE, cloudTex, spectralBus) {
  const vertexShader = `
    #include <common>
    #include <logdepthbuf_pars_vertex>

    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec3 vWorldTangent;
    varying vec3 vWorldBitangent;
    varying vec2 vUv;

    void main() {
      vUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      mat3 m3 = mat3(modelMatrix);
      vec3 wN = normalize(m3 * normal);
      vec3 localT = vec3(-position.z, 0.0, position.x);
      if (dot(localT, localT) < 1e-6) localT = vec3(1.0, 0.0, 0.0);
      vec3 wT = normalize(m3 * normalize(localT));
      wT = normalize(wT - wN * dot(wT, wN));
      vWorldNormal = wN;
      vWorldTangent = wT;
      vWorldBitangent = normalize(cross(wN, wT));
      gl_Position = projectionMatrix * viewMatrix * wp;
      #include <logdepthbuf_vertex>
    }
  `;

  const fragmentShader = `
    #include <common>
    #include <logdepthbuf_pars_fragment>

    uniform sampler2D uCloudMap;
    uniform vec3 uSunPos;
    uniform float uSunRadius;
    uniform float uSolarIrradiance;
    uniform float uExposure;
    uniform vec3 uOccPos;
    uniform float uOccR;

    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec3 vWorldTangent;
    varying vec3 vWorldBitangent;
    varying vec2 vUv;

    ${COMMON_SOLAR_GLSL}
    ${PLANET_SPECTRAL_GLSL}

    void main() {
      float cloud = texture2D(uCloudMap, vUv).r;
      if (cloud < 0.03) discard;

      vec3 geomN = normalize(vWorldNormal);
      vec3 L = normalize(uSunPos - vWorldPos);
      float geomNdl = dot(geomN, L);

      // Subtle 3D cloud-top cumulus relief & self-shadowing along grazing terminator light.
      float cR = texture2D(uCloudMap, vec2(fract(vUv.x + 1.0 / 2048.0), vUv.y)).r;
      float cL = texture2D(uCloudMap, vec2(fract(vUv.x - 1.0 / 2048.0), vUv.y)).r;
      float cU = texture2D(uCloudMap, vec2(vUv.x, clamp(vUv.y + 1.0 / 1024.0, 0.001, 0.999))).r;
      float cD = texture2D(uCloudMap, vec2(vUv.x, clamp(vUv.y - 1.0 / 1024.0, 0.001, 0.999))).r;
      vec3 N = normalize(geomN - normalize(vWorldTangent) * ((cR - cL) * 1.45) - normalize(vWorldBitangent) * ((cU - cD) * 1.45));
      float ndl = mix(geomNdl, dot(N, L), smoothstep(-0.08, 0.15, geomNdl));

      float umbra = 0.0;
      float shadow = sphereEclipse(vWorldPos, uSunPos, uSunRadius, uOccPos, uOccR, umbra);

      float diff = smoothstep(-0.12, 0.90, ndl);
      float twilight = exp(-pow((geomNdl + 0.01) / 0.12, 2.0));
      vec3 cloudTint = mix(vec3(0.97, 0.985, 1.0), vec3(1.0, 0.52, 0.26), twilight * 0.68);
      vec3 visCol = cloudTint * (diff * shadow * uSolarIrradiance * 1.42 + 0.002);

      float sens = clamp(pow(max(uSensorGain, 0.01), 0.72), 0.02, 6.0);
      vec3 outCol = visCol * uSpecVisible;
      float alphaScale = uSpecVisible * 0.92;

      if (uSpecIR > 0.002) {
        // High cold cloud tops (~230K) stay dark & semi-transparent in mid-IR (never bright hot clouds!).
        outCol += thermalRamp(0.10 + diff * 0.08) * 0.22 * sens * uSpecIR;
        alphaScale += uSpecIR * 0.18;
      }
      if (uSpecHalpha > 0.002) {
        // Weak reflected 656.3 nm continuum only.
        outCol += vec3(0.95, 0.18, 0.14) * diff * shadow * uSolarIrradiance * 0.18 * uSpecHalpha;
        alphaScale += uSpecHalpha * 0.22;
      }
      if (uSpecEUV > 0.002) {
        // Cold water clouds emit ZERO EUV/X-rays!
        alphaScale += 0.0;
      }

      vec3 mapped = acesFilmic(outCol);
      float alpha = clamp(pow(cloud, 0.82) * alphaScale, 0.0, 0.94);
      gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
      #include <logdepthbuf_fragment>
    }
  `;

  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uCloudMap: { value: cloudTex },
      uSunPos: { value: new THREE.Vector3() },
      uSunRadius: { value: 1.0 },
      uSolarIrradiance: { value: 1.0 },
      uOccPos: { value: new THREE.Vector3() },
      uOccR: { value: 0.0 },
      uSpecVisible: spectralBus.uniforms.uSpecVisible,
      uSpecIR: spectralBus.uniforms.uSpecIR,
      uSpecHalpha: spectralBus.uniforms.uSpecHalpha,
      uSpecEUV: spectralBus.uniforms.uSpecEUV,
      uSpecCorona: spectralBus.uniforms.uSpecCorona,
      uSensorGain: spectralBus.uniforms.uSensorGain,
      uExposure: spectralBus.uniforms.uExposure,
    },
    transparent: true,
    depthWrite: false,
  });
}

// 3. Multi-Step (8-sample) Rayleigh + Mie Atmospheric Scattering & Polar Aurora Shader.
function createAtmosphereMaterial(THREE, atmoCfg, oblateness, spectralBus) {
  const vertexShader = `
    #include <common>
    #include <logdepthbuf_pars_vertex>

    varying vec3 vWorldPos;

    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
      #include <logdepthbuf_vertex>
    }
  `;

  const fragmentShader = `
    #include <common>
    #include <logdepthbuf_pars_fragment>

    uniform vec3 uPlanetPos;
    uniform vec3 uPlanetPole;
    uniform vec3 uMagPole;
    uniform float uPlanetR;
    uniform float uFlatY;
    uniform float uAtmoRatio;
    uniform vec3 uSunPos;
    uniform float uSolarIrradiance;
    uniform float uExposure;
    uniform float uTime;

    uniform vec3 uRayleighColor;
    uniform vec3 uMieColor;
    uniform float uScaleH;
    uniform float uDensity;
    uniform float uIrGlow;
    uniform vec3 uAuroraColor;
    uniform float uHasAurora;
    uniform float uAuroraStorm;

    varying vec3 vWorldPos;

    ${COMMON_SOLAR_GLSL}
    ${PLANET_SPECTRAL_GLSL}

    vec2 raySphere(vec3 ro, vec3 rd, float rad) {
      float b = dot(ro, rd);
      float c = dot(ro, ro) - rad * rad;
      float disc = b * b - c;
      if (disc < 0.0) return vec2(1e9, -1e9);
      float s = sqrt(disc);
      return vec2(-b - s, -b + s);
    }

    // Map world vector into oblate-corrected planet unit space (planet surface = unit sphere).
    vec3 toUnitEllipsoid(vec3 v, vec3 pole, float invFlat) {
      float axial = dot(v, pole);
      return v + pole * (axial * (invFlat - 1.0));
    }

    void main() {
      float invR = 1.0 / max(uPlanetR, 1e-6);
      float invFlat = 1.0 / max(uFlatY, 0.5);

      // Camera-relative ray origin & direction (handles both origin-locked and offset cameras).
      vec3 roW = (cameraPosition - uPlanetPos) * invR;
      vec3 rdW = normalize(vWorldPos - cameraPosition);
      vec3 sunDirW = normalize(uSunPos - uPlanetPos);

      vec3 ro = toUnitEllipsoid(roW, uPlanetPole, invFlat);
      vec3 rd = normalize(toUnitEllipsoid(rdW, uPlanetPole, invFlat));
      vec3 sunDir = normalize(toUnitEllipsoid(sunDirW, uPlanetPole, invFlat));

      vec2 atmoHit = raySphere(ro, rd, uAtmoRatio);
      if (atmoHit.y <= 0.0 || atmoHit.x > atmoHit.y) discard;

      vec2 planetHit = raySphere(ro, rd, 1.0);
      float tStart = max(0.0, atmoHit.x);
      float tEnd = atmoHit.y;
      bool hitsPlanet = (planetHit.x > 0.0 && planetHit.x < tEnd);
      if (hitsPlanet) tEnd = planetHit.x;
      if (tEnd <= tStart) discard;

      float shellThick = max(uAtmoRatio - 1.0, 0.005);
      float hR = clamp(uScaleH / shellThick, 0.14, 0.65);
      float hM = hR * 0.42;

      float cosTheta = dot(rd, sunDir);
      float phaseR = 0.75 * (1.0 + cosTheta * cosTheta);
      float g = 0.76;
      float g2 = g * g;
      float phaseM = 1.5 * ((1.0 - g2) / (2.0 + g2)) * (1.0 + cosTheta * cosTheta) / pow(max(0.001, 1.0 + g2 - 2.0 * g * cosTheta), 1.5);

      // Spectral extinction coefficients produce blue sky on dayside & fiery amber-red sunset terminators.
      vec3 betaR = mix(vec3(0.24, 0.56, 1.0), uRayleighColor, 0.85) * (6.2 * uDensity);
      vec3 betaM = uMieColor * (2.6 * uDensity);

      const int STEPS = 8;
      float dt = (tEnd - tStart) / float(STEPS);

      vec3 accumR = vec3(0.0);
      vec3 accumM = vec3(0.0);
      vec3 auroraAccum = vec3(0.0);
      float optViewR = 0.0;
      float optViewM = 0.0;

      for (int i = 0; i < STEPS; i++) {
        float t = tStart + (float(i) + 0.5) * dt;
        vec3 p = ro + rd * t;
        float r = length(p);
        float h = clamp((r - 1.0) / shellThick, 0.0, 1.0);

        float dR = exp(-h / hR) * (dt / shellThick);
        float dM = exp(-h / hM) * (dt / shellThick);
        optViewR += dR;
        optViewM += dM;

        // Analytical 3-step light optical depth + soft planet horizon shadow.
        vec2 sunAtmo = raySphere(p, sunDir, uAtmoRatio);
        vec2 sunPlanet = raySphere(p, sunDir, 0.996);
        float sunVis = 1.0;
        if (sunPlanet.x > 0.0) {
          // Soft penumbra / refractive twilight across planet shadow cylinder.
          vec3 closest = p + sunDir * max(0.0, -dot(p, sunDir));
          sunVis = smoothstep(0.955, 1.008, length(closest));
        }

        if (sunVis > 0.001 && sunAtmo.y > 0.0) {
          float sunSeg = sunAtmo.y / 3.0;
          float optSunR = 0.0;
          float optSunM = 0.0;
          for (int j = 0; j < 3; j++) {
            vec3 ps = p + sunDir * ((float(j) + 0.5) * sunSeg);
            float hs = clamp((length(ps) - 1.0) / shellThick, 0.0, 1.0);
            optSunR += exp(-hs / hR) * (sunSeg / shellThick);
            optSunM += exp(-hs / hM) * (sunSeg / shellThick);
          }

          vec3 tau = betaR * (optViewR + optSunR) * 0.42 + betaM * (optViewM + optSunM) * 0.25;
          vec3 transmittance = exp(-tau);
          accumR += transmittance * dR * sunVis;
          accumM += transmittance * dM * sunVis;
        }

        // Polar auroral curtain emission (Earth, Jupiter, Saturn) — surges equatorward & intensifies during CME geomagnetic storms!
        if (uHasAurora > 0.5) {
          vec3 pDir = p / max(r, 1e-5);
          float magLat = abs(dot(pDir, normalize(uMagPole)));
          float storm = clamp(uAuroraStorm, 0.0, 2.0);
          float ovalCenter = 0.935 - storm * 0.042;
          float ovalWidth = 0.028 + storm * 0.022;
          float oval = exp(-pow((magLat - ovalCenter) / ovalWidth, 2.0));
          float altCurtain = smoothstep(0.06, 0.28, h) * smoothstep(0.88, 0.32, h);
          if (oval * altCurtain > 0.005) {
            float az = atan(pDir.z, pDir.x);
            float rays = 0.55 + 0.45 * sin(az * 9.0 + uTime * (1.45 + storm * 2.2)) * cos(az * 17.0 - uTime * (2.2 + storm * 3.0));
            float nightBoost = mix(smoothstep(0.06, -0.28, dot(pDir, sunDir)), 1.0, clamp(storm * 0.55, 0.0, 0.8));
            vec3 stormCol = mix(uAuroraColor, vec3(0.96, 0.28, 0.72), clamp(storm * 0.36, 0.0, 0.48));
            auroraAccum += stormCol * oval * altCurtain * rays * nightBoost * (1.0 + storm * 2.8) * (dt / shellThick);
          }
        }
      }

      float lightEnergy = uSolarIrradiance;
      // Smooth outer-shell taper so the atmosphere dissolves invisibly into black space with zero hard edge.
      float closestR = length(ro + rd * max(0.0, -dot(ro, rd)));
      float outerSoft = hitsPlanet ? 1.0 : pow(clamp((uAtmoRatio - closestR) / max(0.001, uAtmoRatio - 1.0), 0.0, 1.0), 1.65);
      vec3 scat = (accumR * uRayleighColor * phaseR * 1.15 + accumM * uMieColor * phaseM * 0.34) * uDensity * lightEnergy * 0.88 * outerSoft;

      // Subtle horizon limb boost so crisp blue limbs and amber sunsets read cleanly from orbit.
      float limbFactor = hitsPlanet ? 0.48 : 0.92;
      vec3 visAtmo = scat * limbFactor + auroraAccum * 0.22 * outerSoft;

      float sens = clamp(pow(max(uSensorGain, 0.01), 0.72), 0.02, 6.0);
      vec3 outCol = visAtmo * uSpecVisible;

      // Infrared: only warm atmospheres (Venus, Jupiter, Saturn, Earth) emit soft mid-IR limb glow; cold ice giants stay dark.
      if (uSpecIR > 0.002) {
        float limbAir = clamp(optViewR * 0.48, 0.0, 1.0);
        float irTemp = clamp(uIrGlow * 0.72 + optViewM * 0.08, 0.0, 0.92);
        vec3 irLimb = thermalRamp(irTemp) * limbAir * smoothstep(0.16, 0.65, uIrGlow) * 0.52 * sens;
        outCol += irLimb * uSpecIR;
      }

      // H-alpha: faint reflected limb + crimson polar hydrogen aurora.
      if (uSpecHalpha > 0.002) {
        float lum = dot(scat, vec3(0.5, 0.35, 0.15));
        outCol += vec3(1.0, 0.18, 0.14) * (lum * 0.18 + length(auroraAccum) * 1.45 * sens) * uSpecHalpha;
      }

      // EUV / X-Ray: faint solar-scattered UV airglow + blazing polar auroral ovals!
      if (uSpecEUV > 0.002) {
        float uvRim = clamp(optViewR * 0.25, 0.0, 1.0) * smoothstep(-0.15, 0.6, dot(normalize(vWorldPos - uPlanetPos), sunDirW));
        outCol += (vec3(0.18, 0.44, 0.96) * uvRim * 0.14 + vec3(0.45, 0.88, 1.0) * length(auroraAccum) * 3.6) * sens * uSpecEUV;
      }

      vec3 mapped = acesFilmic(outCol);
      float intensity = max(mapped.r, max(mapped.g, mapped.b));
      if (intensity < 0.001) discard;
      gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2)), clamp(intensity * 1.15, 0.0, 1.0));
      #include <logdepthbuf_fragment>
    }
  `;

  const hasAurora = Boolean(atmoCfg.aurora);
  const auroraCol = new THREE.Color(atmoCfg.aurora || 0x34e89e);

  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uPlanetPos: { value: new THREE.Vector3() },
      uPlanetPole: { value: new THREE.Vector3(0, 1, 0) },
      uMagPole: { value: new THREE.Vector3(0, 1, 0) },
      uPlanetR: { value: 1.0 },
      uFlatY: { value: 1.0 - (oblateness || 0) },
      uAtmoRatio: { value: atmoCfg.outerRatio || 1.045 },
      uSunPos: { value: new THREE.Vector3() },
      uSolarIrradiance: { value: 1.0 },
      uRayleighColor: { value: new THREE.Vector3(...(atmoCfg.rayleigh || [0.24, 0.56, 1.0])) },
      uMieColor: { value: new THREE.Vector3(...(atmoCfg.mie || [1.0, 0.52, 0.24])) },
      uScaleH: { value: atmoCfg.scaleH || 0.024 },
      uDensity: { value: atmoCfg.density || 1.0 },
      uIrGlow: { value: atmoCfg.irGlow || 0.22 },
      uAuroraColor: { value: new THREE.Vector3(auroraCol.r, auroraCol.g, auroraCol.b) },
      uHasAurora: { value: hasAurora ? 1.0 : 0.0 },
      uAuroraStorm: { value: 0.0 },
      uSpecVisible: spectralBus.uniforms.uSpecVisible,
      uSpecIR: spectralBus.uniforms.uSpecIR,
      uSpecHalpha: spectralBus.uniforms.uSpecHalpha,
      uSpecEUV: spectralBus.uniforms.uSpecEUV,
      uSpecCorona: spectralBus.uniforms.uSpecCorona,
      uSensorGain: spectralBus.uniforms.uSensorGain,
      uTime: spectralBus.uniforms.uTime,
      uExposure: spectralBus.uniforms.uExposure,
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

// 4. Planetary Ring Shader (Saturn full radial structure + Uranus icy rings) with
// analytical oblate planet shadow, forward/back-scattering phase, and 5-band spectral modes.
function createRingMaterial(THREE, opts, spectralBus, fallbackTex) {
  const vertexShader = `
    #include <common>
    #include <logdepthbuf_pars_vertex>

    varying vec3 vWorldPos;
    varying vec2 vUv;

    void main() {
      vUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
      #include <logdepthbuf_vertex>
    }
  `;

  const fragmentShader = `
    #include <common>
    #include <logdepthbuf_pars_fragment>

    uniform sampler2D uRingMap;
    uniform float uHasRingMap;
    uniform float uIsUranus;
    uniform float uRingInner;
    uniform float uRingOuter;
    uniform vec3 uPlanetPos;
    uniform vec3 uPlanetPole;
    uniform float uPlanetR;
    uniform float uFlatY;
    uniform vec3 uSunPos;
    uniform float uSunRadius;
    uniform float uSolarIrradiance;
    uniform float uExposure;

    varying vec3 vWorldPos;
    varying vec2 vUv;

    ${COMMON_SOLAR_GLSL}
    ${PLANET_SPECTRAL_GLSL}

    void main() {
      float rNorm = mix(uRingInner, uRingOuter, vUv.x);
      vec3 ringCol = vec3(0.84, 0.78, 0.68);
      float alpha = 0.0;

      if (uIsUranus > 0.5) {
        // Uranus narrow icy rings: 6, 5, 4, alpha, beta, eta, gamma, delta, epsilon (1.64 - 2.02 R).
        float d = 0.0;
        d += 0.22 * exp(-pow((rNorm - 1.65) / 0.008, 2.0));
        d += 0.28 * exp(-pow((rNorm - 1.74) / 0.009, 2.0));
        d += 0.34 * exp(-pow((rNorm - 1.81) / 0.008, 2.0));
        d += 0.32 * exp(-pow((rNorm - 1.88) / 0.010, 2.0));
        d += 0.55 * exp(-pow((rNorm - 2.00) / 0.015, 2.0)); // Epsilon ring
        alpha = clamp(d, 0.0, 0.55);
        ringCol = vec3(0.56, 0.72, 0.82);
      } else {
        float tau = saturnRingOpticalDepth(rNorm);
        // Anti-aliased Cassini ringlet microstructure (automatically fades high frequencies below Nyquist to prevent moire).
        float dr = max(fwidth(rNorm), 0.0001);
        float w1 = smoothstep(0.45, 0.08, dr * 110.0);
        float w2 = smoothstep(0.45, 0.08, dr * 290.0);
        float fineRinglets = 0.92 + 0.055 * sin(rNorm * 110.0) * w1 + 0.035 * cos(rNorm * 290.0) * w2;
        // Subtle radial color shift across C (dusky), B (warm golden-ivory), A (cooler icy grey-cream).
        vec3 cTint = vec3(0.46, 0.43, 0.41);
        vec3 bTint = vec3(0.93, 0.86, 0.73);
        vec3 aTint = vec3(0.79, 0.76, 0.70);
        ringCol = rNorm < 1.525
          ? cTint
          : (rNorm < 1.98 ? mix(bTint, bTint * 0.88, (sin(rNorm * 140.0) * 0.5 + 0.5) * w1) : aTint);
        ringCol *= fineRinglets;

        if (uHasRingMap > 0.5) {
          vec4 tex = texture2D(uRingMap, vec2(vUv.x, 0.5));
          vec3 texLin = pow(max(tex.rgb, vec3(0.0)), vec3(2.2));
          ringCol = mix(ringCol, texLin * 1.12 * fineRinglets, 0.55);
          alpha = clamp(mix(tau, tex.a * 0.92, 0.38), 0.0, 0.95);
        } else {
          alpha = tau;
        }
      }

      if (alpha < 0.015) discard;

      // Analytical oblate planet umbra/penumbra shadow cast onto the rings.
      float invFlat = 1.0 / max(uFlatY, 0.5);
      vec3 relP = vWorldPos - uPlanetPos;
      vec3 relS = uSunPos - uPlanetPos;
      vec3 pEll = relP + uPlanetPole * (dot(relP, uPlanetPole) * (invFlat - 1.0));
      vec3 sEll = relS + uPlanetPole * (dot(relS, uPlanetPole) * (invFlat - 1.0));

      float umbra = 0.0;
      float shadow = sphereEclipse(pEll, sEll, uSunRadius, vec3(0.0), uPlanetR * 0.996, umbra);

      // Phase function: opposition backscatter surge + translucent forward scatter when backlit.
      vec3 L = normalize(uSunPos - vWorldPos);
      vec3 V = normalize(cameraPosition - vWorldPos);
      float cosPhase = dot(V, L); // +1 = opposition backscatter, -1 = forward backlit
      float backscatter = 0.82 + 0.42 * smoothstep(-0.3, 1.0, cosPhase);
      float forwardScatter = 0.25 * pow(max(0.0, -cosPhase), 3.0) * (1.0 - alpha * 0.55);
      float sunTilt = 0.25 + 0.75 * abs(dot(L, uPlanetPole));
      float phaseGain = backscatter * (0.72 + 0.28 * sunTilt) + forwardScatter;

      float sens = clamp(pow(max(uSensorGain, 0.01), 0.72), 0.02, 6.0);
      vec3 visCol = ringCol * (shadow * phaseGain * uSolarIrradiance * 1.35 + 0.002);
      vec3 outCol = visCol * uSpecVisible;

      if (uSpecIR > 0.002) {
        // Icy water-ice rings are ~80K (very cold!): faint plum-indigo thermal glow only at high sensitivity.
        float heat = 0.06 + 0.09 * shadow;
        outCol += thermalRamp(heat) * 0.24 * sens * uSpecIR;
      }
      if (uSpecHalpha > 0.002) {
        float lum = dot(visCol, vec3(0.6, 0.3, 0.1));
        outCol += vec3(1.0, 0.18, 0.14) * lum * 0.20 * uSpecHalpha;
      }
      if (uSpecEUV > 0.002) {
        // Cold water ice emits essentially ZERO EUV/X-rays (only ultra-faint solar fluorescence).
        outCol += vec3(0.16, 0.38, 0.90) * shadow * 0.015 * sens * uSpecEUV;
      }

      vec3 mapped = acesFilmic(outCol);
      gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
      #include <logdepthbuf_fragment>
    }
  `;

  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uRingMap: { value: opts.ringMap || fallbackTex },
      uHasRingMap: { value: opts.ringMap ? 1.0 : 0.0 },
      uIsUranus: { value: opts.isUranus ? 1.0 : 0.0 },
      uRingInner: { value: opts.ringInner },
      uRingOuter: { value: opts.ringOuter },
      uPlanetPos: { value: new THREE.Vector3() },
      uPlanetPole: { value: new THREE.Vector3(0, 1, 0) },
      uPlanetR: { value: 1.0 },
      uFlatY: { value: 1.0 - (opts.oblateness || 0) },
      uSunPos: { value: new THREE.Vector3() },
      uSunRadius: { value: 1.0 },
      uSolarIrradiance: { value: 1.0 },
      uSpecVisible: spectralBus.uniforms.uSpecVisible,
      uSpecIR: spectralBus.uniforms.uSpecIR,
      uSpecHalpha: spectralBus.uniforms.uSpecHalpha,
      uSpecEUV: spectralBus.uniforms.uSpecEUV,
      uSpecCorona: spectralBus.uniforms.uSpecCorona,
      uSensorGain: spectralBus.uniforms.uSensorGain,
      uExposure: spectralBus.uniforms.uExposure,
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
}

// 5. Volumetric MHD Plasma Magnetosphere (animated bow shock, Van Allen radiation belts,
//    dipole-wobbling plasma shells, curved tail lobes, neutral plasma sheet & Io plasma torus).
function createMagnetosphere(THREE, atmoCfg, spectralBus) {
  const magGroup = new THREE.Group();
  magGroup.visible = false;

  const magR = atmoCfg.magR || 10.0;
  const magKind = atmoCfg.magKind || "dipole";
  const isInducedOnly = magKind === "induced" || magKind === "mars";
  const magOffsetY = atmoCfg.magOffsetY || 0.0;
  const corkscrewTwist = atmoCfg.corkscrewTwist || 0.0;
  const colsHex = atmoCfg.magColors || [0x0f3fa8, 0x2a7fff, 0x7dd3fc];
  const uColDeep = { value: new THREE.Color(colsHex[0]) };
  const uColMid = { value: new THREE.Color(colsHex[1]) };
  const uColCusp = { value: new THREE.Color(colsHex[2]) };
  const dipoleColor = new THREE.Color(atmoCfg.aurora || colsHex[2]);
  const uTime = spectralBus ? spectralBus.uniforms.uTime : { value: 0 };
  const uMagFade = { value: 0.0 };
  const uDipoleAxis = { value: new THREE.Vector3(0, 1, 0) };
  const uStormShared = { value: 0.0 };

  // --- A. PLANET-LOCKED MAGNETIC FRAME (Van Allen Belts, Io Torus, Magnetodisk, Enceladus Sheet, Mars Crustal Fields) ---
  const dipoleGroup = new THREE.Group();
  dipoleGroup.rotation.z = atmoCfg.magTilt || 0.15;
  dipoleGroup.position.y = magOffsetY;

  function createRadiationBelt(majorR, tubeR, colA, colB, speed, opacity) {
    const geo = new THREE.TorusGeometry(majorR, tubeR, 32, 96);
    geo.rotateX(Math.PI * 0.5);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime,
        uMagFade,
        uStormImpact: uStormShared,
        uColA: { value: new THREE.Color(colA) },
        uColB: { value: new THREE.Color(colB) },
        uSpeed: { value: speed },
        uOpacity: { value: opacity },
      },
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec3 vPos;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vPos = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
        }
      `,
      fragmentShader: `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform float uTime;
        uniform float uMagFade;
        uniform float uStormImpact;
        uniform vec3 uColA;
        uniform vec3 uColB;
        uniform float uSpeed;
        uniform float uOpacity;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec3 vPos;
        varying vec2 vUv;
        void main() {
          float fade = clamp(uMagFade, 0.0, 1.0);
          if (fade < 0.004) discard;
          float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
          float core = pow(ndv, 1.65);
          float az = atan(vPos.z, vPos.x);
          float drift1 = 0.66 + 0.34 * sin(az * 4.0 - uTime * uSpeed + vUv.y * 6.28318);
          float drift2 = 0.78 + 0.22 * cos(az * 9.0 + uTime * uSpeed * 1.45 - vUv.y * 12.566);
          float pulse = drift1 * drift2;
          vec3 col = mix(uColA, uColB, smoothstep(0.25, 0.85, core * pulse));
          float stormBoost = 1.0 + clamp(uStormImpact, 0.0, 2.0) * 0.65;
          float a = core * pulse * uOpacity * fade * stormBoost;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col * a * 1.38, a);
          #include <logdepthbuf_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    return new THREE.Mesh(geo, mat);
  }

  // Only planets with strong intrinsic dynamos host trapped Van Allen radiation belts (Earth, Jupiter, Saturn, Uranus, Neptune)!
  if (!isInducedOnly && magKind !== "mercury") {
    if (magKind === "magnetodisk") {
      // Jupiter's lethal synchrotron radiation belts: multi-layered, crackling violet-magenta/indigo-cobalt/sapphire!
      dipoleGroup.add(createRadiationBelt(1.88, 0.54, 0x7e22ce, 0xf0abfc, 1.85, 0.36));
      dipoleGroup.add(createRadiationBelt(3.75, 1.05, 0x3730a3, 0x60a5fa, 1.18, 0.32));
      dipoleGroup.add(createRadiationBelt(7.35, 1.32, 0x1d4ed8, 0x38bdf8, 0.72, 0.22));
    } else {
      dipoleGroup.add(createRadiationBelt(1.75, 0.44, colsHex[0], colsHex[1], 1.15, 0.14));
      dipoleGroup.add(createRadiationBelt(Math.min(4.6, magR * 0.36), 0.92, colsHex[0], colsHex[2], 0.68, 0.12));
    }
  }

  const MAG_NOISE_GLSL = `
    float mHash3(vec3 p) {
      p = fract(p * 0.1031);
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    float mNoise3(vec3 x) {
      vec3 i = floor(x);
      vec3 f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(mHash3(i), mHash3(i + vec3(1,0,0)), f.x), mix(mHash3(i + vec3(0,1,0)), mHash3(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(mHash3(i + vec3(0,0,1)), mHash3(i + vec3(1,0,1)), f.x), mix(mHash3(i + vec3(0,1,1)), mHash3(i + vec3(1,1,1)), f.x), f.y),
        f.z
      );
    }
    float mFbm(vec3 p) {
      float v = 0.0;
      float a = 0.54;
      for (int i = 0; i < 3; i++) {
        v += a * mNoise3(p);
        p = p * 2.09 + vec3(7.3, -11.1, 4.7);
        a *= 0.48;
      }
      return v;
    }
    vec3 applyDipoleWobble(vec3 p, vec3 axis, float blendWeight) {
      vec3 up = vec3(0.0, 1.0, 0.0);
      vec3 a = normalize(mix(up, normalize(axis), clamp(blendWeight, 0.0, 1.0)));
      vec3 v = cross(up, a);
      float c = dot(up, a);
      if (dot(v, v) < 1e-8) return p;
      float k = 1.0 / max(1e-4, 1.0 + c);
      return p * c + cross(v, p) + v * dot(v, p) * k;
    }
  `;

  if (atmoCfg.ioTorus) {
    // Dual-layer volcanic Io Plasma Torus (5.9–6.03 R_J): hot inner sulfur-ember core + wider ionized UV-violet shroud!
    dipoleGroup.add(createRadiationBelt(6.03, 0.42, 0xf59e0b, 0xfde68a, 1.55, 0.44));
    dipoleGroup.add(createRadiationBelt(6.03, 1.18, 0x5b21b6, 0xc084fc, 0.85, 0.34));
  }

  // Jupiter co-rotating equatorial magnetodisk / plasma saucer (current sheet flattening out past 6 R_J!)
  if (magKind === "magnetodisk" || atmoCfg.enceladusSheet) {
    const isJup = magKind === "magnetodisk";
    const innerR = isJup ? 2.9 : 2.8;
    const outerR = isJup ? magR * 1.06 : magR * 0.72;
    const diskGeo = new THREE.RingGeometry(innerR, outerR, 112, 22);
    diskGeo.rotateX(-Math.PI * 0.5);
    const diskMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime, uMagFade, uStormImpact: uStormShared,
        uColA: { value: new THREE.Color(isJup ? 0x3b0764 : 0x0e7490) },
        uColB: { value: new THREE.Color(isJup ? 0x38bdf8 : 0x67e8f9) },
        uColHot: { value: new THREE.Color(isJup ? 0xf472b6 : 0xbae6fd) },
        uInnerR: { value: innerR }, uOuterR: { value: outerR },
      },
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        uniform float uTime;
        varying vec3 vPos;
        void main() {
          vec3 p = position;
          float r = length(p.xz);
          float ang = atan(p.z, p.x);
          // Co-rotation magnetodisk warp wave across the gas giant current sheet
          p.y += sin(ang - uTime * 1.05) * r * ${isJup ? "0.055" : "0.012"};
          vPos = p;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          #include <logdepthbuf_vertex>
        }
      `,
      fragmentShader: `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform float uTime;
        uniform float uMagFade;
        uniform float uStormImpact;
        uniform vec3 uColA;
        uniform vec3 uColB;
        uniform vec3 uColHot;
        uniform float uInnerR;
        uniform float uOuterR;
        varying vec3 vPos;
        void main() {
          float fade = clamp(uMagFade, 0.0, 1.0);
          if (fade < 0.004) discard;
          float r = length(vPos.xz);
          float t = clamp((r - uInnerR) / max(0.01, uOuterR - uInnerR), 0.0, 1.0);
          float ang = atan(vPos.z, vPos.x);
          float rFade = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.55, 1.0, t));
          float spiral1 = 0.56 + 0.44 * sin(ang * ${isJup ? "6.0" : "3.0"} - t * 11.0 - uTime * 1.45);
          float spiral2 = 0.72 + 0.28 * cos(ang * ${isJup ? "11.0" : "5.0"} + t * 7.0 - uTime * 2.1);
          float plasma = spiral1 * spiral2;
          float a = clamp(rFade * plasma * ${isJup ? "0.34" : "0.14"} * (1.0 + uStormImpact * 0.55) * fade, 0.0, 0.46);
          if (a < 0.003) discard;
          vec3 col = mix(uColA, uColB, smoothstep(0.0, 0.85, 1.0 - t * 0.55));
          col = mix(col, uColHot, ${isJup ? "exp(-t * 4.5) * 0.48 * spiral1" : "0.0"});
          gl_FragColor = vec4(col * a * 1.55, a);
          #include <logdepthbuf_fragment>
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    dipoleGroup.add(new THREE.Mesh(diskGeo, diskMat));
  }

  // Jupiter-Moon Alfvén Flux Tubes & Polar Auroral Footprints (live 5-MA Io tube + Europa & Ganymede wisps!)
  let moonFlux = null;
  if (atmoCfg.ioTorus) {
    const FLUX_SPECS = [
      { id: "io", strands: 3, segs: 36, colA: 0xfde047, colB: 0x38bdf8, alpha: 0.92, footSize: 0.34, footCol: 0x7dd3fc },
      { id: "europa", strands: 2, segs: 28, colA: 0x67e8f9, colB: 0x818cf8, alpha: 0.58, footSize: 0.20, footCol: 0x67e8f9 },
      { id: "ganymede", strands: 2, segs: 28, colA: 0xa78bfa, colB: 0x60a5fa, alpha: 0.62, footSize: 0.22, footCol: 0xa78bfa },
    ];
    const fGroup = new THREE.Group();
    const fEntries = [];
    // Soft radial sprite texture for polar auroral footprint spots on Jupiter's cloud tops
    const spotCanvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
    let spotTex = null;
    if (spotCanvas) {
      spotCanvas.width = 64;
      spotCanvas.height = 64;
      const ctx = spotCanvas.getContext("2d");
      const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
      g.addColorStop(0.0, "rgba(255,255,255,1.0)");
      g.addColorStop(0.28, "rgba(180,235,255,0.85)");
      g.addColorStop(0.62, "rgba(96,165,250,0.28)");
      g.addColorStop(1.0, "rgba(56,189,248,0.0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
      spotTex = new THREE.CanvasTexture(spotCanvas);
    }
    for (let i = 0; i < FLUX_SPECS.length; i++) {
      const sp = FLUX_SPECS[i];
      const totalSegs = sp.strands * 2 * sp.segs; // north + south branches
      const posArr = new Float32Array(totalSegs * 2 * 3);
      const uArr = new Float32Array(totalSegs * 2);
      const seedArr = new Float32Array(totalSegs * 2);
      let vIdx = 0;
      for (let st = 0; st < sp.strands * 2; st++) {
        const sSeed = i * 31.7 + st * 11.3;
        for (let k = 0; k < sp.segs; k++) {
          uArr[vIdx] = k / sp.segs;
          seedArr[vIdx] = sSeed;
          vIdx++;
          uArr[vIdx] = (k + 1) / sp.segs;
          seedArr[vIdx] = sSeed;
          vIdx++;
        }
      }
      const geo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(posArr, 3);
      geo.setAttribute("position", posAttr);
      geo.setAttribute("aU", new THREE.BufferAttribute(uArr, 1));
      geo.setAttribute("aSeed", new THREE.BufferAttribute(seedArr, 1));
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime,
          uMagFade,
          uStormImpact: uStormShared,
          uColA: { value: new THREE.Color(sp.colA) },
          uColB: { value: new THREE.Color(sp.colB) },
          uAlpha: { value: sp.alpha },
        },
        vertexShader: `
          #include <common>
          #include <logdepthbuf_pars_vertex>
          attribute float aU;
          attribute float aSeed;
          uniform float uTime;
          varying float vU;
          varying float vPulse;
          void main() {
            vU = aU;
            float flow = fract(aU * 2.0 - uTime * 1.45 + fract(aSeed * 0.13));
            vPulse = pow(clamp(1.0 - abs(flow - 0.5) * 3.8, 0.0, 1.0), 2.1);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            #include <logdepthbuf_vertex>
          }
        `,
        fragmentShader: `
          #include <common>
          #include <logdepthbuf_pars_fragment>
          uniform float uMagFade;
          uniform float uStormImpact;
          uniform vec3 uColA;
          uniform vec3 uColB;
          uniform float uAlpha;
          varying float vU;
          varying float vPulse;
          void main() {
            float fade = clamp(uMagFade, 0.0, 1.0);
            if (fade < 0.004) discard;
            // Bright at moon anchor and auroral pole footprint, electric pulse along the arc
            float ends = 0.72 + 0.55 * (exp(-vU * 5.0) + exp(-(1.0 - vU) * 5.0));
            vec3 col = mix(uColA, uColB, smoothstep(0.0, 0.85, vU));
            col = mix(col, vec3(1.0, 0.99, 0.94), vPulse * 0.58);
            float a = clamp(uAlpha * ends * (0.62 + vPulse * 0.65) * (1.0 + uStormImpact * 0.45) * fade, 0.0, 1.0);
            if (a < 0.006) discard;
            gl_FragColor = vec4(col * a * 1.75, a);
            #include <logdepthbuf_fragment>
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const lines = new THREE.LineSegments(geo, mat);
      lines.frustumCulled = false;
      fGroup.add(lines);

      const feet = [];
      if (spotTex) {
        for (let h = 0; h < 2; h++) {
          const sMat = new THREE.SpriteMaterial({
            map: spotTex,
            color: sp.footCol,
            transparent: true,
            opacity: 0.0,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          });
          const spr = new THREE.Sprite(sMat);
          spr.scale.setScalar(sp.footSize);
          fGroup.add(spr);
          feet.push(spr);
        }
      }
      fEntries.push({ spec: sp, posArr, posAttr, feet });
    }
    magGroup.add(fGroup);
    moonFlux = { group: fGroup, entries: fEntries };
  }

  // Mars localized southern-hemisphere crustal remnant magnetic umbrellas (discovered by MGS / MAVEN!)
  if (magKind === "mars") {
    const mRng = makeRng(20491);
    const mPos = [];
    const mMeta = [];
    for (let i = 0; i < 24; i++) {
      const lat = -0.35 - mRng() * 0.92; // Concentrated across southern highlands!
      const lon = mRng() * Math.PI * 2;
      const archH = 1.16 + mRng() * 0.44;
      const span = 0.18 + mRng() * 0.24;
      const tilt = (mRng() - 0.5) * Math.PI;
      const segs = 16;
      const pts = [];
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const off = (u - 0.5) * span;
        const la = lat + Math.sin(tilt) * off;
        const lo = lon + Math.cos(tilt) * off;
        const rr = 1.01 + (archH - 1.01) * Math.sin(u * Math.PI);
        const cl = Math.cos(la);
        pts.push([rr * cl * Math.cos(lo), rr * Math.sin(la), rr * cl * Math.sin(lo)]);
      }
      for (let k = 1; k < pts.length; k++) {
        mPos.push(...pts[k - 1], ...pts[k]);
        mMeta.push((k - 1) / segs, i * 3.1, 0, 0, k / segs, i * 3.1, 0, 0);
      }
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute("position", new THREE.Float32BufferAttribute(mPos, 3));
    mGeo.setAttribute("aMeta", new THREE.Float32BufferAttribute(mMeta, 4));
    const mMat = new THREE.ShaderMaterial({
      uniforms: { uTime, uMagFade, uStormImpact: uStormShared },
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 aMeta;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          float foot = smoothstep(0.0, 0.16, aMeta.x) * smoothstep(1.0, 0.84, aMeta.x);
          float pulse = 0.72 + 0.28 * sin(aMeta.x * 8.0 - uTime * 2.1 + aMeta.y);
          vAlpha = foot * pulse * 0.72;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }
      `,
      fragmentShader: `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform float uMagFade;
        uniform float uStormImpact;
        varying float vAlpha;
        void main() {
          float a = vAlpha * clamp(uMagFade, 0.0, 1.0) * (1.0 + uStormImpact * 0.45);
          if (a < 0.008) discard;
          gl_FragColor = vec4(vec3(0.24, 0.76, 1.0) * a * 1.4, a);
          #include <logdepthbuf_fragment>
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const mLines = new THREE.LineSegments(mGeo, mMat);
    mLines.frustumCulled = false;
    dipoleGroup.add(mLines);
  }

  // --- B. SUNWARD-ORIENTED VOLUMETRIC MAGNETOSPHERE (+Z anti-sunward, -Z faces incoming wind) ---
  const windGroup = new THREE.Group();
  const standoff = magR * 0.85;
  const flMats = [];

  // 1. Softly Tapered Compressed-Sunward / Stretched-Nightside Dipole Shells (skipped for induced-only Venus/Mars!)
  const shellSpecs = isInducedOnly ? [] : (
    magKind === "mercury"
      ? [{ L: 1.75, op: 0.28, warp: 0.25 }, { L: 2.15, op: 0.22, warp: 0.45 }]
      : [
          { L: 2.35, op: 0.34, warp: 0.14 },
          { L: Math.min(4.2, standoff * 0.54), op: 0.38, warp: 0.42 },
          { L: Math.min(6.4, standoff * 0.78), op: 0.32, warp: 0.78 },
          { L: Math.min(8.6, standoff * 0.96), op: 0.22, warp: 1.05 },
        ]
  );
  for (let s = 0; s < shellSpecs.length; s++) {
    const { L, op, warp } = shellSpecs[s];
    const rSegs = 80;
    const tSegs = 56;
    const pos = [];
    const uvs = [];
    const idx = [];
    const minT = Math.asin(Math.min(0.98, Math.sqrt(1.02 / Math.max(1.05, L))));
    for (let it = 0; it <= tSegs; it++) {
      const vt = it / tSegs;
      const th = minT + vt * (Math.PI - 2 * minT);
      const st = Math.sin(th);
      const ct = Math.cos(th);
      const rDip = L * st * st;
      for (let ir = 0; ir <= rSegs; ir++) {
        const va = ir / rSegs;
        const az = va * Math.PI * 2;
        const ca = Math.cos(az);
        const sa = Math.sin(az);
        const sunward = -sa;
        const zStretch = sunward > 0
          ? 1.0 - 0.36 * sunward * warp
          : 1.0 + 1.38 * (-sunward) * warp;
        const xFlare = 1.0 + 0.16 * (1.0 - Math.abs(sunward)) * warp;
        pos.push(rDip * st * ca * xFlare, rDip * ct, rDip * st * sa * zStretch);
        uvs.push(va, vt);
      }
    }
    const row = rSegs + 1;
    for (let it = 0; it < tSegs; it++) {
      for (let ir = 0; ir < rSegs; ir++) {
        const a = it * row + ir;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    sGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    sGeo.setIndex(idx);
    sGeo.computeVertexNormals();

    const sMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime,
        uMagFade,
        uDipoleAxis,
        uStormImpact: uStormShared,
        uOpacity: { value: op },
        uSeed: { value: s * 13.7 + 2.1 },
        uColDeep, uColMid, uColCusp,
      },
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        uniform float uTime;
        uniform vec3 uDipoleAxis;
        uniform float uStormImpact;
        uniform float uSeed;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec2 vUv;
        varying vec3 vLocal;
        ${MAG_NOISE_GLSL}
        void main() {
          vUv = uv;
          float r = length(position);
          // Inner shells tilt & wobble with the spinning planet dipole; outer shells align back into wind flow!
          float wobbleW = (1.0 - smoothstep(2.4, 9.0, r)) * 0.85;
          vec3 p = applyDipoleWobble(position, uDipoleAxis, wobbleW);
          // Gentle Alfvén breathing ripple along the outer flank & nightside
          float storm = clamp(uStormImpact, 0.0, 2.0);
          float ripple = sin(r * 1.15 - uTime * (1.2 + storm * 2.2) + uSeed) * (0.02 + storm * 0.05) * smoothstep(1.6, 5.0, r);
          p *= 1.0 + ripple * 0.45;
          vLocal = p;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
        }
      `,
      fragmentShader: `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform float uTime;
        uniform float uMagFade;
        uniform float uStormImpact;
        uniform float uOpacity;
        uniform float uSeed;
        uniform vec3 uColDeep;
        uniform vec3 uColMid;
        uniform vec3 uColCusp;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec2 vUv;
        varying vec3 vLocal;
        ${MAG_NOISE_GLSL}
        void main() {
          float fade = clamp(uMagFade, 0.0, 1.0);
          if (fade < 0.004) discard;
          float storm = clamp(uStormImpact, 0.0, 2.0);
          float fresnel = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.72);
          float poleDist = abs(vUv.y - 0.5) * 2.0; // 0 equator -> 1 polar footpoint
          float azAng = vUv.x * 6.283185;
          vec2 ring = vec2(cos(azAng), sin(azAng));

          // Smooth polar footpoint & surface taper: eliminates ALL hard horizontal cutoffs over Earth's poles!
          float footFade = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
          float surfFade = smoothstep(1.05, 1.48, length(vLocal));
          float taper = footFade * surfFade;
          if (taper < 0.004) discard;

          vec3 q = vec3(ring * 3.2, vUv.y * 2.6 - uTime * (0.16 + storm * 0.28) + uSeed);
          float w = mFbm(q);
          float silk1 = mFbm(vec3(ring * 7.4 + vec2(w * 1.4), vUv.y * 2.1 - uTime * 0.24));
          float silk2 = mFbm(vec3(ring * 14.5, vUv.y * 3.4 + w * 1.2 + uTime * 0.18));
          float folds = pow(clamp(silk1 * 0.62 + silk2 * 0.44, 0.0, 1.0), 1.6);

          // Traveling azimuthal drift & polar cusp convergence bell curve (peaks gently before tapering to 0)
          float driftWave = 0.72 + 0.28 * sin(azAng * 2.0 - uTime * 0.55 + vUv.y * 4.0 + uSeed);
          float cuspBell = exp(-pow((poleDist - 0.64) / 0.20, 2.0));
          float tailStretch = smoothstep(0.0, 6.0, vLocal.z);
          float edgeErode = smoothstep(0.10, 0.74, folds + cuspBell * 0.35);
          float bodyMask = 0.22 + 0.80 * pow(fresnel, 1.18) + cuspBell * 0.68;
          float a = clamp(bodyMask * edgeErode * (0.34 + 1.15 * folds) * driftWave * taper * uOpacity * fade * (1.0 + storm * 0.55) * (1.0 - tailStretch * 0.20), 0.0, 0.72);
          if (a < 0.004) discard;

          vec3 col = mix(uColDeep, uColMid, clamp(folds * 0.92 + fresnel * 0.34, 0.0, 1.0));
          col = mix(col, uColCusp, clamp(cuspBell * 0.58 + storm * 0.18 * cuspBell, 0.0, 0.82));
          gl_FragColor = vec4(col * a * (1.85 + storm * 0.45), a);
          #include <logdepthbuf_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    flMats.push(sMat);
    windGroup.add(new THREE.Mesh(sGeo, sMat));
  }

  // 2. Smooth Curved Volumetric Magnetotail Lobes + Undulating Neutral Plasma Sheet (zero flat plane cuts!)
  const tailLen = standoff * 5.6;
  const lobeProfile = [];
  for (let k = 0; k <= 36; k++) {
    const u = k / 36;
    const z = 0.9 + u * tailLen;
    const r = standoff * (0.28 + 0.78 * Math.pow(u, 0.46));
    lobeProfile.push(new THREE.Vector2(r, z));
  }
  const lobeGeo = new THREE.LatheGeometry(lobeProfile, 48);
  lobeGeo.rotateX(Math.PI * 0.5);
  const lobeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uMagFade,
      uStormImpact: uStormShared,
      uSeed: { value: 9.4 },
      uColDeep, uColCusp,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uTime;
      uniform float uStormImpact;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      void main() {
        vUv = uv;
        vec3 p = position;
        float storm = clamp(uStormImpact, 0.0, 2.0);
        p.y += sin(uv.y * 4.6 - uTime * (1.1 + storm * 2.2)) * (0.18 + storm * 0.36) * uv.y;
        p.x += cos(uv.y * 3.4 - uTime * (0.75 + storm * 1.6)) * (0.12 + storm * 0.24) * uv.y;
        p.x *= 1.18;
        p.y *= 0.88;
        ${corkscrewTwist > 0.01 ? `float tw = uv.y * ${(corkscrewTwist * Math.PI * 2.0).toFixed(3)} - uTime * 0.4; float ct = cos(tw), st = sin(tw); float nx = p.x * ct - p.y * st; p.y = p.x * st + p.y * ct; p.x = nx;` : ""}
        vLocal = p;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime;
      uniform float uMagFade;
      uniform float uStormImpact;
      uniform float uSeed;
      uniform vec3 uColDeep;
      uniform vec3 uColCusp;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      ${MAG_NOISE_GLSL}
      void main() {
        float fade = clamp(uMagFade, 0.0, 1.0);
        if (fade < 0.004) discard;
        float storm = clamp(uStormImpact, 0.0, 2.0);
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.5);
        // Soft start behind planet and smooth downstream fade (no visible cut edge!)
        float lenFade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
        float ang = vUv.x * 6.283185;
        vec3 nPos = vec3(cos(ang) * 2.6, sin(ang) * 2.6, vUv.y * 3.4 - uTime * (0.45 + storm * 0.72) + uSeed);
        float w = mFbm(nPos);
        float stream = pow(clamp(mFbm(nPos * 1.85 + vec3(w * 1.1, 0.0, -uTime * 0.35)), 0.0, 1.0), 1.45);
        // Two bright lobe curtains (north & south) flanking the dimmer equatorial neutral sheet
        float lobeBand = 0.40 + 0.60 * abs(sin(ang));
        float a = clamp(fresnel * lobeBand * lenFade * (0.20 + stream * 0.54) * fade * (1.0 + storm * 0.62), 0.0, 0.48);
        if (a < 0.004) discard;
        vec3 col = mix(uColDeep, uColCusp, clamp(stream * 0.9 + fresnel * 0.25, 0.0, 1.0));
        gl_FragColor = vec4(col * a * 1.62, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  flMats.push(lobeMat);
  windGroup.add(new THREE.Mesh(lobeGeo, lobeMat));

  // Soft equatorial neutral plasma sheet (cross-fade to 0 on ALL 4 edges)
  const sheetGeo = new THREE.PlaneGeometry(standoff * 2.05, tailLen * 0.9, 24, 36);
  sheetGeo.rotateX(Math.PI * 0.5);
  sheetGeo.translate(0, 0, tailLen * 0.45 + 1.25);
  const sheetMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uMagFade,
      uStormImpact: uStormShared,
      uSeed: { value: 19.7 },
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uTime;
      uniform float uStormImpact;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 q = position;
        float storm = clamp(uStormImpact, 0.0, 2.0);
        q.x *= 0.42 + 0.68 * pow(uv.y, 0.68);
        q.y += sin(uv.y * 5.0 - uTime * (1.2 + storm * 2.5)) * (0.20 + storm * 0.32) * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime;
      uniform float uMagFade;
      uniform float uStormImpact;
      uniform float uSeed;
      varying vec2 vUv;
      ${MAG_NOISE_GLSL}
      void main() {
        float fade = clamp(uMagFade, 0.0, 1.0);
        if (fade < 0.004) discard;
        float storm = clamp(uStormImpact, 0.0, 2.0);
        float across = abs(vUv.x * 2.0 - 1.0);
        float sideFade = pow(max(0.0, 1.0 - across), 2.4);
        float lenFade = smoothstep(0.04, 0.30, vUv.y) * (1.0 - smoothstep(0.38, 1.0, vUv.y));
        float w = mFbm(vec3(vUv.x * 4.2, vUv.y * 2.2 - uTime * (0.45 + storm * 0.7), uSeed));
        float wisps = pow(clamp(mFbm(vec3(vUv.x * 10.5 + w * 0.9, vUv.y * 3.0 - uTime * (0.72 + storm * 1.0), uSeed + 3.0)), 0.0, 1.0), 1.5);
        // Subtle reconnection glow pulsing down the neutral sheet during storms
        float recon = pow(clamp(sin(vUv.y * 9.0 - uTime * (1.5 + storm * 3.0) + w * 2.0), 0.0, 1.0), 4.0) * storm * 0.35;
        float a = clamp(sideFade * lenFade * (0.10 + wisps * 0.32 + recon) * fade * (1.0 + storm * 0.55), 0.0, 0.34);
        if (a < 0.004) discard;
        vec3 col = mix(vec3(0.09, 0.28, 0.90), vec3(0.45, 0.80, 1.0), clamp(wisps * 0.9 + recon * 1.5, 0.0, 1.0));
        gl_FragColor = vec4(col * a * 1.35, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  flMats.push(sheetMat);
  windGroup.add(new THREE.Mesh(sheetGeo, sheetMat));

  // 2B. Field-Line Filaments (draped IMF hairpins for Venus/Mars; offset/corkscrew dipoles for intrinsic planets!)
  const flRng = makeRng(Math.round(magR * 4421) + 77);
  const flPos = [];
  const flMeta = []; // (uAlong, polarWeight, seed, isTail)
  const addCurveSegs = (pts, isTail, seedBase) => {
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      const u0 = (k - 1) / (pts.length - 1);
      const u1 = k / (pts.length - 1);
      const p0 = 1.0 - Math.sin(u0 * Math.PI);
      const p1 = 1.0 - Math.sin(u1 * Math.PI);
      flPos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      flMeta.push(u0, isTail ? Math.exp(-u0 * 2.5) : p0, seedBase, isTail ? 1.0 : 0.0);
      flMeta.push(u1, isTail ? Math.exp(-u1 * 2.5) : p1, seedBase, isTail ? 1.0 : 0.0);
    }
  };
  if (isInducedOnly) {
    // Draped Interplanetary Magnetic Field lines bowing around the golden/amber ionosphere into twin tail lobes!
    const DRAPE_LINES = 44;
    for (let i = 0; i < DRAPE_LINES; i++) {
      const lat = ((i / (DRAPE_LINES - 1)) - 0.5) * Math.PI * 0.9;
      const drapeR = 1.15 + (flRng() * standoff * 0.72);
      const sideSign = i % 2 === 0 ? 1 : -1;
      const segs = 36;
      const pts = [];
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const p = (u - 0.5) * 2.0; // -1..+1 across hairpin
        const z = -drapeR * Math.cos(p * 1.15) + p * p * standoff * 2.6;
        const x = sideSign * drapeR * Math.sin(p * 1.25) * (0.9 + Math.abs(p) * 0.55);
        const y = Math.sin(lat) * drapeR * (0.7 + Math.abs(p) * 0.5);
        pts.push([x, y, z]);
      }
      addCurveSegs(pts, true, flRng() * 100.0);
    }
  } else {
    const CLOSED_LINES = magKind === "mercury" ? 48 : 112;
    for (let i = 0; i < CLOSED_LINES; i++) {
      const az = (i / CLOSED_LINES) * Math.PI * 2 + (flRng() - 0.5) * 0.14;
      const shellFrac = Math.pow(flRng(), 0.72);
      const L = (magKind === "mercury" ? 1.25 : 1.55) + shellFrac * (standoff * 0.96 - (magKind === "mercury" ? 0.45 : 1.05));
      const cosAz = Math.cos(az);
      const sinAz = Math.sin(az);
      const sunwardness = -Math.sin(az);
      const compressZ = sunwardness > 0 ? 1.0 - 0.36 * sunwardness * shellFrac : 1.0 + 1.25 * (-sunwardness) * (0.35 + 0.8 * shellFrac);
      const flareY = 1.0 + 0.16 * (1.0 - Math.abs(sunwardness)) * shellFrac;
      const minT = Math.asin(Math.min(0.98, Math.sqrt(1.02 / Math.max(1.05, L))));
      const segs = 40;
      const pts = [];
      for (let s = 0; s <= segs; s++) {
        const th = minT + (s / segs) * (Math.PI - 2 * minT);
        const st = Math.sin(th);
        const ct = Math.cos(th);
        const r = L * st * st;
        pts.push([r * st * cosAz * flareY, r * ct + magOffsetY * (1.0 - shellFrac * 0.5), r * st * sinAz * compressZ]);
      }
      addCurveSegs(pts, false, flRng() * 100.0);
    }
    const TAIL_LINES = 56;
    for (let i = 0; i < TAIL_LINES; i++) {
      const hemi = i % 2 === 0 ? 1 : -1;
      const az = flRng() * Math.PI * 2;
      const polarLat = 0.20 + flRng() * 0.28;
      const x0 = 1.06 * Math.sin(polarLat) * Math.cos(az);
      const y0 = 1.06 * Math.cos(polarLat) * hemi;
      const z0 = 1.06 * Math.sin(polarLat) * Math.sin(az);
      const tLen = standoff * (3.8 + flRng() * 2.2);
      const spX = (0.32 + flRng() * 1.1) * standoff * 0.62 * Math.cos(az);
      const spY = hemi * (0.28 + flRng() * 0.8) * standoff * 0.54;
      const pts = [];
      const segs = 32;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        let tx = x0 + spX * Math.pow(u, 0.52);
        let ty = y0 + spY * Math.pow(u, 0.44);
        const tz = z0 + Math.pow(u, 0.85) * tLen;
        // Uranus & Neptune corkscrew helical magnetotail twist!
        if (corkscrewTwist > 0.01) {
          const tw = u * corkscrewTwist * Math.PI * 2.0;
          const ct = Math.cos(tw), st = Math.sin(tw);
          const nx = tx * ct - ty * st;
          ty = tx * st + ty * ct;
          tx = nx;
        }
        pts.push([tx, ty, tz]);
      }
      addCurveSegs(pts, true, flRng() * 100.0);
    }
  }
  const flGeo = new THREE.BufferGeometry();
  flGeo.setAttribute("position", new THREE.Float32BufferAttribute(flPos, 3));
  flGeo.setAttribute("aMeta", new THREE.Float32BufferAttribute(flMeta, 4));
  const flLineMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uMagFade, uDipoleAxis, uStormImpact: uStormShared, uColDeep, uColMid, uColCusp },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aMeta;
      uniform float uTime;
      uniform vec3 uDipoleAxis;
      uniform float uStormImpact;
      varying float vAlpha;
      varying float vPolar;
      varying float vTail;
      varying float vPulse;
      ${MAG_NOISE_GLSL}
      void main() {
        float r0 = length(position);
        float wobbleW = mix(1.0 - smoothstep(2.6, 8.8, r0), 1.0 - smoothstep(1.2, 5.2, r0), aMeta.w) * 0.90;
        vec3 p = applyDipoleWobble(position, uDipoleAxis, wobbleW);
        float storm = clamp(uStormImpact, 0.0, 2.0);
        float tailMask = aMeta.w * smoothstep(0.08, 0.65, aMeta.x) + (1.0 - aMeta.w) * sin(aMeta.x * 3.14159) * 0.34;
        // Traveling Alfvén wave transverse vibration along field lines
        p.x += sin(aMeta.x * 8.5 - uTime * (1.8 + storm * 4.2) + aMeta.z * 2.7) * (0.045 + storm * 0.10) * tailMask;
        p.y += cos(aMeta.x * 5.4 - uTime * (1.3 + storm * 3.0) + aMeta.z * 5.1) * (0.055 + storm * 0.10) * tailMask;
        // Traveling plasma energy pulse sliding from pole/equator down the line
        float flow = fract(aMeta.x - uTime * (0.26 + storm * 0.42) + fract(aMeta.z * 0.19));
        vPulse = pow(clamp(1.0 - abs(flow - 0.5) * 4.5, 0.0, 1.0), 2.4);
        vPolar = aMeta.y;
        vTail = aMeta.w;
        float footClosed = smoothstep(0.0, 0.14, aMeta.x) * smoothstep(1.0, 0.86, aMeta.x);
        float footTail = smoothstep(0.0, 0.18, aMeta.x) * (1.0 - smoothstep(0.56, 1.0, aMeta.x));
        float footFade = mix(footClosed, footTail, aMeta.w);
        float surfFade = smoothstep(1.05, 1.36, length(p));
        vAlpha = clamp((0.18 + aMeta.y * 0.36 + vPulse * 0.38) * footFade * surfFade * (1.0 + storm * 0.58), 0.0, 0.82);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uMagFade;
      uniform float uStormImpact;
      uniform vec3 uColDeep;
      uniform vec3 uColMid;
      uniform vec3 uColCusp;
      varying float vAlpha;
      varying float vPolar;
      varying float vTail;
      varying float vPulse;
      void main() {
        float a = vAlpha * clamp(uMagFade, 0.0, 1.0);
        if (a < 0.008) discard;
        vec3 col = mix(uColDeep, uColMid, clamp(vPulse * 0.62 + vTail * 0.28, 0.0, 1.0));
        col = mix(col, uColCusp, clamp(vPolar * 0.58 + uStormImpact * 0.16 * vPolar + vPulse * 0.28, 0.0, 0.88));
        gl_FragColor = vec4(col * a * 1.18, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  flMats.push(flLineMat);
  const flLines = new THREE.LineSegments(flGeo, flLineMat);
  flLines.frustumCulled = false;
  windGroup.add(flLines);

  // 3. Nested Volumetric Bow-Shock & Magnetosheath Paraboloid Shell
  const shockProfile = [];
  const sSteps = 84;
  for (let k = 0; k <= sSteps; k++) {
    const u = k / sSteps;
    const t = u * u;
    const z = -standoff + t * (magR * 3.8);
    const rad = Math.sqrt(Math.max(0, t * (magR * 3.8) * standoff * 1.56));
    shockProfile.push(new THREE.Vector2(rad, z));
  }
  const shockGeo = new THREE.LatheGeometry(shockProfile, 84);
  shockGeo.computeVertexNormals();
  shockGeo.rotateX(Math.PI * 0.5);
  const shockMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uMagFade,
      uColor: { value: dipoleColor },
      uStormImpact: uStormShared,
      uColDeep, uColMid, uColCusp,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uTime;
      uniform float uStormImpact;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying vec3 vLocal;
      void main() {
        vUv = uv;
        float storm = clamp(uStormImpact, 0.0, 2.0);
        // Subtle magnetopause breathing oscillation in response to dynamic pressure fluctuations
        float breath = 1.0 + sin(uTime * 1.15) * (0.018 + storm * 0.025);
        vec3 p = position * breath;
        vLocal = normalize(p + vec3(0.0, 0.0, 0.001));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime;
      uniform float uMagFade;
      uniform vec3 uColor;
      uniform float uStormImpact;
      uniform vec3 uColDeep;
      uniform vec3 uColMid;
      uniform vec3 uColCusp;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying vec3 vLocal;
      ${MAG_NOISE_GLSL}
      void main() {
        float fade = clamp(uMagFade, 0.0, 1.0);
        if (fade < 0.004) discard;
        float t = vUv.y;
        float storm = clamp(uStormImpact, 0.0, 2.0);
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.75);
        float nose = exp(-t * 3.8);
        float tailFade = 1.0 - smoothstep(0.28, 1.0, t);

        float w = mFbm(vec3(vLocal.xy * 3.2, t * 4.5 - uTime * (0.45 + storm * 0.85)));
        float smoke = mFbm(vec3(vLocal.xy * 6.8 + vec2(w * 1.3), t * 6.2 - uTime * (0.62 + storm * 1.1)));
        float fold = pow(clamp(smoke, 0.0, 1.0), 1.45);
        float softNose = smoothstep(0.02, 0.14, t + fold * 0.06);

        vec3 planetSheath = mix(uColDeep, uColCusp, fresnel * 0.72 + fold * 0.38);
        vec3 solarAmber = vec3(0.92, 0.52, 0.18);
        vec3 shockCol = mix(planetSheath, solarAmber, clamp(nose * 0.36 * (1.0 + storm * 0.42), 0.0, 0.58));
        float a = clamp((fresnel * 0.72 + nose * 0.24) * (0.28 + 1.02 * fold) * softNose * tailFade * (0.42 + storm * 0.45) * fade, 0.0, 0.54);
        if (a < 0.004) discard;
        gl_FragColor = vec4(shockCol * a * (1.45 + storm * 0.45), a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  windGroup.add(new THREE.Mesh(shockGeo, shockMat));

  // Outer billowing amber solar-wind collision shroud immediately sunward of the bow shock nose (-Z)
  const windCloudGeo = new THREE.SphereGeometry(standoff * 1.52, 42, 30);
  windCloudGeo.scale(1.55, 1.38, 0.85);
  windCloudGeo.translate(0, 0, -standoff * 1.52);
  const windCloudMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uMagFade, uStormImpact: uStormShared },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      void main() {
        vLocal = position / max(1e-3, length(position));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime;
      uniform float uMagFade;
      uniform float uStormImpact;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      ${MAG_NOISE_GLSL}
      void main() {
        float fade = clamp(uMagFade, 0.0, 1.0);
        if (fade < 0.004) discard;
        float ndv = max(0.0, dot(normalize(vNormalV), normalize(vViewDir)));
        float billow = mFbm(vLocal * 3.8 + vec3(uTime * 0.14, 0.0, uTime * 0.28));
        float softFade = pow(ndv, 3.2);
        float a = softFade * (0.35 + 0.95 * billow) * (0.28 + uStormImpact * 0.30) * fade;
        if (a < 0.004) discard;
        vec3 amber = mix(vec3(0.56, 0.24, 0.05), vec3(0.95, 0.54, 0.16), billow);
        gl_FragColor = vec4(amber * a * 1.38, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  windGroup.add(new THREE.Mesh(windCloudGeo, windCloudMat));

  const flMatProxy = {
    uniforms: {
      uStormImpact: uStormShared,
      uMagFade,
      uDipoleAxis,
    },
  };

  magGroup.add(dipoleGroup);
  magGroup.add(windGroup);
  return { magGroup, dipoleGroup, windGroup, moonFlux, shockMat, windPtsMat: null, flMat: flMatProxy, windCloudMat, uMagFade, uDipoleAxis, uStormShared, fade: 0.0 };
}

// 5B. Moon Electrodynamic Shields:
//   - Ganymede: intrinsic tilted dipole mini-magnetosphere nested inside Jupiter's magnetosphere.
//   - Europa & Callisto: induced subsurface salty-ocean magnetic eddy loops pulsing with Jupiter's field sweep.
function createMoonInducedShield(THREE, moonId, spectralBus) {
  const group = new THREE.Group();
  group.visible = false;
  const uTime = spectralBus ? spectralBus.uniforms.uTime : { value: 0 };
  const uMagFade = { value: 0.0 };
  const isEuropa = moonId === "europa";
  const colHex = isEuropa ? 0x38bdf8 : 0x67e8f9;
  const col2Hex = isEuropa ? 0x818cf8 : 0x2dd4bf;
  const rng = makeRng(isEuropa ? 51109 : 77213);
  const pos = [];
  const meta = []; // (u, seed)
  const LOOP_COUNT = 26;
  for (let i = 0; i < LOOP_COUNT; i++) {
    const az = (i / LOOP_COUNT) * Math.PI * 2 + (rng() - 0.5) * 0.16;
    const peakR = 1.48 + rng() * 0.88;
    const span = 1.1 + rng() * 0.85;
    const tilt = (rng() - 0.5) * 0.48;
    const seed = rng() * 100.0;
    const segs = 22;
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const th = (u - 0.5) * Math.PI * 0.88 * (span / 1.5);
      const r = 1.06 + (peakR - 1.06) * Math.pow(Math.cos(th), 1.15);
      const x = r * Math.cos(th) * Math.cos(az);
      const z = r * Math.cos(th) * Math.sin(az);
      const y = r * Math.sin(th) + Math.sin(az) * tilt * r * 0.3;
      pts.push([x, y, z]);
    }
    for (let k = 1; k < pts.length; k++) {
      pos.push(...pts[k - 1], ...pts[k]);
      meta.push((k - 1) / segs, seed, k / segs, seed);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aMeta", new THREE.Float32BufferAttribute(meta, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uMagFade,
      uColA: { value: new THREE.Color(colHex) },
      uColB: { value: new THREE.Color(col2Hex) },
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec2 aMeta;
      uniform float uTime;
      varying float vAlpha;
      varying float vU;
      void main() {
        vU = aMeta.x;
        // Pulsing induced eddy currents as Jupiter's tilted magnetosphere sweeps past!
        float sweep = 0.55 + 0.45 * sin(uTime * 1.65 + aMeta.y * 0.14);
        float foot = smoothstep(0.0, 0.15, aMeta.x) * smoothstep(1.0, 0.85, aMeta.x);
        float pulse = pow(clamp(1.0 - abs(fract(aMeta.x - uTime * 0.65 + fract(aMeta.y * 0.21)) - 0.5) * 4.0, 0.0, 1.0), 2.0);
        vAlpha = foot * sweep * (0.42 + pulse * 0.52);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uMagFade;
      uniform vec3 uColA;
      uniform vec3 uColB;
      varying float vAlpha;
      varying float vU;
      void main() {
        float a = vAlpha * clamp(uMagFade, 0.0, 1.0);
        if (a < 0.006) discard;
        vec3 col = mix(uColA, uColB, sin(vU * 3.14159));
        gl_FragColor = vec4(col * a * 1.55, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  group.add(lines);

  // Faint ocean-induction plasma shell around moon
  const shellGeo = new THREE.SphereGeometry(1.52, 32, 24);
  const shellMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uMagFade, uCol: { value: new THREE.Color(colHex) } },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime;
      uniform float uMagFade;
      uniform vec3 uCol;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float fade = clamp(uMagFade, 0.0, 1.0);
        if (fade < 0.004) discard;
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
        float breath = 0.72 + 0.28 * sin(uTime * 1.65);
        float a = rim * 0.28 * breath * fade;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uCol * a * 1.4, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(shellGeo, shellMat));
  return { magGroup: group, windGroup: group, isInducedMoon: true, uMagFade, fade: 0.0 };
}

// 6. Comet Coma & Twin Tail (Ion + Dust) Volumetric Shaders + Sparkling Dust Stream.
function createCometComaMaterial(THREE, spectralBus) {
  const vertexShader = `
    #include <common>
    #include <logdepthbuf_pars_vertex>
    varying vec3 vNormalV;
    varying vec3 vViewDir;
    varying vec3 vLocalDir;
    void main() {
      vLocalDir = normalize(position);
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vNormalV = normalize(normalMatrix * normal);
      vViewDir = normalize(-mvPos.xyz);
      gl_Position = projectionMatrix * mvPos;
      #include <logdepthbuf_vertex>
    }
  `;
  const fragmentShader = `
    #include <common>
    #include <logdepthbuf_pars_fragment>

    uniform float uOpacity;
    uniform float uTime;

    varying vec3 vNormalV;
    varying vec3 vViewDir;
    varying vec3 vLocalDir;

    ${COMMON_SOLAR_GLSL}
    ${PLANET_SPECTRAL_GLSL}

    void main() {
      float ndv = max(0.0, dot(normalize(vNormalV), normalize(vViewDir)));
      // Intense star-like inner coma core + expansive cyanogen/hydrogen outer halo.
      float core = pow(ndv, 5.5);
      float midHalo = pow(ndv, 2.2);
      float outerHalo = pow(ndv, 1.15) * 0.32;
      float jets = 0.86 + 0.14 * sin(vLocalDir.x * 11.0 + uTime * 0.9) * cos(vLocalDir.y * 9.0 - uTime * 0.7);
      float pulse = (0.94 + 0.06 * sin(uTime * 1.6)) * jets;

      vec3 outerCol = vec3(0.28, 0.76, 0.98); // CN/C2 cyan-emerald coma envelope
      vec3 midCol = vec3(0.76, 0.92, 1.0);
      vec3 coreCol = vec3(1.0, 0.98, 0.94);
      vec3 vis = (outerCol * outerHalo + midCol * midHalo * 0.78 + coreCol * core * 1.95) * pulse;

      vec3 col = vis * uSpecVisible;
      col += thermalRamp(0.35 + midHalo * 0.58) * (midHalo + core) * 0.95 * uSpecIR;
      col += vec3(1.0, 0.22, 0.16) * (midHalo + core) * 0.95 * uSpecHalpha;
      col += vec3(0.35, 0.78, 1.0) * (midHalo + core) * 1.35 * uSpecEUV;
      col += vec3(1.0, 0.52, 0.28) * (midHalo + core) * 0.95 * uSpecCorona;

      float a = clamp((outerHalo + midHalo * 0.75 + core) * uOpacity, 0.0, 0.96);
      if (a < 0.003) discard;
      gl_FragColor = vec4(col * uOpacity, a);
      #include <logdepthbuf_fragment>
    }
  `;

  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uOpacity: { value: 0.0 },
      uSpecVisible: spectralBus.uniforms.uSpecVisible,
      uSpecIR: spectralBus.uniforms.uSpecIR,
      uSpecHalpha: spectralBus.uniforms.uSpecHalpha,
      uSpecEUV: spectralBus.uniforms.uSpecEUV,
      uSpecCorona: spectralBus.uniforms.uSpecCorona,
      uSensorGain: spectralBus.uniforms.uSensorGain,
      uTime: spectralBus.uniforms.uTime,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function createCometTailMaterial(THREE, isIon, spectralBus) {
  const vertexShader = `
    #include <common>
    #include <logdepthbuf_pars_vertex>
    varying vec2 vUv;
    varying vec3 vNormalV;
    varying vec3 vViewDir;
    void main() {
      vUv = uv;
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vNormalV = normalize(normalMatrix * normal);
      vViewDir = normalize(-mvPos.xyz);
      gl_Position = projectionMatrix * mvPos;
      #include <logdepthbuf_vertex>
    }
  `;
  const fragmentShader = `
    #include <common>
    #include <logdepthbuf_pars_fragment>

    uniform float uOpacity;
    uniform float uIsIon;
    uniform float uTime;

    varying vec2 vUv;
    varying vec3 vNormalV;
    varying vec3 vViewDir;

    ${COMMON_SOLAR_GLSL}
    ${PLANET_SPECTRAL_GLSL}

    void main() {
      // vUv.y = 0 at nucleus -> 1 at tail tip; vUv.x = 0..1 across width.
      float along = vUv.y;
      float across = abs(vUv.x - 0.5) * 2.0;

      // Soft view-angle weighting so 3-plane crossed ribbons blend volumetrically without hard edge seams.
      float facing = 0.25 + 0.75 * pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.4);

      float radial = exp(-across * across * (uIsIon > 0.5 ? 6.2 : 3.2));
      float spine = exp(-across * across * (uIsIon > 0.5 ? 28.0 : 12.0)) * (uIsIon > 0.5 ? 0.55 : 0.22);
      // Connect seamlessly right into the coma center (zero dark gap between coma and tail!).
      float headFade = smoothstep(0.0, 0.0022, along);
      float tailFade = pow(max(0.0, 1.0 - along), uIsIon > 0.5 ? 1.55 : 1.32);

      float streamer = 1.0;
      if (uIsIon > 0.5) {
        // Animated solar-wind CO+ plasma filaments & magnetic disconnection ripples streaming outward.
        float f1 = 0.64 + 0.36 * sin(across * 18.0 + along * 11.0 - uTime * 2.8);
        float f2 = 0.76 + 0.24 * cos(across * 31.0 - along * 15.0 - uTime * 4.1);
        float wave = 0.86 + 0.14 * sin(along * 24.0 - uTime * 3.4);
        streamer = f1 * f2 * wave;
      } else {
        // Broad striated golden dust synchrone bands curving softly along the tail.
        float bands = 0.82 + 0.18 * sin(across * 8.0 - along * 5.0 + sin(along * 7.0) * 0.5);
        streamer = bands;
      }

      // Per-plane energy normalization (3 overlapping additive planes -> scale down so tails stay gossamer, never blown-out white!)
      float energy = (radial * 0.42 + spine * 0.38) * headFade * tailFade * streamer * facing;
      if (energy * uOpacity < 0.0015) discard;

      vec3 vis = uIsIon > 0.5
        ? mix(vec3(0.14, 0.48, 1.0), vec3(0.56, 0.86, 1.0), pow(tailFade, 0.55))
        : mix(vec3(0.88, 0.62, 0.34), vec3(1.0, 0.90, 0.72), pow(tailFade, 0.55));

      vec3 col = vis * uSpecVisible;
      // Dust tail shines warmly in Infrared; ion plasma shines in EUV & H-alpha.
      col += thermalRamp(0.28 + tailFade * 0.52) * (uIsIon > 0.5 ? 0.35 : 1.15) * uSpecIR;
      col += vec3(1.0, 0.22, 0.16) * (uIsIon > 0.5 ? 0.95 : 0.34) * uSpecHalpha;
      col += vec3(0.32, 0.78, 1.0) * (uIsIon > 0.5 ? 1.45 : 0.16) * uSpecEUV;
      col += vec3(1.0, 0.48, 0.24) * 0.85 * uSpecCorona;

      vec3 finalCol = acesFilmic(col * energy * uOpacity * 1.15);
      gl_FragColor = vec4(finalCol, clamp(energy * uOpacity, 0.0, 0.85));
      #include <logdepthbuf_fragment>
    }
  `;

  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uOpacity: { value: 0.0 },
      uIsIon: { value: isIon ? 1.0 : 0.0 },
      uSpecVisible: spectralBus.uniforms.uSpecVisible,
      uSpecIR: spectralBus.uniforms.uSpecIR,
      uSpecHalpha: spectralBus.uniforms.uSpecHalpha,
      uSpecEUV: spectralBus.uniforms.uSpecEUV,
      uSpecCorona: spectralBus.uniforms.uSpecCorona,
      uSensorGain: spectralBus.uniforms.uSensorGain,
      uTime: spectralBus.uniforms.uTime,
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

// Build 3-plane 60° star-crossed volumetric tapered ribbon geometry extending along +Z (0 -> 1).
function createTailRibbonGeometry(THREE, baseWidth, tipWidth, curveX = 0) {
  const segs = 32;
  const positions = [];
  const uvs = [];
  const indices = [];
  const planeAngles = [0, Math.PI / 3, (2 * Math.PI) / 3];

  for (let p = 0; p < planeAngles.length; p++) {
    const ang = planeAngles[p];
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const baseVertex = positions.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const w = baseWidth + (tipWidth - baseWidth) * Math.pow(t, 0.72);
      const cx = curveX * t * t;
      const z = t;
      positions.push(
        cx - w * cosA, -w * sinA, z,
        cx + w * cosA,  w * sinA, z,
      );
      uvs.push(0, t, 1, t);
    }
    for (let i = 0; i < segs; i++) {
      const a = baseVertex + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Sparkling GPU-animated ice & dust grain stream flowing along each comet's curved dust tail.
function createCometDustParticles(THREE, seed, spectralBus) {
  const count = 260;
  const rng = makeRng(seed + 919);
  const seeds = new Float32Array(count * 3); // (t0, radialOffset, angle)
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    seeds[i * 3 + 0] = rng(); // phase along tail
    seeds[i * 3 + 1] = Math.pow(rng(), 0.75); // radial spread
    seeds[i * 3 + 2] = rng() * Math.PI * 2; // azimuth around tail axis
    sizes[i] = 1.2 + Math.pow(rng(), 2.4) * 2.8;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0.0 },
      uTime: spectralBus.uniforms.uTime,
      uSpecVisible: spectralBus.uniforms.uSpecVisible,
      uSpecIR: spectralBus.uniforms.uSpecIR,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 aSeed;
      attribute float aSize;
      uniform float uTime;
      varying float vFade;
      void main() {
        float t = fract(aSeed.x + uTime * 0.065);
        float spread = (0.04 + 0.36 * pow(t, 0.78)) * aSeed.y;
        float cx = 0.34 * t * t;
        vec3 p = vec3(
          cx + cos(aSeed.z) * spread,
          sin(aSeed.z) * spread * 0.75,
          t
        );
        vFade = smoothstep(0.0, 0.06, t) * pow(1.0 - t, 1.35);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * (0.7 + 0.6 * (1.0 - t)), 1.0, 4.2);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uOpacity;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      varying float vFade;
      void main() {
        vec2 d = gl_PointCoord - vec2(0.5);
        float r2 = dot(d, d);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 18.0);
        float a = soft * vFade * uOpacity;
        if (a < 0.004) discard;
        vec3 col = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.88, 0.68), 0.62) * (uSpecVisible + uSpecIR * 0.9);
        gl_FragColor = vec4(col * a, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  return { pts, mat };
}

// 7. Debris Belt Point Cloud (Main Asteroid Belt & Kuiper Belt) with Floating-Origin Float64 coords.
function createDebrisBelt(THREE, opts, spectralBus) {
  const count = opts.count;
  const rng = makeRng(opts.seed);

  const radiiKm = new Float64Array(count);
  const angles0 = new Float64Array(count);
  const angSpeeds = new Float64Array(count);
  const yHeightsKm = new Float64Array(count);
  const posFloat32 = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  const cBase = new THREE.Color(opts.baseColor);
  const cAlt = new THREE.Color(opts.altColor);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const u = rng();
    const rAu = opts.innerAu + (opts.outerAu - opts.innerAu) * u;
    const rKm = rAu * AU_KM;
    const theta = rng() * Math.PI * 2;
    // Gaussian-ish inclination spread around the ecliptic plane.
    const g = (rng() + rng() + rng() - 1.5) * 0.667;
    const incRad = g * opts.maxIncDeg * DEG2RAD;
    const yKm = rKm * Math.sin(incRad);

    radiiKm[i] = rKm * Math.cos(incRad);
    angles0[i] = theta;
    // Kepler's 3rd law angular rate (rad/day): omega = 2*pi / (365.25 * rAu^1.5).
    angSpeeds[i] = (Math.PI * 2) / (365.25 * Math.pow(rAu, 1.5));
    yHeightsKm[i] = yKm;

    tmpCol.copy(cBase).lerp(cAlt, rng());
    const shade = 0.55 + rng() * 0.55;
    colors[i * 3] = tmpCol.r * shade;
    colors[i * 3 + 1] = tmpCol.g * shade;
    colors[i * 3 + 2] = tmpCol.b * shade;
    sizes[i] = opts.minSize + Math.pow(rng(), 2.2) * (opts.maxSize - opts.minSize);
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(posFloat32, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", posAttr);
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));

  const vertexShader = `
    #include <common>
    #include <logdepthbuf_pars_vertex>

    attribute vec3 aColor;
    attribute float aSize;
    varying vec3 vColor;

    void main() {
      vColor = aColor;
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPos;
      gl_PointSize = clamp(aSize, 1.0, 5.5);
      #include <logdepthbuf_vertex>
    }
  `;

  const fragmentShader = `
    #include <common>
    #include <logdepthbuf_pars_fragment>

    uniform float uOpacity;
    uniform float uIsKuiper;
    varying vec3 vColor;

    ${COMMON_SOLAR_GLSL}
    ${PLANET_SPECTRAL_GLSL}

    void main() {
      vec2 d = gl_PointCoord - vec2(0.5);
      float r2 = dot(d, d);
      if (r2 > 0.25) discard;
      float soft = smoothstep(0.25, 0.02, r2);

      vec3 col = vColor * uSpecVisible;
      // Dusty belts glow warmly in Infrared!
      col += thermalRamp(uIsKuiper > 0.5 ? 0.22 : 0.44) * 1.15 * uSpecIR;
      col += vec3(0.95, 0.22, 0.16) * 0.28 * uSpecHalpha;
      col += vec3(0.22, 0.48, 0.92) * 0.08 * uSpecEUV;
      col += vec3(1.0, 0.48, 0.24) * 0.72 * uSpecCorona;

      gl_FragColor = vec4(col, soft * uOpacity);
      #include <logdepthbuf_fragment>
    }
  `;

  const mat = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uOpacity: { value: opts.baseOpacity },
      uIsKuiper: { value: opts.isKuiper ? 1.0 : 0.0 },
      uSpecVisible: spectralBus.uniforms.uSpecVisible,
      uSpecIR: spectralBus.uniforms.uSpecIR,
      uSpecHalpha: spectralBus.uniforms.uSpecHalpha,
      uSpecEUV: spectralBus.uniforms.uSpecEUV,
      uSpecCorona: spectralBus.uniforms.uSpecCorona,
      uSensorGain: spectralBus.uniforms.uSensorGain,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;

  return {
    points,
    mat,
    posAttr,
    posFloat32,
    count,
    radiiKm,
    angles0,
    angSpeeds,
    yHeightsKm,
    baseOpacity: opts.baseOpacity,
    innerAu: opts.innerAu,
    outerAu: opts.outerAu,
  };
}

// Helper: sample a closed Keplerian orbit into a Float64Array(segments * 3) in km
// using uniform eccentric anomaly E so perihelion stays razor-smooth even for eccentric orbits.
function samplePlanetOrbitKm(elements, jd, segments, outArray) {
  const T = (jd - J2000_JD) / 36525.0;
  const aKm = (elements.a + (elements.aDot || 0) * T) * AU_KM;
  const e = elements.e + (elements.eDot || 0) * T;
  const incDeg = elements.I + (elements.IDot || 0) * T;
  const nodeDeg = elements.longNode + (elements.longNodeDot || 0) * T;
  const wBarDeg = elements.longPeri + (elements.longPeriDot || 0) * T;
  const argPeriDeg = wBarDeg - nodeDeg;

  const tmp = new Float64Array(3);
  for (let i = 0; i < segments; i++) {
    const E = (i / segments) * Math.PI * 2;
    const cosE = Math.cos(E);
    const sinE = Math.sin(E);
    const nu = Math.atan2(Math.sqrt(Math.max(0, 1 - e * e)) * sinE, cosE - e);
    evalKeplerAtNu(aKm, e, incDeg, nodeDeg, argPeriDeg, nu, tmp);
    outArray[i * 3] = tmp[0];
    outArray[i * 3 + 1] = tmp[1];
    outArray[i * 3 + 2] = tmp[2];
  }
}

function evalStandishPhase(elements, jd) {
  const T = (jd - J2000_JD) / 36525.0;
  const e = elements.e + (elements.eDot || 0) * T;
  const L = (elements.L + (elements.LDot || 0) * T) * DEG2RAD;
  const wBar = (elements.longPeri + (elements.longPeriDot || 0) * T) * DEG2RAD;
  const E = solveKeplerRad(L - wBar, e);
  const p = (E / (Math.PI * 2)) % 1;
  return p < 0 ? p + 1 : p;
}

function evalCometPhase(comet, jd) {
  const daysSincePeri = jd - comet.tpJd;
  const M = ((daysSincePeri / comet.periodDays) * Math.PI * 2) % (Math.PI * 2);
  const E = solveKeplerRad(M, comet.e);
  const p = (E / (Math.PI * 2)) % 1;
  return p < 0 ? p + 1 : p;
}

function sampleCometOrbitKm(comet, segments, outArray) {
  const aKm = comet.aAu * AU_KM;
  const tmp = new Float64Array(3);
  for (let i = 0; i < segments; i++) {
    // Cluster samples densely near perihelion (eccentric anomaly uniform sampling!) so
    // highly eccentric orbits (e > 0.96) remain smooth around the Sun.
    const E = (i / segments) * Math.PI * 2;
    const cosE = Math.cos(E);
    const sinE = Math.sin(E);
    const nu = Math.atan2(Math.sqrt(Math.max(0, 1 - comet.e * comet.e)) * sinE, cosE - comet.e);
    evalKeplerAtNu(aKm, comet.e, comet.incDeg, comet.nodeDeg, comet.argPeriDeg, nu, tmp);
    outArray[i * 3] = tmp[0];
    outArray[i * 3 + 1] = tmp[1];
    outArray[i * 3 + 2] = tmp[2];
  }
}

function sampleMoonOrbitOffsetsKm(moon, hostPoleVec3, segments, outArray) {
  const tmp = new Float64Array(3);
  const baseJd = J2000_JD;
  for (let i = 0; i < segments; i++) {
    const sampleJd = baseJd + (i / segments) * moon.periodDays;
    evalMoonOffsetKm(moon, hostPoleVec3, sampleJd, tmp);
    outArray[i * 3] = tmp[0];
    outArray[i * 3 + 1] = tmp[1];
    outArray[i * 3 + 2] = tmp[2];
  }
}

// Project a Float64 orbit array (with optional host offset) into a Float32 BufferAttribute.
// Uses camera-far safe limit (1.6e9) instead of FAR_CLAMP_UNITS (1e8) so ellipses NEVER bend or kink!
const ORBIT_FAR_LIMIT = 1.6e9;
const TEXTBOOK_ORBIT_AU = {
  mercury: 0.48,
  venus: 0.72,
  earth: 0.96,
  mars: 1.22,
  ceres: 1.40,
  jupiter: 1.68,
  saturn: 2.18,
  uranus: 2.64,
  neptune: 3.04,
  pluto: 3.42,
  haumea: 3.64,
  makemake: 3.84,
  eris: 4.10,
};

function getTextbookRadiusAu(id, realAu) {
  if (id && Object.prototype.hasOwnProperty.call(TEXTBOOK_ORBIT_AU, id)) {
    return TEXTBOOK_ORBIT_AU[id];
  }
  if (realAu <= 1.524) return 0.48 + (realAu - 0.387) * 0.65;
  if (realAu <= 30.07) return 1.22 + Math.pow((realAu - 1.524) / 28.546, 0.55) * 1.82;
  return 3.04 + Math.pow(realAu - 30.07, 0.48) * 0.24;
}

function evalTextbookPosKm(id, realPosKm, outKm) {
  const realAu = Math.hypot(realPosKm[0], realPosKm[1], realPosKm[2]) / AU_KM;
  if (realAu < 0.02) {
    outKm[0] = realPosKm[0];
    outKm[1] = realPosKm[1];
    outKm[2] = realPosKm[2];
    return outKm;
  }
  const targetKm = getTextbookRadiusAu(id, realAu) * AU_KM;
  const xzLen = Math.hypot(realPosKm[0], realPosKm[2]);
  if (xzLen > 1e-6) {
    const s = targetKm / xzLen;
    outKm[0] = realPosKm[0] * s;
    outKm[1] = 0;
    outKm[2] = realPosKm[2] * s;
  } else {
    outKm[0] = targetKm;
    outKm[1] = 0;
    outKm[2] = 0;
  }
  return outKm;
}

const _tbOrbitPt = [0, 0, 0];
function projectOrbitTrack(samplesKm, hostOffsetKm, originX, originY, originZ, invKmPerUnit, outFloat32, attr, illusCompress = 0.0, bodyId = null) {
  const hx = hostOffsetKm ? hostOffsetKm[0] : 0;
  const hy = hostOffsetKm ? hostOffsetKm[1] : 0;
  const hz = hostOffsetKm ? hostOffsetKm[2] : 0;
  const n = samplesKm.length / 3;
  for (let i = 0; i < n; i++) {
    const j = i * 3;
    let sx = samplesKm[j] + hx;
    let sy = samplesKm[j + 1] + hy;
    let sz = samplesKm[j + 2] + hz;
    if (illusCompress > 0.002 && !hostOffsetKm) {
      _tbOrbitPt[0] = sx;
      _tbOrbitPt[1] = sy;
      _tbOrbitPt[2] = sz;
      evalTextbookPosKm(bodyId, _tbOrbitPt, _tbOrbitPt);
      sx += (_tbOrbitPt[0] - sx) * illusCompress;
      sy += (_tbOrbitPt[1] - sy) * illusCompress;
      sz += (_tbOrbitPt[2] - sz) * illusCompress;
    }
    const ux = (sx - originX) * invKmPerUnit;
    const uy = (sy - originY) * invKmPerUnit;
    const uz = (sz - originZ) * invKmPerUnit;
    const d = Math.hypot(ux, uy, uz);
    if (d > ORBIT_FAR_LIMIT) {
      const s = ORBIT_FAR_LIMIT / d;
      outFloat32[j] = ux * s;
      outFloat32[j + 1] = uy * s;
      outFloat32[j + 2] = uz * s;
    } else {
      outFloat32[j] = ux;
      outFloat32[j + 1] = uy;
      outFloat32[j + 2] = uz;
    }
  }
  // Close the seam cleanly on vertex n = vertex 0 (using Line instead of LineLoop prevents phase-wrap jump!)
  outFloat32[n * 3] = outFloat32[0];
  outFloat32[n * 3 + 1] = outFloat32[1];
  outFloat32[n * 3 + 2] = outFloat32[2];
  attr.needsUpdate = true;
}

function createOrbitLine(THREE, segments, colorHex, opacity) {
  // segments + 1 vertices so phase runs cleanly from 0.0 -> 1.0 with zero wrap-around artifact.
  const vertCount = segments + 1;
  const arr = new Float32Array(vertCount * 3);
  const phases = new Float32Array(vertCount);
  for (let i = 0; i < vertCount; i++) {
    phases[i] = i / segments;
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(arr, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", attr);
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uBodyPhase: { value: 0.0 },
      uTextbook: { value: 0.0 },
      uBodyPos: { value: new THREE.Vector3() },
      uBodyRadius: { value: 0.0 },
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float aPhase;
      uniform vec3 uBodyPos;
      uniform float uBodyRadius;
      varying float vPhase;
      varying float vCamFade;
      varying float vBodyClear;
      void main() {
        vPhase = aPhase;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * wp;
        float camDist = length(mv.xyz);
        // Smoothly fade out vertices near the camera lens so lines never clip harshly.
        vCamFade = smoothstep(0.18, 0.95, camDist);
        // Smoothly clear the body's physical sphere + atmosphere so the line never stabs into the planet.
        float distToBody = length(wp.xyz - uBodyPos);
        vBodyClear = smoothstep(uBodyRadius * 1.15, uBodyRadius * 2.65, distToBody);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uBodyPhase;
      uniform float uTextbook;
      varying float vPhase;
      varying float vCamFade;
      varying float vBodyClear;
      void main() {
        // Directional orbital wake: brightest right behind the planet, tapering gracefully around the ellipse.
        float behind = fract(uBodyPhase - vPhase);
        float wake = pow(clamp(1.0 - behind, 0.0, 1.0), 2.4);
        float aheadHint = exp(-pow(min(behind, 1.0 - behind) * 14.0, 2.0)) * 0.25;
        float wakeProfile = 0.20 + wake * 0.80 + aheadHint;
        float profile = mix(wakeProfile, 0.82 + wake * 0.18, clamp(uTextbook, 0.0, 1.0));
        float a = clamp(uOpacity * profile * vCamFade * vBodyClear, 0.0, 0.92);
        if (a < 0.004) discard;
        // Subtle luminance lift at the leading orbital wake for crisp legibility against deep space.
        vec3 col = mix(uColor, mix(uColor, vec3(1.0), 0.42), wake * 0.65);
        gl_FragColor = vec4(col, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;
  line.renderOrder = -1;
  return { line, mat, arr, attr };
}

export function createSolarSystemBodies(THREE, scene, loadTexture, spectralBus) {
  THREE_WRAP_REPEAT_CACHE = THREE.RepeatWrapping;

  const whiteFallback = createSolidTexture(THREE, 210, 210, 210, 255);
  const blackFallback = createSolidTexture(THREE, 0, 0, 0, 255);

  const majorSphereGeo = new THREE.SphereGeometry(1, 128, 96);
  const mediumSphereGeo = new THREE.SphereGeometry(1, 72, 48);
  const atmoSphereGeo = new THREE.SphereGeometry(1, 72, 48);
  const cloudSphereGeo = new THREE.SphereGeometry(1, 96, 64);
  const comaSphereGeo = new THREE.SphereGeometry(1, 32, 24);

  const upVec = new THREE.Vector3(0, 1, 0);
  const plusZ = new THREE.Vector3(0, 0, 1);

  const bodies = [];
  const bodiesById = Object.create(null);
  const moons = [];
  const comets = [];

  const bodyKindMap = {
    mercury: 0,
    venus: 2,
    earth: 1,
    mars: 3,
    jupiter: 4,
    saturn: 5,
    uranus: 6,
    neptune: 6,
    ceres: 0,
    pluto: 0,
  };

  // Build all non-Sun planets and dwarf planets from PLANETS.
  for (let i = 0; i < PLANETS.length; i++) {
    const cfg = PLANETS[i];
    if (cfg.id === "sun") continue;

    const poleArr = getPlanetPoleEcliptic(cfg);
    const poleVec3 = new THREE.Vector3(poleArr[0], poleArr[1], poleArr[2]).normalize();
    const poleQuat = new THREE.Quaternion().setFromUnitVectors(upVec, poleVec3);
    const oblateness = cfg.oblateness || 0;
    const flatY = 1.0 - oblateness;

    const group = new THREE.Group();
    group.name = `body_${cfg.id}`;
    const tiltGroup = new THREE.Group();
    tiltGroup.quaternion.copy(poleQuat);
    const spinGroup = new THREE.Group();
    tiltGroup.add(spinGroup);
    group.add(tiltGroup);
    scene.add(group);

    // Load textures with clean fallback.
    const dayMap = safeLoadTexture(loadTexture, cfg.texDay, cfg.fallbackTex) || whiteFallback;
    const nightMap = cfg.texNight ? safeLoadTexture(loadTexture, cfg.texNight, null) : null;
    const cloudMap = cfg.texClouds
      ? safeLoadTexture(loadTexture, cfg.texClouds, cfg.id === "earth" ? "earth_clouds.jpg" : null)
      : null;
    const surfaceMap = cfg.texSurface ? safeLoadTexture(loadTexture, cfg.texSurface, null) : null;

    const bodyKind = bodyKindMap[cfg.id] !== undefined ? bodyKindMap[cfg.id] : 0;
    const isRocky = !cfg.isGasGiant && cfg.id !== "venus" && cfg.id !== "earth";
    const roughness = cfg.id === "mercury" || cfg.isDwarf ? 0.92 : cfg.id === "mars" ? 0.78 : isRocky ? 0.55 : 0.14;
    const baseHeat = cfg.id === "venus"
      ? 0.86
      : cfg.id === "mercury"
        ? 0.56
        : cfg.id === "earth"
          ? 0.30
          : cfg.id === "mars"
            ? 0.22
            : cfg.id === "jupiter"
              ? 0.32
              : cfg.id === "saturn"
                ? 0.22
                : cfg.id === "uranus" || cfg.id === "neptune"
                  ? 0.06
                  : 0.03; // Cold outer dwarf planets (Pluto/Eris/Makemake/Haumea/Ceres) emit ~zero mid-IR!
    const internalHeat = cfg.atmo && cfg.atmo.irGlow ? cfg.atmo.irGlow : 0.01;
    const auroraAmp = cfg.atmo && cfg.atmo.aurora ? 1.0 : 0.0;

    // Precompute magnetic dipole axis in world Ecliptic frame (tilted from planet pole).
    const magTilt = (cfg.atmo && cfg.atmo.magTilt) || 0.0;
    const magLocal = new THREE.Vector3(Math.sin(magTilt), Math.cos(magTilt), 0).normalize();
    const magPoleWorld = magLocal.clone().applyQuaternion(poleQuat).normalize();

    const bumpStrength =
      cfg.id === "mercury" || cfg.isDwarf ? 2.85 :
      cfg.id === "mars" ? 2.45 :
      cfg.id === "earth" ? 1.55 :
      cfg.id === "jupiter" || cfg.id === "saturn" ? 0.72 :
      cfg.id === "venus" ? 0.45 : 0.35;

    const surfaceMat = createPlanetSurfaceMaterial(
      THREE,
      {
        map: dayMap,
        nightMap,
        cloudMap,
        surfaceMap,
        oblateness,
        bodyKind,
        roughness,
        albedoGain: cfg.id === "mercury" || cfg.id === "ceres" ? 1.85 : 1.5,
        bumpStrength,
        baseHeat,
        internalHeat,
        auroraAmp,
        hasRingShadow: Boolean(cfg.hasRings),
        ringInner: cfg.ringInnerR || 1.239,
        ringOuter: cfg.ringOuterR || 2.326,
      },
      spectralBus,
      blackFallback,
    );
    surfaceMat.uniforms.uPlanetPole.value.copy(poleVec3);
    surfaceMat.uniforms.uMagPole.value.copy(magPoleWorld);

    const mesh = new THREE.Mesh(cfg.isDwarf ? mediumSphereGeo : majorSphereGeo, surfaceMat);
    mesh.renderOrder = 0;
    spinGroup.add(mesh);

    // Earth elevated cloud sphere (1.008 * R).
    let cloudMesh = null;
    let cloudMat = null;
    if (cfg.id === "earth" && cloudMap) {
      cloudMat = createCloudMaterial(THREE, cloudMap, spectralBus);
      cloudMesh = new THREE.Mesh(cloudSphereGeo, cloudMat);
      cloudMesh.renderOrder = 1;
      tiltGroup.add(cloudMesh);
    }

    // Multi-step Rayleigh + Mie atmosphere shell.
    let atmoMesh = null;
    let atmoMat = null;
    const atmoOuterRatio = cfg.atmo ? 1.045 : 1.0;
    if (cfg.atmo) {
      atmoMat = createAtmosphereMaterial(
        THREE,
        { ...cfg.atmo, outerRatio: atmoOuterRatio },
        oblateness,
        spectralBus,
      );
      atmoMat.uniforms.uPlanetPole.value.copy(poleVec3);
      atmoMat.uniforms.uMagPole.value.copy(magPoleWorld);
      atmoMesh = new THREE.Mesh(atmoSphereGeo, atmoMat);
      atmoMesh.renderOrder = 2;
      tiltGroup.add(atmoMesh);
    }

    // Planetary rings (Saturn main rings + Uranus faint icy rings).
    let ringMesh = null;
    let ringMat = null;
    if (cfg.hasRings) {
      const rIn = cfg.ringInnerR || 1.239;
      const rOut = cfg.ringOuterR || 2.326;
      const ringGeo = createRadialRingGeometry(THREE, rIn, rOut, 180, 4);
      const ringTex = safeLoadTexture(loadTexture, "saturn_rings.png", null);
      if (ringTex) {
        ringTex.wrapS = THREE.ClampToEdgeWrapping;
        ringTex.wrapT = THREE.ClampToEdgeWrapping;
      }
      ringMat = createRingMaterial(
        THREE,
        {
          ringMap: ringTex,
          isUranus: false,
          ringInner: rIn,
          ringOuter: rOut,
          oblateness,
        },
        spectralBus,
        whiteFallback,
      );
      ringMat.uniforms.uPlanetPole.value.copy(poleVec3);
      ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.renderOrder = 3;
      tiltGroup.add(ringMesh);
    } else if (cfg.hasThinRings) {
      const rIn = 1.60;
      const rOut = 2.06;
      const ringGeo = createRadialRingGeometry(THREE, rIn, rOut, 140, 2);
      ringMat = createRingMaterial(
        THREE,
        { ringMap: null, isUranus: true, ringInner: rIn, ringOuter: rOut, oblateness },
        spectralBus,
        whiteFallback,
      );
      ringMat.uniforms.uPlanetPole.value.copy(poleVec3);
      ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.renderOrder = 3;
      tiltGroup.add(ringMesh);
    } else if (cfg.hasHaumeaRing) {
      const rIn = 1.68;
      const rOut = 2.02;
      const ringGeo = createRadialRingGeometry(THREE, rIn, rOut, 96, 2);
      ringMat = createRingMaterial(
        THREE,
        { ringMap: null, isUranus: true, ringInner: rIn, ringOuter: rOut, oblateness: 0 },
        spectralBus,
        whiteFallback,
      );
      ringMat.uniforms.uPlanetPole.value.copy(poleVec3);
      ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.renderOrder = 3;
      tiltGroup.add(ringMesh);
    }

    // Volumetric MHD Plasma Magnetosphere (bow shock, Van Allen belts, auroral plasma shells, solar wind & Io torus).
    let magObj = null;
    if (cfg.atmo && cfg.atmo.magR) {
      magObj = createMagnetosphere(THREE, cfg.atmo, spectralBus);
      const dipoleAnchor = new THREE.Group();
      dipoleAnchor.quaternion.copy(poleQuat);
      const dipoleSpin = new THREE.Group();
      magObj.magGroup.remove(magObj.dipoleGroup);
      dipoleSpin.add(magObj.dipoleGroup);
      dipoleAnchor.add(dipoleSpin);
      magObj.magGroup.add(dipoleAnchor);
      magObj.dipoleSpin = dipoleSpin;
      group.add(magObj.magGroup);
    }

    // Keplerian orbit track in Float64 km (high-res eccentric-anomaly sampled with directional wake).
    const orbitSegments = 360;
    const orbitSamplesKm = new Float64Array(orbitSegments * 3);
    samplePlanetOrbitKm(cfg.elements, J2000_JD, orbitSegments, orbitSamplesKm);
    const orbitObj = createOrbitLine(
      THREE,
      orbitSegments,
      cfg.orbitColor || 0x64748b,
      cfg.isDwarf ? 0.24 : 0.36,
    );
    scene.add(orbitObj.line);

    const bodyEntry = {
      id: cfg.id,
      name: cfg.name,
      type: cfg.type,
      cfg,
      radiusKm: cfg.radiusKm,
      oblateness,
      flatY,
      posKm: new Float64Array(3),
      poleVec: poleArr,
      poleVec3,
      poleQuat,
      magPoleWorld,
      group,
      tiltGroup,
      spinGroup,
      mesh,
      surfaceMat,
      cloudMesh,
      cloudMat,
      atmoMesh,
      atmoMat,
      atmoOuterRatio,
      ringMesh,
      ringMat,
      magObj,
      orbitLine: orbitObj.line,
      orbitMat: orbitObj.mat,
      orbitArr: orbitObj.arr,
      orbitAttr: orbitObj.attr,
      orbitSamplesKm,
      orbitSegments,
      lastOrbitEpochJd: J2000_JD,
      moons: [],
      distAu: cfg.elements.a,
      speedKmS: 0,
      renderPos: new THREE.Vector3(),
      renderRadius: 1,
    };

    bodies.push(bodyEntry);
    bodiesById[cfg.id] = bodyEntry;

    // Build all moons of this planet.
    const hostMoons = cfg.moons || [];
    for (let m = 0; m < hostMoons.length; m++) {
      const mCfg = hostMoons[m];
      const mGroup = new THREE.Group();
      mGroup.name = `moon_${mCfg.id}`;
      scene.add(mGroup);

      const mTex = mCfg.texDay
        ? safeLoadTexture(loadTexture, mCfg.texDay, mCfg.fallbackTex) || createProceduralMoonTexture(THREE, mCfg)
        : createProceduralMoonTexture(THREE, mCfg);

      const mGeo = mCfg.irregular
        ? createIrregularBodyGeometry(THREE, mCfg.irregular, stringSeed(mCfg.id), false)
        : mediumSphereGeo;

      const isTitan = mCfg.id === "titan";
      const isLuna = mCfg.id === "moon";
      const mMat = createPlanetSurfaceMaterial(
        THREE,
        {
          map: mTex,
          oblateness: 0,
          bodyKind: isTitan ? 2 : 7,
          roughness: isTitan ? 0.22 : 0.94,
          albedoGain: isLuna ? 1.75 : mCfg.id === "enceladus" ? 1.45 : 1.65,
          bumpStrength: isTitan ? 0.35 : 2.95,
          baseHeat: mCfg.id === "io" ? 0.26 : 0.08,
          internalHeat: mCfg.id === "io" ? 0.55 : 0.03,
          isLunarEclipse: isLuna,
          planetShineColor: cfg.orbitColor || 0x4ea8de,
        },
        spectralBus,
        blackFallback,
      );

      const mMesh = new THREE.Mesh(mGeo, mMat);
      mMesh.renderOrder = 0;
      mGroup.add(mMesh);

      // Titan orange photochemical haze shell.
      let mAtmoMesh = null;
      let mAtmoMat = null;
      const mAtmoRatio = 1.068;
      if (mCfg.hasHaze) {
        mAtmoMat = createAtmosphereMaterial(
          THREE,
          {
            rayleigh: [0.96, 0.64, 0.24],
            mie: [1.0, 0.62, 0.22],
            scaleH: 0.040,
            density: 1.35,
            irGlow: 0.42,
            outerRatio: mAtmoRatio,
          },
          0,
          spectralBus,
        );
        mAtmoMat.uniforms.uPlanetPole.value.copy(poleVec3);
        mAtmoMesh = new THREE.Mesh(atmoSphereGeo, mAtmoMat);
        mAtmoMesh.renderOrder = 2;
        mGroup.add(mAtmoMesh);
      }

      // Moon orbit track around host planet.
      const mOrbitSegs = 160;
      const mOrbitSamplesKm = new Float64Array(mOrbitSegs * 3);
      sampleMoonOrbitOffsetsKm(mCfg, poleArr, mOrbitSegs, mOrbitSamplesKm);
      const mOrbit = createOrbitLine(THREE, mOrbitSegs, 0x94a3b8, 0.26);
      scene.add(mOrbit.line);

      // Galilean moon electrodynamics:
      //   - Ganymede: intrinsic tilted dipole mini-magnetosphere (only moon with an active dynamo!)
      //   - Europa & Callisto: induced subsurface salty-ocean eddy magnetic shields
      let mMagObj = null;
      if (mCfg.id === "ganymede") {
        mMagObj = createMagnetosphere(THREE, {
          magKind: "mercury",
          magR: 3.4,
          magTilt: 0.18,
          magColors: [0x1e3a8a, 0x38bdf8, 0xc4b5fd],
          aurora: 0xa78bfa,
        }, spectralBus);
        mGroup.add(mMagObj.magGroup);
      } else if (mCfg.id === "europa" || mCfg.id === "callisto") {
        mMagObj = createMoonInducedShield(THREE, mCfg.id, spectralBus);
        mGroup.add(mMagObj.magGroup);
      }

      const moonEntry = {
        id: mCfg.id,
        name: mCfg.name,
        type: `Moon of ${cfg.name}`,
        cfg: mCfg,
        hostId: cfg.id,
        host: bodyEntry,
        radiusKm: mCfg.radiusKm,
        posKm: new Float64Array(3),
        offsetKm: new Float64Array(3),
        group: mGroup,
        mesh: mMesh,
        surfaceMat: mMat,
        atmoMesh: mAtmoMesh,
        atmoMat: mAtmoMat,
        atmoOuterRatio: mAtmoRatio,
        magObj: mMagObj,
        orbitLine: mOrbit.line,
        orbitMat: mOrbit.mat,
        orbitArr: mOrbit.arr,
        orbitAttr: mOrbit.attr,
        orbitSamplesKm: mOrbitSamplesKm,
        renderPos: new THREE.Vector3(),
        renderRadius: 1,
      };

      bodyEntry.moons.push(moonEntry);
      moons.push(moonEntry);
    }
  }

  // Build all iconic comets from COMETS with volumetric 3-plane twin tails & sparkling dust streams.
  const ionTailGeo = createTailRibbonGeometry(THREE, 0.008, 0.11, 0.0);
  const dustTailGeo = createTailRibbonGeometry(THREE, 0.014, 0.42, 0.36);

  for (let i = 0; i < COMETS.length; i++) {
    const cCfg = COMETS[i];
    const cGroup = new THREE.Group();
    cGroup.name = `comet_${cCfg.id}`;
    scene.add(cGroup);

    const nucSeed = stringSeed(cCfg.id);
    const nucGeo = createIrregularBodyGeometry(
      THREE,
      cCfg.id === "churyumov" ? [1.35, 0.85, 0.88] : [1.22, 0.86, 0.94],
      nucSeed,
      cCfg.id === "churyumov",
    );
    const nucTex = safeLoadTexture(loadTexture, "asteroid.jpg", null)
      || createProceduralMoonTexture(THREE, { id: cCfg.id, color: 0x4b4642 });

    const nucMat = createPlanetSurfaceMaterial(
      THREE,
      {
        map: nucTex,
        oblateness: 0,
        bodyKind: 0,
        roughness: 0.96,
        albedoGain: 1.45,
        bumpStrength: 3.1,
        baseHeat: 0.06,
        internalHeat: 0.02,
      },
      spectralBus,
      blackFallback,
    );
    const nucMesh = new THREE.Mesh(nucGeo, nucMat);
    nucMesh.renderOrder = 0;
    cGroup.add(nucMesh);

    const comaMat = createCometComaMaterial(THREE, spectralBus);
    const comaMesh = new THREE.Mesh(comaSphereGeo, comaMat);
    comaMesh.renderOrder = 4;
    cGroup.add(comaMesh);

    const ionMat = createCometTailMaterial(THREE, true, spectralBus);
    const ionMesh = new THREE.Mesh(ionTailGeo, ionMat);
    ionMesh.renderOrder = 4;
    cGroup.add(ionMesh);

    const dustMat = createCometTailMaterial(THREE, false, spectralBus);
    const dustMesh = new THREE.Mesh(dustTailGeo, dustMat);
    dustMesh.renderOrder = 4;
    cGroup.add(dustMesh);

    const dustStream = createCometDustParticles(THREE, nucSeed, spectralBus);
    cGroup.add(dustStream.pts);

    const cOrbitSegs = 384;
    const cOrbitSamplesKm = new Float64Array(cOrbitSegs * 3);
    sampleCometOrbitKm(cCfg, cOrbitSegs, cOrbitSamplesKm);
    const cOrbit = createOrbitLine(THREE, cOrbitSegs, 0x5cc8ff, 0.28);
    scene.add(cOrbit.line);

    comets.push({
      id: cCfg.id,
      name: cCfg.name,
      type: cCfg.type,
      cfg: cCfg,
      isComet: true,
      comaKm: 32000,
      radiusKm: cCfg.radiusKm,
      posKm: new Float64Array(3),
      nextPosKm: new Float64Array(3),
      group: cGroup,
      mesh: nucMesh,
      surfaceMat: nucMat,
      comaMesh,
      comaMat,
      ionMesh,
      ionMat,
      dustMesh,
      dustMat,
      dustStreamPts: dustStream.pts,
      dustStreamMat: dustStream.mat,
      orbitLine: cOrbit.line,
      orbitMat: cOrbit.mat,
      orbitArr: cOrbit.arr,
      orbitAttr: cOrbit.attr,
      orbitSamplesKm: cOrbitSamplesKm,
      distAu: cCfg.aAu,
      renderPos: new THREE.Vector3(),
      renderRadius: 1,
    });
  }

  // Build Main Asteroid Belt (2.2-3.2 AU) and Kuiper Belt (30-50 AU).
  const mainBelt = createDebrisBelt(
    THREE,
    {
      count: 2200,
      innerAu: 2.18,
      outerAu: 3.25,
      maxIncDeg: 11.5,
      baseColor: 0x9c9286,
      altColor: 0x6b625a,
      minSize: 1.2,
      maxSize: 3.0,
      baseOpacity: 0.42,
      isKuiper: false,
      seed: 104729,
    },
    spectralBus,
  );
  scene.add(mainBelt.points);

  const kuiperBelt = createDebrisBelt(
    THREE,
    {
      count: 2400,
      innerAu: 30.0,
      outerAu: 50.0,
      maxIncDeg: 17.0,
      baseColor: 0x7ea4c4,
      altColor: 0x998c84,
      minSize: 1.2,
      maxSize: 3.2,
      baseOpacity: 0.34,
      isKuiper: true,
      seed: 224737,
    },
    spectralBus,
  );
  scene.add(kuiperBelt.points);

  // Physically-driven reflected-sunlight apparent magnitude (m_V) pinpoints for sub-pixel planets:
  //   m_V = -26.74 - 2.5 * log10( (2/3) * albedo * R_au^2 * Phi(alpha) / (r_sun_au^2 * d_cam_au^2) )
  // Naked eye only sees worlds brighter than m_lim (~6.0, dimmed by solar pupil constriction);
  // Neptune, Pluto, Eris, Makemake, Haumea & distant dwarfs stay genuinely invisible until you fly close or use Long Exp!
  const glintCount = bodies.length;
  const glintPos32 = new Float32Array(glintCount * 3);
  const glintCol32 = new Float32Array(glintCount * 3);
  const glintSize32 = new Float32Array(glintCount);
  const glintAlpha32 = new Float32Array(glintCount);
  const glintTmpC = new THREE.Color();
  for (let i = 0; i < glintCount; i++) {
    glintTmpC.setHex(bodies[i].cfg.orbitColor || 0xdbeafe).lerp(new THREE.Color(0xffffff), 0.52);
    glintCol32[i * 3] = glintTmpC.r;
    glintCol32[i * 3 + 1] = glintTmpC.g;
    glintCol32[i * 3 + 2] = glintTmpC.b;
    glintSize32[i] = 0;
    glintAlpha32[i] = 0;
  }
  const glintGeo = new THREE.BufferGeometry();
  const glintPosAttr = new THREE.BufferAttribute(glintPos32, 3);
  const glintSizeAttr = new THREE.BufferAttribute(glintSize32, 1);
  const glintAlphaAttr = new THREE.BufferAttribute(glintAlpha32, 1);
  glintGeo.setAttribute("position", glintPosAttr);
  glintGeo.setAttribute("aColor", new THREE.BufferAttribute(glintCol32, 3));
  glintGeo.setAttribute("aSize", glintSizeAttr);
  glintGeo.setAttribute("aAlpha", glintAlphaAttr);
  const glintMat = new THREE.ShaderMaterial({
    uniforms: {
      uDpr: { value: typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      uniform float uDpr;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uDpr;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.005) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 18.0);
        float halo = exp(-d * 4.4) * 0.32;
        vec3 col = mix(vColor, vec3(1.0), core * 0.78) * (core + halo) * vAlpha * 1.15;
        gl_FragColor = vec4(col, clamp((core + halo) * vAlpha, 0.0, 1.0));
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const planetGlints = new THREE.Points(glintGeo, glintMat);
  planetGlints.frustumCulled = false;
  planetGlints.renderOrder = 4;
  scene.add(planetGlints);

  // Jupiter Trojans: L4 Greek (+60 deg) and L5 Trojan (-60 deg) swarms co-orbiting with Jupiter!
  const trojanCount = 900;
  const trojanRng = makeRng(449131);
  const trojanRadiiKm = new Float64Array(trojanCount);
  const trojanRelAngles = new Float64Array(trojanCount);
  const trojanYKm = new Float64Array(trojanCount);
  const trojanPos32 = new Float32Array(trojanCount * 3);
  const trojanCol = new Float32Array(trojanCount * 3);
  const trojanSize = new Float32Array(trojanCount);
  const trojColA = new THREE.Color(0x9e8c78);
  const trojColB = new THREE.Color(0x6e5f52);
  const trojTmpC = new THREE.Color();
  for (let i = 0; i < trojanCount; i++) {
    const camp = i < trojanCount * 0.5 ? Math.PI / 3 : -Math.PI / 3;
    const spread = (trojanRng() + trojanRng() + trojanRng() - 1.5) * 0.38;
    trojanRelAngles[i] = camp + spread;
    const rAu = 5.203 + (trojanRng() + trojanRng() - 1.0) * 0.42;
    trojanRadiiKm[i] = rAu * AU_KM;
    trojanYKm[i] = (trojanRng() - 0.5) * 2.0 * Math.sin(14 * DEG2RAD) * rAu * AU_KM * 0.45;
    trojTmpC.lerpColors(trojColA, trojColB, trojanRng());
    trojanCol[i * 3] = trojTmpC.r;
    trojanCol[i * 3 + 1] = trojTmpC.g;
    trojanCol[i * 3 + 2] = trojTmpC.b;
    trojanSize[i] = 1.2 + Math.pow(trojanRng(), 2.1) * 1.9;
  }
  const trojanGeo = new THREE.BufferGeometry();
  const trojanPosAttr = new THREE.BufferAttribute(trojanPos32, 3);
  trojanGeo.setAttribute("position", trojanPosAttr);
  trojanGeo.setAttribute("aColor", new THREE.BufferAttribute(trojanCol, 3));
  trojanGeo.setAttribute("aSize", new THREE.BufferAttribute(trojanSize, 1));
  const trojanMat = mainBelt.mat.clone();
  trojanMat.uniforms = {
    ...mainBelt.mat.uniforms,
    uOpacity: { value: 0.36 },
  };
  const jupiterTrojans = {
    points: new THREE.Points(trojanGeo, trojanMat),
    mat: trojanMat,
    posAttr: trojanPosAttr,
    pos32: trojanPos32,
  };
  jupiterTrojans.points.frustumCulled = false;
  scene.add(jupiterTrojans.points);

  // Build all 9 Named Asteroids, Centaur & Kuiper Belt Object at exact 1:1 physical radii!
  const minorBodies = [];
  const minorById = {};
  for (let i = 0; i < MINOR_BODIES.length; i++) {
    const mCfg = MINOR_BODIES[i];
    const mGroup = new THREE.Group();
    mGroup.name = `minor-${mCfg.id}`;

    // Sculpt distinct irregular asteroid/KBO shapes matching real spacecraft imagery
    const axes =
      mCfg.shape === "peanut" ? [1.65, 0.72, 0.78] :
      mCfg.shape === "snowman" ? [1.55, 0.85, 0.68] :
      mCfg.shape === "diamond" ? [1.06, 0.96, 1.06] :
      mCfg.shape === "vesta" ? [1.08, 0.88, 1.05] : [1.18, 0.92, 0.86];
    const rockGeo = createIrregularBodyGeometry(THREE, axes, mCfg.seed, mCfg.shape === "peanut" || mCfg.shape === "snowman");
    if (mCfg.shape === "diamond") {
      // Equatorial ridge characteristic of Bennu's spinning-top shape
      const pos = rockGeo.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v), vy = pos.getY(v), vz = pos.getZ(v);
        const eq = Math.exp(-vy * vy * 10.0) * 0.16;
        pos.setXYZ(v, vx * (1 + eq), vy * 0.92, vz * (1 + eq));
      }
      rockGeo.computeVertexNormals();
    }
    const baseHex = "#" + mCfg.color.toString(16).padStart(6, "0");
    const rockTex = createProceduralMoonTexture(THREE, {
      id: mCfg.id,
      palette: [baseHex, "#3c3834", "#c8c2ba"],
    });
    const rockMat = createPlanetSurfaceMaterial(
      THREE,
      {
        map: rockTex,
        bodyKind: 0,
        roughness: mCfg.roughness || 0.9,
        albedoGain: 1.55,
        baseHeat: 0.14,
        internalHeat: 0.02,
      },
      spectralBus,
      whiteFallback,
    );
    const rockMesh = new THREE.Mesh(rockGeo, rockMat);
    mGroup.add(rockMesh);
    scene.add(mGroup);

    const orbSegs = 240;
    const orbSamplesKm = new Float64Array(orbSegs * 3);
    samplePlanetOrbitKm(mCfg.elements, J2000_JD, orbSegs, orbSamplesKm);
    const orbObj = createOrbitLine(THREE, orbSegs, mCfg.color || 0x8b8680, 0.24);
    scene.add(orbObj.line);

    const entry = {
      id: mCfg.id,
      name: mCfg.name,
      type: mCfg.type,
      desc: mCfg.desc,
      cfg: mCfg,
      radiusKm: mCfg.radiusKm,
      posKm: new Float64Array(3),
      distAu: mCfg.elements.a,
      speedKmS: 18,
      group: mGroup,
      mesh: rockMesh,
      surfaceMat: rockMat,
      orbitLine: orbObj.line,
      orbitMat: orbObj.mat,
      orbitArr: orbObj.arr,
      orbitAttr: orbObj.attr,
      orbitSamplesKm: orbSamplesKm,
      renderPos: new THREE.Vector3(),
      renderRadius: 1,
    };
    minorBodies.push(entry);
    minorById[mCfg.id] = entry;
  }

  // Reusable scratch objects (zero per-frame GC allocations).
  const zeroVec3 = new THREE.Vector3(0, 0, 0);
  const tmpSunPos = new THREE.Vector3();
  const tmpVecA = new THREE.Vector3();
  const tmpVecB = new THREE.Vector3();
  const tmpVecC = new THREE.Vector3();
  const tmpMat4 = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const zeroOrigin = new Float64Array(3);
  const camWorldKm = new Float64Array(3);
  let simElapsedSec = 0;

  function updateBelt(belt, jd, originX, originY, originZ, invKmPerUnit, fade) {
    const effOpacity = belt.baseOpacity * fade;
    if (effOpacity < 0.004) {
      belt.points.visible = false;
      return;
    }
    belt.points.visible = true;
    belt.mat.uniforms.uOpacity.value = effOpacity;

    const days = jd - J2000_JD;
    const n = belt.count;
    const radii = belt.radiiKm;
    const a0 = belt.angles0;
    const spd = belt.angSpeeds;
    const yArr = belt.yHeightsKm;
    const out = belt.posFloat32;

    for (let i = 0; i < n; i++) {
      const th = a0[i] + spd[i] * days;
      const px = radii[i] * Math.cos(th);
      const py = yArr[i];
      const pz = -radii[i] * Math.sin(th);

      const ux = (px - originX) * invKmPerUnit;
      const uy = (py - originY) * invKmPerUnit;
      const uz = (pz - originZ) * invKmPerUnit;
      const d = Math.hypot(ux, uy, uz);
      const j = i * 3;
      if (d > FAR_CLAMP_UNITS) {
        const s = FAR_CLAMP_UNITS / d;
        out[j] = ux * s;
        out[j + 1] = uy * s;
        out[j + 2] = uz * s;
      } else {
        out[j] = ux;
        out[j + 1] = uy;
        out[j + 2] = uz;
      }
    }
    belt.posAttr.needsUpdate = true;
  }

  function stepPositions(jd) {
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      evalStandishOrbit(b.cfg.elements, jd, b.posKm);
      const rSunKm = v64Len(b.posKm);
      b.distAu = Math.max(0.01, rSunKm / AU_KM);
      b.speedKmS = solarOrbitalSpeedKmS(rSunKm, b.cfg.elements.a * AU_KM);
      for (let m = 0; m < b.moons.length; m++) {
        const moon = b.moons[m];
        evalMoonOffsetKm(moon.cfg, b.poleVec, jd, moon.offsetKm);
        moon.posKm[0] = b.posKm[0] + moon.offsetKm[0];
        moon.posKm[1] = b.posKm[1] + moon.offsetKm[1];
        moon.posKm[2] = b.posKm[2] + moon.offsetKm[2];
      }
    }
    for (let i = 0; i < comets.length; i++) {
      evalCometPosKm(comets[i].cfg, jd, comets[i].posKm);
    }
    for (let i = 0; i < minorBodies.length; i++) {
      evalStandishOrbit(minorBodies[i].cfg.elements, jd, minorBodies[i].posKm);
    }
  }

  const _tbBodyKm = [0, 0, 0];
  function update(
    jd,
    dt,
    anchorPosKm,
    camOffsetKm,
    kmPerUnit,
    showOrbitsMode,
    showMag,
    sunPosRender,
    sunRadiusRender,
    sampleStormAtKm,
    orreryBlendOverride,
  ) {
    simElapsedSec += dt || 0;

    const originX = anchorPosKm[0] + camOffsetKm[0];
    const originY = anchorPosKm[1] + camOffsetKm[1];
    const originZ = anchorPosKm[2] + camOffsetKm[2];
    camWorldKm[0] = originX;
    camWorldKm[1] = originY;
    camWorldKm[2] = originZ;

    // Unified physical Sensor Sensitivity EV gain (drives Optical, IR, H-alpha & EUV consistently!).
    // Gently compensates camera auto-exposure ONLY for nearby planets (never blowing out Mercury/Earth by 50-500x from afar!).
    const sensorGain = spectralBus.uniforms.uSensorGain ? spectralBus.uniforms.uSensorGain.value : 1.0;
    const planetSensMult = Math.max(0.018, Math.min(8.5, Math.pow(Math.max(0.005, sensorGain), 0.82)));
    const camShutterGain = 1.35 * planetSensMult;

    const invKmPerUnit = 1.0 / Math.max(1e-9, kmPerUnit);

    // Fallback Sun render position & radius if caller omits them.
    let sPos = sunPosRender;
    let sRad = sunRadiusRender;
    if (!sPos || sRad === undefined) {
      const sp = projectToRender(zeroOrigin, anchorPosKm, camOffsetKm, kmPerUnit, tmpSunPos);
      sPos = tmpSunPos;
      sRad = SUN_RADIUS_KM * sp.renderScale;
    }

    const modeStr = typeof showOrbitsMode === "string"
      ? showOrbitsMode
      : showOrbitsMode ? "all" : "off";
    const showPlanetOrbits = modeStr === "planets" || modeStr === "all";
    const showAllOrbits = modeStr === "all";
    const magEnabled = Boolean(showMag);

    const daysSinceJ2000 = jd - J2000_JD;
    let minCamPlanetRatio = 1e9;

    // 1. Update planets & dwarf planets.
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const cfg = b.cfg;

      evalStandishOrbit(cfg.elements, jd, b.posKm);
      const rSunKm = v64Len(b.posKm);
      const rAu = Math.max(0.01, rSunKm / AU_KM);
      b.distAu = rAu;
      b.speedKmS = solarOrbitalSpeedKmS(rSunKm, cfg.elements.a * AU_KM);

      const proj = projectToRender(b.posKm, anchorPosKm, camOffsetKm, kmPerUnit, b.renderPos);
      const illus = spectralBus.uniforms.uIllustrated ? spectralBus.uniforms.uIllustrated.value : 0.0;
      const orrery = orreryBlendOverride !== undefined ? orreryBlendOverride : illus;
      const camRatio = proj.distKm / Math.max(1, cfg.radiusKm);
      // In Illustrated overview, space planets on clean textbook concentric rings and enlarge globes
      // proportionally so all 8 worlds read clearly; smoothly relax back to 1:1 physical positions/sizes on fly-in!
      const farBlend = orrery * Math.max(0, Math.min(1, (camRatio - 2.8) / 14.0));
      let illusScaleMult = 1.0;
      if (orrery > 0.002) {
        if (farBlend > 0.002 && !cfg.isDwarf) {
          const targetVisKm = 4500000 * Math.pow(cfg.radiusKm / 6371.0, 0.36);
          illusScaleMult = 1.0 + (Math.max(1.0, targetVisKm / Math.max(1, cfg.radiusKm)) - 1.0) * farBlend;
        }
        evalTextbookPosKm(cfg.id, b.posKm, _tbBodyKm);
        const rxKm = b.posKm[0] + (_tbBodyKm[0] - b.posKm[0]) * orrery;
        const ryKm = b.posKm[1] + (_tbBodyKm[1] - b.posKm[1]) * orrery;
        const rzKm = b.posKm[2] + (_tbBodyKm[2] - b.posKm[2]) * orrery;
        b.renderPos.set(
          (rxKm - originX) * invKmPerUnit,
          (ryKm - originY) * invKmPerUnit,
          (rzKm - originZ) * invKmPerUnit,
        );
      }
      const renderR = Math.max(1e-7, cfg.radiusKm * illusScaleMult * proj.renderScale);
      b.renderRadius = renderR;
      b.group.position.copy(b.renderPos);

      // Track closest camera proximity to any planet (used to gracefully fade debris belts).
      if (camRatio < minCamPlanetRatio) minCamPlanetRatio = camRatio;

      // Exact sidereal spin angle from rotHours & jd.
      const spinRad = ((daysSinceJ2000 * 24.0) / cfg.rotHours) * Math.PI * 2;
      b.spinGroup.rotation.y = spinRad;
      if (cfg.triaxial) {
        b.mesh.scale.set(renderR * cfg.triaxial[0], renderR * cfg.triaxial[1], renderR * cfg.triaxial[2]);
      } else {
        b.mesh.scale.set(renderR, renderR * b.flatY, renderR);
      }

      // Co-rotate tilted geomagnetic dipole axis with planetary sidereal spin.
      if (cfg.atmo && cfg.atmo.magTilt) {
        const mt = cfg.atmo.magTilt;
        const sinM = Math.sin(mt);
        tmpVecC.set(sinM * Math.cos(spinRad), Math.cos(mt), -sinM * Math.sin(spinRad));
        tmpVecC.applyQuaternion(b.poleQuat).normalize();
        b.magPoleWorld.copy(tmpVecC);
        b.surfaceMat.uniforms.uMagPole.value.copy(tmpVecC);
        if (b.atmoMat) b.atmoMat.uniforms.uMagPole.value.copy(tmpVecC);
      }

      // True inverse-square solar irradiance (1/r^2) * unified sensor sensitivity + local close-orbit auto-shutter
      // ONLY when you are physically visiting that outer planet (so inner worlds never blow out from afar!).
      const localVisitWeight = 1.0 - Math.max(0, Math.min(1, (camRatio - 2.5) / 28.0));
      const localOuterComp = 1.0 + (Math.min(700.0, rAu * rAu) - 1.0) * localVisitWeight;
      const irradiance = (1.0 / (rAu * rAu)) * localOuterComp * camShutterGain;
      const u = b.surfaceMat.uniforms;
      u.uSunPos.value.copy(sPos);
      u.uSunRadius.value = sRad;
      u.uSolarIrradiance.value = irradiance;
      u.uPlanetPos.value.copy(b.renderPos);
      u.uPlanetR.value = renderR;

      // Angular radius in radians for sub-pixel shell culling & physically accurate reflected-light magnitude (m_V).
      const angRad = cfg.radiusKm / Math.max(1e-3, proj.distKm);
      glintPos32[i * 3] = b.renderPos.x;
      glintPos32[i * 3 + 1] = b.renderPos.y;
      glintPos32[i * 3 + 2] = b.renderPos.z;

      if (angRad < 0.0042) {
        // Exact Lambertian phase angle alpha between (body -> Sun) and (body -> Camera).
        const sX = -b.posKm[0], sY = -b.posKm[1], sZ = -b.posKm[2];
        const cX = originX - b.posKm[0], cY = originY - b.posKm[1], cZ = originZ - b.posKm[2];
        const sLen = Math.max(1, Math.hypot(sX, sY, sZ));
        const cLen = Math.max(1, Math.hypot(cX, cY, cZ));
        const cosAlpha = Math.max(-1, Math.min(1, (sX * cX + sY * cY + sZ * cZ) / (sLen * cLen)));
        const alpha = Math.acos(cosAlpha);
        const phaseFunc = Math.max(1e-5, (Math.sin(alpha) + (Math.PI - alpha) * cosAlpha) / Math.PI);

        const dCamAu = Math.max(1e-6, proj.distKm / AU_KM);
        const radAu = cfg.radiusKm / AU_KM;
        const albedo = cfg.albedo || 0.25;
        const ringBonus = cfg.hasRings ? 1.55 : 1.0;
        const fluxRatio = (0.6667 * albedo * ringBonus * radAu * radAu * phaseFunc) / (rAu * rAu * dCamAu * dCamAu);
        const mV = -26.74 - 2.5 * Math.log10(Math.max(1e-30, fluxRatio));

        // Real limiting magnitude matches unified Sensor Sensitivity EV across ALL bands!
        const sensEv = spectralBus.uniforms.uSensitivityEv ? spectralBus.uniforms.uSensitivityEv.value : 0.0;
        const expVal = Math.max(0.06, spectralBus.uniforms.uExposure.value);
        const mLim = 6.0 + sensEv * 1.18 + 2.0 * Math.log10(expVal);
        const magExcess = mLim - mV;

        if (magExcess > 0) {
          const fadeNear = 1.0 - Math.max(0, Math.min(1, (angRad - 0.0014) / 0.0028));
          // Brightness & Airy disk size strictly follow real apparent magnitude (Venus >> Jupiter >> Earth >> Mars >> Uranus; Pluto/Neptune invisible to naked eye!)
          const bright = Math.min(1.0, Math.pow(magExcess / 6.2, 1.35));
          glintSize32[i] = (1.5 + Math.min(5.0, Math.pow(magExcess, 1.1) * 0.46)) * fadeNear;
          glintAlpha32[i] = Math.max(0.03, bright) * fadeNear;
        } else {
          glintSize32[i] = 0;
          glintAlpha32[i] = 0;
        }
      } else {
        glintSize32[i] = 0;
        glintAlpha32[i] = 0;
      }

      // Earth clouds (1.008 * R) with gentle super-rotation drift.
      if (b.cloudMesh && b.cloudMat) {
        const cloudDriftRad = simElapsedSec * 0.008;
        b.cloudMesh.rotation.y = spinRad + cloudDriftRad;
        b.cloudMesh.scale.set(renderR * 1.008, renderR * 1.008 * b.flatY, renderR * 1.008);
        b.cloudMesh.visible = angRad > 0.0004;
        u.uCloudDrift.value = cloudDriftRad / (Math.PI * 2);
        b.cloudMat.uniforms.uSunPos.value.copy(sPos);
        b.cloudMat.uniforms.uSunRadius.value = sRad;
        b.cloudMat.uniforms.uSolarIrradiance.value = irradiance;
      }

      // Multi-step Rayleigh + Mie atmosphere shell.
      if (b.atmoMesh && b.atmoMat) {
        const outerR = renderR * b.atmoOuterRatio;
        b.atmoMesh.scale.set(outerR, outerR * b.flatY, outerR);
        b.atmoMesh.visible = angRad > 0.0005;
        if (b.atmoMesh.visible) {
          const au = b.atmoMat.uniforms;
          au.uPlanetPos.value.copy(b.renderPos);
          au.uPlanetR.value = renderR;
          au.uSunPos.value.copy(sPos);
          au.uSolarIrradiance.value = irradiance;

          // Switch seamlessly to BackSide if the camera flies inside the atmosphere shell.
          const insideAtmo = proj.distKm < cfg.radiusKm * (b.atmoOuterRatio * 1.03);
          const desiredSide = insideAtmo ? THREE.BackSide : THREE.FrontSide;
          if (b.atmoMat.side !== desiredSide) {
            b.atmoMat.side = desiredSide;
            b.atmoMat.depthTest = !insideAtmo;
            b.atmoMat.needsUpdate = true;
          }
        }
      }

      // Rings (Saturn & Uranus).
      if (b.ringMesh && b.ringMat) {
        b.ringMesh.scale.setScalar(renderR);
        const ru = b.ringMat.uniforms;
        ru.uPlanetPos.value.copy(b.renderPos);
        ru.uPlanetR.value = renderR;
        ru.uSunPos.value.copy(sPos);
        ru.uSunRadius.value = sRad;
        ru.uSolarIrradiance.value = irradiance;
      }

      // Live CME geomagnetic storm impact at this planet's exact heliocentric position!
      const stormImpact = sampleStormAtKm ? sampleStormAtKm(b.posKm) : 0.0;
      if (b.atmoMat && b.atmoMat.uniforms.uAuroraStorm) {
        b.atmoMat.uniforms.uAuroraStorm.value = stormImpact;
      }

      // Magnetosphere overlay: strictly controlled by the Field / Magnetosphere toggle (decoupled from Solar Wind!).
      // Fades smoothly in/out, wobbles with the planet's tilted spinning dipole, and compresses on CME impact.
      if (b.magObj) {
        const magDt = Math.min(0.1, Math.max(0, dt || 0));
        const targetFade = (magEnabled && angRad > 0.0002) ? 1.0 : 0.0;
        b.magObj.fade += (targetFade - b.magObj.fade) * (1 - Math.exp(-magDt * 3.4));
        if (Math.abs(b.magObj.fade - targetFade) < 0.002) b.magObj.fade = targetFade;
        const showThisMag = b.magObj.fade > 0.004;
        b.magObj.magGroup.visible = showThisMag;
        if (showThisMag) {
          b.magObj.uMagFade.value = b.magObj.fade;
          b.magObj.magGroup.scale.setScalar(renderR);
          if (b.magObj.dipoleSpin) b.magObj.dipoleSpin.rotation.y = spinRad;
          // Real Chapman-Ferraro magnetopause compression under surging CME dynamic pressure!
          const comp = Math.max(0.62, 1.0 / Math.pow(1.0 + stormImpact * 9.0, 1.0 / 6.0));
          b.magObj.windGroup.scale.set(comp, comp, comp);
          b.magObj.uStormShared.value = stormImpact;
          // Orient windGroup +Z strictly anti-sunward from planet.
          tmpVecA.subVectors(b.renderPos, sPos);
          if (tmpVecA.lengthSq() > 1e-12) {
            tmpVecA.normalize();
            b.magObj.windGroup.quaternion.setFromUnitVectors(plusZ, tmpVecA);
            // Compute the planet's rotating magnetic dipole pole in windGroup local space so shells & field lines wobble live!
            const magTilt = (cfg.atmo && cfg.atmo.magTilt) || 0.0;
            const livePhase = spinRad + ((spectralBus && spectralBus.uniforms.uTime) ? spectralBus.uniforms.uTime.value * 0.25 : 0);
            tmpVecB.set(
              Math.sin(magTilt) * Math.cos(livePhase),
              Math.cos(magTilt),
              Math.sin(magTilt) * Math.sin(livePhase),
            ).normalize();
            tmpVecB.applyQuaternion(b.poleQuat).normalize();
            // Convert world dipole axis into windGroup local coordinates via inverse windGroup quaternion
            tmpQuat.copy(b.magObj.windGroup.quaternion).invert();
            tmpVecB.applyQuaternion(tmpQuat).normalize();
            b.magObj.uDipoleAxis.value.copy(tmpVecB);
          }
        }
      }

      // Planet / dwarf planet Keplerian orbit track.
      const orbitVis = cfg.isDwarf ? showAllOrbits : showPlanetOrbits;
      b.orbitLine.visible = orbitVis;
      if (orbitVis) {
        if (Math.abs(jd - b.lastOrbitEpochJd) > 365.25) {
          samplePlanetOrbitKm(cfg.elements, jd, b.orbitSegments, b.orbitSamplesKm);
          b.lastOrbitEpochJd = jd;
        }
        const orbitIllus = orrery > 0.002 ? orrery : 0.0;
        projectOrbitTrack(b.orbitSamplesKm, null, originX, originY, originZ, invKmPerUnit, b.orbitArr, b.orbitAttr, orbitIllus, cfg.id);
        b.orbitMat.uniforms.uBodyPhase.value = evalStandishPhase(cfg.elements, jd);
        if (b.orbitMat.uniforms.uTextbook) b.orbitMat.uniforms.uTextbook.value = orbitIllus;
        b.orbitMat.uniforms.uBodyPos.value.copy(b.renderPos);
        b.orbitMat.uniforms.uBodyRadius.value = renderR;
      }
    }

    glintPosAttr.needsUpdate = true;
    glintSizeAttr.needsUpdate = true;
    glintAlphaAttr.needsUpdate = true;

    // 2. Update all moons and bind analytical moon->planet eclipses (Earth Moon & Jupiter 4 Galilean moons).
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const hostMoons = b.moons;
      if (!hostMoons.length) continue;

      let occIdx = 0;
      const hostPos = b.renderPos;
      const hostR = b.renderRadius;

      // Sun direction at host planet (for computing host's sunlit phase as seen from each moon).
      tmpVecB.subVectors(sPos, hostPos);
      if (tmpVecB.lengthSq() > 1e-12) tmpVecB.normalize();

      for (let m = 0; m < hostMoons.length; m++) {
        const moon = hostMoons[m];
        const mCfg = moon.cfg;

        evalMoonOffsetKm(mCfg, b.poleVec, jd, moon.offsetKm);
        moon.posKm[0] = b.posKm[0] + moon.offsetKm[0];
        moon.posKm[1] = b.posKm[1] + moon.offsetKm[1];
        moon.posKm[2] = b.posKm[2] + moon.offsetKm[2];

        const proj = projectToRender(moon.posKm, anchorPosKm, camOffsetKm, kmPerUnit, moon.renderPos);
        const mRenderR = Math.max(1e-7, mCfg.radiusKm * proj.renderScale);
        moon.renderRadius = mRenderR;
        moon.group.position.copy(moon.renderPos);
        moon.mesh.scale.setScalar(mRenderR);

        // Tidally locked rotation: keep prime meridian aimed at host planet.
        if (mCfg.tidallyLocked) {
          tmpVecA.subVectors(hostPos, moon.renderPos);
          if (tmpVecA.lengthSq() > 1e-12) {
            tmpVecA.normalize();
            tmpVecC.copy(mCfg.id === "moon" ? upVec : b.poleVec3);
            tmpMat4.lookAt(tmpVecA, zeroVec3, tmpVecC);
            moon.mesh.quaternion.setFromRotationMatrix(tmpMat4);
          }
        }

        // True inverse-square irradiance at moon's heliocentric distance + local visit auto-shutter.
        const mSunAu = Math.max(0.01, v64Len(moon.posKm) / AU_KM);
        const mLocalVisit = 1.0 - Math.max(0, Math.min(1, (proj.distKm / Math.max(1, mCfg.radiusKm) - 2.5) / 60.0));
        const hostLocalVisit = 1.0 - Math.max(0, Math.min(1, (v64Len([originX - b.posKm[0], originY - b.posKm[1], originZ - b.posKm[2]]) / Math.max(1, b.radiusKm) - 2.5) / 40.0));
        const mOuterComp = 1.0 + (Math.min(700.0, mSunAu * mSunAu) - 1.0) * Math.max(mLocalVisit, hostLocalVisit);
        const mIrradiance = (1.0 / (mSunAu * mSunAu)) * mOuterComp * camShutterGain;
        const mu = moon.surfaceMat.uniforms;
        mu.uSunPos.value.copy(sPos);
        mu.uSunRadius.value = sRad;
        mu.uSolarIrradiance.value = mIrradiance;
        mu.uPlanetPos.value.copy(moon.renderPos);
        mu.uPlanetR.value = mRenderR;

        // Analytical host-planet eclipse shadow onto the moon!
        mu.uOccCount.value = 1;
        mu.uOccPos.value[0].copy(hostPos);
        mu.uOccR.value[0] = hostR;

        // Planetshine / Earthshine bounce onto moon's unlit hemisphere.
        tmpVecA.subVectors(hostPos, moon.renderPos);
        const dHost = tmpVecA.length();
        if (dHost > 1e-6) {
          tmpVecA.divideScalar(dHost);
          // Host sunlit fraction visible from moon (~1 when moon is between host and Sun, i.e., "Full Earth").
          const hostPhase = Math.max(0, 0.5 * (1.0 - tmpVecA.dot(tmpVecB)));
          const solidFactor = Math.min(1.0, (b.radiusKm / Math.max(1, mCfg.aKm)) * 4.5);
          mu.uPlanetShineDir.value.copy(tmpVecA);
          mu.uPlanetShineStrength.value = hostPhase * solidFactor * (b.cfg.albedo || 0.35) * (mCfg.id === "moon" ? 0.52 : 0.28);
        } else {
          mu.uPlanetShineStrength.value = 0.0;
        }

        // Titan orange photochemical haze shell.
        if (moon.atmoMesh && moon.atmoMat) {
          const angRad = mCfg.radiusKm / Math.max(1e-3, proj.distKm);
          moon.atmoMesh.visible = angRad > 0.0005;
          if (moon.atmoMesh.visible) {
            const outerR = mRenderR * moon.atmoOuterRatio;
            moon.atmoMesh.scale.setScalar(outerR);
            moon.atmoMat.uniforms.uPlanetPos.value.copy(moon.renderPos);
            moon.atmoMat.uniforms.uPlanetR.value = mRenderR;
            moon.atmoMat.uniforms.uSunPos.value.copy(sPos);
            moon.atmoMat.uniforms.uSolarIrradiance.value = mIrradiance;
          }
        }

        // Galilean moon magnetosphere / induced ocean eddy shield (strictly tied to Field toggle!).
        if (moon.magObj) {
          const mAngRad = mCfg.radiusKm / Math.max(1e-3, proj.distKm);
          const magDt = Math.min(0.1, Math.max(0, dt || 0));
          const mTarget = (magEnabled && mAngRad > 0.00018) ? 1.0 : 0.0;
          moon.magObj.fade += (mTarget - moon.magObj.fade) * (1 - Math.exp(-magDt * 3.4));
          if (Math.abs(moon.magObj.fade - mTarget) < 0.002) moon.magObj.fade = mTarget;
          const mShow = moon.magObj.fade > 0.004;
          moon.magObj.magGroup.visible = mShow;
          if (mShow) {
            moon.magObj.uMagFade.value = moon.magObj.fade;
            moon.magObj.magGroup.scale.setScalar(mRenderR);
            // Orient Ganymede's mini-magnetosphere tail along Jupiter's sweeping co-rotating plasma wind (ω × r)!
            if (!moon.magObj.isInducedMoon && moon.magObj.windGroup) {
              tmpVecA.subVectors(moon.renderPos, hostPos);
              if (tmpVecA.lengthSq() > 1e-12) {
                tmpVecA.normalize();
                tmpVecC.crossVectors(b.poleVec3, tmpVecA);
                if (tmpVecC.lengthSq() > 1e-6) {
                  tmpVecC.normalize();
                  moon.magObj.windGroup.quaternion.setFromUnitVectors(plusZ, tmpVecC);
                }
              }
            }
          }
        }

        // Bind Moon -> Earth eclipse and all 4 Galilean moons -> Jupiter transit shadow spots!
        if ((b.id === "earth" && mCfg.id === "moon") || (b.id === "jupiter" && occIdx < 4)) {
          b.surfaceMat.uniforms.uOccPos.value[occIdx].copy(moon.renderPos);
          b.surfaceMat.uniforms.uOccR.value[occIdx] = mRenderR;
          occIdx++;
          if (b.id === "earth" && b.cloudMat) {
            b.cloudMat.uniforms.uOccPos.value.copy(moon.renderPos);
            b.cloudMat.uniforms.uOccR.value = mRenderR;
          }
        }

        // Moon orbit line around its host planet.
        moon.orbitLine.visible = showAllOrbits;
        if (showAllOrbits) {
          projectOrbitTrack(
            moon.orbitSamplesKm,
            b.posKm,
            originX,
            originY,
            originZ,
            invKmPerUnit,
            moon.orbitArr,
            moon.orbitAttr,
          );
          const mPhase = ((jd - J2000_JD) / mCfg.periodDays) % 1;
          moon.orbitMat.uniforms.uBodyPhase.value = mPhase < 0 ? mPhase + 1 : mPhase;
          moon.orbitMat.uniforms.uBodyPos.value.copy(moon.renderPos);
          moon.orbitMat.uniforms.uBodyRadius.value = mRenderR;
        }
      }

      b.surfaceMat.uniforms.uOccCount.value = occIdx;

      // Update live Jupiter-Moon Alfvén Flux Tubes (Io, Europa, Ganymede) & polar auroral footprints!
      if (b.magObj && b.magObj.moonFlux && b.magObj.fade > 0.004 && hostR > 1e-7) {
        const mf = b.magObj.moonFlux;
        const magPole = b.magPoleWorld.lengthSq() > 0.1 ? b.magPoleWorld : b.poleVec3;
        const invHR = 1.0 / hostR;
        const tSec = spectralBus ? spectralBus.uniforms.uTime.value : 0;
        for (let fi = 0; fi < mf.entries.length; fi++) {
          const fe = mf.entries[fi];
          const moon = hostMoons.find((mm) => mm.id === fe.spec.id);
          if (!moon) continue;
          const mRelX = (moon.renderPos.x - hostPos.x) * invHR;
          const mRelY = (moon.renderPos.y - hostPos.y) * invHR;
          const mRelZ = (moon.renderPos.z - hostPos.z) * invHR;
          const mDist = Math.hypot(mRelX, mRelY, mRelZ);
          if (mDist < 1.2) continue;
          const mDirX = mRelX / mDist;
          const mDirY = mRelY / mDist;
          const mDirZ = mRelZ / mDist;
          // Build orthonormal basis (magPole, radialPerp, tangent) for dipole arc r = L * sin^2(theta)
          const pDot = mDirX * magPole.x + mDirY * magPole.y + mDirZ * magPole.z;
          let rPerpX = mDirX - magPole.x * pDot;
          let rPerpY = mDirY - magPole.y * pDot;
          let rPerpZ = mDirZ - magPole.z * pDot;
          let rPerpLen = Math.hypot(rPerpX, rPerpY, rPerpZ);
          if (rPerpLen < 1e-4) continue;
          rPerpX /= rPerpLen;
          rPerpY /= rPerpLen;
          rPerpZ /= rPerpLen;
          const tanX = magPole.y * rPerpZ - magPole.z * rPerpY;
          const tanY = magPole.z * rPerpX - magPole.x * rPerpZ;
          const tanZ = magPole.x * rPerpY - magPole.y * rPerpX;

          const cosM = Math.max(-0.92, Math.min(0.92, pDot));
          const sinM = Math.sqrt(Math.max(0.05, 1.0 - cosM * cosM));
          const thetaM = Math.acos(cosM);
          const L = Math.max(1.25, mDist / Math.max(0.08, sinM * sinM));
          const minTheta = Math.asin(Math.min(0.96, Math.sqrt(1.02 / L)));
          const segs = fe.spec.segs;
          const arr = fe.posArr;
          let ptr = 0;

          for (let h = 0; h < 2; h++) {
            const thetaEnd = h === 0 ? minTheta : Math.PI - minTheta;
            // Place polar auroral footprint spot right where the tube strikes Jupiter's cloud tops!
            if (fe.feet[h]) {
              const sE = Math.sin(thetaEnd);
              const cE = Math.cos(thetaEnd);
              fe.feet[h].position.set(
                (rPerpX * sE + magPole.x * cE) * 1.035,
                (rPerpY * sE + magPole.y * cE) * 1.035,
                (rPerpZ * sE + magPole.z * cE) * 1.035,
              );
              fe.feet[h].material.opacity = Math.min(1.0, b.magObj.fade * (0.78 + 0.22 * Math.sin(tSec * 2.8 + fi)));
            }
            for (let st = 0; st < fe.spec.strands; st++) {
              const spread = (st - (fe.spec.strands - 1) * 0.5) * 0.14;
              const phaseOff = fi * 2.1 + st * 1.7 + h * 3.1;
              let prevX = 0, prevY = 0, prevZ = 0;
              for (let k = 0; k <= segs; k++) {
                const u = k / segs;
                const th = thetaM + (thetaEnd - thetaM) * u;
                const sT = Math.sin(th);
                const cT = Math.cos(th);
                const rr = Math.max(1.015, L * sT * sT);
                const braid = (spread + Math.sin(u * 10.0 - tSec * 3.2 + phaseOff) * 0.055) * Math.sin(u * Math.PI);
                const px = (rPerpX * sT + magPole.x * cT) * rr + tanX * braid;
                const py = (rPerpY * sT + magPole.y * cT) * rr + tanY * braid;
                const pz = (rPerpZ * sT + magPole.z * cT) * rr + tanZ * braid;
                if (k > 0) {
                  arr[ptr++] = prevX; arr[ptr++] = prevY; arr[ptr++] = prevZ;
                  arr[ptr++] = px; arr[ptr++] = py; arr[ptr++] = pz;
                }
                prevX = px; prevY = py; prevZ = pz;
              }
            }
          }
          fe.posAttr.needsUpdate = true;
        }
      }
    }

    // 3. Update comets (nucleus + solar-driven coma + blue ion tail + curved warm dust tail).
    for (let i = 0; i < comets.length; i++) {
      const c = comets[i];
      const cCfg = c.cfg;

      evalCometPosKm(cCfg, jd, c.posKm);
      const rSunKm = v64Len(c.posKm);
      const rAu = Math.max(0.05, rSunKm / AU_KM);
      c.distAu = rAu;

      const proj = projectToRender(c.posKm, anchorPosKm, camOffsetKm, kmPerUnit, c.renderPos);
      const cRenderR = Math.max(1e-7, cCfg.radiusKm * proj.renderScale);
      c.renderRadius = cRenderR;
      c.group.position.copy(c.renderPos);
      c.mesh.scale.setScalar(cRenderR);
      c.mesh.rotation.y = daysSinceJ2000 * 1.4 + i * 1.7;
      c.mesh.rotation.x = 0.35 + i * 0.2;

      // True inverse-square irradiance * camera shutter gain so outer comet nuclei stay properly exposed!
      const irradiance = (1.0 / (rAu * rAu)) * camShutterGain;
      c.surfaceMat.uniforms.uSunPos.value.copy(sPos);
      c.surfaceMat.uniforms.uSunRadius.value = sRad;
      c.surfaceMat.uniforms.uSolarIrradiance.value = irradiance;
      c.surfaceMat.uniforms.uPlanetPos.value.copy(c.renderPos);
      c.surfaceMat.uniforms.uPlanetR.value = cRenderR;

      // Solar outgassing peaks dramatically inside 4 AU, while retaining delicate CO/CO2 sublimation
      // farther out so every visitable comet exhibits a genuine coma & sweeping twin tails!
      const activity = Math.max(0.45, Math.min(1.0, Math.pow(3.6 / rAu, 1.20)));
      // Keep the coma & tails vividly visible at scenic framing distance; soften only the blinding
      // coma core when zoomed right onto the rocky nucleus (< 18 R) so surface geology stays crisp.
      const nucleusClear = Math.max(0.24, Math.min(1.0, (proj.distKm - cCfg.radiusKm * 4.0) / (cCfg.radiusKm * 28.0)));
      const tailAlpha = activity;

      c.comaMesh.visible = true;
      c.ionMesh.visible = true;
      c.dustMesh.visible = true;
      c.dustStreamPts.visible = true;

      // Coma physical radius (~16,000 - 85,000 km scaled by activity).
      const comaKm = Math.max(cCfg.radiusKm * 12.0, (24000 + cCfg.radiusKm * 1600) * activity);
      c.comaKm = comaKm;
      c.comaMesh.scale.setScalar(comaKm * proj.renderScale);
      c.comaMat.uniforms.uOpacity.value = Math.min(0.92, tailAlpha * 0.88 * nucleusClear);

      // Anti-sunward unit direction for straight blue CO+ ion tail.
      tmpVecA.subVectors(c.renderPos, sPos);
      if (tmpVecA.lengthSq() > 1e-12) tmpVecA.normalize();
      else tmpVecA.set(0, 0, 1);

      // Physical tail lengths (millions to tens of millions of km — surges & ripples when struck by a CME!)
      const cStorm = sampleStormAtKm ? sampleStormAtKm(c.posKm) : 0.0;
      const ionLenKm = (8.5e6 + cCfg.radiusKm * 4.8e5) * activity * (1.0 + cStorm * 0.45);
      const dustLenKm = ionLenKm * 0.72;
      const ionLenU = ionLenKm * proj.renderScale;
      const dustLenU = dustLenKm * proj.renderScale;

      c.ionMesh.quaternion.setFromUnitVectors(plusZ, tmpVecA);
      c.ionMesh.scale.set(ionLenU * (0.16 + cStorm * 0.07), ionLenU * (0.16 + cStorm * 0.07), ionLenU);
      c.ionMat.uniforms.uOpacity.value = Math.min(0.98, tailAlpha * (0.82 + cStorm * 0.35));

      // Dust tail curves gracefully along negative orbital velocity vector.
      evalCometPosKm(cCfg, jd + 0.5, c.nextPosKm);
      tmpVecB.set(
        c.posKm[0] - c.nextPosKm[0],
        c.posKm[1] - c.nextPosKm[1],
        c.posKm[2] - c.nextPosKm[2],
      );
      if (tmpVecB.lengthSq() > 1e-12) tmpVecB.normalize();
      else tmpVecB.set(1, 0, 0);

      // Build right-handed basis where +Z = anti-sunward and +X points toward negative velocity (tail lag).
      tmpVecC.crossVectors(tmpVecA, tmpVecB);
      if (tmpVecC.lengthSq() < 1e-8) tmpVecC.set(0, 1, 0);
      else tmpVecC.normalize();
      tmpVecB.crossVectors(tmpVecC, tmpVecA).normalize(); // X axis = lag direction perpendicular to anti-sun
      tmpMat4.makeBasis(tmpVecB, tmpVecC, tmpVecA);
      tmpQuat.setFromRotationMatrix(tmpMat4);

      c.dustMesh.quaternion.copy(tmpQuat);
      c.dustMesh.scale.set(dustLenU * 0.28, dustLenU * 0.22, dustLenU);
      c.dustMat.uniforms.uOpacity.value = Math.min(0.84, tailAlpha * 0.74);

      c.dustStreamPts.quaternion.copy(tmpQuat);
      c.dustStreamPts.scale.set(dustLenU * 0.28, dustLenU * 0.22, dustLenU);
      c.dustStreamMat.uniforms.uOpacity.value = Math.min(0.78, tailAlpha * 0.70);

      c.orbitLine.visible = showAllOrbits;
      if (showAllOrbits) {
        projectOrbitTrack(c.orbitSamplesKm, null, originX, originY, originZ, invKmPerUnit, c.orbitArr, c.orbitAttr);
        c.orbitMat.uniforms.uBodyPhase.value = evalCometPhase(cCfg, jd);
        c.orbitMat.uniforms.uBodyPos.value.copy(c.renderPos);
        c.orbitMat.uniforms.uBodyRadius.value = cRenderR;
      }
    }

    // 3b. Update all 9 Named Asteroids, Centaur & KBO!
    for (let i = 0; i < minorBodies.length; i++) {
      const m = minorBodies[i];
      const mCfg = m.cfg;
      evalStandishOrbit(mCfg.elements, jd, m.posKm);
      const rSunKm = v64Len(m.posKm);
      const rAu = Math.max(0.1, rSunKm / AU_KM);
      m.distAu = rAu;
      m.speedKmS = solarOrbitalSpeedKmS(rSunKm, mCfg.elements.a * AU_KM);

      const proj = projectToRender(m.posKm, anchorPosKm, camOffsetKm, kmPerUnit, m.renderPos);
      const renderR = Math.max(1e-7, mCfg.radiusKm * proj.renderScale);
      m.renderRadius = renderR;
      m.group.position.copy(m.renderPos);
      m.mesh.scale.setScalar(renderR);
      m.mesh.rotation.y = simElapsedSec * 0.14 + i * 0.7;

      const u = m.surfaceMat.uniforms;
      u.uSunPos.value.copy(sPos);
      u.uSunRadius.value = sRad;
      u.uSolarIrradiance.value = (1.0 / (rAu * rAu)) * camShutterGain;
      u.uPlanetPos.value.copy(m.renderPos);
      u.uPlanetR.value = renderR;

      m.orbitLine.visible = showAllOrbits;
      if (showAllOrbits) {
        projectOrbitTrack(m.orbitSamplesKm, null, originX, originY, originZ, invKmPerUnit, m.orbitArr, m.orbitAttr);
        m.orbitMat.uniforms.uBodyPhase.value = evalStandishPhase(mCfg.elements, jd);
        m.orbitMat.uniforms.uBodyPos.value.copy(m.renderPos);
        m.orbitMat.uniforms.uBodyRadius.value = renderR;
      }
    }

    // Smoothly dim planetary orbit tracks when zoomed right up against ANY planet, moon, spacecraft, OR the Sun
    // so close-up space photography stays completely free of wireframe lines!
    const camSunRatio = v64Len(camWorldKm) / SUN_RADIUS_KM;
    const minFocusRatio = Math.min(minCamPlanetRatio, camSunRatio * 0.65);
    const closeOrbitFade = Math.max(0, Math.min(1, (minFocusRatio - 6.5) / 14.0));
    const camSunAu = v64Len(camWorldKm) / AU_KM;
    const sysOrbitFade = 1.0 - Math.max(0, Math.min(1, (camSunAu - 120.0) / 280.0));
    const orbitOpacityMult = closeOrbitFade * sysOrbitFade;
    const orreryOp = orreryBlendOverride !== undefined
      ? orreryBlendOverride
      : (spectralBus.uniforms.uIllustrated ? spectralBus.uniforms.uIllustrated.value : 0.0);
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.orbitLine.visible) {
        const baseOp = b.cfg.isDwarf ? (0.24 + orreryOp * 0.14) : (0.36 + orreryOp * 0.24);
        const eff = baseOp * orbitOpacityMult;
        b.orbitMat.uniforms.uOpacity.value = eff;
        if (eff < 0.005) b.orbitLine.visible = false;
      }
    }

    // 4. Update Main Asteroid Belt, Jupiter Trojans (L4/L5), & Kuiper Belt.
    // True naked-eye realism: real asteroid/Kuiper belts are ~1M km between rocks and completely invisible
    // to the human eye! Reveal them only in Long-Exposure, Infrared (warm dust glow), or Orbits: All overlay.
    const beltModeGain = Math.max(
      spectralBus.uniforms.uLongExposure.value,
      spectralBus.uniforms.uSpecIR.value,
      showAllOrbits ? 0.85 : 0.0,
    );
    const nearPlanetFade = Math.max(0, Math.min(1, (minCamPlanetRatio - 12.0) / 38.0));
    const farOuterFade = 1.0 - Math.max(0, Math.min(1, (camSunAu - 110.0) / 220.0));
    const mainFarFade = 1.0 - Math.max(0, Math.min(1, (camSunAu - 28.0) / 55.0));

    updateBelt(mainBelt, jd, originX, originY, originZ, invKmPerUnit, nearPlanetFade * mainFarFade * beltModeGain);
    updateBelt(kuiperBelt, jd, originX, originY, originZ, invKmPerUnit, nearPlanetFade * farOuterFade * beltModeGain);

    // Update Jupiter Trojans co-orbiting at Jupiter's live L4/L5 longitudes!
    const jup = bodiesById.jupiter;
    const trojanFade = nearPlanetFade * mainFarFade * beltModeGain;
    if (jup && trojanFade > 0.01) {
      jupiterTrojans.points.visible = true;
      jupiterTrojans.mat.uniforms.uOpacity.value = 0.36 * trojanFade;
      const jupLon = Math.atan2(-jup.posKm[2], jup.posKm[0]);
      for (let i = 0; i < trojanCount; i++) {
        const th = jupLon + trojanRelAngles[i];
        const px = trojanRadiiKm[i] * Math.cos(th);
        const py = trojanYKm[i];
        const pz = -trojanRadiiKm[i] * Math.sin(th);
        const ux = (px - originX) * invKmPerUnit;
        const uy = (py - originY) * invKmPerUnit;
        const uz = (pz - originZ) * invKmPerUnit;
        const d = Math.hypot(ux, uy, uz);
        const j = i * 3;
        if (d > FAR_CLAMP_UNITS) {
          const s = FAR_CLAMP_UNITS / d;
          trojanPos32[j] = ux * s; trojanPos32[j + 1] = uy * s; trojanPos32[j + 2] = uz * s;
        } else {
          trojanPos32[j] = ux; trojanPos32[j + 1] = uy; trojanPos32[j + 2] = uz;
        }
      }
      jupiterTrojans.posAttr.needsUpdate = true;
    } else {
      jupiterTrojans.points.visible = false;
    }
  }

  return {
    bodies,
    bodiesById,
    moons,
    comets,
    minorBodies,
    minorById,
    stepPositions,
    update,
  };
}
