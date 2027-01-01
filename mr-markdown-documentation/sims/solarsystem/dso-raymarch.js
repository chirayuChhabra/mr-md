// Milky Way deep-sky objects: real ESA/Hubble/JWST celestial sky plates (Layer A)
// seamlessly cross-fading into real-time 3D volumetric radiative-transfer raymarching
// and embedded 3D star clusters (Layer B). Strictly Milky Way objects only.

import {
  DEG2RAD,
  FAR_CLAMP_UNITS,
  kelvinToLinearRGB,
  projectToRender,
} from "./constants.js";
import { MILKY_WAY_DSOS } from "./catalog.js";

// Deterministic PRNG so embedded 3D star clusters remain consistent across sessions.
function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstepJS(edge0, edge1, x) {
  const t = Math.max(0.0, Math.min(1.0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3.0 - 2.0 * t);
}

// ---------------------------------------------------------------------------
// Shared photo shading. The plate (far view) and the photo volume (near view)
// both run the integrated photo colour through this, so the volume seen from
// the Solar System reproduces the plate pixel-for-pixel.
// ---------------------------------------------------------------------------

const DSO_SHADE_GLSL = `
  uniform float uExposure;
  uniform float uSpecVisible;
  uniform float uSpecIR;
  uniform float uSpecHalpha;
  uniform float uSpecEUV;
  uniform float uSpecCorona;
  uniform float uOpticalFilter;
  uniform float uLongExposure;
  uniform float uSensitivityEv;
  uniform float uEyeVis;
  uniform float uIsEmission;
  uniform float uIsSNR;
  uniform float uIsGlobular;
  uniform vec3 uColIR;
  uniform float uAspect;

  // Plate is square; the photo keeps its aspect ratio inside it ("contain" fit).
  vec2 photoFit() {
    return vec2(min(uAspect, 1.0), min(1.0 / uAspect, 1.0));
  }

  float photoEdge(vec2 uv) {
    return smoothstep(0.0, 0.06, uv.x) * smoothstep(0.0, 0.06, 1.0 - uv.x)
         * smoothstep(0.0, 0.06, uv.y) * smoothstep(0.0, 0.06, 1.0 - uv.y);
  }

  vec3 irRamp(float t, vec3 tint) {
    t = clamp(t, 0.0, 1.0);
    vec3 c0 = vec3(0.04, 0.01, 0.02);
    vec3 c1 = vec3(0.46, 0.14, 0.05);
    vec3 c2 = mix(vec3(0.96, 0.50, 0.14), tint, 0.55);
    vec3 c3 = vec3(1.00, 0.90, 0.64);
    if (t < 0.35) return mix(c0, c1, t / 0.35);
    if (t < 0.72) return mix(c1, c2, (t - 0.35) / 0.37);
    return mix(c2, c3, (t - 0.72) / 0.28);
  }

  vec3 dsoRolloff(vec3 col, float knee) {
    float m = max(col.r, max(col.g, col.b));
    if (m <= 0.0001) return vec3(0.0);
    return col * (knee / (m + knee));
  }

  vec3 dsoShade(vec3 raw) {
    // Key out the black astrophoto sky floor while keeping faint H-alpha wings.
    float lum = dot(raw, vec3(0.2126, 0.7152, 0.0722));
    float maxC = max(raw.r, max(raw.g, raw.b));
    float bgKey = smoothstep(0.03, 0.14, max(lum, maxC * 0.72));
    if (bgKey <= 0.001) return vec3(0.0);

    vec3 clean = max(raw - vec3(0.024), vec3(0.0)) / 0.976;
    float ev = clamp(uSensitivityEv, -5.0, 5.0);
    float dsoSens = ev < 0.0 ? mix(0.28, 1.0, (ev + 5.0) / 5.0) : 1.0 + ev * 0.14;
    vec3 outCol = vec3(0.0);

    // Eye: faint nebulae are invisible, bright ones are pale scotopic mist.
    // Long exposure: full-colour calibrated astrophoto.
    if (uSpecVisible > 0.002) {
      float darkAdapt = smoothstep(0.58, 1.05, uExposure) * (1.0 - uOpticalFilter);
      vec3 eyeMist = vec3(0.76, 0.88, 0.85) * pow(max(lum, 0.0001), 1.15) * (0.40 * uEyeVis * darkAdapt);
      vec3 astroVis = pow(max(clean, vec3(0.0001)), vec3(1.10)) * (1.16 * clamp(uExposure, 0.65, 2.2));
      astroVis = astroVis / (vec3(1.0) + astroVis * 0.26);
      outCol += mix(eyeMist, astroVis, uLongExposure) * uSpecVisible;
    }

    if (uSpecIR > 0.002) {
      float warmLift = pow(max(max(lum, clean.r * 0.85), 0.0001), 0.72);
      vec3 irCol = irRamp(warmLift * 1.12, uColIR) * mix(1.18, 1.02, uIsGlobular) * dsoSens;
      outCol += dsoRolloff(irCol, 1.25) * uSpecIR;
    }

    if (uSpecHalpha > 0.002) {
      float redBias = clamp(clean.r * 0.78 + clean.b * 0.14 + lum * 0.26, 0.0, 1.4);
      vec3 haCol = vec3(1.0, 0.14, 0.13) * pow(max(redBias, 0.0001), 0.92) * mix(0.14, 1.38, uIsEmission) * dsoSens;
      outCol += dsoRolloff(haCol, 1.18) * uSpecHalpha;
    }

    if (uSpecEUV > 0.002) {
      float hotBias = clamp(clean.b * 0.65 + clean.g * 0.35 + lum * 0.25, 0.0, 1.4);
      float coreAccent = smoothstep(0.32, 0.95, hotBias);
      vec3 euvCol = mix(vec3(0.22, 0.48, 1.0), vec3(0.68, 0.44, 1.0), coreAccent)
                  * pow(max(hotBias, 0.0001), 0.95) * mix(0.28, 1.75, uIsSNR) * dsoSens;
      if (uIsGlobular > 0.5) euvCol *= 0.42;
      outCol += dsoRolloff(euvCol, 1.25) * uSpecEUV;
    }

    if (uSpecCorona > 0.002) {
      outCol += vec3(0.86, 0.24, 0.14) * lum * 0.42 * uSpecCorona;
    }

    return outCol * bgKey;
  }
`;

// ---------------------------------------------------------------------------
// Layer A: real Hubble/JWST sky plate (far view, camera-facing billboard)
// ---------------------------------------------------------------------------

const PLATE_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PLATE_FRAGMENT_SHADER = `
  uniform sampler2D uMap;
  uniform float uCloseFade;
  ${DSO_SHADE_GLSL}
  varying vec2 vUv;

  void main() {
    if (uCloseFade <= 0.002) discard;

    vec2 q = (vUv - 0.5) * 2.0;
    float r = length(q);
    if (r >= 1.0) discard;
    vec2 uv = 0.5 + 0.5 * q / photoFit();
    if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) discard;

    float geo = (1.0 - smoothstep(0.46, 0.98, r)) * photoEdge(uv);
    vec3 col = dsoShade(texture2D(uMap, uv).rgb * geo);
    if (dot(col, col) < 1e-8) discard;
    gl_FragColor = vec4(col * uCloseFade, 1.0);
  }
`;

// ---------------------------------------------------------------------------
// Layer B: true 3D volumetric radiative-transfer nebula (near view)
//
// Each gaseous nebula is reconstructed from its starless Hubble/JWST photo
// into an actual 3D RGBA Data3DTexture (linear emission RGB + Beer-Lambert
// dust extinction A), using:
//   - star separation (photo stars become real 3D point stars, never streaks),
//   - archetype 3D topology + distance-transform cylindrical inflation,
//   - 3D curl advection & isotropic 3D turbulence, and
//   - radiative-transfer column matching so Earth-axis views match the plate.
// High-frequency 3D ridged noise in the raymarcher keeps all 360° angles sharp,
// while subtle starless photo micro-detail preserves Hubble crispness on-axis.
// ---------------------------------------------------------------------------

const NEBULA_VOLUME_VERTEX_SHADER = `
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PHOTO_VOLUME_FRAGMENT_SHADER = `
  precision highp sampler3D;
  uniform vec3 uCenterWorld;
  uniform mat3 uInvRot;
  uniform float uInvScale;
  uniform float uVolFade;
  uniform float uSeed;
  uniform vec3 uLightPos;
  uniform sampler3D uVolume;
  uniform sampler3D uNoise;
  uniform sampler2D uGasMap;
  ${DSO_SHADE_GLSL}
  varying vec3 vLocalPos;

  const int STEPS = 84;
  const float EMIT_SCALE = 2.8;
  const float DUST_SCALE = 5.2;

  float ign(vec2 xy) {
    return fract(52.9829189 * fract(dot(xy, vec2(0.06711056, 0.00583715))));
  }

  void main() {
    if (uVolFade <= 0.002) discard;

    vec3 ro = uInvRot * (cameraPosition - uCenterWorld) * uInvScale;
    vec3 rd = normalize(vLocalPos - ro);

    float b = dot(ro, rd);
    float h = b * b - (dot(ro, ro) - 1.0);
    if (h < 0.0) discard;

    float sqrtH = sqrt(h);
    float tStart = max(0.0, -b - sqrtH);
    float tEnd = -b + sqrtH;
    if (tEnd <= tStart + 1e-4) discard;

    float dt = (tEnd - tStart) / float(STEPS);
    float t = tStart + dt * ign(gl_FragCoord.xy);

    float cosZ = abs(rd.z);
    // Crisp starless photo detail near Earth axis hands off smoothly to sculpted 3D wisps off-axis.
    float frontWeight = smoothstep(0.48, 0.92, cosZ);
    // Perspective-stable plane UV along this ray prevents radial zoom-blur on thick clouds.
    float tPlane = abs(rd.z) > 0.15 ? clamp(-ro.z / rd.z, tStart, tEnd) : 0.5 * (tStart + tEnd);
    vec2 uvPlane = (ro + rd * tPlane).xy * 0.5 + 0.5;
    vec3 frontDetailRatio = vec3(1.0);
    if (frontWeight > 0.01 && uvPlane.x > 0.0 && uvPlane.x < 1.0 && uvPlane.y > 0.0 && uvPlane.y < 1.0) {
      vec3 gHi = textureLod(uGasMap, uvPlane, 0.0).rgb;
      vec3 gLo = textureLod(uGasMap, uvPlane, 2.8).rgb;
      frontDetailRatio = clamp((gHi + vec3(0.014)) / (gLo + vec3(0.014)), vec3(0.28), vec3(2.65));
    }

    // In Infrared, dust becomes mostly transparent (like JWST NIRCam vs Hubble).
    float dustOp = mix(1.0, 0.16, uSpecIR) * mix(1.0, 0.32, uSpecEUV);
    float angleGain = 1.0 + 0.12 * (1.0 - cosZ);
    vec3 seedOff = vec3(uSeed * 0.73, uSeed * 0.37, uSeed * 0.91);

    vec3 accumEmit = vec3(0.0);
    float transmittance = 1.0;

    for (int i = 0; i < STEPS; i++) {
      vec3 p = ro + rd * t;
      t += dt;

      vec3 uvw = p * 0.5 + 0.5;
      vec4 v = texture(uVolume, uvw);
      float rawSig = v.r + v.g + v.b + v.a;
      if (rawSig < 0.010) continue;

      // Soft near-camera fade when flying directly inside the nebula.
      float nearCam = smoothstep(0.02, 0.15, t);

      vec3 emit = (v.rgb * v.rgb) * EMIT_SCALE;
      float dust = (v.a * v.a) * DUST_SCALE;

      // Domain-warped 3D multi-scale ridged filaments + volumetric edge erosion (isotropic in X, Y, Z).
      float nWarp = texture(uNoise, p * 1.35 + seedOff).r - 0.5;
      vec3 pW = p + vec3(nWarp * 0.10, -nWarp * 0.08, nWarp * 0.10);
      float nMid = texture(uNoise, pW * 2.75 + seedOff * 0.7).r;
      float nFine = texture(uNoise, pW * 6.40 - seedOff * 1.3).r;
      float nMix = nMid * 0.55 + nFine * 0.45;
      float n3 = nMix - 0.5;
      // Carve crisp billowing cloud edges off-axis while keeping mean ~1.0 so bright cores never blow out.
      float offAxis = 1.0 - frontWeight;
      float edgeErode = smoothstep(0.10, 0.56, nMix + rawSig * 0.30);
      float wisp = mix(
        clamp(1.0 + 0.45 * n3, 0.65, 1.45),
        clamp((0.18 + 0.96 * edgeErode) * (1.0 + 1.40 * n3), 0.08, 1.85),
        offAxis
      );

      // 1-tap directional volumetric self-shadowing & photo-evaporation rim lighting
      // toward the ionizing star cluster (sculpts crisp 3D relief from every side!).
      float rimLight = 1.0;
      if (dust > 0.04) {
        vec3 toLight = normalize(uLightPos - p + vec3(0.0001));
        vec3 uvwL = clamp(uvw + toLight * 0.055, 0.0, 1.0);
        float occl = texture(uVolume, uvwL).a;
        float shadow = exp(-occl * occl * 3.0);
        rimLight = mix(0.58, 1.55, shadow);
        rimLight = mix(rimLight, 1.0, frontWeight * 0.80);
      }

      emit *= mix(vec3(1.0), frontDetailRatio, frontWeight * 0.94);
      emit *= wisp * rimLight * angleGain * nearCam;

      float sigmaT = dust * dustOp * clamp(1.0 + 1.4 * n3, 0.25, 1.95) * nearCam;
      float stepTrans = exp(-sigmaT * dt);
      float integ = sigmaT > 0.002 ? ((1.0 - stepTrans) / sigmaT) : dt;

      accumEmit += transmittance * emit * integ;
      transmittance *= stepTrans;
      if (transmittance < 0.022) {
        transmittance = 0.0;
        break;
      }
    }

    vec3 col = dsoShade(max(accumEmit, vec3(0.0))) * uVolFade;
    // Ramp physical dust occlusion quadratically with volFade so plate->volume crossfade never dips.
    float opacity = clamp(1.0 - transmittance, 0.0, 1.0) * (uVolFade * uVolFade);
    if (opacity < 0.002 && dot(col, col) < 1e-8) discard;
    gl_FragColor = vec4(col, opacity);
  }
`;

// ---------------------------------------------------------------------------
// Omega Centauri Analytical Unresolved Stellar Core Glow (Zero Cloud Blobs)
// ---------------------------------------------------------------------------

const GLOBULAR_CORE_FRAGMENT_SHADER = `
  uniform vec3 uCenterWorld;
  uniform mat3 uInvRot;
  uniform float uInvScale;
  uniform float uVolFade;
  uniform float uExposure;
  uniform float uSpecVisible;
  uniform float uSpecIR;
  uniform float uSpecHalpha;
  uniform float uSpecEUV;
  uniform float uSpecCorona;

  varying vec3 vLocalPos;

  void main() {
    if (uVolFade <= 0.002) discard;

    vec3 ro = uInvRot * (cameraPosition - uCenterWorld) * uInvScale;
    vec3 rd = normalize(vLocalPos - ro);

    float b = dot(ro, rd);
    float c = dot(ro, ro) - 1.0;
    float h = b * b - c;
    if (h < 0.0) discard;

    // Closest approach impact parameter to cluster center along ray.
    float tClosest = max(0.0, -b);
    vec3 pClosest = ro + rd * tClosest;
    // Slight oblateness matching Omega Centauri's real ellipticity.
    pClosest.y /= 0.88;
    float rMin = length(pClosest);
    if (rMin >= 0.98) discard;

    // Analytical Plummer surface-brightness profile: I(R) = (1 + R^2/a^2)^(-2).
    float a = 0.16;
    float x = rMin / a;
    float plummer = 1.0 / ((1.0 + x * x) * (1.0 + x * x));
    float edgeFade = 1.0 - smoothstep(0.55, 0.98, rMin);
    float intensity = plummer * edgeFade * 0.48 * clamp(uExposure, 0.5, 1.8);

    vec3 outCol = vec3(0.0);
    if (uSpecVisible > 0.002) {
      vec3 coreTint = mix(vec3(1.0, 0.84, 0.62), vec3(1.0, 0.95, 0.86), plummer);
      outCol += coreTint * intensity * uSpecVisible;
    }
    if (uSpecIR > 0.002) {
      outCol += vec3(1.0, 0.68, 0.30) * intensity * 1.45 * uSpecIR;
    }
    if (uSpecHalpha > 0.002) {
      outCol += vec3(0.90, 0.16, 0.14) * intensity * 0.16 * uSpecHalpha;
    }
    if (uSpecEUV > 0.002) {
      outCol += vec3(0.32, 0.62, 1.0) * intensity * 0.42 * uSpecEUV;
    }
    if (uSpecCorona > 0.002) {
      outCol += vec3(0.85, 0.25, 0.14) * intensity * 0.22 * uSpecCorona;
    }

    outCol *= uVolFade;
    gl_FragColor = vec4(outCol, 1.0);
  }
`;

// ---------------------------------------------------------------------------
// Embedded 3D Star Cluster & Omega Centauri 22,000-Star Shader
// ---------------------------------------------------------------------------

const CLUSTER_STAR_VERTEX_SHADER = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aKind;

  uniform float uPointScale;
  uniform float uPixelRatio;
  uniform float uTime;
  uniform float uSpecVisible;
  uniform float uSpecIR;
  uniform float uSpecHalpha;
  uniform float uSpecEUV;
  uniform float uSpecCorona;
  uniform float uIsGlobular;

  varying vec3 vColor;
  varying float vKind;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float depth = max(0.0005, -mvPos.z);
    float rawSize = (aSize * uPointScale) / depth;

    // Dust-buried protostars (aKind ~ 2) bloom sharply in Infrared, stay tiny/extincted in Visible.
    float sizeBoost = 1.0;
    if (aKind > 1.5) {
      sizeBoost = mix(0.55, 1.85, uSpecIR);
    } else if (aKind > 0.5) {
      // Hot OB stars / White Dwarf / Crab Pulsar flare in EUV/X-Ray.
      sizeBoost = mix(1.15, 1.75, uSpecEUV);
    }

    float minPx = (uIsGlobular > 0.5 ? 1.15 : 1.35) * uPixelRatio;
    float maxPx = (aKind > 0.5 ? 28.0 : 18.0) * uPixelRatio;
    gl_PointSize = clamp(rawSize * sizeBoost, minPx, maxPx);

    vColor = aColor;
    vKind = aKind;
  }
`;

const CLUSTER_STAR_FRAGMENT_SHADER = `
  uniform float uClusterFade;
  uniform float uExposure;
  uniform float uSpecVisible;
  uniform float uSpecIR;
  uniform float uSpecHalpha;
  uniform float uSpecEUV;
  uniform float uSpecCorona;
  uniform float uIsGlobular;

  varying vec3 vColor;
  varying float vKind;

  void main() {
    if (uClusterFade <= 0.002) discard;

    vec2 d = gl_PointCoord - 0.5;
    float r2 = dot(d, d);
    if (r2 > 0.25) discard;

    // Crisp airy-core pinpoint + faint diffraction halo.
    float core = exp(-r2 * 34.0);
    float halo = exp(-r2 * 9.5) * (vKind > 0.5 ? 0.42 : 0.20);
    float profile = core + halo;

    float expGain = clamp(uExposure, 0.5, 2.0);
    vec3 col = vec3(0.0);

    // 1. Visible
    if (uSpecVisible > 0.002) {
      if (vKind > 1.5) {
        // Dust-buried protostar: heavily extincted & reddened in visible light.
        col += vec3(0.95, 0.34, 0.12) * 0.14 * uSpecVisible;
      } else {
        vec3 visTint = mix(vColor, vec3(1.0), core * 0.55);
        float amp = vKind > 0.5 ? 1.65 : 1.0;
        col += visTint * (amp * expGain) * uSpecVisible;
      }
    }

    // 2. Infrared: dust clears -> embedded protostars blaze bright golden-amber!
    if (uSpecIR > 0.002) {
      if (vKind > 1.5) {
        vec3 protoCol = mix(vec3(1.0, 0.58, 0.16), vec3(1.0, 0.94, 0.72), core * 0.75);
        col += protoCol * 1.95 * uSpecIR;
      } else {
        float redWeight = clamp(vColor.r * 0.85 + 0.30, 0.25, 1.4);
        vec3 irStar = mix(vec3(1.0, 0.64, 0.26), vec3(1.0, 0.90, 0.68), core * 0.5);
        col += irStar * (redWeight * (uIsGlobular > 0.5 ? 1.25 : 0.92)) * uSpecIR;
      }
    }

    // 3. H-alpha: stars dim cleanly into deep crimson so ionized gas leads.
    if (uSpecHalpha > 0.002) {
      float haAmp = uIsGlobular > 0.5 ? 0.18 : (vKind > 0.5 ? 0.55 : 0.26);
      col += vec3(1.0, 0.22, 0.18) * haAmp * uSpecHalpha;
    }

    // 4. EUV / X-Ray: hot O-stars, white dwarfs, pulsars, blue stragglers blaze; cool stars dim.
    if (uSpecEUV > 0.002) {
      float blueHeat = smoothstep(0.62, 0.98, vColor.b);
      float euvAmp = vKind > 1.5 ? 0.04 : (vKind > 0.5 ? 2.1 : mix(0.08, 1.15, blueHeat));
      vec3 euvCol = mix(vec3(0.32, 0.62, 1.0), vec3(0.84, 0.92, 1.0), core * 0.6);
      col += euvCol * euvAmp * uSpecEUV;
    }

    // 5. Coronagraph: muted red points.
    if (uSpecCorona > 0.002) {
      col += vec3(0.90, 0.30, 0.18) * (vKind > 1.5 ? 0.05 : 0.35) * uSpecCorona;
    }

    gl_FragColor = vec4(col * profile * uClusterFade, 1.0);
  }
`;

// ---------------------------------------------------------------------------
// 3D Star Cluster Builders (Nebula Clusters + 22,000-Star Plummer Globular)
// ---------------------------------------------------------------------------

function randomUnitSphere(rng) {
  const u = rng() * 2.0 - 1.0;
  const phi = rng() * Math.PI * 2.0;
  const s = Math.sqrt(Math.max(0.0, 1.0 - u * u));
  return [s * Math.cos(phi), u, s * Math.sin(phi)];
}

function buildNebulaClusterGeometry(THREE, cfg, rng) {
  const arch = cfg.archetype;
  // ONLY real compact central ionizing stars strictly nested inside the luminous nebula core
  // (ZERO fake outer spherical star bubble — all surrounding stars come from the real 109k Hipparcos/HYG catalog!)
  const pts = [];
  function add(x, y, z, tempK, size, kind) {
    pts.push([x, y, z, tempK, size, kind]);
  }

  if (arch === "orion") {
    // Real Trapezium OB quartet + tight inner ONC core inside the glowing cavity
    add(-0.02, 0.02, -0.02, 39000, 3.2, 1.0);
    add(0.015, 0.035, -0.01, 32000, 2.7, 1.0);
    add(-0.045, 0.00, 0.01, 29000, 2.5, 1.0);
    add(0.005, -0.015, -0.035, 26000, 2.3, 1.0);
    for (let i = 0; i < 42; i++) {
      const d = randomUnitSphere(rng);
      const r = Math.pow(rng(), 2.1) * 0.24;
      add(d[0] * r, d[1] * r, d[2] * r, 11000 + rng() * 18000, 0.8 + rng() * 1.1, 1.0);
    }
  } else if (arch === "carina") {
    // Eta Carinae + compact Trumpler 14 OB core inside the upper ionized cavity
    add(0.0, 0.34, 0.02, 36000, 3.4, 1.0);
    for (let i = 0; i < 24; i++) {
      const d = randomUnitSphere(rng);
      const r = Math.pow(rng(), 1.8) * 0.22;
      add(d[0] * r, 0.32 + d[1] * r * 0.6, d[2] * r, 18000 + rng() * 16000, 0.9 + rng() * 1.3, 1.0);
    }
  } else if (arch === "eagle") {
    // Compact NGC 6611 ionizing OB cluster above the pillars
    for (let i = 0; i < 26; i++) {
      const d = randomUnitSphere(rng);
      const r = Math.pow(rng(), 1.7) * 0.22;
      add(0.02 + d[0] * r, 0.44 + d[1] * r * 0.5, d[2] * r, 18000 + rng() * 16000, 0.9 + rng() * 1.3, 1.0);
    }
  } else if (arch === "crab") {
    add(0.0, 0.0, 0.0, 40000, 3.8, 1.0); // Central Crab Pulsar
  } else if (arch === "ring") {
    add(0.0, 0.0, 0.0, 40000, 3.4, 1.0); // Central White Dwarf
  } else if (arch === "lagoon") {
    add(-0.08, 0.04, 0.0, 37000, 3.0, 1.0); // Herschel 36 + compact NGC 6530 core
    for (let i = 0; i < 22; i++) {
      const d = randomUnitSphere(rng);
      const r = Math.pow(rng(), 1.8) * 0.20;
      add(0.12 + d[0] * r, -0.04 + d[1] * r, d[2] * r, 14000 + rng() * 16000, 0.85 + rng() * 1.2, 1.0);
    }
  }
  // Veil Nebula has 0 synthetic stars (it is an ancient supernova blast shell in empty space!)

  const count = pts.length;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const kinds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const [x, y, z, tempK, size, kind] = pts[i];
    positions[i * 3] = x; positions[i * 3 + 1] = y; positions[i * 3 + 2] = z;
    const rgb = kelvinToLinearRGB(tempK);
    colors[i * 3] = rgb[0]; colors[i * 3 + 1] = rgb[1]; colors[i * 3 + 2] = rgb[2];
    sizes[i] = size; kinds[i] = kind;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aKind", new THREE.BufferAttribute(kinds, 1));
  return geo;
}

function buildOmegaCentauriGeometry(THREE, rng) {
  const count = 22000;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const kinds = new Float32Array(count);

  // Authentic truncated Plummer/King profile: r = a / sqrt(u^(-2/3) - 1), r <= rMax.
  const a = 0.18;
  const rMax = 0.98;
  const uMax = Math.pow(1.0 + (a / rMax) * (a / rMax), -1.5);

  for (let i = 0; i < count; i++) {
    const u = 0.00012 + rng() * (uMax - 0.00012);
    const r = Math.min(rMax, a / Math.sqrt(Math.max(1e-6, Math.pow(u, -2.0 / 3.0) - 1.0)));
    const dir = randomUnitSphere(rng);

    // Slight realistic oblateness (~0.12) of Omega Centauri.
    positions[i * 3] = dir[0] * r;
    positions[i * 3 + 1] = dir[1] * r * 0.88;
    positions[i * 3 + 2] = dir[2] * r;

    // Globular cluster HR diagram: golden-amber red giants, ivory subgiants, rare sapphire blue stragglers.
    const pop = rng();
    let tempK;
    let size;
    let kind = 0.0;

    if (pop < 0.042 && r < 0.52) {
      // Mass-segregated sapphire blue stragglers near core.
      tempK = 9800 + rng() * 6200;
      size = 1.25 + Math.pow(rng(), 1.6) * 1.15;
      kind = 1.0;
    } else if (pop < 0.19) {
      // Luminous warm golden-amber Red Giant Branch stars.
      tempK = 3750 + rng() * 1050;
      size = 1.35 + Math.pow(rng(), 1.7) * 1.45;
    } else if (pop < 0.40) {
      // Horizontal branch & ivory subgiants.
      tempK = 5300 + rng() * 1700;
      size = 0.95 + Math.pow(rng(), 2.0) * 0.95;
    } else {
      // Ancient metal-poor main-sequence turnoff stars.
      tempK = 4700 + rng() * 1450;
      size = 0.62 + Math.pow(rng(), 2.4) * 0.72;
    }

    const rgb = kelvinToLinearRGB(tempK);
    colors[i * 3] = rgb[0];
    colors[i * 3 + 1] = rgb[1];
    colors[i * 3 + 2] = rgb[2];
    sizes[i] = size;
    kinds[i] = kind;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aKind", new THREE.BufferAttribute(kinds, 1));
  return geo;
}

// ---------------------------------------------------------------------------
// 3D Volumetric Tomographic Nebula Baker (Browser-Native + Optional Colab 128^3)
//
// Pipeline per gaseous nebula (lazy-baked on first approach):
// 1. Star Separation: ring-median filter separates pinpoint photo stars from gas.
//    Stars become real 3D point stars with parallax (zero side-view star streaks!).
// 2. 2D Distance Transform + Archetype 3D Topology:
//    Inflates pillars/cliffs/clouds cylindrically by their real 2D width, projects
//    supernova remnants onto 3D hollow spherical shells, and planetary nebulae
//    onto 3D bipolar barrels.
// 3. 3D Curl Advection + Tileable 3D Ridged Turbulence:
//    Breaks Z-extrusion symmetry so 90 deg and 180 deg views look sculpted and wispy.
// 4. 1-Pass Radiative-Transfer Column Matching:
//    Integrates emission + Beer-Lambert dust extinction along +Z -> -Z and matches
//    each column to the starless linear photo, guaranteeing Earth-view fidelity.
// ---------------------------------------------------------------------------

const VOL_SIZE = 96;
const GAS_MAP_SIZE = 512;
const NOISE_3D_SIZE = 48;
const VOL_TO_PLATE = 1.25 / 1.18;
const EMIT_ENCODE_MAX = 2.8;
const DUST_ENCODE_MAX = 5.2;

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

// Tileable ridged value-noise volume, normalized to mean 0.5 / std ~0.2.
// Returned with raw Float32Array so the JS volume baker samples it with zero trig.
function buildNoiseVolume(THREE) {
  const N = NOISE_3D_SIZE;
  const lattice = (period, seed) => {
    const g = new Float32Array(period * period * period);
    const rng = createRng(seed);
    for (let i = 0; i < g.length; i++) g[i] = rng();
    return g;
  };
  const octaves = [
    { period: 4, amp: 0.5, g: lattice(4, 11) },
    { period: 8, amp: 0.3, g: lattice(8, 23) },
    { period: 16, amp: 0.2, g: lattice(16, 37) },
  ];
  const smooth = (t) => t * t * (3 - 2 * t);
  const raw = new Float32Array(N * N * N);
  let sum = 0;
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let v = 0;
        for (const o of octaves) {
          const P = o.period;
          const fx = (x / N) * P;
          const fy = (y / N) * P;
          const fz = (z / N) * P;
          const x0 = Math.floor(fx);
          const y0 = Math.floor(fy);
          const z0 = Math.floor(fz);
          const ux = smooth(fx - x0);
          const uy = smooth(fy - y0);
          const uz = smooth(fz - z0);
          const at = (i, j, k) => o.g[((k % P) * P + (j % P)) * P + (i % P)];
          const lerp = (a, b, t) => a + (b - a) * t;
          const n = lerp(
            lerp(lerp(at(x0, y0, z0), at(x0 + 1, y0, z0), ux), lerp(at(x0, y0 + 1, z0), at(x0 + 1, y0 + 1, z0), ux), uy),
            lerp(lerp(at(x0, y0, z0 + 1), at(x0 + 1, y0, z0 + 1), ux), lerp(at(x0, y0 + 1, z0 + 1), at(x0 + 1, y0 + 1, z0 + 1), ux), uy),
            uz,
          );
          const ridge = 1 - Math.abs(n * 2 - 1);
          v += ridge * ridge * o.amp;
        }
        raw[(z * N + y) * N + x] = v;
        sum += v;
      }
    }
  }
  const mean = sum / raw.length;
  let varSum = 0;
  for (let i = 0; i < raw.length; i++) varSum += (raw[i] - mean) ** 2;
  const std = Math.sqrt(varSum / raw.length) || 1;
  const norm = new Float32Array(raw.length);
  const data = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const val = Math.min(1, Math.max(0, 0.5 + ((raw[i] - mean) / std) * 0.2));
    norm[i] = val;
    data[i] = Math.round(val * 255);
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return { tex, norm, N };
}

