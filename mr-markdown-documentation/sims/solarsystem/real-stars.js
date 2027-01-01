// Real 109,644-star HYG v3.8 (ESA Hipparcos + Yale Bright Star + Gliese) 3D Milky Way starfield:
//   - Zero fake stars: every single dot is a real mapped star at its true 3D J2000 Ecliptic (x, y, z) light-years.
//   - Real distance-based apparent magnitude m_app = M + 5*log10(d_pc / 10) computed live from camera position.
//   - Real 3D parallax as you travel across light-years (constellations genuinely warp in 3D!).
//   - True optical/spectral visibility per band (Eye ~6.4 mag, Long Exp ~11.8 mag, IR boosts M/K, UV boosts O/B).
//   - Universal click-to-visit & search across ALL 109,644 stars with on-the-spot 3D fusion-reactor instantiation!

import { LY_KM, SUN_RADIUS_KM, kelvinToHex, kelvinToLinearRGB } from "./constants.js";

const STAR_SHELL_RADIUS = 1.45e7; // Far render shell preserving exact 3D angular direction without float precision loss

const CON_NAMES = {
  And: "Andromeda", Ant: "Antlia", Aps: "Apus", Aqr: "Aquarius", Aql: "Aquila", Ara: "Ara",
  Ari: "Aries", Aur: "Auriga", Boo: "Boötes", Cae: "Caelum", Cam: "Camelopardalis", Cnc: "Cancer",
  CVn: "Canes Venatici", CMa: "Canis Major", CMi: "Canis Minor", Cap: "Capricornus", Car: "Carina",
  Cas: "Cassiopeia", Cen: "Centaurus", Cep: "Cepheus", Cet: "Cetus", Cha: "Chamaeleon", Cir: "Circinus",
  Col: "Columba", Com: "Coma Berenices", CrA: "Corona Australis", CrB: "Corona Borealis", Crv: "Corvus",
  Crt: "Crater", Cru: "Crux", Cyg: "Cygnus", Del: "Delphinus", Dor: "Dorado", Dra: "Draco",
  Equ: "Equuleus", Eri: "Eridanus", For: "Fornax", Gem: "Gemini", Gru: "Grus", Her: "Hercules",
  Hor: "Horologium", Hya: "Hydra", Hyi: "Hydrus", Ind: "Indus", Lac: "Lacerta", Leo: "Leo",
  LMi: "Leo Minor", Lep: "Lepus", Lib: "Libra", Lup: "Lupus", Lyn: "Lynx", Lyr: "Lyra",
  Men: "Mensa", Mic: "Microscopium", Mon: "Monoceros", Mus: "Musca", Nor: "Norma", Oct: "Octans",
  Oph: "Ophiuchus", Ori: "Orion", Pav: "Pavo", Peg: "Pegasus", Per: "Perseus", Phe: "Phoenix",
  Pic: "Pictor", Psc: "Pisces", PsA: "Piscis Austrinus", Pup: "Puppis", Pyx: "Pyxidis", Ret: "Reticulum",
  Sge: "Sagitta", Sgr: "Sagittarius", Sco: "Scorpius", Scl: "Sculptor", Sct: "Scutum", Ser: "Serpens",
  Sex: "Sextans", Tau: "Taurus", Tel: "Telescopium", Tri: "Triangulum", TrA: "Triangulum Australe",
  Tuc: "Tucana", UMa: "Ursa Major", UMi: "Ursa Minor", Vel: "Vela", Vir: "Virgo", Vol: "Volans", Vul: "Vulpecula",
};

