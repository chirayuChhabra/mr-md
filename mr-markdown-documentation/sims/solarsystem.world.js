// Solar System & Milky Way 3D Explorer (True 1:1 Physical Scale)
// Modular Float64 floating-origin astrophotography & spaceflight engine:
//   - constants.js     : Physical constants, IAU J2000 <-> Galactic transform, Float64 projection, Planck color
//   - ephemeris.js     : Real JPL Standish J2000 Keplerian elements (planets, dwarfs, moons, comets, 9 asteroids)
//   - catalog.js       : Real J2000 (RA, Dec, parallax) Milky Way stars & Milky Way DSOs (zero extragalactic)
//   - spectral.js      : Shared 5-band multi-spectral uniform bus (Visible, IR, H-alpha, EUV/X-Ray, Coronagraph)
//   - sky-and-stars.js : IAU-aligned ESO Milky Way panorama, 55k GPU stars, shooting stars, living convective stars
//   - planets.js       : 1:1 planets, 5 dwarfs, 18 moons, 6 comets, 9 asteroids, Asteroid/Trojan/Kuiper belts
//   - spacecraft.js    : 11 official NASA GLB spacecraft in live LEO/L2/planetary/escape orbits
//   - dso-raymarch.js  : Real ESA/Hubble/JWST sky plates + 36-step 3D volumetric raymarched Milky Way nebulae
//   - flight-audio.js  : 2-phase aim->swoop flight, blinding star glare + eye adaptation, distance-aware warp, audio
//   - hud.js           : Clean 3-group bottom instrument dock, telemetry, hover tooltips, categorized ⌘K search

import {
  AU_KM,
  LY_KM,
  SUN_RADIUS_KM,
  computeKmPerUnit,
  dateToJD,
  projectToRender,
} from "./solarsystem/constants.js";
import { createSpectralBus } from "./solarsystem/spectral.js";
import { createSkyAndStars } from "./solarsystem/sky-and-stars.js";
import { createRealStarCatalog } from "./solarsystem/real-stars.js";
import { createSolarSystemBodies } from "./solarsystem/planets.js";
import { createSpacecraftFleet } from "./solarsystem/spacecraft.js";
import { createMilkyWayDSOs } from "./solarsystem/dso-raymarch.js";
import { createFlightAndAudio } from "./solarsystem/flight-audio.js";
import { createSpaceWeatherSystem } from "./solarsystem/space-weather.js";
import { createSpaceHud } from "./solarsystem/hud.js";

