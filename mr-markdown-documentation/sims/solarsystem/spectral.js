// Shared multi-spectral observatory uniform bus & GLSL shaders.
// Every object in the scene (sky, stars, planets, rings, atmospheres, moons,
// spacecraft, comets, Milky Way nebulae) responds physically to the active band:
//   visible : Human eye / true-color HDR
//   ir      : Mid/Near Infrared (JWST 1-15 um: dust transparent, thermal emission glows on night sides)
//   halpha  : Hydrogen-alpha 656.3 nm narrowband crimson (chromosphere + H-II nebulae pop)
//   euv     : Extreme UV / X-Ray 17-30 nm (SDO/Chandra: coronal loops, polar aurorae, SNRs)
//   corona  : SOHO LASCO C2 coronagraph (occulted star, streaming K-corona & CMEs)

export const SPECTRAL_MODES = [
  { id: "visible", label: "Human Eye", band: "550 nm · Optical", desc: "True naked-eye dynamic range & real solar glare" },
  { id: "astro", label: "Deep Space", band: "550 nm · +5 EV", desc: "High-sensitivity long exposure revealing Milky Way & faint worlds" },
  { id: "nd5", label: "Solar ND-5", band: "550 nm · −5 EV", desc: "10⁻⁵ solar attenuation filter resolving star photospheres" },
  { id: "ir", label: "JWST IR", band: "1–15 µm", desc: "Thermal infrared: dust turns transparent; warm cores & cool stars blaze" },
  { id: "halpha", label: "H-α", band: "656.3 nm", desc: "Narrowband hydrogen emission: chromosphere, filaments & H-II nebulae" },
  { id: "euv", label: "UV / X-Ray", band: "17–30 nm", desc: "High-energy plasma: coronal loops, hot O/B stars & polar aurorae" },
  { id: "corona", label: "Coronagraph", band: "Occulter", desc: "Physical occulting disk blocking stellar photosphere to reveal outer corona" },
];