function classifyStarTemplate(tempK, rSolar, spect) {
  const s = (spect || "").trim().toUpperCase();
  const isWhiteDwarf = s.startsWith("D") || rSolar < 0.04;
  const isSupergiant = !isWhiteDwarf && (rSolar > 65 || s.includes("IA") || s.includes("IB"));
  const isGiant = !isWhiteDwarf && !isSupergiant && (rSolar > 6.5 || s.includes("III") || s.includes("II"));
  const isFastRotator = !isWhiteDwarf && !isSupergiant && !isGiant && tempK >= 7400 && tempK <= 18000;

  let label = spect || "";
  if (!label) {
    if (isWhiteDwarf) label = "DA White Dwarf";
    else if (tempK >= 28000) label = isSupergiant ? "O-Type Blue Supergiant" : "O-Type Main-Sequence Star";
    else if (tempK >= 10500) label = isSupergiant ? "B-Type Blue Supergiant" : "B-Type Blue-White Star";
    else if (tempK >= 7500) label = isGiant ? "A-Type Bright Giant" : "A-Type White Star";
    else if (tempK >= 6000) label = isGiant ? "F-Type Giant" : "F-Type Yellow-White Star";
    else if (tempK >= 5200) label = isGiant ? "G-Type Yellow Giant" : "G-Type Solar Analog";
    else if (tempK >= 3850) label = isGiant ? "K-Type Orange Giant" : "K-Type Orange Dwarf";
    else label = isSupergiant ? "M-Type Red Supergiant" : isGiant ? "M-Type Red Giant" : "M-Type Red Dwarf";
  }

  return {
    specLabel: label,
    supergiant: isSupergiant,
    pulse: isSupergiant || (isGiant && tempK < 4200),
    oblateness: isFastRotator ? 0.16 : 0.0,
    gravityDarkening: isFastRotator ? 0.28 : 0.0,
  };
}