function sampleNoise3D(noiseVol, x, y, z) {
  const N = noiseVol.N;
  const norm = noiseVol.norm;
  const fx = (((x % 1) + 1) % 1) * N;
  const fy = (((y % 1) + 1) % 1) * N;
  const fz = (((z % 1) + 1) % 1) * N;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const z0 = Math.floor(fz);
  const x1 = (x0 + 1) % N;
  const y1 = (y0 + 1) % N;
  const z1 = (z0 + 1) % N;
  const tx = fx - x0;
  const ty = fy - y0;
  const tz = fz - z0;
  const c000 = norm[(z0 * N + y0) * N + x0];
  const c100 = norm[(z0 * N + y0) * N + x1];
  const c010 = norm[(z0 * N + y1) * N + x0];
  const c110 = norm[(z0 * N + y1) * N + x1];
  const c001 = norm[(z1 * N + y0) * N + x0];
  const c101 = norm[(z1 * N + y0) * N + x1];
  const c011 = norm[(z1 * N + y1) * N + x0];
  const c111 = norm[(z1 * N + y1) * N + x1];
  const c00 = c000 + (c100 - c000) * tx;
  const c10 = c010 + (c110 - c010) * tx;
  const c01 = c001 + (c101 - c001) * tx;
  const c11 = c011 + (c111 - c011) * tx;
  const c0 = c00 + (c10 - c00) * ty;
  const c1 = c01 + (c11 - c01) * ty;
  return c0 + (c1 - c0) * tz;
}