export function createSpectralBus(THREE) {
  const uniforms = {
    uSpecVisible: { value: 1.0 },
    uSpecIR: { value: 0.0 },
    uSpecHalpha: { value: 0.0 },
    uSpecEUV: { value: 0.0 },
    // Legacy uSpecCorona stays 0.0 so toggling the Coronagraph Occulter NEVER alters background sky/planet colors!
    uSpecCorona: { value: 0.0 },
    // Physical Coronagraph Occulter technique (0 = off, 1 = opaque occulting disk over star photosphere)
    uOcculter: { value: 0.0 },
    // Unified physical sensor sensitivity [-5 EV (ND-5) .. 0 EV (Human Eye) .. +5 EV (Deep Space)]
    uSensitivityEv: { value: 0.0 },
    uSensorGain: { value: 1.0 },
    // Derived convenience uniforms kept strictly consistent with uSensitivityEv
    uOpticalFilter: { value: 0.0 },
    uLongExposure: { value: 0.0 },
    uTime: { value: 0.0 },
    uExposure: { value: 1.0 },
    uWarpBeta: { value: 0.0 },
    uWarpDir: { value: new THREE.Vector3(0, 0, -1) },
    // Travel streak coupling driven ONLY by active cruise velocity (0 during idle/undock/orbit)
    uTravelStreakAmt: { value: 0.0 },
    uTravelBoost: { value: 0.0 },
    // View mode: 0.0 = Physical (closer to real 1:1), 1.0 = Illustrated (orrery globes + approachable star orbs)
    uIllustrated: { value: 0.0 },
    uShowMag: { value: 0.0 },
    uSpaceWeather: { value: 0.0 },
    uSolarStorm: { value: 0.0 },
  };

  let activeMode = "visible";
  let sensitivityEv = 0.0; // [-5..+5] unified gain across ALL bands, stars, glare, sky & planets
  let spectrumPos = 0.34;  // Strict physical EM wavelength [0.00=UV/X, 0.34=Optical, 0.67=H-alpha, 1.00=Infrared]
  let occulterOn = false;  // Independent Coronagraph Occulter technique
  let customSpectrum = false;
  let viewMode = "physical"; // "physical" | "illustrated"

  // Strictly real physical electromagnetic wavelengths (NO techniques on the EM spectrum!)
  const BAND_STOPS = [
    { pos: 0.00, key: "uSpecEUV", mode: "euv" },
    { pos: 0.34, key: "uSpecVisible", mode: "visible" },
    { pos: 0.67, key: "uSpecHalpha", mode: "halpha" },
    { pos: 1.00, key: "uSpecIR", mode: "ir" },
  ];

  function setMode(mode) {
    if (mode === "corona") {
      // Legacy compatibility: Coronagraph preset activates the Occulter technique on Optical
      occulterOn = true;
      customSpectrum = false;
      activeMode = "visible";
      spectrumPos = 0.34;
      sensitivityEv = 0.0;
      return;
    }
    if (!SPECTRAL_MODES.some((m) => m.id === mode)) return;
    activeMode = mode;
    customSpectrum = false;
    occulterOn = false;
    if (mode === "nd5") {
      sensitivityEv = -5.0;
      spectrumPos = 0.34;
    } else if (mode === "astro") {
      sensitivityEv = 5.0;
      spectrumPos = 0.34;
    } else if (mode === "visible") {
      sensitivityEv = 0.0;
      spectrumPos = 0.34;
    } else if (mode === "euv") {
      spectrumPos = 0.00;
    } else if (mode === "halpha") {
      spectrumPos = 0.67;
    } else if (mode === "ir") {
      spectrumPos = 1.00;
    }
  }

  function setOcculter(on) {
    occulterOn = Boolean(on);
  }

  function setSensitivity(ev) {
    sensitivityEv = Math.max(-5.0, Math.min(5.0, Number(ev) || 0));
    if (activeMode === "visible" || activeMode === "astro" || activeMode === "nd5") {
      if (sensitivityEv <= -4.4) activeMode = "nd5";
      else if (sensitivityEv >= 4.2) activeMode = "astro";
      else activeMode = "visible";
    }
  }

  function setSpectrumPos(t) {
    spectrumPos = Math.max(0, Math.min(1, Number(t) || 0));
    customSpectrum = true;
    let best = BAND_STOPS[1];
    let bestD = Infinity;
    for (let i = 0; i < BAND_STOPS.length; i++) {
      const d = Math.abs(spectrumPos - BAND_STOPS[i].pos);
      if (d < bestD) { bestD = d; best = BAND_STOPS[i]; }
    }
    if (best.mode === "visible") {
      activeMode = sensitivityEv <= -4.4 ? "nd5" : sensitivityEv >= 4.2 ? "astro" : "visible";
    } else {
      activeMode = best.mode;
    }
  }

  function setManualAttenuation(val) {
    const a = Math.max(0, Math.min(1, Number(val) || 0));
    setSensitivity(-a * 5.0);
  }

  function update(dt) {
    const ease = 1 - Math.exp(-dt * 9.0);
    const targets = {
      uSpecVisible: 0.0,
      uSpecIR: 0.0,
      uSpecHalpha: 0.0,
      uSpecEUV: 0.0,
      uSpecCorona: 0.0,
      uOcculter: occulterOn ? 1.0 : 0.0,
      uSensitivityEv: sensitivityEv,
      uSensorGain: Math.pow(2.0, sensitivityEv * 0.72),
      uOpticalFilter: Math.max(0, Math.min(1, -sensitivityEv / 5.0)),
      uLongExposure: Math.max(0, Math.min(1, sensitivityEv / 5.0)),
      uIllustrated: viewMode === "illustrated" ? 1.0 : 0.0,
    };

    if (customSpectrum) {
      for (let i = 0; i < BAND_STOPS.length - 1; i++) {
        const a = BAND_STOPS[i];
        const b = BAND_STOPS[i + 1];
        if (spectrumPos >= a.pos && spectrumPos <= b.pos) {
          const w = (spectrumPos - a.pos) / Math.max(1e-5, b.pos - a.pos);
          targets[a.key] = 1.0 - w;
          targets[b.key] = w;
          break;
        }
      }
    } else {
      const isVisBand = activeMode === "visible" || activeMode === "astro" || activeMode === "nd5";
      targets.uSpecVisible = isVisBand ? 1.0 : 0.0;
      targets.uSpecIR = activeMode === "ir" ? 1.0 : 0.0;
      targets.uSpecHalpha = activeMode === "halpha" ? 1.0 : 0.0;
      targets.uSpecEUV = activeMode === "euv" ? 1.0 : 0.0;
    }

    for (const k in targets) {
      const cur = uniforms[k].value;
      const nxt = cur + (targets[k] - cur) * ease;
      uniforms[k].value = Math.abs(nxt - targets[k]) < 0.001 ? targets[k] : nxt;
    }
    uniforms.uTime.value += dt;
  }

  return {
    uniforms,
    getMode: () => activeMode,
    setMode,
    getOcculter: () => occulterOn,
    setOcculter,
    getSensitivity: () => sensitivityEv,
    setSensitivity,
    getSpectrumPos: () => spectrumPos,
    setSpectrumPos,
    getManualAttenuation: () => Math.max(0, -sensitivityEv / 5.0),
    setManualAttenuation,
    getViewMode: () => viewMode,
    setViewMode: (m) => { viewMode = m === "illustrated" ? "illustrated" : "physical"; },
    update,
  };
}