(function () {
  "use strict";

  window.bkSetupCalled = true;

  function ensureDependencies(cb) {
    if (typeof window.THREE !== "undefined") {
      cb();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js";
    script.onload = cb;
    script.onerror = () => console.error("Failed to load Three.js");
    document.head.appendChild(script);
  }

  ensureDependencies(bootSolarSystemWorld);

  function bootSolarSystemWorld() {
    const THREE = window.THREE;
    const canvas = document.getElementById("c");

    // --- 1. WEBGL2 RENDERER (LOG DEPTH BUFFER + ACES FILMIC HDR) ---
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      logarithmicDepthBuffer: true,
      powerPreference: "high-performance",
    });
    // Cap pixel ratio to 1.5 so Retina GPUs stay cool & 60fps while DOM HUD stays native 2x crisp
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000103);

    // Floating-origin camera permanently sits at (0, 0, 0); entire universe projects around it in Float64!
    const camera = new THREE.PerspectiveCamera(
      45,
      window.innerWidth / window.innerHeight,
      0.05,
      2.0e9,
    );
    camera.position.set(0, 0, 0);
    scene.add(camera);

    // --- 2. UNIFIED TEXTURE LOADER WITH BOOT READINESS TRACKER ---
    let texturesDone = false;
    let resolveTexturesReady = null;
    const texturesReadyPromise = new Promise((res) => { resolveTexturesReady = res; });
    const loadingManager = new THREE.LoadingManager();
    loadingManager.onLoad = () => {
      if (!texturesDone) {
        texturesDone = true;
        resolveTexturesReady?.();
      }
    };
    const textureLoader = new THREE.TextureLoader(loadingManager);
    textureLoader.setCrossOrigin("anonymous");
    const texCache = new Map();
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    function resolveTexUrl(name) {
      if (!name) return "";
      if (name.startsWith("assets/") || name.startsWith("http://") || name.startsWith("https://")) {
        return name;
      }
      return `assets/textures/${name}`;
    }

    function loadTexture(name, fallbackName) {
      const url = resolveTexUrl(name);
      if (texCache.has(url)) return texCache.get(url);
      const tex = textureLoader.load(
        url,
        undefined,
        undefined,
        () => {
          if (fallbackName) {
            const fbUrl = resolveTexUrl(fallbackName);
            textureLoader.load(fbUrl, (fbTex) => {
              tex.image = fbTex.image;
              tex.needsUpdate = true;
              fbTex.dispose();
            });
          }
        },
      );
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = maxAniso;
      texCache.set(url, tex);
      return tex;
    }

    // --- 3. BUILD ALL SUBSYSTEMS ---
    const spectralBus = createSpectralBus(THREE);
    const skyStars = createSkyAndStars(THREE, scene, loadTexture, spectralBus);
    const realStars = createRealStarCatalog(THREE, scene, spectralBus, skyStars.stars, skyStars.createDynamicStarMesh);
    const starsReadyPromise = Promise.resolve(realStars.loadCatalog()).catch(() => {});
    const solarRoot = new THREE.Group();
    scene.add(solarRoot);
    const solarBodies = createSolarSystemBodies(THREE, solarRoot, loadTexture, spectralBus);
    const craftSystem = createSpacecraftFleet(THREE, solarRoot, spectralBus);
    const dsoSystem = createMilkyWayDSOs(THREE, scene, loadTexture, spectralBus);
    const flightAudio = createFlightAndAudio(THREE, scene, camera, spectralBus);
    const spaceWeather = createSpaceWeatherSystem(THREE, scene, camera, spectralBus);

    // Deep-space boot veil: holds calm pitch-black vacuum while all textures, 109k stars,
    // and shaders finish loading & compiling so the entire universe appears together with zero pop-in.
    const bootVeil = document.createElement("div");
    bootVeil.id = "solar-boot-veil";
    bootVeil.style.cssText =
      "position:fixed;inset:0;z-index:45;pointer-events:none;background:#000103;" +
      "opacity:1;transition:opacity 0.9s cubic-bezier(0.22, 1, 0.36, 1);";
    document.body.appendChild(bootVeil);

    // Collect all bright stellar sources (Sun + 27 named stars + binary companions) for blinding glare & eye adaptation
    const brightStars = [skyStars.sunRecord];
    skyStars.stars.forEach((st) => {
      brightStars.push(st);
      (st.companions || []).forEach((c) => brightStars.push(c));
    });

    // All planets & major moons act as physical eclipse occluders for solar/stellar glare!
    const glareOccluders = [...solarBodies.bodies, ...solarBodies.moons];
    const moonsById = {};
    solarBodies.moons.forEach((m) => {
      moonsById[m.id] = m;
    });

    // --- 4. SIMULATION CLOCK & FLOATING-ORIGIN CAMERA STATE ---
    let simJd = dateToJD(Date.now());
    let isPaused = false;
    let orbitMode = "planets"; // Default: planetary orbital paths ON; cycles Planets -> All -> Off
    let showMag = false;
    let showLabels = false; // Clean photographic deep space by default; press L or toggle Labels

    // Start in serene, spacious deep space (~2.5 AU) looking toward the South Galactic Pole (b ≈ -90°)
    // so the Milky Way band stays completely out of the first frame — pure dark vacuum, real stars, and the blazing Sun.
    const innerSystemTarget = {
      ...skyStars.sunRecord,
      id: "inner-system",
      name: "Inner Solar System",
      type: "Heliocentric Overview · 0-2.5 AU",
      desc: "",
      isStar: false,
    };
    const INTRO_DIST_KM = AU_KM * 2.5;
    const INTRO_YAW = -1.57;   // Faces South Galactic Pole (+X, -Y) -> Milky Way plane is 90° off-axis!
    const INTRO_PITCH = 0.50;  // Gentle 29° elevation looking down across the inner planets

    const introState = {
      phase: "loading", // "loading" -> "done"
      ready: false,
      compiled: false,
      elapsed: 0,
    };

    let activeTarget = innerSystemTarget;
    let targetDistKm = INTRO_DIST_KM;
    let curDistKm = INTRO_DIST_KM;
    let targetYaw = INTRO_YAW;
    let curYaw = INTRO_YAW;
    let targetPitch = INTRO_PITCH;
    let curPitch = INTRO_PITCH;

    // Wait for critical textures + 109k star catalog (capped at 2.8s so slow networks never stall)
    Promise.race([
      Promise.all([texturesReadyPromise, starsReadyPromise]),
      new Promise((res) => setTimeout(res, 2800)),
    ]).then(() => {
      introState.ready = true;
    });

    const panOffsetKm = [0, 0, 0];
    const renderPanKm = [0, 0, 0];
    const anchorPosKm = [0, 0, 0];
    const camOffsetKm = [0, 0, 0];
    const camWorldKm = [0, 0, 0];
    const lookWorldKm = [0, 0, 0];
    const sunPosRender = new THREE.Vector3();
    const tmpVec3 = new THREE.Vector3();
    const _tbTmpKm = [0, 0, 0];
    const _dispTmpKm = [0, 0, 0];

    // Textbook Solar System concentric circular orbit radii (AU) — matches planets.js patch exactly.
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
    const TEXTBOOK_OVERVIEW_AU = 6.6;
    const TEXTBOOK_OVERVIEW_PITCH = 0.58;
    const TEXTBOOK_OVERVIEW_YAW = -0.48;

    let orreryBlend = 0.0;
    let orreryBlendTarget = 0.0;
    let activeFlightDest = null;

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

    function isOverviewTarget(t) {
      if (!t) return true;
      return t.id === "inner-system"
        || t.id === "solar-system-overview"
        || t.id === "asteroid-belt"
        || t.id === "jupiter-trojans"
        || t.id === "kuiper-belt"
        || Boolean(t.customDistKm && !t.isStar && !t.isDso);
    }

    function writeDisplayPosKm(target, blend, out) {
      if (!target || !target.posKm) return out;
      if (blend > 0.001 && !target.isStar && !target.isDso && !target.isSpacecraft && !target.isComet && !target.hostId && target.cfg) {
        evalTextbookPosKm(target.id, target.posKm, _tbTmpKm);
        out[0] = target.posKm[0] + (_tbTmpKm[0] - target.posKm[0]) * blend;
        out[1] = target.posKm[1] + (_tbTmpKm[1] - target.posKm[1]) * blend;
        out[2] = target.posKm[2] + (_tbTmpKm[2] - target.posKm[2]) * blend;
        return out;
      }
      if (blend > 0.001 && target.hostId && solarBodies.bodiesById[target.hostId]) {
        const host = solarBodies.bodiesById[target.hostId];
        evalTextbookPosKm(host.id, host.posKm, _tbTmpKm);
        const dx = (_tbTmpKm[0] - host.posKm[0]) * blend;
        const dy = (_tbTmpKm[1] - host.posKm[1]) * blend;
        const dz = (_tbTmpKm[2] - host.posKm[2]) * blend;
        out[0] = target.posKm[0] + dx;
        out[1] = target.posKm[1] + dy;
        out[2] = target.posKm[2] + dz;
        return out;
      }
      out[0] = target.posKm[0];
      out[1] = target.posKm[1];
      out[2] = target.posKm[2];
      return out;
    }

    // --- 3B. OPTIONAL J2000 ECLIPTIC POLAR COORDINATE GRID (KEY G) ---
    let showGrid = false;
    const eclipticGridGroup = new THREE.Group();
    eclipticGridGroup.visible = false;
    {
      const gridMat = new THREE.LineBasicMaterial({
        color: 0x3b82f6,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      const ringsAu = [0.5, 1, 2, 5, 10, 20, 30];
      const segs = 128;
      ringsAu.forEach((au) => {
        const pts = [];
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          pts.push(new THREE.Vector3(Math.cos(a) * au, 0, Math.sin(a) * au));
        }
        eclipticGridGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
      });
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * 30, 0, Math.sin(a) * 30)];
        eclipticGridGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
      }
      scene.add(eclipticGridGroup);
    }

    // Prime exact Float64 positions at current UTC date
    solarBodies.stepPositions(simJd);
    craftSystem.stepPositions(simJd, solarBodies.bodiesById, moonsById);

    // --- 5. DESTINATION SELECTION & 2-PHASE CINEMATIC FLIGHT HELPER ---
    function idealArrivalDistKm(target) {
      if (!target) return AU_KM * 2.5;
      if (target.customDistKm) return target.customDistKm;
      if (target.isComet) {
        // Frame the glowing coma + sweeping twin tails in side profile; users can zoom right down to the nucleus
        return Math.max((target.radiusKm || 5) * 9000, (target.comaKm || 30000) * 16.0);
      }
      if (target.isSpacecraft) return Math.max(0.005, (target.sizeKm || 0.015) * 2.35);
      if (target.isDso) return Math.max(LY_KM * 0.5, (target.radiusKm || LY_KM * 10) * 2.75);
      if (target.isStar) return Math.max(SUN_RADIUS_KM * 6.5, (target.radiusKm || SUN_RADIUS_KM) * 6.8);
      if (target.cfg?.hasRings) return target.radiusKm * 4.9;
      return Math.max(1.2, (target.radiusKm || 1000) * 3.8);
    }

    function flyToTarget(target) {
      if (!target || !target.posKm) return;
      const realTarget = target._realTarget || target;
      if (introState.phase !== "done") {
        introState.phase = "done";
        bootVeil.style.opacity = "0";
        setTimeout(() => bootVeil.remove(), 950);
      }
      const targetIsOverview = isOverviewTarget(realTarget);
      orreryBlendTarget = (spectralBus.getViewMode() === "illustrated" && targetIsOverview) ? 1.0 : 0.0;

      const startWorld = [
        anchorPosKm[0] + camOffsetKm[0],
        anchorPosKm[1] + camOffsetKm[1],
        anchorPosKm[2] + camOffsetKm[2],
      ];
      const startLook = [
        anchorPosKm[0] + renderPanKm[0],
        anchorPosKm[1] + renderPanKm[1],
        anchorPosKm[2] + renderPanKm[2],
      ];
      const destDistKm = idealArrivalDistKm(realTarget);
      const destPosKm = writeDisplayPosKm(realTarget, orreryBlend, [0, 0, 0]);

      let destYaw = realTarget.customYaw !== undefined ? realTarget.customYaw : curYaw;
      let destPitch = realTarget.customPitch !== undefined ? realTarget.customPitch : 0.22;
      if (realTarget.customYaw === undefined) {
        if (realTarget.isComet) {
          // Frame comet from ~95° off the Sun-comet axis so both sweeping ion & curved dust tails stream across view
          const toSunYaw = Math.atan2(-realTarget.posKm[0], -realTarget.posKm[2]);
          destYaw = toSunYaw + 1.65;
          destPitch = 0.22;
        } else if (realTarget.id !== "sun" && !realTarget.isStar && !realTarget.isDso) {
          // Sweep behind the limb into the classic dramatic half-lit shadow/sunlight terminator angle!
          const toSunYaw = Math.atan2(-realTarget.posKm[0], -realTarget.posKm[2]);
          destYaw = toSunYaw + (realTarget.isSpacecraft ? 0.85 : 1.38);
          destPitch = realTarget.cfg?.hasRings ? 0.30 : 0.21;
        } else if (realTarget.isDso) {
          // Arrive along the exact Earth -> DSO line of sight so far Hubble/JWST plate & close 3D volume match face-on!
          const dir = realTarget.cfg?.dir;
          if (dir) {
            destYaw = Math.atan2(-dir[0], -dir[2]);
            destPitch = Math.asin(THREE.MathUtils.clamp(-dir[1], -0.92, 0.92));
          } else {
            destYaw = Math.atan2(-realTarget.posKm[0], -realTarget.posKm[2]);
            destPitch = 0.0;
          }
        } else {
          destPitch = 0.18;
        }
      }

      const destOffsetKm = [
        destDistKm * Math.cos(destPitch) * Math.sin(destYaw),
        destDistKm * Math.sin(destPitch),
        destDistKm * Math.cos(destPitch) * Math.cos(destYaw),
      ];

      const departingTarget = activeTarget;
      const departingDistKm = curDistKm;
      const wasFlying = flightAudio.isFlying();
      const startDispKm = departingTarget && departingTarget.posKm
        ? writeDisplayPosKm(departingTarget, orreryBlend, [0, 0, 0])
        : null;
      const startOffsetKm = startDispKm
        ? [
          startWorld[0] - startDispKm[0],
          startWorld[1] - startDispKm[1],
          startWorld[2] - startDispKm[2],
        ]
        : [0, 0, 0];

      // Wrap non-overview destination when leaving textbook overview so flightAudio aims & swoops
      // toward the planet's live interpolated display position with zero teleporting or popping.
      let destObj = realTarget;
      if (!targetIsOverview && orreryBlend > 0.002) {
        destObj = {
          ...realTarget,
          posKm: destPosKm,
          _realTarget: realTarget,
        };
      }
      activeFlightDest = destObj;

      panOffsetKm[0] = 0; panOffsetKm[1] = 0; panOffsetKm[2] = 0;
      renderPanKm[0] = 0; renderPanKm[1] = 0; renderPanKm[2] = 0;
      activeTarget = realTarget;
      targetDistKm = destDistKm;
      targetYaw = destYaw;
      targetPitch = destPitch;

      flightAudio.startFlight({
        wasFlying,
        startObj: departingTarget,
        startOffsetKm,
        startDistKm: departingDistKm,
        startWorldKm: startWorld,
        startLookKm: startLook,
        startQuat: camera.quaternion.clone(),
        destObj,
        destOffsetKm,
        destYaw,
        destPitch,
        destDistKm,
      });
    }

    function flyToOverview(distAu = 3.2, pitch = 0.52, yaw = 0.55) {
      const sun = skyStars.sunRecord;
      const isTextbook = distAu >= 5.5 && distAu <= 8.5 && spectralBus.getViewMode() === "illustrated";
      flyToTarget({
        ...sun,
        id: isTextbook ? "solar-system-overview" : "inner-system",
        name: distAu > 20 ? "Kuiper Belt (30-50 AU)" : distAu > 8.5 ? "Jupiter Trojans (L4/L5)" : isTextbook ? "Solar System (Textbook Model)" : distAu > 2.6 ? "Main Asteroid Belt" : "Solar System Overview",
        customDistKm: AU_KM * distAu,
        customPitch: pitch,
        customYaw: yaw,
        isStar: false, // Overview does not trigger blinding close-star adaptation
      });
    }

    // --- 6. HUD & CATEGORIZED MILKY-WAY-ONLY CATALOG ---
    const hud = createSpaceHud({
      spectralBus,
      onSelectTarget: (target) => flyToTarget(target),
      onSearchStars: (q, limit) => realStars.searchStars(q, limit),
      onResetOverview: () => spectralBus.getViewMode() === "illustrated"
        ? flyToOverview(TEXTBOOK_OVERVIEW_AU, TEXTBOOK_OVERVIEW_PITCH, TEXTBOOK_OVERVIEW_YAW)
        : flyToOverview(2.5, 0.50, -1.57),
      onOrbitModeChange: (mode) => { orbitMode = mode; },
      onMagToggle: (on) => {
        showMag = on;
        spectralBus.uniforms.uShowMag.value = on ? 1.0 : 0.0;
        spaceWeather.setMagEnabled(on);
      },
      onViewModeChange: (mode) => {
        spectralBus.setViewMode(mode);
        if (mode === "illustrated") {
          orreryBlendTarget = 1.0;
          flyToOverview(TEXTBOOK_OVERVIEW_AU, TEXTBOOK_OVERVIEW_PITCH, TEXTBOOK_OVERVIEW_YAW);
        } else {
          orreryBlendTarget = 0.0;
        }
      },
      onGridToggle: (on) => {
        showGrid = on;
        eclipticGridGroup.visible = on;
      },
      onLabelsToggle: (on) => { showLabels = on; },
      onTimeRateChange: (daysPerSec) => { daysPerSecond = daysPerSec; },
      onPauseToggle: (p) => { isPaused = p; },
      onExposureToggle: (autoEv) => { flightAudio.setAutoExposure(autoEv); },
      onSoundToggle: (on) => { flightAudio.setSoundEnabled(on); },
      onVolumeChange: (v) => { flightAudio.setAudioVolume(v); },
      onBoostTransit: () => flightAudio.boostFlight(8.0),
      onBoostHold: (held) => flightAudio.setBoostHold(held, 8.0),
      isFlying: () => flightAudio.isFlying(),
      onSkipTransit: () => flightAudio.skipFlight(),
      onSpaceWeatherToggle: (on) => spaceWeather.setEnabled(on),
      onChaosToggle: (on) => spaceWeather.setChaosVisuals(on),
      onTriggerSolarStorm: () => {
        const aimPos = activeTarget && activeTarget.posKm && !activeTarget.isStar && activeTarget.id !== "inner-system" && activeTarget.id !== "solar-system-overview"
          ? activeTarget.posKm
          : camWorldKm;
        spaceWeather.triggerSolarStorm(aimPos);
      },
    });
    let daysPerSecond = hud.getInitialTimeRate();

    const catalogList = [];
    // 1. Solar System: Sun, Planets, 5 Dwarf Planets, Moons, 6 Comets, 9 Named Asteroids & 3 Debris Belts
    catalogList.push({
      id: "sun", cat: "solar", name: "Sun (Sol)", sub: "G2V Main-Sequence Star · 695,700 km",
      color: "#ffdf9e", target: skyStars.sunRecord,
    });
    solarBodies.bodies.forEach((b) => {
      catalogList.push({
        id: b.id, cat: "solar", name: b.cfg.name,
        sub: `${b.cfg.type} · ${b.cfg.elements.a.toFixed(2)} AU`,
        color: "#" + (b.cfg.orbitColor || 0x94a3b8).toString(16).padStart(6, "0"),
        target: b,
      });
    });
    solarBodies.moons.forEach((m) => {
      const parentName = m.host?.cfg?.name || m.hostId || "Planet";
      catalogList.push({
        id: m.id, cat: "solar", name: m.cfg.name,
        sub: `Moon of ${parentName} · ${Math.round(m.radiusKm).toLocaleString()} km`,
        color: "#cbd5e1", target: m,
      });
    });
    solarBodies.comets.forEach((c) => {
      catalogList.push({
        id: c.id, cat: "solar", name: c.cfg.name,
        sub: `${c.cfg.type} · e = ${c.cfg.e.toFixed(3)}`,
        color: "#7dd3fc", target: c,
      });
    });
    (solarBodies.minorBodies || []).forEach((m) => {
      catalogList.push({
        id: m.id, cat: "solar", name: m.cfg.name,
        sub: `${m.cfg.type} · ${m.cfg.elements.a.toFixed(2)} AU`,
        color: "#" + (m.cfg.color || 0x9c948b).toString(16).padStart(6, "0"),
        target: m,
      });
    });
    // Belt region viewpoints
    catalogList.push({
      id: "asteroid-belt", cat: "solar", name: "Main Asteroid Belt", sub: "2.2-3.2 AU · between Mars & Jupiter",
      color: "#a89f94", target: { ...skyStars.sunRecord, id: "asteroid-belt", name: "Main Asteroid Belt", type: "Debris Region · 2.2-3.2 AU", isStar: false, customDistKm: AU_KM * 6.8, customPitch: 0.72, customYaw: 0.5 },
    });
    catalogList.push({
      id: "jupiter-trojans", cat: "solar", name: "Jupiter Trojans (L4/L5)", sub: "Greek & Trojan swarms · 5.2 AU",
      color: "#9c8875", target: { ...skyStars.sunRecord, id: "jupiter-trojans", name: "Jupiter Trojans (L4/L5)", type: "Lagrange Swarms · 5.2 AU", isStar: false, customDistKm: AU_KM * 12.5, customPitch: 0.78, customYaw: 0.8 },
    });
    catalogList.push({
      id: "kuiper-belt", cat: "solar", name: "Kuiper Belt", sub: "Icy outer belt · 30-50 AU beyond Neptune",
      color: "#7da2c8", target: { ...skyStars.sunRecord, id: "kuiper-belt", name: "Kuiper Belt", type: "Trans-Neptunian Region · 30-50 AU", isStar: false, customDistKm: AU_KM * 92.0, customPitch: 0.64, customYaw: 0.4 },
    });

    // 2. NASA Spacecraft (in real live orbits!)
    craftSystem.fleet.forEach((sc) => {
      catalogList.push({
        id: sc.id, cat: "craft", name: sc.name,
        sub: `${sc.spec} · ${sc.rangeLabel}`,
        color: "#f5c55a", target: sc,
      });
    });

    // 3. Milky Way Named Stars & Exoplanets
    skyStars.stars.forEach((st) => {
      catalogList.push({
        id: st.id, cat: "star", name: st.cfg.name,
        sub: `${st.cfg.spec} · ${st.cfg.ly} ly`,
        color: st.cfg.colorCss || "#e2eeff", target: st,
      });
    });
    (skyStars.exoplanets || []).forEach((ep) => {
      catalogList.push({
        id: ep.id, cat: "star", name: ep.name,
        sub: `Exoplanet · ${ep.starRecord?.cfg?.name || "Milky Way"}`,
        color: "#76b0de", target: ep,
      });
    });

    // 4. Milky Way Nebulae & Globular Cluster (strictly inside Milky Way — ZERO galaxies!)
    dsoSystem.dsos.forEach((dso) => {
      catalogList.push({
        id: dso.id, cat: "dso", name: dso.cfg.name,
        sub: `${dso.cfg.type} · ${dso.cfg.ly.toLocaleString()} ly`,
        color: dso.cfg.archetype === "globular" ? "#f5dfb3" : "#e87890",
        target: dso,
      });
    });
    hud.setCatalog(catalogList);

    // --- 7. DIRECT VIEWPORT HOVER TOOLTIP & CLICK-TO-FLY PICKING ---
    const tooltipEl = document.getElementById("hover-tooltip");
    const pickProjVec = new THREE.Vector3();
    let lastKmPerUnit = computeKmPerUnit(curDistKm);

    function pickBodyAtScreen(clientX, clientY) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      let best = null;
      let bestScore = Infinity;

      function testObj(obj, label, sub, priority) {
        if (!obj || obj === activeTarget || !obj.posKm) return;
        let angRad;
        if (solarRoot.visible && obj.renderPos && obj.renderRadius > 0 && !obj.isStar && !obj.isDso && !obj.isSpacecraft) {
          const rDist = obj.renderPos.length();
          if (rDist < 1e-6) return;
          pickProjVec.copy(obj.renderPos);
          angRad = obj.renderRadius / rDist;
        } else {
          const proj = projectToRender(obj.posKm, anchorPosKm, camOffsetKm, lastKmPerUnit, pickProjVec);
          angRad = (obj.radiusKm || 0) / Math.max(1e-5, proj.distKm);
        }
        pickProjVec.project(camera);
        if (pickProjVec.z < -1 || pickProjVec.z > 1) return;
        const sx = (pickProjVec.x * 0.5 + 0.5) * w;
        const sy = (0.5 - pickProjVec.y * 0.5) * h;
        const diskPx = Math.min(220, (angRad / Math.tan((camera.fov * Math.PI) / 360)) * (h * 0.5));
        const hitRad = Math.max(12, diskPx * 1.05);
        const distPx = Math.hypot(sx - clientX, sy - clientY);
        if (distPx <= hitRad) {
          const score = distPx / priority;
          if (score < bestScore) {
            bestScore = score;
            best = { obj, label, sub };
          }
        }
      }

      testObj(skyStars.sunRecord, "Sun (Sol)", "G2V Star", 2.0);
      solarBodies.bodies.forEach((b) => testObj(b, b.cfg.name, b.cfg.type, 1.9));
      solarBodies.moons.forEach((m) => testObj(m, m.cfg.name, m.type, 1.5));
      solarBodies.comets.forEach((c) => testObj(c, c.cfg.name, c.cfg.type, 1.3));
      (solarBodies.minorBodies || []).forEach((m) => testObj(m, m.cfg.name, m.cfg.type, 1.2));
      craftSystem.fleet.forEach((sc) => {
        if (sc.group.visible || sc.hostId === activeTarget?.id) {
          testObj(sc, sc.name, sc.rangeLabel, 1.7);
        }
      });
      skyStars.stars.forEach((st) => testObj(st, st.cfg.name, `${st.cfg.spec} · ${st.cfg.ly} ly`, 1.0));
      (skyStars.exoplanets || []).forEach((ep) => {
        if (ep.group?.visible) testObj(ep, ep.name, "Exoplanet", 1.4);
      });
      dsoSystem.dsos.forEach((dso) => testObj(dso, dso.cfg.name, dso.cfg.type, 0.95));

      if (!best) {
        const starHit = realStars.pickStarAtScreen(clientX, clientY, camera, camWorldKm);
        if (starHit) {
          return { obj: null, materialize: starHit.materialize, label: starHit.label, sub: starHit.sub };
        }
      }

      return best;
    }

    // --- 8. POINTER, WHEEL & TOUCH CAMERA INTERACTION ---
    let pointerDown = false;
    let suppressedClick = false;
    let isShiftPan = false;
    let dragTravel = 0;
    let lastX = 0;
    let lastY = 0;
    let lastHoverAt = 0;
    const activePointers = new Map();
    let lastPinchDist = 0;

    function interruptFlightToManual() {
      if (introState.phase !== "done") {
        introState.phase = "done";
        bootVeil.style.opacity = "0";
        setTimeout(() => bootVeil.remove(), 950);
      }
      if (!flightAudio.isFlying()) return;
      flightAudio.cancelFlight();
      activeFlightDest = null;
      const anchorDisp = writeDisplayPosKm(activeTarget, orreryBlend, _dispTmpKm);
      const dx = camWorldKm[0] - anchorDisp[0];
      const dy = camWorldKm[1] - anchorDisp[1];
      const dz = camWorldKm[2] - anchorDisp[2];
      const d = Math.max(0.004, Math.hypot(dx, dy, dz));
      curDistKm = targetDistKm = d;
      curYaw = targetYaw = Math.atan2(dx, dz);
      curPitch = targetPitch = Math.asin(THREE.MathUtils.clamp(dy / d, -0.999, 0.999));
    }

    canvas.addEventListener("pointerdown", (e) => {
      // If any HUD panel/popover is open, clicking empty space dismisses it cleanly and swallows this gesture.
      if (hud.isAnyPanelOpen && hud.isAnyPanelOpen()) {
        hud.closeAllPanels?.();
        suppressedClick = true;
        pointerDown = false;
        if (tooltipEl) tooltipEl.style.display = "none";
        return;
      }
      suppressedClick = false;
      canvas.setPointerCapture?.(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        return;
      }
      pointerDown = true;
      dragTravel = 0;
      isShiftPan = e.shiftKey || e.button === 2;
      lastX = e.clientX;
      lastY = e.clientY;
    });

    canvas.addEventListener("pointermove", (e) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (activePointers.size === 2) {
        interruptFlightToManual();
        const pts = Array.from(activePointers.values());
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (lastPinchDist > 0 && d > 0) zoomByRatio(lastPinchDist / d);
        lastPinchDist = d;
        return;
      }
      if (pointerDown) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        dragTravel += Math.hypot(dx, dy);
        if (Math.abs(dx) + Math.abs(dy) < 0.1) return;
        interruptFlightToManual();
        if (tooltipEl) tooltipEl.style.display = "none";

        if (isShiftPan || e.shiftKey) {
          const kmPerPx = (2 * curDistKm * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, window.innerHeight);
          const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
          const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
          panOffsetKm[0] += (-right.x * dx + up.x * dy) * kmPerPx;
          panOffsetKm[1] += (-right.y * dx + up.y * dy) * kmPerPx;
          panOffsetKm[2] += (-right.z * dx + up.z * dy) * kmPerPx;
          const maxPan = curDistKm * 0.65;
          const pLen = Math.hypot(panOffsetKm[0], panOffsetKm[1], panOffsetKm[2]);
          if (pLen > maxPan && pLen > 0) {
            const s = maxPan / pLen;
            panOffsetKm[0] *= s; panOffsetKm[1] *= s; panOffsetKm[2] *= s;
          }
        } else {
          targetYaw -= dx * 0.0052;
          targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.0052, -1.52, 1.52);
        }
        return;
      }

      // Direct viewport hover tooltip (never trigger while hovering over HUD controls or when any drawer is open!)
      if (e.target !== canvas || (hud.isAnyPanelOpen && hud.isAnyPanelOpen())) {
        if (tooltipEl) tooltipEl.style.display = "none";
        return;
      }
      const now = performance.now();
      if (now - lastHoverAt > 55 && !flightAudio.isFlying()) {
        lastHoverAt = now;
        const hit = pickBodyAtScreen(e.clientX, e.clientY);
        if (hit && tooltipEl) {
          tooltipEl.style.display = "block";
          tooltipEl.style.left = `${e.clientX}px`;
          tooltipEl.style.top = `${e.clientY}px`;
          tooltipEl.innerHTML = `${hit.label}<small>${hit.sub ? `${hit.sub} · ` : ""}Double-click to fly</small>`;
          canvas.style.cursor = "pointer";
        } else {
          if (tooltipEl) tooltipEl.style.display = "none";
          canvas.style.cursor = "grab";
        }
      }
    });

    const releasePointer = (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) lastPinchDist = 0;
      if (activePointers.size === 0) pointerDown = false;
      suppressedClick = false;
    };
    canvas.addEventListener("pointerup", releasePointer);
    canvas.addEventListener("pointercancel", releasePointer);
    // Single-click never hijacks the camera: only an intentional double-click flies to a hovered object.
    canvas.addEventListener("dblclick", (e) => {
      if (e.button !== 0 || e.target !== canvas || suppressedClick) return;
      if (hud.isAnyPanelOpen && hud.isAnyPanelOpen()) {
        hud.closeAllPanels?.();
        return;
      }
      const hit = pickBodyAtScreen(e.clientX, e.clientY);
      if (hit) {
        if (tooltipEl) tooltipEl.style.display = "none";
        const targetObj = hit.materialize ? hit.materialize() : hit.obj;
        if (targetObj) flyToTarget(targetObj);
      }
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    function zoomByRatio(ratio) {
      const minDistKm = activeTarget?.isSpacecraft
        ? Math.max(0.003, (activeTarget.sizeKm || 0.01) * 1.15)
        : activeTarget?.isStar
          ? Math.max(SUN_RADIUS_KM * 1.8, (activeTarget.radiusKm || SUN_RADIUS_KM) * 1.85)
          : Math.max(0.15, (activeTarget?.radiusKm || 100) * 1.32);
      const maxDistKm = LY_KM * 12000;
      targetDistKm = THREE.MathUtils.clamp(targetDistKm * ratio, minDistKm, maxDistKm);
    }

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        interruptFlightToManual();
        const delta = THREE.MathUtils.clamp(e.deltaY, -120, 120);
        zoomByRatio(Math.exp(delta * 0.00095));
      },
      { passive: false },
    );

    window.addEventListener("resize", () => {
      // Cap pixel ratio to 1.5 so Retina GPUs stay cool & 60fps while DOM HUD stays native 2x crisp
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(window.innerWidth, window.innerHeight);
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
    });

    // --- 9. SCREEN-SPACE LOCATOR PIN COMPUTATION (ONLY WHEN LABELS TOGGLED ON) ---
    function computeLocatorPins(kmPerUnit) {
      if (!showLabels) return [];
      const w = window.innerWidth;
      const h = window.innerHeight;
      const candidates = [];

      function consider(obj, label, color, kind, priority) {
        if (!obj || obj === activeTarget || !obj.posKm) return;
        let distKm;
        let angRad;
        if (solarRoot.visible && obj.renderPos && obj.renderRadius > 0 && !obj.isStar && !obj.isDso && !obj.isSpacecraft) {
          const rDist = obj.renderPos.length();
          if (rDist < 1e-6) return;
          tmpVec3.copy(obj.renderPos);
          distKm = rDist * kmPerUnit;
          angRad = obj.renderRadius / rDist;
          if (rDist < obj.renderRadius * 1.5) return;
        } else {
          const proj = projectToRender(obj.posKm, anchorPosKm, camOffsetKm, kmPerUnit, tmpVec3);
          distKm = proj.distKm;
          if (distKm < (obj.radiusKm || 0) * 1.5) return;
          angRad = (obj.radiusKm || 0) / Math.max(1e-5, distKm);
        }
        const pxR = (angRad / Math.tan((camera.fov * Math.PI) / 360)) * (h * 0.5);
        if (pxR > 65) return;

        tmpVec3.project(camera);
        if (tmpVec3.z < -1 || tmpVec3.z > 1) return;
        const sx = (tmpVec3.x * 0.5 + 0.5) * w;
        const sy = (0.5 - tmpVec3.y * 0.5) * h;
        if (sx < 40 || sx > w - 40 || sy < 52 || sy > h - 102) return;
        if (sx < 360 && sy < 238) return;
        if (sx > w - 210 && sy < 74) return;
        if (sx > w - 215 && sy > h * 0.24 && sy < h * 0.78) return; // Clear right-side Optical Filters dock
        if (activeTarget && activeTarget.radiusKm && distKm > curDistKm * 1.15) {
          const focusAng = activeTarget.radiusKm / Math.max(1e-5, curDistKm);
          const focusPx = (focusAng / Math.tan((camera.fov * Math.PI) / 360)) * (h * 0.5);
          if (Math.hypot(sx - w * 0.5, sy - h * 0.5) < focusPx * 1.18) return;
        }
        candidates.push({ x: sx, y: sy, label, color, kind, target: obj, priority });
      }

      const camHelioAu = Math.hypot(
        anchorPosKm[0] + camOffsetKm[0],
        anchorPosKm[1] + camOffsetKm[1],
        anchorPosKm[2] + camOffsetKm[2],
      ) / AU_KM;

      if (camHelioAu < 5000) {
        consider(skyStars.sunRecord, "Sun", "#ffdf9e", "star", 100);
        solarBodies.bodies.forEach((b) => {
          if (b.cfg.isDwarf && curDistKm > AU_KM * 10) return;
          consider(
            b,
            b.cfg.name,
            "#" + (b.cfg.orbitColor || 0x94a3b8).toString(16).padStart(6, "0"),
            "planet",
            b.cfg.isDwarf ? 45 : 85,
          );
        });
        const hostId = activeTarget?.isSpacecraft
          ? activeTarget.hostId
          : activeTarget?.hostId
            ? activeTarget.hostId
            : activeTarget?.id;
        if (hostId && curDistKm < AU_KM * 0.15) {
          solarBodies.moons.forEach((m) => {
            if (m.hostId === hostId) consider(m, m.cfg.name, "#cbd5e1", "moon", 92);
          });
          craftSystem.fleet.forEach((sc) => {
            if (sc.hostId === hostId) consider(sc, sc.name.split(" (")[0], "#f5c55a", "craft", 95);
          });
        }
      }

      if (camHelioAu > 12 || activeTarget?.isStar || activeTarget?.isDso) {
        const heroStarIds = new Set(["proxima-centauri", "alpha-centauri", "sirius", "vega", "betelgeuse", "rigel", "polaris", "antares", "trappist-1"]);
        skyStars.stars.forEach((st) => {
          if (heroStarIds.has(st.id)) consider(st, st.cfg.name, st.cfg.colorCss || "#dbeafe", "star", 60);
        });
        dsoSystem.dsos.forEach((dso) => {
          consider(dso, dso.cfg.name.split(" (")[0], "#e87890", "dso", 55);
        });
      }

      candidates.sort((a, b) => b.priority - a.priority);
      const accepted = [];
      for (let i = 0; i < candidates.length && accepted.length < 18; i++) {
        const c = candidates[i];
        let overlaps = false;
        for (let j = 0; j < accepted.length; j++) {
          const a = accepted[j];
          if (Math.abs(c.x - a.x) < 76 && Math.abs(c.y - a.y) < 24) {
            overlaps = true;
            break;
          }
        }
        if (!overlaps) accepted.push(c);
      }
      return accepted;
    }

    // --- 10. MAIN ANIMATION LOOP ---
    const clock = new THREE.Clock();
    let hudTimer = 0;

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(0.1, clock.getDelta());

      if (!isPaused) {
        simJd += dt * daysPerSecond;
      }

      // Advance ALL exact Float64 orbital positions BEFORE reading anchorPosKm (zero frame lag on LEO craft!)
      solarBodies.stepPositions(simJd);
      craftSystem.stepPositions(simJd, solarBodies.bodiesById, moonsById);

      spectralBus.update(dt);

      // Single smooth blend driving textbook orrery positions, Sun orb scale, pick hits & flight targets together.
      if (spectralBus.getViewMode() !== "illustrated") {
        orreryBlendTarget = 0.0;
      } else if (!flightAudio.isFlying()) {
        if (isOverviewTarget(activeTarget) || (activeTarget?.id === "sun" && curDistKm > AU_KM * 0.45)) {
          orreryBlendTarget = 1.0;
        } else {
          orreryBlendTarget = 0.0;
        }
      }
      const blendRate = flightAudio.isFlying() ? 2.6 : 4.2;
      orreryBlend += (orreryBlendTarget - orreryBlend) * (1 - Math.exp(-dt * blendRate));
      if (Math.abs(orreryBlend - orreryBlendTarget) < 0.002) orreryBlend = orreryBlendTarget;

      // Once textures & 109k stars are loaded, precompile shaders silently behind the black veil and fade in serenely.
      if (introState.phase === "loading") {
        introState.elapsed += dt;
        if (introState.ready && introState.elapsed >= 0.12) {
          if (!introState.compiled) {
            introState.compiled = true;
            try { renderer.compile(scene, camera); } catch (_) {}
          }
          introState.phase = "done";
          bootVeil.style.opacity = "0";
          setTimeout(() => bootVeil.remove(), 950);
        }
      }

      let transitStatus = null;
      if (flightAudio.isFlying()) {
        if (activeFlightDest && activeFlightDest._realTarget) {
          writeDisplayPosKm(activeFlightDest._realTarget, orreryBlend, activeFlightDest.posKm);
        }
        transitStatus = flightAudio.stepFlight(dt, camWorldKm, lookWorldKm, (arrivedObj, arrivedPose) => {
          const finalTarget = arrivedObj._realTarget || arrivedObj;
          activeFlightDest = null;
          activeTarget = finalTarget;
          if (!isOverviewTarget(finalTarget)) {
            orreryBlend = orreryBlendTarget = 0.0;
          }
          if (arrivedPose) {
            curDistKm = targetDistKm = arrivedPose.distKm;
            curYaw = targetYaw = arrivedPose.yaw;
            curPitch = targetPitch = arrivedPose.pitch;
          } else {
            curDistKm = targetDistKm;
            curYaw = targetYaw;
            curPitch = targetPitch;
          }
        });
        const anchorObj = transitStatus && transitStatus.anchorObj && transitStatus.anchorObj.posKm
          ? transitStatus.anchorObj
          : activeTarget;
        writeDisplayPosKm(anchorObj._realTarget || anchorObj, orreryBlend, anchorPosKm);
        camOffsetKm[0] = camWorldKm[0] - anchorPosKm[0];
        camOffsetKm[1] = camWorldKm[1] - anchorPosKm[1];
        camOffsetKm[2] = camWorldKm[2] - anchorPosKm[2];
        curDistKm = Math.max(0.002, Math.hypot(camOffsetKm[0], camOffsetKm[1], camOffsetKm[2]));
      } else {
        const damp = 1 - Math.exp(-dt * 11.0);
        curYaw += (targetYaw - curYaw) * damp;
        curPitch += (targetPitch - curPitch) * damp;
        curDistKm = Math.exp(THREE.MathUtils.lerp(Math.log(Math.max(1e-4, curDistKm)), Math.log(Math.max(1e-4, targetDistKm)), damp));
        renderPanKm[0] += (panOffsetKm[0] - renderPanKm[0]) * damp;
        renderPanKm[1] += (panOffsetKm[1] - renderPanKm[1]) * damp;
        renderPanKm[2] += (panOffsetKm[2] - renderPanKm[2]) * damp;

        writeDisplayPosKm(activeTarget, orreryBlend, anchorPosKm);
        camOffsetKm[0] = renderPanKm[0] + curDistKm * Math.cos(curPitch) * Math.sin(curYaw);
        camOffsetKm[1] = renderPanKm[1] + curDistKm * Math.sin(curPitch);
        camOffsetKm[2] = renderPanKm[2] + curDistKm * Math.cos(curPitch) * Math.cos(curYaw);
        camWorldKm[0] = anchorPosKm[0] + camOffsetKm[0];
        camWorldKm[1] = anchorPosKm[1] + camOffsetKm[1];
        camWorldKm[2] = anchorPosKm[2] + camOffsetKm[2];
        lookWorldKm[0] = anchorPosKm[0] + renderPanKm[0];
        lookWorldKm[1] = anchorPosKm[1] + renderPanKm[1];
        lookWorldKm[2] = anchorPosKm[2] + renderPanKm[2];
      }

      // Keep floating-origin precision anchored to nearest body during 2-phase flights so
      // the departing object NEVER snaps/vanishes on frame 1 of 'aim'!
      const scaleDistKm = transitStatus && transitStatus.focusScaleDistKm ? transitStatus.focusScaleDistKm : curDistKm;
      const kmPerUnit = computeKmPerUnit(scaleDistKm);
      lastKmPerUnit = kmPerUnit;

      camera.position.set(0, 0, 0);
      // During Phase 1 ('aim'), flightAudio slerps camera.quaternion smoothly to center the target!
      if (!transitStatus || !transitStatus.handledOrientation) {
        const lx = (lookWorldKm[0] - camWorldKm[0]) / kmPerUnit;
        const ly = (lookWorldKm[1] - camWorldKm[1]) / kmPerUnit;
        const lz = (lookWorldKm[2] - camWorldKm[2]) / kmPerUnit;
        const lLen = Math.hypot(lx, ly, lz);
        if (lLen > 1e-8) tmpVec3.set(lx / lLen, ly / lLen, lz / lLen);
        else tmpVec3.set(0, 0, -1);
        camera.lookAt(tmpVec3);
        if (transitStatus && transitStatus.roll) {
          camera.rotateZ(transitStatus.roll);
        }
      }
      camera.updateMatrixWorld();

      flightAudio.updateExposure(dt, activeTarget, curDistKm, flightAudio.isFlying());

      const dynStar = realStars.getActiveDynamicStar();
      const activeBrightStars = dynStar ? [...brightStars, dynStar] : brightStars;
      const glareState = flightAudio.updateStarGlare(dt, activeBrightStars, glareOccluders, anchorPosKm, camOffsetKm, kmPerUnit);

      // Physical sensor saturation / pupil constriction across ALL wavelength bands when unocculted star glare hits!
      if (glareState.intensity > 0.12) {
        const pupilDim = 1.0 - Math.min(0.86, Math.pow(glareState.intensity, 1.85) * 0.88);
        spectralBus.uniforms.uExposure.value *= pupilDim;
      }

      const sunProj = projectToRender(skyStars.sunRecord.posKm, anchorPosKm, camOffsetKm, kmPerUnit, sunPosRender);
      const sunRadiusRender = SUN_RADIUS_KM * sunProj.renderScale;
      const camSunDistKm = Math.hypot(camWorldKm[0], camWorldKm[1], camWorldKm[2]);

      if (showGrid && camSunDistKm < AU_KM * 250) {
        eclipticGridGroup.visible = true;
        eclipticGridGroup.position.copy(sunPosRender);
        eclipticGridGroup.scale.setScalar(AU_KM * sunProj.renderScale);
      } else {
        eclipticGridGroup.visible = false;
      }

      // Select nearest active host star (Sun, any named star, companion, or 109k catalog star)
      // so EVERY star drives its own scaled stellar wind, CME storms, and spinning Parker magnetic field!
      let activeHostStar = skyStars.sunRecord;
      if (activeTarget?.isStar && activeTarget.posKm) {
        activeHostStar = activeTarget;
      } else if (dynStar && dynStar.posKm) {
        activeHostStar = dynStar;
      } else if (camSunDistKm > AU_KM * 220) {
        let bestD2 = camSunDistKm * camSunDistKm;
        for (let i = 0; i < brightStars.length; i++) {
          const st = brightStars[i];
          if (!st?.posKm) continue;
          const dx = camWorldKm[0] - st.posKm[0];
          const dy = camWorldKm[1] - st.posKm[1];
          const dz = camWorldKm[2] - st.posKm[2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            activeHostStar = st;
          }
        }
      }

      // Universal Stellar Wind, CME shockwaves, cosmic rays & large-scale spinning Parker magnetic field!
      const weatherTel = spaceWeather.update(
        dt,
        camWorldKm,
        activeHostStar,
        anchorPosKm,
        camOffsetKm,
        kmPerUnit,
        solarBodies.bodies,
      );
      flightAudio.updateSpaceWeatherAudio(dt, weatherTel);

      // Subtle spacecraft micro-buffet when engulfed inside a roaring CME shockfront or ultra-close corona
      if (weatherTel.shakeAmt > 0.015 && !flightAudio.isFlying()) {
        const tS = spectralBus.uniforms.uTime.value;
        const amp = Math.min(0.0045, weatherTel.shakeAmt * 0.0028);
        camera.rotateX(Math.sin(tS * 47.0) * amp);
        camera.rotateY(Math.cos(tS * 53.0) * amp);
        camera.updateMatrixWorld();
      }

      skyStars.update(simJd, dt, anchorPosKm, camOffsetKm, kmPerUnit, showMag, activeTarget, orreryBlend);
      realStars.update(camWorldKm, activeTarget, simJd, dt, anchorPosKm, camOffsetKm, kmPerUnit, showMag, skyStars.updateDynamicStar);
      // Skip heavy Solar System ephemeris/orbit vertex loops when far outside the Solar System (> 250 AU)
      const inSolarSystem = camSunDistKm < AU_KM * 250;
      solarRoot.visible = inSolarSystem;
      if (inSolarSystem) {
        solarBodies.update(simJd, dt, anchorPosKm, camOffsetKm, kmPerUnit, orbitMode, showMag, sunPosRender, sunRadiusRender, spaceWeather.sampleStormAtKm, orreryBlend);
        craftSystem.update(simJd, dt, solarBodies.bodiesById, moonsById, anchorPosKm, camOffsetKm, kmPerUnit, orbitMode, sunPosRender, activeTarget);
      }
      dsoSystem.update(dt, anchorPosKm, camOffsetKm, kmPerUnit, activeTarget);

      renderer.render(scene, camera);

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        hud.updateTelemetry(simJd, activeTarget, curDistKm, camera.fov, transitStatus);
        hud.updateWeatherTelemetry(weatherTel);
      }
      hud.updateLocators(computeLocatorPins(kmPerUnit));
    }

    // Programmatic inspection handle
    window.__SOLAR_WORLD__ = {
      flyToId: (id) => {
        const hit = catalogList.find((c) => c.id === id);
        if (hit) { flyToTarget(hit.target); return true; }
        const starHits = realStars.searchStars(id, 1);
        if (starHits.length && starHits[0].materialize) {
          flyToTarget(starHits[0].materialize());
          return true;
        }
        return false;
      },
      searchStars: (q, lim = 10) => realStars.searchStars(q, lim).map((s) => ({ id: s.id, name: s.name, sub: s.sub })),
      getRealStarCount: () => realStars.getCount(),
      skipFlight: () => flightAudio.skipFlight(),
      setBoostHold: (held, mult = 8.0) => flightAudio.setBoostHold(held, mult),
      setSpectrum: (mode) => hud.setSpectrum(mode),
      setAttenuation: (v) => spectralBus.setManualAttenuation(v),
      setSpaceWeather: (on) => hud.setSpaceWeather(on),
      setMag: (on) => hud.setMag(on),
      setViewMode: (mode) => hud.setViewMode(mode),
      triggerSolarStorm: () => {
        const aimPos = activeTarget && activeTarget.posKm && activeTarget.id !== "sun" && activeTarget.id !== "inner-system" && activeTarget.id !== "solar-system-overview"
          ? activeTarget.posKm
          : camWorldKm;
        return spaceWeather.triggerSolarStorm(aimPos);
      },
      orbitBy: (dYaw, dPitch = 0) => {
        targetYaw = curYaw = curYaw + dYaw;
        targetPitch = curPitch = THREE.MathUtils.clamp(curPitch + dPitch, -1.45, 1.45);
      },
      lookAtSun: (yawOffset = 0) => {
        // Point camera toward the Sun from current orbit (yawOffset != 0 peeks past the host planet's limb)
        const dx = -anchorPosKm[0], dy = -anchorPosKm[1], dz = -anchorPosKm[2];
        const d = Math.max(1, Math.hypot(dx, dy, dz));
        targetYaw = curYaw = Math.atan2(-dx, -dz) + yawOffset;
        targetPitch = curPitch = Math.asin(THREE.MathUtils.clamp(-dy / d, -0.95, 0.95));
      },
      getState: () => {
        const glare = flightAudio.getGlareState();
        const flight = flightAudio.getFlight();
        return {
          targetId: activeTarget?.id,
          targetName: activeTarget?.name || activeTarget?.cfg?.name,
          camDistKm: curDistKm,
          spectrum: spectralBus.getMode(),
          opticalFilter: spectralBus.uniforms.uOpticalFilter.value,
          isFlying: flightAudio.isFlying(),
          flightPhase: flight?.phase || null,
          isInterstellar: flight?.isInterstellar || false,
          glareOpacity: glare.intensity,
          fluxEarth: glare.fluxEarth,
          isBlinding: glare.isBlinding,
          weather: spaceWeather.getTelemetry(),
          viewMode: spectralBus.getViewMode(),
          orreryBlend,
          catalogCount: catalogList.length,
          hasExtragalactic: catalogList.some((c) => /andromeda|m31|triangulum|m33|leave galaxy|exterior/i.test(c.name)),
        };
      },
    };

    animate();
  }
})();