// Fast 2-pass Chamfer 2D distance transform in normalized [-1, 1] units.
function computeDistanceTransform(mask, N) {
  const dist = new Float32Array(N * N);
  const INF = 1e6;
  for (let i = 0; i < N * N; i++) dist[i] = mask[i] ? INF : 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const idx = y * N + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
      if (y > 0) {
        d = Math.min(d, dist[idx - N] + 1);
        if (x > 0) d = Math.min(d, dist[idx - N - 1] + 1.414);
        if (x < N - 1) d = Math.min(d, dist[idx - N + 1] + 1.414);
      }
      dist[idx] = d;
    }
  }
  for (let y = N - 1; y >= 0; y--) {
    for (let x = N - 1; x >= 0; x--) {
      const idx = y * N + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x < N - 1) d = Math.min(d, dist[idx + 1] + 1);
      if (y < N - 1) {
        d = Math.min(d, dist[idx + N] + 1);
        if (x > 0) d = Math.min(d, dist[idx + N - 1] + 1.414);
        if (x < N - 1) d = Math.min(d, dist[idx + N + 1] + 1.414);
      }
      dist[idx] = d;
    }
  }
  const scale = 2.0 / N;
  for (let i = 0; i < N * N; i++) dist[i] = dist[i] >= INF * 0.5 ? 0 : dist[i] * scale;
  return dist;
}

