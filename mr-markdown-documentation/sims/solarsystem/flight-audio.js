// True 2-phase camera flight choreography (subtle defocus & aim -> direct approach -> terminator arc),
// genuine 3D world-space Milky Way parallax starfield during interstellar travel (ZERO fake tunnel lines!),
// physically driven WebGL HDR optical glare + solar plasma rumble, and instant C-major space ambience.

import { AU_KM, C_KM_S, LY_KM, formatDistanceKm, kelvinToLinearRGB, projectToRender, v64Dist } from "./constants.js";

// Threshold above which interstellar parallax & subtle relativistic aberration engage (0.25 ly).
export const INTERSTELLAR_THRESHOLD_KM = 0.25 * LY_KM;

function parseHexRgb(hexStr) {
  if (!hexStr || typeof hexStr !== "string") return [255, 244, 218];
  const m = hexStr.trim().match(/^#?([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return [255, 244, 218];
}

export function createFlightAndAudio(THREE, scene, camera, spectralBus) {
  // --- 1. SUBTLE PERIPHERAL SPEED VIGNETTE (ZERO FAKE PARALLEL LINES OVER PLANETS/SUN!) ---
  // Actual 3D radial star streaks are now driven directly by the 18,000 brightest REAL HYG stars
  // in `real-stars.js` (spectral-colored, parallax-scaled, depthTest: true behind planets & Sun!).
  const parallaxStars = { visible: false };
  const vigUniforms = {
    uWarpStrength: { value: 0.0 },
    uBoostNorm: { value: 0.0 },
    uInterstellar: { value: 0.0 },
    uAspect: { value: window.innerWidth / Math.max(1, window.innerHeight) },
  };
  const vigMat = new THREE.ShaderMaterial({
    uniforms: vigUniforms,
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
      uniform float uWarpStrength;
      uniform float uBoostNorm;
      uniform float uInterstellar;
      uniform float uAspect;
      void main() {
        float w = clamp(uWarpStrength, 0.0, 1.2);
        if (w < 0.01) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        p.x *= uAspect * 0.62;
        float r = length(p);
        float rim = smoothstep(0.68, 1.40, r);
        vec3 tint = mix(vec3(0.95, 0.78, 0.48), vec3(0.32, 0.68, 1.0), clamp(uInterstellar * 0.8 + uBoostNorm * 0.6, 0.0, 1.0));
        float a = rim * (w * 0.11 + uBoostNorm * 0.13);
        if (a < 0.004) discard;
        gl_FragColor = vec4(tint * a * 1.15, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const speedVignette = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), vigMat);
  speedVignette.frustumCulled = false;
  speedVignette.renderOrder = 996;
  speedVignette.visible = false;
  camera.add(speedVignette);

  const parallaxMat = { opacity: 0 };
  const streamUniforms = { uWarpStrength: { value: 0.0 }, uBoostNorm: { value: 0.0 } };

  function updateParallaxStars(dt, _camWorldKm, active, speedNorm, isInterstellar = false, boostMult = 1.0) {
    const boostNorm = Math.max(0, Math.min(1, (boostMult - 1.0) / 7.0));
    const targetStreak = active ? Math.max(0.08, speedNorm * (1.0 + boostNorm * 0.85)) : 0.0;
    const ease = 1 - Math.exp(-Math.max(0, dt) * (active ? 8.0 : 12.0));
    const nextStreak = spectralBus.uniforms.uTravelStreakAmt.value + (targetStreak - spectralBus.uniforms.uTravelStreakAmt.value) * ease;
    spectralBus.uniforms.uTravelStreakAmt.value = (!active && nextStreak < 0.015) ? 0.0 : nextStreak;
    spectralBus.uniforms.uTravelBoost.value += ((active ? boostNorm : 0.0) - spectralBus.uniforms.uTravelBoost.value) * ease;

    streamUniforms.uWarpStrength.value = spectralBus.uniforms.uTravelStreakAmt.value;
    streamUniforms.uBoostNorm.value = spectralBus.uniforms.uTravelBoost.value;
    const w = streamUniforms.uWarpStrength.value;
    speedVignette.visible = active && w > 0.02;
    if (speedVignette.visible) {
      vigUniforms.uWarpStrength.value = w;
      vigUniforms.uBoostNorm.value = streamUniforms.uBoostNorm.value;
      vigUniforms.uInterstellar.value = isInterstellar ? 1.0 : 0.0;
      vigUniforms.uAspect.value = window.innerWidth / Math.max(1, window.innerHeight);
    }
  }

  // --- 2. DREAMY C-MAJOR SPACE AUDIO ENGINE (INSTANT START ON ENTRY + SOLAR PLASMA RUMBLE) ---
  let soundEnabled = true;
  let audioVolume = 0.68;
  let audioCtx = null;
  let masterGain = null;
  let musicGain = null;
  let rushGain = null;
  let rushFilter = null;
  let travelToneGain = null;
  let travelToneFilter = null;
  let starRumbleGain = null;
  let starRumbleFilter = null;
  let plasmaWindGain = null;
  let plasmaWindFilter = null;
  let plasmaRoarGain = null;
  let plasmaRoarFilter = null;
  let geigerBus = null;
  let geigerClickBuf = null;
  let geigerAccum = 0;
  let musicStarted = false;
  let chordStep = 0;
  let chordTimer = null;

  const BAR_SEC = 11.2;
  const PROGRESSION = [
    { bass: 87.31, pad: [174.61, 220.0, 261.63, 329.63], notes: [[0.06, 392.0, 0.056], [4.2, 329.63, 0.048], [7.8, 261.63, 0.044]] },
    { bass: 65.41, pad: [196.0, 246.94, 293.66, 329.63], notes: [[1.1, 392.0, 0.052], [5.8, 493.88, 0.042]] },
    { bass: 110.0, pad: [164.81, 196.0, 246.94, 261.63], notes: [[0.9, 329.63, 0.052], [4.9, 293.66, 0.045], [8.3, 261.63, 0.040]] },
    { bass: 98.0, pad: [146.83, 196.0, 246.94, 329.63], notes: [[1.3, 293.66, 0.048], [6.4, 329.63, 0.042]] },
  ];

  function createReverb(ctx) {
    const len = Math.floor(ctx.sampleRate * 3.4);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.min(1, i / (ctx.sampleRate * 0.04)) * Math.pow(1 - t, 2.8);
        lp = lp * 0.78 + (Math.random() * 2 - 1) * 0.22;
        d[i] = lp * env * 0.76;
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = buf;
    return conv;
  }

  function createDeepAirBuffer(ctx, sec = 6) {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let v = 0;
      for (let i = 0; i < len; i++) {
        v = (v + 0.015 * (Math.random() * 2 - 1)) / 1.015;
        d[i] = v * 1.4;
      }
    }
    return buf;
  }

  function detachUnlockListeners() {
    window.removeEventListener("pointerdown", tryUnlockAudio, true);
    window.removeEventListener("pointermove", tryUnlockAudio, true);
    window.removeEventListener("wheel", tryUnlockAudio, true);
    window.removeEventListener("keydown", tryUnlockAudio, true);
    window.removeEventListener("touchstart", tryUnlockAudio, true);
  }

  function ensureAudio() {
    if (!soundEnabled) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) {
      try {
        audioCtx = new AC();
      } catch {
        return null;
      }
      masterGain = audioCtx.createGain();
      masterGain.gain.value = soundEnabled ? 0.60 * audioVolume : 0;
      masterGain.connect(audioCtx.destination);

      const lp = audioCtx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 3000;
      lp.Q.value = 0.2;
      lp.connect(masterGain);

      const rev = createReverb(audioCtx);
      const revG = audioCtx.createGain();
      revG.gain.value = 0.46;
      rev.connect(revG);
      revG.connect(lp);

      musicGain = audioCtx.createGain();
      musicGain.gain.value = 0.0001;
      musicGain.connect(lp);
      const musicRev = audioCtx.createGain();
      musicRev.gain.value = 0.60;
      musicGain.connect(musicRev);
      musicRev.connect(rev);

      const airBuf = createDeepAirBuffer(audioCtx, 8);
      const airSrc = audioCtx.createBufferSource();
      airSrc.buffer = airBuf;
      airSrc.loop = true;
      rushFilter = audioCtx.createBiquadFilter();
      rushFilter.type = "lowpass";
      rushFilter.frequency.value = 135;
      rushFilter.Q.value = 0.3;
      rushGain = audioCtx.createGain();
      rushGain.gain.value = 0.0;
      airSrc.connect(rushFilter);
      rushFilter.connect(rushGain);
      rushGain.connect(rev);
      rushGain.connect(lp);
      airSrc.start();

      // Deep sub-bass solar plasma rumble felt when close to a fusion reactor star
      const rumSrc = audioCtx.createBufferSource();
      rumSrc.buffer = createDeepAirBuffer(audioCtx, 6);
      rumSrc.loop = true;
      starRumbleFilter = audioCtx.createBiquadFilter();
      starRumbleFilter.type = "lowpass";
      starRumbleFilter.frequency.value = 72;
      starRumbleFilter.Q.value = 1.4;
      starRumbleGain = audioCtx.createGain();
      starRumbleGain.gain.value = 0.0;
      rumSrc.connect(starRumbleFilter);
      starRumbleFilter.connect(starRumbleGain);
      starRumbleGain.connect(masterGain);
      rumSrc.start();

      // Physical Space Weather audio: swirling solar-wind plasma wave + CME shock roar + Geiger-Muller click bus
      const pNoiseBuf = audioCtx.createBuffer(2, Math.floor(audioCtx.sampleRate * 5), audioCtx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = pNoiseBuf.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < d.length; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + w * 0.029;
          b1 = 0.985 * b1 + w * 0.032;
          b2 = 0.950 * b2 + w * 0.048;
          d[i] = (b0 + b1 + b2 + w * 0.06) * 0.85;
        }
      }
      const pSrc = audioCtx.createBufferSource();
      pSrc.buffer = pNoiseBuf;
      pSrc.loop = true;
      plasmaWindFilter = audioCtx.createBiquadFilter();
      plasmaWindFilter.type = "bandpass";
      plasmaWindFilter.frequency.value = 340;
      plasmaWindFilter.Q.value = 1.6;
      plasmaWindGain = audioCtx.createGain();
      plasmaWindGain.gain.value = 0.0;
      pSrc.connect(plasmaWindFilter);
      plasmaWindFilter.connect(plasmaWindGain);
      plasmaWindGain.connect(rev);
      plasmaWindGain.connect(masterGain);
      pSrc.start();

      const rSrc = audioCtx.createBufferSource();
      rSrc.buffer = createDeepAirBuffer(audioCtx, 6);
      rSrc.loop = true;
      plasmaRoarFilter = audioCtx.createBiquadFilter();
      plasmaRoarFilter.type = "lowpass";
      plasmaRoarFilter.frequency.value = 95;
      plasmaRoarFilter.Q.value = 2.2;
      plasmaRoarGain = audioCtx.createGain();
      plasmaRoarGain.gain.value = 0.0;
      rSrc.connect(plasmaRoarFilter);
      plasmaRoarFilter.connect(plasmaRoarGain);
      plasmaRoarGain.connect(masterGain);
      rSrc.start();

      // Pre-baked 2.5ms crisp scintillator/Geiger impulse buffer (zero per-click GC!)
      const gLen = Math.max(32, Math.floor(audioCtx.sampleRate * 0.0026));
      geigerClickBuf = audioCtx.createBuffer(1, gLen, audioCtx.sampleRate);
      const gd = geigerClickBuf.getChannelData(0);
      for (let i = 0; i < gLen; i++) {
        const env = Math.exp(-i / (gLen * 0.24));
        gd[i] = (Math.random() * 2 - 1) * env;
      }
      geigerBus = audioCtx.createGain();
      geigerBus.gain.value = 0.26;
      const gHp = audioCtx.createBiquadFilter();
      gHp.type = "bandpass";
      gHp.frequency.value = 2600;
      gHp.Q.value = 1.1;
      geigerBus.connect(gHp);
      gHp.connect(masterGain);

      travelToneFilter = audioCtx.createBiquadFilter();
      travelToneFilter.type = "lowpass";
      travelToneFilter.frequency.value = 175;
      travelToneFilter.Q.value = 0.3;
      travelToneGain = audioCtx.createGain();
      travelToneGain.gain.value = 0.0;
      [65.41, 98.0].forEach((freq) => {
        const osc = audioCtx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = freq;
        osc.connect(travelToneFilter);
        osc.start();
      });
      travelToneFilter.connect(travelToneGain);
      travelToneGain.connect(rev);
      travelToneGain.connect(lp);

      const roomSrc = audioCtx.createBufferSource();
      roomSrc.buffer = createDeepAirBuffer(audioCtx, 6);
      roomSrc.loop = true;
      const roomLp = audioCtx.createBiquadFilter();
      roomLp.type = "lowpass";
      roomLp.frequency.value = 100;
      const roomGain = audioCtx.createGain();
      roomGain.gain.value = 0.020;
      roomSrc.connect(roomLp);
      roomLp.connect(roomGain);
      roomGain.connect(lp);
      roomSrc.start();
    }

    if (audioCtx.state === "running") {
      detachUnlockListeners();
      if (!musicStarted && soundEnabled) startMusic();
    } else if (audioCtx.state === "suspended" && soundEnabled) {
      audioCtx.resume().then(() => {
        if (audioCtx && audioCtx.state === "running") {
          detachUnlockListeners();
          if (!musicStarted && soundEnabled) startMusic();
        }
      }).catch(() => {});
    }
    return audioCtx;
  }

  function playPluckNote(freq, t0, panVal = 0, vel = 0.055) {
    if (!audioCtx || !musicGain) return;
    const out = audioCtx.createGain();
    out.gain.value = 1.0;
    if (audioCtx.createStereoPanner) {
      const pan = audioCtx.createStereoPanner();
      pan.pan.value = panVal;
      out.connect(pan);
      pan.connect(musicGain);
    } else {
      out.connect(musicGain);
    }
    const o1 = audioCtx.createOscillator();
    o1.type = "sine";
    o1.frequency.value = freq;
    const g1 = audioCtx.createGain();
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.linearRampToValueAtTime(vel, t0 + 0.03);
    g1.gain.exponentialRampToValueAtTime(vel * 0.35, t0 + 0.85);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + 4.6);
    o1.connect(g1); g1.connect(out);
    o1.start(t0); o1.stop(t0 + 4.8);

    const o2 = audioCtx.createOscillator();
    o2.type = "sine";
    o2.frequency.value = freq * 2;
    const g2 = audioCtx.createGain();
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.linearRampToValueAtTime(vel * 0.30, t0 + 0.015);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.62);
    o2.connect(g2); g2.connect(out);
    o2.start(t0); o2.stop(t0 + 0.75);
  }

  function playChord(chord, t0, fastAttack = false) {
    if (!audioCtx || !musicGain) return;
    const dur = BAR_SEC + 4.4;
    const attackSec = fastAttack ? 0.35 : 2.8;
    const bus = audioCtx.createGain();
    bus.gain.setValueAtTime(0.0001, t0);
    bus.gain.linearRampToValueAtTime(0.118, t0 + attackSec);
    bus.gain.setValueAtTime(0.095, t0 + BAR_SEC * 0.72);
    bus.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    bus.connect(musicGain);

    const bass = audioCtx.createOscillator();
    bass.type = "sine";
    bass.frequency.value = chord.bass;
    const bg = audioCtx.createGain();
    bg.gain.value = 0.34;
    bass.connect(bg);
    bg.connect(bus);
    bass.start(t0);
    bass.stop(t0 + dur + 0.25);

    chord.pad.forEach((f, idx) => {
      const vBus = audioCtx.createGain();
      vBus.gain.value = 0.145;
      if (audioCtx.createStereoPanner) {
        const pan = audioCtx.createStereoPanner();
        pan.pan.value = (idx / Math.max(1, chord.pad.length - 1) - 0.5) * 0.76;
        vBus.connect(pan);
        pan.connect(bus);
      } else {
        vBus.connect(bus);
      }
      [-3.0, 3.0].forEach((det) => {
        const o = audioCtx.createOscillator();
        o.type = "sine";
        o.frequency.value = f;
        o.detune.value = det;
        o.connect(vBus);
        o.start(t0);
        o.stop(t0 + dur + 0.25);
      });
      const ov = audioCtx.createOscillator();
      ov.type = "sine";
      ov.frequency.value = f * 2;
      const ovG = audioCtx.createGain();
      ovG.gain.value = 0.030;
      ov.connect(ovG);
      ovG.connect(vBus);
      ov.start(t0);
      ov.stop(t0 + dur + 0.25);
    });

    chord.notes.forEach(([off, f, vel], idx) => {
      playPluckNote(f, t0 + off, (idx - 1) * 0.24, vel);
    });
  }

  function startMusic() {
    if (musicStarted || !audioCtx || audioCtx.state !== "running") return;
    musicStarted = true;
    const now = audioCtx.currentTime;
    musicGain.gain.cancelScheduledValues(now);
    musicGain.gain.setValueAtTime(0.0001, now);
    musicGain.gain.linearRampToValueAtTime(0.95, now + 0.35);
    const schedule = () => {
      if (!audioCtx || !soundEnabled) return;
      if (audioCtx.state === "running") {
        const isFirst = chordStep === 0;
        playChord(PROGRESSION[chordStep % PROGRESSION.length], audioCtx.currentTime + 0.02, isFirst);
        chordStep++;
      }
      chordTimer = setTimeout(schedule, BAR_SEC * 1000);
    };
    schedule();
  }

  function tryUnlockAudio() {
    if (soundEnabled) ensureAudio();
  }
  window.addEventListener("pointerdown", tryUnlockAudio, { passive: true, capture: true });
  window.addEventListener("pointermove", tryUnlockAudio, { passive: true, capture: true });
  window.addEventListener("wheel", tryUnlockAudio, { passive: true, capture: true });
  window.addEventListener("keydown", tryUnlockAudio, { passive: true, capture: true });
  window.addEventListener("touchstart", tryUnlockAudio, { passive: true, capture: true });
  ensureAudio();

  function setSoundEnabled(next) {
    soundEnabled = Boolean(next);
    if (soundEnabled) {
      ensureAudio();
      if (masterGain && audioCtx) {
        masterGain.gain.setTargetAtTime(0.60 * audioVolume, audioCtx.currentTime, 0.22);
      }
      if (!musicStarted && audioCtx && audioCtx.state === "running") startMusic();
    } else if (masterGain && audioCtx) {
      masterGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.18);
      if (chordTimer) { clearTimeout(chordTimer); chordTimer = null; musicStarted = false; }
    }
  }

  function setAudioVolume(v) {
    audioVolume = Math.max(0, Math.min(1, v));
    if (masterGain && audioCtx && soundEnabled) {
      masterGain.gain.setTargetAtTime(0.60 * audioVolume, audioCtx.currentTime, 0.1);
    }
  }

  function updateTravelAudio(active, isInterstellar, progress, boostMult = 1.0, speedNorm = 0.5) {
    if (!audioCtx || !rushGain || !soundEnabled) return;
    const t = audioCtx.currentTime;
    if (active) {
      const swell = Math.max(Math.sin(Math.max(0, Math.min(1, progress)) * Math.PI), speedNorm * 0.9);
      const boostNorm = Math.max(0, Math.min(1, (boostMult - 1.0) / 7.0));
      if (isInterstellar) {
        const env = Math.pow(swell, 0.95);
        rushGain.gain.setTargetAtTime((0.115 + boostNorm * 0.08) * env, t, 0.18);
        rushFilter.frequency.setTargetAtTime(170 + 360 * env + boostNorm * 380, t, 0.18);
        if (travelToneGain && travelToneFilter) {
          travelToneGain.gain.setTargetAtTime((0.085 + boostNorm * 0.06) * env, t, 0.22);
          travelToneFilter.frequency.setTargetAtTime(165 + 240 * env + boostNorm * 220, t, 0.22);
        }
      } else {
        const env = Math.pow(swell, 1.05);
        rushGain.gain.setTargetAtTime((0.075 + boostNorm * 0.075) * env, t, 0.18);
        rushFilter.frequency.setTargetAtTime(150 + 280 * env + boostNorm * 340, t, 0.18);
        if (travelToneGain && travelToneFilter) {
          travelToneGain.gain.setTargetAtTime((0.042 + boostNorm * 0.045) * env, t, 0.22);
          travelToneFilter.frequency.setTargetAtTime(125 + 165 * env + boostNorm * 190, t, 0.22);
        }
      }
    } else {
      rushGain.gain.setTargetAtTime(0.0, t, 0.42);
      rushFilter.frequency.setTargetAtTime(115, t, 0.42);
      if (travelToneGain) travelToneGain.gain.setTargetAtTime(0.0, t, 0.50);
    }
  }

  function updateStarRumble(fluxEarth) {
    if (!audioCtx || !starRumbleGain || !soundEnabled) return;
    const t = audioCtx.currentTime;
    const prox = THREE.MathUtils.clamp((Math.log10(Math.max(1, fluxEarth)) - 0.5) / 2.2, 0, 1);
    starRumbleGain.gain.setTargetAtTime(prox * 0.14, t, 0.25);
    starRumbleFilter.frequency.setTargetAtTime(52 + prox * 68, t, 0.25);
  }

  function triggerGeigerClick(energyNorm = 0.5) {
    if (!audioCtx || !geigerBus || !geigerClickBuf || audioCtx.state !== "running" || !soundEnabled) return;
    const src = audioCtx.createBufferSource();
    src.buffer = geigerClickBuf;
    src.playbackRate.value = 0.72 + Math.random() * 0.85 + energyNorm * 0.35;
    const g = audioCtx.createGain();
    g.gain.value = 0.18 + Math.random() * 0.35 + energyNorm * 0.32;
    src.connect(g);
    if (audioCtx.createStereoPanner) {
      const pan = audioCtx.createStereoPanner();
      pan.pan.value = (Math.random() * 2 - 1) * 0.78;
      g.connect(pan);
      pan.connect(geigerBus);
    } else {
      g.connect(geigerBus);
    }
    src.start();
  }

  // --- Realistic per-storm Space Weather audio: erratic Type III electron bursts, gritty Type II shock
  // drift, incommensurate turbulent plasma gusts, hull ping transients & true Poisson Geiger clicks.
  let stormNoiseBuf = null;
  let hullTimer = 0;

  function makeStormNoiseBuffer(ctx, secs = 3.5) {
    const len = Math.floor(ctx.sampleRate * secs);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      lp = lp * 0.96 + w * 0.04;
      d[i] = w * 0.52 + lp * 1.4;
    }
    return buf;
  }

  function triggerHullCreak(intensity) {
    if (!audioCtx || !masterGain || !soundEnabled || intensity < 0.25) return;
    const t0 = audioCtx.currentTime + 0.01;
    const baseF = 110 + Math.random() * 440;
    const osc = audioCtx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(baseF, t0);
    osc.frequency.exponentialRampToValueAtTime(baseF * (0.72 + Math.random() * 0.22), t0 + 0.24);
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.012 * Math.min(1, intensity), t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16 + Math.random() * 0.22);
    const bp = audioCtx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = baseF * 1.6;
    bp.Q.value = 8.0 + Math.random() * 6.0;
    osc.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + 0.42);
  }

  function triggerSolarRadioBurst(evt = null) {
    if (!audioCtx || !masterGain || audioCtx.state !== "running" || !soundEnabled) return;
    if (!stormNoiseBuf) stormNoiseBuf = makeStormNoiseBuffer(audioCtx, 4.0);

    // Deterministic per-CME pseudo-random generator so each eruption has its own acoustic fingerprint
    let s = ((evt && evt.seed) || Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    const rand = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const strength = evt ? evt.strength : 0.85;
    const speedNorm = evt ? Math.max(0, Math.min(1.3, (evt.speedKmS - 650) / 1800)) : 0.65;
    const rough = evt ? evt.rough : 0.72;
    const lobes = evt ? evt.lobes : 1;
    const baseT = audioCtx.currentTime + 0.015;

    const connectPan = (node, panVal) => {
      if (typeof audioCtx.createStereoPanner === "function") {
        const pan = audioCtx.createStereoPanner();
        pan.pan.value = panVal;
        node.connect(pan);
        pan.connect(masterGain);
      } else {
        node.connect(masterGain);
      }
    };

    // Layer 1: Irregular cluster of Type III electron-beam crackling chirps (3-9 distinct drifts)
    const burstCount = 3 + Math.floor(rand() * 5) + (lobes > 1 ? 2 : 0);
    for (let i = 0; i < burstCount; i++) {
      const delay = i === 0 ? 0.0 : rand() * (1.4 + (1.0 - speedNorm) * 0.9);
      const t0 = baseT + delay;
      const dur = 0.22 + rand() * 0.58 + (1.0 - speedNorm) * 0.25;
      const fStart = (1100 + rand() * 3400) * (0.85 + speedNorm * 0.35);
      const fEnd = Math.max(75, fStart * (0.06 + rand() * 0.14));
      const panVal = (rand() - 0.5) * 1.4;

      const nSrc = audioCtx.createBufferSource();
      nSrc.buffer = stormNoiseBuf;
      nSrc.playbackRate.value = 0.65 + rand() * 0.9;
      const bp = audioCtx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 3.5 + rand() * 9.5;
      bp.frequency.setValueAtTime(fStart, t0);
      // Slight erratic wobble mid-sweep like real solar coronal density irregularities
      bp.frequency.exponentialRampToValueAtTime(Math.max(120, fStart * (0.35 + rand() * 0.22)), t0 + dur * 0.42);
      bp.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);

      const g = audioCtx.createGain();
      const peak = (0.022 + rand() * 0.042) * strength;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.015 + rand() * 0.045);
      g.gain.exponentialRampToValueAtTime(peak * (0.18 + rand() * 0.35), t0 + dur * 0.48);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      nSrc.connect(bp);
      bp.connect(g);
      connectPan(g, panVal);
      nSrc.start(t0, rand() * 2.0, dur + 0.06);
      nSrc.stop(t0 + dur + 0.07);
    }

    // Layer 2: Gritty, trembling Type II shockfront roar (slow nonlinear rumble drifting down over 3.2-7.5s)
    const sDur = 3.2 + (1.0 - speedNorm) * 2.8 + rand() * 1.6;
    const sStart = baseT + 0.08 + rand() * 0.28;
    const shockSrc = audioCtx.createBufferSource();
    shockSrc.buffer = stormNoiseBuf;
    shockSrc.loop = true;
    shockSrc.playbackRate.value = 0.28 + speedNorm * 0.35 + rand() * 0.14;

    const lp = audioCtx.createBiquadFilter();
    lp.type = "lowpass";
    const lpHi = 180 + speedNorm * 290 + rough * 190;
    const lpLo = 42 + rand() * 38;
    lp.frequency.setValueAtTime(lpHi, sStart);
    lp.frequency.exponentialRampToValueAtTime(Math.max(55, lpHi * 0.44), sStart + sDur * 0.38);
    lp.frequency.exponentialRampToValueAtTime(lpLo, sStart + sDur);
    lp.Q.value = 2.4 + rough * 4.5;

    // Aperiodic crackle amplitude modulation via slow jittery sub-wave
    const mod = audioCtx.createOscillator();
    mod.type = rand() < 0.5 ? "triangle" : "sawtooth";
    mod.frequency.setValueAtTime(2.6 + rand() * 6.5, sStart);
    mod.frequency.linearRampToValueAtTime(0.7 + rand() * 2.4, sStart + sDur);
    const modG = audioCtx.createGain();
    modG.gain.value = 0.018 * rough;

    const sg = audioCtx.createGain();
    sg.gain.setValueAtTime(0.0001, sStart);
    sg.gain.linearRampToValueAtTime(0.085 * strength, sStart + 0.18 + rand() * 0.22);
    sg.gain.exponentialRampToValueAtTime(0.036 * strength, sStart + sDur * 0.48);
    sg.gain.exponentialRampToValueAtTime(0.0001, sStart + sDur);

    mod.connect(modG);
    modG.connect(sg.gain);
    shockSrc.connect(lp);
    lp.connect(sg);
    connectPan(sg, (rand() - 0.5) * 0.7);
    mod.start(sStart);
    shockSrc.start(sStart, rand() * 1.5);
    mod.stop(sStart + sDur + 0.1);
    shockSrc.stop(sStart + sDur + 0.1);

    // Layer 3: Weak detuned plasma-frequency whistle on fierce or double-lobed CMEs
    if (rough > 0.58 || lobes > 1) {
      const wStart = baseT + 0.15 + rand() * 0.5;
      const wDur = 0.9 + rand() * 1.6;
      const wOsc = audioCtx.createOscillator();
      wOsc.type = "sine";
      const wf0 = 420 + rand() * 980;
      wOsc.frequency.setValueAtTime(wf0, wStart);
      wOsc.frequency.exponentialRampToValueAtTime(Math.max(88, wf0 * 0.18), wStart + wDur);
      const wg = audioCtx.createGain();
      wg.gain.setValueAtTime(0.0001, wStart);
      wg.gain.linearRampToValueAtTime(0.014 * strength, wStart + 0.08);
      wg.gain.exponentialRampToValueAtTime(0.0001, wStart + wDur);
      wOsc.connect(wg);
      connectPan(wg, (rand() - 0.5) * 1.3);
      wOsc.start(wStart);
      wOsc.stop(wStart + wDur + 0.08);
    }
  }

  function updateSpaceWeatherAudio(dt, weatherTel) {
    if (!audioCtx || !plasmaWindGain || !plasmaRoarGain || !soundEnabled) return;
    const t = audioCtx.currentTime;
    const active = Boolean(weatherTel && weatherTel.enabled && weatherTel.chaosVisualsOn);
    if (!active) {
      plasmaWindGain.gain.setTargetAtTime(0.0, t, 0.25);
      plasmaRoarGain.gain.setTargetAtTime(0.0, t, 0.25);
      return;
    }

    if (weatherTel.newRadioBurst) {
      triggerSolarRadioBurst(typeof weatherTel.newRadioBurst === "object" ? weatherTel.newRadioBurst : null);
    }

    const wind = weatherTel.windIntensity || 0;
    const storm = weatherTel.stormIntensity || 0;
    const belt = weatherTel.beltIntensity || 0;
    const gcr = weatherTel.gcrFluxNorm || 0;
    const dose = weatherTel.doseMSvHr || 0;

    // Incommensurate multi-frequency turbulence so gusts never repeat predictably
    const gust = 0.5
      + 0.24 * Math.sin(t * 0.41)
      + 0.18 * Math.sin(t * 1.13 + 1.9)
      + 0.14 * Math.sin(t * 2.71 + 4.3)
      + 0.09 * Math.sin(t * 6.17 + 0.7);
    const windLevel = Math.min(0.20, (wind * 0.042 + storm * 0.11 + belt * 0.068 + gcr * 0.020) * (0.65 + gust * 0.55));
    const windFreq = 180 + wind * 420 + storm * 1250 + belt * 640 + gcr * 490 + gust * 320;
    plasmaWindGain.gain.setTargetAtTime(windLevel, t, 0.12);
    plasmaWindFilter.frequency.setTargetAtTime(Math.min(3100, windFreq), t, 0.12);
    plasmaWindFilter.Q.setTargetAtTime(1.1 + storm * 2.4 + Math.max(0, gust) * 0.8, t, 0.16);

    // Visceral irregular low-end magnetic shockwave roar + rumble gusts when hit by CME / inside belts
    const roarGust = 0.68 + 0.22 * Math.sin(t * 0.67 + 2.1) + 0.18 * Math.sin(t * 2.33);
    const roarLevel = Math.min(0.26, (storm * 0.18 + belt * 0.085 + wind * 0.022) * roarGust);
    plasmaRoarGain.gain.setTargetAtTime(roarLevel, t, 0.15);
    plasmaRoarFilter.frequency.setTargetAtTime(52 + storm * 185 + belt * 75 + Math.max(0, roarGust - 0.6) * 65, t, 0.15);

    // Occasional spacecraft magnetometer / hull ping during severe shock buffeting
    if (storm > 0.32 || belt > 0.8) {
      hullTimer -= dt;
      if (hullTimer <= 0) {
        triggerHullCreak(Math.max(storm, belt * 0.55));
        hullTimer = 0.55 + Math.random() * 2.2;
      }
    }

    // True Poisson-process Geiger-Muller / cosmic-ray scintillator clicks (irregular, never metronomic!)
    const rate = THREE.MathUtils.clamp(
      0.9 + Math.pow(Math.max(0, Math.log10(Math.max(0.02, dose)) + 1.5), 1.75) * 4.5 + storm * 13.0,
      0.6,
      38.0,
    );
    const pClick = 1.0 - Math.exp(-rate * dt);
    if (Math.random() < pClick) {
      triggerGeigerClick(Math.min(1, storm * 0.72 + gcr * 0.55 + belt * 0.55));
      // Authentic occasional coincident cosmic-ray shower double-tick
      if (Math.random() < (0.08 + storm * 0.22 + gcr * 0.14)) {
        triggerGeigerClick(Math.min(1, storm * 0.85 + gcr * 0.65));
      }
    }
    void geigerAccum;
  }

  // --- 3. FOUR-PHASE CINEMATIC FLIGHT CONTROLLER ---
  //   Phase 1 ('undock'): smoothly pull back from current body while keeping it calmly centered in frame.
  //   Phase 2 ('aim'):    co-move gently beside departing body while turning gaze until destination is centered.
  //   Phase 3 ('move'):   C1-continuous symmetric dual-log cruise (zero launch jolt, zero arrival snap),
  //                       flying dead straight across space then gently arcing behind the destination inside 14R.
  //   Phase 4 ('orbit'):  slow eclipse-to-terminator orbital sweep (Sun visible beside limb -> planet eclipses Sun
  //                       -> Sun bursts past opposite limb -> settles cleanly on half-lit terminator).
  let activeFlight = null;
  const lookMat = new THREE.Matrix4();
  const aimQuat = new THREE.Quaternion();
  const tmpDir = new THREE.Vector3();
  const tmpOrigin = new THREE.Vector3(0, 0, 0);
  const tmpUp = new THREE.Vector3(0, 1, 0);
  const prevCamWorldKm = [0, 0, 0];
  let hasPrevCam = false;

  function smooth5(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function computeLiveEclipseFrame(dp, sideSign) {
    const sunDist = Math.max(1, Math.hypot(dp[0], dp[1], dp[2]));
    const antiSun = new THREE.Vector3(dp[0] / sunDist, dp[1] / sunDist, dp[2] / sunDist);
    const side = new THREE.Vector3().crossVectors(tmpUp, antiSun);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    else side.normalize();
    if (sideSign < 0) side.negate();
    const orbUp = new THREE.Vector3().crossVectors(antiSun, side).normalize();
    if (orbUp.y < 0) orbUp.negate();
    return { antiSun, side, orbUp };
  }

  function startFlight(opts) {
    ensureAudio();
    const dObj = opts.destObj;
    const dp = dObj.posKm;
    const destWorldKm = [
      dp[0] + opts.destOffsetKm[0],
      dp[1] + opts.destOffsetKm[1],
      dp[2] + opts.destOffsetKm[2],
    ];
    const tripDistKm = v64Dist(opts.startWorldKm, destWorldKm);
    const isInterstellar = tripDistKm >= INTERSTELLAR_THRESHOLD_KM;
    const distLy = tripDistKm / LY_KM;

    // Truly unhurried, cinematic flight durations across physical regimes (never rushed, never snapping!):
    let moveDuration;
    if (isInterstellar) {
      moveDuration = THREE.MathUtils.clamp(16.0 + Math.log10(Math.max(1, distLy)) * 5.5, 16.0, 36.0);
    } else if (tripDistKm < 25000) {
      moveDuration = THREE.MathUtils.clamp(3.2 + (tripDistKm / 25000) * 1.4, 3.2, 4.6);
    } else if (tripDistKm < 5e6) {
      moveDuration = THREE.MathUtils.clamp(4.8 + Math.log10(tripDistKm / 25000) * 0.8, 4.8, 6.4);
    } else {
      const auSpan = tripDistKm / AU_KM;
      moveDuration = THREE.MathUtils.clamp(6.2 + Math.log10(Math.max(0.05, auSpan) / 0.05) * 2.4, 6.2, 11.8);
    }

    // Check if departing from a closely framed physical body -> smoothly undock while keeping it in frame!
    const sObj = opts.startObj || null;
    const startOffsetKm = opts.startOffsetKm
      ? [...opts.startOffsetKm]
      : sObj && sObj.posKm
        ? [opts.startWorldKm[0] - sObj.posKm[0], opts.startWorldKm[1] - sObj.posKm[1], opts.startWorldKm[2] - sObj.posKm[2]]
        : [0, 0, 0];
    const startOffLen = Math.hypot(startOffsetKm[0], startOffsetKm[1], startOffsetKm[2]);
    const canTrackStart = Boolean(
      sObj &&
      sObj.posKm &&
      sObj.id !== "inner-system" &&
      !sObj.customDistKm &&
      !opts.wasFlying,
    );
    const shouldUndock = Boolean(
      canTrackStart &&
      sObj.id !== dObj.id &&
      startOffLen > 1e-4 &&
      startOffLen < Math.max(100, (sObj.radiusKm || 6371) * 45),
    );
    const undockDuration = shouldUndock ? 2.2 : 0.0;
    const undockScale = shouldUndock ? 2.55 : 1.0;
    const undockDistKm = shouldUndock ? startOffLen * undockScale : (opts.startDistKm || AU_KM);
    let undockStartDir = new THREE.Vector3(0, 0, 1);
    let undockEndDir = new THREE.Vector3(0, 0, 1);
    let undockOffsetKm = [...startOffsetKm];

    if (shouldUndock) {
      undockStartDir.set(startOffsetKm[0] / startOffLen, startOffsetKm[1] / startOffLen, startOffsetKm[2] / startOffLen);
      undockEndDir.copy(undockStartDir);
      // If the departing planet sits between the camera and the destination, gently peel around its
      // flank while keeping it centered so the departure path is 100% clear (never flying through it!)
      const toDest = new THREE.Vector3(dp[0] - sObj.posKm[0], dp[1] - sObj.posKm[1], dp[2] - sObj.posKm[2]);
      const toDestLen = toDest.length();
      if (toDestLen > 1e-4) {
        toDest.multiplyScalar(1 / toDestLen);
        const align = undockStartDir.dot(toDest);
        if (align < 0.28) {
          const perp = undockStartDir.clone().addScaledVector(toDest, -align);
          if (perp.lengthSq() < 1e-5) {
            perp.crossVectors(tmpUp, toDest);
            if (perp.lengthSq() < 1e-5) perp.set(1, 0, 0);
          }
          perp.normalize();
          // Clear radial direction: slightly toward destination side + wide lateral clearance (~70° off-axis)
          undockEndDir.copy(toDest).multiplyScalar(0.32).addScaledVector(perp, 0.947).normalize();
        }
      }
      undockOffsetKm = [
        undockEndDir.x * undockDistKm,
        undockEndDir.y * undockDistKm,
        undockEndDir.z * undockDistKm,
      ];
    }

    // Check if destination gets the slow eclipse -> sun-limb -> half-lit terminator orbital reveal!
    const destSunDist = Math.hypot(dp[0], dp[1], dp[2]);
    const isEclipseReveal = Boolean(
      dObj &&
      dObj.id !== "sun" &&
      dObj.id !== "inner-system" &&
      !dObj.isStar &&
      !dObj.isDso &&
      !dObj.isComet &&
      !dObj.isSpacecraft &&
      destSunDist > AU_KM * 0.1,
    );

    let eclipseBasis = null;
    const orbitDuration = isEclipseReveal ? 8.4 : 0.0;

    if (isEclipseReveal) {
      const antiSun0 = new THREE.Vector3(dp[0] / destSunDist, dp[1] / destSunDist, dp[2] / destSunDist);
      const baseSide = new THREE.Vector3().crossVectors(tmpUp, antiSun0);
      if (baseSide.lengthSq() < 1e-6) baseSide.set(1, 0, 0);
      else baseSide.normalize();
      // Choose sweep side matching approach so momentum flows continuously past the limb into eclipse!
      const incoming = new THREE.Vector3(opts.startWorldKm[0] - dp[0], opts.startWorldKm[1] - dp[1], opts.startWorldKm[2] - dp[2]);
      const sideSign = incoming.dot(baseSide) < 0 ? -1 : 1;

      const stagingR = opts.destDistKm * 1.70;
      const planetAngR = Math.asin(Math.min(0.8, (dObj.radiusKm || 6371) / Math.max(1, stagingR)));
      const startPhi = -Math.min(0.28, Math.max(0.16, planetAngR * 1.48));
      const endPhi = 1.48;
      const startPitch = 0.012;
      const endPitch = dObj.cfg?.hasRings ? 0.26 : 0.18;

      eclipseBasis = {
        sideSign,
        startPhi,
        endPhi,
        startPitch,
        endPitch,
        stagingR,
      };
    }

    // Phase 2 ('aim'): slow, unhurried gaze turn to center destination dead in frame
    const aimFromX = canTrackStart ? sObj.posKm[0] + undockOffsetKm[0] : opts.startWorldKm[0];
    const aimFromY = canTrackStart ? sObj.posKm[1] + undockOffsetKm[1] : opts.startWorldKm[1];
    const aimFromZ = canTrackStart ? sObj.posKm[2] + undockOffsetKm[2] : opts.startWorldKm[2];
    const toDx = dp[0] - aimFromX;
    const toDy = dp[1] - aimFromY;
    const toDz = dp[2] - aimFromZ;
    const toLen = Math.hypot(toDx, toDy, toDz);
    let aimDur = 1.65;
    if (toLen > 1e-6 && opts.startQuat) {
      tmpDir.set(toDx / toLen, toDy / toLen, toDz / toLen);
      const curFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(opts.startQuat);
      const ang = Math.acos(THREE.MathUtils.clamp(curFwd.dot(tmpDir), -1, 1));
      aimDur = THREE.MathUtils.clamp(1.25 + (ang / Math.PI) * 1.05, 1.25, 2.30);
    }

    const startQuat = opts.startQuat ? opts.startQuat.clone() : camera.quaternion.clone();
    const undockPanDelta = new THREE.Quaternion();
    if (shouldUndock) {
      tmpDir.set(-undockStartDir.x, -undockStartDir.y, -undockStartDir.z);
      lookMat.lookAt(tmpOrigin, tmpDir, tmpUp);
      const initLookQ = new THREE.Quaternion().setFromRotationMatrix(lookMat);
      undockPanDelta.copy(initLookQ).invert().multiply(startQuat);
    }

    activeFlight = {
      phase: shouldUndock ? "undock" : "aim",
      undockAge: 0,
      undockDuration,
      aimAge: 0,
      aimDuration: aimDur,
      startQuat,
      undockPanDelta,
      aimStartQuat: startQuat.clone(),
      startObj: sObj,
      canTrackStart,
      startOffsetKm,
      startOffLen,
      undockStartDir,
      undockEndDir,
      undockOffsetKm,
      undockDistKm,
      startDistKm: opts.startDistKm || AU_KM,
      startWorldKm: [...opts.startWorldKm],
      startLookKm: [...opts.startLookKm],
      destObj: dObj,
      destDistKm: opts.destDistKm,
      destYaw: opts.destYaw,
      destPitch: opts.destPitch,
      eclipseBasis,
      orbitAge: 0,
      orbitDuration,
      tripDistKm,
      distLy,
      isInterstellar,
      age: 0,
      duration: moveDuration,
      timeBoost: 1.0,
      progress: 0,
      speedNorm: 0,
      beta: 0,
      gamma: 1,
      roll: 0,
    };
  }

  let holdBoostTarget = 1.0;
  let toggleBoostMult = 1.0;

  function cancelFlight() {
    if (!activeFlight) return;
    activeFlight = null;
    holdBoostTarget = 1.0;
    toggleBoostMult = 1.0;
    parallaxStars.visible = false;
    speedVignette.visible = false;
    streamUniforms.uWarpStrength.value = 0;
    streamUniforms.uBoostNorm.value = 0;
    spectralBus.uniforms.uWarpBeta.value = 0;
    if (Math.abs(camera.fov - 45) > 0.02) {
      camera.fov = 45;
      camera.updateProjectionMatrix();
    }
    updateTravelAudio(false, false, 0);
  }

  function skipFlight() {
    if (!activeFlight) return;
    holdBoostTarget = 1.0;
    toggleBoostMult = 1.0;
    // Instant jump straight to arrival pose with zero remaining wait!
    if (activeFlight.eclipseBasis) {
      activeFlight.phase = "orbit";
      activeFlight.orbitAge = activeFlight.orbitDuration;
    } else {
      activeFlight.phase = "move";
      activeFlight.age = activeFlight.duration;
    }
  }

  function boostFlight(mult = 8.0) {
    if (!activeFlight) return;
    toggleBoostMult = toggleBoostMult > 1.5 ? 1.0 : mult;
  }

  function setBoostHold(held, mult = 8.0) {
    holdBoostTarget = held ? mult : 1.0;
  }

  // Real 3D star parallax is handled natively in GPU world space by `real-stars.js`!

  function stepFlight(dt, camWorldKmOut, lookWorldKmOut, onArrive) {
    if (!activeFlight) {
      updateParallaxStars(dt, camWorldKmOut, false, 0);
      spectralBus.uniforms.uWarpBeta.value *= Math.exp(-dt * 10);
      if (spectralBus.uniforms.uWarpBeta.value < 0.002) spectralBus.uniforms.uWarpBeta.value = 0;
      updateTravelAudio(false, false, 0);
      return null;
    }

    const f = activeFlight;
    const dp = f.destObj.posKm;
    const targetBoost = Math.max(holdBoostTarget, toggleBoostMult);
    f.timeBoost = (f.timeBoost || 1.0) + (targetBoost - (f.timeBoost || 1.0)) * (1 - Math.exp(-dt * 9.0));
    if (Math.abs(f.timeBoost - targetBoost) < 0.02) f.timeBoost = targetBoost;
    const totalFlightDur = Math.max(0.1, f.undockDuration + f.aimDuration + f.duration + f.orbitDuration);
    const liveStartBase = f.canTrackStart && f.startObj && f.startObj.posKm ? f.startObj.posKm : null;

    // --- PHASE 1: SMOOTH UNDOCK / PULL BACK FROM CURRENT BODY (KEEPING IT CENTERED IN FRAME!) ---
    if (f.phase === "undock") {
      f.undockAge += dt * (f.timeBoost || 1.0);
      const ut = Math.min(1, f.undockAge / Math.max(0.05, f.undockDuration));
      const easeU = smooth5(ut);

      // Pull back smoothly in log-space (and gently peel around the flank if the departing body
      // blocks the destination!) while keeping the departing body centered and tracked LIVE!
      const curR = Math.exp(THREE.MathUtils.lerp(Math.log(Math.max(1e-4, f.startOffLen)), Math.log(Math.max(1e-4, f.undockDistKm)), easeU));
      const curDir = f.undockStartDir.clone();
      const peelDot = THREE.MathUtils.clamp(f.undockStartDir.dot(f.undockEndDir), -1, 1);
      if (peelDot < 0.9999) {
        const qPeel = new THREE.Quaternion().setFromUnitVectors(f.undockStartDir, f.undockEndDir);
        curDir.applyQuaternion(new THREE.Quaternion().slerp(qPeel, easeU)).normalize();
      }
      const sp = liveStartBase || f.startWorldKm;
      camWorldKmOut[0] = sp[0] + curDir.x * curR;
      camWorldKmOut[1] = sp[1] + curDir.y * curR;
      camWorldKmOut[2] = sp[2] + curDir.z * curR;

      // Keep departing body locked dead-center while smoothly decaying any pre-flight manual pan offset
      const lx = sp[0] - camWorldKmOut[0];
      const ly = sp[1] - camWorldKmOut[1];
      const lz = sp[2] - camWorldKmOut[2];
      const lLen = Math.max(1e-6, Math.hypot(lx, ly, lz));
      tmpDir.set(lx / lLen, ly / lLen, lz / lLen);
      lookMat.lookAt(tmpOrigin, tmpDir, tmpUp);
      aimQuat.setFromRotationMatrix(lookMat);
      const panRem = new THREE.Quaternion().slerpQuaternions(f.undockPanDelta, new THREE.Quaternion(), easeU);
      camera.quaternion.copy(aimQuat).multiply(panRem);

      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      lookWorldKmOut[0] = camWorldKmOut[0] + fwd.x * lLen;
      lookWorldKmOut[1] = camWorldKmOut[1] + fwd.y * lLen;
      lookWorldKmOut[2] = camWorldKmOut[2] + fwd.z * lLen;

      updateParallaxStars(dt, camWorldKmOut, false, 0);
      spectralBus.uniforms.uWarpBeta.value = 0;
      updateTravelAudio(false, false, 0);

      if (ut >= 1) {
        f.phase = "aim";
        f.aimAge = 0;
        f.aimStartQuat = camera.quaternion.clone();
      }
      return {
        phase: "undock",
        anchorObj: f.startObj,
        handledOrientation: true,
        focusScaleDistKm: curR,
        destName: f.destObj.name,
        isInterstellar: f.isInterstellar,
        progress: f.undockAge / totalFlightDur,
        boosted: (f.timeBoost || 1.0) > 1.5,
        remText: formatDistanceKm(f.tripDistKm),
        speedText: `Undocking ${f.startObj?.name || ""}`.trim(),
        etaText: `${Math.ceil((totalFlightDur - f.undockAge) / (f.timeBoost || 1.0))}s`,
      };
    }

    // --- PHASE 2: SMOOTH GAZE TURN TO CENTER DESTINATION (DEPARTING BODY STAYS CALM BESIDE YOU!) ---
    if (f.phase === "aim") {
      f.aimAge += dt * (f.timeBoost || 1.0);
      const at = Math.min(1, f.aimAge / Math.max(0.05, f.aimDuration));
      const easeAim = smooth5(at);

      // Co-move LIVE with the departing planet at the undocked offset so it NEVER rockets away at 1d/s!
      if (liveStartBase) {
        camWorldKmOut[0] = liveStartBase[0] + f.undockOffsetKm[0];
        camWorldKmOut[1] = liveStartBase[1] + f.undockOffsetKm[1];
        camWorldKmOut[2] = liveStartBase[2] + f.undockOffsetKm[2];
      } else {
        camWorldKmOut[0] = f.startWorldKm[0];
        camWorldKmOut[1] = f.startWorldKm[1];
        camWorldKmOut[2] = f.startWorldKm[2];
      }

      const dx = dp[0] - camWorldKmOut[0];
      const dy = dp[1] - camWorldKmOut[1];
      const dz = dp[2] - camWorldKmOut[2];
      const dLen = Math.max(1e-6, Math.hypot(dx, dy, dz));
      tmpDir.set(dx / dLen, dy / dLen, dz / dLen);
      lookMat.lookAt(tmpOrigin, tmpDir, tmpUp);
      aimQuat.setFromRotationMatrix(lookMat);
      camera.quaternion.slerpQuaternions(f.aimStartQuat, aimQuat, easeAim);

      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      lookWorldKmOut[0] = camWorldKmOut[0] + fwd.x * dLen;
      lookWorldKmOut[1] = camWorldKmOut[1] + fwd.y * dLen;
      lookWorldKmOut[2] = camWorldKmOut[2] + fwd.z * dLen;

      updateParallaxStars(dt, camWorldKmOut, false, 0);
      spectralBus.uniforms.uWarpBeta.value = 0;
      updateTravelAudio(false, false, 0);

      if (at >= 1) {
        f.phase = "move";
        f.age = 0;
        prevCamWorldKm[0] = camWorldKmOut[0];
        prevCamWorldKm[1] = camWorldKmOut[1];
        prevCamWorldKm[2] = camWorldKmOut[2];
        hasPrevCam = true;
      }
      return {
        phase: "aim",
        anchorObj: f.startObj || f.destObj,
        handledOrientation: true,
        focusScaleDistKm: f.undockDistKm,
        destName: f.destObj.name,
        isInterstellar: f.isInterstellar,
        progress: (f.undockDuration + f.aimAge) / totalFlightDur,
        boosted: (f.timeBoost || 1.0) > 1.5,
        remText: formatDistanceKm(dLen),
        speedText: "Centering target",
        etaText: `${Math.ceil((totalFlightDur - f.undockDuration - f.aimAge) / (f.timeBoost || 1.0))}s`,
      };
    }

    // --- PHASE 4: SLOW CINEMATIC ECLIPSE -> SUN-LIMB -> TERMINATOR ORBITAL SWEEP ---
    if (f.phase === "orbit" && f.eclipseBasis) {
      f.orbitAge += dt * (f.timeBoost || 1.0);
      const ot = Math.min(1, f.orbitAge / Math.max(0.1, f.orbitDuration));
      const easeOrb = smooth5(ot);
      const eb = f.eclipseBasis;
      const liveFrame = computeLiveEclipseFrame(dp, eb.sideSign);

      // Slowly sweep from pre-eclipse (Sun glowing right beside limb) directly behind the planet
      // (planet eclipses Sun!) around the dark side onto the crisp half-lit terminator!
      const phi = THREE.MathUtils.lerp(eb.startPhi, eb.endPhi, easeOrb);
      const pitch = THREE.MathUtils.lerp(eb.startPitch, eb.endPitch, easeOrb);
      const r = THREE.MathUtils.lerp(eb.stagingR, f.destDistKm, easeOrb);

      const cosP = Math.cos(pitch);
      const ox = (liveFrame.antiSun.x * Math.cos(phi) + liveFrame.side.x * Math.sin(phi)) * cosP + liveFrame.orbUp.x * Math.sin(pitch);
      const oy = (liveFrame.antiSun.y * Math.cos(phi) + liveFrame.side.y * Math.sin(phi)) * cosP + liveFrame.orbUp.y * Math.sin(pitch);
      const oz = (liveFrame.antiSun.z * Math.cos(phi) + liveFrame.side.z * Math.sin(phi)) * cosP + liveFrame.orbUp.z * Math.sin(pitch);

      camWorldKmOut[0] = dp[0] + ox * r;
      camWorldKmOut[1] = dp[1] + oy * r;
      camWorldKmOut[2] = dp[2] + oz * r;
      lookWorldKmOut[0] = dp[0];
      lookWorldKmOut[1] = dp[1];
      lookWorldKmOut[2] = dp[2];

      spectralBus.uniforms.uWarpBeta.value = 0;
      camera.fov += (45 - camera.fov) * (1 - Math.exp(-dt * 6));
      camera.updateProjectionMatrix();
      updateTravelAudio(false, false, 0);

      const elapsedTotal = f.undockDuration + f.aimDuration + f.duration + f.orbitAge;
      const remSec = Math.max(0, (f.orbitDuration - f.orbitAge) / (f.timeBoost || 1.0));

      if (ot >= 1) {
        const arrivedObj = f.destObj;
        const arrivedPose = {
          yaw: Math.atan2(ox, oz),
          pitch: Math.asin(THREE.MathUtils.clamp(oy, -0.95, 0.95)),
          distKm: f.destDistKm,
        };
        activeFlight = null;
        camera.fov = 45;
        camera.updateProjectionMatrix();
        if (onArrive) onArrive(arrivedObj, arrivedPose);
        return null;
      }

      return {
        phase: "orbit",
        anchorObj: f.destObj,
        handledOrientation: false,
        focusScaleDistKm: r,
        roll: 0,
        destName: f.destObj.name,
        isInterstellar: false,
        progress: elapsedTotal / totalFlightDur,
        boosted: (f.timeBoost || 1.0) > 1.5,
        remText: formatDistanceKm(r),
        speedText: "Orbital reveal",
        etaText: `${Math.ceil(remSec)}s`,
      };
    }

    // --- PHASE 3: SYMMETRIC DUAL-LOG INTERPLANETARY CRUISE (ZERO LAUNCH JOLT, ZERO ARRIVAL SNAP!) ---
    f.age += dt * (f.timeBoost || 1.0);
    const t = Math.min(1, f.age / f.duration);
    f.progress = t;

    const pStartX = liveStartBase ? liveStartBase[0] + f.undockOffsetKm[0] : f.startWorldKm[0];
    const pStartY = liveStartBase ? liveStartBase[1] + f.undockOffsetKm[1] : f.startWorldKm[1];
    const pStartZ = liveStartBase ? liveStartBase[2] + f.undockOffsetKm[2] : f.startWorldKm[2];

    const eb = f.eclipseBasis;
    let stageDirX, stageDirY, stageDirZ, stageR, liveFrame = null;
    if (eb) {
      liveFrame = computeLiveEclipseFrame(dp, eb.sideSign);
      const cosP = Math.cos(eb.startPitch);
      stageDirX = (liveFrame.antiSun.x * Math.cos(eb.startPhi) + liveFrame.side.x * Math.sin(eb.startPhi)) * cosP + liveFrame.orbUp.x * Math.sin(eb.startPitch);
      stageDirY = (liveFrame.antiSun.y * Math.cos(eb.startPhi) + liveFrame.side.y * Math.sin(eb.startPhi)) * cosP + liveFrame.orbUp.y * Math.sin(eb.startPitch);
      stageDirZ = (liveFrame.antiSun.z * Math.cos(eb.startPhi) + liveFrame.side.z * Math.sin(eb.startPhi)) * cosP + liveFrame.orbUp.z * Math.sin(eb.startPitch);
      const sLen = Math.max(1e-6, Math.hypot(stageDirX, stageDirY, stageDirZ));
      stageDirX /= sLen; stageDirY /= sLen; stageDirZ /= sLen;
      stageR = eb.stagingR;
    } else {
      stageDirX = Math.cos(f.destPitch) * Math.sin(f.destYaw);
      stageDirY = Math.sin(f.destPitch);
      stageDirZ = Math.cos(f.destPitch) * Math.cos(f.destYaw);
      stageR = f.destDistKm;
    }
    const endWorldX = dp[0] + stageDirX * stageR;
    const endWorldY = dp[1] + stageDirY * stageR;
    const endWorldZ = dp[2] + stageDirZ * stageR;

    // Destination stays dead-center in frame seamlessly from Phase 2 ('aim') through arrival!
    lookWorldKmOut[0] = dp[0];
    lookWorldKmOut[1] = dp[1];
    lookWorldKmOut[2] = dp[2];

    const fromX = pStartX - dp[0];
    const fromY = pStartY - dp[1];
    const fromZ = pStartZ - dp[2];
    const startR = Math.hypot(fromX, fromY, fromZ);

    const u = smooth5(t);
    f.speedNorm = THREE.MathUtils.clamp((30.0 * t * t * (1.0 - t) * (1.0 - t)) / 1.875, 0, 1);

    let w = u;
    if (startR > stageR * 1.8) {
      // Constant perceptual-growth log-radius approach:
      // angular size of the approaching planet/star doubles steadily throughout the entire flight
      // so you watch it grow from bright star -> marble -> crisp globe -> horizon instead of popping in!
      const r = startR * Math.pow(stageR / Math.max(1e-4, startR), u);
      w = THREE.MathUtils.clamp((startR - r) / Math.max(1e-4, startR - stageR), 0, 1);

      const dirStart = new THREE.Vector3(fromX / startR, fromY / startR, fromZ / startR);
      const dirStage = new THREE.Vector3(stageDirX, stageDirY, stageDirZ);
      const prox = THREE.MathUtils.clamp((u - 0.55) / 0.45, 0, 1);
      const swingT = smooth5(prox);

      if (swingT > 1e-5) {
        const dot = THREE.MathUtils.clamp(dirStart.dot(dirStage), -1, 1);
        if (dot < -0.96 && liveFrame) {
          // Approaching straight from the Sun side: arc gracefully around the -side flank into startPhi!
          const qAxis = new THREE.Quaternion().setFromAxisAngle(liveFrame.orbUp, Math.PI * swingT * (eb.sideSign >= 0 ? -1 : 1));
          dirStart.applyQuaternion(qAxis).lerp(dirStage, swingT * swingT).normalize();
        } else {
          const qSwing = new THREE.Quaternion().setFromUnitVectors(dirStart, dirStage);
          dirStart.applyQuaternion(new THREE.Quaternion().slerp(qSwing, swingT));
        }
      }

      camWorldKmOut[0] = dp[0] + dirStart.x * r;
      camWorldKmOut[1] = dp[1] + dirStart.y * r;
      camWorldKmOut[2] = dp[2] + dirStart.z * r;
    } else {
      camWorldKmOut[0] = pStartX + (endWorldX - pStartX) * u;
      camWorldKmOut[1] = pStartY + (endWorldY - pStartY) * u;
      camWorldKmOut[2] = pStartZ + (endWorldZ - pStartZ) * u;
    }

    // Smooth floating-origin scale handoff: track nearest of departing object or arriving destination!
    const distToDest = v64Dist(camWorldKmOut, dp);
    const distToStart = f.startObj && f.startObj.posKm ? v64Dist(camWorldKmOut, f.startObj.posKm) : Infinity;
    const focusScaleDistKm = Math.max(1e-4, Math.min(distToDest, distToStart));
    const anchorObj = w < 0.5 && f.startObj && f.startObj.posKm ? f.startObj : f.destObj;

    const boostMult = f.timeBoost || 1.0;
    const boostNorm = Math.max(0, Math.min(1, (boostMult - 1.0) / 7.0));
    // Subtle alive velocity roll (< 0.5 deg) that settles cleanly to 0 at departure and arrival
    f.roll = Math.sin(t * Math.PI * 2.0) * 0.0085 * f.speedNorm * (1.0 + boostNorm * 0.5);

    if (f.isInterstellar) {
      const betaMax = THREE.MathUtils.clamp(0.32 + Math.log10(Math.max(1, f.distLy)) * 0.09, 0.32, 0.58);
      f.beta = Math.min(0.86, f.speedNorm * betaMax * (1.0 + boostNorm * 0.32));
      f.gamma = 1.0 / Math.sqrt(Math.max(0.05, 1.0 - f.beta * f.beta));

      const targetFov = 45 + f.speedNorm * 13.0 + boostNorm * 6.5 * f.speedNorm;
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 7.5));
      camera.updateProjectionMatrix();

      camera.getWorldDirection(spectralBus.uniforms.uWarpDir.value).normalize();
      spectralBus.uniforms.uWarpBeta.value = f.beta;

      updateParallaxStars(dt, camWorldKmOut, true, Math.max(0.18, f.speedNorm), true, boostMult);
      updateTravelAudio(true, true, t, boostMult, f.speedNorm);
    } else {
      f.beta = 0;
      f.gamma = 1;
      camera.getWorldDirection(spectralBus.uniforms.uWarpDir.value).normalize();
      spectralBus.uniforms.uWarpBeta.value = 0;
      updateParallaxStars(dt, camWorldKmOut, true, Math.max(0.12, f.speedNorm * 0.92), false, boostMult);
      const targetFov = 45 + f.speedNorm * 9.5 + boostNorm * 7.0 * f.speedNorm;
      if (Math.abs(camera.fov - targetFov) > 0.02) {
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 7.5));
        camera.updateProjectionMatrix();
      }
      updateTravelAudio(true, false, t, boostMult, f.speedNorm);
    }

    const remKm = v64Dist(camWorldKmOut, [endWorldX, endWorldY, endWorldZ]);
    const elapsedTotal = f.undockDuration + f.aimDuration + f.age;
    const remSec = Math.max(0, (totalFlightDur - elapsedTotal) / boostMult);
    const speedKmS = (f.tripDistKm / Math.max(0.5, f.duration)) * (0.04 + 2.2 * f.speedNorm) * boostMult;
    const speedText = speedKmS >= LY_KM * 0.5
      ? `${(speedKmS / LY_KM).toFixed(speedKmS / LY_KM >= 10 ? 0 : 1)} ly/s`
      : speedKmS >= C_KM_S * 0.1
        ? `${(speedKmS / C_KM_S).toFixed(speedKmS / C_KM_S >= 10 ? 0 : 1)} c`
        : `${Math.round(speedKmS).toLocaleString()} km/s`;
    const status = {
      phase: "move",
      anchorObj,
      handledOrientation: false,
      focusScaleDistKm,
      roll: f.roll,
      destName: f.destObj.name,
      isInterstellar: f.isInterstellar,
      progress: elapsedTotal / totalFlightDur,
      boosted: boostMult > 1.5,
      boostLabel: boostMult > 1.5 ? `${boostMult.toFixed(0)}×` : "Hold Space 8×",
      remText: formatDistanceKm(remKm),
      speedText,
      etaText: `${Math.ceil(remSec)}s`,
    };

    if (t >= 1) {
      holdBoostTarget = 1.0;
      toggleBoostMult = 1.0;
      if (f.eclipseBasis && f.orbitDuration > 0) {
        // Transition seamlessly into Phase 4: slow eclipse -> sun-limb -> terminator sweep!
        f.phase = "orbit";
        f.orbitAge = 0;
        spectralBus.uniforms.uWarpBeta.value = 0;
        updateParallaxStars(dt, camWorldKmOut, false, 0, false, 1.0);
        updateTravelAudio(false, false, 0);
        return status;
      }
      const arrivedObj = f.destObj;
      const arrivedPose = { yaw: f.destYaw, pitch: f.destPitch, distKm: f.destDistKm };
      activeFlight = null;
      parallaxStars.visible = false;
      speedVignette.visible = false;
      streamUniforms.uWarpStrength.value = 0;
      streamUniforms.uBoostNorm.value = 0;
      spectralBus.uniforms.uWarpBeta.value = 0;
      camera.fov = 45;
      camera.updateProjectionMatrix();
      updateTravelAudio(false, false, 0);
      if (onArrive) onArrive(arrivedObj, arrivedPose);
      return null;
    }

    return status;
  }

  // --- 4. SEARING WEBGL HDR OPTICAL GLARE & FUSION-REACTOR RADIANCE SHADER ---
  // Pure pitch-black vacuum outside the optical PSF; searing incandescent plasma white inside,
  // escalating aggressively from star-like blaze (2.4 AU) to unbearable blinding washout (>= 5x Earth sunlight).
  const glareUniforms = {
    uStarUv: { value: new THREE.Vector2(0.5, 0.5) },
    uAspect: { value: window.innerWidth / Math.max(1, window.innerHeight) },
    uDiskRadiusNdc: { value: 0.004 },
    uFluxNorm: { value: 0.0 },
    uCloseBoost: { value: 0.0 },
    uGlareStrength: { value: 0.0 },
    uStarColor: { value: new THREE.Color(1.0, 0.96, 0.88) },
    uTime: spectralBus.uniforms.uTime,
  };
  const glareQuadMat = new THREE.ShaderMaterial({
    uniforms: glareUniforms,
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
      uniform vec2 uStarUv;
      uniform float uAspect;
      uniform float uDiskRadiusNdc;
      uniform float uFluxNorm;
      uniform float uCloseBoost;
      uniform float uGlareStrength;
      uniform vec3 uStarColor;
      uniform float uTime;

      void main() {
        if (uGlareStrength < 0.002) discard;
        vec2 d = (vUv - uStarUv) * vec2(uAspect, 1.0);
        float r = length(d);
        float rDisk = max(0.0018, uDiskRadiusNdc);

        // 1. Searing incandescent core: piercing star-like pinpoint at multi-AU distances, blooming aggressively close in
        float coreR = max(rDisk * (1.06 + uCloseBoost * 1.9), 0.0014 + pow(uFluxNorm, 3.2) * 0.055);
        float core = (1.0 / (1.0 + pow(r / coreR, 2.85))) * (2.6 + pow(uFluxNorm, 1.75) * 24.0);

        // 2. Tight optical aureole: crisp, tiny real-space glare at 2+ AU (never a giant 200px blurry ball!)
        float haloR = 0.0032 + pow(uFluxNorm, 2.85) * 0.13 + uCloseBoost * 0.52;
        float aureole = pow(1.0 / (1.0 + (r * r) / (haloR * haloR)), 2.85)
                      * exp(-r / (haloR * 4.2 + 0.008))
                      * (0.28 + pow(uFluxNorm, 2.2) * 8.0);

        // 3. Living human-eye corneal ciliary needles + subtle radiant thermal shimmer
        float ang = atan(d.y, d.x);
        float irregular = 0.30 + 0.70 * pow(0.5 + 0.5 * sin(ang * 5.0 + 1.1) * cos(ang * 3.0 - 0.7), 1.5);
        float n1 = pow(0.5 + 0.5 * sin(ang * 43.0 + sin(ang * 9.0) * 1.9 + uTime * 0.14), 7.5);
        float n2 = pow(0.5 + 0.5 * sin(ang * 89.0 - cos(ang * 17.0) * 2.3 - uTime * 0.11), 9.5);
        float shimmer = 0.92 + 0.08 * sin(uTime * 7.0 + ang * 11.0);
        float needles = (n1 * 0.50 + n2 * 0.55) * irregular * shimmer;
        float rayR = 0.0055 + pow(uFluxNorm, 2.75) * 0.15 + uCloseBoost * 0.50;
        float rayEnv = pow(1.0 / (1.0 + pow(r / rayR, 2.2)), 2.2) * exp(-r / (rayR * 3.6 + 0.008));
        float ciliary = needles * rayEnv * (0.18 + pow(uFluxNorm, 1.9) * 1.80);

        // 4. Aggressive close-orbit blinding whiteout (staring at >= 5x Earth sunlight washes out vision!)
        float whiteout = pow(uCloseBoost, 1.45) * 14.0;

        float totalLum = (core + aureole * 0.92 + ciliary * 0.45 + whiteout) * uGlareStrength;
        totalLum *= smoothstep(0.00015, 0.0035, totalLum);
        if (totalLum <= 0.00001) discard;

        // Subtle corneal chromatic fringe ONLY around intense high-flux corona needles
        float fringe = exp(-pow((r - coreR * 3.2) / max(0.015, coreR * 2.4), 2.0)) * uFluxNorm * 0.16;
        vec3 chromaTint = uStarColor * vec3(1.0 + fringe, 1.0, 1.0 - fringe * 0.6);

        float whiteMix = clamp(totalLum / (0.45 + totalLum), 0.0, 1.0);
        vec3 col = mix(chromaTint * 1.25, vec3(1.0, 0.997, 0.990), pow(whiteMix, 0.65)) * totalLum;

        // ACES filmic rolloff -> dazzling pure white highlights melting smoothly to 0/255 vacuum
        col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
        col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
        col = max(vec3(0.0), (col - 0.008) / 0.992);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });
  const glareQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glareQuadMat);
  glareQuad.frustumCulled = false;
  glareQuad.renderOrder = 999;
  glareQuad.visible = false;
  camera.add(glareQuad);

  let smoothedGlare = 0;
  let lastGlareState = { intensity: 0, fluxEarth: 0, starName: "", isBlinding: false };
  const projStarVec = new THREE.Vector3();
  const camFwdVec = new THREE.Vector3();

  function starBandLuminosity(s, uVis, uIR, uHa, uEUV) {
    const rSolar = (s.radiusKm || 695700) / 695700.0;
    const tempK = s.tempK || s.cfg?.tempK || 5778;
    const tVis = Math.max(2400, Math.min(18000, tempK));
    const visL = rSolar * rSolar * Math.pow(tVis / 5778.0, 3.6);
    // Real spectral scaling:
    // - Infrared: cool M/K stars & red supergiants blaze fiercely relative to optical; Sun still ~0.7x optical flux
    const irMult = THREE.MathUtils.clamp(Math.pow(5778.0 / Math.max(2200, tempK), 1.45) * 0.72, 0.25, 4.5);
    // - H-alpha (656 nm): strong chromospheric & continuum emission (~0.6x optical)
    const haMult = 0.62;
    // - UV / X-Ray: hot O/B stars blaze dramatically brighter; G/M stars still radiate intense coronal X-ray/EUV glare
    const uvMult = THREE.MathUtils.clamp(Math.pow(tempK / 5778.0, 2.3) * 0.45, 0.22, 8.0);
    const totalMult = uVis * 1.0 + uIR * irMult + uHa * haMult + uEUV * uvMult;
    return visL * Math.max(0.05, totalMult);
  }

  function updateStarGlare(dt, brightStars, occluders, anchorPosKm, camOffsetKm, kmPerUnit) {
    const statusEl = document.getElementById("glare-pill");
    const labelEl = document.getElementById("glare-pill-label");

    const u = spectralBus.uniforms;
    const uVis = u.uSpecVisible.value;
    const uIR = u.uSpecIR.value;
    const uHa = u.uSpecHalpha.value;
    const uEUV = u.uSpecEUV.value;
    const occulter = u.uOcculter ? u.uOcculter.value : 0.0; // Physical Coronagraph Occulter blocks central star glare!
    const sensEv = u.uSensitivityEv ? u.uSensitivityEv.value : 0.0;

    // Unified sensitivity drives glare consistently across ALL wavelength bands:
    //   ev = 0  -> 1.0x (human eye)
    //   ev > 0  -> sensor overexposes EVEN HARDER (glare & whiteout amplify dramatically!)
    //   ev < 0  -> ND attenuation smoothly reduces flux down to 10^-5 at -5 EV so surface resolves
    const evFluxMult = sensEv >= 0 ? Math.pow(3.2, sensEv) : Math.pow(10.0, sensEv * 0.92);
    const occPass = spectralBus.getOcculter && spectralBus.getOcculter() ? 0.0 : Math.max(0.0, 1.0 - occulter * 4.0);
    const filterPass = occPass * Math.max(0.0, 1.0 - Math.max(0, (-sensEv - 3.6) / 1.4));

    const camWorldX = anchorPosKm[0] + camOffsetKm[0];
    const camWorldY = anchorPosKm[1] + camOffsetKm[1];
    const camWorldZ = anchorPosKm[2] + camOffsetKm[2];
    camFwdVec.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

    let bestStar = null;
    let bestFlux = 0;
    let bestRawFlux = 0;
    let bestViewDot = 0;
    let bestDistKm = Infinity;
    let bestScore = 0;
    let maxAnyFlux = 0;

    for (let i = 0; i < brightStars.length; i++) {
      const s = brightStars[i];
      if (!s || !s.posKm || !s.radiusKm) continue;
      const dx = s.posKm[0] - camWorldX;
      const dy = s.posKm[1] - camWorldY;
      const dz = s.posKm[2] - camWorldZ;
      const dKm = Math.hypot(dx, dy, dz);
      if (dKm < 1) continue;
      const dAu = dKm / AU_KM;
      const rawLum = starBandLuminosity(s, uVis, uIR, uHa, uEUV);
      const rawFlux = rawLum / Math.max(1e-12, dAu * dAu);
      const effFlux = rawFlux * evFluxMult;
      if (rawFlux > maxAnyFlux) maxAnyFlux = rawFlux;
      if (effFlux < 0.0004) continue;

      const viewDot = (dx * camFwdVec.x + dy * camFwdVec.y + dz * camFwdVec.z) / dKm;
      if (viewDot < 0.08) continue;

      const score = effFlux * Math.pow(viewDot, 1.5);
      if (score > bestScore) {
        bestScore = score;
        bestStar = s;
        bestFlux = effFlux;
        bestRawFlux = rawFlux;
        bestViewDot = viewDot;
        bestDistKm = dKm;
      }
    }

    // Subtle physical sub-bass solar plasma rumble whenever physically near a roaring fusion reactor
    updateStarRumble(maxAnyFlux);

    if (filterPass < 0.005 || !bestStar) {
      smoothedGlare *= Math.exp(-dt * 12);
      glareQuad.visible = false;
      glareUniforms.uGlareStrength.value = 0;
      document.body.classList.remove("glare-bright");
      if (statusEl) { statusEl.style.opacity = "0"; statusEl.style.pointerEvents = "none"; }
      lastGlareState = { intensity: 0, fluxEarth: bestRawFlux, starName: bestStar?.name || "", isBlinding: false };
      return lastGlareState;
    }

    projectToRender(bestStar.posKm, anchorPosKm, camOffsetKm, kmPerUnit, projStarVec);
    projStarVec.project(camera);

    const logF = Math.log10(Math.max(1e-4, bestFlux));
    const fluxNorm = THREE.MathUtils.clamp((logF + 3.4) / 5.2, 0, 1);

    const angRad = bestStar.radiusKm / Math.max(1, bestDistKm);
    const diskRadiusNdc = angRad / (2.0 * Math.tan((camera.fov * Math.PI) / 360));
    // Intense blinding saturation scales directly with effective (sensitivity-adjusted) flux!
    const fluxClose = THREE.MathUtils.smoothstep(logF, 0.72, 2.25);
    const angClose = THREE.MathUtils.smoothstep(angRad * Math.pow(1.45, Math.max(-3, sensEv)), 0.018, 0.095);
    const closeOrbBoost = Math.max(fluxClose, angClose);

    // Real planetary/lunar eclipse occlusion
    let eclipseVis = 1.0;
    if (occluders && occluders.length) {
      const sDirX = (bestStar.posKm[0] - camWorldX) / bestDistKm;
      const sDirY = (bestStar.posKm[1] - camWorldY) / bestDistKm;
      const sDirZ = (bestStar.posKm[2] - camWorldZ) / bestDistKm;
      for (let i = 0; i < occluders.length; i++) {
        const occ = occluders[i];
        if (!occ || !occ.posKm || !occ.radiusKm) continue;
        const ox = occ.posKm[0] - camWorldX;
        const oy = occ.posKm[1] - camWorldY;
        const oz = occ.posKm[2] - camWorldZ;
        const dOcc = Math.hypot(ox, oy, oz);
        if (dOcc <= occ.radiusKm || dOcc >= bestDistKm) continue;
        const dot = (ox * sDirX + oy * sDirY + oz * sDirZ) / dOcc;
        if (dot <= 0) continue;
        const angSep = Math.acos(THREE.MathUtils.clamp(dot, -1, 1));
        const occAngR = Math.asin(Math.min(1, occ.radiusKm / dOcc));
        if (angSep < occAngR + angRad) {
          const vis = THREE.MathUtils.smoothstep(angSep, occAngR - angRad * 0.5, occAngR + angRad * 1.1);
          eclipseVis = Math.min(eclipseVis, vis);
        }
      }
    }

    const coneEdge = THREE.MathUtils.lerp(0.68, 0.10, Math.max(closeOrbBoost, THREE.MathUtils.clamp((logF - 0.3) / 1.8, 0, 1)));
    const viewAtten = THREE.MathUtils.smoothstep(bestViewDot, coneEdge, Math.min(0.98, coneEdge + 0.34));

    const illus = spectralBus.uniforms.uIllustrated ? spectralBus.uniforms.uIllustrated.value : 0.0;
    const targetIntensity = Math.min(1.0, Math.max(fluxNorm, closeOrbBoost)) * viewAtten * filterPass * eclipseVis * (1.0 - illus);
    smoothedGlare += (targetIntensity - smoothedGlare) * (1 - Math.exp(-dt * 14));
    const effOp = smoothedGlare;

    if (effOp > 0.008 && projStarVec.z >= -1 && projStarVec.z <= 1) {
      // Glare color matches active electromagnetic band!
      const tintRgb = parseHexRgb(bestStar.colorCss || bestStar.cfg?.colorCss || "#fff5dc");
      const rVis = tintRgb[0] / 255, gVis = tintRgb[1] / 255, bVis = tintRgb[2] / 255;
      const gR = rVis * uVis + 1.0 * uIR + 1.0 * uHa + 0.42 * uEUV;
      const gG = gVis * uVis + 0.58 * uIR + 0.22 * uHa + 0.76 * uEUV;
      const gB = bVis * uVis + 0.18 * uIR + 0.14 * uHa + 1.0 * uEUV;
      const gMax = Math.max(0.01, gR, gG, gB);

      glareUniforms.uStarUv.value.set(projStarVec.x * 0.5 + 0.5, projStarVec.y * 0.5 + 0.5);
      glareUniforms.uAspect.value = window.innerWidth / Math.max(1, window.innerHeight);
      glareUniforms.uDiskRadiusNdc.value = diskRadiusNdc;
      glareUniforms.uFluxNorm.value = fluxNorm;
      glareUniforms.uCloseBoost.value = closeOrbBoost * viewAtten * eclipseVis * filterPass * (1.0 - illus);
      glareUniforms.uGlareStrength.value = effOp;
      glareUniforms.uStarColor.value.setRGB(gR / gMax, gG / gMax, gB / gMax);
      glareQuad.visible = true;

      const whiteoutLevel = closeOrbBoost * viewAtten * eclipseVis * filterPass;
      if (whiteoutLevel > 0.44) document.body.classList.add("glare-bright");
      else if (whiteoutLevel < 0.28) document.body.classList.remove("glare-bright");

      const isBlinding = effOp > 0.58 && (bestFlux >= 0.75 || closeOrbBoost > 0.12);
      const nd5Btn = document.getElementById("btn-nd5");
      if (nd5Btn) nd5Btn.classList.toggle("glare-hint", isBlinding);
      if (statusEl && labelEl) {
        statusEl.style.opacity = "0";
        statusEl.style.pointerEvents = "none";
      }

      lastGlareState = {
        intensity: effOp,
        fluxEarth: bestRawFlux,
        starName: bestStar.name || bestStar.cfg?.name || "Star",
        isBlinding,
      };
      return lastGlareState;
    }

    glareQuad.visible = false;
    glareUniforms.uGlareStrength.value = 0;
    document.body.classList.remove("glare-bright");
    const nd5BtnClear = document.getElementById("btn-nd5");
    if (nd5BtnClear) nd5BtnClear.classList.remove("glare-hint");
    if (statusEl) { statusEl.style.opacity = "0"; statusEl.style.pointerEvents = "none"; }
    lastGlareState = { intensity: 0, fluxEarth: 0, starName: "", isBlinding: false };
    return lastGlareState;
  }

  // --- 5. PHYSICAL CAMERA AUTO-EXPOSURE (CONSISTENT WITH MANUAL EV SENSITIVITY) ---
  let autoExposureEnabled = true;
  let currentExposure = 1.0;

  function updateExposure(dt, activeTarget, camDistKm, isInFlight) {
    const sensEv = spectralBus.getSensitivity ? spectralBus.getSensitivity() : 0.0;
    // Base sensor exposure tracks user's unified EV slider; auto-exposure modulates around it when enabled.
    let targetExp = Math.pow(2.0, sensEv * 0.45);
    if (autoExposureEnabled && Math.abs(sensEv) < 3.5 && !isInFlight && activeTarget) {
      const rKm = Math.max(1e-4, activeTarget.radiusKm || 1);
      const ratio = camDistKm / rKm;
      if (activeTarget.isStar) {
        targetExp *= THREE.MathUtils.clamp((ratio - 3.5) / 18.0, 0.14, 1.0);
      } else if (activeTarget.isSpacecraft) {
        const helioAu = Math.max(0.05, Math.hypot(activeTarget.posKm[0], activeTarget.posKm[1], activeTarget.posKm[2]) / AU_KM);
        const sunBrightness = Math.min(1.0, 1.0 / (helioAu * helioAu));
        const closeFactor = 1.0 - THREE.MathUtils.clamp((ratio - 3.0) / 14.0, 0, 1);
        targetExp *= THREE.MathUtils.lerp(1.0, 0.25, closeFactor * sunBrightness);
      } else if (!activeTarget.isDso) {
        const helioAu = Math.max(0.3, Math.hypot(activeTarget.posKm[0], activeTarget.posKm[1], activeTarget.posKm[2]) / AU_KM);
        const albedoBoost = Math.min(1.0, (activeTarget.cfg?.albedo || 0.3) * 2.5 / Math.sqrt(helioAu));
        const closeFactor = 1.0 - THREE.MathUtils.clamp((ratio - 2.6) / 12.0, 0, 1);
        targetExp *= THREE.MathUtils.lerp(1.0, Math.max(0.14, 1.0 - albedoBoost * 0.85), closeFactor);
      }
    }
    currentExposure += (targetExp - currentExposure) * (1 - Math.exp(-dt * 4.5));
    spectralBus.uniforms.uExposure.value = currentExposure;
    return currentExposure;
  }

  return {
    startFlight,
    cancelFlight,
    skipFlight,
    boostFlight,
    setBoostHold,
    stepFlight,
    isFlying: () => Boolean(activeFlight),
    getFlight: () => activeFlight,
    updateStarGlare,
    getGlareState: () => lastGlareState,
    updateExposure,
    setAutoExposure: (v) => { autoExposureEnabled = Boolean(v); },
    getAutoExposure: () => autoExposureEnabled,
    setSoundEnabled,
    getSoundEnabled: () => soundEnabled,
    setAudioVolume,
    updateSpaceWeatherAudio,
    triggerSolarRadioBurst,
  };
}
