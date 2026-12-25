// Solar System 3D Master Astrophotography & Spaceflight Engine
// Implements:
// 1. True Astronomical Distance Scaling (Proportional AU distances from Mercury to Neptune & Kuiper Belt)
// 2. True Astronomical Object Size Scaling (Proportional planetary radii: Jupiter 10.97×, Saturn 9.14×, Uranus 3.98×, Earth 1.0×, etc.)
// 3. Dual Scale Engine: Instant seamless toggles for Distance Scale and Object Size Scale
// 4. Incandescent Sun with source-centered glare
// 5. Deep-Space Astrophotography (24k Milky Way galactic band + 16k sub-pixel stars + named stars warp)
// 6. Dedicated Geological Dissection Laboratory Mode (isolates planet with studio lighting, museum-quality 3D cutaway & strata)
// 7. Debris Belts: Main Asteroid Belt (2.2 - 3.2 AU), Jupiter Trojans (L4/L5), Kuiper Belt (30 - 50 AU)
// 8. Small Bodies: 6 Iconic Comets (Halley, Hale-Bopp, Encke, 67P, Swift-Tuttle, NEOWISE) + 9 Named Asteroids, Centaur & KBO
// 9. Minimalist Spaceflight HUD with screen-space proximity targeting + floating flight dock