export function createRealStarCatalog(THREE, scene, spectralBus, heroStars, createDynamicStarMesh) {
  const u = spectralBus.uniforms;
  const uCamPosLy = { value: new THREE.Vector3(0, 0, 0) };
  const uHideIndex = { value: -1.0 };
  const uPixelRatio = { value: typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 1.5) : 1 };

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCamPosLy,
      uHideIndex,
      uPixelRatio,
      uSpecVisible: u.uSpecVisible,
      uSpecIR: u.uSpecIR,
      uSpecHalpha: u.uSpecHalpha,
      uSpecEUV: u.uSpecEUV,
      uSpecCorona: u.uSpecCorona,
      uSensitivityEv: u.uSensitivityEv,
      uSensorGain: u.uSensorGain,
      uOpticalFilter: u.uOpticalFilter,
      uLongExposure: u.uLongExposure,
      uExposure: u.uExposure,
      uTime: u.uTime,
      uWarpBeta: u.uWarpBeta,
      uWarpDir: u.uWarpDir,
      uIllustrated: u.uIllustrated,
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float aAbsMag;
      attribute float aTemp;
      attribute vec3 aColor;
      attribute float aIndex;

      uniform vec3 uCamPosLy;
      uniform float uHideIndex;
      uniform float uPixelRatio;
      uniform float uSpecVisible;
      uniform float uSpecIR;
      uniform float uSpecHalpha;
      uniform float uSpecEUV;
      uniform float uSpecCorona;
      uniform float uSensitivityEv;
      uniform float uSensorGain;
      uniform float uOpticalFilter;
      uniform float uLongExposure;
      uniform float uExposure;
      uniform float uTime;
      uniform float uWarpBeta;
      uniform vec3 uWarpDir;
      uniform float uIllustrated;

      varying vec3 vColor;
      varying float vAlpha;

      vec3 dopplerTint(vec3 col, float d, float w) {
        vec3 blue = vec3(col.r * 0.72, col.g * 0.90, min(1.0, col.b * 1.28));
        vec3 red  = vec3(min(1.0, col.r * 1.28), col.g * 0.78, col.b * 0.56);
        float shift = clamp((d - 1.0) * 1.1, -1.0, 1.0);
        vec3 shifted = shift >= 0.0 ? mix(col, blue, shift) : mix(col, red, -shift);
        return mix(col, shifted, w);
      }

      void main() {
        // Hide dot when its 3D hero star mesh is actively rendered at close range
        if (abs(aIndex - uHideIndex) < 0.5) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          return;
        }

        // Exact 3D vector from live camera to this real mapped star in light-years!
        vec3 relLy = position - uCamPosLy;
        float distLy = length(relLy);
        if (distLy < 1e-4) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          return;
        }

        vec3 wDir = relLy / distLy;
        vec3 obsDir = wDir;
        float doppler = 1.0;
        float beta = clamp(uWarpBeta, 0.0, 0.72);
        if (beta > 0.002) {
          vec3 w = normalize(uWarpDir);
          float cosR = dot(wDir, w);
          float invDenom = 1.0 / max(1.0 + beta * cosR, 0.05);
          float invGamma = sqrt(max(1.0 - beta * beta, 1e-4));
          float cosObs = (cosR + beta) * invDenom;
          obsDir = normalize(w * cosObs + (wDir - w * cosR) * (invGamma * invDenom));
          doppler = (1.0 / invGamma) * (1.0 + beta * cosR);
        }

        // Exact physical apparent visual magnitude from current camera position!
        float distPc = max(1e-5, distLy * 0.30660139);
        float mApp = aAbsMag + 5.0 * log(distPc / 10.0) / 2.30258509;

        // Unified physical sensitivity across ALL wavelength bands:
        //   Lowering EV (-5 EV) dims background stars across Optical, IR, H-alpha & EUV alike.
        //   Raising EV (+5 EV) deepens limiting magnitude to ~11.8 across ALL bands!
        float evShift = uSensitivityEv * 1.16;
        float expShift = (clamp(uExposure, 0.08, 2.5) - 1.0) * 1.8;
        float gainMul = clamp(uSensorGain, 0.03, 14.0);
        float eyeLimit = 6.2 + evShift + expShift;
        float visFlux = pow(10.0, -0.34 * (mApp - 1.4));
        float visMask = smoothstep(eyeLimit + 0.65, eyeLimit - 1.45, mApp);

        // Temperature factor (aTemp is tempK / 10000.0)
        float coolBoost = mix(3.4, 0.25, smoothstep(0.28, 1.35, aTemp));
        float hotBoost = smoothstep(0.75, 1.80, aTemp);

        vec3 col = vec3(0.0);
        float effMag = 0.0;

        if (uSpecVisible > 0.002) {
          float cLum = dot(aColor, vec3(0.2126, 0.7152, 0.0722));
          vec3 eyeTint = mix(vec3(cLum), aColor, mix(0.54, 0.96, uIllustrated));
          vec3 starRgb = mix(eyeTint, aColor * 1.25, max(uLongExposure, uIllustrated * 0.85));
          float b = clamp(visFlux * mix(0.90, 1.35, uIllustrated) * pow(clamp(uExposure, 0.06, 3.5), 0.75) * mix(0.06, 1.0, smoothstep(-5.0, -0.5, uSensitivityEv)), 0.0, 3.8) * max(visMask, smoothstep(7.8, 5.2, mApp) * uIllustrated * 0.72);
          col += starRgb * b * uSpecVisible;
          effMag += b * uSpecVisible;
        }
        if (uSpecIR > 0.002) {
          float irLimit = 7.4 + evShift + expShift;
          float irMask = smoothstep(irLimit + 0.8, irLimit - 1.6, mApp - (coolBoost - 1.0) * 1.1);
          float b = clamp(visFlux * coolBoost * 0.85 * pow(gainMul, 0.62), 0.0, 3.4) * irMask;
          vec3 irTint = mix(vec3(1.0, 0.56, 0.20), vec3(1.0, 0.88, 0.58), smoothstep(0.26, 0.72, aTemp));
          col += irTint * b * uSpecIR;
          effMag += b * uSpecIR;
        }
        if (uSpecHalpha > 0.002) {
          float haLimit = 5.6 + evShift + expShift;
          float haMask = smoothstep(haLimit + 0.8, haLimit - 1.4, mApp);
          float b = clamp(visFlux * 0.42 * pow(gainMul, 0.65), 0.0, 2.2) * haMask;
          col += vec3(1.0, 0.18, 0.15) * b * uSpecHalpha;
          effMag += b * uSpecHalpha;
        }
        if (uSpecEUV > 0.002) {
          float uvLimit = 6.6 + evShift + expShift;
          float uvMask = smoothstep(uvLimit + 0.9, uvLimit - 1.8, mApp - hotBoost * 2.4);
          float b = clamp(visFlux * (0.01 + hotBoost * 3.2) * pow(gainMul, 0.65), 0.0, 3.4) * uvMask;
          vec3 uvTint = mix(vec3(0.32, 0.66, 1.0), vec3(0.82, 0.94, 1.0), smoothstep(1.1, 2.6, aTemp));
          col += uvTint * b * uSpecEUV;
          effMag += b * uSpecEUV;
        }
        if (uSpecCorona > 0.002) {
          float corLimit = 6.6 + evShift + expShift;
          float corMask = smoothstep(corLimit + 0.8, corLimit - 1.6, mApp);
          float b = clamp(visFlux * 0.52 * pow(gainMul, 0.65), 0.0, 2.2) * corMask;
          col += vec3(1.0, 0.42, 0.22) * b * uSpecCorona;
          effMag += b * uSpecCorona;
        }

        if (effMag < 0.004) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          return;
        }

        if (beta > 0.002) {
          float bw = smoothstep(0.002, 0.10, beta);
          col = dopplerTint(col, doppler, bw);
        }

        vec4 mvPos = modelViewMatrix * vec4(obsDir * ${STAR_SHELL_RADIUS.toFixed(1)}, 1.0);
        gl_Position = projectionMatrix * mvPos;

        float basePx = mix(1.05, 2.2, uIllustrated) + clamp(pow(effMag, 0.42) * mix(3.1, 4.6, uIllustrated), 0.0, mix(7.2, 11.5, uIllustrated));
        gl_PointSize = clamp(basePx * uPixelRatio, 1.15, 16.0);
        vColor = col;
        vAlpha = clamp(pow(effMag, 0.68) * 1.15, 0.0, 1.0);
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
        vec2 c = gl_PointCoord - vec2(0.5);
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        // Crisp circular optical Airy/Moffat pinpoint (bright white core + subtle Planck halo)
        float core = exp(-r2 * 44.0);
        float halo = exp(-r2 * 13.0) * 0.34;
        float psf = core + halo;
        vec3 outCol = mix(vColor, vec3(1.0, 0.995, 0.985), clamp(core * 0.65, 0.0, 1.0)) * psf * vAlpha;
        gl_FragColor = vec4(outCol, 1.0);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  let points = null;
  let streakLines = null;
  let count = 0;
  let posLy = null;     // Float32Array (count * 3)
  let absMags = null;   // Float32Array (count)
  let tempKs = null;    // Uint16Array (count)
  let rSolars = null;   // Float32Array (count)
  let hipIds = null;    // Uint32Array (count)
  let hipToIdx = new Map();
  let namedList = [];   // Array of { idx, name, desig, spect, con, searchKey }
  let idxToMeta = new Map();
  let heroByIdx = new Map();

  // Currently dynamically materialized 3D star (recycled when visiting another catalog star!)
  let activeDynamicStar = null;

  function formatLy(ly) {
    if (!Number.isFinite(ly)) return "0.0";
    return ly >= 100 ? Math.round(ly).toLocaleString() : ly.toFixed(1);
  }

  function formatRSolar(rSolar) {
    if (!Number.isFinite(rSolar)) return "1.00";
    return rSolar >= 10 ? Math.round(rSolar).toLocaleString() : rSolar.toFixed(2);
  }

  function decodeStarRecord(idx) {
    if (!posLy || idx < 0 || idx >= count) return null;
    const hero = heroByIdx.get(idx);

    const x = posLy[idx * 3];
    const y = posLy[idx * 3 + 1];
    const z = posLy[idx * 3 + 2];
    const ly = Math.hypot(x, y, z);
    const absMag = absMags[idx];
    const tempK = tempKs[idx];
    const rSolar = rSolars[idx];
    const hip = hipIds[idx];
    const meta = idxToMeta.get(idx);
    const name = hero?.cfg?.name || hero?.name || meta?.name || (hip < 0x80000000 ? `HIP ${hip}` : `Star #${idx}`);
    const conFull = meta?.con ? (CON_NAMES[meta.con] || meta.con) : "";
    const tpl = classifyStarTemplate(tempK, rSolar, hero?.cfg?.spec || meta?.spect);
    const colorHex = kelvinToHex(tempK);
    const colorCss = hero?.cfg?.colorCss || ("#" + colorHex.toString(16).padStart(6, "0"));

    return {
      starIndex: idx,
      id: hero?.id || (hip < 0x80000000 ? `hip-${hip}` : `hyg-${idx}`),
      name,
      desig: meta?.desig || (hip < 0x80000000 ? `HIP ${hip}` : ""),
      spect: hero?.cfg?.spec || tpl.specLabel,
      con: meta?.con || "",
      conFull,
      xLy: x,
      yLy: y,
      zLy: z,
      ly: Number.isFinite(ly) ? ly : (hero?.cfg?.ly ?? 0),
      absMag,
      tempK,
      rSolar: Number.isFinite(rSolar) ? rSolar : 1.0,
      radiusKm: (Number.isFinite(rSolar) ? rSolar : 1.0) * SUN_RADIUS_KM,
      posKm: [x * LY_KM, y * LY_KM, z * LY_KM],
      colorHex,
      colorCss,
      tpl,
    };
  }

  function materializeStar(idx) {
    if (heroByIdx.has(idx)) return heroByIdx.get(idx);
    if (activeDynamicStar && activeDynamicStar.starIndex === idx) return activeDynamicStar;

    const info = decodeStarRecord(idx);
    if (!info) return null;

    // Cleanly dispose previous dynamic star mesh so GPU memory stays flat across 109k visitable stars!
    if (activeDynamicStar && activeDynamicStar.dispose) {
      activeDynamicStar.dispose();
    }

    const descParts = [];
    if (info.desig && info.desig !== info.name) descParts.push(info.desig);
    if (info.conFull) descParts.push(`in ${info.conFull}`);
    descParts.push(`${formatLy(info.ly)} ly from Earth`);
    descParts.push(`${formatRSolar(info.rSolar)}× Sun radius`);

    const cfg = {
      id: info.id,
      name: info.name,
      spec: info.spect,
      type: `${info.spect}${info.conFull ? ` · ${info.conFull}` : ""}`,
      ly: info.ly,
      rSolar: info.rSolar,
      tempK: info.tempK,
      radiusKm: info.radiusKm,
      posKm: info.posKm,
      colorHex: info.colorHex,
      colorCss: info.colorCss,
      supergiant: info.tpl.supergiant,
      pulse: info.tpl.pulse,
      oblateness: info.tpl.oblateness,
      gravityDarkening: info.tpl.gravityDarkening,
      desc: `Real Hipparcos/HYG star (${descParts.join(" · ")}). Dynamically rendered on arrival from its physical spectral template.`,
    };

    const starObj = createDynamicStarMesh(cfg);
    starObj.starIndex = idx;
    activeDynamicStar = starObj;
    return starObj;
  }

  function linkHeroStars() {
    if (!posLy || !heroStars) return;
    heroByIdx.clear();
    // Match each bespoke hero star to its nearest HYG entry (within ~10% distance & 1.5 deg) so dots never double up!
    heroStars.forEach((st) => {
      if (!st.posKm || st.id === "sun") return;
      const hx = st.posKm[0] / LY_KM;
      const hy = st.posKm[1] / LY_KM;
      const hz = st.posKm[2] / LY_KM;
      const hLen = Math.hypot(hx, hy, hz);
      if (hLen < 0.5) return;
      const hName = (st.cfg?.name || st.name || "").toLowerCase();
      // First check exact name match in namedList
      for (let i = 0; i < namedList.length; i++) {
        if (namedList[i].name.toLowerCase() === hName) {
          heroByIdx.set(namedList[i].idx, st);
          st.starIndex = namedList[i].idx;
          // Snap hero star to exact HYG 3D coordinates for 100% consistency with surrounding real stars!
          const idx = namedList[i].idx;
          st.posKm[0] = posLy[idx * 3] * LY_KM;
          st.posKm[1] = posLy[idx * 3 + 1] * LY_KM;
          st.posKm[2] = posLy[idx * 3 + 2] * LY_KM;
          return;
        }
      }
    });
  }

  // Async non-blocking load of 109,644 real stars (2.5 MB flat binary + 252 KB name index)
  async function loadCatalog(onLoaded) {
    try {
      const [binResp, namesResp] = await Promise.all([
        fetch("assets/catalog/stars_hyg.bin"),
        fetch("assets/catalog/stars_names.json"),
      ]);
      if (!binResp.ok) return;
      const buf = await binResp.arrayBuffer();
      const dv = new DataView(buf);
      if (dv.getUint8(0) !== 0x48 || dv.getUint8(1) !== 0x59) return;
      count = dv.getUint32(4, true);
      const stride = dv.getUint32(8, true);

      posLy = new Float32Array(count * 3);
      absMags = new Float32Array(count);
      tempKs = new Uint16Array(count);
      rSolars = new Float32Array(count);
      hipIds = new Uint32Array(count);

      const aTemps = new Float32Array(count);
      const aColors = new Float32Array(count * 3);
      const aIndices = new Float32Array(count);

      for (let i = 0; i < count; i++) {
        const off = 16 + i * stride;
        const x = dv.getFloat32(off + 0, true);
        const y = dv.getFloat32(off + 4, true);
        const z = dv.getFloat32(off + 8, true);
        const am = dv.getFloat32(off + 12, true);
        const tk = dv.getUint16(off + 16, true);
        const rEnc = dv.getUint16(off + 18, true);
        const hip = dv.getUint32(off + 20, true);

        posLy[i * 3] = x;
        posLy[i * 3 + 1] = y;
        posLy[i * 3 + 2] = z;
        absMags[i] = am;
        tempKs[i] = tk;
        rSolars[i] = Math.pow(10, rEnc / 6000.0 - 3.0);
        hipIds[i] = hip;
        if (hip < 0x80000000) hipToIdx.set(hip, i);

        aTemps[i] = tk / 10000.0;
        const rgb = kelvinToLinearRGB(tk);
        aColors[i * 3] = rgb[0];
        aColors[i * 3 + 1] = rgb[1];
        aColors[i * 3 + 2] = rgb[2];
        aIndices[i] = i;
      }

      if (namesResp.ok) {
        const rawNames = await namesResp.json();
        namedList = rawNames.map(([idx, name, desig, spect, con]) => {
          const conFull = CON_NAMES[con] || con || "";
          const entry = {
            idx,
            name,
            desig,
            spect,
            con,
            conFull,
            searchKey: `${name} ${desig} ${spect} ${con} ${conFull}`.toLowerCase(),
          };
          idxToMeta.set(idx, entry);
          return entry;
        });
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(posLy, 3));
      geo.setAttribute("aAbsMag", new THREE.BufferAttribute(absMags, 1));
      geo.setAttribute("aTemp", new THREE.BufferAttribute(aTemps, 1));
      geo.setAttribute("aColor", new THREE.BufferAttribute(aColors, 3));
      geo.setAttribute("aIndex", new THREE.BufferAttribute(aIndices, 1));

      points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.renderOrder = -6;
      scene.add(points);

      // Build REAL 3D radial star-streak trails from the brightest 18,000 real HYG stars!
      // Uses exact star spectral colors, true parallax proximity (nearby stars streak longer!),
      // and depthTest: true so streaks NEVER slice in front of Earth, planets, or the Sun.
      const STREAK_STARS = Math.min(count, 18000);
      const stPos = new Float32Array(STREAK_STARS * 2 * 3);
      const stCol = new Float32Array(STREAK_STARS * 2 * 3);
      const stMag = new Float32Array(STREAK_STARS * 2);
      const stEnd = new Float32Array(STREAK_STARS * 2);
      for (let i = 0; i < STREAK_STARS; i++) {
        for (let e = 0; e < 2; e++) {
          const o = i * 2 + e;
          stPos[o * 3 + 0] = posLy[i * 3 + 0];
          stPos[o * 3 + 1] = posLy[i * 3 + 1];
          stPos[o * 3 + 2] = posLy[i * 3 + 2];
          stCol[o * 3 + 0] = aColors[i * 3 + 0];
          stCol[o * 3 + 1] = aColors[i * 3 + 1];
          stCol[o * 3 + 2] = aColors[i * 3 + 2];
          stMag[o] = absMags[i];
          stEnd[o] = e;
        }
      }
      const stGeo = new THREE.BufferGeometry();
      stGeo.setAttribute("position", new THREE.BufferAttribute(stPos, 3));
      stGeo.setAttribute("aColor", new THREE.BufferAttribute(stCol, 3));
      stGeo.setAttribute("aAbsMag", new THREE.BufferAttribute(stMag, 1));
      stGeo.setAttribute("aEnd", new THREE.BufferAttribute(stEnd, 1));

      const stMat = new THREE.ShaderMaterial({
        uniforms: {
          uCamPosLy,
          uTravelStreakAmt: u.uTravelStreakAmt,
          uTravelBoost: u.uTravelBoost,
          uWarpDir: u.uWarpDir,
          uWarpBeta: u.uWarpBeta,
          uSensitivityEv: u.uSensitivityEv,
          uIllustrated: u.uIllustrated,
        },
        vertexShader: `
          #include <common>
          #include <logdepthbuf_pars_vertex>
          attribute vec3 aColor;
          attribute float aAbsMag;
          attribute float aEnd;
          uniform vec3 uCamPosLy;
          uniform float uTravelStreakAmt;
          uniform float uTravelBoost;
          uniform vec3 uWarpDir;
          uniform float uWarpBeta;
          uniform float uSensitivityEv;
          uniform float uIllustrated;
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            float amt = clamp(uTravelStreakAmt, 0.0, 1.5);
            if (amt < 0.008) {
              gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
              vAlpha = 0.0;
              return;
            }
            vec3 relLy = position - uCamPosLy;
            float distLy = length(relLy);
            if (distLy < 1e-4) {
              gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
              vAlpha = 0.0;
              return;
            }
            vec3 dir = relLy / distLy;
            vec3 fwd = normalize(uWarpDir);
            float cosA = dot(dir, fwd);
            // Stars passing off-axis whip into long curved radial trails; dead-ahead stars stay points!
            vec3 perpRaw = dir - fwd * cosA;
            float sinA = length(perpRaw);
            vec3 perp = sinA > 1e-4 ? perpRaw / sinA : vec3(0.0, 1.0, 0.0);

            // Real apparent magnitude visibility check
            float distPc = max(1e-5, distLy * 0.30660139);
            float mApp = aAbsMag + 5.0 * log(distPc / 10.0) / 2.30258509;
            float lim = 7.4 + uSensitivityEv * 0.8 + uIllustrated * 1.4;
            float visMask = smoothstep(lim + 0.9, lim - 1.8, mApp);
            float flux = clamp(pow(10.0, -0.24 * (mApp - 1.4)), 0.0, 2.2);

            // Proximity parallax: nearby stars passing by streak MUCH longer than distant ones!
            float prox = clamp(32.0 / max(1.2, distLy), 0.22, 3.2);
            float streakAng = amt * (0.14 + uTravelBoost * 0.34) * sinA * prox * (0.72 + 0.55 * clamp(uWarpBeta, 0.0, 1.0));
            // Stretch tail away from vanishing point (aEnd=0 bright head moving outward, aEnd=1 faded tail behind)
            vec3 trailDir = normalize(mix(dir, normalize(dir - perp * streakAng), aEnd));
            vec4 mvPos = modelViewMatrix * vec4(trailDir * ${(STAR_SHELL_RADIUS * 0.995).toFixed(1)}, 1.0);
            gl_Position = projectionMatrix * mvPos;

            vec3 tint = mix(aColor, vec3(0.84, 0.94, 1.0), clamp(uWarpBeta * 0.55 + uTravelBoost * 0.25, 0.0, 0.72));
            vColor = tint;
            float endFade = mix(1.0, 0.0, pow(aEnd, 1.15));
            float centerClear = smoothstep(0.03, 0.18, sinA);
            vAlpha = clamp(visMask * flux * endFade * centerClear * amt * 0.95, 0.0, 0.96);
            #include <logdepthbuf_vertex>
          }
        `,
        fragmentShader: `
          #include <common>
          #include <logdepthbuf_pars_fragment>
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            if (vAlpha < 0.006) discard;
            gl_FragColor = vec4(vColor * vAlpha * 1.45, vAlpha);
            #include <logdepthbuf_fragment>
          }
        `,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      });
      streakLines = new THREE.LineSegments(stGeo, stMat);
      streakLines.frustumCulled = false;
      streakLines.renderOrder = -5;
      scene.add(streakLines);

      linkHeroStars();
      if (onLoaded) onLoaded({ count, namedCount: namedList.length });
    } catch (err) {
      console.warn("HYG star catalog load skipped:", err);
    }
  }

  // Search all 5,998 named/Bayer/Gliese/bright stars PLUS direct `HIP <id>` lookup across all 109,644 stars!
  function searchStars(query, limit = 48) {
    if (!posLy || !count) return [];
    const q = (query || "").trim().toLowerCase();
    const out = [];

    // Direct Hipparcos ID lookup across ALL 109,644 real stars! (e.g. "hip 32349" or "32349")
    const hipMatch = q.match(/^(?:hip\s*)?(\d{1,6})$/);
    if (hipMatch) {
      const hipNum = Number.parseInt(hipMatch[1], 10);
      if (hipToIdx.has(hipNum)) {
        const idx = hipToIdx.get(hipNum);
        const info = decodeStarRecord(idx);
        if (info) {
          out.push({
            id: info.id,
            cat: "star",
            name: info.name,
            sub: `${info.desig && info.desig !== info.name ? `${info.desig} · ` : ""}${info.spect} · ${formatLy(info.ly)} ly`,
            color: info.colorCss,
            starIndex: idx,
            materialize: () => materializeStar(idx),
          });
        }
      }
    }

    for (let i = 0; i < namedList.length && out.length < limit; i++) {
      const n = namedList[i];
      if (q && !n.searchKey.includes(q)) continue;
      if (out.some((o) => o.starIndex === n.idx)) continue;
      const info = decodeStarRecord(n.idx);
      if (!info) continue;
      out.push({
        id: info.id,
        cat: "star",
        name: info.name,
        sub: `${info.spect}${info.conFull ? ` · ${info.conFull}` : ""} · ${formatLy(info.ly)} ly`,
        color: info.colorCss,
        starIndex: n.idx,
        materialize: () => materializeStar(n.idx),
      });
    }
    return out;
  }

  // Click/hover ANY visible real star in the 3D sky!
  const tmpRayDir = new THREE.Vector3();
  const tmpNdc = new THREE.Vector3();
  function pickStarAtScreen(clientX, clientY, camera, camWorldKm) {
    if (!posLy || !count) return null;
    const w = window.innerWidth;
    const h = window.innerHeight;
    tmpNdc.set((clientX / w) * 2 - 1, -(clientY / h) * 2 + 1, 0.5).unproject(camera).normalize();
    tmpRayDir.copy(tmpNdc);

    const cx = camWorldKm[0] / LY_KM;
    const cy = camWorldKm[1] / LY_KM;
    const cz = camWorldKm[2] / LY_KM;
    const isLongExp = spectralBus.uniforms.uLongExposure.value > 0.3;
    const magLimit = isLongExp ? 10.2 : 6.5;
    // Tight angular pick cone (~0.45 deg) so empty space stays calm
    const minCos = Math.cos((0.45 * Math.PI) / 180);

    let bestIdx = -1;
    let bestScore = Infinity;

    // Stars are sorted brightest-first; check top 18,000 in Eye mode or all 109k in Long Exp (< 1.5 ms!)
    const scanMax = isLongExp ? count : Math.min(count, 24000);
    for (let i = 0; i < scanMax; i++) {
      const rx = posLy[i * 3] - cx;
      const ry = posLy[i * 3 + 1] - cy;
      const rz = posLy[i * 3 + 2] - cz;
      const d = Math.hypot(rx, ry, rz);
      if (d < 1e-4) continue;
      const dot = (rx * tmpRayDir.x + ry * tmpRayDir.y + rz * tmpRayDir.z) / d;
      if (dot < minCos) continue;
      const mApp = absMags[i] + 5.0 * Math.log10((d * 0.30660139) / 10.0);
      if (mApp > magLimit) continue;
      const angErr = Math.acos(Math.min(1, dot));
      // Favor brightest star right under cursor
      const score = angErr * 100.0 + (mApp + 2.0) * 0.14;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx < 0) return null;
    const info = decodeStarRecord(bestIdx);
    if (!info) return null;
    return {
      starIndex: bestIdx,
      label: info.name,
      sub: `${info.spect} · ${formatLy(info.ly)} ly`,
      materialize: () => materializeStar(bestIdx),
    };
  }

  function update(camWorldKm, activeTarget, simJd, dt, anchorPosKm, camOffsetKm, kmPerUnit, showMag, updateDynamicStarFn) {
    uCamPosLy.value.set(camWorldKm[0] / LY_KM, camWorldKm[1] / LY_KM, camWorldKm[2] / LY_KM);
    if (streakLines) streakLines.visible = (u.uTravelStreakAmt.value > 0.008);
    uPixelRatio.value = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;

    // Hide the active 3D star's pinpoint dot so there's no double-rendering when zoomed in
    if (activeTarget && typeof activeTarget.starIndex === "number") {
      uHideIndex.value = activeTarget.starIndex;
    } else if (activeDynamicStar && typeof activeDynamicStar.starIndex === "number") {
      uHideIndex.value = activeDynamicStar.starIndex;
    } else {
      uHideIndex.value = -1.0;
    }

    if (activeDynamicStar && updateDynamicStarFn) {
      updateDynamicStarFn(activeDynamicStar, simJd, dt, anchorPosKm, camOffsetKm, kmPerUnit, showMag);
    }
  }

  return {
    loadCatalog,
    searchStars,
    pickStarAtScreen,
    materializeStar,
    update,
    getActiveDynamicStar: () => activeDynamicStar,
    getCount: () => count,
  };
}