// Reusable GLSL snippet transforming any lit planetary/moon surface into physically accurate
// Visible, Thermal IR (true blackbody temperature emission), narrowband H-alpha, or EUV/X-ray.
export const PLANET_SPECTRAL_GLSL = `
  uniform float uSpecVisible;
  uniform float uSpecIR;
  uniform float uSpecHalpha;
  uniform float uSpecEUV;
  uniform float uSpecCorona;
  uniform float uSensorGain;

  vec3 thermalRamp(float t) {
    // Scientifically calibrated mid-IR heat palette: cold black -> deep indigo -> plum -> ember -> gold -> white
    t = clamp(t, 0.0, 1.0);
    vec3 c0 = vec3(0.01, 0.005, 0.025);
    vec3 c1 = vec3(0.22, 0.04, 0.28);
    vec3 c2 = vec3(0.84, 0.22, 0.06);
    vec3 c3 = vec3(1.00, 0.72, 0.16);
    vec3 c4 = vec3(1.00, 0.98, 0.90);
    if (t < 0.25) return mix(c0, c1, t / 0.25);
    if (t < 0.55) return mix(c1, c2, (t - 0.25) / 0.30);
    if (t < 0.82) return mix(c2, c3, (t - 0.55) / 0.27);
    return mix(c3, c4, (t - 0.82) / 0.18);
  }

  vec3 applySpectralSurface(
    vec3 visColor,
    vec3 albedoRgb,
    float ndl,
    float latAbs,
    float baseHeat,
    float internalHeat,
    float bandNoise,
    float auroraSignal
  ) {
    float sens = clamp(pow(max(uSensorGain, 0.01), 0.72), 0.02, 6.0);
    vec3 outCol = visColor * uSpecVisible;

    // 1. Infrared (1-15 um): true thermal emission scaled by body temperature & sensor sensitivity!
    //    Hot worlds (Venus 737K, Mercury sunlit side, Jupiter/Saturn internal heat bands, Earth 288K) glow;
    //    cold outer icy worlds (Uranus/Neptune 72K, Pluto/Eris 35K, dark lunar night) emit nearly zero mid-IR!
    if (uSpecIR > 0.002) {
      float dayWarmth = smoothstep(-0.18, 0.95, ndl) * (0.48 - 0.18 * latAbs) * clamp(baseHeat * 2.2, 0.04, 1.0);
      float lumAlb = dot(albedoRgb, vec3(0.299, 0.587, 0.114));
      float darkBeltHot = smoothstep(0.56, 0.08, lumAlb) * internalHeat;
      float heat = clamp(
        baseHeat * 0.44 + dayWarmth * (1.0 - internalHeat * 0.65) + darkBeltHot * 0.62 + bandNoise * 0.07 * max(baseHeat, internalHeat),
        0.0,
        0.92
      );
      // Planck/Wien mid-IR emission falls off steeply for cold bodies (heat < 0.15 -> dark!)
      float irFlux = smoothstep(0.06, 0.52, heat) * (0.28 + 0.88 * heat);
      outCol += thermalRamp(heat) * irFlux * sens * uSpecIR;
    }

    // 2. H-alpha (656.3 nm): planets do NOT self-emit H-alpha! Only weak reflected solar continuum
    //    at 656.3 nm (dark on night side) + faint crimson hydrogen aurora at magnetic poles.
    if (uSpecHalpha > 0.002) {
      float lum = dot(visColor, vec3(0.65, 0.25, 0.10));
      vec3 haCol = vec3(1.0, 0.16, 0.12) * (lum * 0.22 + auroraSignal * 0.95 * sens);
      outCol += haCol * uSpecHalpha;
    }

    // 3. EUV / X-Ray (17-30 nm): cold rock, water, and clouds do NOT emit X-rays!
    //    Only ultra-faint solar X-ray fluorescence on dayside (~1.2%) + blazing polar X-ray/UV aurorae!
    if (uSpecEUV > 0.002) {
      float rimFluoresce = max(0.0, ndl) * 0.014 * sens;
      vec3 euvCol = vec3(0.16, 0.38, 0.92) * rimFluoresce + vec3(0.45, 0.84, 1.0) * auroraSignal * 2.4 * sens;
      outCol += euvCol * uSpecEUV;
    }

    return outCol;
  }
`;
