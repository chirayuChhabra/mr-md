// Real human spacecraft fleet at 1:1 physical meter scale (converted to km)
// in true dynamical orbits (Keplerian planet/moon/heliocentric, Sun-Earth L2 Halo,
// and interstellar escape trajectories) with official NASA public-domain GLB models,
// lazy on-demand Draco/GLTF loading, photoreal PBR lighting (direct Sun, planetshine
// bounce, exact angular-disc eclipse umbra/penumbra), and 5-band spectral shaders.

import {
  AU_KM,
  DEG2RAD,
  J2000_JD,
  SUN_RADIUS_KM,
  projectToRender,
  v64Dist,
} from "./constants.js";
import {
  solveKeplerRad,
  evalKeplerAtNu,
  evalEscapeProbeKm,
} from "./ephemeris.js";

const MODEL_BASE_PATH = "assets/models/";
const DRACO_DECODER_PATH =
  "https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/libs/draco/gltf/";

// Gravitational parameters (km^3 / s^2) for exact vis-viva orbital velocity.
const MU_BY_HOST = {
  sun: 1.32712440018e11,
  earth: 398600.4418,
  moon: 4902.800066,
  mars: 42828.375214,
  jupiter: 126686534.0,
  saturn: 37931187.0,
};

// Default host radii (km) and atmosphere flags for eclipse / planetshine calculations.
const HOST_FALLBACK = {
  sun: { radiusKm: SUN_RADIUS_KM, hasAtmo: false, shineHex: 0x000000, shineGain: 0.0 },
  earth: { radiusKm: 6371.0, hasAtmo: true, shineHex: 0x6cb8ff, shineGain: 1.05, cityGlow: 0.75 },
  moon: { radiusKm: 1737.4, hasAtmo: false, shineHex: 0xa4aab3, shineGain: 0.36, cityGlow: 0.0 },
  mars: { radiusKm: 3389.5, hasAtmo: true, shineHex: 0xe27c44, shineGain: 0.58, cityGlow: 0.0 },
  jupiter: { radiusKm: 69911.0, hasAtmo: true, shineHex: 0xdab482, shineGain: 0.62, cityGlow: 0.0 },
  saturn: { radiusKm: 58232.0, hasAtmo: true, shineHex: 0xebd197, shineGain: 0.66, cityGlow: 0.0 },
};

// Complete 11-spacecraft catalog with real physical dimensions (km), real orbital elements,
// official NASA GLB filenames, and attitude-control laws.
const SPACECRAFT_DEFS = [
  {
    id: "iss",
    name: "International Space Station",
    spec: "LEO Orbital Laboratory · 109 m",
    desc: "Crewed modular space station orbiting Earth every 92.7 minutes at 408 km altitude in nadir-locked LVLH attitude.",
    hostId: "earth",
    modelFile: "iss.glb",
    preloadDelayMs: 350,
    sizeKm: 0.109,
    aKm: 6371.0 + 408.0,
    e: 0.0005,
    incDeg: 51.64,
    nodeDeg: 42.0,
    argPeriDeg: 28.0,
    L0Deg: 112.0,
    periodDays: 92.68 / 1440.0,
    orbitColor: 0x67e8f9,
    attitude: "lvlh",
    rangeLabel: "408 km LEO",
  },
  {
    id: "hubble",
    name: "Hubble Space Telescope",
    spec: "2.4 m Optical/UV Observatory · 13.2 m",
    desc: "Space observatory in 540 km low Earth orbit capturing deep-field optical and ultraviolet astronomy since 1990.",
    hostId: "earth",
    modelFile: "hubble.glb",
    sizeKm: 0.0132,
    aKm: 6371.0 + 540.0,
    e: 0.0003,
    incDeg: 28.47,
    nodeDeg: 196.0,
    argPeriDeg: 85.0,
    L0Deg: 245.0,
    periodDays: 95.42 / 1440.0,
    orbitColor: 0x93c5fd,
    attitude: "inertial-perp-sun",
    rangeLabel: "540 km LEO",
  },
  {
    id: "jwst",
    name: "James Webb Space Telescope",
    spec: "6.5 m Cryogenic IR Observatory · 21.2 m",
    desc: "Infrared observatory orbiting the Sun-Earth L2 Lagrange point 1.5M km from Earth, shielded at ~40 K behind a 5-layer Kapton sunshield.",
    hostId: "earth",
    isL2: true,
    modelFile: "jwst.glb",
    preloadDelayMs: 850,
    sizeKm: 0.0212,
    l2DistKm: 1500000.0,
    haloAmpYKm: 400000.0,
    haloAmpZKm: 250000.0,
    haloAmpXKm: 165000.0,
    periodDays: 180.0,
    phase0Rad: 0.85,
    orbitColor: 0xfbbf24,
    attitude: "sunshield-minus-y",
    coldSideShield: true,
    rangeLabel: "Sun-Earth L2 · 1.5M km",
  },
  {
    id: "lro",
    name: "Lunar Reconnaissance Orbiter",
    spec: "Polar Lunar Mapper · 3.7 m",
    desc: "NASA polar orbiter mapping the lunar surface, permanently shadowed craters, and landing sites from 50 km altitude.",
    hostId: "moon",
    modelFile: "lro.glb",
    sizeKm: 0.0037,
    aKm: 1737.4 + 50.0,
    e: 0.0004,
    incDeg: 89.8,
    nodeDeg: 72.0,
    argPeriDeg: 10.0,
    L0Deg: 40.0,
    periodDays: 113.0 / 1440.0,
    orbitColor: 0xd1d5db,
    attitude: "nadir-host",
    rangeLabel: "50 km Lunar Polar",
  },
  {
    id: "parker",
    name: "Parker Solar Probe",
    spec: "Heliophysics Touch-the-Sun Probe · 3.0 m",
    desc: "Fastest human-made object, diving to 9.8 solar radii behind a 11.4 cm carbon-composite heat shield facing the corona.",
    hostId: "sun",
    modelFile: "parker.glb",
    sizeKm: 0.003,
    aAu: 0.388,
    aKm: 0.388 * AU_KM,
    e: 0.881,
    incDeg: 3.4,
    nodeDeg: 118.0,
    argPeriDeg: 42.0,
    L0Deg: 16.0,
    periodDays: 88.0,
    orbitColor: 0xfb923c,
    attitude: "sunshield-plus-z",
    rangeLabel: "0.046–0.73 AU",
  },
  {
    id: "mro",
    name: "Mars Reconnaissance Orbiter",
    spec: "HiRISE Polar Mars Orbiter · 13.6 m",
    desc: "High-resolution Mars orbiter imaging the Martian surface at 30 cm/pixel from a 300 km sun-synchronous polar orbit.",
    hostId: "mars",
    modelFile: "mro.glb",
    sizeKm: 0.0136,
    aKm: 3389.5 + 300.0,
    e: 0.004,
    incDeg: 92.7,
    nodeDeg: 140.0,
    argPeriDeg: 270.0,
    L0Deg: 162.0,
    periodDays: 112.0 / 1440.0,
    orbitColor: 0xf87171,
    attitude: "nadir-host",
    rangeLabel: "300 km Mars Polar",
  },
  {
    id: "juno",
    name: "Juno",
    spec: "Solar-Powered Jovian Polar Orbiter · 20 m",
    desc: "Spin-stabilized orbiter sweeping beneath Jupiter's radiation belts every 53 days on three 9-meter deep-space solar wings.",
    hostId: "jupiter",
    modelFile: "juno.glb",
    sizeKm: 0.02,
    aKm: 1.44e6,
    e: 0.946,
    incDeg: 89.8,
    nodeDeg: 25.0,
    argPeriDeg: 14.0,
    L0Deg: 12.0,
    periodDays: 53.0,
    orbitColor: 0xfdba74,
    attitude: "sun-plus-y",
    rangeLabel: "53 d Jovian Polar",
  },
  {
    id: "cassini",
    name: "Cassini-Huygens",
    spec: "Saturnian Ring & Moon Explorer · 6.7 m",
    desc: "RTG-powered flagship orbiter that revealed Saturn's rings, Enceladus geysers, and Titan's methane seas over 13 years.",
    hostId: "saturn",
    modelFile: "cassini.glb",
    sizeKm: 0.0067,
    aKm: 420000.0,
    e: 0.35,
    incDeg: 28.0,
    nodeDeg: 110.0,
    argPeriDeg: 45.0,
    L0Deg: 205.0,
    periodDays: 12.0,
    orbitColor: 0xfde68a,
    attitude: "earth-plus-y",
    rtgGlow: 0.38,
    rangeLabel: "Saturnian System",
  },
  {
    id: "voyager-1",
    name: "Voyager 1",
    spec: "Interstellar Space Probe · 13 m span",
    desc: "Farthest human-made spacecraft, cruising beyond the heliopause in interstellar space with its 3.7 m dish locked onto Earth.",
    hostId: "sun",
    isEscape: true,
    modelFile: "voyager.glb",
    sizeKm: 0.013,
    distAu2026: 166.5,
    speedAuPerYr: 3.57,
    eclLonDeg: 255.2,
    eclLatDeg: 35.1,
    orbitColor: 0x38bdf8,
    attitude: "earth-plus-y",
    rtgGlow: 0.42,
    rangeLabel: "166.5 AU Interstellar",
  },
  {
    id: "voyager-2",
    name: "Voyager 2",
    spec: "Grand Tour Interstellar Probe · 13 m span",
    desc: "Only spacecraft to visit all four giant planets, now traversing the southern interstellar medium beyond the heliopause.",
    hostId: "sun",
    isEscape: true,
    modelFile: "voyager.glb",
    sizeKm: 0.013,
    distAu2026: 139.2,
    speedAuPerYr: 3.24,
    eclLonDeg: 290.6,
    eclLatDeg: -48.0,
    orbitColor: 0x22d3ee,
    attitude: "earth-plus-y",
    rtgGlow: 0.42,
    rangeLabel: "139.2 AU Interstellar",
  },
  {
    id: "pioneer-10",
    name: "Pioneer 10",
    spec: "First Outer-Planet Explorer · 2.9 m",
    desc: "First spacecraft to cross the asteroid belt and fly past Jupiter, carrying the golden Pioneer plaque toward Aldebaran.",
    hostId: "sun",
    isEscape: true,
    modelFile: "pioneer10.glb",
    sizeKm: 0.0029,
    distAu2026: 137.4,
    speedAuPerYr: 2.52,
    raDeg: 75.0,
    decDeg: 26.0,
    orbitColor: 0xc084fc,
    attitude: "earth-plus-z",
    rtgGlow: 0.34,
    rangeLabel: "137.4 AU Deep Space",
  },
];