(function () {
  "use strict";

  window.bkSetupCalled = true;

  function loadThree(callback) {
    if (typeof window.THREE !== "undefined") {
      callback();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
    script.onload = () => callback();
    script.onerror = () => console.error("Failed to load Three.js");
    document.head.appendChild(script);
  }

  loadThree(initDeepSpaceSolarSystem);

  function initDeepSpaceSolarSystem() {
    const THREE = window.THREE;

    // --- 1. DREAMY C-MAJOR SPACE SOUNDTRACK (VELVETY SINE PAD + SOFT ACOUSTIC HARP) & TRAVEL SFX ---
    let soundEnabled = true, audioVolume = 0.72, audioCtx = null, masterGain = null, musicGain = null, reverbNode = null;
    let musicStarted = false, chordTimer = null, chordStep = 0;
    let windLeft = null, windRight = null;
    let rushGain = null, rushFilterL = null, rushFilterR = null;
    let travelToneGain = null, travelToneOscA = null, travelToneOscB = null, travelToneFilter = null;
    let activeTravelSpan = 0;

    // Warm, universally soothing C-major / A-minor film-score progression (sample-accurate scheduling)
    const BAR_SEC = 11.2;
    const PROGRESSION = [
      { bass: 87.31, pad: [174.61, 220.00, 261.63, 329.63], notes: [[0.8, 392.00, 0.06], [4.1, 329.63, 0.05], [7.6, 261.63, 0.045]] }, // Fmaj7
      { bass: 65.41, pad: [196.00, 246.94, 293.66, 329.63], notes: [[1.2, 392.00, 0.055], [5.8, 493.88, 0.042]] },                          // Cmaj9
      { bass: 110.00, pad: [164.81, 196.00, 246.94, 261.63], notes: [[0.9, 329.63, 0.055], [4.6, 293.66, 0.048], [8.2, 261.63, 0.042]] }, // Am9
      { bass: 98.00, pad: [146.83, 196.00, 246.94, 329.63], notes: [[1.4, 293.66, 0.052], [6.4, 329.63, 0.045]] },                          // G6
    ];

    // Smooth, warm 3.8s studio hall impulse response (silky tail, zero metallic ring or mud)
    function createSpaceReverb(ctx) {
      const len = Math.floor(ctx.sampleRate * 3.8);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let lp1 = 0, lp2 = 0;
        for (let i = 0; i < len; i++) {
          const t = i / len;
          const env = Math.min(1, i / (ctx.sampleRate * 0.05)) * Math.pow(1 - t, 2.8);
          const w = Math.random() * 2 - 1;
          lp1 = lp1 * 0.74 + w * 0.26;
          lp2 = lp2 * 0.62 + lp1 * 0.38;
          d[i] = lp2 * env * 0.80;
        }
      }
      const conv = ctx.createConvolver();
      conv.buffer = buf;
      return conv;
    }

    // Ultra-dark smoothed Brownian air loop (deep calm space, zero static hiss)
    function createDeepAirBuffer(ctx, seconds = 8) {
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let v = 0, s = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          v = (v + 0.015 * w) / 1.015;
          s = s * 0.92 + v * 0.08;
          d[i] = s * 1.35;
        }
        const fade = Math.floor(ctx.sampleRate * 0.5);
        for (let i = 0; i < fade; i++) {
          const a = i / fade;
          d[i] = d[i] * a + d[len - fade + i] * (1 - a);
        }
      }
      return buf;
    }

    function masterTargetLevel() {
      return soundEnabled ? 0.60 * audioVolume : 0;
    }

    function ensureAudio() {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return null;
      if (!audioCtx) {
        audioCtx = new Audio();
        masterGain = audioCtx.createGain();
        masterGain.gain.value = masterTargetLevel();
        masterGain.connect(audioCtx.destination);

        const masterLP = audioCtx.createBiquadFilter();
        masterLP.type = 'lowpass';
        masterLP.frequency.value = 3000;
        masterLP.Q.value = 0.2;
        masterLP.connect(masterGain);

        reverbNode = createSpaceReverb(audioCtx);
        const revGain = audioCtx.createGain();
        revGain.gain.value = 0.46;
        reverbNode.connect(revGain);
        revGain.connect(masterLP);

        musicGain = audioCtx.createGain();
        musicGain.gain.value = 0.0;
        musicGain.connect(masterLP);
        const musicRev = audioCtx.createGain();
        musicRev.gain.value = 0.62;
        musicGain.connect(musicRev);
        musicRev.connect(reverbNode);

        // Dark velvet air layer used during flight
        const airBuf = createDeepAirBuffer(audioCtx, 8);
        const airSrc = audioCtx.createBufferSource();
        airSrc.buffer = airBuf;
        airSrc.loop = true;
        const splitter = audioCtx.createChannelSplitter(2);
        const merger = audioCtx.createChannelMerger(2);
        rushFilterL = audioCtx.createBiquadFilter();
        rushFilterR = audioCtx.createBiquadFilter();
        rushFilterL.type = 'lowpass';
        rushFilterR.type = 'lowpass';
        rushFilterL.frequency.value = 130;
        rushFilterR.frequency.value = 145;
        rushFilterL.Q.value = 0.3;
        rushFilterR.Q.value = 0.3;
        rushGain = audioCtx.createGain();
        rushGain.gain.value = 0.0;
        airSrc.connect(splitter);
        splitter.connect(rushFilterL, 0);
        splitter.connect(rushFilterR, 1);
        rushFilterL.connect(merger, 0, 0);
        rushFilterR.connect(merger, 0, 1);
        merger.connect(rushGain);
        rushGain.connect(masterLP);
        rushGain.connect(reverbNode);
        airSrc.start();

        // Pure warm low C2 / G2 fifth locked harmonically to C major for interstellar flights
        travelToneFilter = audioCtx.createBiquadFilter();
        travelToneFilter.type = 'lowpass';
        travelToneFilter.frequency.value = 175;
        travelToneFilter.Q.value = 0.3;
        travelToneGain = audioCtx.createGain();
        travelToneGain.gain.value = 0.0;
        travelToneOscA = audioCtx.createOscillator();
        travelToneOscB = audioCtx.createOscillator();
        travelToneOscA.type = 'sine';
        travelToneOscB.type = 'sine';
        travelToneOscA.frequency.value = 65.41; // C2
        travelToneOscB.frequency.value = 98.00; // G2
        travelToneOscA.connect(travelToneFilter);
        travelToneOscB.connect(travelToneFilter);
        travelToneFilter.connect(travelToneGain);
        travelToneGain.connect(reverbNode);
        travelToneGain.connect(masterLP);
        travelToneOscA.start();
        travelToneOscB.start();

        // Soft low cosmic room tone
        const roomSrc = audioCtx.createBufferSource();
        roomSrc.buffer = createDeepAirBuffer(audioCtx, 8);
        roomSrc.loop = true;
        windLeft = audioCtx.createBiquadFilter();
        windRight = audioCtx.createBiquadFilter();
        windLeft.type = 'lowpass';
        windRight.type = 'lowpass';
        windLeft.frequency.value = 95;
        windRight.frequency.value = 105;
        const bSplit = audioCtx.createChannelSplitter(2);
        const bMerge = audioCtx.createChannelMerger(2);
        const roomGain = audioCtx.createGain();
        roomGain.gain.value = 0.020;
        roomSrc.connect(bSplit);
        bSplit.connect(windLeft, 0);
        bSplit.connect(windRight, 1);
        windLeft.connect(bMerge, 0, 0);
        windRight.connect(bMerge, 0, 1);
        bMerge.connect(roomGain);
        roomGain.connect(masterLP);
        roomSrc.start();
      }
      if (audioCtx.state === 'suspended' && soundEnabled) audioCtx.resume().catch(() => {});
      if (!musicStarted && soundEnabled) startAmbientMusic();
      return audioCtx;
    }

    // Velvety pure sine-pair string/organ pad (zero hollow triangle buzz, warm drifting chorus)
    function playChordBar(chord, startAt) {
      if (!audioCtx || !musicGain) return;
      const dur = BAR_SEC + 4.4;

      const bus = audioCtx.createGain();
      bus.gain.setValueAtTime(0.0001, startAt);
      bus.gain.linearRampToValueAtTime(0.115, startAt + 3.0);
      bus.gain.setValueAtTime(0.095, startAt + BAR_SEC * 0.72);
      bus.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
      bus.connect(musicGain);

      // Gentle breathing low bass root (pure sine + subtle octave warmth)
      const bassOsc = audioCtx.createOscillator();
      bassOsc.type = 'sine';
      bassOsc.frequency.value = chord.bass;
      const bassG = audioCtx.createGain();
      bassG.gain.value = 0.34;
      bassOsc.connect(bassG);
      bassG.connect(bus);
      bassOsc.start(startAt);
      bassOsc.stop(startAt + dur + 0.3);

      // Pure soft sine voices with gentle micro-detune stereo width (feels like glass strings/choir)
      chord.pad.forEach((freq, idx) => {
        const vBus = audioCtx.createGain();
        vBus.gain.value = 0.145;
        if (audioCtx.createStereoPanner) {
          const pan = audioCtx.createStereoPanner();
          pan.pan.value = (idx / Math.max(1, chord.pad.length - 1) - 0.5) * 0.78;
          vBus.connect(pan);
          pan.connect(bus);
        } else {
          vBus.connect(bus);
        }
        [-3.2, 3.2].forEach((det) => {
          const o = audioCtx.createOscillator();
          o.type = 'sine';
          o.frequency.value = freq;
          o.detune.value = det;
          o.connect(vBus);
          o.start(startAt);
          o.stop(startAt + dur + 0.3);
        });
        // Delicate shimmer overtone fading gently underneath
        const ov = audioCtx.createOscillator();
        ov.type = 'sine';
        ov.frequency.value = freq * 2;
        const ovG = audioCtx.createGain();
        ovG.gain.value = 0.032;
        ov.connect(ovG);
        ovG.connect(vBus);
        ov.start(startAt);
        ov.stop(startAt + dur + 0.3);
      });
    }

    // Soft acoustic-like plucked harp/piano note: upper harmonic decays fast, warm fundamental sings
    function playPluckNote(freq, startAt, panVal = 0, vel = 0.055) {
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

      // Fundamental singing body (smooth warm decay)
      const o1 = audioCtx.createOscillator();
      o1.type = 'sine';
      o1.frequency.value = freq;
      const g1 = audioCtx.createGain();
      g1.gain.setValueAtTime(0.0001, startAt);
      g1.gain.linearRampToValueAtTime(vel, startAt + 0.035);
      g1.gain.exponentialRampToValueAtTime(vel * 0.35, startAt + 0.9);
      g1.gain.exponentialRampToValueAtTime(0.0001, startAt + 4.8);
      o1.connect(g1); g1.connect(out);
      o1.start(startAt); o1.stop(startAt + 5.0);

      // Gentle 2nd harmonic pluck (dies out quickly like a real felt hammer or nylon string)
      const o2 = audioCtx.createOscillator();
      o2.type = 'sine';
      o2.frequency.value = freq * 2;
      const g2 = audioCtx.createGain();
      g2.gain.setValueAtTime(0.0001, startAt);
      g2.gain.linearRampToValueAtTime(vel * 0.32, startAt + 0.015);
      g2.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.65);
      o2.connect(g2); g2.connect(out);
      o2.start(startAt); o2.stop(startAt + 0.8);
    }

    function startAmbientMusic() {
      if (musicStarted || !audioCtx) return;
      musicStarted = true;
      const now = audioCtx.currentTime;
      musicGain.gain.cancelScheduledValues(now);
      musicGain.gain.setTargetAtTime(1.0, now, 1.8);

      const scheduleBar = () => {
        if (soundEnabled && audioCtx && audioCtx.state === 'running') {
          const t0 = audioCtx.currentTime + 0.05;
          const chord = PROGRESSION[chordStep % PROGRESSION.length];
          playChordBar(chord, t0);
          chord.notes.forEach(([off, freq, vel], idx) => {
            playPluckNote(freq, t0 + off, (idx - 1) * 0.24, vel);
          });
        }
        chordStep++;
        chordTimer = setTimeout(scheduleBar, BAR_SEC * 1000);
      };
      scheduleBar();
    }

    function setSoundEnabled(next) {
      soundEnabled = Boolean(next);
      if (soundEnabled) ensureAudio();
      if (masterGain && audioCtx) {
        masterGain.gain.setTargetAtTime(masterTargetLevel(), audioCtx.currentTime, 0.35);
      }
    }

    function setAudioVolume(v) {
      audioVolume = Math.max(0, Math.min(1, v));
      if (masterGain && audioCtx && soundEnabled) {
        masterGain.gain.setTargetAtTime(masterTargetLevel(), audioCtx.currentTime, 0.08);
      }
    }

    // Balanced, vivid travel bed: velvety air glide for planets; spacious air + warm low fifth for stars.
    function setTravelAudio(active, progress, distance = 0, isStarTrip = false) {
      if (!audioCtx || !rushGain || !rushFilterL || !rushFilterR || !soundEnabled) return;
      const now = audioCtx.currentTime;
      if (active) {
        const distFactor = Math.min(1, Math.log1p(Math.max(distance, activeTravelSpan) / 220) / 8.5);
        const swell = Math.sin(Math.max(0, Math.min(1, progress)) * Math.PI);
        if (isStarTrip) {
          const env = Math.pow(swell, 1.05);
          rushGain.gain.setTargetAtTime((0.068 + distFactor * 0.075) * env, now, 0.28);
          rushFilterL.frequency.setTargetAtTime(165 + 320 * env, now, 0.30);
          rushFilterR.frequency.setTargetAtTime(180 + 340 * env, now, 0.30);
          if (travelToneGain && travelToneFilter) {
            travelToneGain.gain.setTargetAtTime((0.052 + distFactor * 0.055) * env, now, 0.34);
            travelToneFilter.frequency.setTargetAtTime(165 + 240 * env, now, 0.36);
          }
        } else {
          const env = Math.pow(swell, 1.25);
          rushGain.gain.setTargetAtTime((0.030 + distFactor * 0.038) * env, now, 0.35);
          rushFilterL.frequency.setTargetAtTime(145 + 185 * env, now, 0.36);
          rushFilterR.frequency.setTargetAtTime(155 + 195 * env, now, 0.36);
          if (travelToneGain) travelToneGain.gain.setTargetAtTime(0.0, now, 0.42);
        }
      } else {
        rushGain.gain.setTargetAtTime(0.0, now, 0.55);
        rushFilterL.frequency.setTargetAtTime(110, now, 0.55);
        rushFilterR.frequency.setTargetAtTime(120, now, 0.55);
        if (travelToneGain) travelToneGain.gain.setTargetAtTime(0.0, now, 0.65);
      }
    }

    function updateSpacePresence(distToSun) {
      if (!audioCtx || !windLeft || !windRight || !soundEnabled) return;
      const now = audioCtx.currentTime;
      const prox = Math.max(0, Math.min(1, 1 - Math.log1p(Math.max(0, distToSun) / 80) / 6.5));
      windLeft.frequency.setTargetAtTime(85 + prox * 65 + Math.sin(now * 0.11) * 10, now, 0.6);
      windRight.frequency.setTargetAtTime(92 + prox * 70 + Math.cos(now * 0.09) * 12, now, 0.6);
    }

    function playTone() {}
    function playArrivalSound() {}
    function playWarpSound() { ensureAudio(); }
    function playLabSound() {}

    window.addEventListener('pointerdown', ensureAudio, { once: true });
    window.addEventListener('keydown', ensureAudio, { once: true });

    // --- 2. RENDERER, CANVAS & SCENE ---
    const canvas = document.getElementById("c");
    const renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      alpha: false,
      logarithmicDepthBuffer: true,
      powerPreference: "high-performance"
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x010206);

    const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.0001, 2000000);
    camera.position.set(0, 520 * Math.sin(0.44), 520 * Math.cos(0.44));

    // Texture Loaders
    const TEXTURE_LOCAL = "assets/textures/";
    const TEXTURE_CDN = "https://cdn.jsdelivr.net/gh/sanderblue/solar-system-threejs@gh-pages/src/assets/textures/";
    const textureLoader = new THREE.TextureLoader();
    textureLoader.setCrossOrigin("anonymous");

    function createFallbackMilkyWay() {
      const c = document.createElement("canvas");
      c.width = 1024; c.height = 512;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#010206";
      ctx.fillRect(0, 0, 1024, 512);
      const band = ctx.createLinearGradient(0, 150, 0, 362);
      band.addColorStop(0, "rgba(10,16,32,0)");
      band.addColorStop(0.42, "rgba(82,78,96,0.34)");
      band.addColorStop(0.5, "rgba(182,158,132,0.52)");
      band.addColorStop(0.58, "rgba(72,76,96,0.32)");
      band.addColorStop(1, "rgba(10,16,32,0)");
      ctx.fillStyle = band;
      ctx.fillRect(0, 150, 1024, 212);
      const bulge = ctx.createRadialGradient(512, 256, 4, 512, 256, 170);
      bulge.addColorStop(0, "rgba(255,228,186,0.62)");
      bulge.addColorStop(0.45, "rgba(145,112,88,0.25)");
      bulge.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = bulge;
      ctx.fillRect(0, 0, 1024, 512);
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    }

    const textureCache = new Map();
    function loadTexture(name) {
      if (textureCache.has(name)) return textureCache.get(name);
      const texture = textureLoader.load(
        TEXTURE_LOCAL + name,
        undefined,
        undefined,
        () => {
          if (name === "milky-way.jpg") {
            const fb = createFallbackMilkyWay();
            texture.image = fb.image;
            texture.needsUpdate = true;
            return;
          }
          textureLoader.load(TEXTURE_CDN + name, (fallback) => {
            texture.image = fallback.image;
            texture.needsUpdate = true;
            fallback.dispose();
          });
        }
      );
      // Surface photographs are color data, not linear light. Keep the same
      // interpretation when an asynchronous CDN fallback replaces the image.
      texture.encoding = THREE.sRGBEncoding;
      texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      textureCache.set(name, texture);
      return texture;
    }

    // Soft Gaussian particle for ethereal comet & dust
    function createSoftParticleTexture() {
      const c = document.createElement("canvas");
      c.width = 64; c.height = 64;
      const ctx = c.getContext("2d");
      const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, "rgba(255,255,255,1.0)");
      grad.addColorStop(0.3, "rgba(255,255,255,0.7)");
      grad.addColorStop(0.65, "rgba(255,255,255,0.18)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    }

    // Parse CSS hex, rgb(), or rgba() keeping chromatic RGB even when alpha is 0.
    function parseCssRgb(css) {
      const m = String(css || "").match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
      if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
      const h = String(css || "").replace("#", "").trim();
      if (h.length === 3) return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
      if (h.length >= 6) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
      return [255, 255, 255];
    }

    // Smooth inverse-square optical PSF glow (no flat plateau or artificial bullseye ring).
    function createGlowTexture(innerColor, outerColor) {
      const size = 256;
      const c = document.createElement("canvas");
      c.width = size; c.height = size;
      const ctx = c.getContext("2d");
      const img = ctx.createImageData(size, size);
      const data = img.data;
      const cIn = parseCssRgb(innerColor);
      const cOut = parseCssRgb(outerColor);
      const half = size * 0.5;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = (x + 0.5 - half) / half;
          const dy = (y + 0.5 - half) / half;
          const r = Math.hypot(dx, dy);
          if (r >= 1.0) continue;
          const edge = Math.pow(1.0 - r, 2.2);
          const core = Math.exp(-r * r * 58.0);
          const inner = 0.24 / (1.0 + Math.pow(r * 7.8, 2.1));
          const aureole = 0.095 / (1.0 + Math.pow(r * 3.1, 1.9));
          const intensity = Math.min(1.0, (core * 1.15 + inner + aureole) * edge);
          const mixT = Math.min(1.0, Math.pow(r, 0.55) * 1.15);
          const rr = cIn[0] * (1.0 - mixT) + cOut[0] * mixT;
          const gg = cIn[1] * (1.0 - mixT) + cOut[1] * mixT;
          const bb = cIn[2] * (1.0 - mixT) + cOut[2] * mixT;
          const idx = (y * size + x) * 4;
          data[idx] = Math.min(255, Math.round(rr * 0.45 + 255 * 0.55 * core + rr * 0.55 * (1.0 - core)));
          data[idx + 1] = Math.min(255, Math.round(gg * 0.45 + 255 * 0.55 * core + gg * 0.55 * (1.0 - core)));
          data[idx + 2] = Math.min(255, Math.round(bb * 0.45 + 255 * 0.55 * core + bb * 0.55 * (1.0 - core)));
          data[idx + 3] = Math.min(255, Math.round(intensity * 255));
        }
      }
      ctx.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      tex.needsUpdate = true;
      return tex;
    }

    // Physical ocular / lens PSF with tight Airy core, inverse-square aureole,
    // and subtle irregular ciliary streaks (no rigid geometric "+" cross bars).
    function createStarPsfTexture(colorCss, withFineRays = true) {
      const size = 256;
      const c = document.createElement("canvas");
      c.width = size; c.height = size;
      const ctx = c.getContext("2d");
      const img = ctx.createImageData(size, size);
      const data = img.data;
      const sc = parseCssRgb(colorCss);
      const half = size * 0.5;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = (x + 0.5 - half) / half;
          const dy = (y + 0.5 - half) / half;
          const r = Math.hypot(dx, dy);
          if (r >= 1.0) continue;
          const edge = Math.pow(1.0 - r, 2.0);
          const core = Math.exp(-r * r * 140.0);
          const halo = 0.045 / (0.042 + r * r * 1.45);
          let rays = 0.0;
          if (withFineRays && r > 0.015) {
            const ang = Math.atan2(dy, dx);
            const n = Math.pow(Math.abs(Math.sin(ang * 19.0 + 0.7)), 14.0) * 0.55
                    + Math.pow(Math.abs(Math.sin(ang * 31.0 + 2.1)), 18.0) * 0.45
                    + Math.pow(Math.abs(Math.cos(ang * 47.0 - 1.3)), 24.0) * 0.35;
            rays = n * Math.exp(-r * 3.8) * Math.min(1.0, r * 12.0) * 0.19;
          }
          const intensity = Math.min(1.0, (core * 1.2 + halo * 0.75 + rays) * edge);
          const wMix = Math.min(1.0, core * 1.1 + Math.exp(-r * 9.0) * 0.55);
          const rr = sc[0] * (1.0 - wMix) + 255 * wMix;
          const gg = sc[1] * (1.0 - wMix) + 255 * wMix;
          const bb = sc[2] * (1.0 - wMix) + 255 * wMix;
          const idx = (y * size + x) * 4;
          data[idx] = Math.min(255, Math.round(rr));
          data[idx + 1] = Math.min(255, Math.round(gg));
          data[idx + 2] = Math.min(255, Math.round(bb));
          data[idx + 3] = Math.min(255, Math.round(intensity * 255));
        }
      }
      ctx.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      tex.needsUpdate = true;
      return tex;
    }

    // High-res Geological Strata Cross-Section Texture for Dissection Studio
    function createGeologicalCrossSectionTexture(layers) {
      const c = document.createElement("canvas");
      c.width = 512; c.height = 512;
      const ctx = c.getContext("2d");
      const cx = 256; const cy = 256; const maxR = 252;

      ctx.fillStyle = "#02040a";
      ctx.fillRect(0, 0, 512, 512);

      const num = layers.length;
      for (let i = num - 1; i >= 0; i--) {
        const l = layers[i];
        const r = maxR * (l.r || 1.0);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        const colHex = "#" + (l.color || 0x38bdf8).toString(16).padStart(6, "0");
        ctx.fillStyle = colHex;
        ctx.fill();

        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(255,255,255,0.3)";
        ctx.stroke();
      }

      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      for (let i = 20; i < maxR; i += 18) {
        ctx.beginPath();
        ctx.arc(cx, cy, i, 0, Math.PI * 2);
        ctx.stroke();
      }

      return new THREE.CanvasTexture(c);
    }

    // --- 3. MILKY WAY GALACTIC BAND & LIVING TWINKLING STARFIELD ---
    // Full celestial sphere panorama: ESO/S. Brunier, eso0932a.
    // Sky root follows camera translation so stars stay at astronomical infinity.
    const skyRoot = new THREE.Group();
    scene.add(skyRoot);

    const skyTexture = loadTexture('milky-way.jpg');
    skyTexture.encoding = THREE.sRGBEncoding;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(1350000, 64, 32),
      new THREE.MeshBasicMaterial({ map: skyTexture, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, color: 0xd0d0d0 })
    );
    sky.rotation.z = 0.72; sky.rotation.y = 1.1; sky.renderOrder = -3;
    skyRoot.add(sky);

    // Alive unresolved star-cloud & soft nebula veil (creates the depth of billions of faint shimmering stars).
    const deepFieldUniforms = { uTime: { value: 0 } };
    const deepFieldMat = new THREE.ShaderMaterial({
      uniforms: deepFieldUniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec3 vDir;
        uniform float uTime;

        float h31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float vnoise(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = mix(h31(i), h31(i + vec3(1,0,0)), f.x);
          float b = mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x);
          float c = mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x);
          float d = mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x);
          return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
        }
        float fbm(vec3 p) {
          return vnoise(p) * 0.55 + vnoise(p * 2.13 + 7.1) * 0.30 + vnoise(p * 4.37 - 3.4) * 0.15;
        }
        void main() {
          // Align faint galactic glow & dust clouds gently near the tilted Milky Way plane
          float plane = exp(-pow(abs(vDir.y * 0.75 - vDir.x * 0.66), 1.35) * 4.8);
          float neb1 = fbm(vDir * 3.6 + vec3(0.0, uTime * 0.004, 1.7));
          float neb2 = fbm(vDir * 6.8 - vec3(uTime * 0.003, 0.9, 0.0));
          float breathe = 0.88 + 0.12 * sin(uTime * 0.35 + neb1 * 6.0);

          vec3 coolNeb = vec3(0.04, 0.09, 0.19) * smoothstep(0.42, 0.82, neb1) * (0.28 + 0.72 * plane);
          vec3 warmNeb = vec3(0.14, 0.07, 0.09) * smoothstep(0.48, 0.86, neb2) * plane;

          // Microscopic round shimmering star-dust layers (soft circular falloff, no square cells)
          vec3 p1 = vDir * 290.0;
          vec3 c1 = floor(p1);
          float s1 = h31(c1);
          float d1 = length(fract(p1) - 0.5);
          float glint1 = exp(-d1 * d1 * 28.0) * smoothstep(0.92, 0.998, s1) * (0.45 + 0.55 * sin(uTime * (0.8 + s1 * 2.2) + s1 * 80.0));

          vec3 p2 = vDir * 520.0 + 17.3;
          vec3 c2 = floor(p2);
          float s2 = h31(c2);
          float d2 = length(fract(p2) - 0.5);
          float glint2 = exp(-d2 * d2 * 30.0) * smoothstep(0.935, 0.998, s2) * (0.5 + 0.5 * sin(uTime * (1.1 + s2 * 2.6) + s2 * 110.0));

          float bandBoost = 0.45 + 1.05 * plane;
          vec3 starTint1 = mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.88, 0.72), fract(s1 * 37.0));
          vec3 starTint2 = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.82, 0.68), fract(s2 * 53.0));
          vec3 microStars = (starTint1 * glint1 * 0.62 + starTint2 * glint2 * 0.40) * bandBoost;

          vec3 col = (coolNeb * 0.55 + warmNeb * 0.48) * breathe + microStars;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: false
    });
    const deepFieldDome = new THREE.Mesh(new THREE.SphereGeometry(1300000, 48, 24), deepFieldMat);
    deepFieldDome.renderOrder = -2;
    skyRoot.add(deepFieldDome);

    // Occasional quiet far-sky shooting star streak so space feels softly alive.
    const meteorGeo = new THREE.BufferGeometry();
    const meteorPos = new Float32Array(6);
    meteorGeo.setAttribute("position", new THREE.BufferAttribute(meteorPos, 3));
    const meteorMat = new THREE.LineBasicMaterial({ color: 0xdbeeff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const meteorLine = new THREE.Line(meteorGeo, meteorMat);
    meteorLine.frustumCulled = false;
    skyRoot.add(meteorLine);
    let meteor = { active: false, nextAt: 4.5, age: 0, dur: 1.4, origin: new THREE.Vector3(), dir: new THREE.Vector3() };

    // Alive, twinkling, round Gaussian starfield (36,000 stars across natural magnitude tiers).
    const starCount = 36000;
    const starGeo = new THREE.BufferGeometry();
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const starSizes = new Float32Array(starCount);
    const starPhases = new Float32Array(starCount);
    const starSpeeds = new Float32Array(starCount);
    const starSpikes = new Float32Array(starCount);

    const galEuler = new THREE.Euler(0, 1.1, 0.72);
    const tmpStar = new THREE.Vector3();
    for (let i = 0; i < starCount; i++) {
      const inBand = Math.random() < 0.56;
      const theta = Math.random() * Math.PI * 2;
      const phi = inBand
        ? Math.PI * 0.5 - (Math.random() + Math.random() + Math.random() - 1.5) * 0.52
        : Math.acos(2.0 * Math.random() - 1.0);
      const r = 980000 + Math.random() * 260000;
      tmpStar.set(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
      if (inBand) tmpStar.applyEuler(galEuler);
      starPositions[i * 3] = tmpStar.x;
      starPositions[i * 3 + 1] = tmpStar.y;
      starPositions[i * 3 + 2] = tmpStar.z;

      const rnd = Math.random();
      const bright = Math.pow(Math.random(), 2.1);
      if (rnd < 0.55) {
        const b = 0.45 + bright * 0.75;
        starColors[i * 3] = b; starColors[i * 3 + 1] = b * 0.99; starColors[i * 3 + 2] = b * 1.06;
      } else if (rnd < 0.76) {
        starColors[i * 3] = 0.65; starColors[i * 3 + 1] = 0.80; starColors[i * 3 + 2] = 1.0;
      } else if (rnd < 0.91) {
        starColors[i * 3] = 1.0; starColors[i * 3 + 1] = 0.90; starColors[i * 3 + 2] = 0.68;
      } else {
        starColors[i * 3] = 1.0; starColors[i * 3 + 1] = 0.58; starColors[i * 3 + 2] = 0.42;
      }

      const isBeacon = Math.random() > 0.988;
      starSizes[i] = isBeacon ? (5.2 + Math.random() * 4.0) : (1.1 + Math.pow(Math.random(), 1.8) * 2.8);
      starPhases[i] = Math.random() * Math.PI * 2;
      starSpeeds[i] = isBeacon ? (1.2 + Math.random() * 2.4) : (0.5 + Math.random() * 2.6);
      starSpikes[i] = isBeacon ? 1.0 : 0.0;
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute("aColor", new THREE.BufferAttribute(starColors, 3));
    starGeo.setAttribute("aSize", new THREE.BufferAttribute(starSizes, 1));
    starGeo.setAttribute("aPhase", new THREE.BufferAttribute(starPhases, 1));
    starGeo.setAttribute("aSpeed", new THREE.BufferAttribute(starSpeeds, 1));
    starGeo.setAttribute("aSpike", new THREE.BufferAttribute(starSpikes, 1));

    const starUniforms = { uTime: { value: 0 }, uDpr: { value: Math.min(window.devicePixelRatio || 1, 1.5) } };
    const starMat = new THREE.ShaderMaterial({
      uniforms: starUniforms,
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        attribute float aSpeed;
        attribute float aSpike;
        varying vec3 vColor;
        varying float vSpike;
        varying float vTwinkle;
        uniform float uTime;
        uniform float uDpr;
        void main() {
          float tw = 0.76 + 0.16 * sin(uTime * aSpeed + aPhase) + 0.08 * sin(uTime * aSpeed * 2.3 + aPhase * 1.4);
          vTwinkle = tw;
          vColor = aColor * (aSpike > 0.5 ? 1.42 : 1.0) * tw;
          vSpike = aSpike;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uDpr * (0.92 + 0.12 * tw);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec3 vColor;
        varying float vSpike;
        varying float vTwinkle;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float r = length(p) * 2.0;
          if (r > 1.0) discard;
          // Clean Airy-like core + inverse-square aureole (no artificial "+" cross bars).
          float edge = pow(1.0 - r, 2.0);
          float core = exp(-r * r * (vSpike > 0.5 ? 28.0 : 11.0));
          float halo = (0.045 / (0.055 + r * r * 2.6)) * (vSpike > 0.5 ? 0.58 : 0.24);
          float I = (core + halo) * edge;
          gl_FragColor = vec4(vColor * I, clamp(I, 0.0, 1.0));
        }
      `,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    });
    const bgStars = new THREE.Points(starGeo, starMat);
    bgStars.frustumCulled = false;
    bgStars.renderOrder = -1;
    skyRoot.add(bgStars);

    // --- 4. NAMED INTERSTELLAR STAR SYSTEMS (LOG-SCALED BY REAL LIGHT-YEARS) ---
    function lyToSceneDist(ly) {
      return Math.round(92000 + Math.log10(Math.max(1, ly / 4.2)) * 225000);
    }
    function starDir(x, y, z, ly) {
      return new THREE.Vector3(x, y, z).normalize().multiplyScalar(lyToSceneDist(ly));
    }

    const FAMOUS_STARS = [
      {
        id: "sirius", name: "Sirius (Dog Star)", designation: "Alpha Canis Majoris",
        pos: starDir(-0.62, -0.18, 0.76, 8.6), radius: 34, colorHex: 0xc8e6ff, colorCss: "#c8e6ff",
        spec: "A1V Blue-White", temp: "9,940 K", dist: "8.6 ly", mag: "-1.46",
        desc: "Brightest star in Earth's night sky; luminous binary system.", companion: { r: 8, dist: 140, color: 0xf4fbff }
      },
      {
        id: "betelgeuse", name: "Betelgeuse", designation: "Alpha Orionis",
        pos: starDir(0.60, 0.28, -0.75, 642), radius: 78, colorHex: 0xff6238, colorCss: "#ff6238",
        spec: "M1-2 Ia Red Supergiant", temp: "3,600 K", dist: "642 ly", mag: "+0.50",
        desc: "Pulsating red supergiant with convective granulation; candidate supernova.", pulse: true
      },
      {
        id: "rigel", name: "Rigel", designation: "Beta Orionis",
        pos: starDir(0.69, -0.26, -0.67, 860), radius: 52, colorHex: 0x8cc6ff, colorCss: "#8cc6ff",
        spec: "B8Ia Blue Supergiant", temp: "12,100 K", dist: "860 ly", mag: "+0.13",
        desc: "Roaring blue-white supergiant at Orion's foot; 120,000× more luminous than Sol."
      },
      {
        id: "polaris", name: "Polaris", designation: "Alpha Ursae Minoris",
        pos: starDir(0.0, 0.98, -0.19, 433), radius: 42, colorHex: 0xfff09a, colorCss: "#fff09a",
        spec: "F7Ib Yellow Supergiant", temp: "6,015 K", dist: "433 ly", mag: "+1.98",
        desc: "Northern pole star; classical Cepheid variable.", pulse: true
      },
      {
        id: "vega", name: "Vega", designation: "Alpha Lyrae",
        pos: starDir(-0.51, 0.66, -0.55, 25.0), radius: 36, colorHex: 0xdbeafe, colorCss: "#dbeafe",
        spec: "A0V Sapphire White", temp: "9,602 K", dist: "25.0 ly", mag: "+0.03",
        desc: "Rapidly rotating flattened standard calibration star with a circumstellar debris disk.", debrisDisk: true
      },
      {
        id: "aldebaran", name: "Aldebaran", designation: "Alpha Tauri",
        pos: starDir(0.72, 0.16, -0.67, 65.3), radius: 48, colorHex: 0xfb923c, colorCss: "#fb923c",
        spec: "K5III Orange Giant", temp: "3,910 K", dist: "65.3 ly", mag: "+0.85",
        desc: "The fiery Eye of Taurus; exhausted hydrogen core expanding into giant phase."
      },
      {
        id: "alpha-centauri", name: "Alpha Centauri", designation: "Alpha Centauri AB",
        pos: starDir(-0.78, -0.26, 0.56, 4.37), radius: 30, colorHex: 0xffe4ad, colorCss: "#ffe4ad",
        spec: "G2V + K1V Binary System", temp: "5,790 K", dist: "4.37 ly", mag: "-0.27",
        desc: "Closest star system to the Sun; Sun-like binary pair A & B.", companion: { r: 22, dist: 155, color: 0xffb36c }
      },
      {
        id: "proxima-centauri", name: "Proxima Centauri", designation: "Alpha Centauri C",
        pos: starDir(-0.75, -0.29, 0.59, 4.24), radius: 18, colorHex: 0xff6b4a, colorCss: "#ff6b4a",
        spec: "M5.5Ve Red Dwarf", temp: "3,042 K", dist: "4.24 ly", mag: "+11.13",
        desc: "Closest known star to Sol; hosts rocky worlds Proxima d, b, and outer c.",
        exoplanets: [
          { name: "Proxima d", r: 2.8, dist: 190, color: 0xa4806c, style: "rocky", speed: 0.42 },
          { name: "Proxima b", r: 4.4, dist: 270, color: 0x5c8ab2, style: "ocean", atmo: 0x62a8e5, speed: 0.26 },
          { name: "Proxima c", r: 5.8, dist: 420, color: 0x8ea9c4, style: "ice", speed: 0.14 }
        ]
      },
      {
        id: "trappist-1", name: "TRAPPIST-1", designation: "2MASS J23062928-0502285",
        pos: starDir(0.76, -0.22, 0.61, 40.66), radius: 16, colorHex: 0xff5a3a, colorCss: "#ff5a3a",
        spec: "M8V Ultra-Cool Dwarf", temp: "2,566 K", dist: "40.66 ly", mag: "+18.8",
        desc: "Ultra-cool dwarf hosting seven resonant Earth-sized exoplanets.",
        exoplanets: [
          { name: "TRAPPIST-1b", r: 3.1, dist: 155, color: 0x8a4838, style: "lava", speed: 0.68 },
          { name: "TRAPPIST-1c", r: 3.0, dist: 195, color: 0xa2664a, style: "rocky", speed: 0.50 },
          { name: "TRAPPIST-1d", r: 2.4, dist: 235, color: 0x7b8899, style: "rocky", speed: 0.39 },
          { name: "TRAPPIST-1e", r: 2.9, dist: 280, color: 0x4f89ba, style: "ocean", atmo: 0x66b2ff, speed: 0.30 },
          { name: "TRAPPIST-1f", r: 3.1, dist: 330, color: 0x7ea5bd, style: "ocean", atmo: 0x8fd2ff, speed: 0.24 },
          { name: "TRAPPIST-1g", r: 3.3, dist: 385, color: 0x9cb7c8, style: "ice", speed: 0.19 },
          { name: "TRAPPIST-1h", r: 2.3, dist: 450, color: 0xcbd7e0, style: "ice", speed: 0.14 }
        ]
      }
    ];

    [
      ["Deneb", 2615], ["Altair", 16.7], ["Arcturus", 36.7], ["Capella", 42.9],
      ["Antares", 550], ["Spica", 250], ["Procyon", 11.5], ["Fomalhaut", 25.1],
    ].forEach(([name, ly], i) => {
      const warm = i % 3 === 0 || name === "Arcturus" || name === "Antares";
      const d = lyToSceneDist(ly);
      FAMOUS_STARS.push({
        id: name.toLowerCase().replaceAll(' ', '-'), name, designation: name,
        pos: new THREE.Vector3(Math.cos(i * 2.4 + 0.3) * d, Math.sin(i * 1.7) * d * 0.34, Math.sin(i * 2.4 + 0.3) * d),
        radius: name === "Antares" || name === "Deneb" ? 56 : 32,
        colorHex: warm ? 0xffa86a : 0xd4e8ff, colorCss: warm ? '#ffa86a' : '#d4e8ff',
        spec: name === "Antares" ? "M1.5Iab Red Supergiant" : name === "Fomalhaut" ? "A3V + Dust Belt" : "Named star",
        dist: ly + " ly (log-scaled)",
        debrisDisk: name === "Fomalhaut",
        exoplanets: name === "Fomalhaut" ? [{ name: "Fomalhaut b", r: 4.0, dist: 390, color: 0xc8d4e0, style: "ice", speed: 0.12 }] : undefined,
        desc: "Stellar destination · distances follow a logarithmic light-year scale."
      });
    });

    // Procedural smooth texture for exoplanets so no distant world is a flat solid ball.
    function createExoTexture(style, hex) {
      const w = 256, h = 128;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const col = new THREE.Color(hex);
      const r0 = Math.round(col.r * 255), g0 = Math.round(col.g * 255), b0 = Math.round(col.b * 255);
      ctx.fillStyle = `rgb(${r0},${g0},${b0})`;
      ctx.fillRect(0, 0, w, h);
      let s = (hex ^ (style.length * 919)) >>> 0;
      const rn = () => { s = (Math.imul(1664525, s) + 1013904223) >>> 0; return s / 4294967296; };
      for (let i = 0; i < 180; i++) {
        const y = rn() * h;
        const x = rn() * w;
        const rx = 6 + rn() * 26;
        const ry = 2 + rn() * (style === 'ocean' ? 9 : 6);
        if (style === 'ocean' && i % 3 === 0) ctx.fillStyle = 'rgba(72,118,86,0.34)';
        else if (style === 'lava' && i % 4 === 0) ctx.fillStyle = 'rgba(255,112,32,0.42)';
        else if (style === 'ice' && i % 3 === 0) ctx.fillStyle = 'rgba(240,248,255,0.32)';
        else ctx.fillStyle = rn() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(18,16,20,0.18)';
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    }

    const stellarGlows = [];
    FAMOUS_STARS.forEach(function (st) {
      st.isStar = true;
      const starGroup = new THREE.Group();
      starGroup.position.copy(st.pos);
      const starR = st.radius || 28;

      // Pure incandescent white-hot core — no resolvable granular surface texture up close.
      const coreMaterial = new THREE.MeshBasicMaterial({ color: 0xfffef9, toneMapped: false, fog: false });
      const core = new THREE.Mesh(new THREE.SphereGeometry(starR, 28, 20), coreMaterial);
      starGroup.add(core);

      const glowTex = createGlowTexture("rgba(255,253,248,0.96)", st.colorCss);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.90, depthWrite: false, toneMapped: false, fog: false
      }));
      glow.scale.set(starR * 13.5, starR * 13.5, 1);
      starGroup.add(glow);

      const psfTex = createStarPsfTexture(st.colorCss, true);
      const hotCore = new THREE.Sprite(new THREE.SpriteMaterial({
        map: psfTex, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.88, depthWrite: false, toneMapped: false, fog: false
      }));
      hotCore.scale.set(starR * 10.0, starR * 10.0, 1);
      starGroup.add(hotCore);

      const outerBlaze = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createGlowTexture(st.colorCss, "rgba(255,255,255,0)"),
        color: st.colorHex, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false, fog: false
      }));
      outerBlaze.scale.set(starR * 22, starR * 22, 1);
      starGroup.add(outerBlaze);

      let companionObj = null;
      if (st.companion) {
        const compHex = "#" + st.companion.color.toString(16).padStart(6, "0");
        const compCoreCol = new THREE.Color(st.companion.color).lerp(new THREE.Color(0xffffff), 0.72);
        const cm = new THREE.Mesh(
          new THREE.SphereGeometry(st.companion.r, 28, 20),
          new THREE.MeshBasicMaterial({ color: compCoreCol, toneMapped: false, fog: false })
        );
        const cGlow = new THREE.Sprite(new THREE.SpriteMaterial({
          map: createGlowTexture("rgba(255,253,248,0.96)", compHex),
          blending: THREE.AdditiveBlending, transparent: true, opacity: 0.90, depthWrite: false, toneMapped: false, fog: false
        }));
        cGlow.scale.set(st.companion.r * 13.5, st.companion.r * 13.5, 1);
        cm.add(cGlow);

        const cHot = new THREE.Sprite(new THREE.SpriteMaterial({
          map: createStarPsfTexture(compHex, true),
          blending: THREE.AdditiveBlending, transparent: true, opacity: 0.88, depthWrite: false, toneMapped: false, fog: false
        }));
        cHot.scale.set(st.companion.r * 10.0, st.companion.r * 10.0, 1);
        cm.add(cHot);

        const cBlaze = new THREE.Sprite(new THREE.SpriteMaterial({
          map: createGlowTexture(compHex, "rgba(255,255,255,0)"),
          color: st.companion.color, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false, fog: false
        }));
        cBlaze.scale.set(st.companion.r * 22, st.companion.r * 22, 1);
        cm.add(cBlaze);

        starGroup.add(cm);
        companionObj = { mesh: cm, glow: cGlow, hotCore: cHot, outerBlaze: cBlaze, radius: st.companion.r, dist: st.companion.dist, angle: 0.8 };
      }

      const exoMeshes = [];
      if (st.exoplanets) {
        // Local PointLight so exoplanets show real daysides & night terminators from their host star.
        const localLight = new THREE.PointLight(st.colorHex, 1.35, 2400, 0);
        starGroup.add(localLight);
        st.exoplanets.forEach((p, idx) => {
          const pts = [];
          for (let j = 0; j <= 128; j++) pts.push(new THREE.Vector3(Math.cos(j / 128 * Math.PI * 2) * p.dist, 0, Math.sin(j / 128 * Math.PI * 2) * p.dist));
          starGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x7aa8d8, transparent: true, opacity: 0.25 })));
          const em = new THREE.Mesh(
            new THREE.SphereGeometry(p.r, 32, 24),
            new THREE.MeshStandardMaterial({
              map: createExoTexture(p.style || "rocky", p.color),
              roughness: p.style === "ocean" ? 0.58 : 0.88,
              emissive: p.style === "lava" ? new THREE.Color(0x3a1004) : new THREE.Color(0x000000)
            })
          );
          if (p.atmo) {
            em.add(new THREE.Mesh(
              new THREE.SphereGeometry(p.r * 1.07, 24, 18),
              new THREE.MeshBasicMaterial({ color: p.atmo, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })
            ));
          }
          starGroup.add(em);
          exoMeshes.push({ mesh: em, dist: p.dist, angle: idx * 1.85 + 0.4, speed: p.speed || 0.25, cfg: p, star: st });
        });
      }

      if (st.debrisDisk) {
        const dc = 1800, dp = new Float32Array(dc * 3);
        for (let j = 0; j < dc; j++) {
          const rr = starR * 5.2 + Math.random() * starR * 5.4;
          const aa = Math.random() * Math.PI * 2;
          dp[j * 3] = Math.cos(aa) * rr; dp[j * 3 + 1] = (Math.random() - 0.5) * 6; dp[j * 3 + 2] = Math.sin(aa) * rr;
        }
        const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(dp, 3));
        starGroup.add(new THREE.Points(dg, new THREE.PointsMaterial({ color: st.colorHex, size: 2.2, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false })));
      }

      stellarGlows.push({ group: starGroup, glow, hotCore, outerBlaze, core, star: st, starR, phase: Math.random() * Math.PI * 2, companionObj, exoMeshes });
      scene.add(starGroup);
    });

    // --- 5. PLANETARY ASTROPHYSICAL DATA: TRUE DISTANCES & SCALED RADII ---
    // Distances: 1 AU = 175 units.
    // The Sun uses the distance scale (695,700 / 149,597,870.7 AU).
    // Planet radii are intentionally enlarged for visibility; they are not
    // on the same absolute scale as the orbital distances.
    const PLANET_CONFIGS = [
      {
        id: "sun", name: "Sun (Sol)", symbol: "☉", type: "G-Type Main-Sequence Star",
        scaleRadius: 175 * 695700 / 149597870.7, compactRadius: 32.0, radius: 175 * 695700 / 149597870.7,
        realDist: 0, compactDist: 0, dist: 0, speed: 0, realSpeed: 0, texFile: "sun.jpg",
        stats: {
          "Spectral Type": "Yellow Dwarf (G2V)", "Equatorial Radius": "695,700 km (about 109 R⊕)",
          "Volume vs Earth": "1,304,000× Earth", "Surface Temp": "5,778 K (Incandescent)",
          "Core Temp": "15,700,000 K", "Mass": "1.989 × 10³⁰ kg", "Core Pressure": "260 Billion atm"
        },
        layers: [
          { name: "Thermonuclear Fusion Core", r: 0.25, color: 0xffffff, temp: "15,700,000 K", depth: "0 - 175,000 km", press: "260 Gbar", desc: "Proton-proton fusion converting 600M tons of H to He per second." },
          { name: "Radiative Zone", r: 0.70, color: 0xfef08a, temp: "7M - 2M K", depth: "175,000 - 490,000 km", press: "10 Gbar", desc: "Photons scatter over 100,000 years to reach convective boundary." },
          { name: "Convective Zone", r: 0.92, color: 0xf97316, temp: "2M - 5,800 K", depth: "490,000 - 696,000 km", press: "0.2 Mbar", desc: "Giant boiling plasma cells convecting heat to surface." },
          { name: "Photosphere", r: 1.0, color: 0xffffff, temp: "5,778 K", depth: "Surface Layer (~500 km)", press: "0.01 atm", desc: "Incandescent optical surface radiating blinding white solar flux." }
        ],
        moons: []
      },
      {
        id: "mercury", name: "Mercury", symbol: "☿", type: "Terrestrial Planet",
        scaleRadius: 0.92, compactRadius: 7.0, radius: 0.92,
        realDist: 67.74, compactDist: 80, dist: 67.74, speed: 1.60, realSpeed: 4.15, texFile: "mercury.jpg",
        stats: {
          "Distance from Sun": "0.387 AU (57.9M km)", "Equatorial Radius": "2,439.7 km (0.383 R⊕)",
          "Volume vs Earth": "0.056× Earth", "Orbital Period": "87.97 Days", "Orbital Velocity": "47.36 km/s",
          "Mean Temp": "167 °C", "Atmosphere": "Trace (Exosphere)"
        },
        layers: [
          { name: "Solid Inner Core", r: 0.42, color: 0xffffff, temp: "1,800 °C", depth: "0 - 1,000 km", press: "40 GPa", desc: "Crystalline iron-nickel core." },
          { name: "Molten Outer Core", r: 0.85, color: 0xf59e0b, temp: "1,500 °C", depth: "1,000 - 2,050 km", press: "25 GPa", desc: "Enormous metallic iron core occupying 85% of planet radius." },
          { name: "Silicate Mantle & Crust", r: 1.0, color: 0x94a3b8, temp: "430 °C to -180 °C", depth: "2,050 - 2,440 km", press: "1 atm", desc: "Thin cratered silicate rocky shell." }
        ],
        moons: []
      },
      {
        id: "venus", name: "Venus", symbol: "♀", type: "Terrestrial Planet (Supercritical Greenhouse)",
        scaleRadius: 2.28, compactRadius: 10.0, radius: 2.28,
        realDist: 126.58, compactDist: 125, dist: 126.58, speed: 1.17, realSpeed: 1.62, texFile: "venus.jpg",
        stats: {
          "Distance from Sun": "0.723 AU (108.2M km)", "Equatorial Radius": "6,051.8 km (0.949 R⊕)",
          "Volume vs Earth": "0.857× Earth", "Orbital Period": "224.7 Days", "Orbital Velocity": "35.02 km/s",
          "Mean Temp": "464 °C (Runaway Greenhouse)", "Atmosphere": "96.5% CO₂, 3.5% N₂ (92 bar)"
        },
        layers: [
          { name: "Metallic Core", r: 0.50, color: 0xfef08a, temp: "3,000 °C", depth: "0 - 3,000 km", press: "130 GPa", desc: "Iron-nickel core with sluggish dynamo." },
          { name: "Rocky Mantle", r: 0.94, color: 0xd97706, temp: "1,200 °C", depth: "3,000 - 5,750 km", press: "50 GPa", desc: "Silicate mantle under intense convective overturn." },
          { name: "Basaltic Crust & Atmosphere", r: 1.0, color: 0xfcd34d, temp: "464 °C", depth: "5,750 - 6,052 km", press: "92 atm", desc: "Volcanic basalt crust insulated by crushing CO₂ atmosphere." }
        ],
        moons: []
      },
      {
        id: "earth", name: "Earth (Terra)", symbol: "⊕", type: "Terrestrial Planet (Habitable Biosphere)",
        scaleRadius: 2.40, compactRadius: 10.5, radius: 2.40,
        realDist: 175.00, compactDist: 175, dist: 175.00, speed: 1.00, realSpeed: 1.00, texFile: "earth.jpg", cloudsFile: "earth_clouds.jpg",
        stats: {
          "Distance from Sun": "1.000 AU (149.6M km)", "Equatorial Radius": "6,371.0 km (1.000 R⊕)",
          "Volume vs Earth": "1.000× Earth (1.083 × 10¹² km³)", "Orbital Period": "365.25 Days", "Orbital Velocity": "29.78 km/s",
          "Mean Temp": "15 °C", "Atmosphere": "78% N₂, 21% O₂, 0.9% Ar", "Moons": "1 (Luna)"
        },
        layers: [
          { name: "Solid Inner Core", r: 0.20, color: 0xffffff, temp: "5,400 °C", depth: "5,150 - 6,371 km", press: "3.6 Mbar", desc: "Solid crystalline iron-nickel sphere glowing white-hot under extreme pressure." },
          { name: "Liquid Outer Core", r: 0.55, color: 0xf59e0b, temp: "4,000 °C", depth: "2,890 - 5,150 km", press: "1.3 - 3.3 Mbar", desc: "Turbulent churning molten iron generating Earth's geomagnetic shield." },
          { name: "Lower Mantle (Mesosphere)", r: 0.82, color: 0xd97706, temp: "2,500 °C", depth: "660 - 2,890 km", press: "24 - 136 GPa", desc: "Dense silicate perovskite (bridgmanite) rock undergoing solid-state creep." },
          { name: "Upper Mantle (Asthenosphere)", r: 0.94, color: 0xb45309, temp: "1,200 °C", depth: "35 - 660 km", press: "1 - 24 GPa", desc: "Plastic flowing peridotite driving continental plate tectonics." },
          { name: "Silicate Oceanic/Continental Crust", r: 1.0, color: 0x38bdf8, temp: "15 °C", depth: "0 - 35 km", press: "1 atm", desc: "Brittle granite and basalt supporting oceans and life." }
        ],
        moons: [{ id: "moon", name: "The Moon (Luna)", scaleRadius: 0.655, compactRadius: 2.2, radius: 0.655, dist: 14, speed: 3.5, texFile: "moon.jpg" }]
      },
      {
        id: "mars", name: "Mars", symbol: "♂", type: "Terrestrial Planet (Oxidized Desert)",
        scaleRadius: 1.28, compactRadius: 8.5, radius: 1.28,
        realDist: 266.64, compactDist: 235, dist: 266.64, speed: 0.80, realSpeed: 0.53, texFile: "mars.jpg",
        stats: {
          "Distance from Sun": "1.524 AU (227.9M km)", "Equatorial Radius": "3,389.5 km (0.532 R⊕)",
          "Volume vs Earth": "0.151× Earth", "Orbital Period": "687 Days", "Orbital Velocity": "24.13 km/s",
          "Mean Temp": "-63 °C", "Atmosphere": "95% CO₂, 2.6% N₂"
        },
        layers: [
          { name: "Sulfur-Rich Iron Core", r: 0.50, color: 0xfbbf24, temp: "1,700 °C", depth: "0 - 1,800 km", press: "40 GPa", desc: "Partially liquid iron-nickel-sulfur core." },
          { name: "Silicate Mantle", r: 0.92, color: 0xc2410c, temp: "1,100 °C", depth: "1,800 - 3,340 km", press: "15 GPa", desc: "Thick mantle with stagnant-lid tectonics." },
          { name: "Iron-Oxide Rich Crust", r: 1.0, color: 0xea580c, temp: "-63 °C", depth: "3,340 - 3,390 km", press: "0.006 atm", desc: "Basaltic crust stained red by hematite iron oxide dust." }
        ],
        moons: []
      },
      {
        id: "jupiter", name: "Jupiter", symbol: "♃", type: "Gas Giant",
        scaleRadius: 26.34, compactRadius: 25.0, radius: 26.34,
        realDist: 910.77, compactDist: 350, dist: 910.77, speed: 0.43, realSpeed: 0.084, texFile: "jupiter.jpg",
        stats: {
          "Distance from Sun": "5.204 AU (778.5M km)", "Equatorial Radius": "69,911 km (10.973 R⊕)",
          "Volume vs Earth": "1,321× Earth", "Orbital Period": "11.86 Earth Years", "Orbital Velocity": "13.07 km/s",
          "Mean Temp": "-110 °C (Cloud tops)", "Moons": "95 Known"
        },
        layers: [
          { name: "Dense Rock & Ice Core", r: 0.18, color: 0xffffff, temp: "20,000 °C", depth: "0 - 14,000 km", press: "40 - 100 Mbar", desc: "Dense silicate and heavy element seed 15× Earth mass." },
          { name: "Liquid Metallic Hydrogen", r: 0.78, color: 0x38bdf8, temp: "10,000 °C", depth: "14,000 - 55,000 km", press: "2 - 40 Mbar", desc: "Electrically conductive liquid metallic hydrogen generating titanic magnetic field." },
          { name: "Liquid Molecular Hydrogen & Helium", r: 0.95, color: 0xfbbf24, temp: "2,000 °C", depth: "55,000 - 68,000 km", press: "1,000 atm", desc: "Supercritical fluid transitioning smoothly from gas to liquid." },
          { name: "Ammonia & Water Cloud Belts", r: 1.0, color: 0xd97706, temp: "-110 °C", depth: "Upper 1,000 km", press: "1 atm", desc: "Zonal atmospheric jet streams and Great Red Spot anticyclone." }
        ],
        moons: []
      },
      {
        id: "saturn", name: "Saturn", symbol: "♄", type: "Ringed Gas Giant",
        scaleRadius: 21.94, compactRadius: 21.0, radius: 21.94,
        realDist: 1676.96, compactDist: 460, dist: 1676.96, speed: 0.32, realSpeed: 0.034, texFile: "saturn.jpg",
        stats: {
          "Distance from Sun": "9.583 AU (1.434B km)", "Equatorial Radius": "58,232 km (9.140 R⊕)",
          "Volume vs Earth": "764× Earth", "Orbital Period": "29.45 Earth Years", "Orbital Velocity": "9.69 km/s",
          "Ring Span": "282,000 km (4.84 Saturn Radii)", "Moons": "146 Known"
        },
        layers: [
          { name: "Silicate & Ice Core", r: 0.22, color: 0xffffff, temp: "11,700 °C", depth: "0 - 12,000 km", press: "30 Mbar", desc: "Dense core wrapped in high-pressure ice polymorphs." },
          { name: "Liquid Metallic Hydrogen", r: 0.60, color: 0x38bdf8, temp: "6,000 °C", depth: "12,000 - 36,000 km", press: "1 - 30 Mbar", desc: "Conductive mantle subject to liquid helium droplet rain." },
          { name: "Molecular Hydrogen Atmosphere", r: 1.0, color: 0xfde047, temp: "-140 °C", depth: "36,000 - 58,232 km", press: "1 atm", desc: "Golden ammonia haze and North Polar hexagonal jet stream." }
        ],
        hasRings: true,
        moons: []
      },
      {
        id: "uranus", name: "Uranus", symbol: "♅", type: "Ice Giant",
        scaleRadius: 9.55, compactRadius: 15.0, radius: 9.55,
        realDist: 3363.22, compactDist: 570, dist: 3363.22, speed: 0.22, realSpeed: 0.0119, texFile: "uranus.jpg",
        stats: {
          "Distance from Sun": "19.218 AU (2.875B km)", "Equatorial Radius": "25,362 km (3.981 R⊕)",
          "Volume vs Earth": "63.1× Earth", "Orbital Period": "84.0 Earth Years", "Orbital Velocity": "6.81 km/s",
          "Axial Tilt": "97.8° (Retrograde)", "Mean Temp": "-195 °C"
        },
        layers: [
          { name: "Rocky Core", r: 0.25, color: 0xffffff, temp: "4,700 °C", depth: "0 - 6,000 km", press: "8 Mbar", desc: "Iron and silicate mineral core." },
          { name: "Supercritical Water-Ammonia Mantle", r: 0.85, color: 0x22d3ee, temp: "2,000 °C", depth: "6,000 - 21,000 km", press: "2 Mbar", desc: "Superionic hot dense water and ammonia slush ('ice ocean')." },
          { name: "Hydrogen-Helium-Methane Atmosphere", r: 1.0, color: 0x67e8f9, temp: "-195 °C", depth: "21,000 - 25,362 km", press: "1 atm", desc: "Methane gas absorbing red light, giving pale cyan hue." }
        ],
        moons: []
      },
      {
        id: "neptune", name: "Neptune", symbol: "♆", type: "Ice Giant",
        scaleRadius: 9.28, compactRadius: 14.5, radius: 9.28,
        realDist: 5262.25, compactDist: 680, dist: 5262.25, speed: 0.18, realSpeed: 0.00607, texFile: "neptune.jpg",
        stats: {
          "Distance from Sun": "30.070 AU (4.498B km)", "Equatorial Radius": "24,622 km (3.865 R⊕)",
          "Volume vs Earth": "57.7× Earth", "Orbital Period": "164.8 Earth Years", "Orbital Velocity": "5.43 km/s",
          "Winds": "Up to 2,100 km/h", "Mean Temp": "-201 °C"
        },
        layers: [
          { name: "Rock & Iron Core", r: 0.28, color: 0xffffff, temp: "5,100 °C", depth: "0 - 7,000 km", press: "7 Mbar", desc: "Solid iron-nickel and silicate core roughly 1.2 M⊕." },
          { name: "Ionic Ice Water Mantle", r: 0.86, color: 0x3b82f6, temp: "2,500 °C", depth: "7,000 - 21,500 km", press: "2 Mbar", desc: "Highly conductive fluid of water, ammonia, and methane." },
          { name: "Methane Cloud Deck", r: 1.0, color: 0x1d4ed8, temp: "-201 °C", depth: "21,500 - 24,622 km", press: "1 atm", desc: "Deep azure blue with supersonic winds and dark anticyclonic storms." }
        ],
        moons: []
      }
    ];

    // Mean radii in km: JPL SSD satellite physical parameters.
    // Local orbits remain circular illustrations, with approximate orbital radii.
    const kmToScene = 175 / 149597870.7;
    const moonData = {
      earth: [['The Moon (Luna)',1737.4,384400]],
      mars: [['Phobos',11.08,9376],['Deimos',6.2,23458]],
      jupiter: [['Io',1821.49,421700],['Europa',1560.8,671100],['Ganymede',2631.2,1070400],['Callisto',2410.3,1882700]],
      saturn: [['Titan',2574.76,1221870],['Enceladus',252.1,238000],['Rhea',763.5,527000],['Iapetus',734.3,3560000]],
      uranus: [['Titania',788.9,436000],['Oberon',761.4,584000],['Ariel',578.9,191000],['Umbriel',584.7,266000],['Miranda',235.8,130000]],
      neptune: [['Triton',1352.6,355000],['Nereid',170,5510000]]
    };
    PLANET_CONFIGS.forEach(planet => {
      planet.moons = (moonData[planet.id] || []).map(([name,radius,distance],i) => ({
        id:name.toLowerCase(),name,scaleRadius:radius*kmToScene,compactRadius:radius*kmToScene,
        radiusKm:radius,dist:distance*kmToScene,speed:0.15/Math.sqrt(i+1),texFile:planet.id === 'earth' ? 'moon.jpg' : null
      }));
    });
    const earthRadiusInUnits = 6371 * kmToScene;
    PLANET_CONFIGS.slice(1).forEach(planet => { planet.scaleRadius *= earthRadiusInUnits / 2.4; });

    // Illustrative seamless 3D-noise surfaces for moons without a dedicated texture asset.
    function moonSurface(cfg) {
      const palettes = {
        Io: ['#d9b85c', '#8a5528', '#efe092'],
        Europa: ['#d8cbb4', '#8f725c', '#edf2f4'],
        Ganymede: ['#9e9589', '#615a52', '#c8bfb2'],
        Callisto: ['#6d665f', '#423d38', '#9a938b'],
        Titan: ['#c9914c', '#9c6831', '#dfae69'],
        Enceladus: ['#e4ecee', '#a9bfc7', '#f6fafb'],
        Rhea: ['#bdbbb5', '#88857f', '#dcdad5'],
        Iapetus: ['#d8d4cc', '#463932', '#ece8df'],
        Titania: ['#a99f98', '#706762', '#cbc2bb'],
        Oberon: ['#8f827c', '#574d48', '#b5a8a1'],
        Ariel: ['#b7b2ab', '#7c7670', '#d8d4cd'],
        Umbriel: ['#64605d', '#3e3a38', '#898480'],
        Miranda: ['#aba59e', '#6f6a64', '#cfcac4'],
        Triton: ['#c4b3a6', '#8d7569', '#dfd1c5'],
        Phobos: ['#7b6c63', '#493e39', '#9d8f85'],
        Deimos: ['#8d7d70', '#584a42', '#afa093']
      };
      const pal = palettes[cfg.name] || ['#a29d96', '#69645e', '#c8c3bc'];
      const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
      const c0 = hexRgb(pal[0]), c1 = hexRgb(pal[1]), c2 = hexRgb(pal[2]);

      const w = 256, h = 128;
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;
      let seed = Array.from(cfg.name).reduce((n, c) => (Math.imul(31, n) + c.charCodeAt(0)) >>> 0, 13);
      const rand = () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296; };

      const N = 24;
      const grid = new Float32Array(N * N * N);
      for (let i = 0; i < grid.length; i++) grid[i] = rand();
      const s3 = (ix, iy, iz) => grid[(((iz % N) + N) % N) * N * N + (((iy % N) + N) % N) * N + (((ix % N) + N) % N)];
      function n3(x, y, z) {
        const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
        const fx = x - xi, fy = y - yi, fz = z - zi;
        const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
        const a = s3(xi, yi, zi) * (1 - ux) + s3(xi + 1, yi, zi) * ux;
        const b = s3(xi, yi + 1, zi) * (1 - ux) + s3(xi + 1, yi + 1, zi) * ux;
        const c = s3(xi, yi, zi + 1) * (1 - ux) + s3(xi + 1, yi, zi + 1) * ux;
        const d = s3(xi, yi + 1, zi + 1) * (1 - ux) + s3(xi + 1, yi + 1, zi + 1) * ux;
        return (a * (1 - uy) + b * uy) * (1 - uz) + (c * (1 - uy) + d * uy) * uz;
      }
      const fbm = (x, y, z) => n3(x, y, z) * 0.55 + n3(x * 2.15, y * 2.15, z * 2.15) * 0.3 + n3(x * 4.5, y * 4.5, z * 4.5) * 0.15;
      const sm = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1e-6))); return t * t * (3 - 2 * t); };

      for (let y = 0; y < h; y++) {
        const v = y / h;
        const phi = v * Math.PI;
        const sinP = Math.sin(phi), cosP = Math.cos(phi);
        for (let x = 0; x < w; x++) {
          const theta = (x / w) * Math.PI * 2;
          const sx = sinP * Math.cos(theta), sy = cosP, sz = sinP * Math.sin(theta);
          const f1 = fbm(sx * 2.8 + 3, sy * 2.8 + 3, sz * 2.8 + 3);
          const f2 = fbm(sx * 6.5 + 8, sy * 6.5 + 8, sz * 6.5 + 8);
          let t = sm(0.28, 0.72, f1);
          let hi = sm(0.58, 0.82, f2) * 0.45;
          if (cfg.name === 'Iapetus') {
            // Iconic leading-hemisphere dark Cassini Regio vs bright trailing ice.
            const dark = sm(-0.18, 0.28, sx + (f1 - 0.5) * 0.42);
            t = 1.0 - dark;
          } else if (cfg.name === 'Europa' || cfg.name === 'Enceladus') {
            // Fine bright icy ridges / lineae crossing smooth plains.
            const ridge = 1.0 - sm(0.0, 0.14, Math.abs(Math.sin(sx * 9.0 + sy * 7.0 + f1 * 6.0)));
            hi = Math.max(hi, ridge * 0.5);
          } else if (cfg.name === 'Titan') {
            // Soft latitudinal haze bands.
            t = 0.42 + 0.28 * Math.sin(sy * 5.0) + (f1 - 0.5) * 0.25;
            hi *= 0.25;
          }
          const r = c1[0] * (1 - t) + c0[0] * t;
          const g = c1[1] * (1 - t) + c0[1] * t;
          const b = c1[2] * (1 - t) + c0[2] * t;
          const idx = (y * w + x) * 4;
          data[idx] = Math.max(0, Math.min(255, Math.round(r * (1 - hi) + c2[0] * hi)));
          data[idx + 1] = Math.max(0, Math.min(255, Math.round(g * (1 - hi) + c2[1] * hi)));
          data[idx + 2] = Math.max(0, Math.min(255, Math.round(b * (1 - hi) + c2[2] * hi)));
          data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      const texture = new THREE.CanvasTexture(canvas);
      texture.encoding = THREE.sRGBEncoding;
      return texture;
    }

    // Smooth seamless equirectangular procedural textures for dwarf planets (replaces moon.jpg reuse).
    function createDwarfTexture(id) {
      const w = 512, h = 256;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;
      let seed = Array.from(id).reduce((n, ch) => (Math.imul(31, n) + ch.charCodeAt(0)) >>> 0, 17);
      const rand = () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296; };

      // Small tileable 3D hash-noise grid for seamless sphere mapping (zero seam, zero stamped ovals).
      const N = 32;
      const grid = new Float32Array(N * N * N);
      for (let i = 0; i < grid.length; i++) grid[i] = rand();
      const s3 = (ix, iy, iz) => grid[(((iz % N) + N) % N) * N * N + (((iy % N) + N) % N) * N + (((ix % N) + N) % N)];
      function n3(x, y, z) {
        const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
        const fx = x - xi, fy = y - yi, fz = z - zi;
        const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
        const a = s3(xi, yi, zi) * (1 - ux) + s3(xi + 1, yi, zi) * ux;
        const b = s3(xi, yi + 1, zi) * (1 - ux) + s3(xi + 1, yi + 1, zi) * ux;
        const c0 = s3(xi, yi, zi + 1) * (1 - ux) + s3(xi + 1, yi, zi + 1) * ux;
        const d = s3(xi, yi + 1, zi + 1) * (1 - ux) + s3(xi + 1, yi + 1, zi + 1) * ux;
        return (a * (1 - uy) + b * uy) * (1 - uz) + (c0 * (1 - uy) + d * uy) * uz;
      }
      function fbm(x, y, z) {
        return n3(x, y, z) * 0.5 + n3(x * 2.1, y * 2.1, z * 2.1) * 0.25 + n3(x * 4.3, y * 4.3, z * 4.3) * 0.125 + n3(x * 8.7, y * 8.7, z * 8.7) * 0.0625;
      }
      const sm = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1e-6))); return t * t * (3 - 2 * t); };

      for (let y = 0; y < h; y++) {
        const v = y / h;
        const phi = v * Math.PI;
        const sinP = Math.sin(phi), cosP = Math.cos(phi);
        for (let x = 0; x < w; x++) {
          const u = x / w;
          const theta = u * Math.PI * 2;
          const sx = sinP * Math.cos(theta), sy = cosP, sz = sinP * Math.sin(theta);
          const f1 = fbm(sx * 2.4 + 4, sy * 2.4 + 4, sz * 2.4 + 4);
          const f2 = fbm(sx * 5.2 + 9, sy * 5.2 + 9, sz * 5.2 + 9);
          let r = 150, g = 146, b = 140;

          if (id === 'pluto') {
            const cthulhu = Math.exp(-Math.pow((v - 0.54) / 0.18, 2)) * sm(0.32, 0.58, f1) * sm(0.12, 0.28, Math.abs(u - 0.52));
            const north = sm(0.3, 0.05, v) * (0.5 + 0.5 * f2);
            r = 178 + (f1 - 0.45) * 78 + (f2 - 0.45) * 34;
            g = 142 + (f1 - 0.45) * 62 + (f2 - 0.45) * 26;
            b = 114 + (f1 - 0.45) * 48 + (f2 - 0.45) * 20;
            r = r * (1 - cthulhu * 0.72) + 74 * cthulhu * 0.72;
            g = g * (1 - cthulhu * 0.78) + 34 * cthulhu * 0.78;
            b = b * (1 - cthulhu * 0.84) + 24 * cthulhu * 0.84;
            r = r * (1 - north * 0.36) + 132 * north * 0.36;
            g = g * (1 - north * 0.42) + 84 * north * 0.42;
            b = b * (1 - north * 0.48) + 56 * north * 0.48;
            // Tombaugh Regio heart (nitrogen-ice plains)
            const hx = (u - 0.52) * 6.0, hy = (v - 0.48) * 3.8;
            const heartD = Math.min(Math.hypot((hx + 0.22) * 1.1, hy + 0.08), Math.hypot((hx - 0.22) * 1.2, hy + 0.06), Math.hypot(hx * 1.1, hy - 0.22)) + (f2 - 0.45) * 0.1;
            const heart = 1 - sm(0.3, 0.44, heartD);
            r = r * (1 - heart) + (236 + (f2 - 0.45) * 24) * heart;
            g = g * (1 - heart) + (226 + (f2 - 0.45) * 20) * heart;
            b = b * (1 - heart) + (212 + (f2 - 0.45) * 16) * heart;
          } else if (id === 'charon') {
            const cap = sm(0.28, 0.04, v) * (0.6 + 0.4 * f1);
            r = 136 + (f1 - 0.45) * 58 + (f2 - 0.45) * 24;
            g = 132 + (f1 - 0.45) * 54 + (f2 - 0.45) * 22;
            b = 128 + (f1 - 0.45) * 52 + (f2 - 0.45) * 20;
            r = r * (1 - cap * 0.55) + 124 * cap * 0.55;
            g = g * (1 - cap * 0.72) + 56 * cap * 0.72;
            b = b * (1 - cap * 0.78) + 40 * cap * 0.78;
          } else if (id === 'ceres') {
            const k = 104 + (f1 - 0.45) * 56 + (f2 - 0.45) * 26;
            r = k + 2; g = k; b = k - 2;
          } else if (id === 'haumea') {
            const spot = Math.exp(-(Math.pow((u - 0.36) / 0.1, 2) + Math.pow((v - 0.48) / 0.13, 2)));
            const k = 208 + (f1 - 0.45) * 34;
            r = k * (1 - spot * 0.45) + 148 * spot * 0.45;
            g = k * (1 - spot * 0.6) + 84 * spot * 0.6;
            b = (k + 4) * (1 - spot * 0.66) + 68 * spot * 0.66;
          } else if (id === 'makemake') {
            const frost = sm(0.54, 0.72, f2);
            r = 172 + (f1 - 0.45) * 58 + frost * 48;
            g = 108 + (f1 - 0.45) * 44 + frost * 78;
            b = 80 + (f1 - 0.45) * 34 + frost * 92;
          } else {
            const k = 216 + (f1 - 0.45) * 38 + (f2 - 0.45) * 16;
            r = k + 2; g = k; b = k - 2;
          }

          const idx = (y * w + x) * 4;
          data[idx] = Math.max(0, Math.min(255, Math.round(r)));
          data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
          data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
          data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      if (id === 'ceres') {
        [[0.55, 0.42, 12], [0.58, 0.44, 5]].forEach(([ux, vy, rad]) => {
          const gr = ctx.createRadialGradient(ux * w, vy * h, 0, ux * w, vy * h, rad);
          gr.addColorStop(0, 'rgba(255,255,255,0.96)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(ux * w, vy * h, rad, 0, Math.PI * 2); ctx.fill();
        });
      }
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    }

    // Add all 5 dwarf planets to PLANET_CONFIGS so they orbit, rotate, scale, and render properly.
    [
      {
        id: "ceres", name: "Ceres", symbol: "⚳", type: "Dwarf Planet (Asteroid Belt)",
        scaleRadius: 469.7 * kmToScene, compactRadius: 3.8, radius: 469.7 * kmToScene,
        realDist: 484.4, compactDist: 292, dist: 484.4, speed: 0.60, realSpeed: 0.217,
        tiltDeg: 4.0, spinRate: 2.2, procTex: "ceres",
        stats: { "Distance from Sun": "2.768 AU", "Equatorial Radius": "469.7 km", "Volume vs Earth": "0.0004× Earth", "Orbital Period": "4.6 Earth Years", "Orbital Velocity": "17.90 km/s", "Mean Temp": "-105 °C" },
        moons: []
      },
      {
        id: "pluto", name: "Pluto", symbol: "♇", type: "Dwarf Planet (Kuiper Belt Binary)",
        scaleRadius: 1188.3 * kmToScene, compactRadius: 5.8, radius: 1188.3 * kmToScene,
        realDist: 6909.0, compactDist: 755, dist: 6909.0, speed: 0.13, realSpeed: 0.0040,
        tiltDeg: 122.5, spinRate: -0.18, procTex: "pluto",
        stats: { "Distance from Sun": "39.48 AU (5.9B km)", "Equatorial Radius": "1,188.3 km", "Volume vs Earth": "0.0065× Earth", "Orbital Period": "247.9 Earth Years", "Orbital Velocity": "4.67 km/s", "Axial Tilt": "122.5° (Retrograde)", "Mean Temp": "-229 °C" },
        moons: [{ id: "charon", name: "Charon", scaleRadius: 606 * kmToScene, compactRadius: 606 * kmToScene * 2.2, radiusKm: 606, dist: 19591 * kmToScene, speed: 0.28, procTex: "charon" }]
      },
      {
        id: "haumea", name: "Haumea", symbol: "Ha", type: "Dwarf Planet (Triaxial Ringed)",
        scaleRadius: 816 * kmToScene, compactRadius: 4.6, radius: 816 * kmToScene, triaxial: [1.38, 1.07, 0.68], hasHaumeaRing: true,
        realDist: 7556.0, compactDist: 815, dist: 7556.0, speed: 0.115, realSpeed: 0.0035,
        tiltDeg: 28.0, spinRate: 3.1, procTex: "haumea",
        stats: { "Distance from Sun": "43.18 AU", "Equatorial Radius": "816 km (Egg-shaped)", "Volume vs Earth": "0.002× Earth", "Orbital Period": "283.8 Earth Years", "Rotation": "3.92 Hours", "Mean Temp": "-241 °C" },
        moons: []
      },
      {
        id: "makemake", name: "Makemake", symbol: "Mk", type: "Dwarf Planet (Kuiper Belt)",
        scaleRadius: 715 * kmToScene, compactRadius: 4.4, radius: 715 * kmToScene,
        realDist: 8013.0, compactDist: 870, dist: 8013.0, speed: 0.105, realSpeed: 0.0032,
        tiltDeg: 29.0, spinRate: 0.9, procTex: "makemake",
        stats: { "Distance from Sun": "45.79 AU", "Equatorial Radius": "715 km", "Volume vs Earth": "0.0014× Earth", "Orbital Period": "309.9 Earth Years", "Orbital Velocity": "4.42 km/s", "Mean Temp": "-243 °C" },
        moons: []
      },
      {
        id: "eris", name: "Eris", symbol: "Er", type: "Dwarf Planet (Scattered Disk)",
        scaleRadius: 1163 * kmToScene, compactRadius: 5.4, radius: 1163 * kmToScene,
        realDist: 11842.0, compactDist: 935, dist: 11842.0, speed: 0.085, realSpeed: 0.0018,
        tiltDeg: 78.0, spinRate: 0.85, procTex: "eris",
        stats: { "Distance from Sun": "67.67 AU", "Equatorial Radius": "1,163 km", "Volume vs Earth": "0.006× Earth", "Orbital Period": "558.0 Earth Years", "Orbital Velocity": "3.43 km/s", "Mean Temp": "-243 °C" },
        moons: []
      }
    ].forEach((dp) => {
      PLANET_CONFIGS.push(dp);
    });
    // Real axial tilts & relative spin speeds for original planets
    const PLANET_SPIN = {
      mercury: [0.03, 0.06], venus: [177.4, -0.04], earth: [23.4, 0.85], mars: [25.2, 0.82],
      jupiter: [3.1, 1.9], saturn: [26.7, 1.75], uranus: [97.8, -1.2], neptune: [28.3, 1.25],
    };
    PLANET_CONFIGS.forEach((p) => {
      if (PLANET_SPIN[p.id]) { p.tiltDeg = PLANET_SPIN[p.id][0]; p.spinRate = PLANET_SPIN[p.id][1]; }
    });

    // --- 6. SUN & BLINDING PHOTOMETRIC ENGINE ---
    const sunCfg = PLANET_CONFIGS[0];
    const sunGroup = new THREE.Group();
    sunGroup.position.set(0, 0, 0);

    // Pure incandescent white-hot solar core — no resolvable granular surface texture up close.
    const sunMeshMat = new THREE.MeshBasicMaterial({ color: 0xfffef8, toneMapped: false, fog: false });
    const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(sunCfg.scaleRadius, 48, 48), sunMeshMat);
    sunGroup.add(sunMesh);

    const sunGlowTex = createGlowTexture("rgba(255,253,246,1.0)", "rgba(255,224,158,0.85)");
    const sunCoreGlare = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunGlowTex, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.96, depthWrite: false, toneMapped: false, fog: false
    }));
    sunCoreGlare.scale.set(sunCfg.scaleRadius * 8.5, sunCfg.scaleRadius * 8.5, 1);
    sunGroup.add(sunCoreGlare);

    const sunOuterGlowTex = createGlowTexture("rgba(255,232,180,0.75)", "rgba(255,168,78,0.0)");
    const sunOuterCorona = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunOuterGlowTex, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false, fog: false
    }));
    sunOuterCorona.scale.set(sunCfg.scaleRadius * 19, sunCfg.scaleRadius * 19, 1);
    sunGroup.add(sunOuterCorona);

    const sunCrossGlare = new THREE.Sprite(new THREE.SpriteMaterial({
      map: createStarPsfTexture("#fff0cc", true), blending: THREE.AdditiveBlending, transparent: true, opacity: 0.84, depthWrite: false, toneMapped: false, fog: false
    }));
    sunCrossGlare.scale.set(sunCfg.scaleRadius * 13, sunCfg.scaleRadius * 13, 1);
    sunGroup.add(sunCrossGlare);


    scene.add(sunGroup);

    const sunLight = new THREE.PointLight(0xfffaf0, 1.18, 0, 0);
    sunLight.position.set(0, 0, 0);
    scene.add(sunLight);

    const ambientLight = new THREE.AmbientLight(0x1b2230, 0.14);
    scene.add(ambientLight);

    // --- 7. PLANETARY MESHES & SCALABLE ORBIT TRACKS ---
    const celestialMeshes = [];
    const orbitLinesGroup = new THREE.Group();
    scene.add(orbitLinesGroup);

    function createUnitOrbitTrack() {
      const segments = 240;
      const pts = [];
      for (let i = 0; i <= segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta)));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.28 });
      return new THREE.Line(geo, mat);
    }

    for (let pIdx = 1; pIdx < PLANET_CONFIGS.length; pIdx++) {
      const cfg = PLANET_CONFIGS[pIdx];
      const orbitLine = createUnitOrbitTrack();
      orbitLine.scale.set(cfg.realDist, 1, cfg.realDist);
      orbitLinesGroup.add(orbitLine);
      const localPositions = new Float32Array(129 * 3);
      const localGeometry = new THREE.BufferGeometry();
      localGeometry.setAttribute("position", new THREE.BufferAttribute(localPositions, 3));
      const localLine = new THREE.Line(localGeometry, orbitLine.material);
      localLine.frustumCulled = false;
      scene.add(localLine);
      orbitLine.userData.local = { line: localLine, geometry: localGeometry, positions: localPositions };

      const planetGroup = new THREE.Group();
      const bodyGroup = new THREE.Group(); // Subgroup that scales with object size mode
      const tiltGroup = new THREE.Group();
      tiltGroup.rotation.z = ((cfg.tiltDeg || 0) * Math.PI) / 180;
      bodyGroup.add(tiltGroup);

      const pTex = cfg.procTex ? createDwarfTexture(cfg.procTex) : loadTexture(cfg.texFile);
      const pMat = new THREE.MeshStandardMaterial({
        map: pTex,
        roughness: cfg.id === "earth" ? 0.72 : 0.92,
        metalness: 0
      });
      const pGeo = new THREE.SphereGeometry(cfg.scaleRadius, 48, 36);
      if (cfg.triaxial) pGeo.scale(cfg.triaxial[0], cfg.triaxial[1], cfg.triaxial[2]);
      const pMesh = new THREE.Mesh(pGeo, pMat);
      tiltGroup.add(pMesh);

      let earthClouds = null;
      if (cfg.id === "earth") {
        const cTex = loadTexture(cfg.cloudsFile);
        cTex.encoding = THREE.LinearEncoding; // Grayscale cloud coverage, not surface color.
        const cMat = new THREE.MeshStandardMaterial({
          alphaMap: cTex, color: 0xffffff, transparent: true, opacity: 0.55,
          roughness: 1, metalness: 0, depthWrite: false
        });
        earthClouds = new THREE.Mesh(new THREE.SphereGeometry(cfg.scaleRadius * 1.018, 40, 40), cMat);
        tiltGroup.add(earthClouds);
      }

      let ringsMesh = null;
      let saturnRingUniforms = null;
      if (cfg.hasRings) {
        const rGeo = new THREE.RingGeometry(cfg.scaleRadius * 1.25, cfg.scaleRadius * 2.35, 128);
        const pos = rGeo.attributes.position;
        const uvs = rGeo.attributes.uv;
        for (let i = 0; i < pos.count; i++) {
          const vx = pos.getX(i);
          const vy = pos.getY(i);
          const dist = Math.sqrt(vx * vx + vy * vy);
          const u = (dist - cfg.scaleRadius * 1.25) / (cfg.scaleRadius * 2.35 - cfg.scaleRadius * 1.25);
          uvs.setXY(i, u, 0.5);
        }
        const rTex = loadTexture("saturn_rings.png");
        saturnRingUniforms = {
          uMap: { value: rTex },
          uColor: { value: new THREE.Color(0xf4e4c4) },
          uPlanetPos: { value: new THREE.Vector3() },
          uPlanetRadius: { value: cfg.scaleRadius }
        };
        const rMat = new THREE.ShaderMaterial({
          uniforms: saturnRingUniforms,
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vWorldPos;
            void main() {
              vUv = uv;
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vWorldPos = wp.xyz;
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            precision highp float;
            varying vec2 vUv;
            varying vec3 vWorldPos;
            uniform sampler2D uMap;
            uniform vec3 uColor;
            uniform vec3 uPlanetPos;
            uniform float uPlanetRadius;
            void main() {
              vec4 tex = texture2D(uMap, vUv);
              if (tex.a < 0.02) discard;
              // Analytical cylindrical planet shadow cast by the Sun at (0,0,0).
              vec3 toSun = normalize(-vWorldPos);
              vec3 oc = vWorldPos - uPlanetPos;
              float t = dot(-oc, toSun);
              float shadow = 1.0;
              if (t > 0.0) {
                float d = length(oc + toSun * t);
                shadow = smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.04, d);
              }
              float lit = 0.09 + 0.91 * shadow;
              gl_FragColor = vec4(tex.rgb * uColor * lit, tex.a * 0.90);
            }
          `,
          side: THREE.DoubleSide,
          transparent: true,
          depthWrite: false
        });
        ringsMesh = new THREE.Mesh(rGeo, rMat);
        ringsMesh.rotation.x = Math.PI / 2;
        tiltGroup.add(ringsMesh);
      } else if (cfg.hasHaumeaRing) {
        const hrGeo = new THREE.RingGeometry(cfg.scaleRadius * 1.65, cfg.scaleRadius * 1.98, 64);
        ringsMesh = new THREE.Mesh(
          hrGeo,
          new THREE.MeshBasicMaterial({ color: 0xdce4ea, side: THREE.DoubleSide, transparent: true, opacity: 0.34, depthWrite: false })
        );
        ringsMesh.rotation.x = Math.PI / 2;
        tiltGroup.add(ringsMesh);
      }

      planetGroup.add(bodyGroup);

      const moonMeshes = [];
      (cfg.moons || []).forEach(function (mCfg) {
        const geometry = new THREE.SphereGeometry(mCfg.scaleRadius, 48, 32);
        if (mCfg.name === 'Phobos' || mCfg.name === 'Deimos') {
          // Approximate triaxial proportions and irregular relief, not a shape model.
          const phobos = mCfg.name === 'Phobos';
          const axes = phobos ? [1.25, 0.92, 0.84] : [1.25, 0.98, 0.85];
          const pos = geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i) / mCfg.scaleRadius, y = pos.getY(i) / mCfg.scaleRadius, z = pos.getZ(i) / mCfg.scaleRadius;
            const relief = 1 + .065 * Math.sin(5*x + 2*z)*Math.cos(4*y - z) + .035*Math.sin(9*z + 3*y)*Math.cos(7*x);
            pos.setXYZ(i, x * axes[0] * relief * mCfg.scaleRadius, y * axes[1] * relief * mCfg.scaleRadius, z * axes[2] * relief * mCfg.scaleRadius);
          }
          geometry.computeVertexNormals();
          geometry.computeBoundingSphere();
        }
        const mMesh = new THREE.Mesh(
          geometry,
          new THREE.MeshStandardMaterial({ map: mCfg.procTex ? createDwarfTexture(mCfg.procTex) : mCfg.texFile ? loadTexture(mCfg.texFile) : moonSurface(mCfg), roughness: 0.9 })
        );
        const mOrbit = createUnitOrbitTrack();
        mOrbit.material = new THREE.LineBasicMaterial({ color: 0x6ea8d8, transparent: true, opacity: 0.24 });
        mOrbit.visible = false;
        planetGroup.add(mOrbit);
        planetGroup.add(mMesh);
        moonMeshes.push({ config: mCfg, mesh: mMesh, orbitLine: mOrbit, angle: Math.random() * Math.PI * 2 });
      });

      scene.add(planetGroup);

      celestialMeshes.push({
        config: cfg,
        group: planetGroup,
        bodyGroup: bodyGroup,
        mesh: pMesh,
        earthClouds: earthClouds,
        ringsMesh: ringsMesh,
        saturnRingUniforms: saturnRingUniforms,
        moonMeshes: moonMeshes,
        angle: Math.random() * Math.PI * 2,
        orbitLine: orbitLine,
        currentDist: cfg.realDist,
        targetDist: cfg.realDist,
        speedMult: cfg.realSpeed,
        currentSizeScale: 1.0,
        targetSizeScale: 1.0
      });
    }

    // --- 8. KEPLERIAN HELPERS, ASTEROID BELT, JUPYTER TROJANS & KUIPER BELT ---
    const softParticleTex = createSoftParticleTexture();
    const DEG2RAD = Math.PI / 180;

    // Solve Kepler's equation M = E - e sin(E) via Newton-Raphson.
    function solveKepler(meanAnomaly, e) {
      let E = e > 0.8 ? Math.PI : meanAnomaly;
      if (e <= 0.8) E = meanAnomaly + e * Math.sin(meanAnomaly);
      for (let i = 0; i < 12; i++) {
        const f = E - e * Math.sin(E) - meanAnomaly;
        const fp = 1 - e * Math.cos(E);
        const step = f / Math.max(1e-7, fp);
        E -= Math.max(-1.0, Math.min(1.0, step));
      }
      return E;
    }

    function makeOrbitFrame(ascNodeDeg, incDeg, argPeriDeg) {
      const qAsc = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ascNodeDeg * DEG2RAD);
      const qInc = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), incDeg * DEG2RAD);
      const qArg = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), argPeriDeg * DEG2RAD);
      return qAsc.multiply(qInc).multiply(qArg);
    }

    function sampleKeplerWorld(a, e, nu, frameQuat, out) {
      const r = (a * (1 - e * e)) / (1 + e * Math.cos(nu));
      out.set(Math.cos(nu) * r, 0, Math.sin(nu) * r).applyQuaternion(frameQuat);
      return r;
    }

    function sampleKeplerTangentWorld(e, nu, frameQuat, out) {
      return out.set(-Math.sin(nu), 0, e + Math.cos(nu)).applyQuaternion(frameQuat).normalize();
    }

    function updateKeplerOrbitLine(line, a, e, frameQuat, segments) {
      // Sample uniformly in eccentric anomaly E so high-eccentricity comet
      // perihelia and aphelia stay smoothly curved instead of forming sharp kinks.
      const posAttr = line.geometry.attributes.position;
      const b = a * Math.sqrt(Math.max(0, 1 - e * e));
      const tmp = new THREE.Vector3();
      for (let i = 0; i <= segments; i++) {
        const E = (i / segments) * Math.PI * 2;
        tmp.set(a * (Math.cos(E) - e), 0, b * Math.sin(E)).applyQuaternion(frameQuat);
        posAttr.setXYZ(i, tmp.x, tmp.y, tmp.z);
      }
      posAttr.needsUpdate = true;
    }

    function createKeplerOrbitLine(colorHex, opacity, segments) {
      const pts = new Float32Array((segments + 1) * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: opacity });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      return line;
    }

    function seededRand(seed) {
      let s = seed % 2147483647;
      if (s <= 0) s += 2147483646;
      return function () {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
    }

    function weldSmoothNormals(geo) {
      geo.computeVertexNormals();
      const pos = geo.attributes.position;
      const norm = geo.attributes.normal;
      const sums = new Map();
      for (let i = 0; i < pos.count; i++) {
        const k = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
        let s = sums.get(k);
        if (!s) { s = [0, 0, 0]; sums.set(k, s); }
        s[0] += norm.getX(i);
        s[1] += norm.getY(i);
        s[2] += norm.getZ(i);
      }
      for (let i = 0; i < pos.count; i++) {
        const k = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
        const s = sums.get(k);
        const l = Math.hypot(s[0], s[1], s[2]) || 1;
        norm.setXYZ(i, s[0] / l, s[1] / l, s[2] / l);
      }
      norm.needsUpdate = true;
    }

    function createRegolithTextures(baseHex, seed, isIcy) {
      const w = 256, h = 128;
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d");
      const b = document.createElement("canvas");
      b.width = w; b.height = h;
      const bctx = b.getContext("2d");

      const baseCol = new THREE.Color(baseHex);
      const r0 = Math.round(baseCol.r * 255);
      const g0 = Math.round(baseCol.g * 255);
      const b0 = Math.round(baseCol.b * 255);
      ctx.fillStyle = `rgb(${r0},${g0},${b0})`;
      ctx.fillRect(0, 0, w, h);
      bctx.fillStyle = "rgb(128,128,128)";
      bctx.fillRect(0, 0, w, h);

      const rand = seededRand(seed + 313);
      // Soft mineral albedo mottling
      for (let i = 0; i < 140; i++) {
        const cx = rand() * w, cy = rand() * h, rad = 4 + rand() * 20;
        const delta = (rand() - 0.5) * (isIcy ? 46 : 38);
        const rr = Math.max(0, Math.min(255, Math.round(r0 + delta)));
        const gg = Math.max(0, Math.min(255, Math.round(g0 + delta * 0.96)));
        const bb = Math.max(0, Math.min(255, Math.round(b0 + delta * (isIcy ? 1.08 : 0.9))));
        const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        grd.addColorStop(0, `rgba(${rr},${gg},${bb},0.35)`);
        grd.addColorStop(1, `rgba(${rr},${gg},${bb},0)`);
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
      }
      // Subtle impact craters with dark floor and slightly brighter rim (wrapped across u seam).
      for (let i = 0; i < 75; i++) {
        const cx = rand() * w, cy = 10 + rand() * (h - 20), rad = 1.5 + Math.pow(rand(), 1.8) * 9.0;
        for (const ox of [-w, 0, w]) {
          const x = cx + ox;
          if (x + rad * 1.4 < 0 || x - rad * 1.4 > w) continue;
          ctx.fillStyle = "rgba(0,0,0,0.22)";
          ctx.beginPath(); ctx.arc(x, cy, rad, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "rgba(255,255,255,0.12)";
          ctx.lineWidth = Math.max(0.6, rad * 0.14);
          ctx.beginPath(); ctx.arc(x, cy, rad * 1.05, 0, Math.PI * 2); ctx.stroke();

          const bgrd = bctx.createRadialGradient(x, cy, 0, x, cy, rad * 1.25);
          bgrd.addColorStop(0, "rgb(55,55,55)");
          bgrd.addColorStop(0.75, "rgb(100,100,100)");
          bgrd.addColorStop(0.92, "rgb(195,195,195)");
          bgrd.addColorStop(1, "rgb(128,128,128)");
          bctx.fillStyle = bgrd;
          bctx.beginPath(); bctx.arc(x, cy, rad * 1.25, 0, Math.PI * 2); bctx.fill();
        }
      }
      const map = new THREE.CanvasTexture(c);
      map.encoding = THREE.sRGBEncoding;
      const bumpMap = new THREE.CanvasTexture(b);
      return { map, bumpMap };
    }

    function createIrregularRockGeometry(radius, detail, seed, shape) {
      // High-detail named bodies use SphereGeometry for seam-free UVs and clean normals;
      // belt instances keep lightweight IcosahedronGeometry (no texture map).
      const geo = detail >= 3
        ? new THREE.SphereGeometry(radius, 36, 26)
        : new THREE.IcosahedronGeometry(radius, detail);
      const pos = geo.attributes.position;
      const rand = seededRand(seed);
      const p1 = rand() * 6.28, p2 = rand() * 6.28, p3 = rand() * 6.28;
      // Deterministic spherical craters for sculpted silhouettes
      const craters = [];
      if (detail >= 2) {
        for (let c = 0; c < 6; c++) {
          const theta = rand() * Math.PI * 2;
          const phi = Math.acos(2 * rand() - 1);
          craters.push({
            dx: Math.sin(phi) * Math.cos(theta),
            dy: Math.cos(phi),
            dz: Math.sin(phi) * Math.sin(theta),
            r: 0.24 + rand() * 0.22,
            depth: 0.06 + rand() * 0.07
          });
        }
      }
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const len = Math.hypot(x, y, z) || 1;
        const nx = x / len, ny = y / len, nz = z / len;
        let bump = 1.0
          + 0.12 * Math.sin(nx * 3.7 + p1) * Math.cos(ny * 4.1 + p2)
          + 0.065 * Math.sin(nz * 7.3 + p3) * Math.cos(nx * 6.1 - ny * 5.2)
          + 0.03 * Math.sin((nx + ny + nz) * 11.4 + p1);
        for (let c = 0; c < craters.length; c++) {
          const cr = craters[c];
          const d = Math.acos(Math.max(-1, Math.min(1, nx * cr.dx + ny * cr.dy + nz * cr.dz)));
          if (d < cr.r) {
            const t = d / cr.r;
            bump -= cr.depth * (1.0 - t * t);
          } else if (d < cr.r * 1.25) {
            const t = (d - cr.r) / (cr.r * 0.25);
            bump += cr.depth * 0.22 * Math.sin(t * Math.PI);
          }
        }
        if (shape === "bilobed") {
          const waist = 1.0 - 0.36 * Math.exp(-nx * nx * 12.0);
          x *= 1.62 * bump;
          y *= 0.88 * waist * bump;
          z *= 0.82 * waist * bump;
        } else if (shape === "peanut") {
          const waist = 1.0 - 0.42 * Math.exp(-nx * nx * 9.5);
          x *= 2.05 * bump;
          y *= 0.72 * waist * bump;
          z *= 0.68 * waist * bump;
        } else if (shape === "snowman") {
          const waist = 1.0 - 0.60 * Math.exp(-nx * nx * 14.0);
          const lobeScale = nx > 0 ? 0.92 : 1.12;
          x *= 1.70 * bump;
          y *= 0.94 * lobeScale * waist * bump;
          z *= 0.60 * lobeScale * waist * bump;
        } else if (shape === "diamond") {
          const ridge = 1.0 + 0.16 * (1.0 - Math.abs(ny)) - 0.14 * ny * ny;
          x *= 1.08 * ridge * bump;
          y *= 0.96 * bump;
          z *= 1.04 * ridge * bump;
        } else if (shape === "vesta") {
          // Rheasilvia south-polar impact basin depression.
          const basin = ny < -0.55 ? 1.0 - 0.22 * Math.min(1, (-ny - 0.55) / 0.45) : 1.0;
          x *= 1.10 * bump;
          y *= 0.90 * basin * bump;
          z *= 1.06 * bump;
        } else {
          x *= 1.12 * bump;
          y *= 0.92 * bump;
          z *= 0.98 * bump;
        }
        pos.setXYZ(i, x, y, z);
      }
      if (detail < 3) {
        const uvs = new Float32Array(pos.count * 2);
        for (let i = 0; i < pos.count; i++) {
          const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
          const l = Math.hypot(px, py, pz) || 1;
          uvs[i * 2] = 0.5 + Math.atan2(pz / l, px / l) / (2 * Math.PI);
          uvs[i * 2 + 1] = 0.5 - Math.asin(Math.max(-1, Math.min(1, py / l))) / Math.PI;
        }
        geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
      }
      weldSmoothNormals(geo);
      return geo;
    }

    function createInstancedBelt(opts) {
      const rand = seededRand(opts.seed);
      const group = new THREE.Group();

      // Dust / distant micro-body layer (constant screen size keeps belt legible in overview).
      const ptCount = opts.pointCount;
      const ptPos = new Float32Array(ptCount * 3);
      const ptColors = new Float32Array(ptCount * 3);
      const ptMeta = [];
      for (let i = 0; i < ptCount; i++) {
        const u = Math.pow(rand(), opts.radialBias || 1.0);
        const angle = opts.angleFn ? opts.angleFn(rand, i) : rand() * Math.PI * 2;
        const yNorm = (rand() + rand() - 1.0); // Bell-ish concentration near ecliptic
        ptMeta.push({ u, angle, yNorm });
        const col = opts.colorFn(rand);
        ptColors[i * 3] = col[0];
        ptColors[i * 3 + 1] = col[1];
        ptColors[i * 3 + 2] = col[2];
      }
      const ptGeo = new THREE.BufferGeometry();
      ptGeo.setAttribute("position", new THREE.BufferAttribute(ptPos, 3));
      ptGeo.setAttribute("color", new THREE.BufferAttribute(ptColors, 3));
      const ptMat = new THREE.PointsMaterial({
        map: softParticleTex, size: opts.pointSize, sizeAttenuation: false,
        vertexColors: true, transparent: true, opacity: opts.pointOpacity, depthWrite: false
      });
      const points = new THREE.Points(ptGeo, ptMat);
      group.add(points);

      // Real 3D rocky / icy boulders rendered in a single draw call.
      const rockCount = opts.rockCount;
      const rockGeo = createIrregularRockGeometry(1.0, 1, opts.seed + 97, "craggy");
      const rockMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: opts.roughness ?? 0.92,
        metalness: opts.metalness ?? 0.08,
        emissive: opts.emissive ?? 0x101010,
        emissiveIntensity: 0.22,
        vertexColors: false
      });
      const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
      const rockMeta = [];
      const tmpColor = new THREE.Color();
      for (let i = 0; i < rockCount; i++) {
        const u = Math.pow(rand(), opts.radialBias || 1.0);
        const angle = opts.angleFn ? opts.angleFn(rand, i) : rand() * Math.PI * 2;
        const yNorm = (rand() + rand() - 1.0);
        const baseSize = opts.rockMinSize + Math.pow(rand(), 2.2) * (opts.rockMaxSize - opts.rockMinSize);
        rockMeta.push({
          u, angle, yNorm,
          sx: baseSize * (0.75 + rand() * 0.6),
          sy: baseSize * (0.55 + rand() * 0.55),
          sz: baseSize * (0.70 + rand() * 0.65),
          rx: rand() * Math.PI * 2,
          ry: rand() * Math.PI * 2,
          rz: rand() * Math.PI * 2
        });
        const col = opts.colorFn(rand);
        tmpColor.setRGB(col[0], col[1], col[2]);
        rocks.setColorAt(i, tmpColor);
      }
      if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
      group.add(rocks);

      const dummy = new THREE.Object3D();
      function applyBlend(blend, overrideRealR, overrideCompactR) {
        const rIn = overrideRealR !== undefined
          ? THREE.MathUtils.lerp(overrideRealR[0], overrideCompactR[0], blend)
          : THREE.MathUtils.lerp(opts.realInner, opts.compactInner, blend);
        const rOut = overrideRealR !== undefined
          ? THREE.MathUtils.lerp(overrideRealR[1], overrideCompactR[1], blend)
          : THREE.MathUtils.lerp(opts.realOuter, opts.compactOuter, blend);
        const h = THREE.MathUtils.lerp(opts.realHeight, opts.compactHeight, blend);
        const rockScale = THREE.MathUtils.lerp(opts.realRockScale, opts.compactRockScale, blend);

        for (let i = 0; i < ptCount; i++) {
          const m = ptMeta[i];
          const r = rIn + m.u * (rOut - rIn);
          ptPos[i * 3] = Math.cos(m.angle) * r;
          ptPos[i * 3 + 1] = m.yNorm * h;
          ptPos[i * 3 + 2] = Math.sin(m.angle) * r;
        }
        ptGeo.attributes.position.needsUpdate = true;

        for (let i = 0; i < rockCount; i++) {
          const m = rockMeta[i];
          const r = rIn + m.u * (rOut - rIn);
          dummy.position.set(Math.cos(m.angle) * r, m.yNorm * h, Math.sin(m.angle) * r);
          dummy.rotation.set(m.rx, m.ry, m.rz);
          dummy.scale.set(m.sx * rockScale, m.sy * rockScale, m.sz * rockScale);
          dummy.updateMatrix();
          rocks.setMatrixAt(i, dummy.matrix);
        }
        rocks.instanceMatrix.needsUpdate = true;
      }

      applyBlend(0);
      scene.add(group);
      return { group, points, rocks, applyBlend };
    }

    // Main Asteroid Belt (2.2 - 3.2 AU; cleanly between Mars 235+8.5 and Jupiter 350-25 in Illustrated View).
    const asteroidBelt = createInstancedBelt({
      seed: 4011,
      pointCount: 1800,
      pointSize: 2.0,
      pointOpacity: 0.46,
      rockCount: 450,
      rockMinSize: 15,   // km (True Scale uses kmToScene; Illustrated enlarges via compactRockScale)
      rockMaxSize: 180,  // km
      realInner: 385,
      realOuter: 560,
      realHeight: 22,
      realRockScale: kmToScene,
      compactInner: 256,
      compactOuter: 316,
      compactHeight: 9,
      compactRockScale: 0.0074,
      roughness: 0.92,
      metalness: 0.14,
      emissive: 0x15120f,
      colorFn: (rand) => {
        const type = rand();
        if (type < 0.55) { // C-type carbonaceous
          const l = 0.26 + rand() * 0.20;
          return [l, l * 0.97, l * 0.94];
        }
        if (type < 0.88) { // S-type warm silicate
          const l = 0.40 + rand() * 0.22;
          return [l, l * 0.86, l * 0.70];
        }
        // M-type metallic grey-silver
        const l = 0.44 + rand() * 0.22;
        return [l * 0.92, l * 0.96, l * 1.04];
      }
    });

    // Jupiter Trojans: L4 (Greeks, +60 deg) and L5 (Trojans, -60 deg) locked to Jupiter's orbit.
    const trojanSpread = 0.42;
    const jupiterTrojans = createInstancedBelt({
      seed: 5113,
      pointCount: 520,
      pointSize: 1.8,
      pointOpacity: 0.40,
      rockCount: 180,
      rockMinSize: 15,   // km
      rockMaxSize: 120,  // km
      realInner: 860,
      realOuter: 960,
      realHeight: 28,
      realRockScale: kmToScene,
      compactInner: 334,
      compactOuter: 366,
      compactHeight: 11,
      compactRockScale: 0.011,
      roughness: 0.93,
      metalness: 0.06,
      emissive: 0x191514,
      angleFn: (rand, i) => {
        const camp = i % 2 === 0 ? Math.PI / 3 : -Math.PI / 3;
        return camp + (rand() + rand() - 1.0) * trojanSpread;
      },
      colorFn: (rand) => {
        const l = 0.45 + rand() * 0.28;
        return [l * 1.02, l * 0.88, l * 0.76];
      }
    });

    // Kuiper Belt (30 - 50 AU; cleanly outside Neptune 680+14.5 in Illustrated View).
    const kuiperBelt = createInstancedBelt({
      seed: 6229,
      pointCount: 3800,
      pointSize: 1.75,
      pointOpacity: 0.34,
      rockCount: 320,
      rockMinSize: 30,   // km
      rockMaxSize: 320,  // km
      realInner: 5250,
      realOuter: 8750,
      realHeight: 170,
      realRockScale: kmToScene,
      compactInner: 708,
      compactOuter: 1030,
      compactHeight: 32,
      compactRockScale: 0.0064,
      roughness: 0.90,
      metalness: 0.05,
      emissive: 0x0d1520,
      colorFn: (rand) => {
        const type = rand();
        if (type < 0.65) { // Icy slate-blue KBO
          const l = 0.42 + rand() * 0.22;
          return [l * 0.78, l * 0.92, l * 1.10];
        }
        // Tholin-reddened classical KBO
        const l = 0.44 + rand() * 0.22;
        return [l * 1.04, l * 0.80, l * 0.66];
      }
    });

    let currentBeltBlend = 0.0;
    let targetBeltBlend = 0.0;

    // --- 9. ICONIC COMETS (ALL PERIHELIA CLEAR OF SUN IN TRUE & ILLUSTRATED VIEWS) ---
    function createCometTailCone(len, r0, r1, isIon, colAHex, colBHex) {
      const g = new THREE.CylinderGeometry(r0, r1, len, 20, 18, true);
      g.translate(0, -len * 0.5, 0);
      g.rotateX(-Math.PI * 0.5);
      if (!isIon) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const t = Math.max(0, p.getZ(i) / len);
          p.setX(i, p.getX(i) * (1 + t * 0.5) + t * t * len * 0.22);
        }
        g.computeVertexNormals();
      }
      const m = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: isIon ? 0.55 : 0.36 },
          uColA: { value: new THREE.Color(colAHex) },
          uColB: { value: new THREE.Color(colBHex) },
          uIsIon: { value: isIon ? 1.0 : 0.0 }
        },
        vertexShader: `
          varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vN = normalize(mat3(modelMatrix) * normal);
            vV = normalize(cameraPosition - wp.xyz);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          precision highp float;
          varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          uniform float uTime; uniform float uOpacity; uniform vec3 uColA; uniform vec3 uColB; uniform float uIsIon;
          void main() {
            float t = 1.0 - vUv.y;
            float edge = pow(abs(dot(normalize(vN), normalize(vV))), uIsIon > 0.5 ? 1.6 : 2.1);
            float wisp = 0.62 + 0.38 * sin(vUv.x * 26.0 + t * 14.0 - uTime * (uIsIon > 0.5 ? 2.6 : 0.6)) * cos(t * 9.0 - uTime * 1.1);
            float fade = smoothstep(0.0, 0.06, t) * pow(max(0.0, 1.0 - t), uIsIon > 0.5 ? 1.4 : 1.3);
            vec3 col = mix(uColA, uColB, smoothstep(0.0, 0.9, t));
            float a = edge * fade * wisp * uOpacity;
            gl_FragColor = vec4(col * a * 2.25, a);
          }
        `,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false
      });
      return new THREE.Mesh(g, m);
    }

    const COMET_CONFIGS = [
      {
        id: "halley", name: "1P/Halley", searchName: "Halley’s comet",
        detail: "Comet · 1P/Halley · retrograde",
        nucleusText: "11 × 8 × 8 km bilobed nucleus",
        volText: "Short-period (75.3 yr)",
        realA: 3121.0, realE: 0.967, // q = 103.0 (0.59 AU), Q = 6139 (35.1 AU)
        compactPeri: 102, compactAph: 760, // q between Mercury (80) & Venus (125), Q in Kuiper belt
        ascNodeDeg: 58.4, incDeg: 162.3, argPeriDeg: 111.3,
        meanMotion: 0.04, phase: 0.09, speedRef: 54.5,
        nucRadiusTrue: 5.5 * kmToScene, nucRadiusCompact: 0.46, nucShape: "bilobed", nucColor: 0x3b3835,
        comaInner: "rgba(235,248,255,0.95)", comaOuter: "rgba(56,189,248,0.45)",
        ionA: 0x7dd3fc, ionB: 0x2563eb, dustA: 0xfef3c7, dustB: 0xd4b27a,
        tailScaleTrue: 1.0, tailScaleCompact: 0.85, swatch: "#7dd3fc", seed: 101
      },
      {
        id: "hale-bopp", name: "C/1995 O1 (Hale-Bopp)", searchName: "Hale-Bopp",
        detail: "Great comet · C/1995 O1 · long-period (2,533 yr)",
        nucleusText: "60 km active nucleus",
        volText: "Long-period (2,533 yr · 371 AU aph)",
        realA: 32550.0, realE: 0.99508, // 186 AU; q = 160.1 (0.915 AU), Q = 64,940 (371 AU)
        compactPeri: 158, compactAph: 950,
        ascNodeDeg: 282.5, incDeg: 89.4, argPeriDeg: 130.6,
        meanMotion: 0.008, phase: 0.032, speedRef: 42.1,
        nucRadiusTrue: 30.0 * kmToScene, nucRadiusCompact: 0.62, nucShape: "craggy", nucColor: 0x565962,
        comaInner: "rgba(255,250,235,0.98)", comaOuter: "rgba(96,204,255,0.52)",
        ionA: 0x93c5fd, ionB: 0x1d4ed8, dustA: 0xfde68a, dustB: 0xd99b52,
        tailScaleTrue: 1.35, tailScaleCompact: 1.12, swatch: "#fde68a", seed: 202
      },
      {
        id: "encke", name: "2P/Encke", searchName: "Encke",
        detail: "Comet · 2P/Encke · shortest known period",
        nucleusText: "4.8 km nucleus",
        volText: "Encke-type (3.3 yr)",
        realA: 387.5, realE: 0.848, // q = 58.9 (0.34 AU), Q = 716 (4.09 AU)
        compactPeri: 66, compactAph: 328, // Safely outside Sun (32), inside Mercury (80)
        ascNodeDeg: 334.6, incDeg: 11.8, argPeriDeg: 186.5,
        meanMotion: 0.22, phase: 1.15, speedRef: 69.2,
        nucRadiusTrue: 2.4 * kmToScene, nucRadiusCompact: 0.36, nucShape: "craggy", nucColor: 0x3f433e,
        comaInner: "rgba(210,255,235,0.94)", comaOuter: "rgba(52,211,153,0.40)",
        ionA: 0x6ee7b7, ionB: 0x0284c7, dustA: 0xecfdf5, dustB: 0xa7f3d0,
        tailScaleTrue: 0.72, tailScaleCompact: 0.62, swatch: "#6ee7b7", seed: 303
      },
      {
        id: "67p", name: "67P/Churyumov-Gerasimenko", searchName: "67P / Churyumov-Gerasimenko",
        detail: "Comet · 67P · Rosetta target",
        nucleusText: "4.1 × 3.3 × 1.8 km contact binary",
        volText: "Jupiter-family (6.44 yr)",
        realA: 606.0, realE: 0.641, // q = 217.6 (1.24 AU), Q = 994 (5.68 AU)
        compactPeri: 206, compactAph: 388,
        ascNodeDeg: 50.1, incDeg: 7.0, argPeriDeg: 12.8,
        meanMotion: 0.14, phase: 3.85, speedRef: 34.4,
        nucRadiusTrue: 2.05 * kmToScene, nucRadiusCompact: 0.42, nucShape: "snowman", nucColor: 0x4b443c,
        comaInner: "rgba(255,246,225,0.88)", comaOuter: "rgba(214,178,122,0.34)",
        ionA: 0xbae6fd, ionB: 0x38bdf8, dustA: 0xfef3c7, dustB: 0xb68d5c,
        tailScaleTrue: 0.65, tailScaleCompact: 0.56, swatch: "#e7c996", seed: 404
      },
      {
        id: "swift-tuttle", name: "109P/Swift-Tuttle", searchName: "Swift-Tuttle",
        detail: "Comet · 109P · Perseid parent body",
        nucleusText: "26 km nucleus",
        volText: "Halley-type (133 yr)",
        realA: 4565.0, realE: 0.963, // q = 168.9 (0.97 AU), Q = 8961 (51.2 AU)
        compactPeri: 168, compactAph: 885,
        ascNodeDeg: 139.4, incDeg: 113.5, argPeriDeg: 153.0,
        meanMotion: 0.028, phase: 5.75, speedRef: 42.9,
        nucRadiusTrue: 13.0 * kmToScene, nucRadiusCompact: 0.50, nucShape: "craggy", nucColor: 0x454952,
        comaInner: "rgba(224,242,254,0.92)", comaOuter: "rgba(96,165,250,0.42)",
        ionA: 0x60a5fa, ionB: 0x1e40af, dustA: 0xe2e8f0, dustB: 0x94a3b8,
        tailScaleTrue: 0.95, tailScaleCompact: 0.80, swatch: "#93c5fd", seed: 505
      },
      {
        id: "neowise", name: "C/2020 F3 (NEOWISE)", searchName: "NEOWISE",
        detail: "Comet · C/2020 F3 · long-period (6,766 yr)",
        nucleusText: "5 km nucleus",
        volText: "Long-period (6,766 yr · 716 AU aph)",
        realA: 62650.0, realE: 0.99918, // 358 AU; q = 51.4 (0.294 AU), Q = 125,249 (716 AU)
        compactPeri: 70, compactAph: 820,
        ascNodeDeg: 61.0, incDeg: 128.9, argPeriDeg: 37.3,
        meanMotion: 0.004, phase: 0.018, speedRef: 77.2,
        nucRadiusTrue: 2.5 * kmToScene, nucRadiusCompact: 0.40, nucShape: "craggy", nucColor: 0x47413c,
        comaInner: "rgba(255,244,214,0.96)", comaOuter: "rgba(251,191,36,0.38)",
        ionA: 0x7dd3fc, ionB: 0x0ea5e9, dustA: 0xfef08a, dustB: 0xeab308,
        tailScaleTrue: 1.05, tailScaleCompact: 0.88, swatch: "#fcd34d", seed: 606
      }
    ];

    const cometSparkCount = 110;
    const comets = COMET_CONFIGS.map((cfg) => {
      cfg.compactA = (cfg.compactPeri + cfg.compactAph) * 0.5;
      cfg.compactE = (cfg.compactAph - cfg.compactPeri) / (cfg.compactAph + cfg.compactPeri);
      const frameQuat = makeOrbitFrame(cfg.ascNodeDeg, cfg.incDeg, cfg.argPeriDeg);

      const group = new THREE.Group();
      const nucTex = createRegolithTextures(cfg.nucColor, cfg.seed, true);
      const nucleus = new THREE.Mesh(
        createIrregularRockGeometry(1.0, 3, cfg.seed, cfg.nucShape),
        new THREE.MeshStandardMaterial({
          map: nucTex.map, bumpMap: nucTex.bumpMap, bumpScale: 0.035,
          color: 0xffffff, roughness: 0.95, metalness: 0.02, emissive: 0x0d1014, emissiveIntensity: 0.2
        })
      );
      nucleus.scale.setScalar(cfg.nucRadiusTrue);
      group.add(nucleus);

      const comaSprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createGlowTexture(cfg.comaInner, "rgba(56,189,248,0)"),
        blending: THREE.AdditiveBlending, transparent: true, opacity: 0.86, depthWrite: false, fog: false
      }));
      comaSprite.scale.set(4.8, 4.8, 1);
      group.add(comaSprite);

      const comaOuter = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createGlowTexture(cfg.comaOuter, "rgba(38,132,248,0)"),
        blending: THREE.AdditiveBlending, transparent: true, opacity: 0.54, depthWrite: false, fog: false
      }));
      comaOuter.scale.set(12.0, 12.0, 1);
      group.add(comaOuter);

      const ionTail = createCometTailCone(68, 0.72, 4.2, true, cfg.ionA, cfg.ionB);
      const dustTail = createCometTailCone(54, 0.88, 7.2, false, cfg.dustA, cfg.dustB);
      group.add(ionTail);
      group.add(dustTail);

      const sparkPos = new Float32Array(cometSparkCount * 3);
      const sparkLife = new Float32Array(cometSparkCount);
      for (let i = 0; i < cometSparkCount; i++) sparkLife[i] = Math.random();
      const sparkGeo = new THREE.BufferGeometry();
      sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
      const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({
        map: softParticleTex, size: 0.42, color: cfg.ionA, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false
      }));
      group.add(sparks);
      scene.add(group);

      const orbitLine = createKeplerOrbitLine(cfg.ionA, 0.17, 720);
      updateKeplerOrbitLine(orbitLine, cfg.realA, cfg.realE, frameQuat, 720);
      orbitLinesGroup.add(orbitLine);

      return {
        config: cfg, group, nucleus, comaSprite, comaOuter, ionTail, dustTail,
        sparks, sparkGeo, sparkPos, sparkLife, orbitLine, frameQuat,
        currentA: cfg.realA, targetA: cfg.realA,
        currentE: cfg.realE, targetE: cfg.realE,
        currentNucRadius: cfg.nucRadiusTrue, targetNucRadius: cfg.nucRadiusTrue,
        orbitDirty: false
      };
    });

    // --- 9b. NAMED ASTEROIDS, CENTAUR & KUIPER BELT OBJECT ---
    const MINOR_CONFIGS = [
      {
        id: "vesta", name: "4 Vesta", type: "Main-Belt Asteroid (Basaltic)",
        sizeText: "525 km mean diameter", volText: "Brightest asteroid · Rheasilvia basin",
        realA: 413.4, realE: 0.089, compactPeri: 258, compactAph: 274,
        ascNodeDeg: 103.8, incDeg: 7.1, argPeriDeg: 151.2, meanMotion: 0.082, phase: 0.6,
        radiusTrue: 262.7 * kmToScene, radiusCompact: 2.3, shape: "vesta", color: 0x9b948b, roughness: 0.88, metalness: 0.08, seed: 701
      },
      {
        id: "pallas", name: "2 Pallas", type: "Main-Belt Asteroid (Carbonaceous)",
        sizeText: "512 km mean diameter", volText: "Steeply inclined (34.8°)",
        realA: 485.3, realE: 0.231, compactPeri: 252, compactAph: 316,
        ascNodeDeg: 173.1, incDeg: 34.8, argPeriDeg: 310.0, meanMotion: 0.068, phase: 2.3,
        radiusTrue: 256.0 * kmToScene, radiusCompact: 2.1, shape: "craggy", color: 0x767472, roughness: 0.94, metalness: 0.06, seed: 702
      },
      {
        id: "hygiea", name: "10 Hygiea", type: "Main-Belt Asteroid (Outer C-type)",
        sizeText: "434 km mean diameter", volText: "Dark carbonaceous outer belt",
        realA: 549.9, realE: 0.112, compactPeri: 300, compactAph: 320,
        ascNodeDeg: 283.2, incDeg: 3.8, argPeriDeg: 312.3, meanMotion: 0.056, phase: 4.1,
        radiusTrue: 217.0 * kmToScene, radiusCompact: 1.9, shape: "craggy", color: 0x5c5b5a, roughness: 0.96, metalness: 0.04, seed: 703
      },
      {
        id: "psyche", name: "16 Psyche", type: "Metallic Asteroid (M-type)",
        sizeText: "226 km mean diameter", volText: "Exposed iron-nickel core candidate",
        realA: 511.7, realE: 0.134, compactPeri: 276, compactAph: 310,
        ascNodeDeg: 150.1, incDeg: 3.1, argPeriDeg: 229.0, meanMotion: 0.062, phase: 5.0,
        radiusTrue: 113.0 * kmToScene, radiusCompact: 1.75, shape: "craggy", color: 0x9aa3ad, roughness: 0.56, metalness: 0.62, seed: 704
      },
      {
        id: "eros", name: "433 Eros", type: "Near-Earth Asteroid (S-type)",
        sizeText: "34.4 × 11.2 × 11.2 km", volText: "NEAR Shoemaker rendezvous",
        realA: 255.2, realE: 0.223, compactPeri: 186, compactAph: 246,
        ascNodeDeg: 304.3, incDeg: 10.8, argPeriDeg: 178.8, meanMotion: 0.18, phase: 1.4,
        radiusTrue: 8.42 * kmToScene, radiusCompact: 1.5, shape: "peanut", color: 0x9d8670, roughness: 0.92, metalness: 0.06, seed: 705
      },
      {
        id: "bennu", name: "101955 Bennu", type: "Near-Earth Asteroid (B-type)",
        sizeText: "490 m mean diameter", volText: "OSIRIS-REx sample return target",
        realA: 197.1, realE: 0.204, compactPeri: 150, compactAph: 206,
        ascNodeDeg: 2.1, incDeg: 6.0, argPeriDeg: 66.2, meanMotion: 0.25, phase: 3.1,
        radiusTrue: 0.245 * kmToScene, radiusCompact: 1.35, shape: "diamond", color: 0x52504e, roughness: 0.97, metalness: 0.04, seed: 706
      },
      {
        id: "itokawa", name: "25143 Itokawa", type: "Near-Earth Asteroid (S-type)",
        sizeText: "535 × 294 × 209 m", volText: "Hayabusa rubble-pile contact binary",
        realA: 231.7, realE: 0.280, compactPeri: 148, compactAph: 242,
        ascNodeDeg: 69.1, incDeg: 1.6, argPeriDeg: 162.8, meanMotion: 0.21, phase: 5.5,
        radiusTrue: 0.165 * kmToScene, radiusCompact: 1.35, shape: "peanut", color: 0x968572, roughness: 0.93, metalness: 0.05, seed: 707
      },
      {
        id: "chiron", name: "2060 Chiron", type: "Centaur (Saturn–Uranus)",
        sizeText: "215 km diameter", volText: "Exhibits faint icy comet-like coma",
        realA: 2397.5, realE: 0.379, compactPeri: 476, compactAph: 562,
        ascNodeDeg: 209.2, incDeg: 6.9, argPeriDeg: 339.6, meanMotion: 0.025, phase: 2.7,
        radiusTrue: 107.5 * kmToScene, radiusCompact: 2.5, shape: "craggy", color: 0x8999a8, roughness: 0.88, metalness: 0.05, hasHaze: true, seed: 708
      },
      {
        id: "arrokoth", name: "486958 Arrokoth", type: "Kuiper Belt Object (Contact Binary)",
        sizeText: "36 × 20 × 10 km", volText: "New Horizons target (44.6 AU)",
        realA: 7805.0, realE: 0.042, compactPeri: 825, compactAph: 855,
        ascNodeDeg: 159.0, incDeg: 2.5, argPeriDeg: 174.4, meanMotion: 0.011, phase: 0.9,
        radiusTrue: 9.2 * kmToScene, radiusCompact: 2.8, shape: "snowman", color: 0xa66e56, roughness: 0.91, metalness: 0.03, seed: 709
      }
    ];

    const minorBodies = MINOR_CONFIGS.map((cfg) => {
      cfg.compactA = (cfg.compactPeri + cfg.compactAph) * 0.5;
      cfg.compactE = (cfg.compactAph - cfg.compactPeri) / (cfg.compactAph + cfg.compactPeri);
      const frameQuat = makeOrbitFrame(cfg.ascNodeDeg, cfg.incDeg, cfg.argPeriDeg);

      const group = new THREE.Group();
      const rockTex = createRegolithTextures(cfg.color, cfg.seed, Boolean(cfg.hasHaze));
      const mesh = new THREE.Mesh(
        createIrregularRockGeometry(1.0, 3, cfg.seed, cfg.shape),
        new THREE.MeshStandardMaterial({
          map: rockTex.map,
          bumpMap: rockTex.bumpMap,
          bumpScale: 0.055,
          color: 0xdad7d2,
          roughness: cfg.roughness,
          metalness: cfg.metalness,
          emissive: cfg.color,
          emissiveIntensity: 0.06
        })
      );
      mesh.scale.setScalar(cfg.radiusTrue);
      group.add(mesh);

      if (cfg.hasHaze) {
        const haze = new THREE.Sprite(new THREE.SpriteMaterial({
          map: createGlowTexture("rgba(186,230,253,0.42)", "rgba(56,189,248,0)"),
          blending: THREE.AdditiveBlending, transparent: true, opacity: 0.42, depthWrite: false, fog: false
        }));
        haze.scale.set(9.0, 9.0, 1);
        group.add(haze);
      }
      scene.add(group);

      const orbitLine = createKeplerOrbitLine(cfg.hasHaze ? 0x7dd3fc : 0x94a3b8, 0.13, 180);
      updateKeplerOrbitLine(orbitLine, cfg.realA, cfg.realE, frameQuat, 180);
      orbitLinesGroup.add(orbitLine);

      return {
        config: cfg, group, mesh, orbitLine, frameQuat,
        currentA: cfg.realA, targetA: cfg.realA,
        currentE: cfg.realE, targetE: cfg.realE,
        currentRadius: cfg.radiusTrue, targetRadius: cfg.radiusTrue
      };
    });

    const tmpVecA = new THREE.Vector3();
    const tmpVecB = new THREE.Vector3();
    const tmpVecZ = new THREE.Vector3(0, 0, 1);

    const transitPositions=new Float32Array(120*3);
    for(let i=0;i<120;i++){transitPositions[i*3]=(Math.random()-.5)*100;transitPositions[i*3+1]=(Math.random()-.5)*70;transitPositions[i*3+2]=-Math.random()*100-5;}
    const transitGeo=new THREE.BufferGeometry();transitGeo.setAttribute('position',new THREE.BufferAttribute(transitPositions,3));
    const transitMat=new THREE.PointsMaterial({map:softParticleTex,size:.07,color:0xbecbdb,transparent:true,opacity:0,depthWrite:false,fog:false});
    const transitDust=new THREE.Points(transitGeo,transitMat);camera.add(transitDust);scene.add(camera);

    // --- 11. INJECT MINIMALIST DOM HUD & STYLES ---
    const styleEl = document.createElement("style");
    styleEl.textContent = `
      * { box-sizing: border-box; user-select: none; }
      #telemetry-hud {
        position: absolute; top: 1.25rem; left: 1.25rem; z-index: 20;
        background: rgba(4, 9, 20, 0.78); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 12px;
        padding: 0.9rem 1.15rem; color: #f1f5f9; min-width: 275px;
        box-shadow: 0 16px 36px rgba(0, 0, 0, 0.6); pointer-events: auto;
        transition: opacity 0.3s ease, transform 0.3s ease; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .hud-title { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.12em; color: #38bdf8; font-weight: 700; margin-bottom: 0.25rem; }
      .hud-target { font-size: 1.15rem; font-weight: 800; color: #ffffff; letter-spacing: -0.01em; }
      .hud-metrics { margin-top: 0.55rem; display: flex; flex-direction: column; gap: 0.22rem; }
      .hud-metric-row { display: flex; justify-content: space-between; font-size: 0.74rem; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .hud-label { color: #94a3b8; }
      .hud-val { color: #e2e8f0; font-weight: 600; min-width: 0; text-align: right; overflow-wrap: anywhere; }

      #flight-dock {
        position: absolute; bottom: 1.4rem; left: 50%; transform: translateX(-50%); z-index: 20;
        background: rgba(4, 9, 20, 0.88); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
        border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 9999px;
        padding: 0.4rem 0.65rem; display: flex; align-items: center; gap: 0.32rem;
        box-shadow: 0 20px 48px rgba(0, 0, 0, 0.7); pointer-events: auto;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        max-width: 96vw; overflow-x: auto; scrollbar-width: none;
      }
      #flight-dock::-webkit-scrollbar { display: none; }
      .dock-btn {
        background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.1);
        color: #e2e8f0; font-size: 0.74rem; font-weight: 600; padding: 0.4rem 0.75rem;
        border-radius: 9999px; cursor: pointer; display: flex; align-items: center; gap: 0.35rem;
        transition: all 0.15s ease; white-space: nowrap; outline: none;
      }
      .dock-btn:hover { background: rgba(56, 189, 248, 0.18); border-color: rgba(56, 189, 248, 0.45); color: #38bdf8; transform: translateY(-1px); }
      .dock-btn.active { background: #38bdf8; border-color: #38bdf8; color: #040914; font-weight: 700; }
      .dock-btn.accent { background: rgba(245, 158, 11, 0.16); border-color: rgba(245, 158, 11, 0.4); color: #f59e0b; }
      .dock-btn.accent:hover { background: #f59e0b; color: #040914; }
      .dock-btn.scale-toggle { border-color: rgba(56, 189, 248, 0.45); }
      .dock-btn.scale-toggle.active { background: rgba(56, 189, 248, 0.22); color: #38bdf8; }
      .dock-sep { width: 1px; height: 18px; background: rgba(255, 255, 255, 0.12); margin: 0 0.15rem; flex-shrink: 0; }

      #hover-tooltip {
        position: absolute; z-index: 25; pointer-events: none; transform: translate(-50%, -130%);
        background: rgba(4, 9, 20, 0.88); border: 1px solid #38bdf8; border-radius: 8px;
        padding: 0.3rem 0.65rem; color: #f8fafc; font-size: 0.72rem; font-weight: 600;
        display: none; white-space: nowrap; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }

      #star-chart-drawer {
        position: absolute; top: 1.25rem; right: 1.25rem; width: 340px; max-height: calc(100vh - 2.5rem);
        background: rgba(4, 9, 20, 0.90); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
        border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 16px;
        padding: 1.1rem; color: #f8fafc; z-index: 30; pointer-events: auto;
        box-shadow: 0 24px 50px rgba(0, 0, 0, 0.8); display: none; flex-direction: column; gap: 0.8rem;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .star-item {
        display: flex; justify-content: space-between; align-items: center;
        background: rgba(255, 255, 255, 0.04); border-left: 3px solid #38bdf8;
        padding: 0.55rem 0.75rem; border-radius: 6px; cursor: pointer; transition: all 0.15s ease;
        margin-bottom: 0.35rem;
      }
      .star-item:hover { background: rgba(56, 189, 248, 0.15); border-left-color: #67e8f9; transform: translateX(3px); }

      #lab-studio {
        position: absolute; inset: 0; z-index: 40; pointer-events: none;
        display: none; flex-direction: column; justify-content: space-between; padding: 1.5rem;
        background: radial-gradient(circle at center, rgba(15, 23, 42, 0.3) 0%, rgba(2, 6, 23, 0.85) 100%);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      #lab-studio.active { display: flex; pointer-events: auto; }
      .lab-header {
        background: rgba(4, 9, 20, 0.85); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 14px;
        padding: 0.85rem 1.3rem; display: flex; justify-content: space-between; align-items: center;
        max-width: 900px; margin: 0 auto; width: 100%;
      }
      .lab-body-info { display: flex; align-items: center; gap: 1rem; }
      .lab-title { font-size: 1.25rem; font-weight: 800; color: #ffffff; }
      .lab-badge { font-size: 0.7rem; font-weight: 700; background: #f59e0b; color: #040914; padding: 0.15rem 0.5rem; border-radius: 9999px; text-transform: uppercase; }

      .lab-card {
        position: absolute; right: 1.5rem; top: 6rem; width: 360px; max-height: calc(100vh - 8rem);
        background: rgba(4, 9, 20, 0.88); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
        border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 14px;
        padding: 1.2rem; color: #f8fafc; overflow-y: auto; display: flex; flex-direction: column; gap: 0.9rem;
        box-shadow: 0 20px 48px rgba(0,0,0,0.7);
      }
      .layer-selector { display: flex; flex-direction: column; gap: 0.4rem; }
      .layer-btn {
        background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 8px; padding: 0.6rem 0.8rem; text-align: left; cursor: pointer; color: #e2e8f0;
        transition: all 0.15s ease;
      }
      .layer-btn:hover { background: rgba(56, 189, 248, 0.15); border-color: #38bdf8; }
      .layer-btn.active { background: rgba(245, 158, 11, 0.2); border-color: #f59e0b; color: #fef3c7; }

      #solar-adaptation {
        position: fixed; inset: 0; z-index: 15; pointer-events: none;
        background: transparent; opacity: 0;
      }
      #telemetry-hud, #telemetry-hud .hud-target, #telemetry-hud .hud-val, #telemetry-hud .hud-label, #scale-control p {
        transition: color 0.9s ease, text-shadow 0.9s ease;
      }
      body.glare-bright #telemetry-hud, body.glare-bright #telemetry-hud .hud-target, body.glare-bright #telemetry-hud .hud-val, body.glare-bright #telemetry-hud .hud-label {
        color: #1e293b !important; text-shadow: none !important;
      }
      body.glare-bright #scale-control p { color: #334155 !important; }
      #adaptation-status {
        position: fixed; top: 26px; left: 50%; transform: translateX(-50%);
        z-index: 30; pointer-events: none; opacity: 0;
        transition: opacity 0.55s ease, color 0.9s ease;
        font: 500 11px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        letter-spacing: 0.14em; text-transform: uppercase;
        color: rgba(248, 250, 252, 0.92);
        text-align: center;
      }
      body.glare-bright #adaptation-status { color: rgba(15, 23, 42, 0.78); }
      #adaptation-bar {
        width: 112px; height: 1px; margin: 8px auto 0;
        background: currentColor; opacity: 0.25; overflow: hidden;
      }
      #adaptation-bar-fill {
        height: 100%; width: 0%; background: currentColor; opacity: 0.85;
      }
      #hotkey-hint {
        position: absolute; bottom: 4.8rem; left: 50%; transform: translateX(-50%); z-index: 20;
        font-size: 0.7rem; color: rgba(255, 255, 255, 0.45); pointer-events: none; letter-spacing: 0.04em;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
    `;
    document.head.appendChild(styleEl);

    const hudContainer = document.createElement("div");
    hudContainer.innerHTML =
      '<div id="solar-adaptation" aria-hidden="true"></div>' +
      '<div id="adaptation-status" aria-live="polite"><span id="adaptation-label">Adapting to starlight</span><div id="adaptation-bar"><div id="adaptation-bar-fill"></div></div></div>' +
      '<div id="telemetry-hud">' +
        '<div class="hud-title">Orbital Telemetry</div>' +
        '<div class="hud-target" id="hud-target-name">☉ Sol (System Origin)</div>' +
        '<div class="hud-metrics">' +
          '<div class="hud-metric-row"><span class="hud-label">Physical Radius:</span><span class="hud-val" id="hud-val-radius">696,340 km (109.3 R⊕)</span></div>' +
          '<div class="hud-metric-row"><span class="hud-label">Volume vs Earth:</span><span class="hud-val" id="hud-val-vol">1,304,000× Earth</span></div>' +
          '<div class="hud-metric-row"><span class="hud-label">Heliocentric Range:</span><span class="hud-val" id="hud-val-dist">0.000 AU</span></div>' +
          '<div class="hud-metric-row"><span class="hud-label">Orbital Velocity:</span><span class="hud-val" id="hud-val-speed">0.00 km/s</span></div>' +
          '<div class="hud-metric-row"><span class="hud-label">Solar Irradiance:</span><span class="hud-val" id="hud-val-flux">100.0%</span></div>' +
          '<div class="hud-metric-row"><span class="hud-label">Scale Mode:</span><span class="hud-val" id="hud-val-scale" style="color:#38bdf8;">True Scale (Distances & Sizes)</span></div>' +
        '</div>' +
      '</div>' +
      '<div id="hover-tooltip"></div>' +
      '<div id="flight-dock">' +
        '<button class="dock-btn active" id="dock-btn-system" title="Solar System Full Overview (Key: 0)">🌌 Full System</button>' +
        '<button class="dock-btn" id="dock-btn-inner" title="Inner Terrestrial Planets (Mercury to Mars)">☀️ Inner</button>' +
        '<div class="dock-sep"></div>' +
        '<button class="dock-btn" id="dock-btn-sun" title="Target Sun (Sol)">☉ Sun</button>' +
        '<button class="dock-btn" id="dock-btn-earth" title="Target Earth (Terra)">⊕ Earth</button>' +
        '<button class="dock-btn" id="dock-btn-mars" title="Target Mars">♂ Mars</button>' +
        '<button class="dock-btn" id="dock-btn-jupiter" title="Target Jupiter">♃ Jupiter</button>' +
        '<button class="dock-btn" id="dock-btn-saturn" title="Target Saturn">♄ Saturn</button>' +
        '<button class="dock-btn" id="dock-btn-uranus" title="Target Uranus">♅ Uranus</button>' +
        '<button class="dock-btn" id="dock-btn-neptune" title="Target Neptune">♆ Neptune</button>' +
        '<div class="dock-sep"></div>' +
        '<button class="dock-btn scale-toggle active" id="dock-btn-scale" title="Toggle Distance Scale: True AU vs Compact Orrery (Key: S)">📏 True Distances</button>' +
        '<button class="dock-btn scale-toggle active" id="dock-btn-size-scale" title="Toggle Object Sizes: True Proportional Scale vs Compact (Key: Z)">📐 Scaled Sizes</button>' +
        '<button class="dock-btn accent" id="dock-btn-lab" title="Inspect Geological Core Dissection (Key: C)">🔬 Core Lab</button>' +
        '<button class="dock-btn" id="dock-btn-stars" title="Deep Space Star Systems">✨ Stars</button>' +
        '<button class="dock-btn" id="dock-btn-comet" title="Halley\'s Comet (1P/Halley)">☄️ Comet</button>' +
        '<div class="dock-sep"></div>' +
        '<button class="dock-btn" id="dock-btn-pause" title="Pause / Resume Orbits (Key: Space)">⏸</button>' +
        '<button class="dock-btn" id="dock-btn-speed" title="Adjust Simulation Time Scale">1× Speed</button>' +
        '<button class="dock-btn" id="dock-btn-orbits" title="Toggle Keplerian Orbit Lines (Key: O)">Orbits</button>' +
        '<button class="dock-btn" id="dock-btn-sound" title="Toggle Synthesized Audio">🔊</button>' +
      '</div>' +
      '<div id="hotkey-hint">Press [Space] Pause • [S] Distances • [Z] Sizes • [C] Core Lab • [O] Orbits • [H] Hide HUD • [Click] Target Body</div>' +
      '<div id="star-chart-drawer">' +
        '<div style="display:flex; justify-content:space-between; align-items:center;">' +
          '<div style="font-size:1.05rem; font-weight:800; color:#38bdf8;">✨ Interstellar Catalog</div>' +
          '<button id="close-star-drawer" style="background:none; border:none; color:#94a3b8; font-size:1.2rem; cursor:pointer;">✕</button>' +
        '</div>' +
        '<div style="font-size:0.75rem; color:#94a3b8; line-height:1.4;">Select any prominent star system to engage interstellar warp travel.</div>' +
        '<div id="star-list-container" style="overflow-y:auto; max-height:360px;"></div>' +
      '</div>' +
      '';
    document.body.appendChild(hudContainer);

    // --- 12. RUNTIME STATE & CONTROLLER ---
    let simTime = 0;
    let timeScale = 1.0;
    let isOrbitPaused = false;
    let orbitMode = "main"; // "main" (planets & dwarfs) | "all" (include comets & asteroids) | "off"
    orbitLinesGroup.visible = true;
    let hudVisible = true;
    let inLabMode = false;
    let isTrueScale = true; // True astronomical distances by default
    let isSizeToScale = true; // True relative physical sizes by default
    let activeSystemView = "inner";

    let targetBody = null;
    let targetStar = null;
    let targetComet = null;
    let targetMinor = null;
    let targetMoon = null;
    let moonParent = null;

    let cameraDistance = 520; // Begin among the inner planets.
    let cameraPitch = 0.44;
    let cameraYaw = 0.0;
    const curLookAt = new THREE.Vector3(0, 0, 0);
    const targetLookAt = new THREE.Vector3(0, 0, 0);

    const redesign = document.createElement('style');
    redesign.textContent = `#flight-dock,#star-chart-drawer,#hotkey-hint{display:none!important}#telemetry-hud{top:auto;bottom:24px;left:24px;background:#101821;border-radius:6px;backdrop-filter:none;box-shadow:none;max-width:340px}#lab-studio{background:transparent;backdrop-filter:none}.lab-header,.lab-card{background:#101821!important;backdrop-filter:none!important;border-radius:6px!important}body:has(#lab-studio.active) #navigator{display:none}#navigator{position:fixed;left:24px;top:24px;width:min(400px,calc(100vw - 100px));z-index:35;color:#ecf2f7;font:14px 'Helvetica Neue',sans-serif}#navigator input{box-sizing:border-box;width:100%;padding:16px;background:#101821;border:1px solid #40505e;color:white;border-radius:7px;font:inherit}#matches{background:#101821;max-height:50vh;overflow:auto;border-radius:6px;margin-top:6px}#matches button{width:100%;display:flex;align-items:center;gap:16px;text-align:left;padding:12px;border:0;border-bottom:1px solid #293747;background:none;color:white;cursor:pointer}#matches button:hover,#matches button:focus{background:#24374a}#matches img{width:46px;height:46px;border-radius:50%;object-fit:cover}#matches small{display:block;color:#9eafbf;margin-top:5px}#nav-actions{display:flex;gap:8px;margin-top:10px}#nav-actions button{background:#101821;border:1px solid #40505e;color:#d7e5ef;border-radius:5px;padding:10px;cursor:pointer}#nav-brand{font:11px monospace;letter-spacing:3px;margin-bottom:12px;color:#b6c9d8}@media(max-width:600px){#telemetry-hud{max-width:220px;padding:12px;bottom:12px;left:12px}.hud-metric-row{font-size:10px}#navigator{left:12px;top:12px}.lab-card{max-width:65vw!important;max-height:40vh;overflow:auto}}`;
    redesign.textContent += `
      #lab-studio,#dock-btn-lab{display:none!important}
      #navigator{left:32px;top:32px;width:330px;font-family:'Helvetica Neue',sans-serif}
      #nav-brand{font-size:10px;letter-spacing:4px;color:#d1dce3;margin-bottom:20px}
      #navigator input{padding:17px 18px;border:1px solid #ffffff20;background:#0d131beF;border-radius:12px;font-size:13px;box-shadow:0 8px 32px #0005;outline:none}
      #navigator input:focus{border-color:#93b7cc;box-shadow:0 0 0 3px #93b7cc15}
      #matches{padding:6px;background:#101720;border:1px solid #ffffff18;border-radius:12px;max-height:calc(100vh - 270px);box-shadow:0 20px 60px #0008}
      #matches button{padding:12px 10px;border:0;border-radius:8px;gap:14px;font-size:13px;transition:background .15s}
      #matches img{width:44px;height:44px;box-shadow:inset -8px 0 12px #0008}
      #matches small{font-size:10px;letter-spacing:.3px;line-height:1.5}
      #matches button:not(:has(img)):before{content:'✦';display:grid;place-items:center;width:44px;height:44px;flex-shrink:0;color:#e5d4b0;background:#1b2634;border-radius:50%;font-size:25px}
      #nav-actions{gap:16px;margin:16px 4px}#nav-actions button{padding:0;border:0;background:none;color:#94a8b8;font-size:11px}#nav-actions button:hover{color:white}
      #telemetry-hud{left:36px;bottom:36px;top:auto;min-width:0;width:290px;background:none!important;border:0!important;box-shadow:none!important;padding:0;border-radius:0;pointer-events:none}
      .hud-title{font-size:9px;color:#8fa4b6;letter-spacing:3px;margin-bottom:12px}.hud-target{font-size:26px;font-weight:400;letter-spacing:-.7px}.hud-metrics{margin-top:18px;gap:10px}.hud-metric-row{font:11px 'Helvetica Neue',sans-serif;gap:20px;line-height:1.6}.hud-label{color:#8195a6}.hud-val{font-weight:400;text-align:right;color:#cbd7df}.hud-metric-row:nth-child(2),.hud-metric-row:nth-child(5),.hud-metric-row:nth-child(6){display:none}
      #hover-tooltip{background:#101720;border:1px solid #ffffff25;border-radius:6px;box-shadow:none;font:11px 'Helvetica Neue',sans-serif}
      @media(max-width:600px){#navigator{left:20px;top:24px;width:calc(100vw - 90px)}#telemetry-hud{left:24px;bottom:28px;width:240px}.hud-target{font-size:23px}#matches{max-height:45vh}}
    `;
    redesign.textContent += `#navigator{left:auto!important;right:32px}#search-key{position:absolute;right:12px;top:51px;color:#8298aa;font:10px monospace;pointer-events:none}#navigator input{padding-right:75px}#nav-actions{flex-wrap:wrap}#matches{overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;-webkit-overflow-scrolling:touch}#matches[hidden],#close-search[hidden]{display:none!important}#close-search{display:block;margin:6px 0 0 auto;padding:7px 12px;border:1px solid #40505e;border-radius:7px;background:#101821;color:#e2e8f0;cursor:pointer}#image-credit{position:fixed;bottom:14px;right:24px;color:#7890a1;font:9px monospace;max-width:45vw;text-align:right;pointer-events:none}@media(max-width:600px){#navigator{right:20px}#image-credit{font-size:8px;max-width:40vw}}`;
    document.head.append(redesign);
    const nav=document.createElement('div');nav.id='navigator';nav.innerHTML='<button id="search-toggle" aria-label="Search destinations" aria-expanded="false" title="Search (⌘K)"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg></button><div id="search-panel" hidden><input aria-label="Search destinations" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="matches" placeholder="Find a planet, comet, asteroid or star" autocomplete="off"><button id="close-search" type="button" aria-label="Close search">×</button><div id="matches" role="listbox" aria-label="Destinations" hidden></div><div id="search-hint">↑ ↓ Navigate <span>↵ Select</span> <span>esc Close</span></div><div id="nav-actions"><button id="nav-home">Solar system</button><button id="nav-orbits" aria-pressed="true">Orbits: Main</button><button id="nav-audio">Sound on</button><input id="nav-volume" type="range" min="0" max="1" step="0.02" value="0.72" aria-label="Volume" title="Ambient volume"></div></div>';
    document.body.append(nav);
    redesign.textContent += `#nav-actions{align-items:center;justify-content:space-between;gap:10px}#nav-volume{width:68px!important;height:18px;flex:0 0 68px;padding:0!important;margin:0!important;border:0!important;background:transparent!important;box-shadow:none!important;accent-color:#8ec5e6;cursor:pointer;opacity:0.78;vertical-align:middle}#nav-volume:hover{opacity:1}`;
    nav.querySelector('#nav-volume').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      setAudioVolume(v);
      if (v > 0 && !soundEnabled) {
        setSoundEnabled(true);
        const ab = document.getElementById('nav-audio');
        if (ab) ab.textContent = 'Sound on';
      }
    });
    const search=nav.querySelector('input'),matches=nav.querySelector('#matches'),closeSearch=nav.querySelector('#close-search');
    const searchPanel=nav.querySelector('#search-panel'),searchToggle=nav.querySelector('#search-toggle');
    function openSearch(){search.value='';searchPanel.hidden=false;searchToggle.hidden=true;searchToggle.setAttribute('aria-expanded','true');search.focus();showSearch();}
    searchToggle.onclick=openSearch;
    function hideSearch(){search.removeAttribute('aria-activedescendant');matches.hidden=true;searchPanel.hidden=true;searchToggle.hidden=false;searchToggle.setAttribute('aria-expanded','false');search.setAttribute('aria-expanded','false');}
    const ICON_PAUSE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
    const ICON_PLAY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.8v14.4a1 1 0 0 0 1.52.85l11.2-7.2a1 1 0 0 0 0-1.7L8.52 3.95A1 1 0 0 0 7 4.8z"/></svg>';
    const ICON_ORBIT = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v5h-5"/></svg>';
    const ICON_PAN = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M2 12h20"/><path d="m9 5 3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/></svg>';
    const controls=document.createElement('div'); controls.id='camera-controls';
    controls.innerHTML =
      '<div class="hud-seg" id="orbit-mode-group" role="group" aria-label="Orbit lines" title="Orbit lines (Key: O)">' +
        '<button type="button" data-orbit="main" aria-pressed="true" title="Planets and dwarf planets (O)">Main</button>' +
        '<button type="button" data-orbit="all" aria-pressed="false" title="Include comets and asteroids (O)">All</button>' +
        '<button type="button" data-orbit="off" aria-pressed="false" title="Hide orbit lines (O)">Off</button>' +
      '</div>' +
      '<div class="hud-seg hud-icon-rail">' +
        '<button id="camera-orbit" type="button" title="Rotate: drag" aria-label="Rotate camera" aria-pressed="true">' + ICON_ORBIT + '</button>' +
        '<button id="camera-pan" type="button" title="Pan: Shift-drag or Shift-scroll" aria-label="Pan camera" aria-pressed="false">' + ICON_PAN + '</button>' +
        '<span class="hud-rail-sep" aria-hidden="true"></span>' +
        '<button id="time-toggle" type="button" title="Pause time (Space)" aria-label="Pause time" aria-pressed="false">' + ICON_PAUSE + '</button>' +
      '</div>';
    document.body.append(controls);
    const orbitModeGroup = controls.querySelector('#orbit-mode-group');
    function updateOrbitUi() {
      const label = orbitMode === "main" ? "Main" : orbitMode === "all" ? "All" : "Off";
      orbitModeGroup.querySelectorAll('button').forEach(btn => {
        btn.setAttribute("aria-pressed", String(btn.dataset.orbit === orbitMode));
      });
      const navOrbits = document.getElementById("nav-orbits");
      if (navOrbits) {
        navOrbits.textContent = `Orbits: ${label}`;
        navOrbits.setAttribute("aria-pressed", String(orbitMode !== "off"));
      }
      const dockOrbits = document.getElementById("dock-btn-orbits");
      if (dockOrbits) {
        dockOrbits.style.opacity = orbitMode === "off" ? "0.5" : "1";
        dockOrbits.textContent = `Orbits: ${label}`;
      }
    }
    function setOrbitMode(next) {
      orbitMode = next;
      orbitLinesGroup.visible = orbitMode !== "off";
      updateOrbitUi();
    }
    function cycleOrbitMode() {
      const order = ["main", "all", "off"];
      setOrbitMode(order[(order.indexOf(orbitMode) + 1) % order.length]);
    }
    orbitModeGroup.querySelectorAll('button').forEach(btn => {
      btn.onclick = () => { setOrbitMode(btn.dataset.orbit); playTone(420, 0.1, "sine", 0.04); };
    });
    ['orbit','pan'].forEach(mode=>controls.querySelector('#camera-'+mode).onclick=()=>{navigationMode=mode;['orbit','pan'].forEach(m=>controls.querySelector('#camera-'+m).setAttribute('aria-pressed',String(m===mode)));});
    redesign.textContent += `#telemetry-hud{top:24px!important;bottom:auto!important;left:24px!important;max-width:min(300px,55vw);max-height:45vh;overflow:auto}#navigator{top:24px!important;right:24px!important;width:auto!important;max-width:calc(100vw - 48px)}#search-panel{width:min(330px,calc(100vw - 48px));position:relative}#search-panel[hidden],#search-toggle[hidden]{display:none!important}#search-panel input{padding-right:44px}#search-toggle{width:36px;height:36px;border:1px solid rgba(255,255,255,0.12);background:rgba(11,16,24,0.72);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);color:rgba(232,240,247,0.88);border-radius:10px;cursor:pointer;display:grid;place-items:center;transition:background .15s,border-color .15s,color .15s}#search-toggle:hover{background:rgba(255,255,255,0.12);color:#fff}#search-toggle svg{width:16px;height:16px}#close-search{position:absolute;top:5px;right:5px;margin:0;border:0;background:transparent;font-size:22px}#camera-controls{position:fixed;bottom:24px;right:24px;display:flex;align-items:center;gap:8px;z-index:40}.hud-seg{display:inline-flex;align-items:center;gap:2px;height:36px;padding:3px;border-radius:10px;background:rgba(11,16,24,0.72);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,0.12);box-shadow:0 8px 24px rgba(0,0,0,0.34)}.hud-seg button{height:28px;padding:0 11px;border:0;border-radius:7px;background:transparent;color:rgba(203,215,226,0.72);font:500 12px/1 -apple-system,BlinkMacSystemFont,'Helvetica Neue',sans-serif;letter-spacing:-0.01em;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:background .14s,color .14s}.hud-seg button:hover{color:#fff;background:rgba(255,255,255,0.06)}.hud-seg button[aria-pressed=true]{background:rgba(255,255,255,0.15);color:#f5f8fb;box-shadow:0 1px 2px rgba(0,0,0,0.32)}.hud-seg button:focus-visible,#search-toggle:focus-visible{outline:1.5px solid rgba(165,214,232,0.85);outline-offset:2px}.hud-icon-rail button{width:30px;padding:0}.hud-rail-sep{width:1px;height:16px;margin:0 2px;background:rgba(255,255,255,0.12)}#image-credit,#nav-brand,#search-key,.hud-title{display:none!important}`;
    redesign.textContent += `#matches button[aria-selected=true]{background:#263d50;box-shadow:inset 3px 0 #a5d6e8}#matches button:focus-visible,#search-toggle:focus-visible,#close-search:focus-visible,#nav-actions button:focus-visible{outline:2px solid #a5d6e8;outline-offset:2px}#search-hint{display:flex;gap:14px;padding:9px 5px 0;color:#91a6b7;font:10px monospace}#search-hint span:last-child{margin-left:auto}.search-empty{padding:18px 12px;color:#aebfcb;font-size:12px;line-height:1.5}#matches{max-height:min(50vh,440px)}#matches button span{min-width:0}#matches button small{overflow-wrap:anywhere}`;
    closeSearch.onclick=()=>{hideSearch();searchToggle.focus();};
    document.addEventListener('pointerdown',e=>{if(!nav.contains(e.target))hideSearch();});
    nav.addEventListener('keydown',e=>{if(e.key==='Escape'){hideSearch();searchToggle.focus();e.stopPropagation();}});
    document.getElementById('nav-audio').onclick = (e) => {
      setSoundEnabled(!soundEnabled);
      e.target.textContent = soundEnabled ? 'Sound on' : 'Sound off';
      if (soundEnabled) playTone(440, 0.2);
    };
    window.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'||e.key==='/'&&!e.target.matches?.('input,textarea')){e.preventDefault();openSearch();search.select();}});


    const scaleControl=document.createElement('div');
    scaleControl.id='scale-control';
    scaleControl.innerHTML='<div class="hud-seg" role="group" aria-label="Solar system scale"><button type="button" data-scale="true" aria-pressed="true" title="Proportional sizes and distances · original orbital motion">True Scale</button><button type="button" data-scale="illustrated" aria-pressed="false" title="Enlarged planets · compressed orbits · accelerated outer planets">Illustrated</button></div><p id="scale-description">Proportional sizes and distances · original orbital motion</p>';
    document.body.append(scaleControl);
    redesign.textContent += `#scale-control{position:fixed;left:24px;bottom:24px;z-index:40;max-width:calc(100vw - 48px)}#scale-description{display:none!important}@media(max-width:640px){#scale-control{left:14px;bottom:58px}#camera-controls{right:14px;bottom:14px}.hud-seg button{padding:0 9px;font-size:11px}}`;
    scaleControl.querySelectorAll('button').forEach(button=>button.onclick=()=>setScaleMode(button.dataset.scale==='true'));

    // Slight visual polish to the original 4-corner UI without changing its layout or feel.
    redesign.textContent += `#telemetry-hud{background:none!important;text-shadow:0 1px 12px rgba(0,0,0,0.75)}.hud-target{letter-spacing:-0.02em}#search-panel{background:rgba(10,16,25,0.88);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,0.14);border-radius:14px;padding:10px}#matches{background:transparent!important;border:0!important;box-shadow:none!important}`;
    // Add exoplanets from star systems into catalog with tracking targets.
    const exoCatalogColors = { ocean: "#5f9fd4", lava: "#c85a32", ice: "#cbdce8", rocky: "#a08b78" };
    const planetSwatchColors = { ceres: "#8f8b84", pluto: "#c8a386", haumea: "#dcd8d2", makemake: "#b4785a", eris: "#e4e2dc", sun: "#fff0b8" };
    const catalog = PLANET_CONFIGS.map(cfg => ({
      name: cfg.name, detail: cfg.type, texture: cfg.texFile || null,
      swatch: planetSwatchColors[cfg.id] || null, isStar: cfg.id === "sun", ringed: Boolean(cfg.hasRings || cfg.hasHaumeaRing),
      go: () => flyToPlanet(cfg.id)
    }));
    celestialMeshes.forEach(body => body.moonMeshes.forEach(moon => catalog.push({
      name: moon.config.name, detail: 'Moon of ' + body.config.name + ' · illustrative orbit',
      swatch: moon.config.id === "charon" ? "#8b837d" : moon.config.id === "titan" ? "#cf9548" : "#b8b4ae",
      go: () => flyToMoon(body, moon)
    })));
    FAMOUS_STARS.forEach(st => catalog.push({
      name: st.name, detail: st.spec + ' · ' + st.dist, swatch: st.colorCss, isStar: true,
      go: () => flyToStar(st)
    }));
    function getExoDestination(eObj) {
      if (!eObj._exoDest) {
        eObj._exoDest = {
          name: eObj.cfg.name, pos: new THREE.Vector3(), isExo: true, exoRef: eObj,
          spec: 'Exoplanet · ' + eObj.star.name, dist: eObj.star.dist,
          desc: 'Orbiting exoplanet illuminated by ' + eObj.star.name + '.'
        };
      }
      return eObj._exoDest;
    }
    function flyToExoplanet(eObj) {
      const exoDest = getExoDestination(eObj);
      eObj.mesh.getWorldPosition(exoDest.pos);
      flyToStar(exoDest);
      cameraDistance = Math.max(12, eObj.cfg.r * 5.2);
    }
    stellarGlows.forEach(stObj => {
      stObj.exoMeshes.forEach(eObj => {
        if (!eObj.cfg?.name) return;
        const exoDest = getExoDestination(eObj);
        catalog.push({
          name: eObj.cfg.name, detail: exoDest.spec,
          swatch: exoCatalogColors[eObj.cfg.style] || "#8fa5ba",
          go: () => flyToExoplanet(eObj)
        });
      });
    });
    const spacecraft = [];
    [['Voyager 1', 22000, 0.3], ['Voyager 2', 20000, 2.1], ['Parker Solar Probe', 45, 4.2]].forEach(([name, distance, angle]) => {
      const group = new THREE.Group();
      const metal=new THREE.MeshBasicMaterial({color:0xabb2b7});
      const white=new THREE.MeshBasicMaterial({color:0xe3e2db,side:THREE.DoubleSide});
      const dark=new THREE.MeshBasicMaterial({color:0x24364a,side:THREE.DoubleSide});
      function part(geometry,material,x,y,z){const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);group.add(mesh);return mesh;}
      if(name==='Parker Solar Probe'){
        // Recognizable heat shield, instrument bus, and paired solar arrays.
        const shield=part(new THREE.CylinderGeometry(.78,.78,.12,32),white,0,0,.6);shield.rotation.x=Math.PI/2;
        part(new THREE.BoxGeometry(.7,.55,.65),metal,0,0,0);
        [-1,1].forEach(side=>{const panel=part(new THREE.BoxGeometry(.85,.04,.45),dark,side*.75,0,-.1);panel.rotation.z=side*.16;});
        part(new THREE.CylinderGeometry(.018,.018,1.1,8),metal,0,.65,0);
      } else {
        // Voyager 1 and 2 share the same spacecraft design: dish and long booms.
        part(new THREE.CylinderGeometry(.42,.42,.35,8),metal,0,0,0);
        const dish=part(new THREE.ConeGeometry(.8,.35,32,1,true),white,0,0,.35);dish.rotation.x=Math.PI/2;
        const boom=part(new THREE.CylinderGeometry(.018,.018,1.8,8),metal,1,0,0);boom.rotation.z=Math.PI/2;
        part(new THREE.CylinderGeometry(.11,.11,.35,10),metal,1.8,0,0).rotation.z=Math.PI/2;
        const aerial=part(new THREE.CylinderGeometry(.009,.009,2.2,6),metal,-.3,1.05,0);aerial.rotation.z=.3;
      }
      // The atlas positions are schematic. Show an enlarged model only while
      // selected; otherwise this toy-sized proxy overwhelms real-scale planets.
      group.visible=false;
      group.position.set(Math.cos(angle)*distance, distance * 0.06, Math.sin(angle)*distance); scene.add(group);
      const destination = {name, pos:group.position, spec:'Spacecraft', dist:'Schematic position', desc:'Enlarged illustrative model and schematic position; not live tracking.'};
      spacecraft.push({group, destination});
      catalog.push({name, detail:'Spacecraft · schematic position', go:()=>{flyToStar(destination);cameraDistance=6;}});
    });
    catalog.push({name:'Milky Way · Galactic panorama',detail:'Our galaxy · ESO photographic sky',texture:'milky-way.jpg',go:()=>{flyToSystemOverview();cameraPitch=.2;cameraYaw=1.8;}});
    catalog.push({name:'Asteroid Belt',detail:'Main belt · 2.2–3.2 AU between Mars & Jupiter',swatch:'#a89f94',kind:'belt',go:flyToAsteroidBelt});
    catalog.push({name:'Jupiter Trojans',detail:'L4 Greek & L5 Trojan swarms · 5.2 AU',swatch:'#9c8875',kind:'belt',go:flyToTrojans});
    catalog.push({name:'Kuiper Belt',detail:'Icy outer ring · 30–50 AU beyond Neptune',swatch:'#7da2c8',kind:'belt',go:flyToKuiperBelt});
    comets.forEach(c => {
      catalog.push({name:c.config.searchName,detail:c.config.detail,swatch:c.config.swatch,kind:'comet',go:()=>flyToComet(c)});
    });
    minorBodies.forEach(m => {
      catalog.push({name:m.config.name,detail:m.config.type,swatch:'#'+m.config.color.toString(16).padStart(6,'0'),kind:'asteroid',go:()=>flyToMinor(m)});
    });
    redesign.textContent += `#matches button .search-dot{width:40px;height:40px;border-radius:50%;flex-shrink:0;box-shadow:inset -7px -5px 12px rgba(0,0,0,0.52);position:relative}#matches button .search-dot.star{box-shadow:0 0 10px currentColor,inset 0 0 8px rgba(255,255,255,0.85)}#matches button .search-dot.ringed::after{content:"";position:absolute;left:-6px;right:-6px;top:15px;height:10px;border:2px solid rgba(242,228,194,0.72);border-radius:50%;transform:rotate(-16deg)}#matches button .search-dot.comet{width:18px;height:18px;margin:11px;box-shadow:0 0 10px currentColor}#matches button .search-dot.comet::after{content:"";position:absolute;left:8px;top:50%;width:22px;height:8px;transform:translateY(-50%) rotate(-24deg);transform-origin:left center;background:linear-gradient(90deg,currentColor,transparent);opacity:0.78;border-radius:4px;pointer-events:none}#matches button .search-dot.asteroid{width:32px;height:30px;margin:4px;border-radius:42% 58% 51% 49% / 47% 39% 61% 53%}#matches button .search-dot.belt{background:transparent!important;border:5px dotted currentColor;box-shadow:none;width:36px;height:36px;margin:2px;opacity:0.85}#matches button:not(:has(img)):before{content:none!important}#search-count{color:#7e95a8;font:10px monospace;margin-left:auto}`;
    // Ranked fuzzy search supporting prefixes, word starts, subsequences & small typos.
    function editDist1(a, b) {
      if (Math.abs(a.length - b.length) > 2) return 99;
      const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
      for (let j = 1; j <= b.length; j++) {
        let prev = dp[0]; dp[0] = j;
        for (let i = 1; i <= a.length; i++) {
          const tmp = dp[i];
          dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
          prev = tmp;
        }
      }
      return dp[a.length];
    }
    function fuzzyScore(rawQ, entry) {
      const q = rawQ.trim().toLowerCase();
      if (!q) return 1;
      const name = entry.name.toLowerCase();
      const hay = name + ' ' + (entry.detail || '').toLowerCase();
      if (name === q) return 1000;
      if (name.startsWith(q)) return 850 - name.length;
      const wordIdx = name.split(/[\s\-·()]+/).findIndex(w => w.startsWith(q));
      if (wordIdx >= 0) return 720 - wordIdx * 20;
      const subIdx = name.indexOf(q);
      if (subIdx >= 0) return 600 - subIdx * 4;
      if (hay.includes(q)) return 460;
      // Subsequence match (e.g. "trp1", "hlly", "plto", "acen")
      let qi = 0, streak = 0, score = 0;
      for (let i = 0; i < hay.length && qi < q.length; i++) {
        if (hay[i] === q[qi]) {
          streak++;
          score += 12 + streak * 6 + (i < name.length ? 8 : 0);
          qi++;
        } else streak = 0;
      }
      if (qi === q.length) return 220 + score;
      // Typo tolerance on name tokens (e.g. "satrn", "mercry", "plto")
      if (q.length >= 3) {
        const tokens = name.split(/[\s\-·()]+/).filter(Boolean);
        let best = 99;
        tokens.forEach(tok => {
          const slice = tok.length > q.length + 1 ? tok.slice(0, q.length + 1) : tok;
          best = Math.min(best, editDist1(q, slice));
        });
        if (best === 1) return 320;
        if (best === 2 && q.length >= 5) return 180;
      }
      return 0;
    }

    let searchResults = [], activeResult = -1;
    function setActiveResult(index) {
      if (!searchResults.length) return;
      activeResult = (index + searchResults.length) % searchResults.length;
      const options = matches.querySelectorAll('[role="option"]');
      options.forEach((option, i) => option.setAttribute('aria-selected', String(i === activeResult)));
      const active = options[activeResult];
      if (active) {
        search.setAttribute('aria-activedescendant', active.id);
        active.scrollIntoView({ block: 'nearest' });
      }
    }
    function selectResult(index) { if (!searchResults[index]) return; searchResults[index].go(); hideSearch(); searchToggle.focus(); }
    function showSearch() {
      matches.replaceChildren(); matches.hidden = false; search.setAttribute('aria-expanded', 'true');
      const query = search.value.trim();
      searchResults = catalog
        .map(c => ({ c, s: fuzzyScore(query, c) }))
        .filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 28)
        .map(x => x.c);
      activeResult = -1; search.removeAttribute('aria-activedescendant');
      if (!searchResults.length) {
        const empty = document.createElement('p'); empty.className = 'search-empty';
        empty.textContent = 'No match for “' + query + '”. Try a planet, comet, asteroid, belt, or star.';
        matches.append(empty); return;
      }
      searchResults.forEach((c, i) => {
        const button = document.createElement('button'); button.type = 'button'; button.id = 'destination-option-' + i;
        button.setAttribute('role', 'option'); button.setAttribute('aria-selected', 'false'); button.tabIndex = -1;
        if (c.texture) {
          const img = document.createElement('img'); img.src = TEXTURE_LOCAL + c.texture; img.alt = '';
          img.onerror = () => { const dot = document.createElement('span'); dot.className = 'search-dot' + (c.isStar ? ' star' : ''); dot.style.background = c.swatch || '#9ab4cc'; img.replaceWith(dot); };
          button.append(img);
        } else {
          const dot = document.createElement('span');
          dot.className = 'search-dot' + (c.isStar ? ' star' : '') + (c.ringed ? ' ringed' : '') + (c.kind ? ' ' + c.kind : '');
          const col = c.swatch || (c.name.includes('Voyager') || c.name.includes('Parker') ? '#d8b468' : '#a8bdd2');
          dot.style.background = col; dot.style.color = col;
          button.append(dot);
        }
        const label = document.createElement('span'); label.textContent = c.name;
        const small = document.createElement('small'); small.textContent = c.detail;
        label.append(small); button.append(label);
        button.onpointermove = () => { if (activeResult !== i) setActiveResult(i); };
        button.onclick = (ev) => { ev.stopPropagation(); selectResult(i); };
        matches.append(button);
      });
      // Automatically highlight the best match so Enter jumps immediately.
      setActiveResult(0);
    }
    search.oninput=showSearch;search.onfocus=()=>{if(matches.hidden)showSearch();};
    search.onkeydown=e=>{
      if(e.key!=='Escape')e.stopPropagation();
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setActiveResult(activeResult<0?(e.key==='ArrowDown'?0:searchResults.length-1):activeResult+(e.key==='ArrowDown'?1:-1));}
      else if(e.key==='Enter'){e.preventDefault();selectResult(activeResult<0?0:activeResult);}
    };
    document.getElementById('nav-home').onclick=flyToSystemOverview;
    function toggleTime() {
      isOrbitPaused=!isOrbitPaused;
      const button=controls.querySelector('#time-toggle');
      button.innerHTML=isOrbitPaused?ICON_PLAY:ICON_PAUSE;
      button.setAttribute('aria-pressed',String(isOrbitPaused));
      button.setAttribute('aria-label',isOrbitPaused?'Play time':'Pause time');
      button.title=(isOrbitPaused?'Play':'Pause')+' time (Space)';
    }
    controls.querySelector('#time-toggle').onclick=toggleTime;
    document.getElementById('nav-orbits').onclick=()=>{cycleOrbitMode();};

    const freeFocus=new THREE.Vector3(); let freeFlight=false, orbitGesture=false;
    const panOffset = new THREE.Vector3();
    let navigationMode = 'orbit';
    let travel = null;
    const orbitOffset=new THREE.Vector3();
    const lookMatrix=new THREE.Matrix4();
    const flightQuaternion=new THREE.Quaternion();
    const renderPan=new THREE.Vector3();
    const smoothStep=t=>t*t*t*(t*(t*6-15)+10);
    function beginTravel() {
      pendingStar=null;adaptationStart=-Infinity;
      const tip = document.getElementById("hover-tooltip");
      if (tip) tip.style.display = "none";
      panOffset.set(0,0,0);
      travel = { start: camera.position.clone(), look: curLookAt.clone(), rotation:camera.quaternion.clone(), age: 0, duration: null, phase:'aim' };
      renderPan.set(0,0,0);
    }
    function interruptTravel() {
      if(!travel)return;
      activeTravelSpan = 0;
      setTravelAudio(false, 0, 0);
      // Rebase the controller at the actual in-flight pose, not its destination.
      const offset=camera.position.clone().sub(curLookAt);
      cameraDistance=Math.max(.00005,offset.length());
      cameraYaw=Math.atan2(offset.x,offset.z);
      cameraPitch=Math.asin(THREE.MathUtils.clamp(offset.y/cameraDistance,-1,1));
      freeFocus.copy(curLookAt);freeFlight=true;
      panOffset.set(0,0,0);renderPan.set(0,0,0);
      orbitOffset.copy(offset);travel=null;pendingStar=null;
    }
    function panView(dx, dy) {
      const scale = 2 * cameraDistance * Math.tan(camera.fov * Math.PI / 360) / innerHeight;
      const offset = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0).multiplyScalar(-dx*scale)
        .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1),dy*scale);
      if (!freeFlight && (targetBody || targetStar || targetComet || targetMinor)) {
        panOffset.add(offset).clampLength(0, cameraDistance * 0.45);
      } else {
        if (!freeFlight) freeFocus.copy(curLookAt);
        freeFlight=true; freeFocus.add(offset);
      }
    }
    function focusRadius() {
      return freeFlight ? 0 : targetBody ? (targetBody.config.id === 'sun' ? (isSizeToScale ? sunCfg.scaleRadius : sunCfg.compactRadius) * 2.0 : targetBody.config.scaleRadius * (targetBody.currentSizeScale || 1) * (targetBody.config.hasRings ? 2.35 : 1)) : targetMoon ? targetMoon.config.scaleRadius : targetComet ? targetComet.currentNucRadius * 1.4 : targetMinor ? targetMinor.currentRadius * 1.4 : targetStar?.isStar ? (targetStar.radius || 30) * 2.0 : targetStar ? 1 : 0;
    }
    function zoomView(delta, x=innerWidth/2, y=innerHeight/2) {
      const oldDistance=cameraDistance;
      const radius=focusRadius();
      cameraDistance = Math.max(Math.max(1e-7,radius*2.5), Math.min(250000,cameraDistance*Math.exp(delta*.003)));
      if (!targetMoon) {
        const scale = 2*(oldDistance-cameraDistance)*Math.tan(camera.fov*Math.PI/360)/innerHeight;
        const offset = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0).multiplyScalar((x-innerWidth/2)*scale)
          .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1),-(y-innerHeight/2)*scale);
        if(!freeFlight&&(targetBody||targetStar||targetComet||targetMinor))panOffset.add(offset).clampLength(0,cameraDistance*.45);
        else {if(!freeFlight)freeFocus.copy(curLookAt);freeFlight=true;freeFocus.add(offset);}
      }
    }


    // --- 13. SCALE MODE TOGGLES ---
    function updateHudScaleText() {
      const hudScaleEl=document.getElementById('hud-val-scale');
      if(hudScaleEl) hudScaleEl.textContent=isTrueScale?'True Scale':'Illustrated View · exaggerated sizes, spacing and motion';
    }

    function setScaleMode(trueScale) {
      if(isTrueScale===trueScale && isSizeToScale===trueScale)return;
      isTrueScale=trueScale;
      isSizeToScale=trueScale;
      celestialMeshes.forEach(item=>{
        item.targetDist=trueScale?item.config.realDist:item.config.compactDist;
        // Illustrated periods run from about 24 to 70 seconds. This deliberately
        // compresses orbital time differences, rather than implying Kepler scaling.
        item.speedMult=trueScale?item.config.realSpeed:Math.sqrt(item.config.speed)*1.4;
        item.targetSizeScale=trueScale?1:item.config.compactRadius/item.config.scaleRadius;
      });
      targetBeltBlend = trueScale ? 0.0 : 1.0;
      comets.forEach(c => {
        c.targetA = trueScale ? c.config.realA : c.config.compactA;
        c.targetE = trueScale ? c.config.realE : c.config.compactE;
        c.targetNucRadius = trueScale ? c.config.nucRadiusTrue : c.config.nucRadiusCompact;
      });
      minorBodies.forEach(m => {
        m.targetA = trueScale ? m.config.realA : m.config.compactA;
        m.targetE = trueScale ? m.config.realE : m.config.compactE;
        m.targetRadius = trueScale ? m.config.radiusTrue : m.config.radiusCompact;
      });
      scaleControl.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String((button.dataset.scale==='true')===trueScale)));
      document.getElementById('scale-description').textContent=trueScale?'Proportional sizes and distances · original orbital motion':'Enlarged planets · compressed orbits · accelerated outer planets';
      updateHudScaleText();
      // Reframe the complete system so the new spacing is immediately useful.
      // Explicitly return to the existing inner-system view for True Scale.
      if(trueScale)flyToInnerSystem();else flyToSystemOverview();
    }
    function toggleDistanceScale(){setScaleMode(!isTrueScale);}
    function toggleSizeScale(){setScaleMode(!isTrueScale);}

    // --- 14. FLIGHT TRANSITIONS & INTERACTION ---
    function flyToPlanet(id) {
      beginTravel();
      targetMoon = null;
      moonParent = null;
      freeFlight=false;
      if (inLabMode) exitLabMode();
      playWarpSound();
      targetStar = null;
      targetComet = null;
      targetMinor = null;

      if (id === "sun") {
        targetBody = { config: PLANET_CONFIGS[0], group: sunGroup, radius: sunCfg.scaleRadius, currentDist: 0 };
        cameraDistance = Math.max(sunCfg.scaleRadius * 13, isSizeToScale ? 12 : 340);
        cameraPitch = 0.22;
      } else {
        const match = celestialMeshes.find(function (m) { return m.config.id === id; });
        if (!match) return;
        targetBody = match;
        const curR = isSizeToScale ? match.config.scaleRadius : match.config.compactRadius;
        cameraDistance = Math.max(0.002, curR * 4.2);
        cameraPitch = 0.22;
        const curAngle = Math.atan2(match.group.position.x, match.group.position.z);
        cameraYaw = curAngle + Math.PI - 0.90;
      }

      updateDockActive(id);
    }

    function illustratedOverviewDistance(){return 2100*Math.max(1,0.9/camera.aspect);}

    function flyToSystemOverview() {
      beginTravel();
      targetMoon = null;
      moonParent = null;
      freeFlight=false;
      if (inLabMode) exitLabMode();
      playWarpSound();
      targetBody = null;
      targetStar = null;
      targetComet = null;
      targetMinor = null;
      activeSystemView = "system";
      cameraDistance = isTrueScale ? 7800 : illustratedOverviewDistance();
      cameraPitch = 0.52;
      updateDockActive("system");
    }

    function flyToInnerSystem() {
      beginTravel();
      targetMoon = null;
      moonParent = null;
      freeFlight = false;
      if (inLabMode) exitLabMode();
      playWarpSound();
      targetBody = null;
      targetStar = null;
      targetComet = null;
      targetMinor = null;
      activeSystemView = "inner";
      cameraDistance = isTrueScale ? 520 : 380;
      cameraPitch = 0.44;
      updateDockActive("inner");
    }

    function flyToComet(cometObj) {
      const c = cometObj && cometObj.group ? cometObj : comets[0];
      beginTravel();
      targetMoon = null;
      moonParent = null;
      freeFlight = false;
      if (inLabMode) exitLabMode();
      playWarpSound();
      targetBody = null;
      targetStar = null;
      targetMinor = null;
      targetComet = c;
      const ang = Math.atan2(c.group.position.x, c.group.position.z);
      // Frame the whole comet (coma + sweeping ion & dust tails) as one cohesive object.
      // Users can still zoom manually all the way in to inspect the true-scale nucleus.
      const tailScale = isTrueScale ? c.config.tailScaleTrue : c.config.tailScaleCompact;
      cameraDistance = Math.max(22, 42 * tailScale);
      cameraPitch = 0.24;
      cameraYaw = ang + Math.PI * 0.56;
      updateDockActive("comet");
    }

    function flyToMinor(minorObj) {
      beginTravel();
      targetMoon = null;
      moonParent = null;
      freeFlight = false;
      if (inLabMode) exitLabMode();
      playWarpSound();
      targetBody = null;
      targetStar = null;
      targetComet = null;
      targetMinor = minorObj;
      const ang = Math.atan2(minorObj.group.position.x, minorObj.group.position.z);
      cameraDistance = Math.max(1e-7, minorObj.currentRadius * 6.8);
      cameraPitch = 0.22;
      cameraYaw = ang + Math.PI * 0.55;
      updateDockActive("system");
    }

    function flyToAsteroidBelt() {
      beginTravel();
      targetMoon = null; moonParent = null; freeFlight = false;
      targetBody = null; targetStar = null; targetComet = null; targetMinor = null;
      activeSystemView = "asteroid-belt";
      cameraDistance = isTrueScale ? 1250 : 720;
      cameraPitch = 0.68;
      updateDockActive("system");
    }

    function flyToTrojans() {
      const jup = celestialMeshes.find(m => m.config.id === "jupiter");
      beginTravel();
      targetMoon = null; moonParent = null; freeFlight = false;
      targetBody = null; targetStar = null; targetComet = null; targetMinor = null;
      activeSystemView = "trojans";
      if (jup) cameraYaw = jup.angle + Math.PI * 0.15;
      cameraDistance = isTrueScale ? 2400 : 950;
      cameraPitch = 0.72;
      updateDockActive("system");
    }

    function flyToKuiperBelt() {
      beginTravel();
      targetMoon = null; moonParent = null; freeFlight = false;
      targetBody = null; targetStar = null; targetComet = null; targetMinor = null;
      activeSystemView = "kuiper-belt";
      cameraDistance = isTrueScale ? 16500 : illustratedOverviewDistance() * 1.15;
      cameraPitch = 0.62;
      updateDockActive("system");
    }

    function flyToStar(st) {
      beginTravel();
      targetMoon = null;
      moonParent = null;
      freeFlight=false;
      if (inLabMode) exitLabMode();
      playWarpSound();
      targetStar = st;
      targetBody = null;
      targetComet = null;
      targetMinor = null;
      cameraDistance = st.galaxy ? 10500 : st.isStar ? Math.max(420, (st.radius || 32) * 14) : 14;
      cameraPitch = 0.15;
      cameraYaw = 0.0;
      if (st.isStar) { pendingStar = st; adaptationStart=-Infinity; }
      else pendingStar = null;
      document.getElementById("star-chart-drawer").style.display = "none";
      updateDockActive("stars");
    }

    function flyToMoon(body, moon) {
      beginTravel();
      freeFlight = false;
      targetBody = null;
      targetComet = null;
      targetMinor = null;
      targetMoon = moon;
      moonParent = body;
      targetStar = { name: moon.config.name, pos: new THREE.Vector3(), spec: 'Moon of ' + body.config.name, dist: 'Circular orbit approximation', desc: 'Mean radius: ' + moon.config.radiusKm + ' km · ' + (moon.config.texFile ? 'surface map.' : 'illustrative surface.') };
      moon.mesh.getWorldPosition(targetStar.pos);
      cameraDistance = Math.max(0.002, moon.config.scaleRadius * 4.2);
      cameraPitch = 0.22;
      cameraYaw = Math.atan2(moon.mesh.position.x, moon.mesh.position.z) + 0.35;
    }

    function enterLabMode() {} // Interior inspection has been removed.
    function exitLabMode() {}

    function updateDockActive(id) {
      document.querySelectorAll(".dock-btn").forEach(function (b) { b.classList.remove("active"); });
      const btn = document.getElementById("dock-btn-" + id);
      if (btn) btn.classList.add("active");
      const scaleBtn = document.getElementById("dock-btn-scale");
      if (scaleBtn && isTrueScale) scaleBtn.classList.add("active");
      const sizeBtn = document.getElementById("dock-btn-size-scale");
      if (sizeBtn && isSizeToScale) sizeBtn.classList.add("active");
    }

    // --- 15. UI EVENT LISTENERS & HOTKEYS ---
    document.getElementById("dock-btn-system").onclick = flyToSystemOverview;
    document.getElementById("dock-btn-inner").onclick = flyToInnerSystem;
    document.getElementById("dock-btn-sun").onclick = function () { flyToPlanet("sun"); };
    document.getElementById("dock-btn-earth").onclick = function () { flyToPlanet("earth"); };
    document.getElementById("dock-btn-mars").onclick = function () { flyToPlanet("mars"); };
    document.getElementById("dock-btn-jupiter").onclick = function () { flyToPlanet("jupiter"); };
    document.getElementById("dock-btn-saturn").onclick = function () { flyToPlanet("saturn"); };
    document.getElementById("dock-btn-uranus").onclick = function () { flyToPlanet("uranus"); };
    document.getElementById("dock-btn-neptune").onclick = function () { flyToPlanet("neptune"); };
    document.getElementById("dock-btn-scale").onclick = toggleDistanceScale;
    document.getElementById("dock-btn-size-scale").onclick = toggleSizeScale;
    document.getElementById("dock-btn-comet").onclick = function () { flyToComet(comets[0]); };
    document.getElementById("dock-btn-lab").onclick = enterLabMode;


    const starDrawer = document.getElementById("star-chart-drawer");
    document.getElementById("dock-btn-stars").onclick = function () {
      const isVisible = starDrawer.style.display === "flex";
      starDrawer.style.display = isVisible ? "none" : "flex";
      if (!isVisible) renderStarDrawerList();
    };
    document.getElementById("close-star-drawer").onclick = function () {
      starDrawer.style.display = "none";
    };

    function renderStarDrawerList() {
      const container = document.getElementById("star-list-container");
      container.innerHTML = "";
      FAMOUS_STARS.forEach(function (st) {
        const item = document.createElement("div");
        item.className = "star-item";
        item.style.borderLeftColor = st.colorCss;
        item.innerHTML =
          '<div>' +
            '<div style="font-size:0.82rem; font-weight:700; color:#f8fafc;">' + st.name + '</div>' +
            '<div style="font-size:0.68rem; color:#94a3b8;">' + st.spec + ' • ' + st.dist + '</div>' +
          '</div>' +
          '<button style="background:rgba(56,189,248,0.2); border:1px solid #38bdf8; color:#38bdf8; font-size:0.7rem; font-weight:600; padding:0.25rem 0.55rem; border-radius:4px; cursor:pointer;">' +
            'Warp 🚀' +
          '</button>';
        item.onclick = function () { flyToStar(st); };
        container.appendChild(item);
      });
    }

    const pauseBtn = document.getElementById("dock-btn-pause");
    pauseBtn.onclick = function () {
      toggleTime();
      playTone(400, 0.1, "sine", 0.04);
    };

    const speedBtn = document.getElementById("dock-btn-speed");
    const speedSteps = [0.25, 0.5, 1.0, 2.0, 5.0, 10.0, 25.0];
    let speedStepIdx = 2;
    speedBtn.onclick = function () {
      speedStepIdx = (speedStepIdx + 1) % speedSteps.length;
      timeScale = speedSteps[speedStepIdx];
      speedBtn.innerText = timeScale + "× Speed";
      playTone(440, 0.1, "sine", 0.04);
    };

    const orbitsBtn = document.getElementById("dock-btn-orbits");
    orbitsBtn.onclick = function () {
      cycleOrbitMode();
      playTone(420, 0.1, "sine", 0.04);
    };

    const soundBtn = document.getElementById("dock-btn-sound");
    soundBtn.onclick = function () {
      setSoundEnabled(!soundEnabled);
      soundBtn.innerText = soundEnabled ? "🔊" : "🔇";
      const navAudio = document.getElementById('nav-audio');
      if (navAudio) navAudio.textContent = soundEnabled ? 'Sound on' : 'Sound off';
      playTone(500, 0.12);
    };

    window.addEventListener("keydown", function (e) {
      if (e.target.closest?.("input,button")) return;
      if (e.code === "Space") {
        e.preventDefault();
        toggleTime();
      } else if (e.code === "KeyS" && e.shiftKey) {
        toggleDistanceScale();
      } else if (e.code === "KeyZ") {
        toggleSizeScale();
      } else if (e.code === "KeyC") {
        if (inLabMode) exitLabMode(); else enterLabMode();
      } else if (e.code === "Escape") {
        if (inLabMode) exitLabMode();
        starDrawer.style.display = "none";
      } else if (e.code === "KeyO") {
        cycleOrbitMode();
      } else if (e.code.startsWith('Arrow')) {
        e.preventDefault();
        if (e.code === 'ArrowLeft') cameraYaw += 0.1;
        if (e.code === 'ArrowRight') cameraYaw -= 0.1;
        if (e.code === 'ArrowUp') cameraPitch = Math.min(Math.PI * 0.48, cameraPitch + 0.1);
        if (e.code === 'ArrowDown') cameraPitch = Math.max(-Math.PI * 0.48, cameraPitch - 0.1);
      } else if (['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE'].includes(e.code)) {
        e.preventDefault();
        if (!freeFlight) freeFocus.copy(curLookAt);
        freeFlight = true;
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        const forward = camera.getWorldDirection(new THREE.Vector3());
        const step = Math.max(0.5, cameraDistance * 0.08);
        if (e.code === 'KeyW') freeFocus.addScaledVector(forward, step);
        if (e.code === 'KeyS') freeFocus.addScaledVector(forward, -step);
        if (e.code === 'KeyA') freeFocus.addScaledVector(right, -step);
        if (e.code === 'KeyD') freeFocus.addScaledVector(right, step);
        if (e.code === 'KeyQ') freeFocus.addScaledVector(up, step);
        if (e.code === 'KeyE') freeFocus.addScaledVector(up, -step);
      } else if (e.code === "KeyR") {
        flyToSystemOverview();
      } else if (e.code === "KeyH") {
        hudVisible = !hudVisible;
        const op = hudVisible ? "1" : "0";
        ["telemetry-hud", "navigator", "scale-control", "camera-controls"].forEach(id => {
          const el = document.getElementById(id);
          if (el) { el.style.opacity = op; el.style.pointerEvents = hudVisible ? "" : "none"; }
        });
      }
    });

    // --- 16. DIRECT VIEWPORT CLICK & ORBIT CONTROLS WITH PROXIMITY HIT ---
    window.addEventListener("contextmenu",e=>e.preventDefault());
    let isDragging = false;
    let dragTravel = 0;
    let lastHoverCheck = 0;
    let prevMouseX = 0;
    let prevMouseY = 0;

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const tooltip = document.getElementById("hover-tooltip");

    function findHoveredOrClickedPlanet(clientX, clientY) {
      mouse.x = (clientX / window.innerWidth) * 2 - 1;
      mouse.y = -(clientY / window.innerHeight) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);

      const candidates = celestialMeshes.map(function (m) { return m.mesh; });
      candidates.push(sunMesh);
      const exoMeshesAll = [];
      stellarGlows.forEach(function (stObj) {
        candidates.push(stObj.core);
        stObj.exoMeshes.forEach(function (eObj) {
          if (eObj.cfg?.name) { candidates.push(eObj.mesh); exoMeshesAll.push(eObj); }
        });
      });
      const intersects = raycaster.intersectObjects(candidates);

      if (intersects.length > 0) {
        const hit = intersects[0].object;
        const planetHit = celestialMeshes.find(function (m) { return m.mesh === hit; });
        if (planetHit) return planetHit;
        const exoHit = exoMeshesAll.find(function (eObj) { return eObj.mesh === hit; });
        if (exoHit) return { config: { name: exoHit.cfg.name }, exo: exoHit };
        if (hit === sunMesh) return { config: sunCfg };
        const starHit = stellarGlows.find(function (stObj) { return stObj.core === hit; });
        if (starHit) return { config: { id: starHit.star.id, name: starHit.star.name }, star: starHit.star };
      }

      // Screen-space proximity search (22px radius) so small scaled terrestrial planets are easy to hover & click
      let bestMatch = null;
      let minDistance = 22;
      const screenPos = new THREE.Vector3();

      celestialMeshes.forEach(function (m) {
        m.group.getWorldPosition(screenPos);
        screenPos.project(camera);
        if (screenPos.z < 1.0) {
          const px = ((screenPos.x + 1) * window.innerWidth) / 2;
          const py = ((-screenPos.y + 1) * window.innerHeight) / 2;
          const d = Math.hypot(px - clientX, py - clientY);
          if (d < minDistance) {
            minDistance = d;
            bestMatch = m;
          }
        }
      });

      return bestMatch;
    }

    window.addEventListener("pointerdown", function (e) {
      if (e.target.closest("#navigator, #scale-control, #camera-controls, #flight-dock, #telemetry-hud, #star-chart-drawer, #lab-studio")) return;
      isDragging = true; dragTravel = 0; orbitGesture=!(e.shiftKey || e.button===1 || navigationMode==='pan');
      interruptTravel();
      prevMouseX = e.clientX;
      prevMouseY = e.clientY;
    });

    window.addEventListener("pointermove", function (e) {
      if (isDragging) {
        const dx = e.clientX - prevMouseX;
        const dy = e.clientY - prevMouseY;
        dragTravel += Math.hypot(dx,dy);
        if(!inLabMode&&!orbitGesture){
          panView(dx,dy);
        } else {
        cameraYaw -= dx * 0.005;
        cameraPitch = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, cameraPitch + dy * 0.005));
        }
        prevMouseX = e.clientX;
        prevMouseY = e.clientY;
      }

      if (!inLabMode && !isDragging) {
        if (performance.now() - lastHoverCheck < 70) return;
        lastHoverCheck = performance.now();
        const matched = findHoveredOrClickedPlanet(e.clientX, e.clientY);
        if (matched) {
          tooltip.style.display = "block";
          tooltip.style.left = e.clientX + "px";
          tooltip.style.top = e.clientY + "px";
          tooltip.innerText = matched.config.name + " (Click to fly)";
          document.body.style.cursor = "pointer";
          return;
        }
        // Check moons, comets, asteroids/minor bodies, exoplanets, probes, and named stars for hover labels.
        const extras = [];
        celestialMeshes.forEach(body => body.moonMeshes.forEach(moon => extras.push({ pos: moon.mesh.getWorldPosition(new THREE.Vector3()), name: moon.config.name })));
        FAMOUS_STARS.forEach(star => extras.push({ pos: star.pos, name: star.name }));
        stellarGlows.forEach(stObj => stObj.exoMeshes.forEach(eObj => { if (eObj.cfg?.name) extras.push({ pos: eObj.mesh.getWorldPosition(new THREE.Vector3()), name: eObj.cfg.name }); }));
        spacecraft.forEach(craft => { if (craft.group.visible) extras.push({ pos: craft.group.position, name: craft.destination.name }); });
        comets.forEach(c => extras.push({ pos: c.group.position, name: c.config.name + " (Comet)" }));
        minorBodies.forEach(m => extras.push({ pos: m.group.position, name: m.config.name }));
        let best = null, bestD = 22;
        const proj = new THREE.Vector3();
        extras.forEach(ex => {
          proj.copy(ex.pos).project(camera);
          if (proj.z < -1 || proj.z > 1) return;
          const d = Math.hypot((proj.x + 1) * innerWidth / 2 - e.clientX, (1 - proj.y) * innerHeight / 2 - e.clientY);
          if (d < bestD) { bestD = d; best = ex; }
        });
        if (best) {
          tooltip.style.display = "block";
          tooltip.style.left = e.clientX + "px";
          tooltip.style.top = e.clientY + "px";
          tooltip.innerText = best.name + " (Click to fly)";
          document.body.style.cursor = "pointer";
          return;
        }
      }
      tooltip.style.display = "none";
      document.body.style.cursor = "default";
    });

    window.addEventListener("pointerup", function () { isDragging = false; });

    window.addEventListener("click", function (e) {
      if (isDragging || dragTravel >= 5) return;
      if (e.target.closest("#navigator, #scale-control, #camera-controls, #flight-dock, #telemetry-hud, #star-chart-drawer, #lab-studio")) return;

      const matched = findHoveredOrClickedPlanet(e.clientX, e.clientY);
      if (matched) {
        if (matched.exo) flyToExoplanet(matched.exo);
        else if (matched.star) flyToStar(matched.star);
        else flyToPlanet(matched.config.id);
        return;
      }
      // Screen-space targets remain usable for tiny, distant bodies on touch.
      const candidates = [];
      celestialMeshes.forEach(body => body.moonMeshes.forEach(moon => candidates.push({ position: moon.mesh.getWorldPosition(new THREE.Vector3()), priority: 2, go: () => flyToMoon(body, moon) })));
      stellarGlows.forEach(stObj => stObj.exoMeshes.forEach(eObj => {
        if (eObj.cfg?.name) candidates.push({ position: eObj.mesh.getWorldPosition(new THREE.Vector3()), priority: 2, go: () => flyToExoplanet(eObj) });
      }));
      comets.forEach(c => candidates.push({position:c.group.position, priority: 2, go:()=>flyToComet(c)}));
      minorBodies.forEach(m => candidates.push({position:m.group.position, priority: 2, go:()=>flyToMinor(m)}));
      spacecraft.forEach(craft => { if (craft.group.visible) candidates.push({position:craft.group.position, priority: 2, go:()=>{flyToStar(craft.destination);cameraDistance=6;}}); });
      FAMOUS_STARS.forEach(star => candidates.push({position:star.pos, priority: 1, go:()=>flyToStar(star)}));
      let closest = 24, bestPrio = 0, selected = null;
      candidates.forEach(candidate => {
        const p = candidate.position.clone().project(camera);
        if (p.z < -1 || p.z > 1) return;
        const distance = Math.hypot((p.x + 1) * innerWidth / 2 - e.clientX, (1 - p.y) * innerHeight / 2 - e.clientY);
        if (distance < 24 && (candidate.priority > bestPrio || (candidate.priority === bestPrio && distance < closest))) {
          closest = distance; bestPrio = candidate.priority; selected = candidate;
        }
      });
      if (selected) selected.go();
    });

    window.addEventListener("wheel", function (e) {
      if (e.target.closest('#navigator, #telemetry-hud, #camera-controls')) return;
      e.preventDefault(); interruptTravel();
      if (e.shiftKey) {
        panView(e.deltaX, e.deltaY);
      } else {
        zoomView(e.deltaY * (e.ctrlKey ? 3 : e.deltaMode ? 12 : 1), e.clientX, e.clientY);
      }
    }, { passive: false });

    window.addEventListener("resize", function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      if(!isTrueScale && activeSystemView==='system' && !targetBody && !targetStar && !targetComet && !targetMinor && !freeFlight)cameraDistance=illustratedOverviewDistance();
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // --- 17. ANIMATION & EYE ADAPTATION LOOP ---
    const clock = new THREE.Clock();
    let adaptationStart = performance.now();
    const adaptationOverlay = document.getElementById("solar-adaptation");
    const projectedSun = new THREE.Vector3();
    const adaptedStars = new Set(['sun']);
    let pendingStar = null;
    let adaptationSource = {position:sunGroup.position, color:'#fffdf5'};
    let travelProgress = 0;
    const brightSources = [{ position: sunGroup.position, radius: sunCfg.scaleRadius, id: 'sun', color: '#fff5dc' }];
    stellarGlows.forEach(star => brightSources.push({ position: star.group.position, radius: star.starR || 28, id: star.group.uuid, color: star.star.colorCss }));
    const sourceOffset = new THREE.Vector3();
    const moonMarkers = ['moon','parent'].map(() => {
      const label=document.createElement('div');
      label.style.cssText='position:fixed;z-index:18;pointer-events:none;color:#cbd7df;font:11px sans-serif;transform:translate(10px,-15px);display:none;text-shadow:0 1px 3px #000';
      document.body.append(label);return label;
    });
    const markerPoint=new THREE.Vector3();
    let telemetryAge = 0;
    const telemetryRows = Array.from(document.querySelectorAll('.hud-metric-row'));
    const telemetryFields = ['name','radius','vol','dist','speed','flux'].map(key=>document.getElementById(key==='name'?'hud-target-name':'hud-val-'+key));

      function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(0.1, clock.getDelta());
      starUniforms.uTime.value += dt;
      const showMainOrbits = orbitMode === "main" || orbitMode === "all";
      const showAllOrbits = orbitMode === "all";
      orbitLinesGroup.visible = orbitMode !== "off";
      celestialMeshes.forEach(item => { item.orbitLine.visible = showMainOrbits || (orbitMode !== "off" && targetBody === item); });

      // Smoothly interpolate belt blends during distance scale transitions
      const scaleEase = 1 - Math.exp(-dt * 3.5);
      const prevBeltBlend = currentBeltBlend;
      currentBeltBlend = THREE.MathUtils.lerp(currentBeltBlend, targetBeltBlend, scaleEase);
      if (Math.abs(currentBeltBlend - targetBeltBlend) < 0.0005) currentBeltBlend = targetBeltBlend;
      const beltChanged = Math.abs(currentBeltBlend - prevBeltBlend) > 0.00001;
      if (beltChanged) {
        asteroidBelt.applyBlend(currentBeltBlend);
        kuiperBelt.applyBlend(currentBeltBlend);
      }
      const jupItem = celestialMeshes.find(m => m.config.id === "jupiter");
      if (jupItem) {
        if (beltChanged || Math.abs(jupItem.currentDist - jupItem.targetDist) > 0.05) {
          const jR = jupItem.currentDist;
          const halfW = THREE.MathUtils.lerp(52, 16, currentBeltBlend);
          jupiterTrojans.applyBlend(currentBeltBlend, [jR - halfW, jR + halfW], [jR - halfW, jR + halfW]);
        }
        jupiterTrojans.group.rotation.y = -jupItem.angle;
      }
      if (!isOrbitPaused) {
        asteroidBelt.group.rotation.y += dt * 0.006 * timeScale;
        kuiperBelt.group.rotation.y += dt * 0.0012 * timeScale;
      }

      comets.forEach(c => {
        c.orbitLine.visible = showAllOrbits || (orbitMode !== "off" && targetComet === c);
        c.orbitLine.material.opacity = targetComet === c ? 0.56 : 0.17;
        const da = Math.abs(c.currentA - c.targetA);
        const de = Math.abs(c.currentE - c.targetE);
        if (da > 0.01 || de > 0.0001) {
          c.currentA = da < 0.05 ? c.targetA : THREE.MathUtils.lerp(c.currentA, c.targetA, scaleEase);
          c.currentE = de < 0.0002 ? c.targetE : THREE.MathUtils.lerp(c.currentE, c.targetE, scaleEase);
          updateKeplerOrbitLine(c.orbitLine, c.currentA, c.currentE, c.frameQuat, 720);
        }
        c.currentNucRadius = THREE.MathUtils.lerp(c.currentNucRadius, c.targetNucRadius, scaleEase);
        c.nucleus.scale.setScalar(c.currentNucRadius);
        c.nucleus.material.bumpScale = c.currentNucRadius * 0.04;
      });

      minorBodies.forEach(m => {
        m.orbitLine.visible = showAllOrbits || (orbitMode !== "off" && targetMinor === m);
        m.orbitLine.material.opacity = targetMinor === m ? 0.56 : 0.13;
        const da = Math.abs(m.currentA - m.targetA);
        const de = Math.abs(m.currentE - m.targetE);
        if (da > 0.01 || de > 0.0001) {
          m.currentA = da < 0.05 ? m.targetA : THREE.MathUtils.lerp(m.currentA, m.targetA, scaleEase);
          m.currentE = de < 0.0002 ? m.targetE : THREE.MathUtils.lerp(m.currentE, m.targetE, scaleEase);
          updateKeplerOrbitLine(m.orbitLine, m.currentA, m.currentE, m.frameQuat, 180);
        }
        m.currentRadius = THREE.MathUtils.lerp(m.currentRadius, m.targetRadius, scaleEase);
        m.mesh.scale.setScalar(m.currentRadius);
        m.mesh.material.bumpScale = m.currentRadius * 0.045;
      });

      // Smoothly interpolate planet object sizes
      celestialMeshes.forEach(function (item) {
        item.currentSizeScale = THREE.MathUtils.lerp(item.currentSizeScale, item.targetSizeScale, dt * 4.0);
        item.bodyGroup.scale.setScalar(item.currentSizeScale);
      });

      const sunTargetScale = isSizeToScale ? 1.0 : (sunCfg.compactRadius / sunCfg.scaleRadius);
      sunMesh.scale.setScalar(THREE.MathUtils.lerp(sunMesh.scale.x, sunTargetScale, 1 - Math.exp(-dt * 4)));
      if (!isOrbitPaused) sunMesh.rotation.y += dt * 0.025;

      // Animate distant named stars (pulsing supergiants, orbiting binary companions, exoplanets)
      stellarGlows.forEach((stObj) => {
        const pulse = stObj.star.pulse ? (1 + Math.sin(starUniforms.uTime.value * 1.6 + stObj.phase) * 0.05) : 1;
        stObj.core.scale.setScalar(pulse);
        if (stObj.companionObj) {
          stObj.companionObj.angle += dt * 0.16;
          stObj.companionObj.mesh.position.set(Math.cos(stObj.companionObj.angle) * stObj.companionObj.dist, 0, Math.sin(stObj.companionObj.angle) * stObj.companionObj.dist);
        }
        stObj.exoMeshes.forEach((eObj) => {
          if (!isOrbitPaused) {
            eObj.angle += dt * eObj.speed * Math.min(4, timeScale);
            eObj.mesh.rotation.y += dt * 0.4;
          }
          eObj.mesh.position.set(Math.cos(eObj.angle) * eObj.dist, 0, Math.sin(eObj.angle) * eObj.dist);
        });
      });

      celestialMeshes.forEach(item=>{
        item.currentDist=THREE.MathUtils.lerp(item.currentDist,item.targetDist,1-Math.exp(-dt*3.5));
        item.orbitLine.scale.set(item.currentDist,1,item.currentDist);
        item.group.position.set(Math.cos(item.angle)*item.currentDist,0,Math.sin(item.angle)*item.currentDist);
        const showMoonTracks = showMainOrbits && (targetBody === item || moonParent === item);
        item.moonMeshes.forEach((moon,i)=>{
          const displayDist=isSizeToScale?moon.config.dist:Math.max(moon.config.dist,(item.config.compactRadius*3)+(i*item.config.compactRadius*.7));
          moon.mesh.position.set(Math.cos(moon.angle)*displayDist,0,Math.sin(moon.angle)*displayDist);
          if (moon.orbitLine) {
            moon.orbitLine.scale.set(displayDist, 1, displayDist);
            moon.orbitLine.visible = showMoonTracks;
          }
        });
      });
      if (!isOrbitPaused) {
        simTime += dt * timeScale;

        celestialMeshes.forEach(function (item) {
          // Smoothly animate orbital distance between True Scale and Compact
          item.angle += dt * 0.15 * item.speedMult * timeScale;
          const px = Math.cos(item.angle) * item.currentDist;
          const pz = Math.sin(item.angle) * item.currentDist;
          item.group.position.set(px, 0, pz);

          item.mesh.rotation.y += dt * 0.45 * (item.config.spinRate ?? 1.0);
          if (item.earthClouds) item.earthClouds.rotation.y += dt * 0.52;

          item.moonMeshes.forEach(function (m) {
            m.angle += dt * 0.8 * m.config.speed * timeScale;
            const displayDist=isSizeToScale?m.config.dist:Math.max(m.config.dist,item.config.compactRadius*3+item.moonMeshes.indexOf(m)*item.config.compactRadius*.7);
            m.mesh.position.set(Math.cos(m.angle)*displayDist,0,Math.sin(m.angle)*displayDist);
            m.mesh.rotation.y += dt * 0.4;
          });
        });

        comets.forEach(c => {
          c.nucleus.rotation.x += dt * 0.22;
          c.nucleus.rotation.y += dt * 0.34;
        });
        minorBodies.forEach(m => {
          m.mesh.rotation.y += dt * 0.35;
          m.mesh.rotation.x += dt * 0.10;
        });
      }

      celestialMeshes.forEach(item => {
        if (item.saturnRingUniforms) {
          item.saturnRingUniforms.uPlanetPos.value.copy(item.group.position);
          item.saturnRingUniforms.uPlanetRadius.value = item.config.scaleRadius * item.currentSizeScale;
        }
      });

      // Sync all comets' positions & 3D tails every frame so scale toggles while paused stay aligned.
      comets.forEach(c => {
        const cfg = c.config;
        const meanAnomaly = (cfg.phase + simTime * cfg.meanMotion) % (Math.PI * 2);
        const eccAnomaly = solveKepler(meanAnomaly, c.currentE);
        const trueAnomaly = 2 * Math.atan2(
          Math.sqrt(1 + c.currentE) * Math.sin(eccAnomaly * 0.5),
          Math.sqrt(1 - c.currentE) * Math.cos(eccAnomaly * 0.5)
        );
        const r = sampleKeplerWorld(c.currentA, c.currentE, trueAnomaly, c.frameQuat, c.group.position);

        tmpVecA.copy(c.group.position).normalize(); // Anti-solar direction
        c.ionTail.quaternion.setFromUnitVectors(tmpVecZ, tmpVecA);

        sampleKeplerTangentWorld(c.currentE, trueAnomaly, c.frameQuat, tmpVecB);
        tmpVecB.multiplyScalar(-0.32).addScaledVector(tmpVecA, 0.82).normalize();
        c.dustTail.quaternion.setFromUnitVectors(tmpVecZ, tmpVecB);

        const lumBase = Math.max(0.18, Math.min(1.65, 220 / Math.max(30, r)));
        const tailModeScale = THREE.MathUtils.lerp(cfg.tailScaleTrue, cfg.tailScaleCompact, currentBeltBlend);
        c.__lumBase = lumBase;
        c.__tailModeScale = tailModeScale;
        c.ionTail.scale.set(0.9 * tailModeScale, 0.9 * tailModeScale, lumBase * tailModeScale);
        c.dustTail.scale.set(1.0 * tailModeScale, 1.0 * tailModeScale, lumBase * 0.85 * tailModeScale);
        c.comaSprite.scale.setScalar((2.4 + lumBase * 2.2) * tailModeScale);
        c.comaOuter.scale.setScalar((6.8 + lumBase * 5.6) * tailModeScale);
        c.sparks.quaternion.setFromUnitVectors(tmpVecZ, tmpVecA);
        if (!isOrbitPaused) {
          for (let i = 0; i < cometSparkCount; i++) {
            c.sparkLife[i] = (c.sparkLife[i] + dt * 0.25) % 1;
            const lf = c.sparkLife[i];
            const spr = (0.35 + lf * 3.4) * tailModeScale;
            c.sparkPos[i * 3] = Math.sin(i * 12.9898 + cfg.seed) * spr;
            c.sparkPos[i * 3 + 1] = Math.cos(i * 78.233 + cfg.seed) * spr;
            c.sparkPos[i * 3 + 2] = lf * 52 * lumBase * tailModeScale;
          }
          c.sparkGeo.attributes.position.needsUpdate = true;
        }
        c.ionTail.material.uniforms.uTime.value = starUniforms.uTime.value * 1.4;
        c.dustTail.material.uniforms.uTime.value = starUniforms.uTime.value * 0.8;
      });

      // Sync named asteroids, centaur, and Kuiper belt object.
      minorBodies.forEach(m => {
        const cfg = m.config;
        const meanAnomaly = (cfg.phase + simTime * cfg.meanMotion) % (Math.PI * 2);
        const eccAnomaly = solveKepler(meanAnomaly, m.currentE);
        const trueAnomaly = 2 * Math.atan2(
          Math.sqrt(1 + m.currentE) * Math.sin(eccAnomaly * 0.5),
          Math.sqrt(1 - m.currentE) * Math.cos(eccAnomaly * 0.5)
        );
        sampleKeplerWorld(m.currentA, m.currentE, trueAnomaly, m.frameQuat, m.group.position);
      });

      // Camera Look-At Target Lerp
      if(freeFlight&&!inLabMode){targetLookAt.copy(freeFocus);
      } else if (inLabMode) {
        targetLookAt.set(-14, 0, 0);
      } else if (targetStar) {
        if (targetMoon) { moonParent.group.updateWorldMatrix(true,true); targetMoon.mesh.getWorldPosition(targetStar.pos); }
        else if (targetStar.isExo && targetStar.exoRef) { targetStar.exoRef.mesh.getWorldPosition(targetStar.pos); }
        targetLookAt.copy(targetStar.pos);
      } else if (targetComet) {
        targetLookAt.copy(targetComet.group.position);
      } else if (targetMinor) {
        targetLookAt.copy(targetMinor.group.position);
      } else if (targetBody) {
        targetLookAt.copy(targetBody.group.position);
      } else {
        targetLookAt.set(0, 0, 0);
      }

      if (travel && targetBody && targetBody.config.id !== 'sun') cameraYaw = Math.atan2(targetBody.group.position.x, targetBody.group.position.z) + Math.PI - 0.90;
      const response=1-Math.exp(-dt*14);
      renderPan.lerp(panOffset,response);
      const desiredLook = targetLookAt.clone().add(renderPan);
      const desiredOffset = new THREE.Vector3(
        cameraDistance*Math.cos(cameraPitch)*Math.sin(cameraYaw),
        cameraDistance*Math.sin(cameraPitch),cameraDistance*Math.cos(cameraPitch)*Math.cos(cameraYaw));
      const destinationEye=desiredLook.clone().add(desiredOffset);
      if(travel) {
        travel.age+=dt;
        if(travel.phase==='aim') {
          const t=Math.min(1,travel.age/1.15);
          camera.position.copy(travel.start);
          lookMatrix.lookAt(camera.position,desiredLook,camera.up);
          flightQuaternion.setFromRotationMatrix(lookMatrix);
          camera.quaternion.slerpQuaternions(travel.rotation,flightQuaternion,smoothStep(t));
          // Keep a valid controller look point along the interpolated direction.
          curLookAt.copy(camera.position).addScaledVector(camera.getWorldDirection(new THREE.Vector3()),camera.position.distanceTo(desiredLook));
          travelProgress=0;
          if(t===1){travel.phase='move';travel.age=0;}
        } else {
          if(travel.duration===null){
            activeTravelSpan = travel.start.distanceTo(destinationEye);
            if (targetStar?.isStar) {
              // Interstellar journeys breathe slowly so you feel distance and watch the star brighten before arriving.
              travel.duration = Math.min(18.0, 9.5 + Math.log1p(activeTravelSpan / 20000) * 3.8);
            } else {
              travel.duration = Math.min(11.5, 2.2 + Math.log1p(activeTravelSpan / 100) * 1.12);
            }
          }
          const t = Math.min(1, travel.age / travel.duration);
          // Blend smoothStep with gentle ease-out settle so final approach slows gracefully.
          const settle = smoothStep(t) * 0.45 + (1 - Math.pow(1 - t, 2.8)) * 0.55;
          travelProgress = t;
          const from = travel.start.clone().sub(desiredLook);
          const startDistance = from.length();
          if (startDistance > 1e-8 && cameraDistance > 1e-8) {
            const direction = from.normalize();
            const endDirection = desiredOffset.clone().normalize();
            const arc = new THREE.Quaternion().setFromUnitVectors(direction, endDirection);
            direction.applyQuaternion(new THREE.Quaternion().slerp(arc, settle));
            // Logarithmic radial interpolation eliminates the exponentially fast end-slam.
            const logDist = THREE.MathUtils.lerp(Math.log(startDistance), Math.log(cameraDistance), settle);
            camera.position.copy(desiredLook).addScaledVector(direction, Math.exp(logDist));
          } else {
            camera.position.lerpVectors(travel.start, destinationEye, settle);
          }
          curLookAt.copy(desiredLook);
          if(t===1){
            travel=null;orbitOffset.copy(desiredOffset);
            activeTravelSpan = 0;
            setTravelAudio(false, 0, 0);
            playArrivalSound();
            if(pendingStar&&!adaptedStars.has(pendingStar.id)){
              adaptedStars.add(pendingStar.id);adaptationStart=performance.now();
              adaptationSource={position:pendingStar.pos,color:pendingStar.colorCss};
            }
            pendingStar=null;
          }
        }
      } else {
        if(orbitOffset.lengthSq()===0)orbitOffset.copy(desiredOffset);
        orbitOffset.lerp(desiredOffset,response);
        const safeRadius=focusRadius()*2.5;
        if(orbitOffset.length()<safeRadius)orbitOffset.setLength(safeRadius);
        // Track the target's translation exactly while easing orbit/zoom offsets.
        curLookAt.copy(desiredLook);camera.position.copy(desiredLook).add(orbitOffset);
      }
      // Anchor each nearby track at the point closest to the camera. This also
      // works when the camera follows a moon or moves freely near an orbit.
      celestialMeshes.forEach(body => {
        const local = body.orbitLine.userData.local;
        const radius = body.currentDist;
        const angle = Math.atan2(camera.position.z, camera.position.x);
        const cos = Math.cos(angle), sin = Math.sin(angle);
        const anchorX = radius * cos, anchorZ = radius * sin;
        const distance = Math.hypot(camera.position.x - anchorX, camera.position.y, camera.position.z - anchorZ);
        const enabled = showMainOrbits || (orbitMode !== "off" && targetBody === body);
        local.line.visible = enabled && distance < radius * 0.5;
        if (!local.line.visible) return;
        body.orbitLine.visible = false;
        local.line.position.set(anchorX, 0, anchorZ);
        const span = Math.min(Math.PI * 2, Math.max(distance * 20 / radius, 0.00001));
        for (let i = 0; i <= 128; i++) {
          const delta = (i / 128 - 0.5) * span;
          const dc = -2 * Math.sin(delta / 2) ** 2, ds = Math.sin(delta);
          local.positions[i * 3] = radius * (cos * dc - sin * ds);
          local.positions[i * 3 + 1] = 0;
          local.positions[i * 3 + 2] = radius * (sin * dc + cos * ds);
        }
        local.geometry.attributes.position.needsUpdate = true;
      });
      // Prevent entering stellar surfaces regardless of camera movement mode.
      brightSources[0].radius=sunCfg.scaleRadius*sunMesh.scale.x;
      let nearestBright = null;
      let nearestRatio = Infinity;
      brightSources.forEach(function (source) {
        const offset = sourceOffset.copy(camera.position).sub(source.position);
        let distance = offset.length();
        const minimum = source.radius * 1.6;
        if (distance < minimum) {
          if (distance < 0.0001) offset.set(0, 0, 1); else offset.divideScalar(distance);
          camera.position.copy(source.position).addScaledVector(offset, minimum);
          distance = minimum;
        }
        const ratio = distance / source.radius;
        if (ratio < nearestRatio) { nearestRatio = ratio; nearestBright = source; }
      });
      // Keep the near plane in front of tiny true-scale bodies when zoomed in.
      const near = Math.max(1e-9, Math.min(0.0001, cameraDistance * 0.01));
      if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
      if(!travel || travel.phase!=='aim')camera.lookAt(curLookAt);
      camera.updateMatrixWorld();

      // Glare is attached to the Sun, so it moves and disappears with its source.
      const distToSun = sunGroup.position.distanceTo(camera.position);
      const rawSolarFlux = Math.min(4.0, 320 / Math.max(40, distToSun));

      // The physical disk follows perspective. A soft optical glow keeps the
      // bright source visible when its disk is smaller than a display pixel.
      const viewHeightAtSun = 2 * distToSun * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const minHaloPixels = 8 + 20 * Math.min(1, 520 / Math.max(1, distToSun));
      const minHaloSize = viewHeightAtSun * minHaloPixels / Math.max(1, window.innerHeight);
      const visibleSunRadius = sunCfg.scaleRadius * sunMesh.scale.x;
      const haloSize = Math.max(visibleSunRadius * (isTrueScale ? 18 : 11), minHaloSize * 1.45);
      sunCoreGlare.scale.set(haloSize * 0.55, haloSize * 0.55, 1);
      sunOuterCorona.scale.set(haloSize * 1.25, haloSize * 1.25, 1);
      sunCrossGlare.scale.set(haloSize * 0.9, haloSize * 0.9, 1);
      sunCoreGlare.material.opacity = 0.98;
      sunOuterCorona.material.opacity = 0.82;
      stellarGlows.forEach(function (star) {
        const distance = star.group.position.distanceTo(camera.position);
        const viewHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        const minimum = viewHeight * (8 + 14 * Math.min(1, 3000 / Math.max(1, distance))) / Math.max(1, window.innerHeight);
        const size = Math.max(star.starR * 15, minimum);
        star.glow.scale.set(size, size, 1);
        star.hotCore.scale.set(size * 0.72, size * 0.72, 1);
        star.outerBlaze.scale.set(size * 1.85, size * 1.85, 1);
        if (star.companionObj && star.companionObj.glow) {
          const cDist = star.companionObj.mesh.getWorldPosition(markerPoint).distanceTo(camera.position);
          const cViewH = 2 * cDist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
          const cMin = cViewH * (8 + 14 * Math.min(1, 3000 / Math.max(1, cDist))) / Math.max(1, window.innerHeight);
          const cSize = Math.max(star.companionObj.radius * 15, cMin);
          star.companionObj.glow.scale.set(cSize, cSize, 1);
          star.companionObj.hotCore.scale.set(cSize * 0.72, cSize * 0.72, 1);
          star.companionObj.outerBlaze.scale.set(cSize * 1.85, cSize * 1.85, 1);
        }
      });

      // Telemetry HUD Update
      telemetryAge+=dt;
      if (hudVisible && !inLabMode && telemetryAge>=.12) {
        telemetryAge=0;
        let name = "Sol (System Origin)";
        let radiusText = sunCfg.stats["Equatorial Radius"];
        let volText = sunCfg.stats["Volume vs Earth"];
        let distAu = "0.000 AU";
        let vel = "0.00 km/s";
        let fluxText = (rawSolarFlux * 100).toFixed(0) + "%";

        if (targetStar) {
          name = targetStar.name;
          radiusText = targetStar.spec;
          volText = targetStar.desc;
          distAu = targetStar.dist;
          vel = "—";
          fluxText = "< 0.001%";
        } else if (targetComet) {
          const cfg = targetComet.config;
          name = cfg.name + " (Comet)";
          radiusText = cfg.nucleusText;
          volText = cfg.volText;
          const liveCometDist = targetComet.group.position.length();
          const auVal = liveCometDist / 175;
          distAu = auVal.toFixed(3) + " AU (" + (auVal * 149.6).toFixed(1) + "M km)";
          vel = (cfg.speedRef * (150 / Math.max(50, liveCometDist))).toFixed(1) + " km/s";
          fluxText = auVal > 0 ? (100 / (auVal * auVal)).toFixed(1) + "%" : "100%";
        } else if (targetMinor) {
          const cfg = targetMinor.config;
          name = cfg.name;
          radiusText = cfg.sizeText;
          volText = cfg.volText;
          const liveDist = targetMinor.group.position.length();
          const auVal = liveDist / 175;
          distAu = auVal.toFixed(3) + " AU (" + (auVal * 149.6).toFixed(1) + "M km)";
          vel = (29.8 / Math.sqrt(Math.max(0.2, auVal))).toFixed(2) + " km/s";
          fluxText = auVal > 0 ? (100 / (auVal * auVal)).toFixed(1) + "%" : "100%";
        } else if (targetBody) {
          name = targetBody.config.name;
          radiusText = targetBody.config.stats["Equatorial Radius"] || "N/A";
          volText = targetBody.config.stats["Volume vs Earth"] || "N/A";
          const liveDist = typeof targetBody.currentDist === "number" ? targetBody.currentDist : targetBody.config.dist;
          const auVal = liveDist / 175;
          distAu = liveDist === 0 ? "0.000 AU" : auVal.toFixed(3) + " AU (" + (auVal * 149.6).toFixed(1) + "M km)";
          vel = targetBody.config.stats["Orbital Velocity"] || ((29.8 * targetBody.config.speed).toFixed(2) + " km/s");
          fluxText = auVal > 0 ? (100 / (auVal * auVal)).toFixed(1) + "%" : "100%";
        }

        const rows=telemetryRows;
        rows[0].querySelector('.hud-label').textContent=targetStar?'Classification':'Physical radius';
        rows[1].querySelector('.hud-label').textContent=targetStar?'About':'Volume vs Earth';
        rows[2].querySelector('.hud-label').textContent=targetStar?'Distance / position':'Distance from Sun';
        rows[3].style.display=targetStar?'none':'';
        rows[4].style.display=targetStar?'none':'';
        rows[5].style.display=targetStar?'none':'';
        telemetryFields[0].textContent = name;
        telemetryFields[1].textContent = radiusText;
        telemetryFields[2].textContent = volText;
        telemetryFields[3].textContent = distAu;
        telemetryFields[4].textContent = vel;
        telemetryFields[5].textContent = fluxText;
      }

      deepFieldUniforms.uTime.value = starUniforms.uTime.value;
      // Quiet occasional shooting star across the distant sky dome
      const nowS = starUniforms.uTime.value;
      if (!meteor.active && nowS >= meteor.nextAt) {
        meteor.active = true;
        meteor.age = 0;
        meteor.dur = 1.1 + Math.random() * 0.7;
        const th = Math.random() * Math.PI * 2;
        const ph = 0.25 + Math.random() * 1.1;
        meteor.origin.set(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)).multiplyScalar(1150000);
        meteor.dir.set(Math.random() - 0.5, -0.35 - Math.random() * 0.3, Math.random() - 0.5).normalize();
      }
      if (meteor.active) {
        meteor.age += dt;
        const mt = meteor.age / meteor.dur;
        if (mt >= 1) {
          meteor.active = false;
          meteor.nextAt = nowS + 9 + Math.random() * 10;
          meteorMat.opacity = 0;
        } else {
          const head = meteor.origin.clone().addScaledVector(meteor.dir, mt * 320000);
          const tail = meteor.origin.clone().addScaledVector(meteor.dir, Math.max(0, mt - 0.14) * 320000);
          const mp = meteorGeo.attributes.position;
          mp.setXYZ(0, tail.x, tail.y, tail.z);
          mp.setXYZ(1, head.x, head.y, head.z);
          mp.needsUpdate = true;
          meteorMat.opacity = Math.sin(mt * Math.PI) * 0.48;
        }
      }
      skyRoot.position.copy(camera.position);
      updateSpacePresence(distToSun);
      const isStarTrip = Boolean(targetStar?.isStar || targetBody?.config?.id === 'sun');
      setTravelAudio(Boolean(travel && travel.phase === 'move'), travelProgress, activeTravelSpan, isStarTrip);
      moonMarkers.forEach((label,i)=>{
        if(!targetMoon || travel){label.style.display='none';return;}
        markerPoint.copy(i===0?targetStar.pos:moonParent.group.position).project(camera);
        const visible=markerPoint.z>=-1&&markerPoint.z<=1&&Math.abs(markerPoint.x)<1&&Math.abs(markerPoint.y)<1;
        label.style.display=visible?'block':'none';
        if(visible){label.textContent=i===0?targetMoon.config.name:moonParent.config.name;label.style.left=(markerPoint.x*.5+.5)*innerWidth+'px';label.style.top=(.5-markerPoint.y*.5)*innerHeight+'px';}
      });
      spacecraft.forEach(craft=>{craft.group.visible=targetStar===craft.destination;});
      transitDust.visible=!!travel;
      if(travel){
        transitMat.opacity=Math.sin(travelProgress*Math.PI)*.22;
        for(let i=0;i<120;i++){transitPositions[i*3+2]+=dt*22;if(transitPositions[i*3+2]>-2)transitPositions[i*3+2]=-105;}
        transitGeo.attributes.position.needsUpdate=true;
      }
      // Evaluate comet coma/tail fade against the updated same-frame camera position
      // so fast-moving comets never flash an additive white sprite over the lens.
      comets.forEach(c => {
        const lumBase = c.__lumBase || 0.5;
        const tailModeScale = c.__tailModeScale || 1.0;
        const camDistToComet = camera.position.distanceTo(c.group.position);
        const comaOuterRadius = (3.4 + lumBase * 2.8) * tailModeScale;
        const fadeStart = Math.max(0.6 * tailModeScale, comaOuterRadius * 0.45);
        const fadeEnd = Math.max(6.0 * tailModeScale, comaOuterRadius * 1.35);
        const comaFade = THREE.MathUtils.clamp((camDistToComet - fadeStart) / (fadeEnd - fadeStart), 0, 1);
        const comaVis = comaFade > 0.005;
        c.comaSprite.visible = comaVis;
        c.comaOuter.visible = comaVis;
        c.ionTail.visible = comaVis;
        c.dustTail.visible = comaVis;
        c.sparks.visible = comaVis;
        c.comaSprite.material.opacity = 0.86 * comaFade;
        c.comaOuter.material.opacity = 0.54 * comaFade;
        c.ionTail.material.uniforms.uOpacity.value = Math.max(0.45, Math.min(0.85, lumBase * 0.62)) * comaFade;
        c.dustTail.material.uniforms.uOpacity.value = Math.max(0.28, Math.min(0.62, lumBase * 0.44)) * comaFade;
        c.sparks.material.opacity = 0.28 * comaFade;
      });
      renderer.render(scene, camera);

      // Distance-driven starlight approach: real stars blind you as a bright point
      // long before the disk resolves, then your eyes adapt mid-flight as you glide into orbit.
      const adaptStatusEl = document.getElementById('adaptation-status');
      const adaptLabelEl = document.getElementById('adaptation-label');
      const adaptFillEl = document.getElementById('adaptation-bar-fill');
      if (typeof window.__adaptedGlare !== 'number') window.__adaptedGlare = 0;

      const expCurve = (u, k) => (Math.exp(u * k) - 1) / (Math.exp(k) - 1);
      const approachingNewStar = travel && travel.phase === 'move' && pendingStar && !adaptedStars.has(pendingStar.id);
      let preAdaptGlare = 0;
      if (approachingNewStar) {
        const starR = pendingStar.radius || 28;
        const liveRatio = camera.position.distanceTo(pendingStar.pos) / starR;
        // Slowly brighten across the long mid-to-late approach (900 R -> 115 R) before the disk resolves.
        const dNorm = THREE.MathUtils.clamp((Math.log(900) - Math.log(Math.max(115, liveRatio))) / (Math.log(900) - Math.log(115)), 0, 1);
        preAdaptGlare = Math.pow(dNorm, 2.15) * 0.96;
        // Trigger eye adaptation while still approaching — NOT after stopping in front of the disk.
        if (liveRatio <= 115 || travelProgress >= 0.78) {
          adaptedStars.add(pendingStar.id);
          adaptationStart = performance.now();
          adaptationSource = { position: pendingStar.pos, color: pendingStar.colorCss };
        }
      }

      const isInitialLoad = adaptationSource.position === sunGroup.position && adaptedStars.size === 1 && !pendingStar;
      const age = (performance.now() - adaptationStart) / 1000;
      const holdDur = isInitialLoad ? 0.45 : 0.95;
      const adaptDur = isInitialLoad ? 4.2 : 5.4;
      const progress = THREE.MathUtils.clamp((age - holdDur) / adaptDur, 0, 1);
      const isAdapting = age >= 0 && age < holdDur + adaptDur;

      // Exponential brightness surge when zooming too close to any star (ratio 13.0 → 5.2)
      const proxT = THREE.MathUtils.clamp((13.0 - nearestRatio) / (13.0 - 5.2), 0, 1);
      const rawProx = proxT > 0 ? expCurve(proxT, 3.8) : 0;
      const targetProx = Math.max(preAdaptGlare, rawProx);

      // Fast pupil dazzle upward (~0.20s), slow unhurried eye recovery downward (~2.6s)
      const adaptRate = targetProx > window.__adaptedGlare ? (1 - Math.exp(-dt * 5.2)) : (1 - Math.exp(-dt * 1.1));
      window.__adaptedGlare += (targetProx - window.__adaptedGlare) * adaptRate;
      const proximityGlare = window.__adaptedGlare < 0.004 ? 0 : window.__adaptedGlare;

      const adaptWave = isAdapting ? (1 - Math.pow(progress, 2.6)) * (isInitialLoad ? 0.85 : 1.0) : 0;
      const opacity = THREE.MathUtils.clamp(Math.max(adaptWave, proximityGlare), 0, 1);

      if (opacity > 0.008 && !inLabMode) {
        camera.updateMatrixWorld();
        const glareSource = approachingNewStar ? pendingStar.pos : (proximityGlare > 0.008 && nearestBright) ? nearestBright.position : adaptationSource.position;
        projectedSun.copy(glareSource).project(camera);
        if (projectedSun.z >= -1 && projectedSun.z <= 1) {
          const x = (projectedSun.x * 0.5 + 0.5) * window.innerWidth;
          const y = (0.5 - projectedSun.y * 0.5) * window.innerHeight;
          const eased = progress * progress * (3 - 2 * progress);
          const tintRgb = parseCssRgb(approachingNewStar ? pendingStar.colorCss : (proximityGlare > 0.008 && nearestBright?.color) ? nearestBright.color : adaptationSource.color);
          const maxDim = Math.max(window.innerWidth, window.innerHeight);
          const radius = maxDim * Math.max(isAdapting ? (2.5 - 2.1 * eased) : 0.32, 0.32 + Math.pow(opacity, 1.05) * 2.25);
          const whiteStop = Math.round(4 + Math.pow(opacity, 1.4) * 58);
          const tintStop = Math.min(92, Math.round(whiteStop + 22));
          const midAlpha = (0.55 + opacity * 0.35).toFixed(3);
          adaptationOverlay.style.opacity = opacity.toFixed(3);
          adaptationOverlay.style.background = `radial-gradient(circle ${radius}px at ${x}px ${y}px, rgba(255,255,255,1.0) ${whiteStop}%, rgba(${tintRgb[0]},${tintRgb[1]},${tintRgb[2]},${midAlpha}) ${tintStop}%, rgba(${tintRgb[0]},${tintRgb[1]},${tintRgb[2]},0.16) 84%, rgba(${tintRgb[0]},${tintRgb[1]},${tintRgb[2]},0) 100%)`;

          // Smooth hysteresis prevents any jarring color-flip flicker
          if (opacity > 0.58) document.body.classList.add('glare-bright');
          else if (opacity < 0.40) document.body.classList.remove('glare-bright');

          if (adaptStatusEl && adaptLabelEl && adaptFillEl) {
            const showCue = (isAdapting && opacity > 0.14 && !isInitialLoad) || rawProx > 0.35 || preAdaptGlare > 0.45;
            adaptStatusEl.style.opacity = showCue ? '1' : '0';
            if (showCue) {
              const isSun = !approachingNewStar && ((nearestBright?.id === 'sun' && rawProx > 0.35) || (isAdapting && adaptationSource.position === sunGroup.position));
              adaptLabelEl.textContent = rawProx > 0.65
                ? (isSun ? 'Too close · solar glare saturating' : 'Too close · starlight saturating')
                : (isSun ? 'Adapting to solar glare' : 'Adapting to starlight');
              adaptFillEl.style.width = isAdapting ? `${Math.round(progress * 100)}%` : `${Math.round(Math.min(1, preAdaptGlare) * 100)}%`;
            }
          }
        } else {
          adaptationOverlay.style.opacity = 0;
          document.body.classList.remove('glare-bright');
          if (adaptStatusEl) adaptStatusEl.style.opacity = '0';
        }
      } else {
        adaptationOverlay.style.opacity = 0;
        document.body.classList.remove('glare-bright');
        if (adaptStatusEl) adaptStatusEl.style.opacity = '0';
      }
    }

    animate();
  }
})();