function boxBlur2D(src, N, radius) {
  const tmp = new Float32Array(N * N);
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let s = 0;
      let c = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = x + k;
        if (xx < 0 || xx >= N) continue;
        s += src[y * N + xx];
        c++;
      }
      tmp[y * N + x] = s / c;
    }
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let s = 0;
      let c = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = y + k;
        if (yy < 0 || yy >= N) continue;
        s += tmp[yy * N + x];
        c++;
      }
      out[y * N + x] = s / c;
    }
  }
  return out;
}

// Separates pinpoint stars from nebular gas in the aspect-fitted photo.
// Returns a clean starless canvas + extracted 3D star catalog at exact sky (x, y).
function extractGasAndStars(image, aspect, seed) {
  const S = GAS_MAP_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, S, S);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Match exact plate-to-volume projection: q = p.xy * VOL_TO_PLATE, uv = 0.5 + 0.5 * q / photoFit()
  const fitX = Math.min(aspect, 1.0);
  const fitY = Math.min(1.0 / aspect, 1.0);
  const drawW = (S * fitX) / VOL_TO_PLATE;
  const drawH = (S * fitY) / VOL_TO_PLATE;
  ctx.drawImage(image, (S - drawW) * 0.5, (S - drawH) * 0.5, drawW, drawH);

  const imgData = ctx.getImageData(0, 0, S, S);
  const px = imgData.data;

  // Apply identical geoMask (radial feather + photo edge fade) to canvas pixels.
  const lum = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const py = 1.0 - ((y + 0.5) / S) * 2.0; // top=+1, bottom=-1
    const qy = py * VOL_TO_PLATE;
    const v = 0.5 + (0.5 * qy) / fitY;
    const edgeY = smoothstepJS(0.0, 0.06, v) * smoothstepJS(0.0, 0.06, 1.0 - v);
    for (let x = 0; x < S; x++) {
      const pxCoord = ((x + 0.5) / S) * 2.0 - 1.0;
      const qx = pxCoord * VOL_TO_PLATE;
      const u = 0.5 + (0.5 * qx) / fitX;
      const edgeX = smoothstepJS(0.0, 0.06, u) * smoothstepJS(0.0, 0.06, 1.0 - u);
      const r = Math.hypot(qx, qy);
      const geo = r >= 1.0 ? 0.0 : (1.0 - smoothstepJS(0.46, 0.98, r)) * edgeX * edgeY;
      const o = (y * S + x) * 4;
      px[o] = Math.round(px[o] * geo);
      px[o + 1] = Math.round(px[o + 1] * geo);
      px[o + 2] = Math.round(px[o + 2] * geo);
      lum[y * S + x] = (0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2]) / 255.0;
    }
  }

  // Ring-median star detector: bright isolated 0D peaks above an 8-point ring at radius 5
  // (scaled for 512px gas map) are stars; 1D filament ridges stay intact.
  const ring = [
    [5, 0], [-5, 0], [0, 5], [0, -5],
    [4, 4], [-4, 4], [4, -4], [-4, -4],
  ];
  const starMask = new Uint8Array(S * S);
  const candidates = [];
  const rng = createRng(seed ^ 0x57a2);
  const ringL = new Float32Array(8);

  for (let y = 5; y < S - 5; y++) {
    for (let x = 5; x < S - 5; x++) {
      const idx = y * S + x;
      const l0 = lum[idx];
      if (l0 < 0.17) continue;
      for (let k = 0; k < 8; k++) ringL[k] = lum[(y + ring[k][1]) * S + (x + ring[k][0])];
      ringL.sort();
      const medL = ringL[4];
      const excess = l0 - medL;
      if (excess > 0.12 && l0 > medL * 1.42) {
        starMask[idx] = 1;
        // Local 3x3 peak -> emit one 3D star per actual photo star.
        let isPeak = true;
        for (let dy = -1; dy <= 1 && isPeak; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (lum[(y + dy) * S + (x + dx)] > l0) {
              isPeak = false;
              break;
            }
          }
        }
        if (isPeak) {
          const o = idx * 4;
          const sx = ((x + 0.5) / S) * 2.0 - 1.0;
          const sy = 1.0 - ((y + 0.5) / S) * 2.0;
          const r2 = sx * sx + sy * sy;
          if (r2 < 0.78) {
            const radialWeight = 1.0 - smoothstepJS(0.45, 0.78, Math.sqrt(r2));
            const zSpan = Math.sqrt(Math.max(0.04, 0.78 - r2)) * 0.65;
            const sz = (rng() * 2.0 - 1.0) * zSpan;
            const cr = srgbToLinear(px[o] / 255.0);
            const cg = srgbToLinear(px[o + 1] / 255.0);
            const cb = srgbToLinear(px[o + 2] / 255.0);
            const cMax = Math.max(cr, cg, cb, 1e-4);
            const size = (0.55 + Math.pow(Math.min(1.0, excess * 1.35), 1.3) * 1.65) * (0.4 + 0.6 * radialWeight);
            candidates.push({
              excess: excess * radialWeight,
              star: [sx, sy, sz, Math.min(1.0, cr / cMax), Math.min(1.0, cg / cMax), Math.min(1.0, cb / cMax), size, 0.0],
            });
          }
        }
      }
    }
  }

  // Dilate star mask by 2px and smoothly inpaint star cores from their lower-half ring neighbors.
  const dilated = new Uint8Array(starMask);
  for (let y = 2; y < S - 2; y++) {
    for (let x = 2; x < S - 2; x++) {
      if (!starMask[y * S + x]) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx * dx + dy * dy <= 5) dilated[(y + dy) * S + (x + dx)] = 1;
        }
      }
    }
  }
  const cleanPx = new Uint8ClampedArray(px);
  const ringIdx = new Int32Array(8);
  for (let y = 5; y < S - 5; y++) {
    for (let x = 5; x < S - 5; x++) {
      const idx = y * S + x;
      if (!dilated[idx]) continue;
      for (let k = 0; k < 8; k++) ringIdx[k] = (y + ring[k][1]) * S + (x + ring[k][0]);
      const order = [0, 1, 2, 3, 4, 5, 6, 7].sort((a, b) => lum[ringIdx[a]] - lum[ringIdx[b]]);
      let rr = 0;
      let gg = 0;
      let bb = 0;
      for (let k = 0; k < 4; k++) {
        const o = ringIdx[order[k]] * 4;
        rr += px[o];
        gg += px[o + 1];
        bb += px[o + 2];
      }
      const o = idx * 4;
      cleanPx[o] = Math.round(rr * 0.25);
      cleanPx[o + 1] = Math.round(gg * 0.25);
      cleanPx[o + 2] = Math.round(bb * 0.25);
    }
  }
  imgData.data.set(cleanPx);
  ctx.putImageData(imgData, 0, 0);

  // Keep up to 360 brightest real stars extracted from the Hubble/JWST photo.
  candidates.sort((a, b) => b.excess - a.excess);
  const extractedStars = candidates.slice(0, 360).map((c) => c.star);

  return { canvas, cleanPx, extractedStars };
}