// Injects real-time planetshine bounce, atmospheric eclipse penumbra/umbra, and full
// 5-band multi-spectral observatory response into any Three.js MeshStandardMaterial.
const SPACECRAFT_SPECTRAL_COMMON = `
  uniform float uSpecVisible;
  uniform float uSpecIR;
  uniform float uSpecHalpha;
  uniform float uSpecEUV;
  uniform float uSpecCorona;
  uniform vec3 uScSunDir;
  uniform vec3 uScPlanetDir;
  uniform vec3 uScPlanetColor;
  uniform float uScPlanetStrength;
  uniform float uScEclipse;
  uniform float uScPenumbra;
  uniform float uScColdShield;
  uniform vec3 uScCraftUp;
  uniform float uScSolarFlux;
  uniform float uScRtgGlow;
  uniform float uScCityGlow;

  vec3 scThermalRamp(float t) {
    t = clamp(t, 0.0, 1.0);
    vec3 c0 = vec3(0.03, 0.02, 0.09);
    vec3 c1 = vec3(0.28, 0.06, 0.36);
    vec3 c2 = vec3(0.86, 0.24, 0.06);
    vec3 c3 = vec3(1.00, 0.74, 0.18);
    vec3 c4 = vec3(1.00, 0.98, 0.92);
    if (t < 0.25) return mix(c0, c1, t / 0.25);
    if (t < 0.55) return mix(c1, c2, (t - 0.25) / 0.30);
    if (t < 0.82) return mix(c2, c3, (t - 0.55) / 0.27);
    return mix(c3, c4, (t - 0.82) / 0.18);
  }
`;

const SPACECRAFT_SPECTRAL_APPLY = `
  {
    // Recover world-space surface normal from normal-mapped view-space normal via orthonormal viewMatrix.
    vec3 scN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    vec3 scSunD = normalize(uScSunDir);
    vec3 scPlD = normalize(uScPlanetDir);
    float scNdlSun = dot(scN, scSunD);
    float scSunLit = max(0.0, scNdlSun);
    float scPlanetLit = max(0.0, dot(scN, scPlD));

    vec3 scViewDir = normalize(vViewPosition);
    float scRim = pow(1.0 - abs(dot(normal, scViewDir)), 2.6);

    vec3 scVis = gl_FragColor.rgb;
    // Host planetshine bounce + atmospheric sunset penumbra + Earth night-side city/instrument ambient.
    scVis += diffuseColor.rgb * uScPlanetColor * scPlanetLit * uScPlanetStrength * 0.48;
    scVis += diffuseColor.rgb * vec3(1.0, 0.28, 0.08) * scSunLit * uScPenumbra * 0.92;
    scVis += vec3(0.22, 0.30, 0.44) * scPlanetLit * uScCityGlow * (1.0 - uScEclipse) * 0.24;
    scVis += vec3(0.022, 0.028, 0.044) * diffuseColor.rgb * (0.35 + 0.65 * scRim) * (1.0 - uScEclipse);

    vec3 scOut = scVis * uSpecVisible;

    // 1. Infrared (1-15 um): hot sunlit MLI & radiators glow orange-gold; shaded & JWST cold side stay indigo-violet.
    if (uSpecIR > 0.002) {
      float fluxScale = clamp(uScSolarFlux, 0.14, 1.95);
      float sunHeat = smoothstep(-0.18, 0.88, scNdlSun) * uScEclipse * 0.68 * fluxScale;
      float planetIR = scPlanetLit * uScPlanetStrength * 0.24;
      float heat = 0.07 + sunHeat + planetIR + uScRtgGlow * 0.34;
      if (uScColdShield > 0.5) {
        vec3 scUpW = normalize(uScCraftUp);
        float coldSide = smoothstep(-0.12, 0.32, dot(scN, scUpW));
        float hotSide = smoothstep(0.12, -0.32, dot(scN, scUpW));
        heat = mix(heat, 0.045 + 0.045 * scRim, coldSide * 0.92);
        heat = max(heat, (0.58 + 0.34 * scSunLit) * hotSide * uScEclipse);
      }
      scOut += scThermalRamp(clamp(heat, 0.03, 1.0)) * uSpecIR * 1.18;
    }

    // 2. H-alpha (656.3 nm): narrowband crimson sunlit specular edges.
    if (uSpecHalpha > 0.002) {
      float lum = dot(scVis, vec3(0.55, 0.30, 0.15));
      float edge = scRim * (0.22 + 0.78 * scSunLit * uScEclipse);
      scOut += vec3(1.0, 0.16, 0.12) * (lum * 0.58 + edge * 0.78) * uSpecHalpha;
    }

    // 3. EUV / X-Ray (17-30 nm): dark silhouette with faint high-energy rim scatter.
    if (uSpecEUV > 0.002) {
      float scatter = (0.035 + 0.12 * scSunLit + 0.55 * scRim * (0.22 + 0.78 * scSunLit)) * uScEclipse;
      scOut += vec3(0.24, 0.58, 1.0) * scatter * uSpecEUV;
    }

    // 4. Coronagraph (LASCO C2 red-shifted optical glint).
    if (uSpecCorona > 0.002) {
      float lum = dot(scVis, vec3(0.45, 0.40, 0.15));
      scOut += vec3(1.0, 0.44, 0.22) * (lum * 0.85 + scRim * scSunLit * uScEclipse * 0.48) * uSpecCorona;
    }

    gl_FragColor.rgb = scOut;
  }
  #include <tonemapping_fragment>
`;

