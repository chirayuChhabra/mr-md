// Real JPL Standish J2000 Keplerian ephemeris for all 8 planets, dwarf planets,
// major moons, iconic comets, named asteroids, and real human spacecraft orbits.
// All positions returned in Float64 km in our J2000 Heliocentric Ecliptic frame:
//   +X = Vernal Equinox, +Y = North Ecliptic Pole, -Z = Ecliptic lon +90 deg.

import {
  AU_KM,
  DEG2RAD,
  J2000_JD,
  SUN_RADIUS_KM,
  equatorialToEcliptic,
  eclipticLonLatToVec3,
} from "./constants.js";

// Solve Kepler's equation M = E - e*sin(E) in radians to Float64 precision.
export function solveKeplerRad(M, e) {
  let m = M % (Math.PI * 2);
  if (m > Math.PI) m -= Math.PI * 2;
  if (m < -Math.PI) m += Math.PI * 2;
  let E = e < 0.8 ? m + e * Math.sin(m) : Math.PI * Math.sign(m || 1);
  for (let i = 0; i < 8; i++) {
    const f = E - e * Math.sin(E) - m;
    const fp = 1 - e * Math.cos(E);
    const d = f / fp;
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

// Compute heliocentric ecliptic position (km) from J2000 Keplerian elements at Julian Date jd.
// Elements: { a, aDot, e, eDot, I, IDot, L, LDot, longPeri, longPeriDot, longNode, longNodeDot }
// Angles in degrees; rates per Julian century (36525 days); a in AU.
export function evalStandishOrbit(el, jd, outKm) {
  const T = (jd - J2000_JD) / 36525.0;
  const a = (el.a + (el.aDot || 0) * T) * AU_KM;
  const e = el.e + (el.eDot || 0) * T;
  const I = (el.I + (el.IDot || 0) * T) * DEG2RAD;
  const L = (el.L + (el.LDot || 0) * T) * DEG2RAD;
  const wBar = (el.longPeri + (el.longPeriDot || 0) * T) * DEG2RAD;
  const Omega = (el.longNode + (el.longNodeDot || 0) * T) * DEG2RAD;

  const omega = wBar - Omega;
  const M = L - wBar;
  const E = solveKeplerRad(M, e);

  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const xPrime = a * (cosE - e);
  const yPrime = a * Math.sqrt(Math.max(0, 1 - e * e)) * sinE;

  const cosO = Math.cos(Omega), sinO = Math.sin(Omega);
  const cosw = Math.cos(omega), sinw = Math.sin(omega);
  const cosI = Math.cos(I), sinI = Math.sin(I);

  // Standard ecliptic coordinates (ex, ey, ez) where ez = ecliptic north
  const ex = (cosw * cosO - sinw * sinO * cosI) * xPrime + (-sinw * cosO - cosw * sinO * cosI) * yPrime;
  const ey = (cosw * sinO + sinw * cosO * cosI) * xPrime + (-sinw * sinO + cosw * cosO * cosI) * yPrime;
  const ez = (sinw * sinI) * xPrime + (cosw * sinI) * yPrime;

  // Map into Three.js Y-up right-handed Ecliptic: (X=ex, Y=ez, Z=-ey)
  outKm[0] = ex;
  outKm[1] = ez;
  outKm[2] = -ey;
  return outKm;
}

// Evaluate an arbitrary Keplerian ellipse by true anomaly nu (rad) in km.
export function evalKeplerAtNu(aKm, e, incDeg, nodeDeg, argPeriDeg, nu, outKm) {
  const r = (aKm * (1 - e * e)) / (1 + e * Math.cos(nu));
  const xPrime = r * Math.cos(nu);
  const yPrime = r * Math.sin(nu);

  const I = incDeg * DEG2RAD;
  const Omega = nodeDeg * DEG2RAD;
  const omega = argPeriDeg * DEG2RAD;

  const cosO = Math.cos(Omega), sinO = Math.sin(Omega);
  const cosw = Math.cos(omega), sinw = Math.sin(omega);
  const cosI = Math.cos(I), sinI = Math.sin(I);

  const ex = (cosw * cosO - sinw * sinO * cosI) * xPrime + (-sinw * cosO - cosw * sinO * cosI) * yPrime;
  const ey = (cosw * sinO + sinw * cosO * cosI) * xPrime + (-sinw * sinO + cosw * cosO * cosI) * yPrime;
  const ez = (sinw * sinI) * xPrime + (cosw * sinI) * yPrime;

  outKm[0] = ex;
  outKm[1] = ez;
  outKm[2] = -ey;
  return outKm;
}

// Compute orbital speed via vis-viva equation (km/s) given rKm and aKm around Sun.
const MU_SUN_KM3_S2 = 1.32712440018e11;
export function solarOrbitalSpeedKmS(rKm, aKm) {
  return Math.sqrt(Math.max(0, MU_SUN_KM3_S2 * (2 / Math.max(1000, rKm) - 1 / Math.max(1000, aKm))));
}

// JPL Approximate Positions of the Planets (1800-2050 AD) + real physical parameters.
// North Pole RA/Dec (IAU WGCCRE) gives exact 3D axial orientation in J2000 Ecliptic!
export const PLANETS = [
  {
    id: "sun",
    name: "Sun (Sol)",
    type: "G2V Main-Sequence Star",
    radiusKm: SUN_RADIUS_KM,
    tempK: 5778,
    rotHours: 609.12, // ~25.38 days equatorial sidereal
    poleRA: 286.13,
    poleDec: 63.87,
    obliquityDeg: 7.25,
    albedo: 1.0,
    isStar: true,
    texDay: "sun.jpg",
    massStr: "1.989 × 10³⁰ kg",
    moons: [],
  },
  {
    id: "mercury",
    name: "Mercury",
    type: "Terrestrial Planet",
    radiusKm: 2439.7,
    tempK: 440,
    rotHours: 1407.6,
    poleRA: 281.01,
    poleDec: 61.45,
    obliquityDeg: 0.034,
    albedo: 0.088,
    texDay: "mercury_2k.jpg",
    fallbackTex: "mercury.jpg",
    orbitColor: 0x9ca3af,
    // Weak offset intrinsic dipole discovered by Mariner 10 / MESSENGER (offset +0.2 R_M north!)
    atmo: {
      rayleigh: [0.6, 0.6, 0.65], mie: [0.7, 0.65, 0.6], scaleH: 0.004, density: 0.0,
      magKind: "mercury", magTilt: 0.05, magR: 2.35, magOffsetY: 0.20,
      magColors: [0x3b82f6, 0xfbbf24, 0xe0f2fe],
    },
    elements: {
      a: 0.38709927, aDot: 0.00000037,
      e: 0.20563593, eDot: 0.00001906,
      I: 7.00497902, IDot: -0.00594749,
      L: 252.25032350, LDot: 149472.67411175,
      longPeri: 77.45779628, longPeriDot: 0.16047689,
      longNode: 48.33076593, longNodeDot: -0.12534081,
    },
    moons: [],
  },
  {
    id: "venus",
    name: "Venus",
    type: "Terrestrial Planet",
    radiusKm: 6051.8,
    tempK: 737,
    rotHours: -5832.5, // Retrograde rotation
    poleRA: 272.76,
    poleDec: 67.16,
    obliquityDeg: 177.36,
    albedo: 0.76,
    texDay: "venus_atmo_2k.jpg",
    texSurface: "venus_surface_2k.jpg",
    fallbackTex: "venus.jpg",
    orbitColor: 0xe6c280,
    atmo: {
      rayleigh: [0.98, 0.78, 0.44], mie: [1.0, 0.74, 0.38], scaleH: 0.032, density: 1.45, irGlow: 0.95,
      // No intrinsic dynamo: draped induced ionospheric magnetosphere + twin amber tail!
      magKind: "induced", magTilt: 0.0, magR: 2.6,
      magColors: [0xd97706, 0xf59e0b, 0xfef3c7],
    },
    elements: {
      a: 0.72333566, aDot: 0.00000390,
      e: 0.00677672, eDot: -0.00004107,
      I: 3.39467605, IDot: -0.00078890,
      L: 181.97909950, LDot: 58517.81538729,
      longPeri: 131.60246718, longPeriDot: 0.00268329,
      longNode: 76.67984255, longNodeDot: -0.27769418,
    },
    moons: [],
  },
  {
    id: "earth",
    name: "Earth",
    type: "Terrestrial Planet",
    radiusKm: 6371.0,
    tempK: 288,
    rotHours: 23.9345,
    poleRA: 0.0,
    poleDec: 90.0,
    obliquityDeg: 23.439,
    albedo: 0.306,
    texDay: "earth_day.jpg",
    texNight: "earth_night.jpg",
    texClouds: "earth_clouds_2k.jpg",
    fallbackTex: "earth.jpg",
    orbitColor: 0x4ea8de,
    atmo: {
      rayleigh: [0.24, 0.56, 1.0], mie: [1.0, 0.52, 0.24], scaleH: 0.024, density: 1.15, aurora: 0x34e89e,
      magKind: "dipole", magTilt: 0.19, magR: 10.5,
      magColors: [0x0f3fa8, 0x2a7fff, 0x7dd3fc],
    },
    elements: {
      a: 1.00000261, aDot: 0.00000562,
      e: 0.01671123, eDot: -0.00004392,
      I: -0.00001531, IDot: -0.01294668,
      L: 100.46457166, LDot: 35999.37244981,
      longPeri: 102.93768193, longPeriDot: 0.32327364,
      longNode: 0.0, longNodeDot: 0.0,
    },
    moons: [
      { id: "moon", name: "Moon (Luna)", radiusKm: 1737.4, aKm: 384400, e: 0.0549, incDeg: 5.145, nodeDeg: 125.08, argPeriDeg: 318.15, periodDays: 27.32166, L0Deg: 218.316, texDay: "moon_2k.jpg", fallbackTex: "moon.jpg", tidallyLocked: true, albedo: 0.12 },
    ],
  },
  {
    id: "mars",
    name: "Mars",
    type: "Terrestrial Planet",
    radiusKm: 3389.5,
    tempK: 210,
    rotHours: 24.6229,
    poleRA: 317.681,
    poleDec: 52.886,
    obliquityDeg: 25.19,
    albedo: 0.17,
    texDay: "mars_2k.jpg",
    fallbackTex: "mars.jpg",
    orbitColor: 0xd96b43,
    atmo: {
      rayleigh: [0.88, 0.48, 0.28], mie: [0.95, 0.56, 0.34], scaleH: 0.022, density: 0.45,
      // Induced bow shock + southern-hemisphere crustal remnant magnetic umbrellas (MAVEN!)
      magKind: "mars", magTilt: 0.0, magR: 2.8,
      magColors: [0xc2410c, 0xfb923c, 0x38bdf8],
    },
    elements: {
      a: 1.52371034, aDot: 0.00001847,
      e: 0.09339410, eDot: 0.00007882,
      I: 1.84969142, IDot: -0.00813131,
      L: -4.55343205, LDot: 19140.30268499,
      longPeri: -23.94362959, longPeriDot: 0.44441088,
      longNode: 49.55953891, longNodeDot: -0.29257343,
    },
    moons: [
      { id: "phobos", name: "Phobos", radiusKm: 11.08, aKm: 9376, e: 0.0151, incDeg: 1.09, nodeDeg: 46, argPeriDeg: 150, periodDays: 0.3189, L0Deg: 30, irregular: [1.22, 0.94, 0.84], color: 0x7c7168, tidallyLocked: true },
      { id: "deimos", name: "Deimos", radiusKm: 6.2, aKm: 23458, e: 0.0003, incDeg: 0.93, nodeDeg: 316, argPeriDeg: 260, periodDays: 1.263, L0Deg: 190, irregular: [1.24, 0.98, 0.86], color: 0x8a7e72, tidallyLocked: true },
    ],
  },
  {
    id: "jupiter",
    name: "Jupiter",
    type: "Gas Giant",
    radiusKm: 69911.0,
    oblateness: 0.06487,
    tempK: 165,
    rotHours: 9.925,
    poleRA: 268.057,
    poleDec: 64.495,
    obliquityDeg: 3.13,
    albedo: 0.538,
    texDay: "jupiter_2k.jpg",
    fallbackTex: "jupiter.jpg",
    orbitColor: 0xd4a373,
    isGasGiant: true,
    atmo: {
      rayleigh: [0.85, 0.72, 0.55], mie: [0.92, 0.68, 0.45], scaleH: 0.018, density: 0.55, aurora: 0x5aaeff,
      // Massive co-rotating magnetodisk + intense Io plasma torus + fierce synchrotron belts
      magKind: "magnetodisk", magTilt: 0.17, magR: 18.0, ioTorus: true, irGlow: 0.88,
      magColors: [0x1e3a8a, 0x6366f1, 0x38bdf8],
    },
    elements: {
      a: 5.20288700, aDot: -0.00011607,
      e: 0.04838624, eDot: -0.00013253,
      I: 1.30439695, IDot: -0.00183714,
      L: 34.39644051, LDot: 3034.74612775,
      longPeri: 14.72847983, longPeriDot: 0.21252668,
      longNode: 100.47390909, longNodeDot: 0.20469106,
    },
    moons: [
      { id: "io", name: "Io", radiusKm: 1821.5, aKm: 421700, e: 0.0041, incDeg: 0.05, nodeDeg: 43, argPeriDeg: 84, periodDays: 1.7691, L0Deg: 106, palette: ["#e6c862", "#9c5e28", "#f7e9a8"], tidallyLocked: true },
      { id: "europa", name: "Europa", radiusKm: 1560.8, aKm: 671100, e: 0.009, incDeg: 0.47, nodeDeg: 219, argPeriDeg: 88, periodDays: 3.5512, L0Deg: 175, palette: ["#dfd4c4", "#98755c", "#f2f5f7"], tidallyLocked: true },
      { id: "ganymede", name: "Ganymede", radiusKm: 2631.2, aKm: 1070400, e: 0.0013, incDeg: 0.20, nodeDeg: 63, argPeriDeg: 192, periodDays: 7.1546, L0Deg: 315, palette: ["#a69c90", "#655d54", "#d1c9be"], tidallyLocked: true },
      { id: "callisto", name: "Callisto", radiusKm: 2410.3, aKm: 1882700, e: 0.0074, incDeg: 0.19, nodeDeg: 298, argPeriDeg: 52, periodDays: 16.689, L0Deg: 181, palette: ["#6b6259", "#413b35", "#998f84"], tidallyLocked: true },
    ],
  },
  {
    id: "saturn",
    name: "Saturn",
    type: "Ringed Gas Giant",
    radiusKm: 58232.0,
    oblateness: 0.09796,
    tempK: 134,
    rotHours: 10.656,
    poleRA: 40.589,
    poleDec: 83.537,
    obliquityDeg: 26.73,
    albedo: 0.499,
    texDay: "saturn_2k.jpg",
    fallbackTex: "saturn.jpg",
    orbitColor: 0xe9d5a1,
    isGasGiant: true,
    hasRings: true,
    ringInnerR: 1.239, // C-ring inner edge (~74,500 km / 60,268 eq R)
    ringOuterR: 2.326, // A-ring outer edge (~136,775 km)
    atmo: {
      rayleigh: [0.92, 0.82, 0.62], mie: [0.95, 0.78, 0.52], scaleH: 0.020, density: 0.50, aurora: 0x62dcff,
      // Almost perfectly axis-aligned dipole (< 1 deg tilt) + Enceladus E-ring water-ion sheet
      magKind: "saturn", magTilt: 0.015, magR: 12.5, enceladusSheet: true, irGlow: 0.68,
      magColors: [0x0e7490, 0x22d3ee, 0xcffafe],
    },
    elements: {
      a: 9.53667594, aDot: -0.00125060,
      e: 0.05386179, eDot: -0.00050991,
      I: 2.48599187, IDot: 0.00193609,
      L: 49.95424423, LDot: 1222.49362201,
      longPeri: 92.59887831, longPeriDot: -0.41897216,
      longNode: 113.66242448, longNodeDot: -0.28867794,
    },
    moons: [
      { id: "enceladus", name: "Enceladus", radiusKm: 252.1, aKm: 238040, e: 0.0047, incDeg: 0.02, nodeDeg: 0, argPeriDeg: 0, periodDays: 1.3702, L0Deg: 40, palette: ["#eef5fa", "#bfd2df", "#ffffff"], tidallyLocked: true, albedo: 0.81 },
      { id: "rhea", name: "Rhea", radiusKm: 763.8, aKm: 527108, e: 0.001, incDeg: 0.35, nodeDeg: 0, argPeriDeg: 0, periodDays: 4.5182, L0Deg: 130, palette: ["#c7c3bd", "#8d8983", "#e2dfd9"], tidallyLocked: true },
      { id: "titan", name: "Titan", radiusKm: 2574.7, aKm: 1221870, e: 0.0288, incDeg: 0.35, nodeDeg: 28, argPeriDeg: 180, periodDays: 15.945, L0Deg: 250, palette: ["#d69e4a", "#a66d24", "#edc378"], hasHaze: true, tidallyLocked: true },
      { id: "iapetus", name: "Iapetus", radiusKm: 734.5, aKm: 3560820, e: 0.0286, incDeg: 15.47, nodeDeg: 81, argPeriDeg: 271, periodDays: 79.3215, L0Deg: 320, palette: ["#cfcbc4", "#362b23", "#e6e3dd"], tidallyLocked: true },
    ],
  },
  {
    id: "uranus",
    name: "Uranus",
    type: "Ice Giant",
    radiusKm: 25362.0,
    oblateness: 0.0229,
    tempK: 76,
    rotHours: -17.24, // Retrograde axial roll
    poleRA: 257.311,
    poleDec: -15.175,
    obliquityDeg: 97.77,
    albedo: 0.488,
    texDay: "uranus_2k.jpg",
    fallbackTex: "uranus.jpg",
    orbitColor: 0x7dd3fc,
    isGasGiant: true,
    hasThinRings: true,
    atmo: {
      rayleigh: [0.48, 0.85, 0.92], mie: [0.42, 0.74, 0.86], scaleH: 0.024, density: 0.65,
      // Extreme 59 deg tilt + 0.33 R_U offset -> twisted helical corkscrew magnetotail!
      magKind: "corkscrew", magTilt: 1.03, magR: 11.0, magOffsetY: 0.33, corkscrewTwist: 1.4, irGlow: 0.35,
      magColors: [0x0f766e, 0x2dd4bf, 0x99f6e4],
    },
    elements: {
      a: 19.18916464, aDot: -0.00196176,
      e: 0.04725744, eDot: -0.00004397,
      I: 0.77263783, IDot: -0.00242939,
      L: 313.23810451, LDot: 428.48202785,
      longPeri: 170.95427630, longPeriDot: 0.40805281,
      longNode: 74.01692503, longNodeDot: 0.04240589,
    },
    moons: [
      { id: "miranda", name: "Miranda", radiusKm: 235.8, aKm: 129390, e: 0.0013, incDeg: 4.23, nodeDeg: 0, argPeriDeg: 0, periodDays: 1.4135, L0Deg: 25, palette: ["#a9a6a0", "#6e6b66", "#d4d1cb"], tidallyLocked: true },
      { id: "ariel", name: "Ariel", radiusKm: 578.9, aKm: 191020, e: 0.0012, incDeg: 0.26, nodeDeg: 0, argPeriDeg: 0, periodDays: 2.5204, L0Deg: 115, palette: ["#bbb8b2", "#807d77", "#dedbd5"], tidallyLocked: true },
      { id: "titania", name: "Titania", radiusKm: 788.4, aKm: 435910, e: 0.0011, incDeg: 0.34, nodeDeg: 0, argPeriDeg: 0, periodDays: 8.7062, L0Deg: 220, palette: ["#b4aba2", "#756d66", "#d8d1c9"], tidallyLocked: true },
      { id: "oberon", name: "Oberon", radiusKm: 761.4, aKm: 583520, e: 0.0014, incDeg: 0.06, nodeDeg: 0, argPeriDeg: 0, periodDays: 13.463, L0Deg: 310, palette: ["#9d948d", "#605852", "#c3bab3"], tidallyLocked: true },
    ],
  },
  {
    id: "neptune",
    name: "Neptune",
    type: "Ice Giant",
    radiusKm: 24622.0,
    oblateness: 0.0171,
    tempK: 72,
    rotHours: 16.11,
    poleRA: 299.36,
    poleDec: 43.46,
    obliquityDeg: 28.32,
    albedo: 0.442,
    texDay: "neptune_2k.jpg",
    fallbackTex: "neptune.jpg",
    orbitColor: 0x3b82f6,
    isGasGiant: true,
    atmo: {
      rayleigh: [0.24, 0.52, 0.98], mie: [0.28, 0.44, 0.90], scaleH: 0.025, density: 0.72,
      // Extreme 47 deg tilt + 0.55 R_N offset -> asymmetric royal-indigo corkscrew magnetosphere!
      magKind: "corkscrew", magTilt: 0.82, magR: 11.5, magOffsetY: -0.55, corkscrewTwist: 1.15, irGlow: 0.42,
      magColors: [0x312e81, 0x6366f1, 0x93c5fd],
    },
    elements: {
      a: 30.06992276, aDot: 0.00026291,
      e: 0.00859048, eDot: 0.00005105,
      I: 1.77004347, IDot: 0.00035372,
      L: -55.12002969, LDot: 218.45945325,
      longPeri: 44.96476227, longPeriDot: -0.32241464,
      longNode: 131.78422574, longNodeDot: -0.00508664,
    },
    moons: [
      { id: "triton", name: "Triton", radiusKm: 1353.4, aKm: 354759, e: 0.000016, incDeg: 156.885, nodeDeg: 177, argPeriDeg: 66, periodDays: -5.87685, L0Deg: 95, palette: ["#d6c3b6", "#988277", "#ede2d8"], tidallyLocked: true },
    ],
  },
  // Dwarf planets in true Keplerian orbits
  {
    id: "ceres",
    name: "Ceres",
    type: "Dwarf Planet (Main Belt)",
    radiusKm: 469.7,
    tempK: 168,
    rotHours: 9.074,
    poleRA: 291.42,
    poleDec: 66.76,
    obliquityDeg: 4.0,
    albedo: 0.09,
    texDay: "ceres_2k.jpg",
    orbitColor: 0x78716c,
    isDwarf: true,
    elements: { a: 2.7675, e: 0.0758, I: 10.593, L: 153.94, LDot: 7820.0, longPeri: 153.9, longNode: 80.305 },
    moons: [],
  },
  {
    id: "pluto",
    name: "Pluto",
    type: "Dwarf Planet (Kuiper Belt)",
    radiusKm: 1188.3,
    tempK: 44,
    rotHours: -153.29,
    poleRA: 132.99,
    poleDec: -6.16,
    obliquityDeg: 122.53,
    albedo: 0.58,
    texDay: "makemake_2k.jpg",
    orbitColor: 0xa89282,
    isDwarf: true,
    elements: { a: 39.4821, e: 0.2488, I: 17.1417, L: 238.9288, LDot: 145.2078, longPeri: 224.0668, longNode: 110.3035 },
    moons: [
      { id: "charon", name: "Charon", radiusKm: 606.0, aKm: 19591, e: 0.0002, incDeg: 0.08, nodeDeg: 223, argPeriDeg: 0, periodDays: 6.3872, L0Deg: 180, palette: ["#9b948e", "#6a5952", "#c8c2bc"], tidallyLocked: true },
    ],
  },
  {
    id: "haumea",
    name: "Haumea",
    type: "Dwarf Planet (Triaxial Ringed KBO)",
    radiusKm: 780.0,
    triaxial: [1.38, 0.72, 1.07],
    hasHaumeaRing: true,
    tempK: 32,
    rotHours: 3.915, // Fastest-spinning large body in Solar System!
    poleRA: 282.6,
    poleDec: -13.0,
    obliquityDeg: 126.0,
    albedo: 0.66,
    texDay: "haumea_2k.jpg",
    orbitColor: 0xcbd5e1,
    isDwarf: true,
    elements: { a: 43.116, e: 0.1964, I: 28.214, L: 215.7, LDot: 127.0, longPeri: 361.0, longNode: 122.17 },
    moons: [],
  },
  {
    id: "makemake",
    name: "Makemake",
    type: "Dwarf Planet (Kuiper Belt)",
    radiusKm: 715.0,
    tempK: 36,
    rotHours: 22.83,
    poleRA: 270.0,
    poleDec: 60.0,
    obliquityDeg: 29.0,
    albedo: 0.81,
    texDay: "makemake_2k.jpg",
    orbitColor: 0xc08a6c,
    isDwarf: true,
    elements: { a: 45.43, e: 0.1613, I: 28.984, L: 171.2, LDot: 117.5, longPeri: 15.0, longNode: 79.62 },
    moons: [],
  },
  {
    id: "eris",
    name: "Eris",
    type: "Dwarf Planet (Scattered Disk)",
    radiusKm: 1163.0,
    tempK: 30,
    rotHours: 25.9,
    poleRA: 200.0,
    poleDec: 12.0,
    obliquityDeg: 78.0,
    albedo: 0.96,
    texDay: "eris_2k.jpg",
    orbitColor: 0xe2e8f0,
    isDwarf: true,
    elements: { a: 67.864, e: 0.4361, I: 44.04, L: 205.9, LDot: 64.4, longPeri: 187.5, longNode: 35.95 },
    moons: [
      { id: "dysnomia", name: "Dysnomia", radiusKm: 350.0, aKm: 37273, e: 0.006, incDeg: 61.3, nodeDeg: 139, argPeriDeg: 180, periodDays: 15.786, L0Deg: 75, palette: ["#6a6866", "#3d3c3b", "#92908d"], tidallyLocked: true },
    ],
  },
];

// Iconic comets in true Keplerian heliocentric orbits (6 classic comets)
export const COMETS = [
  {
    id: "halley",
    name: "1P/Halley",
    type: "Periodic Comet",
    radiusKm: 5.5,
    aAu: 17.834,
    e: 0.96714,
    incDeg: 162.26,
    nodeDeg: 58.42,
    argPeriDeg: 111.33,
    tpJd: 2446467.395, // 1986 perihelion
    periodDays: 27510,
    desc: "Retrograde short-period comet returning to the inner Solar System every 75.3 years.",
  },
  {
    id: "halebopp",
    name: "C/1995 O1 (Hale-Bopp)",
    type: "Long-Period Comet",
    radiusKm: 30.0,
    aAu: 186.0,
    e: 0.995086,
    incDeg: 89.43,
    nodeDeg: 282.47,
    argPeriDeg: 130.59,
    tpJd: 2450539.64,
    periodDays: 925000,
    desc: "Massive 60 km comet nucleus famous for its twin dust and blue ion tails in 1997.",
  },
  {
    id: "encke",
    name: "2P/Encke",
    type: "Short-Period Comet",
    radiusKm: 2.4,
    aAu: 2.215,
    e: 0.8483,
    incDeg: 11.78,
    nodeDeg: 334.57,
    argPeriDeg: 186.54,
    tpJd: 2460240.0,
    periodDays: 1204.2,
    desc: "Shortest orbital period of any bright periodic comet (3.3 years), source of the Taurid meteor stream.",
  },
  {
    id: "churyumov",
    name: "67P/Churyumov-Gerasimenko",
    type: "Jupiter-Family Comet",
    radiusKm: 2.0,
    aAu: 3.463,
    e: 0.64102,
    incDeg: 7.04,
    nodeDeg: 50.14,
    argPeriDeg: 12.78,
    tpJd: 2457247.6,
    periodDays: 2351.8,
    desc: "Bilobed rubber-duck comet explored up close by ESA's Rosetta orbiter and Philae lander.",
  },
  {
    id: "swifttuttle",
    name: "109P/Swift-Tuttle",
    type: "Halley-Type Comet",
    radiusKm: 13.0,
    aAu: 26.092,
    e: 0.9632,
    incDeg: 113.45,
    nodeDeg: 139.38,
    argPeriDeg: 152.98,
    tpJd: 2448968.5,
    periodDays: 48695,
    desc: "Large 26 km retrograde comet whose debris stream produces Earth's annual Perseid meteor shower.",
  },
  {
    id: "neowise",
    name: "C/2020 F3 (NEOWISE)",
    type: "Long-Period Comet",
    radiusKm: 2.5,
    aAu: 358.0,
    e: 0.99918,
    incDeg: 128.94,
    nodeDeg: 61.01,
    argPeriDeg: 37.28,
    tpJd: 2459034.18,
    periodDays: 2475000,
    desc: "Retrograde bright comet observed across northern skies in July 2020.",
  },
  {
    id: "tsuchinshan",
    name: "C/2023 A3 (Tsuchinshan–ATLAS)",
    type: "Oort Cloud Great Comet",
    radiusKm: 4.5,
    aAu: 112.0,
    e: 0.9965,
    incDeg: 139.11,
    nodeDeg: 21.56,
    argPeriDeg: 308.49,
    tpJd: 2460580.5, // Sep 2024 perihelion
    periodDays: 432000,
    desc: "Dazzling Oort Cloud comet with an expansive golden dust fan and sharp blue ion tail.",
  },
];

// 9 Named Asteroids, Centaur & Kuiper Belt Object at exact 1:1 physical radii & J2000 orbits
export const MINOR_BODIES = [
  {
    id: "vesta", name: "4 Vesta", type: "Main-Belt Asteroid (Basaltic)",
    radiusKm: 262.7, shape: "vesta", color: 0x9b948b, roughness: 0.88, metalness: 0.08, seed: 701,
    desc: "Second-most-massive main-belt body, scarred by the 500 km Rheasilvia impact basin at its south pole.",
    elements: { a: 2.3618, e: 0.0887, I: 7.142, L: 255.0, LDot: 9918.0, longPeri: 255.0, longNode: 103.85 },
  },
  {
    id: "pallas", name: "2 Pallas", type: "Main-Belt Asteroid (Carbonaceous)",
    radiusKm: 256.0, shape: "craggy", color: 0x767472, roughness: 0.94, metalness: 0.06, seed: 702,
    desc: "Massive protoplanet locked in a steep 34.8° inclined orbit across the Main Asteroid Belt.",
    elements: { a: 2.773, e: 0.2305, I: 34.837, L: 148.0, LDot: 7796.0, longPeri: 123.1, longNode: 173.08 },
  },
  {
    id: "hygiea", name: "10 Hygiea", type: "Main-Belt Asteroid (C-Type)",
    radiusKm: 217.0, shape: "craggy", color: 0x5c5b5a, roughness: 0.96, metalness: 0.04, seed: 703,
    desc: "Dark, nearly spherical carbonaceous asteroid dominating the outer Main Belt.",
    elements: { a: 3.1415, e: 0.1125, I: 3.831, L: 310.0, LDot: 6465.0, longPeri: 235.5, longNode: 283.2 },
  },
  {
    id: "psyche", name: "16 Psyche", type: "Metallic Asteroid (M-Type)",
    radiusKm: 113.0, shape: "craggy", color: 0x9aa3ad, roughness: 0.52, metalness: 0.65, seed: 704,
    desc: "Dense metal-rich world thought to be the exposed iron-nickel core of a shattered planetesimal.",
    elements: { a: 2.923, e: 0.1339, I: 3.096, L: 72.0, LDot: 7205.0, longPeri: 19.1, longNode: 150.1 },
  },
  {
    id: "eros", name: "433 Eros", type: "Near-Earth Asteroid (S-Type)",
    radiusKm: 8.42, shape: "peanut", color: 0x9d8670, roughness: 0.92, metalness: 0.06, seed: 705,
    desc: "Elongated peanut-shaped Amor asteroid orbited and landed on by NASA's NEAR Shoemaker spacecraft.",
    elements: { a: 1.458, e: 0.2227, I: 10.828, L: 115.0, LDot: 20460.0, longPeri: 123.1, longNode: 304.3 },
  },
  {
    id: "bennu", name: "101955 Bennu", type: "Near-Earth Asteroid (B-Type)",
    radiusKm: 0.245, shape: "diamond", color: 0x52504e, roughness: 0.97, metalness: 0.04, seed: 706,
    desc: "490-meter carbon-rich spinning-top rubble pile sampled and returned to Earth by NASA's OSIRIS-REx.",
    elements: { a: 1.1264, e: 0.2037, I: 6.035, L: 192.0, LDot: 30140.0, longPeri: 68.3, longNode: 2.06 },
  },
  {
    id: "itokawa", name: "25143 Itokawa", type: "Near-Earth Asteroid (S-Type)",
    radiusKm: 0.165, shape: "peanut", color: 0x968572, roughness: 0.93, metalness: 0.05, seed: 707,
    desc: "Tiny rubble-pile contact binary asteroid explored by JAXA's Hayabusa sample-return mission.",
    elements: { a: 1.324, e: 0.2802, I: 1.622, L: 318.0, LDot: 23620.0, longPeri: 231.9, longNode: 69.08 },
  },
  {
    id: "chiron", name: "2060 Chiron", type: "Centaur (Saturn-Uranus)",
    radiusKm: 107.5, shape: "craggy", color: 0x8999a8, roughness: 0.88, metalness: 0.05, hasHaze: true, seed: 708,
    desc: "Icy Centaur orbiting between Saturn and Uranus that sporadically erupts with a faint comet-like coma.",
    elements: { a: 13.698, e: 0.379, I: 6.923, L: 190.0, LDot: 710.0, longPeri: 188.8, longNode: 209.2 },
  },
  {
    id: "arrokoth", name: "486958 Arrokoth", type: "Kuiper Belt Object (Contact Binary)",
    radiusKm: 9.2, shape: "snowman", color: 0xa66e56, roughness: 0.91, metalness: 0.03, seed: 709,
    desc: "Pristine bilobed snowman KBO at 44.6 AU visited by New Horizons in 2019 — farthest world ever explored.",
    elements: { a: 44.581, e: 0.0417, I: 2.451, L: 295.0, LDot: 120.8, longPeri: 333.4, longNode: 159.0 },
  },
];

// Compute a planet's north pole unit vector in our Three.js J2000 Ecliptic frame.
export function getPlanetPoleEcliptic(cfg) {
  if (cfg.poleRA !== undefined && cfg.poleDec !== undefined) {
    return equatorialToEcliptic(cfg.poleRA, cfg.poleDec);
  }
  return [0, 1, 0];
}

// Evaluate a moon's offset in km relative to its host planet (in planet equatorial plane tilted by host pole).
export function evalMoonOffsetKm(moon, hostPoleVec3, jd, outKm) {
  const days = jd - J2000_JD;
  const meanMotion = (Math.PI * 2) / moon.periodDays;
  const M = (moon.L0Deg || 0) * DEG2RAD + meanMotion * days;
  const E = solveKeplerRad(M, moon.e || 0);
  const cosE = Math.cos(E), sinE = Math.sin(E);
  const xP = moon.aKm * (cosE - (moon.e || 0));
  const yP = moon.aKm * Math.sqrt(Math.max(0, 1 - (moon.e || 0) * (moon.e || 0))) * sinE;

  // Build local equatorial basis from host planet north pole (or ecliptic for Earth's Moon!)
  const isEclipticMoon = moon.id === "moon";
  const up = isEclipticMoon ? [0, 1, 0] : hostPoleVec3;
  // Local reference X orthogonal to up
  let rx = 1, ry = 0, rz = 0;
  const dot = rx * up[0] + ry * up[1] + rz * up[2];
  rx -= dot * up[0]; ry -= dot * up[1]; rz -= dot * up[2];
  const rLen = Math.hypot(rx, ry, rz) || 1;
  rx /= rLen; ry /= rLen; rz /= rLen;
  // Local Y_orb in plane (prograde = -Z direction so rx x (-yOrb) = up => yOrb = up x rx)
  const ux = up[1] * rz - up[2] * ry;
  const uy = up[2] * rx - up[0] * rz;
  const uz = up[0] * ry - up[1] * rx;

  // Apply orbital inclination and ascending node in that frame
  const I = (moon.incDeg || 0) * DEG2RAD;
  const Om = (moon.nodeDeg || 0) * DEG2RAD;
  const w = (moon.argPeriDeg || 0) * DEG2RAD;
  const cosO = Math.cos(Om), sinO = Math.sin(Om);
  const cosw = Math.cos(w), sinw = Math.sin(w);
  const cosI = Math.cos(I), sinI = Math.sin(I);

  const lx = (cosw * cosO - sinw * sinO * cosI) * xP + (-sinw * cosO - cosw * sinO * cosI) * yP;
  const ly = (cosw * sinO + sinw * cosO * cosI) * xP + (-sinw * sinO + cosw * cosO * cosI) * yP;
  const lz = (sinw * sinI) * xP + (cosw * sinI) * yP;

  // Map local (lx along rx, ly along -u for counter-clockwise prograde when viewed from +up, lz along up)
  outKm[0] = rx * lx - ux * ly + up[0] * lz;
  outKm[1] = ry * lx - uy * ly + up[1] * lz;
  outKm[2] = rz * lx - uz * ly + up[2] * lz;
  return outKm;
}

// Evaluate comet heliocentric position (km) at Julian Date jd.
export function evalCometPosKm(comet, jd, outKm) {
  const daysSincePeri = jd - comet.tpJd;
  const M = ((daysSincePeri / comet.periodDays) * Math.PI * 2) % (Math.PI * 2);
  const E = solveKeplerRad(M, comet.e);
  const cosE = Math.cos(E), sinE = Math.sin(E);
  const nu = Math.atan2(Math.sqrt(1 - comet.e * comet.e) * sinE, cosE - comet.e);
  return evalKeplerAtNu(comet.aAu * AU_KM, comet.e, comet.incDeg, comet.nodeDeg, comet.argPeriDeg, nu, outKm);
}

// Compute real escape-probe position for Voyager 1, Voyager 2, Pioneer 10 (km).
export function evalEscapeProbeKm(probe, jd, outKm) {
  const yearsSince2026 = (jd - 2461041.5) / 365.25;
  const distAu = probe.distAu2026 + probe.speedAuPerYr * yearsSince2026;
  const dir = probe.raDeg !== undefined
    ? equatorialToEcliptic(probe.raDeg, probe.decDeg)
    : eclipticLonLatToVec3(probe.eclLonDeg * DEG2RAD, probe.eclLatDeg * DEG2RAD);
  const km = distAu * AU_KM;
  outKm[0] = dir[0] * km;
  outKm[1] = dir[1] * km;
  outKm[2] = dir[2] * km;
  return outKm;
}