// Reconstructs a genuine 3D RGBA Data3DTexture (linear emit RGB + dust extinction A)
// from the starless photo using archetype 3D topology, cylindrical inflation,
// 3D curl-noise advection, and 1-pass radiative-transfer column matching.
function bakeNebulaVolume3D(THREE, cfg, image, aspect, seed, noiseVol) {
  const { canvas, cleanPx, extractedStars } = extractGasAndStars(image, aspect, seed);
  const N = VOL_SIZE;
  const S = GAS_MAP_SIZE;
  const arch = cfg.archetype;

  // Downsample starless image to N x N in linear color space (matching sRGBEncoding GPU decode).
  const targetR = new Float32Array(N * N);
  const targetG = new Float32Array(N * N);
  const targetB = new Float32Array(N * N);
  const targetLum = new Float32Array(N * N);
  const warmMap = new Float32Array(N * N);
  const coolMap = new Float32Array(N * N);
  const gasMask = new Uint8Array(N * N);
  const warmMask = new Uint8Array(N * N);

  const scaleS = S / N;
  for (let iy = 0; iy < N; iy++) {
    // iy = 0 is bottom (p.y = -1 -> canvas row S - 1); iy = N - 1 is top (canvas row 0).
    const sy0 = Math.floor((N - 1 - iy) * scaleS);
    const sy1 = Math.min(S, Math.max(sy0 + 1, Math.floor((N - iy) * scaleS)));
    for (let ix = 0; ix < N; ix++) {
      const sx0 = Math.floor(ix * scaleS);
      const sx1 = Math.min(S, Math.max(sx0 + 1, Math.floor((ix + 1) * scaleS)));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let cnt = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const o = (sy * S + sx) * 4;
          sr += srgbToLinear(cleanPx[o] / 255.0);
          sg += srgbToLinear(cleanPx[o + 1] / 255.0);
          sb += srgbToLinear(cleanPx[o + 2] / 255.0);
          cnt++;
        }
      }
      const r = sr / cnt;
      const g = sg / cnt;
      const b = sb / cnt;
      const idx = iy * N + ix;
      targetR[idx] = r;
      targetG[idx] = g;
      targetB[idx] = b;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      targetLum[idx] = l;
      const maxC = Math.max(r, g, b);
      // Warm dust/pillar signal vs cool ionized O-III signal from actual photo colors.
      const warm = Math.max(0, Math.min(1, (r - b * 0.82) * 3.8 + (g - b * 0.9) * 1.1));
      const cool = Math.max(0, Math.min(1, (b - r * 0.75) * 3.8));
      warmMap[idx] = warm;
      coolMap[idx] = cool;
      if (Math.max(l, maxC * 0.72) > 0.012) gasMask[idx] = 1;
      if (warm > 0.14 && Math.max(l, maxC) > 0.018) warmMask[idx] = 1;
    }
  }

  // Measure actual 2D nebula extent so 3D spherical shells (Crab/Veil) match photo proportions!
  let rWeightedSum = 0;
  let rWeightTotal = 0;
  let rMaxGas = 0.45;
  const radii = [];
  for (let iy = 0; iy < N; iy++) {
    const y = ((iy + 0.5) / N) * 2.0 - 1.0;
    for (let ix = 0; ix < N; ix++) {
      const x = ((ix + 0.5) / N) * 2.0 - 1.0;
      const idx = iy * N + ix;
      if (gasMask[idx]) {
        const rr = Math.hypot(x, y);
        radii.push(rr);
        rWeightedSum += rr * targetLum[idx];
        rWeightTotal += targetLum[idx];
      }
    }
  }
  if (radii.length > 16) {
    radii.sort((a, b) => a - b);
    rMaxGas = Math.max(0.32, Math.min(0.82, radii[Math.floor(radii.length * 0.94)]));
  }

  // Smooth distance transforms: inflate features cylindrically by their real 2D width!
  const distGas = boxBlur2D(computeDistanceTransform(gasMask, N), N, 2);
  const distWarm = boxBlur2D(computeDistanceTransform(warmMask, N), N, 2);
  const lumSmooth = boxBlur2D(targetLum, N, 3);

  // Bilinear sampler for the N x N starless linear image during 3D curl advection.
  function sampleTarget(x, y, out) {
    const fx = (x * 0.5 + 0.5) * N - 0.5;
    const fy = (y * 0.5 + 0.5) * N - 0.5;
    if (fx < 0 || fy < 0 || fx >= N - 1 || fy >= N - 1) {
      out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0; out[4] = 0; out[5] = 0;
      return;
    }
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const i00 = y0 * N + x0;
    const i10 = i00 + 1;
    const i01 = i00 + N;
    const i11 = i01 + 1;
    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;
    out[0] = targetR[i00] * w00 + targetR[i10] * w10 + targetR[i01] * w01 + targetR[i11] * w11;
    out[1] = targetG[i00] * w00 + targetG[i10] * w10 + targetG[i01] * w01 + targetG[i11] * w11;
    out[2] = targetB[i00] * w00 + targetB[i10] * w10 + targetB[i01] * w01 + targetB[i11] * w11;
    out[3] = warmMap[i00] * w00 + warmMap[i10] * w10 + warmMap[i01] * w01 + warmMap[i11] * w11;
    out[4] = coolMap[i00] * w00 + coolMap[i10] * w10 + coolMap[i01] * w01 + coolMap[i11] * w11;
    out[5] = distWarm[i00] * w00 + distWarm[i10] * w10 + distWarm[i01] * w01 + distWarm[i11] * w11;
  }

  // Precompute per-column 3D depth center & thickness from archetype topology.
  const zCenterA = new Float32Array(N * N);
  const hThickA = new Float32Array(N * N);
  const zCenterB = new Float32Array(N * N);
  const hThickB = new Float32Array(N * N);
  const dualLayer = new Uint8Array(N * N); // 1 for hollow shells / front+back layers

  const seedX = ((seed % 997) / 997) * 3.7;
  const seedY = (((seed >>> 8) % 991) / 991) * 3.7;
  const seedZ = (((seed >>> 16) % 983) / 983) * 3.7;

  for (let iy = 0; iy < N; iy++) {
    const y = ((iy + 0.5) / N) * 2.0 - 1.0;
    for (let ix = 0; ix < N; ix++) {
      const x = ((ix + 0.5) / N) * 2.0 - 1.0;
      const idx = iy * N + ix;
      const r2 = x * x + y * y;
      const r = Math.sqrt(r2);
      const env = Math.sqrt(Math.max(0.0, 1.0 - r2));
      const n2 = sampleNoise3D(noiseVol, x * 0.45 + seedX, y * 0.45 + seedY, seedZ) - 0.5;
      const warm = warmMap[idx];
      const cool = coolMap[idx];
      const dG = distGas[idx];
      const dW = distWarm[idx];

      if (arch === "eagle") {
        // Staggered 3D cylindrical pillars (matching VLT MUSE depth ordering) + deep O-III cavity.
        // Tight cylindrical thickness prevents radial perspective blur while keeping true 3D volume!
        const pillarZ = (-0.48 * x + 0.12 * y + n2 * 0.22) * Math.min(1.0, env * 1.35);
        const pillarH = Math.max(0.055, Math.min(0.18, 0.045 + dW * 1.05));
        const bgZ = -0.14 + n2 * 0.28 * env;
        const bgH = Math.max(0.10, Math.min(0.28, (0.10 + dG * 0.55) * Math.max(0.35, env)));
        const wMix = smoothstepJS(0.10, 0.42, warm);
        zCenterA[idx] = bgZ + (pillarZ - bgZ) * wMix;
        hThickA[idx] = bgH + (pillarH - bgH) * wMix;
      } else if (arch === "carina") {
        // Sculpted 3D dusty mountain ridges jutting forward into a deep blue ionized cavern.
        const ridgeZ = (0.22 * Math.sin(x * 3.4 + 0.5) - 0.10 * y + n2 * 0.24) * env;
        const ridgeH = Math.max(0.055, Math.min(0.19, 0.045 + dW * 0.95));
        const cavZ = -0.14 + n2 * 0.26 * env;
        const cavH = Math.max(0.11, Math.min(0.28, (0.11 + dG * 0.50) * Math.max(0.35, env)));
        const wMix = smoothstepJS(0.08, 0.38, warm);
        zCenterA[idx] = cavZ + (ridgeZ - cavZ) * wMix;
        hThickA[idx] = cavH + (ridgeH - cavH) * wMix;
      } else if (arch === "orion") {
        // Concave 3D glowing blister cavity (O'Dell model): deep center, curved forward outer walls.
        const bowlZ = (-0.22 + 0.52 * r2 + n2 * 0.22) * Math.max(0.25, env);
        const bowlH = Math.max(0.09, Math.min(0.26, (0.09 + dG * 0.52 + lumSmooth[idx] * 0.16) * Math.max(0.35, env)));
        zCenterA[idx] = bowlZ + warm * 0.12 * env;
        hThickA[idx] = bowlH;
      } else if (arch === "ring") {
        // Planetary nebula (Ring M57 / Helix): 3D hollow bipolar barrel viewed down its axis!
        const barrelZ = Math.sqrt(Math.max(0.02, 0.62 * 0.62 - Math.min(r2, 0.36)));
        if (r < 0.36) {
          dualLayer[idx] = 1;
          zCenterA[idx] = barrelZ * 0.52 + n2 * 0.10;
          zCenterB[idx] = -barrelZ * 0.52 + n2 * 0.10;
          hThickA[idx] = 0.20;
          hThickB[idx] = 0.20;
        } else {
          zCenterA[idx] = n2 * 0.14 * env;
          hThickA[idx] = Math.max(0.14, Math.min(0.38, 0.32 * Math.max(0.45, env)));
        }
      } else if (arch === "crab" || arch === "veil") {
        // Supernova remnants: isotropic 3D spherical distribution scaled to actual photo radius rMaxGas!
        zCenterA[idx] = n2 * 0.12 * env;
        hThickA[idx] = Math.max(0.14, Math.min(0.34, rMaxGas * 0.55 * Math.max(0.35, env)));
      } else {
        // Lagoon & general H-II clouds: lush 3D cloud volume with sculpted foreground dust lane.
        zCenterA[idx] = (n2 * 0.34 + warm * 0.14) * env;
        hThickA[idx] = Math.max(0.10, Math.min(0.28, (0.10 + dG * 0.55) * Math.max(0.35, env)));
      }
    }
  }

  // Smooth blurred target colors used in Z-tails to completely eliminate horizontal Z-stripes.
  const smoothR = boxBlur2D(targetR, N, 3);
  const smoothG = boxBlur2D(targetG, N, 3);
  const smoothB = boxBlur2D(targetB, N, 3);

  // Populate 3D volume (emitR, emitG, emitB, dust) with 3D curl advection & isotropic 3D turbulence.
  const totalVoxels = N * N * N;
  const emitR = new Float32Array(totalVoxels);
  const emitG = new Float32Array(totalVoxels);
  const emitB = new Float32Array(totalVoxels);
  const dustA = new Float32Array(totalVoxels);
  const samp = new Float32Array(6);

  for (let iz = 0; iz < N; iz++) {
    const z = ((iz + 0.5) / N) * 2.0 - 1.0;
    const z2 = z * z;
    for (let iy = 0; iy < N; iy++) {
      const y = ((iy + 0.5) / N) * 2.0 - 1.0;
      const yz2 = y * y + z2;
      for (let ix = 0; ix < N; ix++) {
        const x = ((ix + 0.5) / N) * 2.0 - 1.0;
        const r3 = Math.sqrt(x * x + yz2);
        if (r3 >= 0.98) continue;

        const colIdx = iy * N + ix;
        const zA = zCenterA[colIdx];
        const hA = hThickA[colIdx];
        let profile = 0;
        let dzRef = z - zA;

        if (arch === "crab" || arch === "veil") {
          // True 3D spherical shell + interior core sized to the photo's actual 2D radius rMaxGas!
          const shellR = rMaxGas * (arch === "veil" ? 0.86 : 0.78);
          const shellW = rMaxGas * (arch === "veil" ? 0.20 : 0.24);
          const shell = Math.exp(-((r3 - shellR) * (r3 - shellR)) / (2.0 * shellW * shellW));
          const core = arch === "crab" ? Math.exp(-(r3 * r3) / (rMaxGas * rMaxGas * 0.42)) * 0.90 : 0.0;
          const rFade = 1.0 - smoothstepJS(rMaxGas * 0.78, rMaxGas * 1.10, r3);
          profile = Math.max(shell, core) * rFade;
          dzRef = r3 - shellR;
        } else {
          profile = Math.exp(-((z - zA) * (z - zA)) / (2.0 * hA * hA));
          if (dualLayer[colIdx]) {
            const zB = zCenterB[colIdx];
            const hB = hThickB[colIdx];
            const pB = Math.exp(-((z - zB) * (z - zB)) / (2.0 * hB * hB));
            if (pB > profile) dzRef = z - zB;
            profile = Math.max(profile, pB);
          }
        }
        if (profile < 0.015) continue;

        // 2-octave 3D curl-like advection: small near zCenter (preserves sharp front silhouette),
        // stronger away in Z so side views billow organically in 3D instead of extruding straight.
        const nX1 = sampleNoise3D(noiseVol, x * 0.60 + seedX, y * 0.60 + seedY, z * 0.60 + seedZ) - 0.5;
        const nY1 = sampleNoise3D(noiseVol, x * 0.60 + seedY + 0.31, y * 0.60 + seedZ + 0.17, z * 0.60 + seedX) - 0.5;
        const nX2 = sampleNoise3D(noiseVol, x * 1.45 - seedZ, y * 1.45 + seedX, z * 1.45 + seedY) - 0.5;
        const nY2 = sampleNoise3D(noiseVol, x * 1.45 + seedX, y * 1.45 - seedY, z * 1.45 - seedZ) - 0.5;
        const offFrac = Math.min(1.0, Math.abs(dzRef) / Math.max(0.14, hA));
        const warpAmp = 0.04 + 0.32 * offFrac;
        const wx = x + (nX1 * 0.72 + nX2 * 0.28) * warpAmp;
        const wy = y + (nY1 * 0.72 + nY2 * 0.28) * warpAmp;

        sampleTarget(wx, wy, samp);
        let r = samp[0];
        let g = samp[1];
        let b = samp[2];
        const warm = samp[3];
        const cool = samp[4];
        const dW = samp[5];
        // Smooth out high-freq 2D pixel contrast in the Z-tails so side views never show stripes.
        const tailBlur = smoothstepJS(0.35, 1.15, offFrac) * 0.55;
        if (tailBlur > 0.01) {
          r += (smoothR[colIdx] - r) * tailBlur;
          g += (smoothG[colIdx] - g) * tailBlur;
          b += (smoothB[colIdx] - b) * tailBlur;
        }
        if (r + g + b < 0.002) continue;

        // Crab: keep blue synchrotron plasma in the 3D core and warm filaments on the outer 3D shell,
        // bounded strictly by the spherical envelope rMaxGas so side views stay round (zero flat caps!).
        if (arch === "crab") {
          const shellR = rMaxGas * 0.78;
          const coreMask = Math.exp(-(r3 * r3) / (rMaxGas * rMaxGas * 0.36));
          const shellMask = Math.exp(-((r3 - shellR) * (r3 - shellR)) / (rMaxGas * rMaxGas * 0.09));
          const rFade = 1.0 - smoothstepJS(rMaxGas * 0.78, rMaxGas * 1.08, r3);
          profile = (coreMask * (0.25 + 0.95 * cool) + shellMask * (0.30 + 0.95 * (1.0 - cool * 0.7))) * rFade;
        }

        // Strong isotropic 3D cloud turbulence (same frequency in X, Y, and Z).
        const nCoarse = sampleNoise3D(noiseVol, x * 0.85 + seedX, y * 0.85 + seedY, z * 0.85 + seedZ);
        const nFine = sampleNoise3D(noiseVol, x * 2.25 - seedZ, y * 2.25 + seedX, z * 2.25 - seedY);
        const turb = Math.max(0.05, Math.min(2.2, 0.10 + 1.95 * (nCoarse * 0.58 + nFine * 0.42)));

        const sphereFade = 1.0 - smoothstepJS(0.76, 0.98, r3);
        const w = profile * turb * sphereFade;

        const vIdx = (iz * N + iy) * N + ix;
        emitR[vIdx] = r * w;
        emitG[vIdx] = g * w;
        emitB[vIdx] = b * w;

        // Physical molecular dust extinction: strong inside warm dusty pillars/cliffs/lanes
        // so rays terminate crisply on the front 3D surface and pillars block background stars/gas!
        const isDustyArch = arch === "eagle" || arch === "carina" || arch === "orion" || arch === "lagoon";
        if (isDustyArch && warm > 0.08) {
          const coreFactor = 0.40 + Math.min(1.0, dW * 7.5) * 0.60;
          dustA[vIdx] = warm * w * coreFactor * 3.6;
        } else {
          dustA[vIdx] = (r + g + b) * 0.08 * w;
        }
      }
    }
  }

  // 1-pass exact radiative-transfer column matching along Earth's line of sight (+Z -> -Z).
  // Uses a gentle spatially smoothed scale factor so front view matches photo without re-injecting Z-stripes!
  const dz = 2.0 / N;
  const colScaleR = new Float32Array(N * N);
  const colScaleG = new Float32Array(N * N);
  const colScaleB = new Float32Array(N * N);
  colScaleR.fill(1.0);
  colScaleG.fill(1.0);
  colScaleB.fill(1.0);

  for (let iy = 0; iy < N; iy++) {
    for (let ix = 0; ix < N; ix++) {
      const colIdx = iy * N + ix;
      const tR = targetR[colIdx];
      const tG = targetG[colIdx];
      const tB = targetB[colIdx];
      if (tR + tG + tB < 0.002) continue;

      let T = 1.0;
      let accR = 0.0;
      let accG = 0.0;
      let accB = 0.0;
      for (let iz = N - 1; iz >= 0; iz--) {
        const vIdx = (iz * N + iy) * N + ix;
        const d = dustA[vIdx];
        const stepT = Math.exp(-d * dz);
        const integ = d > 1e-4 ? (1.0 - stepT) / d : dz;
        accR += T * emitR[vIdx] * integ;
        accG += T * emitG[vIdx] * integ;
        accB += T * emitB[vIdx] * integ;
        T *= stepT;
      }

      if (accR + accG + accB < 1e-5) continue;
      const accL = 0.2126 * accR + 0.7152 * accG + 0.0722 * accB;
      const tL = 0.2126 * tR + 0.7152 * tG + 0.0722 * tB;
      const baseScale = Math.max(0.22, Math.min(3.2, (tL + 0.006) / (accL + 0.006)));
      colScaleR[colIdx] = Math.max(0.24, Math.min(3.4, ((tR + 0.007) / (accR + 0.007)) * 0.7 + baseScale * 0.3));
      colScaleG[colIdx] = Math.max(0.24, Math.min(3.4, ((tG + 0.007) / (accG + 0.007)) * 0.7 + baseScale * 0.3));
      colScaleB[colIdx] = Math.max(0.24, Math.min(3.4, ((tB + 0.007) / (accB + 0.007)) * 0.7 + baseScale * 0.3));
    }
  }

  // Lightly smooth column scale across neighboring pixels so Z-columns blend seamlessly from 90°.
  const sRBlur = boxBlur2D(colScaleR, N, 1);
  const sGBlur = boxBlur2D(colScaleG, N, 1);
  const sBBlur = boxBlur2D(colScaleB, N, 1);
  for (let iy = 0; iy < N; iy++) {
    for (let ix = 0; ix < N; ix++) {
      const colIdx = iy * N + ix;
      const sR = sRBlur[colIdx];
      const sG = sGBlur[colIdx];
      const sB = sBBlur[colIdx];
      for (let iz = 0; iz < N; iz++) {
        const vIdx = (iz * N + iy) * N + ix;
        emitR[vIdx] *= sR;
        emitG[vIdx] *= sG;
        emitB[vIdx] *= sB;
      }
    }
  }

  // Pack into RGBA8 Data3DTexture with sqrt HDR curve for smooth faint wings.
  const volBytes = new Uint8Array(totalVoxels * 4);
  for (let i = 0; i < totalVoxels; i++) {
    const o = i * 4;
    volBytes[o] = Math.round(Math.min(1.0, Math.sqrt(Math.max(0.0, emitR[i] / EMIT_ENCODE_MAX))) * 255);
    volBytes[o + 1] = Math.round(Math.min(1.0, Math.sqrt(Math.max(0.0, emitG[i] / EMIT_ENCODE_MAX))) * 255);
    volBytes[o + 2] = Math.round(Math.min(1.0, Math.sqrt(Math.max(0.0, emitB[i] / EMIT_ENCODE_MAX))) * 255);
    volBytes[o + 3] = Math.round(Math.min(1.0, Math.sqrt(Math.max(0.0, dustA[i] / DUST_ENCODE_MAX))) * 255);
  }

  const volumeTex = new THREE.Data3DTexture(volBytes, N, N, N);
  volumeTex.format = THREE.RGBAFormat;
  volumeTex.type = THREE.UnsignedByteType;
  volumeTex.minFilter = THREE.LinearFilter;
  volumeTex.magFilter = THREE.LinearFilter;
  volumeTex.wrapS = THREE.ClampToEdgeWrapping;
  volumeTex.wrapT = THREE.ClampToEdgeWrapping;
  volumeTex.wrapR = THREE.ClampToEdgeWrapping;
  volumeTex.unpackAlignment = 1;
  volumeTex.needsUpdate = true;

  const gasTex = new THREE.CanvasTexture(canvas);
  gasTex.encoding = THREE.sRGBEncoding;
  gasTex.minFilter = THREE.LinearMipmapLinearFilter;
  gasTex.magFilter = THREE.LinearFilter;
  gasTex.wrapS = THREE.ClampToEdgeWrapping;
  gasTex.wrapT = THREE.ClampToEdgeWrapping;
  gasTex.generateMipmaps = true;
  gasTex.needsUpdate = true;

  return { volumeTex, gasTex, extractedStars };
}

