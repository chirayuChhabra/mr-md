// IAU-aligned Milky Way sky dome, 55,000-star GPU field, and Hero Living Convective
// Star Engine for the Sun, all 27 named Milky Way stars, binary companions,
// circumstellar debris disks, and exoplanets at true 1:1 physical scales.

import {
  AU_KM,
  J2000_JD,
  SUN_RADIUS_KM,
  createGalacticToEclipticQuaternion,
  kelvinToLinearRGB,
  projectToRender,
} from "./constants.js";
import { NAMED_STARS } from "./catalog.js";
import { PLANET_SPECTRAL_GLSL } from "./spectral.js";

const SKY_DOME_RADIUS = 1.4e9;
const STARFIELD_RADIUS = 1.25e9;
const STAR_COUNT = 55000;
const CORONA_SCALE_MULT = 11.0;

// Shared 3D value noise & domain-warped fBM (WebGL1 & WebGL2 safe).
const NOISE_3D_GLSL = `
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float vnoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    float nx00 = mix(n000, n100, u.x);
    float nx10 = mix(n010, n110, u.x);
    float nx01 = mix(n001, n101, u.x);
    float nx11 = mix(n011, n111, u.x);
    float nxy0 = mix(nx00, nx10, u.y);
    float nxy1 = mix(nx01, nx11, u.y);
    return mix(nxy0, nxy1, u.z);
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise3(p);
      p = p * 2.03 + vec3(17.1, 31.7, 13.3);
      a *= 0.5;
    }
    return v;
  }

  float fbm3Low(vec3 p) {
    float v = 0.0;
    float a = 0.54;
    for (int i = 0; i < 3; i++) {
      v += a * vnoise3(p);
      p = p * 2.07 + vec3(11.3, 23.7, 7.1);
      a *= 0.48;
    }
    return v;
  }

  vec3 dopplerTint(vec3 col, float doppler, float betaWeight) {
    vec3 blueShift = vec3(0.58, 0.80, 1.38);
    vec3 redShift = vec3(1.36, 0.46, 0.18);
    float shift = clamp((doppler - 1.0) * 1.15, -1.0, 1.0);
    vec3 tint = shift >= 0.0
      ? mix(vec3(1.0), blueShift, shift)
      : mix(vec3(1.0), redShift, -shift);
    float beam = clamp(pow(max(doppler, 0.05), 1.35), 0.18, 3.0);
    return mix(col, col * tint * beam, betaWeight);
  }
`;

function createSeededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function slugify(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function setTextureSRGB(THREE, tex) {
  if (!tex) return;
  if ("SRGBColorSpace" in THREE) {
    tex.colorSpace = THREE.SRGBColorSpace;
  } else if ("sRGBEncoding" in THREE) {
    tex.encoding = THREE.sRGBEncoding;
  }
}

function buildSpectralUniforms(spectralBus, extra = {}) {
  const u = spectralBus.uniforms;
  return {
    uSpecVisible: u.uSpecVisible,
    uSpecIR: u.uSpecIR,
    uSpecHalpha: u.uSpecHalpha,
    uSpecEUV: u.uSpecEUV,
    uSpecCorona: u.uSpecCorona,
    uOcculter: u.uOcculter,
    uSensitivityEv: u.uSensitivityEv,
    uSensorGain: u.uSensorGain,
    uOpticalFilter: u.uOpticalFilter,
    uLongExposure: u.uLongExposure,
    uTime: u.uTime,
    uExposure: u.uExposure,
    uIllustrated: u.uIllustrated,
    uWarpBeta: u.uWarpBeta,
    uWarpDir: u.uWarpDir,
    uShowMag: u.uShowMag,
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// 1. IAU-Aligned ESO Milky Way Sky Dome (milky-way.jpg)
// ---------------------------------------------------------------------------

function createMilkyWayDome(THREE, loadTexture, spectralBus, galQuat, galToEclMat3, eclToGalMat3) {
  const skyTex = loadTexture("milky-way.jpg");
  if (skyTex) {
    setTextureSRGB(THREE, skyTex);
    skyTex.wrapS = THREE.RepeatWrapping;
    skyTex.wrapT = THREE.ClampToEdgeWrapping;
    skyTex.minFilter = THREE.LinearMipmapLinearFilter;
    skyTex.magFilter = THREE.LinearFilter;
  }

  const skyMat = new THREE.ShaderMaterial({
    uniforms: buildSpectralUniforms(spectralBus, {
      uSkyMap: { value: skyTex },
      uGalToEcl: { value: galToEclMat3 },
      uEclToGal: { value: eclToGalMat3 },
    }),
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform mat3 uGalToEcl;
      varying vec2 vUv;
      varying vec3 vLocalDir;
      varying vec3 vWorldDir;
      void main() {
        vUv = uv;
        vLocalDir = normalize(position);
        vWorldDir = normalize(uGalToEcl * vLocalDir);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uSkyMap;
      uniform mat3 uEclToGal;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      uniform float uSpecHalpha;
      uniform float uSpecEUV;
      uniform float uSpecCorona;
      uniform float uOcculter;
      uniform float uSensitivityEv;
      uniform float uSensorGain;
      uniform float uOpticalFilter;
      uniform float uIllustrated;
      uniform float uLongExposure;
      uniform float uExposure;
      uniform float uWarpBeta;
      uniform vec3 uWarpDir;
      varying vec2 vUv;
      varying vec3 vLocalDir;
      varying vec3 vWorldDir;

      ${NOISE_3D_GLSL}

      // Compress peak radiance smoothly while keeping exact spectral chromaticity
      // (prevents narrowband H-alpha clipping to white-pink or IR clipping to flat yellow-white).
      vec3 rolloffChroma(vec3 col, float knee) {
        float m = max(col.r, max(col.g, col.b));
        if (m <= 0.0001) return vec3(0.0);
        return col * (knee / (m + knee));
      }

      void main() {
        vec2 uvSample;
        vec3 galDir;
        float doppler = 1.0;
        float beta = clamp(uWarpBeta, 0.0, 0.985);

        if (beta > 0.002) {
          vec3 d = normalize(vWorldDir);
          vec3 w = normalize(uWarpDir);
          float cosT = dot(d, w);
          float invDenom = 1.0 / max(1.0 - beta * cosT, 0.02);
          float invGamma = sqrt(max(1.0 - beta * beta, 1e-4));
          float cosR = (cosT - beta) * invDenom;
          vec3 dRestW = normalize(w * cosR + (d - w * cosT) * (invGamma * invDenom));
          galDir = normalize(uEclToGal * dRestW);
          float uImg = fract(0.5 + atan(galDir.z, galDir.x) / 6.28318530718);
          float vImg = clamp(0.5 + asin(clamp(galDir.y, -1.0, 1.0)) / 3.14159265359, 0.001, 0.999);
          uvSample = vec2(uImg, vImg);
          doppler = invGamma * invDenom;
        } else {
          uvSample = vec2(1.0 - vUv.x, vUv.y);
          galDir = normalize(vLocalDir);
        }

        vec3 rawTex = texture2D(uSkyMap, uvSample).rgb;
        vec3 linTex = pow(max(rawTex, vec3(0.0001)), vec3(1.50));
        float lum = dot(linTex, vec3(0.2126, 0.7152, 0.0722));

        // Galactic band and bulge structure for clean off-plane JPEG speck suppression
        float absLat = abs(galDir.y);
        float planeBand = exp(-pow(absLat / 0.25, 2.0));
        float thinPlane = exp(-pow(absLat / 0.09, 2.0));
        float bulgeMask = exp(-pow(absLat / 0.18, 2.0)) * pow(max(0.0, galDir.x), 2.8);

        // Suppress JPEG compression specks away from the Milky Way band so crisp GPU stars dominate
        float offPlane = smoothstep(0.18, 0.46, absLat);
        float speckGate = smoothstep(mix(0.004, 0.075, offPlane), mix(0.028, 0.15, offPlane), lum);
        float bandKeep = clamp(planeBand * 1.25 + bulgeMask * 0.65, 0.0, 1.0);
        vec3 mwClean = linTex * mix(speckGate * 0.20, 1.0, bandKeep);

        float expGain = clamp(uExposure, 0.08, 2.8);
        // Gentle perceptual EV curve for background sky so +5 EV reveals faint cirrus
        // without exploding the Galactic plane over foreground nebulae.
        float ev = clamp(uSensitivityEv, -5.0, 5.0);
        float skyGain = ev < 0.0 ? exp2(ev * 0.85) : 1.0 + ev * 0.24;
        vec3 outCol = vec3(0.0);

        // 1. Visible (Eye) vs Astrophoto (Long Exposure):
        //    Dark-adapted human eye clearly sees the velvety pale-silver Milky Way band & Great Rift dust lanes;
        //    raising sensitivity (+EV) brings out full-color ESO golden galactic core & dust clouds.
        if (uSpecVisible > 0.002) {
          float mwLum = dot(mwClean, vec3(0.2126, 0.7152, 0.0722));
          vec3 scotopicMW = mix(vec3(mwLum) * vec3(0.92, 0.96, 1.03), mwClean, 0.26);
          float ndSkyDim = mix(1.0, 0.03, uOpticalFilter);
          vec3 eyeSky = vec3(0.00015, 0.00022, 0.0004)
                      + scotopicMW * (0.28 + 0.44 * planeBand) * expGain * ndSkyDim;

          vec3 astroTex = pow(max(rawTex, vec3(0.0001)), vec3(1.18)) * mix(speckGate * 0.34, 1.0, bandKeep);
          vec3 astroSky = rolloffChroma(
            vec3(0.0014, 0.0022, 0.0044)
              + astroTex * (0.86 + 0.78 * planeBand) * clamp(uExposure, 0.55, 2.6),
            1.15
          );

          outCol += mix(eyeSky, astroSky, uLongExposure) * uSpecVisible;
        }

        // 2. Infrared (1-15 um): follows actual ESO Milky Way starlight & inner-galaxy dust lanes
        //    (no inverted-luminance stripe across the sparse Galactic anticenter).
        if (uSpecIR > 0.002) {
          float innerGal = smoothstep(-0.35, 0.75, galDir.x);
          float irCloudA = fbm3Low(galDir * 7.5 + vec3(2.1, -1.4, 3.7));
          float irCloudB = fbm3Low(galDir * 16.0 + vec3(-4.2, 2.7, 1.5));
          float irCirrus = smoothstep(0.32, 0.84, irCloudA * 0.65 + irCloudB * 0.35);

          float mwPresence = clamp(lum * 3.8, 0.0, 1.0) * planeBand;
          float innerRift = innerGal * thinPlane * smoothstep(0.04, 0.22, lum) * (0.40 + 0.60 * irCirrus);
          float antiCirrus = thinPlane * irCirrus * mix(0.05, 0.22, innerGal);

          float dustSignal = mwPresence * (0.28 + 0.32 * irCirrus) + innerRift * 0.38 + bulgeMask * 0.44 + antiCirrus;
          float starSignal = dot(mwClean, vec3(0.55, 0.32, 0.13)) * (0.55 + 0.55 * planeBand);
          float irIntensity = (starSignal * 0.62 + dustSignal * 0.44) * skyGain;

          vec3 irCool = vec3(0.46, 0.11, 0.03);
          vec3 irMid = vec3(0.92, 0.40, 0.09);
          vec3 irWarm = vec3(1.00, 0.74, 0.28);
          float heatMix = clamp(bulgeMask * 0.75 + starSignal * 0.65 + innerRift * 0.35, 0.0, 1.0);
          vec3 irTint = heatMix < 0.55
            ? mix(irCool, irMid, heatMix / 0.55)
            : mix(irMid, irWarm, (heatMix - 0.55) / 0.45);
          vec3 irBg = rolloffChroma(vec3(0.0010, 0.0004, 0.0012) * skyGain + irTint * irIntensity, 0.68);
          outCol += irBg * uSpecIR;
        }

        // 3. H-alpha (656.3 nm / WHAM all-sky map): wispy ruby-crimson H-II filaments along the plane
        //    with chroma-preserving rolloff so +5 EV never blows out to white-pink.
        if (uSpecHalpha > 0.002) {
          float innerGal = smoothstep(-0.45, 0.65, galDir.x);
          float h2A = fbm3Low(galDir * 9.5 + vec3(4.3, 1.2, -2.8));
          float h2B = fbm3Low(galDir * 21.0 + vec3(-3.1, 6.4, 1.9));
          float h2Filaments = smoothstep(0.46, 0.84, h2A * 0.62 + h2B * 0.38) * planeBand;
          float mwTrace = dot(mwClean, vec3(0.55, 0.30, 0.15)) * (0.45 + 0.55 * planeBand);
          float h2Weight = mix(0.32, 0.85, innerGal);
          float h2Signal = (mwTrace * 0.58 + h2Filaments * (0.28 + 0.42 * thinPlane) * h2Weight + bulgeMask * 0.16) * skyGain;
          vec3 haTint = mix(vec3(0.58, 0.03, 0.06), vec3(0.96, 0.11, 0.11), clamp(h2Signal * 0.85, 0.0, 1.0));
          vec3 haCol = rolloffChroma(vec3(0.0010, 0.0001, 0.0002) * skyGain + haTint * h2Signal * 0.62, 0.62);
          outCol += haCol * uSpecHalpha;
        }

        // 4. EUV / X-Ray (GALEX UV + ROSAT/eROSITA X-Ray): hot OB plane + tenuous noise-broken Fermi bubbles.
        if (uSpecEUV > 0.002) {
          float bubbleN = fbm3Low(galDir * 5.2 + vec3(-1.7, 3.1, 4.9));
          float gcCone = pow(max(0.0, galDir.x), 3.0);
          float fermiLobes = gcCone * exp(-pow((absLat - 0.38) / 0.22, 2.0)) * smoothstep(0.30, 0.78, bubbleN);
          float hotShells = smoothstep(0.48, 0.84, bubbleN) * planeBand;
          float mwBlue = dot(mwClean, vec3(0.15, 0.35, 0.50)) * (0.45 + 0.60 * planeBand);
          float hotGas = (mwBlue * 0.62 + fermiLobes * 0.58 + hotShells * 0.32) * skyGain;
          vec3 euvTint = mix(vec3(0.12, 0.30, 0.92), vec3(0.36, 0.72, 1.0), clamp(hotGas * 0.75, 0.0, 1.0));
          vec3 euvCol = rolloffChroma(vec3(0.0006, 0.0012, 0.0038) * skyGain + euvTint * hotGas * 0.56, 0.66);
          outCol += euvCol * uSpecEUV;
        }

        // 5. Coronagraph: dark reddened wide-field optical background
        if (uSpecCorona > 0.002) {
          vec3 corCol = vec3(0.016, 0.003, 0.002) + vec3(0.86, 0.24, 0.10) * lum * (0.22 + 0.20 * planeBand);
          outCol += corCol * uSpecCorona;
        }

        // Relativistic Doppler shift & beaming strictly when uWarpBeta > 0.002
        if (beta > 0.002) {
          float bw = smoothstep(0.002, 0.08, beta);
          outCol = dopplerTint(outCol, doppler, bw);
        }

        gl_FragColor = vec4(outCol, 1.0);
        #include <logdepthbuf_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    transparent: false,
  });

  const dome = new THREE.Mesh(new THREE.SphereGeometry(SKY_DOME_RADIUS, 72, 44), skyMat);
  dome.quaternion.copy(galQuat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return dome;
}

// ---------------------------------------------------------------------------
// 2. High-Precision Procedural Milky Way Starfield (55,000 crisp GPU stars)
// ---------------------------------------------------------------------------

function createMilkyWayStarfield(THREE, spectralBus, galToEclMat3) {
  const rand = createSeededRandom(20260711);

  const randGauss = () => {
    const u1 = Math.max(1e-7, rand());
    const u2 = rand();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(6.28318530718 * u2);
  };

  // Realistic stellar temperature draw weighted by galactic population
  const sampleTempK = (isBulge, isDisk) => {
    const r = rand();
    if (isBulge) {
      if (r < 0.03) return 7500 + rand() * 2500;
      if (r < 0.22) return 5400 + rand() * 1400;
      if (r < 0.64) return 3900 + rand() * 1500;
      return 2750 + rand() * 1150;
    }
    if (isDisk) {
      if (r < 0.015) return 24000 + rand() * 12000; // O-type
      if (r < 0.085) return 11000 + rand() * 12000; // B-type
      if (r < 0.20) return 7600 + rand() * 2600;    // A-type
      if (r < 0.36) return 6000 + rand() * 1500;    // F-type
      if (r < 0.56) return 5200 + rand() * 800;     // G-type
      if (r < 0.78) return 3800 + rand() * 1350;    // K-type
      return 2650 + rand() * 1150;                  // M-type
    }
    if (r < 0.04) return 10000 + rand() * 8000;
    if (r < 0.16) return 7200 + rand() * 2400;
    if (r < 0.38) return 5500 + rand() * 1600;
    if (r < 0.70) return 4000 + rand() * 1500;
    return 2800 + rand() * 1200;
  };

  const positions = new Float32Array(STAR_COUNT * 3);
  const colors = new Float32Array(STAR_COUNT * 3);
  const sizes = new Float32Array(STAR_COUNT);
  const mags = new Float32Array(STAR_COUNT);
  const temps = new Float32Array(STAR_COUNT);
  const phases = new Float32Array(STAR_COUNT);

  // Spiral arm anchor longitudes (Galactic l in radians): GC, Cygnus, Perseus/Orion, Carina
  const armCenters = [0.0, 1.32, 3.45, 4.98];

  for (let i = 0; i < STAR_COUNT; i++) {
    const pop = rand();
    let lRad, bRad;
    let isBulge = false;
    let isDisk = false;

    if (pop < 0.52) {
      // Thin Galactic disk with spiral arm clumping
      isDisk = true;
      if (rand() < 0.55) {
        const arm = armCenters[Math.floor(rand() * armCenters.length)];
        lRad = arm + randGauss() * 0.42;
      } else {
        lRad = rand() * Math.PI * 2;
      }
      bRad = Math.max(-1.45, Math.min(1.45, randGauss() * 0.135));
    } else if (pop < 0.74) {
      // Galactic central bulge around l = 0, b = 0
      isBulge = true;
      lRad = randGauss() * 0.36;
      bRad = Math.max(-1.45, Math.min(1.45, randGauss() * 0.175));
    } else {
      // Isotropic thick disk & halo across the entire sky
      lRad = rand() * Math.PI * 2;
      bRad = Math.asin(2.0 * rand() - 1.0);
    }

    // Local Galactic frame matching createGalacticToEclipticQuaternion:
    // +X = (l=0, b=0), +Y = (b=+90), -Z = (l=90, b=0), +Z = (l=270, b=0)
    const cosB = Math.cos(bRad);
    const gx = cosB * Math.cos(lRad);
    const gy = Math.sin(bRad);
    const gz = -cosB * Math.sin(lRad);

    positions[i * 3] = gx * STARFIELD_RADIUS;
    positions[i * 3 + 1] = gy * STARFIELD_RADIUS;
    positions[i * 3 + 2] = gz * STARFIELD_RADIUS;

    const tempK = sampleTempK(isBulge, isDisk);
    const [r, g, b] = kelvinToLinearRGB(tempK);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;

    // Realistic power-law apparent magnitude & crisp sub-pixel size distribution
    const brightRoll = rand();
    const lum = Math.pow(brightRoll, 4.4);
    mags[i] = 0.14 + lum * 1.45;
    sizes[i] = 1.05 + Math.pow(brightRoll, 3.6) * 3.15;
    temps[i] = tempK / 10000.0;
    phases[i] = rand() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aMag", new THREE.BufferAttribute(mags, 1));
  geo.setAttribute("aTemp", new THREE.BufferAttribute(temps, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  const pixelRatio = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  const mat = new THREE.ShaderMaterial({
    uniforms: buildSpectralUniforms(spectralBus, {
      uGalToEcl: { value: galToEclMat3 },
      uPixelRatio: { value: pixelRatio },
      uStarRadius: { value: STARFIELD_RADIUS },
    }),
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aMag;
      attribute float aTemp;
      attribute float aPhase;

      uniform mat3 uGalToEcl;
      uniform float uPixelRatio;
      uniform float uStarRadius;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      uniform float uSpecHalpha;
      uniform float uSpecEUV;
      uniform float uSpecCorona;
      uniform float uOpticalFilter;
      uniform float uIllustrated;
      uniform float uLongExposure;
      uniform float uTime;
      uniform float uExposure;
      uniform float uWarpBeta;
      uniform vec3 uWarpDir;

      varying vec3 vColor;
      varying float vAlpha;

      ${NOISE_3D_GLSL}

      void main() {
        vec3 wDir = normalize(uGalToEcl * normalize(position));
        vec3 obsDir = wDir;
        float doppler = 1.0;
        float beta = clamp(uWarpBeta, 0.0, 0.985);

        // Relativistic Lorentz aberration + Doppler shift strictly when uWarpBeta > 0.002
        if (beta > 0.002) {
          vec3 w = normalize(uWarpDir);
          float cosR = dot(wDir, w);
          float invDenom = 1.0 / max(1.0 + beta * cosR, 0.02);
          float invGamma = sqrt(max(1.0 - beta * beta, 1e-4));
          float cosObs = (cosR + beta) * invDenom;
          obsDir = normalize(w * cosObs + (wDir - w * cosR) * (invGamma * invDenom));
          doppler = (1.0 / invGamma) * (1.0 + beta * cosR);
        }

        // Gentle atmospheric-free detector scintillation
        float twk = 0.89 + 0.11 * sin(uTime * (1.1 + aTemp * 0.85) + aPhase);
        float expDim = pow(clamp(uExposure, 0.06, 2.6), 0.78);

        vec3 specCol = vec3(0.0);
        float sizeScale = 1.0;

        // Visible (Eye) vs Astrophoto: human eye sees crisper natural pastel star colors;
        // Astrophoto boosts deep limiting magnitude & rich Planck saturation; ND-5 dims faint background stars.
        if (uSpecVisible > 0.002) {
          float cLum = dot(aColor, vec3(0.2126, 0.7152, 0.0722));
          vec3 eyeStarCol = mix(vec3(cLum), aColor, 0.56);
          vec3 starRgb = mix(eyeStarCol, aColor * 1.15, uLongExposure);
          float ndDim = mix(1.0, 0.16, uOpticalFilter);
          float astroLift = mix(1.0, 1.48, uLongExposure);
          specCol += starRgb * (aMag * twk * expDim * ndDim * astroLift) * uSpecVisible;
          sizeScale += uLongExposure * 0.16;
        }

        // Infrared: cool M/K stars brighten sharply; hot O/B stars dim
        if (uSpecIR > 0.002) {
          float coolBoost = mix(2.45, 0.34, smoothstep(0.28, 1.35, aTemp));
          vec3 irTint = mix(vec3(1.0, 0.62, 0.24), vec3(1.0, 0.86, 0.56), smoothstep(0.28, 0.75, aTemp));
          specCol += irTint * (aMag * coolBoost * twk) * uSpecIR;
          sizeScale += (coolBoost - 1.0) * 0.22 * uSpecIR;
        }

        // H-alpha: continuum starlight strongly suppressed into faint ruby pinpoints
        if (uSpecHalpha > 0.002) {
          specCol += vec3(1.0, 0.16, 0.14) * (aMag * 0.26 * twk) * uSpecHalpha;
          sizeScale -= 0.18 * uSpecHalpha;
        }

        // EUV / X-Ray: hot O/B stars blaze electric cyan-blue; cool G/K/M stars vanish
        if (uSpecEUV > 0.002) {
          float hotWeight = smoothstep(0.72, 1.65, aTemp);
          vec3 euvTint = mix(vec3(0.28, 0.62, 1.0), vec3(0.78, 0.92, 1.0), smoothstep(1.2, 2.6, aTemp));
          specCol += euvTint * (aMag * (0.015 + hotWeight * 2.55) * twk) * uSpecEUV;
          sizeScale += (hotWeight * 0.45 - 0.15) * uSpecEUV;
        }

        // Coronagraph: muted reddened optical field stars
        if (uSpecCorona > 0.002) {
          specCol += vec3(1.0, 0.38, 0.18) * (aMag * 0.42 * twk) * uSpecCorona;
        }

        if (beta > 0.002) {
          float bw = smoothstep(0.002, 0.08, beta);
          specCol = dopplerTint(specCol, doppler, bw);
          sizeScale *= mix(1.0, clamp(0.75 + doppler * 0.35, 0.65, 1.85), bw);
        }

        vColor = specCol;
        vAlpha = clamp(max(max(specCol.r, specCol.g), specCol.b) * 1.4, 0.0, 1.0);

        vec4 mvPos = viewMatrix * vec4(obsDir * uStarRadius, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp(aSize * uPixelRatio * max(0.55, sizeScale), 1.0, 7.5);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.01) discard;
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        float core = exp(-r2 * 9.5);
        float halo = exp(-r2 * 2.6) * 0.24;
        float psf = core + halo;
        gl_FragColor = vec4(vColor * psf, psf * vAlpha);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = -9;
  points.frustumCulled = false;
  return points;
}

// ---------------------------------------------------------------------------
// 3. Hero Living Convective Star Engine (Photosphere, Corona, Loops, PSF)
// ---------------------------------------------------------------------------

function createProminenceLoopGeometry(THREE) {
  const loopCount = 16;
  const segs = 28;
  const rand = createSeededRandom(948271);

  const positions = [];
  const uvs = [];
  const seeds = [];
  const indices = [];
  let vertCursor = 0;

  const tmpDir = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const tmpBit = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpSide = new THREE.Vector3();
  const upRef = new THREE.Vector3(0, 1, 0);
  const altRef = new THREE.Vector3(1, 0, 0);

  for (let l = 0; l < loopCount; l++) {
    // Anchor loops primarily along active magnetic latitudes (±8 deg to ±46 deg)
    const hemi = l % 2 === 0 ? 1 : -1;
    const lat = hemi * (0.14 + rand() * 0.64);
    const lon = (l / loopCount) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    const archSpan = 0.22 + rand() * 0.34;
    const archHeight = 0.14 + rand() * 0.42;
    const ribbonHalfW = 0.016 + rand() * 0.022;
    const tilt = (rand() - 0.5) * 1.1;
    const seed = rand() * 6.2831853;

    const pStart = new THREE.Vector3(
      Math.cos(lat) * Math.cos(lon),
      Math.sin(lat),
      Math.cos(lat) * Math.sin(lon),
    ).normalize();

    const ref = Math.abs(pStart.y) > 0.9 ? altRef : upRef;
    tmpTan.crossVectors(ref, pStart).normalize();
    tmpBit.crossVectors(pStart, tmpTan).normalize();

    const dirAlong = new THREE.Vector3()
      .copy(tmpTan)
      .multiplyScalar(Math.cos(tilt))
      .addScaledVector(tmpBit, Math.sin(tilt))
      .normalize();

    const perp = new THREE.Vector3().crossVectors(pStart, dirAlong).normalize();

    // Two crossed ribbons per magnetic loop so it looks volumetric from every view angle
    for (let planeIdx = 0; planeIdx < 2; planeIdx++) {
      const startIdx = vertCursor;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const theta = (u - 0.5) * archSpan;
        tmpDir
          .copy(pStart)
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(dirAlong, Math.sin(theta))
          .normalize();

        const archSin = Math.sin(u * Math.PI);
        const r = 0.992 + archHeight * Math.pow(archSin, 1.18);
        tmpPos.copy(tmpDir).multiplyScalar(r);

        const wScale = ribbonHalfW * (0.55 + 0.75 * archSin);
        if (planeIdx === 0) {
          tmpSide.copy(perp).multiplyScalar(wScale);
        } else {
          tmpSide.copy(tmpDir).multiplyScalar(wScale);
        }

        positions.push(
          tmpPos.x - tmpSide.x, tmpPos.y - tmpSide.y, tmpPos.z - tmpSide.z,
          tmpPos.x + tmpSide.x, tmpPos.y + tmpSide.y, tmpPos.z + tmpSide.z,
        );
        uvs.push(u, 0.0, u, 1.0);
        seeds.push(seed, seed);
        vertCursor += 2;
      }

      for (let i = 0; i < segs; i++) {
        const a = startIdx + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 1));
  geo.setIndex(indices);
  return geo;
}

function createStarPhotosphereMaterial(THREE, spectralBus, opts) {
  const {
    tempK,
    rSolar,
    oblateness = 0.0,
    gravityDarkening = 0.0,
    supergiant = false,
    pulse = false,
    seed = 0.0,
  } = opts;

  const isSupergiant = Boolean(supergiant || rSolar > 150);
  const isGiant = !isSupergiant && rSolar > 8.0;

  const baseRgb = kelvinToLinearRGB(tempK);
  const hotRgb = kelvinToLinearRGB(Math.min(40000, tempK * 1.15));
  const coolRgb = kelvinToLinearRGB(Math.max(1950, tempK * 0.76));

  const granuleScale = isSupergiant
    ? 2.85
    : isGiant
      ? 8.5
      : tempK > 9500
        ? 16.0
        : 26.0;

  const spotStrength = tempK < 6600 ? (tempK < 3800 ? 0.85 : 0.74) : 0.14;
  const pulseAmp = pulse ? (isSupergiant ? 0.042 : 0.014) : isSupergiant ? 0.032 : 0.0;

  return new THREE.ShaderMaterial({
    uniforms: buildSpectralUniforms(spectralBus, {
      uBaseColor: { value: new THREE.Color(baseRgb[0], baseRgb[1], baseRgb[2]) },
      uHotColor: { value: new THREE.Color(hotRgb[0], hotRgb[1], hotRgb[2]) },
      uCoolColor: { value: new THREE.Color(coolRgb[0], coolRgb[1], coolRgb[2]) },
      uGranuleScale: { value: granuleScale },
      uSupergiant: { value: isSupergiant ? 1.0 : isGiant ? 0.35 : 0.0 },
      uOblateness: { value: oblateness },
      uGravityDarkening: { value: gravityDarkening },
      uSpotStrength: { value: spotStrength },
      uPulseAmp: { value: pulseAmp },
      uSeed: { value: seed },
    }),
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uTime;
      uniform float uOblateness;
      uniform float uPulseAmp;
      uniform float uSeed;

      varying vec3 vUnitPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        vec3 unitP = normalize(position);
        vUnitPos = unitP;

        vec3 p = position;
        if (uPulseAmp > 0.001) {
          float t = uTime * 0.55 + uSeed;
          float swell = sin(unitP.x * 3.1 + t) * cos(unitP.y * 2.7 - t * 0.7)
                      + sin(unitP.z * 3.5 + t * 0.6) * 0.7;
          p *= (1.0 + uPulseAmp * swell * 0.55);
        }

        // Rotational oblateness (Altair, Vega, Regulus, Achernar)
        float yScale = max(0.45, 1.0 - uOblateness);
        p.y *= yScale;
        vec3 oblateN = normalize(vec3(normal.x, normal.y / yScale, normal.z));

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        vWorldNormal = normalize(normalMatrix * oblateN);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uBaseColor;
      uniform vec3 uHotColor;
      uniform vec3 uCoolColor;
      uniform float uGranuleScale;
      uniform float uSupergiant;
      uniform float uGravityDarkening;
      uniform float uSpotStrength;
      uniform float uSeed;
      uniform float uTime;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      uniform float uSpecHalpha;
      uniform float uSpecEUV;
      uniform float uSpecCorona;
      uniform float uOcculter;
      uniform float uSensitivityEv;
      uniform float uSensorGain;
      uniform float uOpticalFilter;
      uniform float uIllustrated;

      varying vec3 vUnitPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      ${NOISE_3D_GLSL}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(vViewDir);
        float mu = clamp(dot(N, V), 0.0, 1.0);
        vec3 uPos = normalize(vUnitPos);

        // 3D domain-warped cellular boiling convection (hot upwelling granules + crisp dark intergranular lanes)
        float flowT = uTime * mix(0.28, 0.12, uSupergiant);
        vec3 q = uPos * uGranuleScale + vec3(uSeed * 13.7, uSeed * 7.3, uSeed * 19.1);
        vec3 warp = vec3(
          fbm3Low(q + vec3(flowT, 0.0, 0.0)),
          fbm3Low(q + vec3(5.2, -flowT * 0.85, 1.3)),
          fbm3Low(q + vec3(1.7, 9.2, flowT * 0.72))
        );

        float warpAmp = mix(1.45, 2.65, uSupergiant);
        float gCoarse = fbm3(q + warp * warpAmp + vec3(0.0, flowT * 0.35, 0.0));
        float gFine = fbm3Low(q * 2.55 - warp * 1.15 + vec3(flowT * 0.30));
        // Ridged cellular convection network: sharp bright polygonal plasma tops with dark cooler downflow lanes
        float cellRidges = 1.0 - abs(gFine * 2.0 - 1.0);
        float cellSuper = 1.0 - abs(gCoarse * 2.0 - 1.0);
        float granRaw = mix(cellRidges * 0.58 + gCoarse * 0.42, cellSuper * 0.55 + gCoarse * 0.45, uSupergiant);
        float gran = smoothstep(0.22, 0.88, granRaw);
        if (uSupergiant > 0.5) {
          gran = pow(max(gran, 0.001), 1.45);
        }

        // Crisp magnetic sunspot groups (dark umbra + radial penumbra) & searing active-region faculae
        float lat = abs(uPos.y);
        float activeBelt = smoothstep(0.03, 0.14, lat) * (1.0 - smoothstep(0.42, 0.68, lat));
        float magField = fbm3(uPos * 5.6 + warp * 0.35 + vec3(uSeed * 9.1, 0.0, uTime * 0.014));
        float penumbra = smoothstep(0.59, 0.68, magField) * activeBelt * uSpotStrength;
        float umbra = smoothstep(0.67, 0.75, magField) * activeBelt * uSpotStrength;
        float faculae = smoothstep(0.51, 0.62, magField) * (1.0 - penumbra) * activeBelt * uSpotStrength * (0.35 + 0.85 * (1.0 - mu));

        // von Zeipel gravity darkening: poles hotter/brighter, centrifugal equator cooler/dimmer
        float poleFactor = pow(clamp(lat, 0.0, 1.0), 1.35);
        float vzTemp = mix(1.0 - uGravityDarkening * 0.65, 1.0 + uGravityDarkening * 0.58, poleFactor);
        float vzBright = mix(1.0 - uGravityDarkening * 0.56, 1.0 + uGravityDarkening * 0.46, poleFactor);

        // Claret non-linear limb darkening pow(mu, 0.52) with subtle searing limb fire
        float limbDark = mix(0.18, 1.0, pow(max(mu, 1e-4), 0.52));
        vec3 limbTint = mix(uCoolColor, uBaseColor, pow(max(mu, 1e-4), 0.40));

        vec3 outCol = vec3(0.0);

        // Unified sensor saturation across ALL bands:
        //   At high/normal sensitivity (EV >= -1.5), a star's photosphere saturates intensely in Optical, IR, H-alpha & EUV.
        //   Lowering sensitivity (-2..-5 EV) cleanly resolves granulation, filaments, supergranules & active coronal loops!
        float filterResolve = max(smoothstep(0.22, 0.92, uOpticalFilter), clamp(uIllustrated, 0.0, 1.0));
        float sensBoost = clamp(pow(max(uSensorGain, 0.06), 0.55), 0.22, 6.5);

        // 1. Visible: unfiltered eye sees unbearable white-hot fusion reactor; lowering EV reveals roiling cells & sunspots!
        if (uSpecVisible > 0.002) {
          float gContrast = mix(0.46, 0.96, uSupergiant);
          float gMod = mix(1.0 - gContrast * 0.42, 1.0 + gContrast * 0.32, gran);
          vec3 cellCol = mix(uCoolColor * 0.85, limbTint, smoothstep(0.06, 0.52, gran));
          cellCol = mix(cellCol, uHotColor * 1.18, smoothstep(0.56, 0.94, gran)) * gMod;
          cellCol = mix(cellCol * mix(uCoolColor, vec3(1.0), 0.55), mix(cellCol, uHotColor * 1.25, 0.55), clamp(vzTemp - 0.35, 0.0, 1.0));
          float spotDark = 1.0 - penumbra * 0.54 - umbra * 0.44;
          vec3 filteredSurface = cellCol * spotDark * limbDark * vzBright * 1.04 + uHotColor * faculae * 0.42;

          vec3 blindingCore = mix(uHotColor * 5.2, vec3(9.0, 8.9, 8.7), 0.68 + 0.32 * pow(max(mu, 0.001), 0.25)) * max(1.0, sensBoost);
          vec3 visCol = mix(blindingCore, filteredSurface, filterResolve);
          outCol += visCol * uSpecVisible;
        }

        // 2. Infrared (1-15 um): blazes fiercely at 0/+EV; lowering EV resolves golden convective supergranules
        if (uSpecIR > 0.002) {
          float irLimb = mix(0.52, 1.0, pow(max(mu, 1e-4), 0.28));
          float ridge = smoothstep(0.28, 0.85, gFine * 0.55 + gCoarse * 0.45);
          vec3 irCol = mix(vec3(0.42, 0.08, 0.02), vec3(1.0, 0.46, 0.08), ridge);
          irCol = mix(irCol, vec3(1.0, 0.90, 0.54), smoothstep(0.68, 0.96, ridge));
          irCol *= (1.0 - umbra * 0.35) * irLimb * vzBright * 1.32;
          vec3 irSaturated = mix(irCol, vec3(6.5, 4.2, 1.6) * max(1.0, sensBoost), (1.0 - filterResolve) * 0.72);
          outCol += irSaturated * uSpecIR;
        }

        // 3. H-alpha (656.3 nm): intense crimson chromosphere; lowering EV resolves dark filaments & plages
        if (uSpecHalpha > 0.002) {
          float chromo = fbm3(uPos * 12.0 + warp * 1.5);
          float filField = fbm3(uPos * 5.2 + warp * 1.85 + vec3(uSeed * 4.2));
          float darkFilament = (1.0 - smoothstep(0.0, 0.055, abs(filField - 0.51))) * (0.35 + 0.65 * activeBelt);
          float plage = clamp((penumbra * 0.8 + faculae * 1.35 + smoothstep(0.72, 0.88, magField) * 0.7), 0.0, 1.0);
          float spiculeLimb = pow(1.0 - mu, 3.0) * (0.65 + 0.65 * gFine);

          vec3 haCol = mix(vec3(0.32, 0.02, 0.015), vec3(0.95, 0.14, 0.05), smoothstep(0.18, 0.85, chromo));
          haCol = mix(haCol, vec3(0.08, 0.006, 0.006), darkFilament * 0.85);
          haCol += vec3(1.0, 0.52, 0.22) * plage * 1.25;
          haCol += vec3(1.0, 0.28, 0.10) * spiculeLimb * 1.85;
          haCol *= mix(0.68, 1.0, pow(max(mu, 1e-4), 0.22));
          vec3 haSaturated = mix(haCol, vec3(6.8, 1.8, 0.9) * max(1.0, sensBoost), (1.0 - filterResolve) * 0.62);
          outCol += haSaturated * uSpecHalpha;
        }

        // 4. EUV / X-Ray (17-30 nm): blazing electric coronal active regions & dark coronal holes
        if (uSpecEUV > 0.002) {
          float holeField = fbm3Low(uPos * 2.5 + vec3(uSeed * 5.1, -uTime * 0.01, 2.2));
          float coronalHole = clamp(smoothstep(0.55, 0.74, holeField) + smoothstep(0.74, 0.94, lat) * 0.65, 0.0, 1.0);
          float activeReg = clamp((penumbra * 1.15 + faculae * 1.4 + smoothstep(0.66, 0.84, magField) * 0.95), 0.0, 1.0);
          float plasmaNet = smoothstep(0.25, 0.88, gCoarse * 0.5 + gFine * 0.5);
          float innerCoronaRim = pow(1.0 - mu, 2.25) * (0.75 + 0.5 * gFine);

          vec3 euvBase = mix(vec3(0.02, 0.06, 0.16), vec3(0.14, 0.44, 0.98), plasmaNet * (1.0 - coronalHole * 0.82));
          vec3 euvActive = mix(vec3(0.38, 0.84, 1.0), vec3(0.86, 0.92, 1.0), activeReg) * activeReg * 1.75;
          vec3 euvRim = vec3(0.24, 0.66, 1.0) * innerCoronaRim * 1.95;
          vec3 euvCol = euvBase + euvActive + euvRim;
          vec3 euvSaturated = mix(euvCol, vec3(2.4, 4.8, 7.5) * max(1.0, sensBoost), (1.0 - filterResolve) * 0.55);
          outCol += euvSaturated * uSpecEUV;
        }

        // 5. Physical Coronagraph Occulter: opaque dark occulting disk + thin limb reference ring
        //    (NEVER changes the active EM wavelength or background sky!)
        if (uOcculter > 0.002) {
          vec3 occulter = vec3(0.005, 0.006, 0.009);
          float limbRing = smoothstep(0.20, 0.12, mu) * smoothstep(0.02, 0.09, mu);
          vec3 corDisk = occulter + vec3(0.72, 0.78, 0.88) * limbRing * 0.75;
          outCol = mix(outCol, corDisk, clamp(uOcculter, 0.0, 1.0));
        }

        // ACES filmic tone map + linear-to-sRGB encoding so Planck colors render true without clipped pink midtones
        outCol = (outCol * (2.51 * outCol + 0.03)) / (outCol * (2.43 * outCol + 0.59) + 0.14);
        outCol = pow(clamp(outCol, 0.0, 1.0), vec3(1.0 / 2.2));
        gl_FragColor = vec4(outCol, 1.0);
        #include <logdepthbuf_fragment>
      }
    `,
    side: THREE.FrontSide,
    transparent: false,
    depthWrite: true,
    depthTest: true,
  });
}

function classifyCoronaType(opts) {
  const rSol = opts.rSolar || 1.0;
  const tempK = opts.tempK || 5778;
  if (rSol < 0.05) return 5.0; // Compact White Dwarf (minimal thin thermal halo)
  if (opts.oblateness && opts.oblateness > 0.05) return 4.0; // Rapid rotator (equatorial outflow + polar cones)
  if (opts.supergiant || (tempK < 4300 && rSol > 15)) return 2.0; // Red Supergiant/Giant (billowing asymmetric mass-loss plumes)
  if (tempK >= 9500) return 1.0; // Hot O/B/A star (fierce turbulent line-driven radiative wind streaks)
  if (tempK < 4100 && rSol <= 1.5) return 3.0; // Red Dwarf flare star (chaotic asymmetric magnetic superflares)
  return 0.0; // Solar G/K dipole helmet streamers + polar plumes
}

function createStarCoronaMaterial(THREE, spectralBus, opts) {
  const baseRgb = kelvinToLinearRGB(opts.tempK);
  const seed = opts.seed || 0.0;
  const starClass = classifyCoronaType(opts);
  const dipoleTilt = ((seed * 19.37) % 1.0) * Math.PI * 2.0;
  const streamerCount = 3.0 + Math.floor(((seed * 31.7) % 1.0) * 6.0);

  return new THREE.ShaderMaterial({
    uniforms: buildSpectralUniforms(spectralBus, {
      uBaseColor: { value: new THREE.Color(baseRgb[0], baseRgb[1], baseRgb[2]) },
      uSeed: { value: seed },
      uStarClass: { value: starClass },
      uDipoleTilt: { value: dipoleTilt },
      uStreamerCount: { value: streamerCount },
      uMagBoost: { value: 0.0 },
      uCoronaMult: { value: CORONA_SCALE_MULT },
    }),
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vLocal;
      void main() {
        vLocal = position.xy;
        vec4 centerView = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float worldScale = length(vec3(modelViewMatrix[0][0], modelViewMatrix[0][1], modelViewMatrix[0][2]));
        centerView.xy += position.xy * worldScale;
        gl_Position = projectionMatrix * centerView;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uBaseColor;
      uniform float uSeed;
      uniform float uStarClass;
      uniform float uDipoleTilt;
      uniform float uStreamerCount;
      uniform float uMagBoost;
      uniform float uCoronaMult;
      uniform float uTime;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      uniform float uSpecHalpha;
      uniform float uSpecEUV;
      uniform float uSpecCorona;
      uniform float uOcculter;
      uniform float uSensorGain;
      uniform float uOpticalFilter;
      uniform float uIllustrated;
      uniform float uShowMag;

      varying vec2 vLocal;

      ${NOISE_3D_GLSL}

      void main() {
        float unitR = length(vLocal);
        if (unitR >= 1.0) discard;

        float rStar = unitR * uCoronaMult;
        float edgeMask = smoothstep(1.0, 0.70, unitR);
        float limbMask = smoothstep(0.84, 1.02, rStar);

        // Per-star rotated coordinates & unique procedural turbulence (NO two stars share a corona pattern!)
        float ct = cos(uDipoleTilt);
        float st = sin(uDipoleTilt);
        vec2 rotP = vec2(vLocal.x * ct - vLocal.y * st, vLocal.x * st + vLocal.y * ct);
        float ang = atan(rotP.y, rotP.x);
        float t = uTime * 0.24 + uSeed * 17.3;

        vec2 dir2 = rotP / max(unitR, 1e-4);
        float radialLog = log(max(1.0, rStar));
        float turb1 = fbm3Low(vec3(dir2 * 2.8, radialLog * 1.6 - uTime * 0.18 + uSeed * 13.7));
        float turb2 = fbm3Low(vec3(dir2 * 6.4 + vec2(uSeed * 9.1, -uSeed * 5.3), radialLog * 2.8 - uTime * 0.34));

        float streamerPattern = 0.0;
        float polarPlumes = 0.0;
        float eqBelt = 0.5;
        float radialDecayScale = 1.0;

        if (uStarClass < 0.5) {
          // 0: Solar G/K SDO AIA Fibrous Corona — dense radial spiky filaments, bright active-region arches & polar plumes
          eqBelt = pow(abs(cos(ang - 0.18 * sin(t * 0.35 + uSeed))), 1.45);
          polarPlumes = pow(abs(sin(ang)), 3.6);
          float lobes = 0.5 + 0.5 * sin(ang * uStreamerCount + turb1 * 3.6 + uSeed * 7.1);
          // High-frequency radial SDO-style fibrous tufts fanning smoothly outward off the limb!
          float hairA = smoothstep(0.26, 0.88, fbm3Low(vec3(dir2 * 18.0, radialLog * 0.55 - uTime * 0.32 + uSeed * 9.3)));
          float hairB = smoothstep(0.32, 0.90, fbm3Low(vec3(dir2 * 34.0, radialLog * 0.72 - uTime * 0.45 - uSeed * 5.7)));
          float fibrous = hairA * 0.65 + hairB * 0.55;
          streamerPattern = eqBelt * (0.42 + 0.98 * lobes * (0.45 + 0.85 * fibrous))
                          + polarPlumes * (0.35 + 0.85 * fibrous);
        } else if (uStarClass < 1.5) {
          // 1: Hot O/B/A Blue Star — fierce, jagged, supersonic line-driven radiative wind streaks
          float windStreaks = pow(smoothstep(0.28, 0.86, fbm3Low(vec3(dir2 * 9.5, radialLog * 0.9 - uTime * 0.65 + uSeed * 21.0))), 1.5);
          float shockShell = 0.45 + 0.55 * turb1;
          streamerPattern = (0.35 + 1.25 * windStreaks) * shockShell;
          radialDecayScale = 0.78;
        } else if (uStarClass < 2.5) {
          // 2: M Red Supergiant (Betelgeuse, Antares) — giant billowing asymmetric mass-loss dust/convection plumes!
          float megaPlume = fbm3(vec3(rotP * 3.1 + vec2(uSeed * 11.3, -uSeed * 6.7), uTime * 0.06));
          float wisps = fbm3Low(vec3(rotP * 6.5 - vec2(uTime * 0.04, 0.0), uSeed * 19.1));
          float asym = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(ang * 2.0 + megaPlume * 4.8 + uSeed * 5.0), 1.6);
          streamerPattern = smoothstep(0.32, 0.84, megaPlume * 0.68 + wisps * 0.32) * asym * 1.15;
          radialDecayScale = 0.92;
        } else if (uStarClass < 3.5) {
          // 3: M Red Dwarf Flare Star (Proxima, TRAPPIST-1) — chaotic asymmetric magnetic superflare jets!
          float flareAng1 = sin(uSeed * 13.1 + floor(uTime * 0.12) * 2.1) * 3.14;
          float flareAng2 = cos(uSeed * 7.7) * 3.14;
          float jet1 = pow(max(0.0, cos(ang - flareAng1)), 10.0) * (0.6 + 0.4 * sin(uTime * 2.4 + uSeed));
          float jet2 = pow(max(0.0, cos(ang - flareAng2)), 7.0) * turb2;
          streamerPattern = 0.25 * turb1 + 1.85 * jet1 + 1.15 * jet2;
          radialDecayScale = 0.88;
        } else if (uStarClass < 4.5) {
          // 4: Rapid Rotator (Altair, Vega) — bright equatorial excretion disk + polar wind cones
          eqBelt = pow(abs(cos(ang)), 5.5);
          polarPlumes = pow(abs(sin(ang)), 3.2);
          streamerPattern = eqBelt * (0.95 + 0.65 * turb2) + polarPlumes * (0.55 + 0.45 * turb1);
          radialDecayScale = 0.85;
        } else {
          // 5: White Dwarf — razor-sharp compact intense thermal halo (no big wind streamers)
          streamerPattern = 0.22 * (0.6 + 0.4 * turb1);
          radialDecayScale = 2.6;
        }

        // Outward-flowing coronal plasma waves & delicate per-star CME shock arc (never an overblown white banana!)
        float flowWave = 0.80 + 0.20 * sin(rStar * 1.55 - uTime * (1.2 + fract(uSeed * 3.7) * 0.9) + turb1 * 3.0);
        float cmePhase = fract(uTime * (0.045 + fract(uSeed * 5.3) * 0.04) + uSeed * 0.73);
        float cmeR = 1.45 + cmePhase * (uCoronaMult * 0.74);
        float cmeAngle = sin(uSeed * 19.3 + floor(uTime * 0.05) * 1.7) * 3.14159;
        float cmeCone = pow(max(0.0, cos(ang - cmeAngle)), 6.5);
        float cmeArc = (uStarClass < 4.5 ? 1.0 : 0.0) * exp(-pow((rStar - cmeR) / (0.28 + cmePhase * 0.55), 2.0)) * cmeCone * (1.0 - cmePhase) * 0.34;

        // Radial falloffs
        float innerRim = exp(-max(rStar - 0.96, 0.0) * (3.6 * radialDecayScale));
        float midGlow = exp(-max(rStar - 0.96, 0.0) * (0.92 * radialDecayScale)) / pow(max(rStar, 1.0), 0.72);
        float outerStream = exp(-max(rStar - 0.98, 0.0) * (0.32 * radialDecayScale)) / pow(max(rStar, 1.0), 0.85);

        float magActive = max(uShowMag, uMagBoost);
        float sensMul = clamp(pow(max(uSensorGain, 0.05), 0.55), 0.22, 3.8);
        // Engaging the Coronagraph Occulter boosts the faint outer corona in the ACTIVE EM BAND's own color!
        float occOuterBoost = 1.0 + uOcculter * 2.4;
        // Occulter disk blocks the star center cleanly out to 1.03 R* so corona only emerges past the occulter edge!
        float occEdgeMask = mix(1.0, smoothstep(1.01, 1.08, rStar), uOcculter);
        vec3 col = vec3(0.0);

        // 1. Visible: crisp stellar limb glow + SDO golden-ivory fibrous streamers fanning straight off the limb
        if (uSpecVisible > 0.002) {
          float visIntensity = innerRim * 0.62 + midGlow * (0.20 + 0.28 * streamerPattern) + outerStream * (0.14 + 0.38 * streamerPattern) * flowWave * (0.32 + 0.72 * uOcculter) + cmeArc * uOcculter;
          vec3 limbWarm = mix(uBaseColor, vec3(1.0, 0.74, 0.42), 0.35 * (1.0 - uOcculter));
          col += mix(limbWarm, vec3(0.95, 0.97, 1.0), uOcculter * 0.45) * visIntensity * uSpecVisible * sensMul;
        }

        // 2. Infrared: warm amber-gold extended chromospheric dust/plume aura
        if (uSpecIR > 0.002) {
          float irIntensity = innerRim * 0.58 + midGlow * (0.22 + 0.24 * streamerPattern) + outerStream * (0.14 + 0.36 * streamerPattern) * flowWave * uOcculter + cmeArc * uOcculter;
          col += vec3(1.0, 0.56, 0.16) * irIntensity * uSpecIR * sensMul;
        }

        // 3. H-alpha: blazing crimson chromospheric haze & spicules around limb
        if (uSpecHalpha > 0.002) {
          float haIntensity = innerRim * 1.10 + midGlow * (0.24 + 0.26 * streamerPattern) + outerStream * (0.14 + 0.34 * streamerPattern) * flowWave * uOcculter + cmeArc * uOcculter;
          col += vec3(1.0, 0.16, 0.10) * haIntensity * uSpecHalpha * sensMul;
        }

        // 4. EUV / X-Ray: SDO electric sapphire-cyan structured streamers & plumes (stays BLUE even when occulted!)
        if (uSpecEUV > 0.002) {
          float euvStr = innerRim * 1.05 + outerStream * (0.34 + 0.72 * streamerPattern) * flowWave * (0.65 + 0.45 * occOuterBoost) + cmeArc * (0.75 + uOcculter * 0.85);
          vec3 euvTint = mix(vec3(0.14, 0.40, 1.0), vec3(0.62, 0.88, 1.0), clamp(innerRim + cmeArc, 0.0, 1.0));
          col += euvTint * euvStr * 0.72 * uSpecEUV * sensMul;
        }

        // Magnetic field overlay intensifies stellar magnetic streamers & polar plumes
        if (magActive > 0.01) {
          float magStr = outerStream * (0.35 + 1.15 * streamerPattern) * flowWave + polarPlumes * outerStream * 0.75;
          vec3 magTint = mix(vec3(0.18, 0.74, 1.0), vec3(1.0, 0.68, 0.24), eqBelt);
          col += magTint * magStr * 0.75 * magActive;
        }

        col *= edgeMask * limbMask * occEdgeMask;
        // Soft filmic rolloff so overlapping streamers never clip to harsh white blobs
        col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
        float alpha = clamp(max(max(col.r, col.g), col.b), 0.0, 1.0);
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(col, alpha);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
}

function createProminenceMaterial(THREE, spectralBus, opts) {
  const baseRgb = kelvinToLinearRGB(opts.tempK);
  return new THREE.ShaderMaterial({
    uniforms: buildSpectralUniforms(spectralBus, {
      uBaseColor: { value: new THREE.Color(baseRgb[0], baseRgb[1], baseRgb[2]) },
      uOblateness: { value: opts.oblateness || 0.0 },
      uProximity: { value: 0.0 },
      uMagBoost: { value: 0.0 },
    }),
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float aSeed;
      uniform float uOblateness;
      varying vec2 vUv;
      varying float vSeed;
      varying float vSkyR;
      void main() {
        vUv = uv;
        vSeed = aSeed;
        vec3 p = position;
        p.y *= max(0.45, 1.0 - uOblateness);
        vec4 centerV = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 vertV = modelViewMatrix * vec4(p, 1.0);
        float starScale = length(vec3(modelViewMatrix[0][0], modelViewMatrix[0][1], modelViewMatrix[0][2]));
        vec3 dV = vertV.xyz - centerV.xyz;
        vec3 viewDir = normalize(-centerV.xyz);
        // Exact sky-plane transverse distance from star center in star radii (clips cleanly behind coronagraph occulter!)
        vSkyR = length(dV - viewDir * dot(dV, viewDir)) / max(starScale, 1e-6);
        gl_Position = projectionMatrix * vertV;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uBaseColor;
      uniform float uProximity;
      uniform float uMagBoost;
      uniform float uTime;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      uniform float uSpecHalpha;
      uniform float uSpecEUV;
      uniform float uSpecCorona;
      uniform float uOcculter;
      uniform float uOpticalFilter;
      uniform float uIllustrated;
      uniform float uShowMag;

      varying vec2 vUv;
      varying float vSeed;
      varying float vSkyR;

      void main() {
        // Real opaque coronagraph occulter blocks EVERYTHING inside the occulting disk silhouette —
        // prominences ONLY ever appear peeking off the outer sides/limb, never floating on top of the black disk!
        if (uOcculter > 0.05 && vSkyR < 1.04) discard;

        float archFade = sin(vUv.x * 3.14159265359);
        float crossCore = exp(-pow((vUv.y - 0.5) * 3.4, 2.0));

        // Animated bidirectional plasma packets streaming along dipolar loops
        float speed = 1.4 + fract(vSeed * 1.73) * 1.6;
        float flowA = 0.5 + 0.5 * sin(vUv.x * 16.0 - uTime * speed + vSeed);
        float flowB = 0.5 + 0.5 * sin(vUv.x * 11.0 + uTime * speed * 0.72 + vSeed * 2.1);
        float plasma = (0.35 + 0.65 * (flowA * 0.65 + flowB * 0.35)) * archFade * crossCore;

        float magActive = max(uShowMag, uMagBoost);
        vec3 col = vec3(0.0);

        // Prominences match the active EM wavelength band (never forced orange when viewing UV/X or Optical!)
        if (uSpecVisible > 0.002 && uOcculter > 0.05) {
          col += vec3(1.0, 0.36, 0.42) * plasma * 1.25 * uSpecVisible * uOcculter;
        }
        if (uSpecIR > 0.002) {
          col += vec3(1.0, 0.56, 0.16) * plasma * (0.55 * uProximity + 0.65 * uOcculter) * uSpecIR;
        }
        if (uSpecHalpha > 0.002) {
          col += vec3(1.0, 0.18, 0.14) * plasma * 2.15 * uSpecHalpha;
        }
        if (uSpecEUV > 0.002) {
          vec3 euvLoop = mix(vec3(0.24, 0.74, 1.0), vec3(0.84, 0.90, 1.0), flowA);
          col += euvLoop * plasma * 2.35 * uSpecEUV;
        }
        if (magActive > 0.01) {
          vec3 magLoop = mix(vec3(0.20, 0.82, 1.0), vec3(1.0, 0.72, 0.24), vUv.x);
          col += magLoop * plasma * 2.10 * magActive;
        }

        float alpha = clamp(max(max(col.r, col.g), col.b), 0.0, 1.0);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

function createStarPsfMaterial(THREE, spectralBus, opts) {
  const baseRgb = kelvinToLinearRGB(opts.tempK);
  return new THREE.ShaderMaterial({
    uniforms: buildSpectralUniforms(spectralBus, {
      uBaseColor: { value: new THREE.Color(baseRgb[0], baseRgb[1], baseRgb[2]) },
      uTempNorm: { value: opts.tempK / 10000.0 },
      uIntensity: { value: 1.0 },
      uSpikeStrength: { value: 0.35 },
      uDoppler: { value: 1.0 },
    }),
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vLocal;
      void main() {
        vLocal = position.xy;
        vec4 centerView = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float worldScale = length(vec3(modelViewMatrix[0][0], modelViewMatrix[0][1], modelViewMatrix[0][2]));
        centerView.xy += position.xy * worldScale;
        gl_Position = projectionMatrix * centerView;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uBaseColor;
      uniform float uTempNorm;
      uniform float uIntensity;
      uniform float uSpikeStrength;
      uniform float uDoppler;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      uniform float uSpecHalpha;
      uniform float uSpecEUV;
      uniform float uSpecCorona;
      uniform float uOpticalFilter;
      uniform float uIllustrated;
      uniform float uLongExposure;
      uniform float uExposure;
      uniform float uWarpBeta;

      varying vec2 vLocal;

      ${NOISE_3D_GLSL}

      void main() {
        float r = length(vLocal);
        if (r >= 1.0) discard;

        float edgeFade = smoothstep(1.0, 0.72, r);
        float core = exp(-r * r * 95.0);
        float aureole = exp(-r * r * 16.0) * 0.34;
        float halo = pow(1.0 / (1.0 + r * r * 18.0), 2.0) * 0.18;

        // Clean circular optical Airy/Moffat PSF (no chunky 4-point cartoon diamond cross!)
        float psf = (core * 1.55 + aureole + halo) * edgeFade * uIntensity;
        float expDim = pow(clamp(uExposure, 0.15, 2.4), 0.55);

        vec3 col = vec3(0.0);
        if (uSpecVisible > 0.002) {
          vec3 coreWhite = mix(uBaseColor, vec3(1.0), clamp(core * 0.78, 0.0, 0.85));
          col += coreWhite * psf * expDim * uSpecVisible;
        }
        if (uSpecIR > 0.002) {
          float coolBoost = mix(2.2, 0.48, smoothstep(0.28, 1.35, uTempNorm));
          col += vec3(1.0, 0.68, 0.28) * psf * coolBoost * uSpecIR;
        }
        if (uSpecHalpha > 0.002) {
          col += vec3(1.0, 0.22, 0.16) * psf * 0.55 * uSpecHalpha;
        }
        if (uSpecEUV > 0.002) {
          float hotBoost = 0.08 + smoothstep(0.68, 1.6, uTempNorm) * 2.2;
          col += vec3(0.42, 0.78, 1.0) * psf * hotBoost * uSpecEUV;
        }
        if (uSpecCorona > 0.002) {
          col += vec3(1.0, 0.44, 0.18) * psf * 0.65 * uSpecCorona;
        }

        if (uWarpBeta > 0.002) {
          col = dopplerTint(col, uDoppler, smoothstep(0.002, 0.08, uWarpBeta));
        }

        float alpha = clamp(max(max(col.r, col.g), col.b), 0.0, 1.0);
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(col, alpha);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
}

function createLivingStarAssembly(THREE, spectralBus, sharedGeos, opts) {
  const group = new THREE.Group();

  const photoMat = createStarPhotosphereMaterial(THREE, spectralBus, opts);
  const photoMesh = new THREE.Mesh(sharedGeos.starSphere, photoMat);
  photoMesh.frustumCulled = false;
  group.add(photoMesh);

  const coronaMat = createStarCoronaMaterial(THREE, spectralBus, opts);
  const coronaMesh = new THREE.Mesh(sharedGeos.quad, coronaMat);
  coronaMesh.renderOrder = 3;
  coronaMesh.frustumCulled = false;
  group.add(coronaMesh);

  const promMat = createProminenceMaterial(THREE, spectralBus, opts);
  const promMesh = new THREE.Mesh(sharedGeos.prominenceLoops, promMat);
  promMesh.renderOrder = 3;
  promMesh.frustumCulled = false;
  group.add(promMesh);

  const psfMat = createStarPsfMaterial(THREE, spectralBus, opts);
  const psfMesh = new THREE.Mesh(sharedGeos.quad, psfMat);
  psfMesh.renderOrder = -4;
  psfMesh.frustumCulled = false;
  group.add(psfMesh);

  // Rapid rotators spin faster; supergiants turn ponderously
  const spinRate = opts.oblateness
    ? 0.24
    : opts.supergiant || opts.rSolar > 150
      ? 0.012
      : 0.045;

  return {
    group,
    photoMesh,
    photoMat,
    coronaMesh,
    coronaMat,
    promMesh,
    promMat,
    psfMesh,
    psfMat,
    spinRate,
  };
}

// ---------------------------------------------------------------------------
// 4. Exoplanet Procedural Shader + Atmosphere + Circumstellar Debris Disks
// ---------------------------------------------------------------------------

function exoplanetStyleCode(style) {
  if (style === "lava") return 0.0;
  if (style === "rocky") return 1.0;
  if (style === "ocean") return 2.0;
  if (style === "ice") return 3.0;
  return 4.0; // gas
}

function exoplanetTypeLabel(style) {
  if (style === "lava") return "Tidally Heated Lava Exoplanet";
  if (style === "rocky") return "Rocky Terrestrial Exoplanet";
  if (style === "ocean") return "Temperate Ocean Exoplanet";
  if (style === "ice") return "Cryogenic Ice Exoplanet";
  return "Gas Giant Exoplanet";
}

function createExoplanetMaterial(THREE, spectralBus, ep, hostTempK, seed) {
  const baseCol = new THREE.Color(ep.color || 0x8899aa);
  const starRgb = kelvinToLinearRGB(hostTempK);
  const styleId = exoplanetStyleCode(ep.style);

  return new THREE.ShaderMaterial({
    uniforms: buildSpectralUniforms(spectralBus, {
      uBaseColor: { value: baseCol },
      uStarColor: { value: new THREE.Color(starRgb[0], starRgb[1], starRgb[2]) },
      uStarDir: { value: new THREE.Vector3(1, 0, 0) },
      uStyle: { value: styleId },
      uSeed: { value: seed },
    }),
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vUnitPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vUnitPos = normalize(position);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uBaseColor;
      uniform vec3 uStarColor;
      uniform vec3 uStarDir;
      uniform float uStyle;
      uniform float uSeed;
      uniform float uTime;

      varying vec3 vUnitPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      ${NOISE_3D_GLSL}
      ${PLANET_SPECTRAL_GLSL}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uStarDir);
        vec3 V = normalize(vViewDir);
        vec3 p = normalize(vUnitPos);

        float ndl = dot(N, L);
        float diff = smoothstep(-0.08, 0.92, ndl);
        float latAbs = abs(p.y);

        float n1 = fbm3(p * 4.5 + vec3(uSeed * 7.1));
        float n2 = fbm3Low(p * 11.5 - vec3(uSeed * 3.7));
        vec3 albedo = uBaseColor;
        vec3 nightGlow = vec3(0.0);
        float specMask = 0.05;
        float baseHeat = 0.16;
        float internalHeat = 0.08;
        float bandNoise = n2 - 0.5;

        if (uStyle < 0.5) {
          // Lava world (TRAPPIST-1b): dark crust split by incandescent magma rifts
          float crack = 1.0 - smoothstep(0.0, 0.085, abs(n1 - 0.50));
          albedo = mix(uBaseColor * 0.35, uBaseColor * 0.72, n2);
          nightGlow = vec3(1.0, 0.34, 0.06) * crack * (0.85 + 0.35 * sin(uTime * 1.8 + n2 * 6.0));
          baseHeat = 0.62;
          internalHeat = 0.85;
        } else if (uStyle < 1.5) {
          // Rocky cratered terrestrial
          float highlands = smoothstep(0.32, 0.72, n1 * 0.7 + n2 * 0.3);
          albedo = mix(uBaseColor * 0.55, uBaseColor * 1.25, highlands);
          baseHeat = 0.24;
        } else if (uStyle < 2.5) {
          // Temperate ocean world with continents, polar caps, and clouds
          float land = smoothstep(0.51, 0.58, n1);
          float iceCap = smoothstep(0.74, 0.88, latAbs + (n2 - 0.5) * 0.14);
          float clouds = smoothstep(0.54, 0.78, fbm3Low(p * 6.2 + vec3(uTime * 0.015, 0.0, uSeed * 5.0)));
          vec3 oceanCol = uBaseColor * vec3(0.45, 0.78, 1.15);
          vec3 landCol = mix(vec3(0.32, 0.44, 0.26), vec3(0.62, 0.52, 0.38), n2);
          albedo = mix(oceanCol, landCol, land);
          albedo = mix(albedo, vec3(0.92, 0.96, 1.0), iceCap);
          albedo = mix(albedo, vec3(0.96, 0.98, 1.0), clouds * 0.72);
          specMask = (1.0 - land) * (1.0 - clouds) * (1.0 - iceCap) * 0.55;
          baseHeat = 0.28;
        } else if (uStyle < 3.5) {
          // Cryogenic ice world with tectonic fracture lineae
          float lineae = 1.0 - smoothstep(0.0, 0.055, abs(n1 - 0.48));
          albedo = mix(uBaseColor * 1.12, uBaseColor * 0.62, lineae * 0.65);
          specMask = 0.25;
          baseHeat = 0.08;
        } else {
          // Gas giant (AEgir): banded zonal belts & turbulent storms
          float bands = sin(p.y * 20.0 + n1 * 3.2) * 0.5 + 0.5;
          albedo = mix(uBaseColor * 0.68, uBaseColor * 1.28, bands * 0.75 + n2 * 0.25);
          baseHeat = 0.30;
          internalHeat = 0.55;
          bandNoise = bands - 0.5;
        }

        // Specular glint
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 36.0) * specMask * max(0.0, ndl);
        vec3 visCol = albedo * uStarColor * (0.03 + diff * 1.12) + uStarColor * spec * 0.65 + nightGlow;

        float auroraSignal = smoothstep(0.68, 0.90, latAbs) * smoothstep(0.45, 0.80, n2) * (uStyle > 1.5 ? 0.65 : 0.15);
        vec3 finalCol = applySpectralSurface(visCol, albedo, ndl, latAbs, baseHeat, internalHeat, bandNoise, auroraSignal);

        gl_FragColor = vec4(finalCol, 1.0);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: false,
    depthWrite: true,
    depthTest: true,
  });
}

function createAtmosphereShellMaterial(THREE, spectralBus, atmoHex, hostTempK) {
  const atmoCol = new THREE.Color(atmoHex);
  const starRgb = kelvinToLinearRGB(hostTempK);
  return new THREE.ShaderMaterial({
    uniforms: buildSpectralUniforms(spectralBus, {
      uAtmoColor: { value: atmoCol },
      uStarColor: { value: new THREE.Color(starRgb[0], starRgb[1], starRgb[2]) },
      uStarDir: { value: new THREE.Vector3(1, 0, 0) },
    }),
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uAtmoColor;
      uniform vec3 uStarColor;
      uniform vec3 uStarDir;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      uniform float uSpecHalpha;
      uniform float uSpecEUV;
      uniform float uSpecCorona;
      uniform float uOpticalFilter;
      uniform float uIllustrated;

      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(vViewDir);
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.1);
        float day = smoothstep(-0.22, 0.72, dot(N, normalize(uStarDir)));

        vec3 col = vec3(0.0);
        col += uAtmoColor * uStarColor * rim * (0.12 + 0.92 * day) * uSpecVisible;
        col += vec3(1.0, 0.54, 0.16) * rim * 0.48 * uSpecIR;
        col += vec3(1.0, 0.22, 0.18) * rim * 0.52 * uSpecHalpha;
        col += vec3(0.32, 0.78, 1.0) * rim * (0.45 + 0.75 * day) * uSpecEUV;
        col += vec3(1.0, 0.42, 0.18) * rim * 0.40 * uSpecCorona;

        float alpha = clamp(max(max(col.r, col.g), col.b), 0.0, 0.92);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
  });
}

function createDebrisDiskMesh(THREE, spectralBus, diskCfg, hostTempK, seed) {
  const innerRatio = Math.max(0.05, Math.min(0.95, diskCfg.innerAu / diskCfg.outerAu));
  const geo = new THREE.RingGeometry(innerRatio, 1.0, 128, 3);
  geo.rotateX(-Math.PI / 2);

  const starRgb = kelvinToLinearRGB(hostTempK);
  const mat = new THREE.ShaderMaterial({
    uniforms: buildSpectralUniforms(spectralBus, {
      uInnerRatio: { value: innerRatio },
      uStarColor: { value: new THREE.Color(starRgb[0], starRgb[1], starRgb[2]) },
      uSeed: { value: seed },
    }),
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uInnerRatio;
      uniform vec3 uStarColor;
      uniform float uSeed;
      uniform float uTime;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      uniform float uSpecHalpha;
      uniform float uSpecEUV;
      uniform float uSpecCorona;
      uniform float uOpticalFilter;
      uniform float uIllustrated;

      varying vec3 vLocalPos;

      void main() {
        float r = length(vLocalPos.xz);
        float t = clamp((r - uInnerRatio) / max(1.0 - uInnerRatio, 0.001), 0.0, 1.0);
        float radialProfile = sin(t * 3.14159265359);
        radialProfile = pow(max(radialProfile, 0.0), 0.72);

        float ang = atan(vLocalPos.z, vLocalPos.x);
        float ringlets = 0.68 + 0.32 * sin(t * 26.0 + uSeed * 9.0) * cos(t * 11.0 - uSeed * 4.0);
        float clumps = 0.76 + 0.24 * sin(ang * 3.0 + uSeed * 6.0 - uTime * 0.03)
                             * sin(ang * 7.0 - t * 5.0 + uSeed * 2.0);
        float density = radialProfile * ringlets * clumps;

        vec3 col = vec3(0.0);
        // Visible: delicate icy/dusty scattered starlight ring
        col += mix(vec3(0.72, 0.78, 0.88), uStarColor, 0.55) * density * 0.34 * uSpecVisible;
        // Infrared: JWST MIRI glowing warm thermal dust belt!
        col += mix(vec3(0.95, 0.36, 0.08), vec3(1.0, 0.80, 0.32), radialProfile) * density * 0.92 * uSpecIR;
        col += vec3(0.92, 0.22, 0.16) * density * 0.24 * uSpecHalpha;
        col += vec3(0.18, 0.42, 0.85) * density * 0.10 * uSpecEUV;
        col += vec3(1.0, 0.40, 0.16) * density * 0.32 * uSpecCorona;

        float alpha = clamp(max(max(col.r, col.g), col.b), 0.0, 0.9);
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(col, alpha);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return mesh;
}

function createStdExoMagnetosphere(THREE, spectralBus, style) {
  const palette = style === "lava"
    ? [0xd97706, 0xfb7185]
    : style === "gas"
      ? [0x312e81, 0x60a5fa]
      : style === "ice"
        ? [0x0e7490, 0x99f6e4]
        : [0x1d4ed8, 0x38bdf8];
  const group = new THREE.Group();
  group.visible = false;
  const uFade = { value: 0.0 };
  const uColA = { value: new THREE.Color(palette[0]) };
  const uColB = { value: new THREE.Color(palette[1]) };
  const segs = 28;
  const pos = [];
  const meta = [];
  for (let i = 0; i < 36; i++) {
    const az = (i / 36) * Math.PI * 2;
    const L = 2.1 + (i % 3) * 1.15;
    const minT = Math.asin(Math.min(0.96, Math.sqrt(1.03 / L)));
    const ca = Math.cos(az), sa = Math.sin(az);
    const stretch = sa > 0 ? 1.45 : 0.72;
    let prev = null;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const th = minT + u * (Math.PI - 2 * minT);
      const st = Math.sin(th), ct = Math.cos(th);
      const r = L * st * st;
      const pt = [r * st * ca, r * ct, r * st * sa * stretch];
      if (prev) {
        pos.push(...prev, ...pt);
        meta.push((s - 1) / segs, u);
      }
      prev = pt;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aU", new THREE.Float32BufferAttribute(meta, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: spectralBus.uniforms.uTime, uFade, uColA, uColB },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float aU;
      uniform float uTime;
      varying float vA;
      varying float vU;
      void main() {
        float foot = smoothstep(0.0, 0.16, aU) * smoothstep(1.0, 0.84, aU);
        float pulse = 0.72 + 0.28 * sin(aU * 6.283 - uTime * 1.6);
        vA = foot * pulse * 0.56;
        vU = aU;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uFade;
      uniform vec3 uColA;
      uniform vec3 uColB;
      varying float vA;
      varying float vU;
      void main() {
        float a = vA * clamp(uFade, 0.0, 1.0);
        if (a < 0.008) discard;
        vec3 col = mix(uColA, uColB, sin(vU * 3.14159));
        gl_FragColor = vec4(col * a * 1.4, a);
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
  return { group, uFade };
}

function createOrbitLoopLine(THREE, colorHex, opacity = 0.24) {
  const segs = 128;
  const pts = new Float32Array(segs * 3);
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts[i * 3] = Math.cos(a);
    pts[i * 3 + 1] = 0;
    pts[i * 3 + 2] = -Math.sin(a);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pts, 3));
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const line = new THREE.LineLoop(geo, mat);
  line.renderOrder = 2;
  line.frustumCulled = false;
  return line;
}

// Compute tilted orbital offset vector in km for a circular orbit in a host star's local plane.
function evalLocalOrbitKm(radiusKm, angleRad, incRad, nodeRad, outKm) {
  const xOrb = radiusKm * Math.cos(angleRad);
  const zOrb = -radiusKm * Math.sin(angleRad);
  const cosI = Math.cos(incRad);
  const sinI = Math.sin(incRad);
  const cosN = Math.cos(nodeRad);
  const sinN = Math.sin(nodeRad);

  // Tilt around X by incRad, then rotate around Y by nodeRad
  const y1 = -zOrb * sinI;
  const z1 = zOrb * cosI;
  outKm[0] = xOrb * cosN + z1 * sinN;
  outKm[1] = y1;
  outKm[2] = -xOrb * sinN + z1 * cosN;
  return outKm;
}

// ---------------------------------------------------------------------------
// Main Export: createSkyAndStars(THREE, scene, loadTexture, spectralBus)
// ---------------------------------------------------------------------------

export function createSkyAndStars(THREE, scene, loadTexture, spectralBus) {
  const galQuat = createGalacticToEclipticQuaternion(THREE);
  const galMat4 = new THREE.Matrix4().makeRotationFromQuaternion(galQuat);
  const galToEclMat3 = new THREE.Matrix3().setFromMatrix4(galMat4);
  const eclToGalMat3 = galToEclMat3.clone().transpose();

  // Sky root remains locked at origin (0, 0, 0) in floating-origin camera space
  const skyRoot = new THREE.Group();
  skyRoot.name = "MilkyWaySkyRoot";
  scene.add(skyRoot);

  const skyDome = createMilkyWayDome(THREE, loadTexture, spectralBus, galQuat, galToEclMat3, eclToGalMat3);
  skyRoot.add(skyDome);

  // All background stars are rendered from the real 109,644-star HYG/Hipparcos 3D catalog (`real-stars.js`), ZERO fake dots!

  // Shared geometries for the Hero Living Convective Star Engine & Exoplanets
  const sharedGeos = {
    starSphere: new THREE.SphereGeometry(1, 64, 48),
    exoSphere: new THREE.SphereGeometry(1, 48, 36),
    atmoSphere: new THREE.SphereGeometry(1.045, 40, 28),
    quad: new THREE.PlaneGeometry(2, 2),
    prominenceLoops: createProminenceLoopGeometry(THREE),
  };

  // --- Sun (Sol) ---
  const sunAssembly = createLivingStarAssembly(THREE, spectralBus, sharedGeos, {
    tempK: 5778,
    rSolar: 1.0,
    seed: 0.42,
  });
  sunAssembly.group.name = "Star_Sun";
  scene.add(sunAssembly.group);

  const sunRecord = {
    id: "sun",
    name: "Sun (Sol)",
    type: "G2V Main-Sequence Star",
    posKm: [0, 0, 0],
    radiusKm: SUN_RADIUS_KM,
    tempK: 5778,
    rSolar: 1.0,
    group: sunAssembly.group,
    isStar: true,
    desc: "G2V yellow dwarf at the center of the Solar System; 99.86% of total system mass, radiating 3.828×10²⁶ W.",
    _assembly: sunAssembly,
    _earthMag: -26.74,
    _earthDistKm: AU_KM,
  };

  const stars = [];
  const starsById = new Map();
  const exoplanets = [];

  starsById.set("sun", sunRecord);

  // --- All 27 Named Milky Way Stars + Companions + Debris Disks + Exoplanets ---
  for (let i = 0; i < NAMED_STARS.length; i++) {
    const cfg = NAMED_STARS[i];
    const seed = hashString(cfg.id);
    const parsedMag = parseFloat(cfg.mag);
    const earthMag = Number.isFinite(parsedMag) ? parsedMag : 4.0;

    const assembly = createLivingStarAssembly(THREE, spectralBus, sharedGeos, {
      tempK: cfg.tempK,
      rSolar: cfg.rSolar,
      oblateness: cfg.oblateness || 0.0,
      gravityDarkening: cfg.gravityDarkening || 0.0,
      supergiant: Boolean(cfg.supergiant),
      pulse: Boolean(cfg.pulse),
      seed,
    });
    assembly.group.name = `Star_${cfg.id}`;
    scene.add(assembly.group);

    // Deterministic system plane inclination & ascending node
    const sysIncRad = (seed - 0.5) * 0.95;
    const sysNodeRad = seed * Math.PI * 2;
    const sysQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(sysIncRad, sysNodeRad, 0, "YXZ"));

    // Binary companion (true 1:1 AU orbit around host)
    const companions = [];
    let maxFeatureAu = 0.0;

    if (cfg.companion) {
      const comp = cfg.companion;
      maxFeatureAu = Math.max(maxFeatureAu, comp.sepAu);
      const compSeed = hashString(comp.name);
      const compAssembly = createLivingStarAssembly(THREE, spectralBus, sharedGeos, {
        tempK: comp.tempK,
        rSolar: comp.rSolar,
        seed: compSeed,
      });
      compAssembly.group.name = `Star_${slugify(comp.name)}`;
      scene.add(compAssembly.group);

      const compOrbitLine = createOrbitLoopLine(THREE, 0x8ab8e6, 0.22);
      compOrbitLine.quaternion.copy(sysQuat);
      compOrbitLine.visible = false;
      scene.add(compOrbitLine);

      // Estimate companion visual apparent magnitude at Earth from luminosity ratio vs host
      const hostLum = Math.max(1e-8, cfg.rSolar * cfg.rSolar * Math.pow(cfg.tempK / 5778, 4));
      const compLum = Math.max(1e-8, comp.rSolar * comp.rSolar * Math.pow(comp.tempK / 5778, 4));
      const compEarthMag = earthMag - 2.5 * Math.log10(compLum / hostLum);

      const compRecord = {
        id: slugify(comp.name),
        name: comp.name,
        hostId: cfg.id,
        hostName: cfg.name,
        type: comp.rSolar < 0.05 ? "White Dwarf Companion" : "Binary Companion Star",
        posKm: [cfg.posKm[0], cfg.posKm[1], cfg.posKm[2]],
        radiusKm: comp.rSolar * SUN_RADIUS_KM,
        tempK: comp.tempK,
        rSolar: comp.rSolar,
        sepAu: comp.sepAu,
        periodDays: comp.periodDays,
        group: compAssembly.group,
        isStar: true,
        isCompanion: true,
        desc: `Binary companion orbiting ${cfg.name} at ${comp.sepAu} AU (orbital period ${comp.periodDays} days).`,
        _assembly: compAssembly,
        _orbitLine: compOrbitLine,
        _phase0: compSeed * Math.PI * 2,
        _earthMag: compEarthMag,
        _earthDistKm: cfg.distKm,
      };
      companions.push(compRecord);
      starsById.set(compRecord.id, compRecord);
    }

    // Circumstellar debris disk (Vega, Fomalhaut, Epsilon Eridani, Tau Ceti)
    let debrisDiskMesh = null;
    if (cfg.debrisDisk) {
      maxFeatureAu = Math.max(maxFeatureAu, cfg.debrisDisk.outerAu);
      debrisDiskMesh = createDebrisDiskMesh(THREE, spectralBus, cfg.debrisDisk, cfg.tempK, seed);
      debrisDiskMesh.quaternion.copy(sysQuat);
      debrisDiskMesh.visible = false;
      scene.add(debrisDiskMesh);
    }

    // Real exoplanets in true 1:1 AU orbits (Proxima d/b, AEgir, TRAPPIST-1 b-h)
    const starExoplanets = [];
    if (Array.isArray(cfg.exoplanets)) {
      for (let eIdx = 0; eIdx < cfg.exoplanets.length; eIdx++) {
        const ep = cfg.exoplanets[eIdx];
        maxFeatureAu = Math.max(maxFeatureAu, ep.aAu);
        const epSeed = hashString(ep.name);
        const epGroup = new THREE.Group();
        epGroup.name = `Exoplanet_${slugify(ep.name)}`;
        epGroup.visible = false;
        scene.add(epGroup);

        const epMat = createExoplanetMaterial(THREE, spectralBus, ep, cfg.tempK, epSeed);
        const epMesh = new THREE.Mesh(sharedGeos.exoSphere, epMat);
        epMesh.frustumCulled = false;
        epGroup.add(epMesh);

        let atmoMat = null;
        if (ep.atmo) {
          atmoMat = createAtmosphereShellMaterial(THREE, spectralBus, ep.atmo, cfg.tempK);
          const atmoMesh = new THREE.Mesh(sharedGeos.atmoSphere, atmoMat);
          atmoMesh.renderOrder = 2;
          atmoMesh.frustumCulled = false;
          epGroup.add(atmoMesh);
        }

        const epMag = createStdExoMagnetosphere(THREE, spectralBus, ep.style);
        epGroup.add(epMag.group);

        const orbitLine = createOrbitLoopLine(THREE, ep.atmo || ep.color || 0x7ca2c8, 0.24);
        orbitLine.quaternion.copy(sysQuat);
        orbitLine.visible = false;
        scene.add(orbitLine);

        const epRecord = {
          id: slugify(ep.name),
          name: ep.name,
          hostId: cfg.id,
          hostName: cfg.name,
          type: exoplanetTypeLabel(ep.style),
          posKm: [cfg.posKm[0], cfg.posKm[1], cfg.posKm[2]],
          radiusKm: ep.rKm,
          aAu: ep.aAu,
          periodDays: ep.periodDays,
          style: ep.style,
          group: epGroup,
          isExoplanet: true,
          desc: `${exoplanetTypeLabel(ep.style)} orbiting ${cfg.name} at ${ep.aAu} AU (period ${ep.periodDays} days).`,
          _mesh: epMesh,
          _mat: epMat,
          _atmoMat: atmoMat,
          _mag: epMag,
          _orbitLine: orbitLine,
          _phase0: (eIdx * 1.6180339 + epSeed) * Math.PI * 2,
        };
        starExoplanets.push(epRecord);
        exoplanets.push(epRecord);
      }
    }

    const starRecord = {
      id: cfg.id,
      name: cfg.name,
      type: cfg.spec,
      cfg,
      posKm: [cfg.posKm[0], cfg.posKm[1], cfg.posKm[2]],
      radiusKm: cfg.radiusKm,
      tempK: cfg.tempK,
      rSolar: cfg.rSolar,
      group: assembly.group,
      isStar: true,
      desc: cfg.desc,
      companions,
      exoplanets: starExoplanets,
      _assembly: assembly,
      _earthMag: earthMag,
      _earthDistKm: cfg.distKm,
      _sysIncRad: sysIncRad,
      _sysNodeRad: sysNodeRad,
      _debrisDisk: debrisDiskMesh,
      _maxFeatureAu: maxFeatureAu,
    };

    stars.push(starRecord);
    starsById.set(cfg.id, starRecord);
  }

  // Reusable scratch vectors (zero per-frame heap allocations)
  const _projPos = new THREE.Vector3();
  const _exoPos = new THREE.Vector3();
  const _starDir = new THREE.Vector3();
  const _plusZ = new THREE.Vector3(0, 0, 1);
  const _orbOffsetKm = [0, 0, 0];
  let smoothMag = 0.0;

  function updateSingleStar(
    record,
    dt,
    anchorPosKm,
    camOffsetKm,
    kmPerUnit,
    magBoost,
    spectralActive,
    isActiveTarget,
    warpBeta,
    warpDir,
    orreryBlend,
  ) {
    const asm = record._assembly;
    const proj = projectToRender(record.posKm, anchorPosKm, camOffsetKm, kmPerUnit, _projPos);
    asm.group.position.copy(_projPos);

    const distKm = Math.max(proj.distKm, record.radiusKm * 1.001);
    const angRad = record.radiusKm / distKm;
    const isSun = record.id === "sun";
    const illus = spectralBus.uniforms.uIllustrated ? spectralBus.uniforms.uIllustrated.value : 0.0;
    const sunIllus = isSun ? (orreryBlend !== undefined ? orreryBlend : illus) : 0.0;
    const baseRenderRadius = record.radiusKm * proj.renderScale;
    const posDistUnits = Math.max(1e-4, _projPos.length());

    // In Illustrated mode, only the Sun scales as the central textbook orb inside the overview.
    // Distant named stars stay crisp normal background stars instead of giant glowing balls.
    let renderRadius = baseRenderRadius;
    let sunOverviewFade = 0.0;
    if (isSun && sunIllus > 0.002) {
      sunOverviewFade = Math.max(0, Math.min(1, (distKm / AU_KM - 0.35) / 0.65));
      const textbookSunKm = Math.min(AU_KM * 0.21, Math.max(record.radiusKm, distKm * 0.06));
      const targetSunR = Math.max(baseRenderRadius, textbookSunKm * proj.renderScale);
      renderRadius = baseRenderRadius + (targetSunR - baseRenderRadius) * sunIllus * sunOverviewFade;
    }

    // Show 3D convective photosphere + corona when disk subtends >= ~1.2 arcmin, targeted close-up, or Sun in textbook overview.
    const show3D = (isSun && sunIllus * sunOverviewFade > 0.05) || angRad > 0.00035 || (isActiveTarget && distKm < record.radiusKm * 4500);
    asm.photoMesh.visible = show3D;
    asm.coronaMesh.visible = show3D;

    if (show3D) {
      asm.photoMesh.scale.setScalar(renderRadius);
      asm.photoMesh.rotation.y += dt * asm.spinRate;

      const coronaMult = isSun && sunIllus * sunOverviewFade > 0.002
        ? CORONA_SCALE_MULT + (3.6 - CORONA_SCALE_MULT) * (sunIllus * sunOverviewFade)
        : CORONA_SCALE_MULT;
      asm.coronaMesh.scale.setScalar(renderRadius * coronaMult);
      asm.coronaMat.uniforms.uMagBoost.value = magBoost;

      // Arched 3D magnetic prominence loops appear up close or when H-alpha/EUV/Corona/Mag is active
      const prox = Math.max(0, Math.min(1, (angRad - 0.008) / 0.045));
      const showProm = angRad > 0.003 && (prox > 0.01 || spectralActive || magBoost > 0.02);
      asm.promMesh.visible = showProm;
      if (showProm) {
        asm.promMesh.scale.setScalar(renderRadius);
        asm.promMesh.rotation.y = asm.photoMesh.rotation.y;
        asm.promMat.uniforms.uProximity.value = prox;
        asm.promMat.uniforms.uMagBoost.value = magBoost;
      }
    } else {
      asm.promMesh.visible = false;
    }

    // Physical inverse-square apparent magnitude -> crisp pinpoint PSF glare fading seamlessly into 3D star.
    // Only suppress the Sun's PSF spike during textbook overview; distant stars stay crisp pinpoints.
    const basePsfFade = angRad < 0.003 ? 1.0 : Math.max(0.0, 1.0 - (angRad - 0.003) / 0.022);
    const psfFade = isSun ? basePsfFade * (1.0 - sunIllus * sunOverviewFade) : basePsfFade;
    if (psfFade > 0.004) {
      const distRatio = Math.max(1e-9, distKm / record._earthDistKm);
      const appMag = record._earthMag + 5.0 * Math.log10(distRatio);

      // Map visual magnitude cleanly to optical PSF brightness & angular size
      const magStrength = Math.max(0.0, Math.min(1.8, (6.4 - appMag) * 0.145));
      const isDimFarStar = appMag > 6.2 && !isActiveTarget;
      const intensity = isDimFarStar
        ? Math.max(0.06, Math.exp(-(appMag - 6.2) * 0.35) * 0.28)
        : Math.max(0.18, magStrength);

      const psfAngRad = Math.max(0.0038, Math.min(0.036, 0.0042 + Math.max(0.0, 3.8 - appMag) * 0.0026));
      const spikeStrength = Math.max(0.0, Math.min(1.0, (2.2 - appMag) * 0.24));

      asm.psfMesh.visible = true;
      asm.psfMesh.scale.setScalar(Math.max(1e-4, _projPos.length()) * psfAngRad);
      asm.psfMat.uniforms.uIntensity.value = intensity * psfFade;
      asm.psfMat.uniforms.uSpikeStrength.value = spikeStrength;

      // Relativistic Doppler shift on distant star glare only during interstellar warp
      if (warpBeta > 0.002 && posDistUnits > 0.01) {
        _starDir.copy(_projPos).divideScalar(posDistUnits);
        const cosT = _starDir.dot(warpDir);
        const invGamma = Math.sqrt(Math.max(1.0 - warpBeta * warpBeta, 1e-4));
        asm.psfMat.uniforms.uDoppler.value = invGamma / Math.max(1.0 - warpBeta * cosT, 0.02);
      } else {
        asm.psfMat.uniforms.uDoppler.value = 1.0;
      }
    } else {
      asm.psfMesh.visible = false;
    }

    return proj;
  }

  // Dynamic on-the-spot 3D living star builder for ANY of the 109,644 real catalog stars!
  function createDynamicStarMesh(cfg) {
    const seed = ((cfg.tempK || 5778) * 0.0137 + (cfg.rSolar || 1) * 0.71) % 97.3;
    const asm = createLivingStarAssembly(THREE, spectralBus, sharedGeos, {
      tempK: cfg.tempK,
      rSolar: cfg.rSolar,
      oblateness: cfg.oblateness || 0,
      gravityDarkening: cfg.gravityDarkening || 0,
      supergiant: cfg.supergiant || false,
      pulse: cfg.pulse || false,
      seed,
    });
    scene.add(asm.group);
    asm.spinRate = cfg.oblateness > 0 ? 0.14 : cfg.supergiant ? 0.012 : 0.04;
    const record = {
      id: cfg.id,
      cfg,
      name: cfg.name,
      type: cfg.type || cfg.spec,
      desc: cfg.desc,
      isStar: true,
      posKm: [...cfg.posKm],
      radiusKm: cfg.radiusKm,
      tempK: cfg.tempK,
      colorCss: cfg.colorCss,
      group: asm.group,
      _assembly: asm,
      dispose: () => {
        scene.remove(asm.group);
        asm.photoMat?.dispose?.();
        asm.coronaMat?.dispose?.();
        asm.promMat?.dispose?.();
        asm.psfMat?.dispose?.();
      },
    };
    return record;
  }

  function updateDynamicStar(starObj, jd, dt, anchorPosKm, camOffsetKm, kmPerUnit, showMag) {
    if (!starObj || !starObj._assembly) return;
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const u = spectralBus.uniforms;
    const spectralActive = u.uSpecHalpha.value > 0.02 || u.uSpecEUV.value > 0.02 || (u.uOcculter && u.uOcculter.value > 0.02);
    updateSingleStar(
      starObj,
      safeDt,
      anchorPosKm,
      camOffsetKm,
      kmPerUnit,
      showMag ? 1.0 : 0.0,
      spectralActive,
      true,
      u.uWarpBeta.value,
      u.uWarpDir.value,
    );
  }

  function update(jd, dt, anchorPosKm, camOffsetKm, kmPerUnit, showMag, activeTarget, orreryBlend) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const activeId = typeof activeTarget === "string"
      ? activeTarget
      : (activeTarget && activeTarget.id) || null;

    const targetMag = showMag ? 1.0 : 0.0;
    smoothMag += (targetMag - smoothMag) * (1 - Math.exp(-safeDt * 8.0));
    if (Math.abs(smoothMag - targetMag) < 0.001) smoothMag = targetMag;

    const u = spectralBus.uniforms;
    const spectralActive =
      u.uSpecHalpha.value > 0.02 ||
      u.uSpecEUV.value > 0.02 ||
      (u.uOcculter && u.uOcculter.value > 0.02);
    const warpBeta = u.uWarpBeta.value;
    const warpDir = u.uWarpDir.value;
    const daysSinceJ2000 = jd - J2000_JD;

    // 1. Update Sun (Sol)
    updateSingleStar(
      sunRecord,
      safeDt,
      anchorPosKm,
      camOffsetKm,
      kmPerUnit,
      smoothMag,
      spectralActive,
      activeId === "sun",
      warpBeta,
      warpDir,
      orreryBlend,
    );

    // 2. Update all 27 Named Milky Way Stars + Companions + Debris Disks + Exoplanets
    for (let i = 0; i < stars.length; i++) {
      const star = stars[i];
      const hostIsActive = activeId === star.id;
      const hostProj = updateSingleStar(
        star,
        safeDt,
        anchorPosKm,
        camOffsetKm,
        kmPerUnit,
        smoothMag,
        spectralActive,
        hostIsActive,
        warpBeta,
        warpDir,
      );

      if (star._maxFeatureAu <= 0) continue;

      // Check if camera is within the host star's local system neighborhood
      const systemReachKm = Math.max(400 * AU_KM, star._maxFeatureAu * 180 * AU_KM);
      let childActive = hostIsActive;
      if (!childActive && activeId) {
        for (let c = 0; c < star.companions.length; c++) {
          if (star.companions[c].id === activeId) childActive = true;
        }
        for (let e = 0; e < star.exoplanets.length; e++) {
          if (star.exoplanets[e].id === activeId) childActive = true;
        }
      }

      const inSystemNeighborhood = childActive || hostProj.distKm < systemReachKm;

      // Debris disk (Vega, Fomalhaut, Epsilon Eridani, Tau Ceti)
      if (star._debrisDisk) {
        if (inSystemNeighborhood) {
          star._debrisDisk.visible = true;
          star._debrisDisk.position.copy(star.group.position);
          star._debrisDisk.scale.setScalar(star.cfg.debrisDisk.outerAu * AU_KM * hostProj.renderScale);
        } else {
          star._debrisDisk.visible = false;
        }
      }

      // Binary companions
      for (let c = 0; c < star.companions.length; c++) {
        const comp = star.companions[c];
        if (!inSystemNeighborhood) {
          comp.group.visible = false;
          comp._orbitLine.visible = false;
          continue;
        }
        comp.group.visible = true;
        const orbRadKm = comp.sepAu * AU_KM;
        const theta = comp._phase0 + (daysSinceJ2000 / comp.periodDays) * Math.PI * 2;
        evalLocalOrbitKm(orbRadKm, theta, star._sysIncRad, star._sysNodeRad, _orbOffsetKm);
        comp.posKm[0] = star.posKm[0] + _orbOffsetKm[0];
        comp.posKm[1] = star.posKm[1] + _orbOffsetKm[1];
        comp.posKm[2] = star.posKm[2] + _orbOffsetKm[2];

        updateSingleStar(
          comp,
          safeDt,
          anchorPosKm,
          camOffsetKm,
          kmPerUnit,
          smoothMag,
          spectralActive,
          activeId === comp.id,
          warpBeta,
          warpDir,
        );

        const showOrbit = hostProj.distKm < orbRadKm * 45;
        comp._orbitLine.visible = showOrbit;
        if (showOrbit) {
          comp._orbitLine.position.copy(star.group.position);
          comp._orbitLine.scale.setScalar(orbRadKm * hostProj.renderScale);
        }
      }

      // Exoplanets
      for (let e = 0; e < star.exoplanets.length; e++) {
        const ep = star.exoplanets[e];
        const epReachKm = Math.max(12 * AU_KM, ep.aAu * 90 * AU_KM);
        const showEp = activeId === ep.id || (inSystemNeighborhood && hostProj.distKm < epReachKm);

        if (!showEp) {
          ep.group.visible = false;
          ep._orbitLine.visible = false;
          continue;
        }

        const orbRadKm = ep.aAu * AU_KM;
        const theta = ep._phase0 + (daysSinceJ2000 / ep.periodDays) * Math.PI * 2;
        evalLocalOrbitKm(orbRadKm, theta, star._sysIncRad, star._sysNodeRad, _orbOffsetKm);
        ep.posKm[0] = star.posKm[0] + _orbOffsetKm[0];
        ep.posKm[1] = star.posKm[1] + _orbOffsetKm[1];
        ep.posKm[2] = star.posKm[2] + _orbOffsetKm[2];

        const epProj = projectToRender(ep.posKm, anchorPosKm, camOffsetKm, kmPerUnit, _exoPos);
        const epRenderR = ep.radiusKm * epProj.renderScale;

        ep.group.visible = true;
        ep.group.position.copy(_exoPos);
        ep.group.scale.setScalar(epRenderR);
        ep._mesh.rotation.y += safeDt * 0.08;
        if (ep._mag) {
          ep._mag.group.visible = smoothMag > 0.01;
          if (ep._mag.group.visible) {
            ep._mag.uFade.value = smoothMag;
            _starDir.set(_orbOffsetKm[0], _orbOffsetKm[1], _orbOffsetKm[2]);
            if (_starDir.lengthSq() > 1e-6) {
              _starDir.normalize();
              ep._mag.group.quaternion.setFromUnitVectors(_plusZ, _starDir);
            }
          }
        }

        // Direction from exoplanet toward host star for physically accurate illumination
        _starDir.set(-_orbOffsetKm[0], -_orbOffsetKm[1], -_orbOffsetKm[2]).normalize();
        ep._mat.uniforms.uStarDir.value.copy(_starDir);
        if (ep._atmoMat) {
          ep._atmoMat.uniforms.uStarDir.value.copy(_starDir);
        }

        const showOrbit = hostProj.distKm < orbRadKm * 60;
        ep._orbitLine.visible = showOrbit;
        if (showOrbit) {
          ep._orbitLine.position.copy(star.group.position);
          ep._orbitLine.scale.setScalar(orbRadKm * hostProj.renderScale);
        }
      }
    }
  }

  return {
    skyRoot,
    sunRecord,
    stars,
    starsById,
    exoplanets,
    createDynamicStarMesh,
    updateDynamicStar,
    update,
  };
}