// Patch a PBR material to respond to planetshine, eclipse umbra/penumbra, and all 5 spectral bands.
function enhanceSpacecraftMaterial(THREE, srcMat, craftUniforms, spectralUniforms) {
  let mat;
  if (srcMat && (srcMat.isMeshStandardMaterial || srcMat.isMeshPhysicalMaterial)) {
    mat = srcMat.clone();
  } else {
    mat = new THREE.MeshStandardMaterial({
      name: srcMat?.name || "sc-mat",
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0xcbd5e1),
      map: srcMat?.map || null,
      emissive: srcMat?.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveMap: srcMat?.emissiveMap || null,
      transparent: Boolean(srcMat?.transparent),
      opacity: srcMat?.opacity !== undefined ? srcMat.opacity : 1.0,
      side: srcMat?.side !== undefined ? srcMat.side : THREE.FrontSide,
      roughness: 0.45,
      metalness: 0.35,
    });
  }

  // Boost authentic deep-space PBR surface response while preserving original NASA maps.
  const nameL = (mat.name || "").toLowerCase();
  const c = mat.color;
  const isWarmGold = c && c.r > 0.55 && c.g > 0.38 && c.b < 0.26;
  const isBlueSolar = c && c.b > 0.18 && c.b > c.r * 1.45;

  if (/gold|kapton|foil|mli|mirror|reflector|bronze/.test(nameL) || isWarmGold) {
    mat.metalness = Math.max(mat.metalness ?? 0.5, 0.84);
    mat.roughness = Math.min(mat.roughness ?? 0.5, 0.28);
  } else if (/solar|panel|array|wing|cell|shiny/.test(nameL) || isBlueSolar) {
    mat.metalness = Math.max(mat.metalness ?? 0.3, 0.48);
    mat.roughness = Math.min(mat.roughness ?? 0.4, 0.22);
  } else if (/silver|alum|metal|dish|antenna|norm_silver/.test(nameL)) {
    mat.metalness = Math.max(mat.metalness ?? 0.4, 0.72);
    mat.roughness = Math.min(mat.roughness ?? 0.45, 0.34);
  } else if (/black|krinkle|matte|tps|shield/.test(nameL)) {
    mat.metalness = Math.min(mat.metalness ?? 0.2, 0.16);
    mat.roughness = Math.max(mat.roughness ?? 0.6, 0.72);
  }

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSpecVisible = spectralUniforms.uSpecVisible;
    shader.uniforms.uSpecIR = spectralUniforms.uSpecIR;
    shader.uniforms.uSpecHalpha = spectralUniforms.uSpecHalpha;
    shader.uniforms.uSpecEUV = spectralUniforms.uSpecEUV;
    shader.uniforms.uSpecCorona = spectralUniforms.uSpecCorona;
    shader.uniforms.uScSunDir = craftUniforms.uScSunDir;
    shader.uniforms.uScPlanetDir = craftUniforms.uScPlanetDir;
    shader.uniforms.uScPlanetColor = craftUniforms.uScPlanetColor;
    shader.uniforms.uScPlanetStrength = craftUniforms.uScPlanetStrength;
    shader.uniforms.uScEclipse = craftUniforms.uScEclipse;
    shader.uniforms.uScPenumbra = craftUniforms.uScPenumbra;
    shader.uniforms.uScColdShield = craftUniforms.uScColdShield;
    shader.uniforms.uScCraftUp = craftUniforms.uScCraftUp;
    shader.uniforms.uScSolarFlux = craftUniforms.uScSolarFlux;
    shader.uniforms.uScRtgGlow = craftUniforms.uScRtgGlow;
    shader.uniforms.uScCityGlow = craftUniforms.uScCityGlow;

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${SPACECRAFT_SPECTRAL_COMMON}`)
      .replace("#include <tonemapping_fragment>", SPACECRAFT_SPECTRAL_APPLY);
  };
  mat.customProgramCacheKey = () => "spacecraft-pbr-spectral-v1";
  mat.needsUpdate = true;
  return mat;
}

// Normalize any loaded GLB or procedural model to center (0,0,0) with max dimension = 1.0.
function normalizeModelToUnit(THREE, rootObj) {
  const holder = new THREE.Group();
  holder.add(rootObj);
  holder.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(rootObj);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 1e-6);
  const s = 1.0 / maxDim;
  rootObj.position.set(-center.x * s, -center.y * s, -center.z * s);
  rootObj.scale.multiplyScalar(s);
  return holder;
}

// Build a clean recognizable procedural fallback mesh (normalized to 1.0 unit) shown only
// while the official NASA GLB is streaming in or if offline.
function buildProceduralFallback(THREE, id, craftUniforms, spectralUniforms) {
  const g = new THREE.Group();
  const mkMat = (name, hex, metalness = 0.5, roughness = 0.35, side = THREE.FrontSide) =>
    enhanceSpacecraftMaterial(
      THREE,
      new THREE.MeshStandardMaterial({ name, color: hex, metalness, roughness, side }),
      craftUniforms,
      spectralUniforms,
    );

  const mGold = mkMat("foil_gold", 0xd8a136, 0.88, 0.26);
  const mSilver = mkMat("foil_silver", 0xd2d8e0, 0.78, 0.32);
  const mWhite = mkMat("dish_white", 0xe9edf2, 0.25, 0.42, THREE.DoubleSide);
  const mSolar = mkMat("solar_panel", 0x1e3a6e, 0.52, 0.22, THREE.DoubleSide);
  const mCopper = mkMat("solar_copper", 0x9c5a2a, 0.62, 0.24, THREE.DoubleSide);
  const mDark = mkMat("black_matte", 0x20242c, 0.14, 0.78);
  const mPurple = mkMat("kapton_purple", 0x7b5c7a, 0.76, 0.30, THREE.DoubleSide);

  const add = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.rotation.set(rot[0], rot[1], rot[2]);
    m.frustumCulled = false;
    g.add(m);
    return m;
  };

  if (id === "iss") {
    add(new THREE.BoxGeometry(1.0, 0.04, 0.04), mSilver);
    add(new THREE.CylinderGeometry(0.036, 0.036, 0.52, 12), mWhite, [0, 0, 0], [Math.PI / 2, 0, 0]);
    for (const x of [-0.42, -0.30, 0.30, 0.42]) {
      add(new THREE.BoxGeometry(0.08, 0.008, 0.46), mCopper, [x, 0, 0]);
    }
    for (const x of [-0.14, 0.14]) {
      add(new THREE.BoxGeometry(0.05, 0.006, 0.22), mWhite, [x, -0.04, 0.06]);
    }
  } else if (id === "jwst") {
    // 5-layer diamond Kapton sunshield (-Y hot side) + hexagonal gold mirror (+Y cold side)
    for (let i = 0; i < 5; i++) {
      const s = 1.0 - i * 0.04;
      const geo = new THREE.CylinderGeometry(0.5 * s, 0.5 * s, 0.006, 4);
      geo.scale(0.68, 1.0, 1.0);
      add(geo, i === 0 ? mPurple : mSilver, [0, -0.08 + i * 0.028, 0]);
    }
    add(new THREE.CylinderGeometry(0.18, 0.18, 0.025, 6), mGold, [0, 0.22, -0.02], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12), mGold, [0, 0.22, 0.24], [Math.PI / 2, 0, 0]);
    add(new THREE.BoxGeometry(0.14, 0.09, 0.18), mDark, [0, -0.15, 0]);
  } else if (id === "hubble") {
    add(new THREE.CylinderGeometry(0.16, 0.16, 0.92, 16), mSilver);
    add(new THREE.CylinderGeometry(0.165, 0.165, 0.24, 16), mGold, [0, -0.22, 0]);
    add(new THREE.BoxGeometry(0.86, 0.01, 0.18), mSolar, [0, 0.04, 0]);
  } else if (id === "parker") {
    // +Z carbon-composite TPS heat shield, -Z bus & magnetometer boom
    add(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 6), mDark, [0, 0, 0.34], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(0.15, 0.18, 0.32, 6), mSilver, [0, 0, 0.14], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.65, 8), mWhite, [0, 0, -0.28], [Math.PI / 2, 0, 0]);
  } else if (id === "juno") {
    add(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 6), mGold);
    add(new THREE.CylinderGeometry(0.09, 0.02, 0.05, 16), mWhite, [0, 0.12, 0]);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.008, 0.11), mSolar);
      w.position.set(Math.cos(a) * 0.29, 0.02, Math.sin(a) * 0.29);
      w.rotation.y = -a;
      w.frustumCulled = false;
      g.add(w);
    }
  } else if (id === "voyager-1" || id === "voyager-2") {
    // +Y HGA dish bore-sight
    add(new THREE.CylinderGeometry(0.22, 0.03, 0.07, 20), mWhite, [0, 0.08, 0]);
    add(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 10), mGold, [0, -0.04, 0]);
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.78, 8), mSilver, [0, -0.02, 0.38], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(0.022, 0.022, 0.32, 8), mDark, [-0.18, -0.06, -0.08], [0, 0, 1.1]);
  } else if (id === "cassini") {
    add(new THREE.CylinderGeometry(0.24, 0.03, 0.08, 20), mWhite, [0, 0.32, 0]);
    add(new THREE.CylinderGeometry(0.14, 0.16, 0.44, 12), mGold, [0, 0.04, 0]);
    add(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 16), mCopper, [0.16, 0.02, 0], [0, 0, Math.PI / 2]);
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 8), mSilver, [-0.28, -0.04, 0], [0, 0, Math.PI / 2]);
  } else if (id === "pioneer-10") {
    // +Z HGA dish bore-sight
    add(new THREE.CylinderGeometry(0.42, 0.04, 0.14, 24), mWhite, [0, 0, 0.14], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 6), mGold, [0, 0, -0.04], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.72, 8), mSilver, [0.24, 0, -0.06], [0, 0, Math.PI / 2]);
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.72, 8), mSilver, [-0.24, 0, -0.06], [0, 0, Math.PI / 2]);
  } else if (id === "mro") {
    add(new THREE.BoxGeometry(0.22, 0.26, 0.20), mGold);
    add(new THREE.CylinderGeometry(0.16, 0.03, 0.06, 18), mWhite, [0, 0.22, 0]);
    add(new THREE.BoxGeometry(0.96, 0.008, 0.18), mSolar, [0, 0.02, 0]);
  } else {
    // LRO default
    add(new THREE.BoxGeometry(0.32, 0.34, 0.30), mGold);
    add(new THREE.CylinderGeometry(0.11, 0.02, 0.05, 16), mWhite, [0, 0.24, 0.08]);
    add(new THREE.BoxGeometry(0.54, 0.01, 0.24), mSolar, [0.36, 0.02, 0]);
  }

  return normalizeModelToUnit(THREE, g);
}

// Evaluate a spacecraft's Keplerian offset (km) in its host's equatorial (or ecliptic) frame.
function evalCraftKeplerOffsetKm(def, hostPole, jd, outKm) {
  const days = jd - J2000_JD;
  const meanMotion = (Math.PI * 2) / def.periodDays;
  const M = (def.L0Deg || 0) * DEG2RAD + meanMotion * days;
  const E = solveKeplerRad(M, def.e || 0);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const nu = Math.atan2(Math.sqrt(Math.max(0, 1 - def.e * def.e)) * sinE, cosE - def.e);

  if (def.hostId === "sun") {
    return evalKeplerAtNu(def.aKm, def.e, def.incDeg, def.nodeDeg, def.argPeriDeg, nu, outKm);
  }

  // Evaluate in local host equatorial frame aligned to hostPole (matches ephemeris.js moon basis).
  const r = (def.aKm * (1 - def.e * def.e)) / (1 + def.e * Math.cos(nu));
  const xP = r * Math.cos(nu);
  const yP = r * Math.sin(nu);

  const up = hostPole || [0, 1, 0];
  let rx = 1, ry = 0, rz = 0;
  const dot = rx * up[0] + ry * up[1] + rz * up[2];
  rx -= dot * up[0]; ry -= dot * up[1]; rz -= dot * up[2];
  const rLen = Math.hypot(rx, ry, rz) || 1;
  rx /= rLen; ry /= rLen; rz /= rLen;

  const ux = up[1] * rz - up[2] * ry;
  const uy = up[2] * rx - up[0] * rz;
  const uz = up[0] * ry - up[1] * rx;

  const I = (def.incDeg || 0) * DEG2RAD;
  const Om = (def.nodeDeg || 0) * DEG2RAD;
  const w = (def.argPeriDeg || 0) * DEG2RAD;
  const cosO = Math.cos(Om), sinO = Math.sin(Om);
  const cosw = Math.cos(w), sinw = Math.sin(w);
  const cosI = Math.cos(I), sinI = Math.sin(I);

  const lx = (cosw * cosO - sinw * sinO * cosI) * xP + (-sinw * cosO - cosw * sinO * cosI) * yP;
  const ly = (cosw * sinO + sinw * cosO * cosI) * xP + (-sinw * sinO + cosw * cosO * cosI) * yP;
  const lz = sinw * sinI * xP + cosw * sinI * yP;

  outKm[0] = rx * lx - ux * ly + up[0] * lz;
  outKm[1] = ry * lx - uy * ly + up[1] * lz;
  outKm[2] = rz * lx - uz * ly + up[2] * lz;
  return outKm;
}

// Evaluate JWST's real Sun-Earth L2 3D halo orbit position (km) relative to Earth.
function evalJwstL2PosKm(def, earthPosKm, jd, outKm) {
  const ex = earthPosKm[0], ey = earthPosKm[1], ez = earthPosKm[2];
  const eLen = Math.hypot(ex, ey, ez) || AU_KM;
  // Anti-sunward unit vector along Sun -> Earth -> L2
  const rHatX = ex / eLen, rHatY = ey / eLen, rHatZ = ez / eLen;
  // Ecliptic north (+Y in Three.js J2000 Ecliptic)
  const nHatX = 0, nHatY = 1, nHatZ = 0;
  // Tangential prograde unit vector in ecliptic plane: nHat x rHat
  let tHatX = nHatY * rHatZ - nHatZ * rHatY;
  let tHatY = nHatZ * rHatX - nHatX * rHatZ;
  let tHatZ = nHatX * rHatY - nHatY * rHatX;
  const tLen = Math.hypot(tHatX, tHatY, tHatZ) || 1;
  tHatX /= tLen; tHatY /= tLen; tHatZ /= tLen;

  // Re-orthogonalize vertical basis perpendicular to rHat and tHat
  const zHatX = rHatY * tHatZ - rHatZ * tHatY;
  const zHatY = rHatZ * tHatX - rHatX * tHatZ;
  const zHatZ = rHatX * tHatY - rHatY * tHatX;

  const phase = ((jd - J2000_JD) / def.periodDays) * Math.PI * 2 + (def.phase0Rad || 0);
  const cP = Math.cos(phase);
  const sP = Math.sin(phase);

  // L2 center = Earth + 1.5M km anti-sunward, plus 400,000 km x 250,000 km 3D halo ellipse
  const l2X = ex + rHatX * def.l2DistKm;
  const l2Y = ey + rHatY * def.l2DistKm;
  const l2Z = ez + rHatZ * def.l2DistKm;

  const dx = rHatX * (def.haloAmpXKm * cP) + tHatX * (def.haloAmpYKm * sP) + zHatX * (def.haloAmpZKm * cP);
  const dy = rHatY * (def.haloAmpXKm * cP) + tHatY * (def.haloAmpYKm * sP) + zHatY * (def.haloAmpZKm * cP);
  const dz = rHatZ * (def.haloAmpXKm * cP) + tHatZ * (def.haloAmpYKm * sP) + zHatZ * (def.haloAmpZKm * cP);

  outKm[0] = l2X + dx;
  outKm[1] = l2Y + dy;
  outKm[2] = l2Z + dz;
  return outKm;
}

// Compute exact angular-disc solar eclipse factor (0 = full umbra, 1 = full Sun)
// and atmospheric sunset/sunrise penumbra glow (0..1) caused by host planet.
function computeHostEclipse(craftPosKm, hostPosKm, hostRadiusKm, hasAtmo) {
  // Vector from spacecraft to host center
  const px = hostPosKm[0] - craftPosKm[0];
  const py = hostPosKm[1] - craftPosKm[1];
  const pz = hostPosKm[2] - craftPosKm[2];
  const dP = Math.hypot(px, py, pz);

  // Vector from spacecraft to Sun (origin [0,0,0])
  const sx = -craftPosKm[0];
  const sy = -craftPosKm[1];
  const sz = -craftPosKm[2];
  const dS = Math.hypot(sx, sy, sz);

  if (dP < 1 || dS < 1 || dP >= dS) {
    return { eclipse: 1.0, penumbra: 0.0 };
  }

  const cosTheta = (px * sx + py * sy + pz * sz) / (dP * dS);
  if (cosTheta <= 0) {
    return { eclipse: 1.0, penumbra: 0.0 };
  }

  const theta = Math.acos(Math.max(-1, Math.min(1, cosTheta)));
  const angPlanet = Math.asin(Math.min(1, hostRadiusKm / Math.max(hostRadiusKm, dP)));
  const angSun = Math.asin(Math.min(1, SUN_RADIUS_KM / Math.max(SUN_RADIUS_KM, dS)));
  const atmoExtra = hasAtmo ? angPlanet * 0.036 : 0.0;

  const outerEdge = angPlanet + angSun + atmoExtra;
  const innerEdge = angPlanet - angSun;

  if (theta >= outerEdge) return { eclipse: 1.0, penumbra: 0.0 };
  if (theta <= innerEdge) return { eclipse: 0.0, penumbra: 0.0 };

  const t = Math.max(0, Math.min(1, (theta - innerEdge) / Math.max(1e-7, outerEdge - innerEdge)));
  const smooth = t * t * (3 - 2 * t);
  const penumbra = hasAtmo ? Math.sin(t * Math.PI) : 0.0;
  return { eclipse: smooth, penumbra };
}

// Build an orthonormal right-handed rotation matrix from a primary and secondary world direction.
function setBasisFromTwoAxes(THREE, targetQuat, primaryAxis, primaryDir, secondaryDir, tmpMat, vX, vY, vZ) {
  const p = primaryDir.clone().normalize();
  let s = secondaryDir.clone();
  // Ensure secondary is not collinear with primary
  if (Math.abs(p.dot(s.normalize())) > 0.995) {
    s.set(0, 1, 0);
    if (Math.abs(p.dot(s)) > 0.995) s.set(1, 0, 0);
  }

  if (primaryAxis === "+Y") {
    vY.copy(p);
    vX.crossVectors(vY, s).normalize();
    vZ.crossVectors(vX, vY).normalize();
  } else if (primaryAxis === "-Y") {
    vY.copy(p).negate();
    vX.crossVectors(vY, s).normalize();
    vZ.crossVectors(vX, vY).normalize();
  } else if (primaryAxis === "+Z") {
    vZ.copy(p);
    vX.crossVectors(s, vZ).normalize();
    vY.crossVectors(vZ, vX).normalize();
  } else {
    // Default -Y nadir, +Z forward
    vY.copy(p).negate();
    vX.crossVectors(vY, s).normalize();
    vZ.crossVectors(vX, vY).normalize();
  }

  tmpMat.makeBasis(vX, vY, vZ);
  targetQuat.setFromRotationMatrix(tmpMat);
}

export function createSpacecraftFleet(THREE, scene, spectralBus) {
  const spectralUniforms = spectralBus.uniforms;

  // Dedicated PBR lighting rig that tracks the inspected/nearest visible spacecraft in floating-origin space.
  // Custom-shader planets and stars ignore Three.js lights, so this rig exclusively illuminates spacecraft.
  const sunLight = new THREE.DirectionalLight(0xfffaf2, 2.8);
  const sunLightTarget = new THREE.Object3D();
  scene.add(sunLight);
  scene.add(sunLightTarget);
  sunLight.target = sunLightTarget;

  const planetBounceLight = new THREE.DirectionalLight(0x6cb8ff, 0.55);
  const planetBounceTarget = new THREE.Object3D();
  scene.add(planetBounceLight);
  scene.add(planetBounceTarget);
  planetBounceLight.target = planetBounceTarget;

  const spaceHemiLight = new THREE.HemisphereLight(0x6cb8ff, 0x0b1222, 0.24);
  scene.add(spaceHemiLight);

  // Lazy-initialized GLTF + Draco loader with URL promise cache (shared cleanly by Voyager 1 & 2).
  let gltfLoader = null;
  const gltfCache = new Map();

  function getGltfLoader() {
    if (gltfLoader) return gltfLoader;
    const LoaderCtor = THREE.GLTFLoader || (typeof window !== "undefined" && window.THREE?.GLTFLoader);
    if (!LoaderCtor) return null;
    gltfLoader = new LoaderCtor();
    const DracoCtor = THREE.DRACOLoader || (typeof window !== "undefined" && window.THREE?.DRACOLoader);
    if (DracoCtor) {
      const draco = new DracoCtor();
      draco.setDecoderPath(DRACO_DECODER_PATH);
      gltfLoader.setDRACOLoader(draco);
    }
    return gltfLoader;
  }

  function loadGlbCached(url) {
    if (gltfCache.has(url)) return gltfCache.get(url);
    const loader = getGltfLoader();
    if (!loader) return Promise.reject(new Error("GLTFLoader unavailable"));
    const promise = new Promise((resolve, reject) => {
      loader.load(url, resolve, undefined, reject);
    });
    gltfCache.set(url, promise);
    return promise;
  }

  const fleet = [];
  const fleetById = {};
  const ORBIT_SEGMENTS = 192;

  for (const def of SPACECRAFT_DEFS) {
    const hostInfo = HOST_FALLBACK[def.hostId] || HOST_FALLBACK.sun;

    const craftUniforms = {
      uScSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uScPlanetDir: { value: new THREE.Vector3(0, -1, 0) },
      uScPlanetColor: { value: new THREE.Color(hostInfo.shineHex) },
      uScPlanetStrength: { value: 0.0 },
      uScEclipse: { value: 1.0 },
      uScPenumbra: { value: 0.0 },
      uScColdShield: { value: def.coldSideShield ? 1.0 : 0.0 },
      uScCraftUp: { value: new THREE.Vector3(0, 1, 0) },
      uScSolarFlux: { value: 1.0 },
      uScRtgGlow: { value: def.rtgGlow || 0.0 },
      uScCityGlow: { value: hostInfo.cityGlow || 0.0 },
    };

    const group = new THREE.Group();
    group.name = `spacecraft-${def.id}`;
    group.visible = false;

    const fallbackRoot = buildProceduralFallback(THREE, def.id, craftUniforms, spectralUniforms);
    group.add(fallbackRoot);
    scene.add(group);

    // Camera-relative orbit / trajectory line
    const lineVerts = new Float32Array((ORBIT_SEGMENTS + 1) * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute("position", new THREE.BufferAttribute(lineVerts, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: def.orbitColor || 0x38bdf8,
      transparent: true,
      opacity: def.isEscape ? 0.42 : 0.52,
      depthWrite: false,
    });
    const orbitLine = new THREE.Line(lineGeo, lineMat);
    orbitLine.frustumCulled = false;
    orbitLine.visible = false;
    scene.add(orbitLine);

    const item = {
      id: def.id,
      name: def.name,
      spec: def.spec,
      desc: def.desc,
      hostId: def.hostId,
      sizeKm: def.sizeKm,
      radiusKm: def.sizeKm * 0.5,
      posKm: [0, 0, 0],
      velKmS: 0,
      rangeLabel: def.rangeLabel,
      isSpacecraft: true,
      group,
      orbitLine,
      _def: def,
      _uniforms: craftUniforms,
      _fallbackRoot: fallbackRoot,
      _glbRoot: null,
      _loadState: "idle", // idle | loading | loaded | error
      _eclipse: 1.0,
      _penumbra: 0.0,
      _planetShine: 0.0,
      _rSunAu: 1.0,
      _sunDirW: new THREE.Vector3(1, 0, 0),
      _planetDirW: new THREE.Vector3(0, -1, 0),
    };

    fleet.push(item);
    fleetById[def.id] = item;
  }

  function triggerModelLoad(craft) {
    if (craft._loadState !== "idle") return;
    craft._loadState = "loading";
    const url = MODEL_BASE_PATH + craft._def.modelFile;

    loadGlbCached(url)
      .then((gltf) => {
        if (!gltf || !gltf.scene) {
          craft._loadState = "error";
          return;
        }
        // Clone scene so shared GLBs (Voyager 1 & 2) never share mutable matrices or uniforms.
        const cloned = gltf.scene.clone(true);
        cloned.traverse((obj) => {
          if (!obj.isMesh) return;
          obj.frustumCulled = false;
          if (Array.isArray(obj.material)) {
            obj.material = obj.material.map((m) =>
              enhanceSpacecraftMaterial(THREE, m, craft._uniforms, spectralUniforms),
            );
          } else {
            obj.material = enhanceSpacecraftMaterial(
              THREE,
              obj.material,
              craft._uniforms,
              spectralUniforms,
            );
          }
        });

        const normalized = normalizeModelToUnit(THREE, cloned);
        craft._glbRoot = normalized;
        craft.group.add(normalized);

        // Swap out procedural fallback immediately once NASA GLB is ready.
        if (craft._fallbackRoot) {
          craft.group.remove(craft._fallbackRoot);
          craft._fallbackRoot.traverse((obj) => {
            if (obj.isMesh) {
              obj.geometry?.dispose?.();
              if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
              else obj.material?.dispose?.();
            }
          });
          craft._fallbackRoot = null;
        }
        craft._loadState = "loaded";
      })
      .catch(() => {
        // Keep the procedural fallback silently if offline or GLB unavailable.
        craft._loadState = "error";
      });
  }

  // Smoothly pre-load ISS and JWST in the background without blocking initial frame render.
  if (typeof setTimeout !== "undefined") {
    for (const craft of fleet) {
      if (craft._def.preloadDelayMs) {
        setTimeout(() => triggerModelLoad(craft), craft._def.preloadDelayMs);
      }
    }
  }

  // Reusable scratch buffers to keep per-frame GC allocations at zero.
  const tmpOffsetKm = [0, 0, 0];
  const tmpPosNextKm = [0, 0, 0];
  const tmpOrbitPtKm = [0, 0, 0];
  const tmpProjVec = new THREE.Vector3();
  const tmpPrimary = new THREE.Vector3();
  const tmpSecondary = new THREE.Vector3();
  const tmpUpW = new THREE.Vector3();
  const tmpMat4 = new THREE.Matrix4();
  const tmpVX = new THREE.Vector3();
  const tmpVY = new THREE.Vector3();
  const tmpVZ = new THREE.Vector3();
  const tmpSunColor = new THREE.Color();
  const sunWhite = new THREE.Color(0xfffaf2);
  const sunsetRed = new THREE.Color(0xff4e1f);

  function resolveHost(hostId, bodiesById, moonsById) {
    if (hostId === "moon" && moonsById?.moon) return moonsById.moon;
    if (bodiesById && bodiesById[hostId]) return bodiesById[hostId];
    if (moonsById && moonsById[hostId]) return moonsById[hostId];
    return null;
  }

  function updateOrbitLine(craft, jd, hostPosKm, hostPole, earthPosKm, anchorPosKm, camOffsetKm, kmPerUnit) {
    const def = craft._def;
    const posAttr = craft.orbitLine.geometry.getAttribute("position");
    const arr = posAttr.array;

    if (def.isEscape) {
      // Outbound interstellar trajectory from 1 AU along escape vector out past current distance.
      const len = Math.hypot(craft.posKm[0], craft.posKm[1], craft.posKm[2]) || AU_KM;
      const ux = craft.posKm[0] / len;
      const uy = craft.posKm[1] / len;
      const uz = craft.posKm[2] / len;
      const startKm = AU_KM * 1.0;
      const endKm = len * 1.12;
      for (let i = 0; i <= ORBIT_SEGMENTS; i++) {
        const t = i / ORBIT_SEGMENTS;
        const r = startKm + (endKm - startKm) * t;
        tmpOrbitPtKm[0] = ux * r;
        tmpOrbitPtKm[1] = uy * r;
        tmpOrbitPtKm[2] = uz * r;
        projectToRender(tmpOrbitPtKm, anchorPosKm, camOffsetKm, kmPerUnit, tmpProjVec);
        const idx = i * 3;
        arr[idx] = tmpProjVec.x;
        arr[idx + 1] = tmpProjVec.y;
        arr[idx + 2] = tmpProjVec.z;
      }
      posAttr.needsUpdate = true;
      return;
    }

    if (def.isL2) {
      for (let i = 0; i <= ORBIT_SEGMENTS; i++) {
        const sampleJd = jd + (i / ORBIT_SEGMENTS) * def.periodDays;
        evalJwstL2PosKm(def, earthPosKm, sampleJd, tmpOrbitPtKm);
        projectToRender(tmpOrbitPtKm, anchorPosKm, camOffsetKm, kmPerUnit, tmpProjVec);
        const idx = i * 3;
        arr[idx] = tmpProjVec.x;
        arr[idx + 1] = tmpProjVec.y;
        arr[idx + 2] = tmpProjVec.z;
      }
      posAttr.needsUpdate = true;
      return;
    }

    // Keplerian ellipse sampled uniformly in eccentric anomaly E for smooth periapsis curvature.
    for (let i = 0; i <= ORBIT_SEGMENTS; i++) {
      const E = (i / ORBIT_SEGMENTS) * Math.PI * 2;
      const M = E - def.e * Math.sin(E);
      const sampleJd = J2000_JD + ((M - (def.L0Deg || 0) * DEG2RAD) / (Math.PI * 2)) * def.periodDays;
      evalCraftKeplerOffsetKm(def, hostPole, sampleJd, tmpOffsetKm);
      tmpOrbitPtKm[0] = hostPosKm[0] + tmpOffsetKm[0];
      tmpOrbitPtKm[1] = hostPosKm[1] + tmpOffsetKm[1];
      tmpOrbitPtKm[2] = hostPosKm[2] + tmpOffsetKm[2];
      projectToRender(tmpOrbitPtKm, anchorPosKm, camOffsetKm, kmPerUnit, tmpProjVec);
      const idx = i * 3;
      arr[idx] = tmpProjVec.x;
      arr[idx + 1] = tmpProjVec.y;
      arr[idx + 2] = tmpProjVec.z;
    }
    posAttr.needsUpdate = true;
  }

  function stepPositions(jd, bodiesById, moonsById) {
    const earthBody = bodiesById?.earth;
    const earthPosKm = earthBody?.posKm || [AU_KM, 0, 0];
    for (const craft of fleet) {
      const def = craft._def;
      const host = resolveHost(def.hostId, bodiesById, moonsById);
      const hostPosKm = def.hostId === "sun" ? [0, 0, 0] : (host?.posKm || [0, 0, 0]);
      const hostPole = host?.poleVec || host?.poleEcliptic || [0, 1, 0];
      if (def.isEscape) {
        evalEscapeProbeKm(def, jd, craft.posKm);
      } else if (def.isL2) {
        evalJwstL2PosKm(def, earthPosKm, jd, craft.posKm);
      } else {
        evalCraftKeplerOffsetKm(def, hostPole, jd, tmpOffsetKm);
        craft.posKm[0] = hostPosKm[0] + tmpOffsetKm[0];
        craft.posKm[1] = hostPosKm[1] + tmpOffsetKm[1];
        craft.posKm[2] = hostPosKm[2] + tmpOffsetKm[2];
      }
    }
  }

  function update(
    jd,
    dt,
    bodiesById,
    moonsById,
    anchorPosKm,
    camOffsetKm,
    kmPerUnit,
    showOrbitsMode,
    sunPosRender,
    activeTarget,
  ) {
    const activeId = typeof activeTarget === "string" ? activeTarget : activeTarget?.id || null;
    const earthBody = bodiesById?.earth;
    const earthPosKm = earthBody?.posKm || [AU_KM, 0, 0];

    let lightCraft = null;
    let lightBestDistKm = Infinity;

    for (const craft of fleet) {
      const def = craft._def;
      const host = resolveHost(def.hostId, bodiesById, moonsById);
      const hostPosKm = def.hostId === "sun" ? [0, 0, 0] : (host?.posKm || [0, 0, 0]);
      const hostInfo = HOST_FALLBACK[def.hostId] || HOST_FALLBACK.sun;
      const hostRadiusKm = host?.radiusKm || host?.cfg?.radiusKm || hostInfo.radiusKm;
      const hostPole = host?.poleVec || host?.poleEcliptic || [0, 1, 0];

      // 1. Evaluate exact 3D Float64 position (km) & velocity vector.
      let velX = 0, velY = 0, velZ = 0;

      if (def.isEscape) {
        evalEscapeProbeKm(def, jd, craft.posKm);
        const distKm = Math.hypot(craft.posKm[0], craft.posKm[1], craft.posKm[2]) || AU_KM;
        craft.velKmS = (def.speedAuPerYr * AU_KM) / (365.25 * 86400.0);
        velX = craft.posKm[0] / distKm;
        velY = craft.posKm[1] / distKm;
        velZ = craft.posKm[2] / distKm;
        craft.rangeLabel = `${(distKm / AU_KM).toFixed(1)} AU Interstellar`;
      } else if (def.isL2) {
        evalJwstL2PosKm(def, earthPosKm, jd, craft.posKm);
        evalJwstL2PosKm(def, earthPosKm, jd + 1e-3, tmpPosNextKm);
        velX = tmpPosNextKm[0] - craft.posKm[0];
        velY = tmpPosNextKm[1] - craft.posKm[1];
        velZ = tmpPosNextKm[2] - craft.posKm[2];
        craft.velKmS = Math.hypot(velX, velY, velZ) / (1e-3 * 86400.0);
        const dEarth = v64Dist(craft.posKm, earthPosKm);
        craft.rangeLabel = `Sun-Earth L2 · ${(dEarth / 1e6).toFixed(2)}M km`;
      } else {
        evalCraftKeplerOffsetKm(def, hostPole, jd, tmpOffsetKm);
        craft.posKm[0] = hostPosKm[0] + tmpOffsetKm[0];
        craft.posKm[1] = hostPosKm[1] + tmpOffsetKm[1];
        craft.posKm[2] = hostPosKm[2] + tmpOffsetKm[2];

        const dStepDays = Math.min(1e-4, def.periodDays * 1e-4);
        evalCraftKeplerOffsetKm(def, hostPole, jd + dStepDays, tmpPosNextKm);
        velX = tmpPosNextKm[0] - tmpOffsetKm[0];
        velY = tmpPosNextKm[1] - tmpOffsetKm[1];
        velZ = tmpPosNextKm[2] - tmpOffsetKm[2];

        const rRelKm = Math.hypot(tmpOffsetKm[0], tmpOffsetKm[1], tmpOffsetKm[2]) || def.aKm;
        const mu = MU_BY_HOST[def.hostId] || MU_BY_HOST.sun;
        craft.velKmS = Math.sqrt(Math.max(0, mu * (2 / rRelKm - 1 / def.aKm)));

        if (def.id === "parker") {
          const rAu = rRelKm / AU_KM;
          craft.rangeLabel = `${rAu.toFixed(3)} AU (${(rRelKm / SUN_RADIUS_KM).toFixed(1)} R☉)`;
        } else if (def.id === "juno" || def.id === "cassini") {
          const altKm = Math.max(0, rRelKm - hostRadiusKm);
          craft.rangeLabel = `${Math.round(altKm).toLocaleString()} km alt`;
        }
      }

      // 2. Project into camera-relative floating-origin render coordinates at exact 1:1 physical meter scale.
      const proj = projectToRender(craft.posKm, anchorPosKm, camOffsetKm, kmPerUnit, tmpProjVec);
      craft.group.position.copy(tmpProjVec);

      const renderSize = def.sizeKm * proj.renderScale;
      const isTarget = activeId === def.id;
      const shouldShowCraft = isTarget || (renderSize > 2e-5 && proj.distKm < Math.max(def.sizeKm * 80000, 1.5e6));
      craft.group.visible = shouldShowCraft;

      if (shouldShowCraft) {
        craft.group.scale.setScalar(renderSize);
      }

      // Lazy on-demand NASA GLB download when targeted or approached.
      if (craft._loadState === "idle" && (isTarget || proj.distKm < Math.max(def.sizeKm * 4500, 12000))) {
        triggerModelLoad(craft);
      }

      // 3. Real spacecraft attitude control (only needed when visible).
      const rSunKm = Math.hypot(craft.posKm[0], craft.posKm[1], craft.posKm[2]) || AU_KM;
      const rSunAu = rSunKm / AU_KM;
      craft._rSunAu = rSunAu;
      craft._sunDirW.set(-craft.posKm[0] / rSunKm, -craft.posKm[1] / rSunKm, -craft.posKm[2] / rSunKm);

      const toHostX = hostPosKm[0] - craft.posKm[0];
      const toHostY = hostPosKm[1] - craft.posKm[1];
      const toHostZ = hostPosKm[2] - craft.posKm[2];
      const dHostKm = Math.hypot(toHostX, toHostY, toHostZ);
      if (def.hostId !== "sun" && dHostKm > 1) {
        craft._planetDirW.set(toHostX / dHostKm, toHostY / dHostKm, toHostZ / dHostKm);
      } else {
        craft._planetDirW.set(0, -1, 0);
      }

      if (shouldShowCraft) {
        if (def.attitude === "lvlh") {
          // ISS: -Y nadir toward Earth center, +Z forward along orbital velocity
          tmpPrimary.copy(craft._planetDirW);
          tmpSecondary.set(velX, velY, velZ);
          setBasisFromTwoAxes(THREE, craft.group.quaternion, "-Y", tmpPrimary, tmpSecondary, tmpMat4, tmpVX, tmpVY, tmpVZ);
        } else if (def.attitude === "nadir-host") {
          // LRO & MRO: -Y nadir facing host surface, forward along velocity
          tmpPrimary.copy(craft._planetDirW);
          tmpSecondary.set(velX, velY, velZ);
          setBasisFromTwoAxes(THREE, craft.group.quaternion, "-Y", tmpPrimary, tmpSecondary, tmpMat4, tmpVX, tmpVY, tmpVZ);
        } else if (def.attitude === "inertial-perp-sun") {
          // Hubble: inertial astronomical bore-sight perpendicular to Sun line
          tmpPrimary.crossVectors(craft._sunDirW, tmpUpW.set(0.24, 0.94, 0.24)).normalize();
          setBasisFromTwoAxes(THREE, craft.group.quaternion, "+Y", tmpPrimary, craft._sunDirW, tmpMat4, tmpVX, tmpVY, tmpVZ);
        } else if (def.attitude === "sunshield-minus-y") {
          // JWST: 5-layer Kapton sunshield (-Y) strictly locked toward Sun; gold mirror (+Y) permanently shaded
          setBasisFromTwoAxes(THREE, craft.group.quaternion, "-Y", craft._sunDirW, tmpUpW.set(0, 1, 0), tmpMat4, tmpVX, tmpVY, tmpVZ);
        } else if (def.attitude === "sunshield-plus-z") {
          // Parker Solar Probe: carbon-composite TPS heat shield (+Z) strictly locked toward Sun
          setBasisFromTwoAxes(THREE, craft.group.quaternion, "+Z", craft._sunDirW, tmpUpW.set(0, 1, 0), tmpMat4, tmpVX, tmpVY, tmpVZ);
        } else if (def.attitude === "sun-plus-y") {
          // Juno: 3 giant solar wings & spin axis (+Y) facing Sun with gentle spin
          setBasisFromTwoAxes(THREE, craft.group.quaternion, "+Y", craft._sunDirW, tmpUpW.set(0, 1, 0), tmpMat4, tmpVX, tmpVY, tmpVZ);
        } else if (def.attitude === "earth-plus-y" || def.attitude === "earth-plus-z") {
          // Voyager 1 & 2, Cassini, Pioneer 10: HGA parabolic dish pointed strictly back toward Earth
          tmpPrimary.set(
            earthPosKm[0] - craft.posKm[0],
            earthPosKm[1] - craft.posKm[1],
            earthPosKm[2] - craft.posKm[2],
          );
          if (tmpPrimary.lengthSq() < 1) tmpPrimary.copy(craft._sunDirW);
          else tmpPrimary.normalize();
          const axis = def.attitude === "earth-plus-z" ? "+Z" : "+Y";
          setBasisFromTwoAxes(THREE, craft.group.quaternion, axis, tmpPrimary, tmpUpW.set(0, 1, 0), tmpMat4, tmpVX, tmpVY, tmpVZ);
        }
      }

      // 4. Exact ray-sphere angular-disc eclipse & planetshine bounce computation.
      let eclipse = 1.0;
      let penumbra = 0.0;
      let planetShine = 0.0;

      if (def.hostId !== "sun" && dHostKm > 1) {
        const ecl = computeHostEclipse(craft.posKm, hostPosKm, hostRadiusKm, hostInfo.hasAtmo);
        eclipse = ecl.eclipse;
        penumbra = ecl.penumbra;

        // Planetshine scales with inverse altitude falloff and sunlit phase of the sub-spacecraft hemisphere.
        const altRatio = Math.max(0, dHostKm - hostRadiusKm) / Math.max(1, hostRadiusKm);
        const geoFalloff = 1.0 / Math.pow(1.0 + altRatio, 1.65);
        // Sub-spacecraft day phase: dot(outwardFromPlanet, toSunFromPlanet)
        const hostLen = Math.hypot(hostPosKm[0], hostPosKm[1], hostPosKm[2]) || AU_KM;
        const subDay =
          ((-toHostX / dHostKm) * (-hostPosKm[0] / hostLen)) +
          ((-toHostY / dHostKm) * (-hostPosKm[1] / hostLen)) +
          ((-toHostZ / dHostKm) * (-hostPosKm[2] / hostLen));
        const dayPhase = Math.max(0.06, subDay * 0.65 + 0.35);
        planetShine = hostInfo.shineGain * geoFalloff * dayPhase;
      }

      craft._eclipse = eclipse;
      craft._penumbra = penumbra;
      craft._planetShine = planetShine;

      // Update per-craft shader uniforms.
      const u = craft._uniforms;
      u.uScSunDir.value.copy(craft._sunDirW);
      u.uScPlanetDir.value.copy(craft._planetDirW);
      u.uScPlanetStrength.value = planetShine;
      u.uScEclipse.value = eclipse;
      u.uScPenumbra.value = penumbra;
      u.uScSolarFlux.value = Math.min(2.2, Math.pow(1.0 / Math.max(0.002, rSunAu * rSunAu), 0.28));
      if (def.coldSideShield) {
        tmpUpW.set(0, 1, 0).applyQuaternion(craft.group.quaternion).normalize();
        u.uScCraftUp.value.copy(tmpUpW);
      }

      // Select the highest-priority spacecraft to drive the dedicated PBR directional/planetshine light rig.
      if (shouldShowCraft) {
        if (isTarget) {
          lightCraft = craft;
          lightBestDistKm = -1;
        } else if (lightBestDistKm >= 0 && proj.distKm < lightBestDistKm) {
          lightCraft = craft;
          lightBestDistKm = proj.distKm;
        }
      }

      // 5. Orbit / trajectory line visibility & floating-origin geometry update.
      const showLine = showOrbitsMode === "all" || isTarget;
      craft.orbitLine.visible = showLine;
      if (showLine) {
        craft.orbitLine.material.opacity = isTarget ? 0.78 : (def.isEscape ? 0.34 : 0.42);
        updateOrbitLine(craft, jd, hostPosKm, hostPole, earthPosKm, anchorPosKm, camOffsetKm, kmPerUnit);
      }
    }

    // 6. Aim dedicated direct sunlight + planetshine bounce lights at the inspected/nearest spacecraft.
    if (lightCraft) {
      const targetPos = lightCraft.group.position;
      const sunDir = lightCraft._sunDirW;
      const hostInfo = HOST_FALLBACK[lightCraft.hostId] || HOST_FALLBACK.sun;

      // Physically motivated 1/r^2 solar irradiance compressed gently for camera auto-exposure.
      const rawFlux = 1.0 / Math.max(0.002, lightCraft._rSunAu * lightCraft._rSunAu);
      const exposure = spectralUniforms.uExposure?.value || 1.0;
      const exposedSun = Math.max(0.65, Math.min(5.4, Math.pow(rawFlux, 0.22) * 2.85 * Math.pow(exposure, 0.35)));

      sunLightTarget.position.copy(targetPos);
      sunLightTarget.updateMatrixWorld();
      sunLight.position.copy(targetPos).addScaledVector(sunDir, 60.0);
      tmpSunColor.copy(sunWhite).lerp(sunsetRed, lightCraft._penumbra * 0.85);
      sunLight.color.copy(tmpSunColor);
      sunLight.intensity = exposedSun * Math.max(0.0, lightCraft._eclipse);

      planetBounceTarget.position.copy(targetPos);
      planetBounceTarget.updateMatrixWorld();
      planetBounceLight.position.copy(targetPos).addScaledVector(lightCraft._planetDirW, 40.0);
      planetBounceLight.color.setHex(hostInfo.shineHex || 0x000000);
      planetBounceLight.intensity = lightCraft._planetShine * 1.35;

      // Hemisphere light aligned to nadir vector so planetshine wraps smoothly around the underside.
      spaceHemiLight.position.copy(lightCraft._planetDirW);
      spaceHemiLight.color.setHex(hostInfo.shineHex || 0x203048);
      spaceHemiLight.groundColor.setHex(0x0a1020);
      spaceHemiLight.intensity = 0.14 + lightCraft._planetShine * 0.45;
    } else {
      sunLight.intensity = 0;
      planetBounceLight.intensity = 0;
      spaceHemiLight.intensity = 0;
    }
  }

  return { fleet, fleetById, stepPositions, update };
}