// Optional loader for Colab GPU pre-baked 128^3 tiled RGBA atlases (2048x1024 = 16x8 slices).
function loadBakedVolumeAtlas(THREE, url, onLoad) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    const cols = 16;
    const slice = Math.floor(img.width / cols);
    const rows = Math.floor(img.height / slice);
    const depth = cols * rows;
    if (slice < 16 || depth < 16) return;
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const src = ctx.getImageData(0, 0, img.width, img.height).data;
    const out = new Uint8Array(slice * slice * depth * 4);
    for (let z = 0; z < depth; z++) {
      const rr = Math.floor(z / cols);
      const cc = z % cols;
      for (let y = 0; y < slice; y++) {
        // Flip Y inside each tile so iy=0 is bottom (v=0).
        const srcY = rr * slice + (slice - 1 - y);
        const srcOff = (srcY * img.width + cc * slice) * 4;
        const dstOff = ((z * slice + y) * slice) * 4;
        out.set(src.subarray(srcOff, srcOff + slice * 4), dstOff);
      }
    }
    const tex = new THREE.Data3DTexture(out, slice, slice, depth);
    tex.format = THREE.RGBAFormat;
    tex.type = THREE.UnsignedByteType;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.wrapR = THREE.ClampToEdgeWrapping;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    onLoad(tex);
  };
  img.src = url;
}

