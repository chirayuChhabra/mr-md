// Universal Stellar Wind Radiation Torrent, Volumetric CME Shock Plumes,
// Interstellar Cosmic Rays & Large-Scale Rotating Parker Spiral Stellar Magnetic Fields.
//
// Works around the Sun AND every visited hero or 109k-catalog star, scaling wind speed,
// spectral color, flare rate, radius, dipole tilt, rotation rate, and Parker winding
// from each star's physical parameters (tempK, rSolar, oblateness, supergiant).
//
// Decoupled controls:
//   - Solar/Stellar Wind (`enabled`): smooth outward surge of plasma streaks, polar plumes,
//     CME shocks, local wind particles & CCD radiation hits.
//   - Magnetic Field (`magEnabled`): smooth bloom of closed coronal arcade loops, super-radial
//     polar flux lines, huge 3D Archimedean Parker spirals (+B cyan / -B amber sectors),
//     and the spinning undulating Heliospheric/Astrospheric Current Sheet ("ballerina skirt").

import { AU_KM, SUN_RADIUS_KM, projectToRender } from "./constants.js";

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstepJS(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-9, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

const STORM_ARCHETYPES = [
  { id: "flux-rope", tag: "rope", halfMin: 0.42, halfMax: 0.68, speedMin: 1200, speedMax: 2150, rough: 0.72, twistBase: 1.9, lobes: 1 },
  { id: "impulsive-jet", tag: "jet", halfMin: 0.24, halfMax: 0.38, speedMin: 1650, speedMax: 2680, rough: 0.95, twistBase: 0.9, lobes: 1 },
  { id: "double-lobed", tag: "double", halfMin: 0.50, halfMax: 0.78, speedMin: 980, speedMax: 1820, rough: 0.85, twistBase: 2.4, lobes: 2 },
  { id: "grazing-cloud", tag: "cloud", halfMin: 0.36, halfMax: 0.56, speedMin: 680, speedMax: 1180, rough: 0.48, twistBase: 2.7, lobes: 1 },
];

const GLSL_NOISE = `
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }
  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.54;
    for (int i = 0; i < 3; i++) {
      v += a * noise3(p);
      p = p * 2.11 + vec3(13.1, -7.7, 5.3);
      a *= 0.48;
    }
    return v;
  }
`;

// Derive physically grounded wind, radiation, magnetic & astrosphere profile for ANY star.
function deriveStarProfile(star, THREE) {
  const isSun = !star || star.id === "sun";
  const tempK = star?.tempK || star?.cfg?.tempK || 5778;
  const radiusKm = star?.radiusKm || SUN_RADIUS_KM;
  const rSolar = star?.rSolar || star?.cfg?.rSolar || radiusKm / SUN_RADIUS_KM;
  const oblateness = star?.oblateness || star?.cfg?.oblateness || 0;
  const supergiant = Boolean(star?.supergiant || star?.cfg?.supergiant || (tempK < 4400 && rSolar > 15));
  const whiteDwarf = rSolar < 0.05;
  const hotStar = !whiteDwarf && tempK >= 9000;
  const redDwarf = !whiteDwarf && !supergiant && tempK < 4100 && rSolar <= 1.5;

  const rStarAu = Math.max(1e-5, radiusKm / AU_KM);
  // Base astrosphere radius in AU scaled cleanly to stellar type so wind & Parker spirals stay dramatic and physical
  let windOuterAu = 24.0;
  let termShockAu = 90.0;
  let heliopauseAu = 122.0;
  let eqSpeedKmS = 415;
  let polSpeedKmS = 745;
  let windRate = 0.44;
  let twistFactor = 0.82;
  let spinRadPerSec = 0.085;
  let dipoleTiltRad = 0.21; // ~12 deg
  let magArchetype = 0; // 0 solar, 1 hot/rapid, 2 red-dwarf, 3 supergiant, 4 white-dwarf
  let autoStormInterval = 28.0;
  let stormSpeedMult = 1.0;
  let colOuter = [0.95, 0.58, 0.22];
  let colMid = [1.0, 0.86, 0.52];
  let colHot = [1.0, 0.97, 0.88];
  let northCol = [0.22, 0.72, 1.0];
  let southCol = [1.0, 0.64, 0.22];
  let fieldOuterAu = 32.0;
  let baseDensity = 7.0;
  let baseDose = 0.045;
  let windName = "Solar wind";
  let regimeName = "Heliosphere";
  let coronaName = "Solar corona";

  if (!isSun) {
    const cleanName = (star?.name || star?.cfg?.name || "Star").replace(/\s*\([^)]*\)\s*/g, "").trim();
    windName = "Stellar wind";
    regimeName = `${cleanName} astrosphere`;
    coronaName = `${cleanName} corona`;

    if (whiteDwarf) {
      magArchetype = 4;
      eqSpeedKmS = 1850;
      polSpeedKmS = 2600;
      windOuterAu = Math.max(rStarAu * 180, 0.02);
      fieldOuterAu = Math.max(rStarAu * 220, 0.03);
      termShockAu = windOuterAu * 4.5;
      heliopauseAu = windOuterAu * 6.0;
      windRate = 0.72;
      twistFactor = 1.35;
      spinRadPerSec = 0.38;
      dipoleTiltRad = 0.52;
      autoStormInterval = 24.0;
      stormSpeedMult = 1.6;
      colOuter = [0.38, 0.54, 1.0];
      colMid = [0.68, 0.88, 1.0];
      colHot = [0.95, 0.98, 1.0];
      northCol = [0.46, 0.82, 1.0];
      southCol = [0.70, 0.54, 1.0];
      baseDensity = 1.8;
      baseDose = 0.6;
    } else if (hotStar) {
      magArchetype = 1;
      const lumBoost = clamp(Math.pow(tempK / 9500, 0.9), 1.0, 3.2);
      eqSpeedKmS = Math.round(980 * Math.pow(lumBoost, 0.55));
      polSpeedKmS = Math.round(1550 * Math.pow(lumBoost, 0.55));
      windOuterAu = Math.max(rStarAu * 85, 36.0 * lumBoost);
      fieldOuterAu = Math.max(rStarAu * 95, 48.0 * lumBoost);
      termShockAu = windOuterAu * 4.0;
      heliopauseAu = windOuterAu * 5.2;
      windRate = 0.64;
      twistFactor = oblateness > 0.05 ? 1.05 : 0.48;
      spinRadPerSec = oblateness > 0.05 ? 0.24 : 0.11;
      dipoleTiltRad = 0.32;
      autoStormInterval = 22.0;
      stormSpeedMult = 1.5;
      colOuter = [0.22, 0.50, 1.0];
      colMid = [0.58, 0.82, 1.0];
      colHot = [0.92, 0.98, 1.0];
      northCol = [0.28, 0.78, 1.0];
      southCol = [0.54, 0.62, 1.0];
      baseDensity = 18.0 * lumBoost;
      baseDose = 0.32 * lumBoost;
    } else if (supergiant) {
      magArchetype = 3;
      eqSpeedKmS = 45;
      polSpeedKmS = 95;
      windOuterAu = Math.max(rStarAu * 42, 120.0);
      fieldOuterAu = Math.max(rStarAu * 46, 150.0);
      termShockAu = windOuterAu * 3.8;
      heliopauseAu = windOuterAu * 5.0;
      windRate = 0.22;
      twistFactor = 1.18;
      spinRadPerSec = 0.032;
      dipoleTiltRad = 0.42;
      autoStormInterval = 30.0;
      stormSpeedMult = 0.35;
      colOuter = [0.78, 0.22, 0.10];
      colMid = [0.98, 0.54, 0.18];
      colHot = [1.0, 0.86, 0.52];
      northCol = [0.36, 0.68, 0.98];
      southCol = [1.0, 0.48, 0.18];
      baseDensity = 42.0;
      baseDose = 0.14;
    } else if (redDwarf) {
      magArchetype = 2;
      eqSpeedKmS = 540;
      polSpeedKmS = 920;
      windOuterAu = Math.max(rStarAu * 115, 6.0);
      fieldOuterAu = Math.max(rStarAu * 140, 8.5);
      termShockAu = windOuterAu * 4.2;
      heliopauseAu = windOuterAu * 5.5;
      windRate = 0.56;
      twistFactor = 1.24;
      spinRadPerSec = 0.18;
      dipoleTiltRad = 0.58;
      autoStormInterval = 14.0;
      stormSpeedMult = 1.25;
      colOuter = [0.88, 0.20, 0.18];
      colMid = [1.0, 0.48, 0.26];
      colHot = [1.0, 0.84, 0.66];
      northCol = [0.38, 0.72, 1.0];
      southCol = [1.0, 0.36, 0.24];
      baseDensity = 24.0;
      baseDose = 0.24;
    } else {
      // Other G/K/F main-sequence stars
      const scale = clamp(rSolar, 0.55, 6.0);
      eqSpeedKmS = 390 + Math.round((tempK - 4500) * 0.08);
      polSpeedKmS = eqSpeedKmS + 320;
      windOuterAu = Math.max(rStarAu * 90, 24.0 * scale);
      fieldOuterAu = Math.max(rStarAu * 110, 32.0 * scale);
      termShockAu = 90.0 * scale;
      heliopauseAu = 122.0 * scale;
      spinRadPerSec = 0.09;
      dipoleTiltRad = 0.26;
      baseDensity = 7.0 * scale;
      baseDose = 0.05 * scale;
    }
  }

  return {
    id: star?.id || "sun",
    isSun,
    tempK,
    rSolar,
    rStarAu,
    windOuterAu,
    fieldOuterAu,
    termShockAu,
    heliopauseAu,
    eqSpeedKmS,
    polSpeedKmS,
    windRate,
    twistFactor,
    spinRadPerSec,
    dipoleTiltRad,
    magArchetype,
    autoStormInterval,
    stormSpeedMult,
    colOuter: new THREE.Color(colOuter[0], colOuter[1], colOuter[2]),
    colMid: new THREE.Color(colMid[0], colMid[1], colMid[2]),
    colHot: new THREE.Color(colHot[0], colHot[1], colHot[2]),
    northCol: new THREE.Color(northCol[0], northCol[1], northCol[2]),
    southCol: new THREE.Color(southCol[0], southCol[1], southCol[2]),
    baseDensity,
    baseDose,
    windName,
    regimeName,
    coronaName,
    // Keep field unit normalized relative to outer scale so huge supergiants & tiny dwarfs share full crisp geometry
    posKm: star?.posKm || [0, 0, 0],
  };
}