// Merges central astrophysical stars with real 3D stars extracted from the Hubble/JWST photo.
function mergeStarGeometries(THREE, coreGeo, extractedStars) {
  if (!extractedStars || extractedStars.length === 0) return coreGeo;
  const basePos = coreGeo.getAttribute("position").array;
  const baseCol = coreGeo.getAttribute("aColor").array;
  const baseSize = coreGeo.getAttribute("aSize").array;
  const baseKind = coreGeo.getAttribute("aKind").array;
  const n0 = baseSize.length;
  const n1 = extractedStars.length;
  const total = n0 + n1;

  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const size = new Float32Array(total);
  const kind = new Float32Array(total);
  pos.set(basePos, 0);
  col.set(baseCol, 0);
  size.set(baseSize, 0);
  kind.set(baseKind, 0);

  for (let i = 0; i < n1; i++) {
    const s = extractedStars[i];
    const k = n0 + i;
    pos[k * 3] = s[0];
    pos[k * 3 + 1] = s[1];
    pos[k * 3 + 2] = s[2];
    col[k * 3] = s[3];
    col[k * 3 + 1] = s[4];
    col[k * 3 + 2] = s[5];
    size[k] = s[6];
    kind[k] = s[7];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geo.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
  return geo;
}

// ---------------------------------------------------------------------------
// Main Export: createMilkyWayDSOs(THREE, scene, loadTexture, spectralBus)
// ---------------------------------------------------------------------------

export function createMilkyWayDSOs(THREE, scene, loadTexture, spectralBus) {
  const busU = (spectralBus && spectralBus.uniforms) || {
    uSpecVisible: { value: 1.0 },
    uSpecIR: { value: 0.0 },
    uSpecHalpha: { value: 0.0 },
    uSpecEUV: { value: 0.0 },
    uSpecCorona: { value: 0.0 },
    uSensitivityEv: { value: 0.0 },
    uTime: { value: 0.0 },
    uExposure: { value: 1.0 },
  };

  const fallbackLoader = typeof loadTexture === "function" ? null : new THREE.TextureLoader();

  function loadPlateTexture(plateFile) {
    const path = `assets/dso/${plateFile}`;
    const tex = fallbackLoader ? fallbackLoader.load(path) : loadTexture(path);
    if (tex) {
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
    }
    return tex;
  }

  // Placeholder 1x1x1 empty volume & 1x1 gas texture until a nebula is approached and baked.
  const emptyVolTex = new THREE.Data3DTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, 1);
  emptyVolTex.format = THREE.RGBAFormat;
  emptyVolTex.type = THREE.UnsignedByteType;
  emptyVolTex.needsUpdate = true;
  const emptyGasTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  emptyGasTex.needsUpdate = true;
  const noiseVol = buildNoiseVolume(THREE);

  // Shared geometries across all 9 Milky Way DSOs.
  const plateGeo = new THREE.PlaneGeometry(1, 1);
  const volumeSphereGeo = new THREE.SphereGeometry(1, 48, 32);

  const platesRoot = new THREE.Group();
  platesRoot.name = "MilkyWayDSOPlates";
  scene.add(platesRoot);

  // Reusable scratch math objects for zero per-frame allocations.
  const _tmpPos = new THREE.Vector3();
  const _dirToDso = new THREE.Vector3();
  const _forward = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _rotRight = new THREE.Vector3();
  const _rotUp = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  const _altUp = new THREE.Vector3(1, 0, 0);
  const _basisMat = new THREE.Matrix4();
  const _invMat4 = new THREE.Matrix4();

  function computeFacingQuaternion(dirVec, rollDeg, outQuat) {
    _forward.copy(dirVec).negate().normalize();
    const refUp = Math.abs(_forward.y) > 0.985 ? _altUp : _worldUp;
    _right.crossVectors(refUp, _forward).normalize();
    _up.crossVectors(_forward, _right).normalize();

    const roll = (rollDeg || 0) * DEG2RAD;
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    _rotRight.copy(_right).multiplyScalar(c).addScaledVector(_up, s);
    _rotUp.copy(_up).multiplyScalar(c).addScaledVector(_right, -s);

    _basisMat.makeBasis(_rotRight, _rotUp, _forward);
    outQuat.setFromRotationMatrix(_basisMat);
    return outQuat;
  }

  const dsos = [];
  const dsosById = new Map();

  for (let i = 0; i < MILKY_WAY_DSOS.length; i++) {
    const cfg = MILKY_WAY_DSOS[i];
    const isGlobular = cfg.archetype === "globular";
    const isEmission =
      cfg.archetype === "orion" ||
      cfg.archetype === "carina" ||
      cfg.archetype === "eagle" ||
      cfg.archetype === "lagoon" ||
      cfg.archetype === "veil"
        ? 1.0
        : cfg.archetype === "ring"
          ? 0.65
          : cfg.archetype === "crab"
            ? 0.55
            : 0.0;
    const isSNR =
      cfg.archetype === "crab" || cfg.archetype === "veil"
        ? 1.0
        : cfg.archetype === "ring"
          ? 0.35
          : isGlobular
            ? 0.0
            : 0.16;

    const pal = cfg.palette || {
      hAlpha: [0.95, 0.28, 0.30],
      oiii: [0.24, 0.80, 0.94],
      dust: [0.20, 0.12, 0.08],
      ir: [1.0, 0.55, 0.20],
    };

    // -----------------------------------------------------------------------
    // Layer A: Real ESA/Hubble/JWST Sky Plate
    // -----------------------------------------------------------------------
    const plateTex = loadPlateTexture(cfg.plateFile);
    // Shared by plate and photo volume so both shade the photo identically.
    const photoUniforms = {
      uMap: { value: plateTex },
      uAspect: { value: 1.0 },
      uExposure: busU.uExposure,
      uSpecVisible: busU.uSpecVisible,
      uSpecIR: busU.uSpecIR,
      uSpecHalpha: busU.uSpecHalpha,
      uSpecEUV: busU.uSpecEUV,
      uSpecCorona: busU.uSpecCorona,
      uOpticalFilter: busU.uOpticalFilter,
      uLongExposure: busU.uLongExposure,
      uSensitivityEv: busU.uSensitivityEv || { value: 0.0 },
      uEyeVis: { value: cfg.eyeVis ?? 0.0 },
      uIsEmission: { value: isEmission },
      uIsSNR: { value: isSNR },
      uIsGlobular: { value: isGlobular ? 1.0 : 0.0 },
      uColIR: { value: new THREE.Vector3(pal.ir[0], pal.ir[1], pal.ir[2]) },
    };
    const plateMat = new THREE.ShaderMaterial({
      uniforms: {
        ...photoUniforms,
        uCloseFade: { value: 1.0 },
      },
      vertexShader: PLATE_VERTEX_SHADER,
      fragmentShader: PLATE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const plateMesh = new THREE.Mesh(plateGeo, plateMat);
    plateMesh.name = `DSOPlate_${cfg.id}`;
    plateMesh.frustumCulled = false;
    plateMesh.renderOrder = -12;
    platesRoot.add(plateMesh);

    // -----------------------------------------------------------------------
    // Layer B: 3D Volumetric Raymarch + Embedded 3D Star Cluster
    // -----------------------------------------------------------------------
    const group = new THREE.Group();
    group.name = `DSO_${cfg.id}`;
    scene.add(group);

    const volGroup = new THREE.Group();
    volGroup.name = `DSOVolume_${cfg.id}`;
    volGroup.visible = false;

    // Align 3D nebula's +Z face toward the Solar System with exact roll matching Layer A.
    const earthDir = new THREE.Vector3(cfg.dir[0], cfg.dir[1], cfg.dir[2]).normalize();
    computeFacingQuaternion(earthDir, cfg.rollDeg, volGroup.quaternion);
    group.add(volGroup);

    // Precompute constant inverse rotation matrix (transpose of volGroup rotation).
    _invMat4.makeRotationFromQuaternion(volGroup.quaternion).transpose();
    const invRotMat3 = new THREE.Matrix3().setFromMatrix4(_invMat4);

    const seed = hashString(cfg.id);
    const rng = createRng(seed);

    let volMat = null;
    if (!isGlobular) {
      const lightPos =
        cfg.archetype === "eagle"
          ? new THREE.Vector3(0.02, 0.46, 0.14)
          : cfg.archetype === "carina"
            ? new THREE.Vector3(0.0, 0.38, 0.12)
            : cfg.archetype === "lagoon"
              ? new THREE.Vector3(-0.08, 0.06, 0.10)
              : new THREE.Vector3(0.0, 0.0, 0.08);
      volMat = new THREE.ShaderMaterial({
        uniforms: {
          ...photoUniforms,
          uCenterWorld: { value: new THREE.Vector3() },
          uInvRot: { value: invRotMat3 },
          uInvScale: { value: 1.0 },
          uVolFade: { value: 0.0 },
          uSeed: { value: (seed % 1000) * 0.0137 },
          uLightPos: { value: lightPos },
          uVolume: { value: emptyVolTex },
          uNoise: { value: noiseVol.tex },
          uGasMap: { value: emptyGasTex },
        },
        vertexShader: NEBULA_VOLUME_VERTEX_SHADER,
        fragmentShader: PHOTO_VOLUME_FRAGMENT_SHADER,
        side: THREE.BackSide,
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
      });

      const volMesh = new THREE.Mesh(volumeSphereGeo, volMat);
      volMesh.name = `DSORaymarch_${cfg.id}`;
      volMesh.frustumCulled = false;
      volMesh.renderOrder = 10;
      volGroup.add(volMesh);
    } else {
      // Omega Centauri subtle unresolved analytical Plummer stellar core glow.
      volMat = new THREE.ShaderMaterial({
        uniforms: {
          uCenterWorld: { value: new THREE.Vector3() },
          uInvRot: { value: invRotMat3 },
          uInvScale: { value: 1.0 },
          uVolFade: { value: 0.0 },
          uExposure: busU.uExposure,
          uSpecVisible: busU.uSpecVisible,
          uSpecIR: busU.uSpecIR,
          uSpecHalpha: busU.uSpecHalpha,
          uSpecEUV: busU.uSpecEUV,
          uSpecCorona: busU.uSpecCorona,
        },
        vertexShader: NEBULA_VOLUME_VERTEX_SHADER,
        fragmentShader: GLOBULAR_CORE_FRAGMENT_SHADER,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      });

      const coreMesh = new THREE.Mesh(volumeSphereGeo, volMat);
      coreMesh.name = `DSOGlobularCore_${cfg.id}`;
      coreMesh.frustumCulled = false;
      coreMesh.renderOrder = 8;
      volGroup.add(coreMesh);
    }

    // Embedded 3D Star Cluster (1,650-2,200 stars for nebulae; 22,000 Plummer stars for Omega Centauri).
    const starGeo = isGlobular
      ? buildOmegaCentauriGeometry(THREE, rng)
      : buildNebulaClusterGeometry(THREE, cfg, rng);

    const starMat = new THREE.ShaderMaterial({
      uniforms: {
        uPointScale: { value: 100.0 },
        uPixelRatio: { value: typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
        uTime: busU.uTime,
        uClusterFade: { value: 0.0 },
        uExposure: busU.uExposure,
        uSpecVisible: busU.uSpecVisible,
        uSpecIR: busU.uSpecIR,
        uSpecHalpha: busU.uSpecHalpha,
        uSpecEUV: busU.uSpecEUV,
        uSpecCorona: busU.uSpecCorona,
        uIsGlobular: { value: isGlobular ? 1.0 : 0.0 },
      },
      vertexShader: CLUSTER_STAR_VERTEX_SHADER,
      fragmentShader: CLUSTER_STAR_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    const starPoints = new THREE.Points(starGeo, starMat);
    starPoints.name = `DSOStars_${cfg.id}`;
    starPoints.frustumCulled = false;
    // Render gaseous-nebula embedded stars before the premultiplied volume so dark dust pillars
    // genuinely attenuate background cluster stars, while Omega Centauri stars sit atop its core glow.
    starPoints.renderOrder = isGlobular ? 9 : 8;
    volGroup.add(starPoints);

    const item = {
      id: cfg.id,
      cfg,
      name: cfg.name,
      type: cfg.type,
      desc: cfg.desc,
      posKm: cfg.posKm,
      radiusKm: cfg.radiusKm,
      isDso: true,
      group,
      _plateMesh: plateMesh,
      _plateMat: plateMat,
      _plateTex: plateTex,
      _photoUniforms: photoUniforms,
      _photoReady: false,
      _volumeBaked: false,
      _seed: seed,
      _volGroup: volGroup,
      _volMat: volMat,
      _starPoints: starPoints,
      _starMat: starMat,
      _isGlobular: isGlobular,
    };

    dsos.push(item);
    dsosById.set(cfg.id, item);
    dsosById[cfg.id] = item;
  }

  function preparePhoto(item) {
    const img = item._plateTex && item._plateTex.image;
    const w = img && (img.naturalWidth || img.width);
    const h = img && (img.naturalHeight || img.height);
    if (!w || !h) return;
    item._photoReady = true;
    item._photoAspect = w / h;
    item._photoUniforms.uAspect.value = w / h;
  }

  // Lazy-bake the 3D volume ONLY when the user flies within 25 radii of a nebula
  // (keeps startup instant and GPU memory tiny). Supports optional Colab 128^3 atlases.
  function ensureVolumeBaked(item) {
    if (item._volumeBaked || item._isGlobular || !item._photoReady) return;
    item._volumeBaked = true;
    const img = item._plateTex.image;
    try {
      const { volumeTex, gasTex, extractedStars } = bakeNebulaVolume3D(
        THREE,
        item.cfg,
        img,
        item._photoAspect || 1.0,
        item._seed,
        noiseVol,
      );
      item._volMat.uniforms.uVolume.value = volumeTex;
      item._volMat.uniforms.uGasMap.value = gasTex;
      if (extractedStars.length > 0 && item._starPoints) {
        const merged = mergeStarGeometries(THREE, item._starPoints.geometry, extractedStars);
        item._starPoints.geometry.dispose();
        item._starPoints.geometry = merged;
      }
      if (item.cfg.volumeAtlas) {
        loadBakedVolumeAtlas(THREE, `assets/dso/volumes/${item.cfg.volumeAtlas}`, (bakedTex) => {
          const prev = item._volMat.uniforms.uVolume.value;
          item._volMat.uniforms.uVolume.value = bakedTex;
          if (prev && prev !== emptyVolTex) prev.dispose();
        });
      }
    } catch (err) {
      console.warn(`DSO 3D volume bake failed for ${item.id}`, err);
    }
  }

  // -------------------------------------------------------------------------
  // Per-frame update(dt, anchorPosKm, camOffsetKm, kmPerUnit, activeTarget, camFovDeg)
  // -------------------------------------------------------------------------
  function update(dt, anchorPosKm, camOffsetKm, kmPerUnit, activeTarget) {
    const pixelRatio =
      typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const plateClampDist = FAR_CLAMP_UNITS * 0.82;

    for (let i = 0; i < dsos.length; i++) {
      const item = dsos[i];
      const cfg = item.cfg;
      if (!item._photoReady) preparePhoto(item);
      const proj = projectToRender(cfg.posKm, anchorPosKm, camOffsetKm, kmPerUnit, _tmpPos);

      item.group.position.copy(_tmpPos);

      const distKm = proj.distKm;
      const distRatio = distKm / Math.max(cfg.radiusKm, 1.0);
      const isFocused = activeTarget && (activeTarget === item || activeTarget.id === item.id);

      // Layer A: Real Hubble/JWST sky plate cross-fades out smoothly inside 10.5 * radiusKm.
      const plateFade = smoothstepJS(3.6, 10.5, distRatio);
      if (plateFade <= 0.002 || proj.distUnits < 1e-6) {
        item._plateMesh.visible = false;
      } else {
        item._plateMesh.visible = true;
        _dirToDso.copy(_tmpPos).normalize();
        const plateDist = Math.min(proj.distUnits, plateClampDist);

        // True physical angular size locked to J2000 sky!
        // In Visible (Eye), ZERO artificial size inflation (Ring Nebula stays true ~1.5 arcmin, not a glowing marble!).
        // In Astrophoto / narrowband telescope modes, tiny telescopic targets get a subtle 0.22 deg floor so they remain inspectable.
        const isFiltered =
          busU.uLongExposure.value > 0.1 ||
          busU.uSpecIR.value > 0.1 ||
          busU.uSpecHalpha.value > 0.1 ||
          busU.uSpecEUV.value > 0.1 ||
          busU.uSpecCorona.value > 0.1;
        const minSkyDeg = isFiltered ? Math.max(cfg.angDeg, isFocused ? 0.55 : 0.22) : cfg.angDeg;
        const skyAngRad = minSkyDeg * DEG2RAD;
        const trueAngRad = 2.0 * Math.atan((cfg.radiusKm * 1.18) / Math.max(distKm, cfg.radiusKm * 0.5));
        const angDiam = Math.min(Math.max(skyAngRad, trueAngRad), 2.15);
        const plateSize = 2.0 * plateDist * Math.tan(angDiam * 0.5);

        item._plateMesh.position.copy(_dirToDso).multiplyScalar(plateDist);
        item._plateMesh.scale.set(plateSize, plateSize, 1.0);
        computeFacingQuaternion(_dirToDso, cfg.rollDeg, item._plateMesh.quaternion);
        item._plateMat.uniforms.uCloseFade.value = plateFade;
      }

      // Layer B: 3D Volumetric Radiative Transfer + Extracted 3D Star Cluster.
      if (distRatio < 25.0 && item._photoReady && !item._volumeBaked) {
        ensureVolumeBaked(item);
      }
      const volFade = item._isGlobular
        ? 1.0 - smoothstepJS(8.5, 24.5, distRatio)
        : item._volumeBaked ? 1.0 - plateFade : 0.0;
      if (volFade <= 0.002) {
        item._volGroup.visible = false;
      } else {
        item._volGroup.visible = true;
        const renderRadius = Math.max(1e-4, cfg.radiusKm * 1.25 * proj.renderScale);

        item._volGroup.scale.setScalar(renderRadius);
        item._volMat.uniforms.uCenterWorld.value.copy(_tmpPos);
        item._volMat.uniforms.uInvScale.value = 1.0 / renderRadius;
        item._volMat.uniforms.uVolFade.value = volFade;

        item._starMat.uniforms.uClusterFade.value = volFade;
        item._starMat.uniforms.uPixelRatio.value = pixelRatio;
        item._starMat.uniforms.uPointScale.value =
          renderRadius * (item._isGlobular ? 4.4 : 6.2) * pixelRatio;
      }
    }
  }

  return { dsos, dsosById, update };
}