export function createSpaceWeatherSystem(THREE, scene, camera, spectralBus) {
  const rootGroup = new THREE.Group();
  rootGroup.name = "space-weather-root";
  rootGroup.visible = false;
  scene.add(rootGroup);

  const uTime = spectralBus.uniforms.uTime;
  const uWeatherOn = spectralBus.uniforms.uSpaceWeather;
  const uStormGlobal = spectralBus.uniforms.uSolarStorm;

  let enabled = false;
  let magEnabled = false;
  let chaosVisualsOn = true;
  let nextAutoCmeSec = 24.0;
  let windReveal = 0.0; // Smooth outward wave reveal [0..1] when turning wind on
  let magFade = 0.0;    // Smooth opacity fade [0..1] for stellar magnetic field (decoupled!)
  let magReveal = 0.0;  // Smooth outward magnetic field line bloom [0..1]
  let starRot = 0.0;    // Accumulated axial rotation angle for current host star

  let activeHostKey = "sun";
  let currentProfile = deriveStarProfile(null, THREE);

  const activeCmes = [];
  let cmeSeq = 0;

  // Shared wind color & scale uniforms updated smoothly to match the active host star
  const uWindColOuter = { value: currentProfile.colOuter.clone() };
  const uWindColMid = { value: currentProfile.colMid.clone() };
  const uWindColHot = { value: currentProfile.colHot.clone() };
  const uWindReveal = { value: 0.0 };
  const uWindRate = { value: currentProfile.windRate };
  const uTwist = { value: currentProfile.twistFactor };
  const uStarInner = { value: currentProfile.rStarAu / currentProfile.windOuterAu };
  const uStarRot = { value: 0.0 };

  const helioGroup = new THREE.Group();
  rootGroup.add(helioGroup);

  // --- 1. UNIVERSAL STELLAR WIND & RADIATION TORRENT (6,400 Parker-spiral plasma streaks) ---
  // Coordinates live in normalized host-star units (1.0 = windOuterAu) so ANY star scales seamlessly!
  const RAY_COUNT = 6400;
  const rRng = makeRng(314159);
  const rayDirs = new Float32Array(RAY_COUNT * 2 * 3);
  const raySeeds = new Float32Array(RAY_COUNT * 2 * 4);
  const rayEnd = new Float32Array(RAY_COUNT * 2);

  for (let i = 0; i < RAY_COUNT; i++) {
    const u = rRng() * 2 - 1;
    const z = rRng() < 0.30 ? u * Math.abs(u) * 0.65 : u;
    const s = Math.sqrt(Math.max(0, 1 - z * z));
    const phi = rRng() * Math.PI * 2;
    const dx = s * Math.cos(phi);
    const dy = z;
    const dz = s * Math.sin(phi);

    const phase = rRng();
    const speed = 0.55 + Math.pow(rRng(), 0.72) * 1.45;
    const lenFrac = 0.24 + Math.pow(rRng(), 1.15) * 0.50;
    const bright = 0.20 + Math.pow(rRng(), 2.2) * 0.88;

    for (let e = 0; e < 2; e++) {
      const idx = i * 2 + e;
      rayDirs[idx * 3 + 0] = dx;
      rayDirs[idx * 3 + 1] = dy;
      rayDirs[idx * 3 + 2] = dz;
      raySeeds[idx * 4 + 0] = phase;
      raySeeds[idx * 4 + 1] = speed;
      raySeeds[idx * 4 + 2] = lenFrac;
      raySeeds[idx * 4 + 3] = bright;
      rayEnd[idx] = e;
    }
  }
  const rayGeo = new THREE.BufferGeometry();
  rayGeo.setAttribute("position", new THREE.BufferAttribute(rayDirs, 3));
  rayGeo.setAttribute("aSeed", new THREE.BufferAttribute(raySeeds, 4));
  rayGeo.setAttribute("aEnd", new THREE.BufferAttribute(rayEnd, 1));

  const rayMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uWeather: uWeatherOn,
      uStorm: uStormGlobal,
      uWindReveal,
      uWindRate,
      uTwist,
      uStarInner,
      uColOuter: uWindColOuter,
      uColMid: uWindColMid,
      uColHot: uWindColHot,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aSeed;
      attribute float aEnd;
      uniform float uTime;
      uniform float uWeather;
      uniform float uStorm;
      uniform float uWindReveal;
      uniform float uWindRate;
      uniform float uTwist;
      uniform float uStarInner;
      varying float vAlpha;
      varying float vHot;

      void main() {
        float absLat = abs(position.y);
        float speedClass = mix(0.95, 1.85, smoothstep(0.28, 0.85, absLat));
        float rate = (0.30 + aSeed.y * 0.46) * (0.8 + 0.35 * speedClass) * (uWindRate / 0.44) * (1.0 + uStorm * 0.82);
        float p = fract(aSeed.x + uTime * rate);
        float rStart = max(0.0004, uStarInner * 1.04);
        float ratio = max(12.0, 1.0 / rStart);
        float rHead = rStart * pow(ratio, p);
        float maxDr = 0.045 * speedClass;
        float streakSpan = aSeed.z * (0.85 + uStorm * 0.30);
        float rTail = max(rStart * 0.92, max(rHead * (1.0 - streakSpan), rHead - maxDr));
        float r = mix(rTail, rHead, aEnd);

        // Smooth outward surge reveal as Wind is toggled on (never pops full-sky in 1 frame!)
        float revealFront = max(rStart * 1.2, pow(clamp(uWindReveal, 0.0, 1.0), 1.45) * 1.25);
        float revealMask = 1.0 - smoothstep(revealFront * 0.52, revealFront, r);

        float twist = -uTwist * 12.0 * (r / speedClass) + uTime * 0.06;
        float ct = cos(twist);
        float st = sin(twist);
        vec3 dir = vec3(position.x * ct - position.z * st, position.y, position.x * st + position.z * ct);
        vec3 p3 = dir * r;

        float rFade = smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.62, 1.0, p));
        float headGrad = mix(0.0, 1.0, pow(aEnd, 1.6));
        float nearBoost = 0.58 + exp(-r * 16.0) * 1.05;

        vHot = clamp(exp(-r * 18.0) * 0.95 + aSeed.w * 0.45 + uStorm * 0.35, 0.0, 1.4);
        vAlpha = clamp(aSeed.w * rFade * headGrad * nearBoost * (0.44 + uStorm * 0.32) * uWeather * revealMask, 0.0, 0.84);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p3, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uColOuter;
      uniform vec3 uColMid;
      uniform vec3 uColHot;
      varying float vAlpha;
      varying float vHot;
      void main() {
        if (vAlpha < 0.008) discard;
        vec3 col = mix(uColOuter, uColMid, clamp(vHot * 0.85, 0.0, 1.0));
        col = mix(col, uColHot, clamp((vHot - 0.55) * 1.45, 0.0, 0.92));
        gl_FragColor = vec4(col * vAlpha * 1.42, vAlpha);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const rayLines = new THREE.LineSegments(rayGeo, rayMat);
  rayLines.frustumCulled = false;
  helioGroup.add(rayLines);

  // --- 2. BROAD POLAR CORONAL-HOLE PLUMES (normalized to star scale) ---
  const PLUME_RAYS = 520;
  const pRng = makeRng(44119);
  const pDirs = [];
  const pSeeds = [];
  const pEnds = [];
  for (let i = 0; i < PLUME_RAYS; i++) {
    const hemi = i % 2 === 0 ? 1 : -1;
    const polarAng = 0.08 + Math.pow(pRng(), 0.72) * 0.66;
    const az = pRng() * Math.PI * 2;
    const d = new THREE.Vector3(
      Math.sin(polarAng) * Math.cos(az),
      hemi * Math.cos(polarAng),
      Math.sin(polarAng) * Math.sin(az),
    ).normalize();
    const ph = pRng();
    const spd = 0.45 + pRng() * 0.65;
    const span = 0.28 + pRng() * 0.36;
    const br = 0.16 + Math.pow(pRng(), 1.6) * 0.40;
    for (let e = 0; e < 2; e++) {
      pDirs.push(d.x, d.y, d.z);
      pSeeds.push(ph, spd, span, br);
      pEnds.push(e);
    }
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.Float32BufferAttribute(pDirs, 3));
  pGeo.setAttribute("aSeed", new THREE.Float32BufferAttribute(pSeeds, 4));
  pGeo.setAttribute("aEnd", new THREE.Float32BufferAttribute(pEnds, 1));
  const pMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uWeather: uWeatherOn,
      uStorm: uStormGlobal,
      uWindReveal,
      uStarInner,
      uColMid: uWindColMid,
      uColHot: uWindColHot,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aSeed;
      attribute float aEnd;
      uniform float uTime;
      uniform float uWeather;
      uniform float uStorm;
      uniform float uWindReveal;
      uniform float uStarInner;
      varying float vAlpha;
      void main() {
        float p = fract(aSeed.x + uTime * (0.28 + aSeed.y * 0.35));
        float rStart = max(0.0005, uStarInner * 1.04);
        float rHead = rStart * pow(26.0, p);
        float rTail = max(rStart * 0.9, rHead * (1.0 - aSeed.z));
        float r = mix(rTail, rHead, aEnd);
        float revealFront = max(rStart * 1.2, uWindReveal * 0.25);
        float revealMask = 1.0 - smoothstep(revealFront * 0.5, revealFront, r);
        float twist = -3.8 * r + uTime * 0.05;
        float ct = cos(twist), st = sin(twist);
        vec3 dir = vec3(position.x * ct - position.z * st, position.y, position.x * st + position.z * ct);
        float fade = smoothstep(0.0, 0.12, p) * (1.0 - smoothstep(0.45, 1.0, p));
        vAlpha = clamp(aSeed.w * fade * mix(0.0, 0.85, pow(aEnd, 1.5)) * (0.65 + uStorm * 0.3) * uWeather * revealMask, 0.0, 0.52);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(dir * r, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uColMid;
      uniform vec3 uColHot;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.008) discard;
        vec3 col = mix(uColMid, uColHot, clamp(vAlpha * 1.6, 0.0, 1.0));
        gl_FragColor = vec4(col * vAlpha * 1.32, vAlpha);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const plumeLines = new THREE.LineSegments(pGeo, pMat);
  plumeLines.frustumCulled = false;
  helioGroup.add(plumeLines);

  // Tight incandescent ignition halo straight around the host star
  const flareGeo = new THREE.PlaneGeometry(2.0, 2.0);
  const flareMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uWeather: uWeatherOn,
      uStorm: uStormGlobal,
      uColOuter: uWindColOuter,
      uColHot: uWindColHot,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 worldP = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float sc = length(vec3(modelMatrix[0][0], modelMatrix[0][1], modelMatrix[0][2]));
        gl_Position = projectionMatrix * viewMatrix * vec4(worldP + (right * position.x + up * position.y) * sc, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uWeather;
      uniform float uStorm;
      uniform vec3 uColOuter;
      uniform vec3 uColHot;
      varying vec2 vUv;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float glow = exp(-r * 6.5) * 0.58 + exp(-r * 2.8) * 0.14;
        float a = clamp(glow * (1.0 + uStorm * 0.35) * uWeather, 0.0, 0.65);
        if (a < 0.004) discard;
        vec3 col = mix(uColOuter, uColHot, exp(-r * 4.5));
        gl_FragColor = vec4(col * a * 1.28, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const flareMesh = new THREE.Mesh(flareGeo, flareMat);
  flareMesh.scale.setScalar(0.11);
  flareMesh.frustumCulled = false;
  helioGroup.add(flareMesh);

  // --- 3. ASYMMETRIC VOLUMETRIC FILAMENTARY CME SHOCK PLUMES ---
  const cmeSphereGeo = new THREE.SphereGeometry(1.0, 48, 36);
  const cmePool = [];
  for (let i = 0; i < 3; i++) {
    const group = new THREE.Group();
    group.visible = false;
    const layers = [];
    for (let l = 0; l < 2; l++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime,
          uAgeNorm: { value: 0.0 },
          uStrength: { value: 0.0 },
          uDir: { value: new THREE.Vector3(1, 0, 0) },
          uHalfAngle: { value: 0.55 },
          uSeed: { value: i * 19.3 + l * 41.7 },
          uRough: { value: 0.7 },
          uLayer: { value: l },
          uColOuter: uWindColOuter,
          uColMid: uWindColMid,
          uColHot: uWindColHot,
        },
        vertexShader: `
          #include <common>
          #include <logdepthbuf_pars_vertex>
          varying vec3 vUnitDir;
          varying vec3 vNormalV;
          varying vec3 vViewDir;
          void main() {
            vUnitDir = normalize(position);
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
          uniform float uAgeNorm;
          uniform float uStrength;
          uniform vec3 uDir;
          uniform float uHalfAngle;
          uniform float uSeed;
          uniform float uRough;
          uniform float uLayer;
          uniform vec3 uColOuter;
          uniform vec3 uColMid;
          uniform vec3 uColHot;
          varying vec3 vUnitDir;
          varying vec3 vNormalV;
          varying vec3 vViewDir;
          ${GLSL_NOISE}

          void main() {
            if (uStrength < 0.005) discard;
            float angCos = dot(normalize(vUnitDir), normalize(uDir));
            float minCos = cos(uHalfAngle);
            if (angCos < minCos - 0.16) discard;
            float cone = smoothstep(minCos - 0.14, minCos + 0.28, angCos);
            float core = smoothstep(minCos, 1.0, angCos);
            float fresnel = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), 2.2);

            vec3 q = vUnitDir * (4.4 + uLayer * 2.4) + vec3(uSeed, uTime * 0.32, -uTime * 0.22);
            float w = fbm3(q);
            float n = fbm3(q * 1.9 + vec3(w * (1.4 + uRough)));
            float ridge = pow(clamp(1.0 - abs(n * 2.0 - 1.0), 0.0, 1.0), 2.5);

            vec3 col = mix(uColOuter, uColMid, clamp(core * 0.8 + w * 0.3, 0.0, 1.0));
            col = mix(col, uColHot, clamp(ridge * 0.8 + fresnel * 0.3, 0.0, 1.0));
            float life = smoothstep(0.0, 0.05, uAgeNorm) * (1.0 - smoothstep(0.55, 1.0, uAgeNorm));
            float a = clamp((ridge * 1.1 + fresnel * 0.52) * cone * life * uStrength * (uLayer < 0.5 ? 0.34 : 0.22), 0.0, 0.48);
            if (a < 0.003) discard;
            gl_FragColor = vec4(col * a * 1.52, a);
            #include <logdepthbuf_fragment>
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(cmeSphereGeo, mat);
      mesh.scale.setScalar(l === 0 ? 1.0 : 0.86);
      mesh.frustumCulled = false;
      group.add(mesh);
      layers.push(mesh);
    }
    helioGroup.add(group);
    cmePool.push({ group, layers });
  }

  // --- 4. LARGE-SCALE REALISTIC SPINNING STELLAR MAGNETIC FIELD (DECOUPLED: controlled by `magEnabled`!) ---
  // Includes:
  //   (a) Closed Coronal Dipole & Active-Region Arcade Loops (1.0 -> ~5 R*)
  //   (b) Super-Radial Polar Coronal-Hole Open Flux Tubes (1.0 -> ~22 R*)
  //   (c) Huge 3D Interplanetary Parker Spiral Magnetic Field Lines (+B cyan / -B amber sectors, out to fieldOuterAu!)
  //   (d) Spinning, Undulating Heliospheric/Astrospheric Current Sheet ("Ballerina Skirt")
  const starMagRoot = new THREE.Group();
  starMagRoot.name = "stellar-magnetic-field";
  starMagRoot.visible = false;
  scene.add(starMagRoot);

  const starMagTiltGroup = new THREE.Group();
  starMagRoot.add(starMagTiltGroup);

  const uMagFade = { value: 0.0 };
  const uMagReveal = { value: 0.0 };
  const uMagNorthCol = { value: currentProfile.northCol.clone() };
  const uMagSouthCol = { value: currentProfile.southCol.clone() };
  const uDipoleTilt = { value: currentProfile.dipoleTiltRad };
  const uMagArchetype = { value: currentProfile.magArchetype || 0 };

  // Build normalized field geometry in star-field coordinates where 1.0 = fieldOuterAu
  const magRng = makeRng(80881);

  // (a) Blazing Multi-Scale 3D PFSS Coronal Magnetic Cage (1.0 -> ~5.6 R*)
  // Includes: active-region closed dipole/bipole loops clustered in active latitudes (±10°–38°),
  // pinched equatorial helmet streamers (eclipse/SOHO coronagraph look), and fine diverging polar plumes.
  const coronalLoopPos = [];
  const coronalLoopMeta = []; // (u, seed, polarity, kind: 0=arcade, 1=streamer, 2=polarPlume)
  const pushSegs = (pts, segs, seed, pol, kind) => {
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      coronalLoopPos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      coronalLoopMeta.push((k - 1) / segs, seed, pol, kind);
      coronalLoopMeta.push(k / segs, seed, pol, kind);
    }
  };

  // (a1) Active-region coronal loop bundles (SDO AIA 171Å style multi-scale hot plasma arches)
  const ACTIVE_REGIONS = 10;
  for (let ar = 0; ar < ACTIVE_REGIONS; ar++) {
    const arLon = (ar / ACTIVE_REGIONS) * Math.PI * 2 + (magRng() - 0.5) * 0.35;
    const arLat = (ar % 2 === 0 ? 1 : -1) * (0.18 + magRng() * 0.42);
    const arTilt = (magRng() - 0.5) * 0.45;
    const loopsInRegion = 18;
    for (let j = 0; j < loopsInRegion; j++) {
      const spreadLon = (magRng() - 0.5) * 0.24;
      const spreadLat = (magRng() - 0.5) * 0.12;
      const span = 0.12 + Math.pow(magRng(), 0.85) * 0.38;
      const apexR = 1.18 + Math.pow(magRng(), 1.35) * 1.95;
      const pol = j % 2 === 0 ? 1.0 : -1.0;
      const seed = magRng() * 100.0;
      const segs = 26;
      const pts = [];
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const along = (u - 0.5) * span;
        const lat = arLat + spreadLat + along * Math.cos(arTilt);
        const lon = arLon + spreadLon + along * Math.sin(arTilt) + Math.sin(u * Math.PI) * 0.05 * pol;
        // True dipole-like arch curve: tight near photosphere footpoints, rounded apex
        const arch = Math.pow(Math.sin(u * Math.PI), 0.78);
        const r = 1.0 + (apexR - 1.0) * arch;
        const cl = Math.cos(lat);
        pts.push([r * cl * Math.cos(lon), r * Math.sin(lat), r * cl * Math.sin(lon)]);
      }
      pushSegs(pts, segs, seed, pol, 0.0);
    }
  }

  // (a2) Mid-scale dipole bridging loops spanning between northern & southern active belts
  const BRIDGE_COUNT = 54;
  for (let i = 0; i < BRIDGE_COUNT; i++) {
    const az = (i / BRIDGE_COUNT) * Math.PI * 2 + (magRng() - 0.5) * 0.18;
    const bandLat = (magRng() < 0.5 ? 0.0 : (magRng() < 0.5 ? 1 : -1) * 0.16);
    const span = 0.36 + magRng() * 0.48;
    const L = 1.65 + Math.pow(magRng(), 1.1) * 2.4;
    const pol = Math.cos(az * 2.0 + i * 0.4) >= 0 ? 1.0 : -1.0;
    const seed = magRng() * 100.0;
    const segs = 28;
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const th = (Math.PI * 0.5 - bandLat - span * 0.5) + u * span;
      const st = Math.sin(th);
      const r = Math.max(1.0, L * st * st);
      const lon = az + (u - 0.5) * 0.10 * pol;
      pts.push([r * st * Math.cos(lon), r * Math.cos(th), r * st * Math.sin(lon)]);
    }
    pushSegs(pts, segs, seed, pol, 0.0);
  }

  // (a3) Pinched Equatorial Helmet Streamers (tall cusp-shaped closed field arches reaching 3.6–5.8 R*)
  const STREAMER_COUNT = 24;
  for (let i = 0; i < STREAMER_COUNT; i++) {
    const az = (i / STREAMER_COUNT) * Math.PI * 2 + (magRng() - 0.5) * 0.22;
    const baseHalfLat = 0.38 + magRng() * 0.28;
    const cuspR = 3.2 + magRng() * 2.6;
    const pol = Math.sin(az * 2.0) >= 0 ? 1.0 : -1.0;
    const seed = magRng() * 100.0;
    const segs = 32;
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      // Pinched teardrop cusp profile: wide at photosphere base, drawn out sharply at equatorial tip
      const cuspProfile = Math.pow(Math.sin(u * Math.PI), 1.65);
      const lat = (u - 0.5) * 2.0 * baseHalfLat * (1.0 - Math.pow(Math.sin(u * Math.PI), 0.72) * 0.88);
      const r = 1.02 + (cuspR - 1.02) * cuspProfile;
      const lon = az + (u - 0.5) * 0.08 * pol;
      const cl = Math.cos(lat);
      pts.push([r * cl * Math.cos(lon), r * Math.sin(lat), r * cl * Math.sin(lon)]);
    }
    pushSegs(pts, segs, seed, pol, 1.0);
  }

  // (a4) Super-radial Polar Coronal-Hole Open Plumes (delicate rays fanning out of N/S poles)
  const PLUME_COUNT = 56;
  for (let i = 0; i < PLUME_COUNT; i++) {
    const hemi = i % 2 === 0 ? 1.0 : -1.0;
    const az = (i / PLUME_COUNT) * Math.PI * 2 * 2.0 + (magRng() - 0.5) * 0.26;
    const colat0 = 0.08 + Math.pow(magRng(), 0.75) * 0.36;
    const maxR = 4.6 + magRng() * 4.4;
    const flare = 0.32 + magRng() * 0.36;
    const seed = magRng() * 100.0;
    const segs = 22;
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const r = 1.02 + Math.pow(u, 1.28) * (maxR - 1.02);
      const colat = colat0 + flare * Math.pow(u, 0.72);
      const sc = Math.sin(colat);
      pts.push([r * sc * Math.cos(az), hemi * r * Math.cos(colat), r * sc * Math.sin(az)]);
    }
    pushSegs(pts, segs, seed, hemi, 2.0);
  }

  const arcadeGeo = new THREE.BufferGeometry();
  arcadeGeo.setAttribute("position", new THREE.Float32BufferAttribute(coronalLoopPos, 3));
  arcadeGeo.setAttribute("aMeta", new THREE.Float32BufferAttribute(coronalLoopMeta, 4));
  const arcadeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uMagFade,
      uStorm: uStormGlobal,
      uNorthCol: uMagNorthCol,
      uSouthCol: uMagSouthCol,
      uEuvHot: uWindColHot,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aMeta; // (u, seed, polarity, kind)
      uniform float uTime;
      uniform float uStorm;
      varying float vAlpha;
      varying float vPol;
      varying float vPulse;
      varying float vKind;
      varying float vU;
      void main() {
        vec3 p = position;
        float storm = clamp(uStorm, 0.0, 2.0);
        float kind = aMeta.w;
        vKind = kind;
        vU = aMeta.x;
        vPol = aMeta.z;

        // Live magnetic loop breathing & reconnection whip on helmet streamers
        float archWeight = sin(aMeta.x * 3.14159);
        float breathe = 1.0 + sin(uTime * (kind > 0.5 ? 0.9 : 1.55) + aMeta.y) * (kind > 0.5 ? 0.055 : 0.035) + storm * 0.24 * archWeight;
        p *= mix(1.0, breathe, kind > 1.5 ? aMeta.x * 0.5 : archWeight);

        // Hot plasma packets streaming continuously along the field loops
        float speed = kind > 1.5 ? 0.34 : (kind > 0.5 ? 0.22 : 0.42);
        float flow = fract(aMeta.x * (kind > 1.5 ? 1.0 : aMeta.z) - uTime * (speed + storm * 0.85) + fract(aMeta.y * 0.31));
        vPulse = pow(clamp(1.0 - abs(flow - 0.5) * 4.2, 0.0, 1.0), 2.3);

        if (kind > 1.5) {
          // Polar coronal-hole plume fade: crisp at polar limb, whisper-soft outward
          float pf = smoothstep(0.0, 0.14, aMeta.x) * (1.0 - smoothstep(0.32, 1.0, aMeta.x));
          vAlpha = clamp((0.18 + vPulse * 0.34) * pf * (1.0 + storm * 0.45), 0.0, 0.65);
        } else if (kind > 0.5) {
          // Helmet streamer: bright pinched cusp near apex
          float sf = smoothstep(0.0, 0.12, aMeta.x) * smoothstep(1.0, 0.88, aMeta.x);
          float cusp = 0.72 + 0.55 * pow(archWeight, 2.2);
          vAlpha = clamp((0.24 + vPulse * 0.52) * sf * cusp * (1.0 + storm * 0.65), 0.0, 0.88);
        } else {
          // Active-region coronal loops: dense blazing EUV glow
          float footFade = smoothstep(0.0, 0.12, aMeta.x) * smoothstep(1.0, 0.88, aMeta.x);
          vAlpha = clamp((0.22 + vPulse * 0.56) * footFade * (1.0 + storm * 0.70), 0.0, 0.86);
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uMagFade;
      uniform vec3 uNorthCol;
      uniform vec3 uSouthCol;
      uniform vec3 uEuvHot;
      varying float vAlpha;
      varying float vPol;
      varying float vPulse;
      varying float vKind;
      varying float vU;
      void main() {
        float a = vAlpha * clamp(uMagFade, 0.0, 1.0);
        if (a < 0.005) discard;
        vec3 polCol = mix(uSouthCol, uNorthCol, step(0.0, vPol));
        vec3 col;
        if (vKind > 1.5) {
          // Polar coronal-hole plumes keep clean spectral polarity tint
          col = mix(polCol, vec3(0.92, 0.96, 1.0), vPulse * 0.42);
        } else if (vKind > 0.5) {
          // Helmet streamers glow pale ivory/gold at the base, shifting to polarity tint at cusp
          col = mix(uEuvHot, polCol, smoothstep(0.18, 0.55, sin(vU * 3.14159)));
          col = mix(col, vec3(1.0, 0.97, 0.90), vPulse * 0.52);
        } else {
          // Closed active-region loops: unmistakable blazing coronal EUV amber-gold-white
          col = mix(uEuvHot, polCol, 0.28 + 0.24 * step(0.0, vPol));
          col = mix(col, vec3(1.0, 0.96, 0.86), vPulse * 0.58);
        }
        gl_FragColor = vec4(col * a * 1.48, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const arcadeLines = new THREE.LineSegments(arcadeGeo, arcadeMat);
  arcadeLines.frustumCulled = false;
  const arcadeGroup = new THREE.Group();
  arcadeGroup.add(arcadeLines);
  starMagTiltGroup.add(arcadeGroup);

  // (b) Realistic Parker Spiral Field Lines (riding the equatorial ballerina skirt + gentle near-straight polar open lines!)
  const spiralPos = [];
  const spiralParam = []; // (uNorm [0..1], az0, lat0, polarity [+1 N / -1 S])
  const spiralSeed = [];
  const SPIRAL_SPECS = [
    { latDeg: 0, count: 12, polar: false },    // Equatorial Parker spirals locked to current sheet sectors
    { latDeg: 20, count: 6, polar: false },    // Mid-lat northern open flux
    { latDeg: -20, count: 6, polar: false },   // Mid-lat southern open flux
    { latDeg: 62, count: 5, polar: true },     // Near-straight northern polar coronal-hole flux
    { latDeg: -62, count: 5, polar: true },    // Near-straight southern polar coronal-hole flux
  ];
  const SPIRAL_SEGS = 96;
  for (let lIdx = 0; lIdx < SPIRAL_SPECS.length; lIdx++) {
    const spec = SPIRAL_SPECS[lIdx];
    const latRad = (spec.latDeg * Math.PI) / 180;
    const azOffset = (lIdx * 0.26) % (Math.PI * 2);
    for (let i = 0; i < spec.count; i++) {
      const az0 = azOffset + (i / spec.count) * Math.PI * 2;
      // Alternating magnetic sectors on the equator (+B outward cyan / -B inward amber)
      const pol = spec.latDeg === 0
        ? (Math.sin(az0) >= 0 ? 1.0 : -1.0)
        : (spec.latDeg > 0 ? 1.0 : -1.0);
      const seed = magRng() * 100.0;
      for (let s = 0; s < SPIRAL_SEGS; s++) {
        const u0 = s / SPIRAL_SEGS;
        const u1 = (s + 1) / SPIRAL_SEGS;
        spiralPos.push(0, 0, 0, 0, 0, 0);
        spiralParam.push(u0, az0, latRad, pol);
        spiralParam.push(u1, az0, latRad, pol);
        spiralSeed.push(seed, seed);
      }
    }
  }
  const spiralGeo = new THREE.BufferGeometry();
  spiralGeo.setAttribute("position", new THREE.Float32BufferAttribute(spiralPos, 3));
  spiralGeo.setAttribute("aParam", new THREE.Float32BufferAttribute(spiralParam, 4));
  spiralGeo.setAttribute("aSeed", new THREE.Float32BufferAttribute(spiralSeed, 1));

  const spiralMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uMagFade,
      uMagReveal,
      uStarRot,
      uTwist,
      uStorm: uStormGlobal,
      uDipoleTilt,
      uStarInner,
      uNorthCol: uMagNorthCol,
      uSouthCol: uMagSouthCol,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aParam; // (u, az0, lat0, polarity)
      attribute float aSeed;
      uniform float uTime;
      uniform float uMagFade;
      uniform float uMagReveal;
      uniform float uStarRot;
      uniform float uTwist;
      uniform float uStorm;
      uniform float uDipoleTilt;
      varying float vAlpha;
      varying float vPol;
      varying float vPulse;

      void main() {
        float u = aParam.x;
        float az0 = aParam.y;
        float lat0 = aParam.z;
        float pol = aParam.w;
        float storm = clamp(uStorm, 0.0, 2.0);
        float absLat = abs(lat0);
        float isPolar = smoothstep(0.65, 1.0, absLat);

        // Log-spaced radius from corona out across the planetary system (shorter for polar open lines!)
        float rMax = mix(1.0, 0.34, isPolar);
        float r = 0.014 * pow(max(12.0, rMax / 0.014), u);

        // Physical Parker spiral pitch: tan(psi) = Omega * r * cos(lat) / v_w(lat)
        // Fast polar wind stays nearly radial/straight; slow equatorial wind forms tight Archimedean spiral!
        float cosLat = cos(lat0);
        float windSpeedRatio = mix(1.0, 1.9, smoothstep(0.35, 0.95, absLat));
        float twistRate = uTwist * 11.5 * (cosLat * cosLat) / windSpeedRatio;
        float phi = az0 - twistRate * r + uStarRot;

        // Equatorial lines ride directly on the undulating ballerina-skirt neutral current sheet!
        float sheetPhase = phi + uTwist * 11.5 * r - uStarRot;
        float sheetWave = sin(sheetPhase) + 0.32 * sin(sheetPhase * 2.0 + 0.7);
        float sheetWeight = 1.0 - smoothstep(0.0, 0.45, absLat);
        float wave = sin(r * 18.0 - uTime * (1.8 + storm * 2.8) + aSeed) * (0.008 + storm * 0.022) * smoothstep(0.04, 0.45, r);
        float yLat = sin(lat0 + wave) * (1.0 - sheetWeight) + sin(clamp(uDipoleTilt, 0.16, 0.42)) * sheetWave * sheetWeight;
        float rHoriz = r * sqrt(max(0.01, 1.0 - yLat * yLat));
        vec3 p = vec3(rHoriz * cos(phi), r * yLat, rHoriz * sin(phi));

        float pulsePos = fract(u * 1.6 - uTime * (0.28 + storm * 0.45) + fract(aSeed * 0.17));
        vPulse = pow(clamp(1.0 - abs(pulsePos - 0.5) * 4.5, 0.0, 1.0), 2.4);

        float revealFront = pow(clamp(uMagReveal, 0.0, 1.0), 1.35) * 1.15;
        float revealMask = 1.0 - smoothstep(revealFront * 0.55, revealFront, r);

        float innerFade = smoothstep(0.0, 0.08, u);
        float outerFade = 1.0 - smoothstep(mix(0.62, 0.46, isPolar), 1.0, u);
        float lineBase = mix(0.15, 0.12, isPolar);
        vPol = pol;
        vAlpha = clamp((lineBase + vPulse * 0.28) * innerFade * outerFade * revealMask * (1.0 + storm * 0.55), 0.0, 0.54);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uMagFade;
      uniform vec3 uNorthCol;
      uniform vec3 uSouthCol;
      varying float vAlpha;
      varying float vPol;
      varying float vPulse;
      void main() {
        float a = vAlpha * clamp(uMagFade, 0.0, 1.0);
        if (a < 0.006) discard;
        vec3 col = mix(uSouthCol, uNorthCol, step(0.0, vPol));
        col = mix(col, vec3(0.96, 0.98, 1.0), vPulse * 0.40);
        gl_FragColor = vec4(col * a * 1.25, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const spiralLines = new THREE.LineSegments(spiralGeo, spiralMat);
  spiralLines.frustumCulled = false;
  starMagTiltGroup.add(spiralLines);

  // (c) Spinning Undulating Heliospheric / Astrospheric Current Sheet ("Ballerina Skirt")
  // High-res translucent pleated spiral wave surface matching Wilcox Solar Observatory / NASA visualizations!
  const csRadSegs = 96;
  const csAzSegs = 160;
  const csPos = [];
  const csUv = [];
  const csIdx = [];
  for (let ir = 0; ir <= csRadSegs; ir++) {
    const vr = ir / csRadSegs;
    for (let ia = 0; ia <= csAzSegs; ia++) {
      const va = ia / csAzSegs;
      csPos.push(0, 0, 0);
      csUv.push(va, vr);
    }
  }
  const csRow = csAzSegs + 1;
  for (let ir = 0; ir < csRadSegs; ir++) {
    for (let ia = 0; ia < csAzSegs; ia++) {
      const a = ir * csRow + ia;
      const b = a + 1;
      const c = a + csRow;
      const d = c + 1;
      csIdx.push(a, c, b, b, c, d);
    }
  }
  const csGeo = new THREE.BufferGeometry();
  csGeo.setAttribute("position", new THREE.Float32BufferAttribute(csPos, 3));
  csGeo.setAttribute("uv", new THREE.Float32BufferAttribute(csUv, 2));
  csGeo.setIndex(csIdx);

  const csMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uMagFade,
      uMagReveal,
      uStarRot,
      uTwist,
      uDipoleTilt,
      uMagArchetype,
      uStorm: uStormGlobal,
      uNorthCol: uMagNorthCol,
      uSouthCol: uMagSouthCol,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uTime;
      uniform float uStarRot;
      uniform float uTwist;
      uniform float uDipoleTilt;
      uniform float uMagArchetype;
      uniform float uStorm;
      varying vec2 vUv;
      varying float vPhase;
      varying float vCrest;
      varying float vR;
      void main() {
        vUv = uv;
        float az = uv.x * 6.2831853;
        float r = 0.015 * pow(64.0, uv.y);
        float twist = uTwist * 11.5;
        float phase = az + twist * r - uStarRot;
        // Archetype-specific neutral sheet wave: solar 2/4-sector pleats, flat hot-star disk, wild M-dwarf warp
        float harm2 = uMagArchetype > 1.5 && uMagArchetype < 2.5 ? 0.58 : uMagArchetype > 0.5 && uMagArchetype < 1.5 ? 0.14 : 0.30;
        float ripple = sin(phase) + harm2 * sin(phase * 2.0 + 0.65);
        float storm = clamp(uStorm, 0.0, 2.0);
        float tiltSin = uMagArchetype > 0.5 && uMagArchetype < 1.5
          ? 0.08
          : uMagArchetype > 1.5 && uMagArchetype < 2.5
            ? 0.48
            : sin(clamp(uDipoleTilt, 0.18, 0.38));
        float y = r * tiltSin * ripple * (0.94 + 0.10 * sin(r * 10.0 - uTime * (1.1 + storm * 2.0)));
        float x = r * cos(az);
        float z = r * sin(az);
        vPhase = ripple;
        vCrest = abs(ripple);
        vR = r;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(x, y, z, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime;
      uniform float uMagFade;
      uniform float uMagReveal;
      uniform float uTwist;
      uniform float uStarRot;
      uniform float uStorm;
      uniform vec3 uNorthCol;
      uniform vec3 uSouthCol;
      varying vec2 vUv;
      varying float vPhase;
      varying float vCrest;
      varying float vR;
      void main() {
        float fade = clamp(uMagFade, 0.0, 1.0);
        if (fade < 0.004) discard;
        float revealFront = pow(clamp(uMagReveal, 0.0, 1.0), 1.35) * 1.15;
        float revealMask = 1.0 - smoothstep(revealFront * 0.55, revealFront, vR);
        float rFade = smoothstep(0.02, 0.16, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float storm = clamp(uStorm, 0.0, 2.0);
        float az = vUv.x * 6.2831853;

        // Whisper-thin, silky, grid-free plasma current sheet (zero graph-paper lines, zero muddy hurricane!)
        float streamWave = 0.74 + 0.26 * sin((az + uTwist * 11.5 * vR - uStarRot) * 2.0 + vUv.y * 5.0 - uTime * 0.28);
        float neutralSeam = 1.0 - smoothstep(0.0, 0.075, abs(vPhase));
        float crestSilky = pow(clamp(vCrest / 1.32, 0.0, 1.0), 1.45);
        float sheetBody = (0.028 + crestSilky * 0.042) * streamWave;
        float seamHighlight = neutralSeam * 0.068;

        float a = clamp(rFade * revealMask * (sheetBody + seamHighlight) * (1.0 + storm * 0.55) * fade, 0.0, 0.18);
        if (a < 0.002) discard;
        vec3 baseCol = mix(uSouthCol, uNorthCol, smoothstep(-0.30, 0.30, vPhase));
        vec3 col = mix(baseCol, vec3(0.92, 0.96, 1.0), neutralSeam * 0.45 + crestSilky * 0.10);
        gl_FragColor = vec4(col * a * 1.32, a);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const csMesh = new THREE.Mesh(csGeo, csMat);
  csMesh.frustumCulled = false;
  starMagTiltGroup.add(csMesh);

  // --- 5. LOCAL LIGHT-SPEED RADIATION & INTERSTELLAR COSMIC-RAY STREAKS AROUND CAMERA ---
  const localCount = 480;
  const lRng = makeRng(99173);
  const lPos = new Float32Array(localCount * 2 * 3);
  const lSeeds = new Float32Array(localCount * 2 * 4);
  const lDirs = new Float32Array(localCount * 2 * 3);
  const lEnd = new Float32Array(localCount * 2);
  for (let i = 0; i < localCount; i++) {
    const x = (lRng() - 0.5) * 2.0;
    const y = (lRng() - 0.5) * 2.0;
    const z = (lRng() - 0.5) * 2.0;
    const k = lRng();
    const th = lRng() * Math.PI * 2;
    const cz = lRng() * 2 - 1;
    const cs = Math.sqrt(Math.max(0, 1 - cz * cz));
    const dx = cs * Math.cos(th), dy = cz, dz = cs * Math.sin(th);
    for (let e = 0; e < 2; e++) {
      const idx = i * 2 + e;
      lSeeds[idx * 4 + 0] = x;
      lSeeds[idx * 4 + 1] = y;
      lSeeds[idx * 4 + 2] = z;
      lSeeds[idx * 4 + 3] = k;
      lDirs[idx * 3 + 0] = dx;
      lDirs[idx * 3 + 1] = dy;
      lDirs[idx * 3 + 2] = dz;
      lEnd[idx] = e;
    }
  }
  const localGeo = new THREE.BufferGeometry();
  localGeo.setAttribute("position", new THREE.BufferAttribute(lPos, 3));
  localGeo.setAttribute("aSeed", new THREE.BufferAttribute(lSeeds, 4));
  localGeo.setAttribute("aIsoDir", new THREE.BufferAttribute(lDirs, 3));
  localGeo.setAttribute("aEnd", new THREE.BufferAttribute(lEnd, 1));
  const localMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uWindDirWorld: { value: new THREE.Vector3(1, 0, 0) },
      uWindIntensity: { value: 0.0 },
      uStormIntensity: { value: 0.0 },
      uGcrIntensity: { value: 0.0 },
      uBeltIntensity: { value: 0.0 },
      uColMid: uWindColMid,
      uColOuter: uWindColOuter,
    },
    vertexShader: `
      attribute vec4 aSeed;
      attribute vec3 aIsoDir;
      attribute float aEnd;
      uniform float uTime;
      uniform vec3 uWindDirWorld;
      uniform float uWindIntensity;
      uniform float uStormIntensity;
      uniform float uGcrIntensity;
      uniform float uBeltIntensity;
      varying float vKind;
      varying float vAlpha;
      void main() {
        bool isCosmic = aSeed.w > 0.72;
        vKind = isCosmic ? 1.0 : 0.0;
        float boxR = 14.0;
        vec3 base = aSeed.xyz * boxR;
        vec3 flowDir = isCosmic ? normalize(aIsoDir) : normalize(uWindDirWorld);
        float speed = isCosmic
          ? 24.0 + fract(aSeed.w * 31.3) * 26.0
          : (16.0 + fract(aSeed.w * 19.7) * 18.0) * (1.0 + uStormIntensity * 2.2 + uBeltIntensity * 1.2);
        float len = isCosmic
          ? 1.4 + fract(aSeed.w * 17.9) * 1.8
          : (1.1 + fract(aSeed.w * 11.3) * 1.9) * (1.0 + uStormIntensity * 1.4);
        float vis = isCosmic
          ? clamp(uGcrIntensity * 1.1 + uStormIntensity * 0.45, 0.0, 1.2)
          : clamp(uWindIntensity * 0.65 + uStormIntensity * 1.1 + uBeltIntensity * 0.6, 0.0, 1.2);

        vec3 head = mod(base + flowDir * (uTime * speed) + vec3(boxR), vec3(boxR * 2.0)) - vec3(boxR);
        vec3 p = head - flowDir * (len * (1.0 - aEnd));
        float edgeFade = 1.0 - smoothstep(boxR * 0.35, boxR, length(head));
        vAlpha = edgeFade * vis * mix(0.0, isCosmic ? 0.56 : 0.50, pow(aEnd, 1.5));
        gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uStormIntensity;
      uniform float uBeltIntensity;
      uniform vec3 uColMid;
      uniform vec3 uColOuter;
      varying float vKind;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.008) discard;
        vec3 windCol = mix(uColMid, uColOuter, clamp(uStormIntensity, 0.0, 1.0));
        windCol = mix(windCol, vec3(0.32, 0.86, 1.0), clamp(uBeltIntensity * 0.6, 0.0, 0.6));
        vec3 cosmicCol = vec3(0.76, 0.74, 1.0);
        vec3 col = mix(windCol, cosmicCol, vKind);
        gl_FragColor = vec4(col * vAlpha * 1.38, vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const localStreaks = new THREE.LineSegments(localGeo, localMat);
  localStreaks.frustumCulled = false;
  localStreaks.renderOrder = 994;
  rootGroup.add(localStreaks);

  // --- 6. APERIODIC SPACECRAFT CCD SENSOR PROTON & COSMIC-RAY HITS ---
  const sensorMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uDoseNorm: { value: 0.0 },
      uStormNorm: { value: 0.0 },
      uGcrNorm: { value: 0.0 },
      uAspect: { value: window.innerWidth / Math.max(1, window.innerHeight) },
      uColMid: uWindColMid,
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform float uTime;
      uniform float uDoseNorm;
      uniform float uStormNorm;
      uniform float uGcrNorm;
      uniform float uAspect;
      uniform vec3 uColMid;
      float hash21(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      void main() {
        if (uDoseNorm < 0.008) discard;
        float frame = floor(uTime * 18.0);
        vec2 fOff = vec2(fract(frame * 0.7548776) * 517.3, fract(frame * 0.5698402) * 389.7);
        vec2 grid = vec2(145.0 * uAspect, 145.0);
        vec2 cell = floor(vUv * grid);
        vec2 f = fract(vUv * grid) - 0.5;
        vec2 j = vec2(hash21(cell + fOff + 19.1), hash21(cell + fOff + 73.7)) - 0.5;
        float rnd = hash21(cell + fOff);
        float prob = clamp(0.0003 + uDoseNorm * 0.0038 + uStormNorm * 0.0072, 0.0, 0.015);
        float dotHit = step(1.0 - prob, rnd) * exp(-dot(f - j * 0.65, f - j * 0.65) * 34.0);
        vec2 sGrid = vec2(58.0 * uAspect, 58.0);
        vec2 sCell = floor(vUv * sGrid);
        vec2 sf = fract(vUv * sGrid) - 0.5;
        vec2 sj = vec2(hash21(sCell + fOff + 41.3), hash21(sCell + fOff + 97.9)) - 0.5;
        float sRnd = hash21(sCell + fOff + 113.5);
        float sProb = clamp(0.00035 + uGcrNorm * 0.0038 + uStormNorm * 0.0055, 0.0, 0.011);
        float streak = 0.0;
        if (sRnd > 1.0 - sProb) {
          float ang = hash21(sCell + fOff + 5.1) * 6.28318;
          vec2 dir = vec2(cos(ang), sin(ang));
          vec2 rel = sf - sj * 0.45;
          streak = (1.0 - smoothstep(0.012, 0.065, abs(dot(rel, vec2(-dir.y, dir.x))))) * (1.0 - smoothstep(0.04, 0.40, abs(dot(rel, dir))));
        }
        float total = dotHit * 0.78 + streak * 1.05;
        if (total < 0.03) discard;
        vec3 col = mix(vec3(0.84, 0.93, 1.0), uColMid, uStormNorm * 0.72);
        col = mix(col, vec3(0.76, 0.74, 1.0), uGcrNorm * 0.68);
        float a = clamp(total * (0.28 + uDoseNorm * 0.42), 0.0, 0.68);
        gl_FragColor = vec4(col * a * 1.38, a);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });
  const sensorQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sensorMat);
  sensorQuad.frustumCulled = false;
  sensorQuad.renderOrder = 998;
  sensorQuad.visible = false;
  camera.add(sensorQuad);

  // --- 7. UNIQUE PER-ERUPTION CME LAUNCHER & PHYSICAL STORM SAMPLER ---
  function triggerSolarStorm(targetPosKm = null, classLabel = null) {
    const arch = STORM_ARCHETYPES[Math.floor(Math.random() * STORM_ARCHETYPES.length)];
    const hPos = currentProfile.posKm || [0, 0, 0];
    let dir = new THREE.Vector3(1, 0, 0);
    if (targetPosKm) {
      const dx = targetPosKm[0] - hPos[0];
      const dy = targetPosKm[1] - hPos[1];
      const dz = targetPosKm[2] - hPos[2];
      if (Math.hypot(dx, dy, dz) > AU_KM * 0.02) {
        dir.set(dx, dy, dz).normalize();
        dir.x += (Math.random() - 0.5) * 0.22;
        dir.y += (Math.random() - 0.5) * 0.16;
        dir.z += (Math.random() - 0.5) * 0.22;
        dir.normalize();
      } else {
        const a = Math.random() * Math.PI * 2;
        dir.set(Math.cos(a), (Math.random() - 0.5) * 0.34, Math.sin(a)).normalize();
      }
    } else {
      const a = Math.random() * Math.PI * 2;
      dir.set(Math.cos(a), (Math.random() - 0.5) * 0.34, Math.sin(a)).normalize();
    }
    const strength = 0.72 + Math.random() * 0.62;
    const speedKmS = Math.round((arch.speedMin + Math.random() * (arch.speedMax - arch.speedMin)) * currentProfile.stormSpeedMult);
    const isX = speedKmS > 1150 || arch.id === "double-lobed";
    const xClass = classLabel || (isX ? `X${(1.2 + Math.random() * 11.4).toFixed(1)}` : `M${(2.4 + Math.random() * 7.2).toFixed(1)}`);
    const cme = {
      id: ++cmeSeq,
      hostId: currentProfile.id,
      seed: (Math.floor(Math.random() * 0x7fffffff) ^ (cmeSeq * 2654435761)) >>> 0,
      label: xClass,
      archetype: arch.id,
      archetypeTag: arch.tag,
      lobes: arch.lobes,
      speedKmS,
      dir,
      halfAngle: arch.halfMin + Math.random() * (arch.halfMax - arch.halfMin),
      rough: clamp(arch.rough + (Math.random() - 0.5) * 0.28, 0.32, 1.2),
      twist: arch.twistBase * (Math.random() < 0.5 ? 1 : -1) * (0.7 + Math.random() * 0.65),
      rNorm: 0.03,
      rAu: currentProfile.windOuterAu * 0.03,
      maxAu: currentProfile.windOuterAu * (0.85 + Math.random() * 0.35),
      age: 0,
      duration: clamp(26.0 - (speedKmS / Math.max(0.2, currentProfile.stormSpeedMult) - 680) / 280.0, 15.0, 28.0),
      strength,
      radioTriggered: false,
    };
    activeCmes.push(cme);
    if (activeCmes.length > 3) activeCmes.shift();
    return cme;
  }

  function sampleStormAtKm(posKm) {
    const hPos = currentProfile.posKm || [0, 0, 0];
    const rx = posKm[0] - hPos[0];
    const ry = posKm[1] - hPos[1];
    const rz = posKm[2] - hPos[2];
    const rAu = Math.hypot(rx, ry, rz) / AU_KM;
    if (rAu < currentProfile.rStarAu * 0.5 || rAu > currentProfile.heliopauseAu * 1.1 || !activeCmes.length) return 0.0;
    const inv = 1 / Math.max(1e-6, rAu * AU_KM);
    const ux = rx * inv, uy = ry * inv, uz = rz * inv;
    let total = 0;
    for (let i = 0; i < activeCmes.length; i++) {
      const c = activeCmes[i];
      const angCos = ux * c.dir.x + uy * c.dir.y + uz * c.dir.z;
      const minCos = Math.cos(c.halfAngle);
      if (angCos < minCos - 0.14) continue;
      const cone = smoothstepJS(minCos - 0.14, minCos + 0.22, angCos);
      const thicknessAu = Math.max(0.08, c.rAu * 0.28);
      const dr = rAu - c.rAu;
      const radial = dr >= 0 ? Math.exp(-Math.pow(dr / (thicknessAu * 0.48), 2.0)) : Math.exp(-Math.pow(dr / (thicknessAu * 1.65), 2.0));
      const life = 1.0 - smoothstepJS(0.62, 1.0, c.age / c.duration);
      total += cone * radial * life * c.strength * (1.0 / (0.65 + Math.pow(rAu, 0.35)));
    }
    return Math.min(2.2, total);
  }

  let latestTelemetry = {
    enabled: false,
    magEnabled: false,
    chaosVisualsOn: true,
    hostName: "Sun (Sol)",
    windLabel: "Solar wind",
    regime: "Heliosphere",
    windSpeedKmS: 420,
    protonDensityCm3: 7.0,
    doseMSvHr: 0.08,
    doseLevel: "Quiet",
    gcrFluxNorm: 0.15,
    windIntensity: 0.0,
    stormIntensity: 0.0,
    beltIntensity: 0.0,
    activeStormLabel: null,
    activeStormAu: 0,
    shakeAmt: 0,
    newRadioBurst: null,
  };

  function update(dt, camWorldKm, hostStar, anchorPosKm, camOffsetKm, kmPerUnit, bodies) {
    const safeDt = Math.min(0.1, Math.max(0, dt || 0));

    // Switch active host star profile cleanly whenever camera moves to another star!
    const nextKey = hostStar?.id || "sun";
    if (nextKey !== activeHostKey) {
      activeHostKey = nextKey;
      currentProfile = deriveStarProfile(hostStar, THREE);
      activeCmes.length = 0;
      nextAutoCmeSec = currentProfile.autoStormInterval;
      // Reset reveal softly when entering a new star system so wind/field sweep outward from it
      windReveal = enabled ? 0.15 : 0.0;
      magReveal = magEnabled ? 0.15 : 0.0;
    } else if (hostStar?.posKm) {
      currentProfile.posKm = hostStar.posKm;
    }

    // Smoothly interpolate star spectral colors & parameters
    const pEase = 1 - Math.exp(-safeDt * 4.5);
    uWindColOuter.value.lerp(currentProfile.colOuter, pEase);
    uWindColMid.value.lerp(currentProfile.colMid, pEase);
    uWindColHot.value.lerp(currentProfile.colHot, pEase);
    uMagNorthCol.value.lerp(currentProfile.northCol, pEase);
    uMagSouthCol.value.lerp(currentProfile.southCol, pEase);
    uWindRate.value += (currentProfile.windRate - uWindRate.value) * pEase;
    uTwist.value += (currentProfile.twistFactor - uTwist.value) * pEase;
    uDipoleTilt.value += (currentProfile.dipoleTiltRad - uDipoleTilt.value) * pEase;
    uMagArchetype.value = currentProfile.magArchetype || 0;
    const targetInnerNorm = clamp(currentProfile.rStarAu / currentProfile.windOuterAu, 0.0005, 0.12);
    uStarInner.value += (targetInnerNorm - uStarInner.value) * pEase;

    // Spin the stellar magnetic field continuously!
    starRot += safeDt * currentProfile.spinRadPerSec * (1.0 + uStormGlobal.value * 0.45);
    uStarRot.value = starRot;

    // Smooth, unhurried Solar/Stellar Wind transition (opacity + outward surge!)
    const targetOn = enabled ? 1.0 : 0.0;
    const windEaseRate = enabled ? 2.4 : 3.2;
    uWeatherOn.value += (targetOn - uWeatherOn.value) * (1 - Math.exp(-safeDt * windEaseRate));
    if (Math.abs(uWeatherOn.value - targetOn) < 0.002) uWeatherOn.value = targetOn;

    if (enabled) {
      windReveal = Math.min(1.0, windReveal + safeDt * 0.72);
    } else {
      windReveal = Math.max(0.0, windReveal - safeDt * 1.1);
    }
    uWindReveal.value = windReveal;

    // Smooth decoupled Stellar Magnetic Field transition (opacity + outward bloom!)
    const targetMag = magEnabled ? 1.0 : 0.0;
    const magEaseRate = magEnabled ? 2.6 : 3.4;
    magFade += (targetMag - magFade) * (1 - Math.exp(-safeDt * magEaseRate));
    if (Math.abs(magFade - targetMag) < 0.002) magFade = targetMag;
    uMagFade.value = magFade;

    if (magEnabled) {
      magReveal = Math.min(1.0, magReveal + safeDt * 0.68);
    } else {
      magReveal = Math.max(0.0, magReveal - safeDt * 1.15);
    }
    uMagReveal.value = magReveal;

    // Advance active CMEs
    let peakGlobalStorm = 0;
    let leadCme = null;
    let newRadioBurst = null;
    for (let i = activeCmes.length - 1; i >= 0; i--) {
      const c = activeCmes[i];
      if (!c.radioTriggered) {
        c.radioTriggered = true;
        newRadioBurst = { id: c.id, seed: c.seed, label: c.label, archetype: c.archetype, speedKmS: c.speedKmS, strength: c.strength, rough: c.rough, twist: c.twist, lobes: c.lobes };
      }
      c.age += safeDt;
      const frac = Math.min(1, c.age / c.duration);
      c.rAu = currentProfile.rStarAu * 1.2 + Math.pow(frac, 1.48) * c.maxAu;
      c.rNorm = clamp(c.rAu / currentProfile.windOuterAu, 0.01, 2.5);
      const eff = c.strength * (1.0 - smoothstepJS(0.55, 1.0, frac));
      if (eff > peakGlobalStorm) { peakGlobalStorm = eff; leadCme = c; }
      if (c.age >= c.duration) activeCmes.splice(i, 1);
    }

    if (enabled) {
      nextAutoCmeSec -= safeDt;
      if (nextAutoCmeSec <= 0 && activeCmes.length === 0) {
        triggerSolarStorm(camWorldKm);
        nextAutoCmeSec = currentProfile.autoStormInterval + Math.random() * 18.0;
      }
    }
    uStormGlobal.value += (peakGlobalStorm - uStormGlobal.value) * (1 - Math.exp(-safeDt * 4.5));

    const hostPosKm = currentProfile.posKm || [0, 0, 0];
    const hx = camWorldKm[0] - hostPosKm[0];
    const hy = camWorldKm[1] - hostPosKm[1];
    const hz = camWorldKm[2] - hostPosKm[2];
    const camHostKm = Math.hypot(hx, hy, hz);
    const camAu = camHostKm / AU_KM;
    const camLat = Math.asin(clamp(hy / Math.max(1, camHostKm), -1, 1));

    const hostRender = new THREE.Vector3();
    projectToRender(hostPosKm, anchorPosKm, camOffsetKm, kmPerUnit, hostRender);

    // Position & scale Stellar Wind group around host star
    const windVis = uWeatherOn.value > 0.004 && camAu < currentProfile.heliopauseAu * 3.5;
    rootGroup.visible = uWeatherOn.value > 0.004;
    helioGroup.visible = windVis;
    if (windVis) {
      helioGroup.position.copy(hostRender);
      const outerRender = (currentProfile.windOuterAu * AU_KM) / Math.max(1e-6, kmPerUnit);
      helioGroup.scale.setScalar(outerRender);
      flareMesh.scale.setScalar(clamp(targetInnerNorm * 3.4, 0.03, 0.25));

      for (let i = 0; i < cmePool.length; i++) {
        const slot = cmePool[i];
        const c = activeCmes[i];
        if (c) {
          slot.group.visible = true;
          slot.group.scale.setScalar(c.rNorm);
          const ageNorm = c.age / c.duration;
          for (const m of slot.layers) {
            m.material.uniforms.uAgeNorm.value = ageNorm;
            m.material.uniforms.uStrength.value = c.strength;
            m.material.uniforms.uDir.value.copy(c.dir);
            m.material.uniforms.uHalfAngle.value = c.halfAngle;
            m.material.uniforms.uRough.value = c.rough;
          }
        } else {
          slot.group.visible = false;
        }
      }
    }

    // Position & scale HUGE Spinning Stellar Magnetic Field around host star (independent!)
    const magVis = magFade > 0.004 && camAu < currentProfile.heliopauseAu * 4.0;
    starMagRoot.visible = magVis;
    if (magVis) {
      starMagRoot.position.copy(hostRender);
      const fieldOuterRender = (currentProfile.fieldOuterAu * AU_KM) / Math.max(1e-6, kmPerUnit);
      starMagRoot.scale.setScalar(fieldOuterRender);
      // Tilt magnetic dipole frame smoothly by star's obliquity
      starMagTiltGroup.rotation.z = currentProfile.dipoleTiltRad * 0.55;
      // Scale coronal closed arcade loops directly to the host star's physical radius!
      const starInnerRenderNorm = (currentProfile.rStarAu / currentProfile.fieldOuterAu);
      arcadeGroup.scale.setScalar(starInnerRenderNorm);
      arcadeGroup.rotation.y = starRot;
    }

    // Planetary shielding & Van Allen belts (active around Solar System planets when near Sol)
    let beltIntensity = 0, beltBodyName = "", planetShielding = 1.0;
    if (currentProfile.isSun && bodies && bodies.length) {
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (!b.cfg?.atmo?.magR || !b.posKm) continue;
        const rP = Math.hypot(camWorldKm[0] - b.posKm[0], camWorldKm[1] - b.posKm[1], camWorldKm[2] - b.posKm[2]) / Math.max(1, b.radiusKm);
        const magR = b.cfg.atmo.magR;
        if (rP < magR * 1.15) {
          planetShielding = Math.min(planetShielding, smoothstepJS(magR * 0.4, magR * 1.05, rP));
          const beltPeak = b.id === "jupiter" ? 1.45 : b.id === "saturn" ? 0.65 : 0.55;
          const beltEnv = Math.exp(-Math.pow((rP - magR * 0.34) / (magR * 0.28), 2.0)) * beltPeak;
          if (beltEnv > beltIntensity) { beltIntensity = beltEnv; beltBodyName = b.cfg.name; }
        }
      }
    }

    const inInterstellar = camAu > currentProfile.heliopauseAu;
    const inHeliosheath = camAu > currentProfile.termShockAu && camAu <= currentProfile.heliopauseAu;
    const baseSpeed = currentProfile.eqSpeedKmS + (currentProfile.polSpeedKmS - currentProfile.eqSpeedKmS) * smoothstepJS(0.25, 0.88, Math.abs(camLat));
    const localStorm = sampleStormAtKm(camWorldKm);
    const windSpeedKmS = inInterstellar ? 26 : inHeliosheath ? baseSpeed * 0.32 : baseSpeed + localStorm * 1050 * currentProfile.stormSpeedMult;
    const normR = Math.max(0.05, camAu / Math.max(0.1, currentProfile.rStarAu * 215.0));
    const protonDensityCm3 = inInterstellar ? 0.12 : (currentProfile.baseDensity / Math.max(0.002, normR * normR)) * (1.0 + localStorm * 12.0) * (inHeliosheath ? 0.25 : 1.0);
    const gcrFluxNorm = inInterstellar ? 1.0 : inHeliosheath ? 0.45 + 0.50 * ((camAu - currentProfile.termShockAu) / Math.max(1, currentProfile.heliopauseAu - currentProfile.termShockAu)) : 0.12 + 0.30 * Math.pow(Math.min(1, camAu / Math.max(1, currentProfile.termShockAu)), 0.65);
    const doseMSvHr = (inInterstellar ? 0 : (currentProfile.baseDose / Math.max(0.008, normR * normR)) * (1.0 + localStorm * 180.0) * planetShielding) + gcrFluxNorm * 0.38 + beltIntensity * (beltBodyName === "Jupiter" ? 420.0 : 18.0);
    const windNorm = inInterstellar ? 0.0 : clamp((Math.log10(Math.max(1e-3, protonDensityCm3)) + 2.2) / 4.2, 0, 1) * planetShielding;
    const doseNorm = clamp((Math.log10(Math.max(0.01, doseMSvHr)) + 1.8) / 4.2, 0, 1);

    let regime = currentProfile.regimeName;
    if (inInterstellar) regime = "Interstellar";
    else if (inHeliosheath) regime = currentProfile.isSun ? "Heliosheath" : "Astrosheath";
    else if (beltIntensity > 0.28) regime = `${beltBodyName} belts`;
    else if (camAu < currentProfile.rStarAu * 48) regime = currentProfile.coronaName;

    let doseLevel = "Quiet";
    if (doseMSvHr > 80) doseLevel = "Extreme";
    else if (doseMSvHr > 12) doseLevel = "Severe";
    else if (doseMSvHr > 1.5) doseLevel = "Elevated";
    else if (inInterstellar) doseLevel = "Unshielded GCR";

    const chaosMult = chaosVisualsOn ? uWeatherOn.value : 0.0;
    if (camHostKm > 1) localMat.uniforms.uWindDirWorld.value.set(hx / camHostKm, hy / camHostKm, hz / camHostKm);
    localMat.uniforms.uWindIntensity.value = windNorm * chaosMult;
    localMat.uniforms.uStormIntensity.value = Math.min(1.5, localStorm) * chaosMult;
    localMat.uniforms.uGcrIntensity.value = gcrFluxNorm * chaosMult;
    localMat.uniforms.uBeltIntensity.value = beltIntensity * chaosMult;
    localStreaks.visible = chaosMult > 0.01;

    sensorMat.uniforms.uDoseNorm.value = doseNorm * chaosMult;
    sensorMat.uniforms.uStormNorm.value = Math.min(1.0, localStorm) * chaosMult;
    sensorMat.uniforms.uGcrNorm.value = gcrFluxNorm * chaosMult;
    sensorMat.uniforms.uAspect.value = window.innerWidth / Math.max(1, window.innerHeight);
    sensorQuad.visible = chaosMult > 0.01 && doseNorm > 0.01;

    const shakeAmt = chaosMult * (Math.min(1.0, localStorm) * 0.65 + (camAu < currentProfile.rStarAu * 30 ? 0.28 : 0));
    latestTelemetry = {
      enabled,
      magEnabled,
      chaosVisualsOn,
      hostName: hostStar?.name || "Sun (Sol)",
      windLabel: currentProfile.windName,
      regime,
      windSpeedKmS,
      protonDensityCm3,
      doseMSvHr,
      doseLevel,
      gcrFluxNorm,
      windIntensity: windNorm * (enabled ? 1 : 0),
      stormIntensity: Math.min(1.5, localStorm) * (enabled ? 1 : 0),
      beltIntensity: beltIntensity * (enabled ? 1 : 0),
      activeStormLabel: leadCme ? `${leadCme.label} ${leadCme.archetypeTag} · ${leadCme.rAu.toFixed(leadCme.rAu < 10 ? 2 : 1)} AU` : null,
      activeStormAu: leadCme ? leadCme.rAu : 0,
      shakeAmt,
      newRadioBurst: enabled ? newRadioBurst : null,
    };
    return latestTelemetry;
  }

  return {
    setEnabled: (on) => {
      const next = Boolean(on);
      if (next && !enabled) {
        windReveal = Math.max(windReveal, 0.04);
      } else if (!next && enabled) {
        activeCmes.length = 0;
      }
      enabled = next;
    },
    isEnabled: () => enabled,
    setMagEnabled: (on) => {
      const next = Boolean(on);
      if (next && !magEnabled) {
        magReveal = Math.max(magReveal, 0.04);
      }
      magEnabled = next;
    },
    isMagEnabled: () => magEnabled,
    setChaosVisuals: (on) => { chaosVisualsOn = Boolean(on); },
    isChaosVisualsOn: () => chaosVisualsOn,
    triggerSolarStorm,
    sampleStormAtKm,
    getTelemetry: () => latestTelemetry,
    update,
  };
}
