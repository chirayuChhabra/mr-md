// Minimal, non-obstructive planetarium observatory HUD:
//   - Top-left: Quiet borderless target title + 1-line summary + collapsible Details card
//   - Top-right: Explore (⌘K / /) + Sound icon + inline flight progress chip
//   - Right edge rail (never covers center planet!): Sensor & Optics panel & compact Space Weather readout
//   - Bottom-left: Human-scale Comparator ruler + light-time
//   - Bottom-center: Clean unified Observatory Dock — Clock | Optics | Orbits, Labels, Field (Mag), Wind, ⋯

import { AU_KM, EARTH_RADIUS_KM, LY_KM, SUN_RADIUS_KM, formatDistanceKm, formatLightTimeKm } from "./constants.js";
import { SPECTRAL_MODES } from "./spectral.js";

export const TIME_RATES = [
  { label: "1×", title: "Real-time (1x)", daysPerSec: 1 / 86400 },
  { label: "10m/s", title: "10 minutes per second", daysPerSec: 10 / 1440 },
  { label: "1h/s", title: "1 hour per second", daysPerSec: 1 / 24 },
  { label: "1d/s", title: "1 day per second", daysPerSec: 1 },
  { label: "15d/s", title: "15 days per second", daysPerSec: 15 },
  { label: "1y/s", title: "1 year per second", daysPerSec: 365.25 },
];

const EARTH_DIAM_KM = EARTH_RADIUS_KM * 2;
const SUN_DIAM_KM = SUN_RADIUS_KM * 2;
const EARTH_MOON_KM = 384400;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatShortUtc(jd) {
  const d = new Date((jd - 2440587.5) * 86400000);
  if (!Number.isFinite(d.getTime())) return "J2000";
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function humanScaleAnchor(km) {
  if (!Number.isFinite(km) || km < 0) return "0 m";
  if (km < 0.05) return `${Math.round(km * 1000)} m`;
  if (km < 1.5) return `${(km * 1000 / 109).toFixed(1)}× ISS width`;
  if (km < 4000) return `${(km / 3474).toFixed(2)}× Moon Ø`;
  if (km < 180000) return `${(km / EARTH_DIAM_KM).toFixed(km < EARTH_DIAM_KM * 10 ? 2 : 0)}× Earth Ø`;
  if (km < 1.8e6) return `${(km / EARTH_MOON_KM).toFixed(2)}× Earth-Moon`;
  if (km < 8e7) return `${(km / SUN_DIAM_KM).toFixed(km < SUN_DIAM_KM * 10 ? 1 : 0)}× Sun Ø`;
  if (km < AU_KM * 4) return `${Math.round(km / SUN_DIAM_KM)}× Sun Ø`;
  if (km < AU_KM * 100) return `${(km / (AU_KM * 5.2)).toFixed(2)}× Sun-Jupiter`;
  if (km < LY_KM * 0.5) return `${Math.round(km / AU_KM).toLocaleString()} AU`;
  const ly = km / LY_KM;
  if (ly < 25) return `${(ly / 4.246).toFixed(2)}× to Proxima`;
  return `${Math.round(ly * 63241).toLocaleString()} AU`;
}

function formatRelativeSize(target) {
  if (!target) return "";
  if (target.isSpacecraft) return `${Math.round((target.sizeKm || 0.015) * 1000).toLocaleString()} m span`;
  const rKm = target.radiusKm || 0;
  if (target.isDso) {
    const dLy = (rKm * 2) / LY_KM;
    return `${dLy.toFixed(dLy < 10 ? 1 : 0)} ly across`;
  }
  if (target.isStar) {
    const rSol = rKm / SUN_RADIUS_KM;
    if (rSol > 1.05 || rSol < 0.95) return `${rSol >= 10 ? Math.round(rSol).toLocaleString() : rSol.toFixed(2)}× Sun Ø`;
    return "109× Earth Ø";
  }
  if (rKm > 0) {
    const rEarth = rKm / EARTH_RADIUS_KM;
    if (rEarth >= 0.08) return `${rEarth >= 10 ? rEarth.toFixed(1) : rEarth.toFixed(2)}× Earth Ø`;
    return `${Math.round(rKm * 2).toLocaleString()} km Ø`;
  }
  return "";
}

const ICON_SEARCH = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;
const ICON_SOUND_ON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const ICON_SOUND_OFF = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;
const ICON_PAUSE = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;
const ICON_PLAY = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;
const ICON_FIELD = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="2.2"/><path d="M12 3c-5.2 0-9 4-9 9s3.8 9 9 9"/><path d="M12 3c5.2 0 9 4 9 9s-3.8 9-9 9"/><path d="M12 6.8c-2.6 0-4.6 2.3-4.6 5.2s2 5.2 4.6 5.2"/><path d="M12 6.8c2.6 0 4.6 2.3 4.6 5.2s-2 5.2-4.6 5.2"/></svg>`;
const ICON_WIND = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M3 8h11a3 3 0 1 0-2.6-4.5"/><path d="M3 12h15a2.5 2.5 0 1 1-2.2 3.7"/><path d="M3 16h8"/></svg>`;
const ICON_CLOSE = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>`;

export function createSpaceHud(opts) {
  const style = document.createElement("style");
  style.textContent = `
    * { box-sizing: border-box; }
    #hud-root {
      position: fixed; inset: 0; pointer-events: none; z-index: 30;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Helvetica Neue", sans-serif;
      color: #edf3fa; -webkit-font-smoothing: antialiased;
    }
    #hud-root button, #hud-root input { pointer-events: auto; font-family: inherit; }

    /* Ultra-thin top progress hairline during flights */
    #transit-hairline {
      position: fixed; top: 0; left: 0; right: 0; height: 2px; z-index: 60;
      pointer-events: none; opacity: 0; transition: opacity 0.24s ease;
      background: rgba(255,255,255,0.06);
    }
    #transit-hairline-fill {
      height: 100%; width: 0%;
      background: linear-gradient(90deg, rgba(125,211,252,0.75), #ffffff);
    }

    /* Top-left quiet typographic identity + collapsible Details card */
    #identity {
      position: fixed; top: 20px; left: 24px; z-index: 36;
      max-width: min(320px, 44vw);
      text-shadow: 0 2px 14px rgba(0,0,0,0.92), 0 0 2px rgba(0,0,0,0.85);
    }
    #id-row { display: flex; align-items: baseline; gap: 10px; }
    #tel-name {
      font-size: 20px; font-weight: 600; letter-spacing: -0.025em; color: #f8fbff;
      margin: 0; line-height: 1.15;
    }
    #btn-details {
      border: 0; background: transparent; padding: 2px 8px; border-radius: 6px;
      color: rgba(186, 206, 226, 0.72); font-size: 11px; font-weight: 500; cursor: pointer;
      transition: color 0.14s, background 0.14s;
    }
    #btn-details:hover, #btn-details[aria-expanded="true"] {
      color: #fff; background: rgba(255,255,255,0.09);
    }
    #tel-summary {
      margin: 4px 0 0; font-size: 11.5px; color: rgba(206, 222, 238, 0.78);
      letter-spacing: 0.005em; line-height: 1.35;
    }
    #tel-band-pill {
      display: none; margin-top: 6px;
      font-size: 10.5px; color: #93c5fd; letter-spacing: 0.01em;
    }
    #details-card {
      margin-top: 10px; padding: 12px 14px; border-radius: 12px;
      background: rgba(8, 12, 20, 0.80); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
      border: 1px solid rgba(255,255,255,0.10); box-shadow: 0 12px 32px rgba(0,0,0,0.48);
      text-shadow: none; display: none; pointer-events: auto;
    }
    #details-card.open { display: block; }
    #tel-desc {
      margin: 0 0 10px; font-size: 11.5px; line-height: 1.45; color: rgba(214, 226, 240, 0.84);
    }
    #tel-grid { display: flex; flex-direction: column; gap: 6px; }
    .tel-row { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; font-size: 11px; }
    .tel-k { color: rgba(158, 178, 198, 0.76); }
    .tel-v { color: #f1f6fc; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; font-variant-numeric: tabular-nums; }

    /* Top-right controls + non-obstructive right-edge floating inspector rail */
    #top-right {
      position: fixed; top: 20px; right: 24px; z-index: 50;
      display: flex; flex-direction: column; align-items: flex-end; gap: 10px;
      max-height: calc(100vh - 96px);
    }
    #top-right-row { display: flex; align-items: center; gap: 8px; }
    .glass-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      height: 36px; padding: 0 12px; border-radius: 10px;
      background: rgba(9, 13, 21, 0.70); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
      border: 1px solid rgba(255,255,255,0.11); color: #eef5fc;
      font-size: 12px; font-weight: 500; cursor: pointer;
      box-shadow: 0 8px 24px rgba(0,0,0,0.34);
      transition: background 0.14s, border-color 0.14s, color 0.14s;
    }
    .glass-btn:hover { background: rgba(18, 26, 40, 0.86); border-color: rgba(255,255,255,0.22); color: #fff; }
    .icon-circle { width: 36px; padding: 0; color: rgba(210, 224, 238, 0.82); }
    .icon-circle[aria-pressed="false"] { color: rgba(148, 168, 188, 0.44); }
    #search-trigger kbd {
      font: 500 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
      padding: 2px 6px; border-radius: 6px;
      background: rgba(255,255,255,0.08); color: #b6c8da;
    }

    /* Inline flight status chip */
    #transit-chip {
      display: none; align-items: center; gap: 8px;
      padding: 6px 8px 6px 12px; border-radius: 10px;
      background: rgba(9, 13, 21, 0.82); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(125, 211, 252, 0.24); color: #e2eeff;
      font-size: 11px; white-space: nowrap; box-shadow: 0 8px 24px rgba(0,0,0,0.40);
    }
    #transit-meta { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; color: #93c5fd; font-variant-numeric: tabular-nums; }
    .transit-act {
      border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.07);
      color: #f1f5f9; border-radius: 7px; padding: 2px 8px; font-size: 10px; font-weight: 500; cursor: pointer;
    }
    .transit-act:hover { background: rgba(255,255,255,0.18); }
    .transit-act[aria-pressed="true"] { background: rgba(56, 189, 248, 0.28); border-color: rgba(125, 211, 252, 0.5); color: #e0f2fe; }

    /* Right-edge Floating Inspector Card (shared clean language for Optics & Space Weather) */
    .rail-card {
      width: min(304px, calc(100vw - 48px));
      padding: 14px 16px; border-radius: 14px;
      background: rgba(9, 13, 21, 0.82); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px);
      border: 1px solid rgba(255,255,255,0.11);
      box-shadow: 0 18px 48px rgba(0,0,0,0.58), inset 0 1px 0 rgba(255,255,255,0.05);
      display: none; flex-direction: column; gap: 14px;
      pointer-events: auto; overflow-y: auto;
      animation: rail-in 0.16s ease-out;
    }
    .rail-card.open { display: flex; }
    @keyframes rail-in {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .rail-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.08);
    }
    .rail-title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .rail-status-dot { width: 7px; height: 7px; border-radius: 50%; background: #64748b; flex-shrink: 0; }
    .rail-status-dot.wind { background: #fb923c; box-shadow: 0 0 8px rgba(251,146,60,0.65); }
    .rail-status-dot.optics { background: #93c5fd; }
    .rail-title { font-size: 12.5px; font-weight: 600; color: #f8fbff; letter-spacing: -0.01em; }
    .rail-head-acts { display: flex; align-items: center; gap: 6px; }
    .rail-close {
      width: 24px; height: 24px; border: 0; border-radius: 7px; padding: 0;
      background: transparent; color: rgba(168,188,208,0.72); cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center;
      transition: background 0.12s, color 0.12s;
    }
    .rail-close:hover { background: rgba(255,255,255,0.10); color: #fff; }
    #btn-reset-eye {
      height: 24px; padding: 0 8px; border-radius: 7px;
      border: 1px solid rgba(255,255,255,0.11); background: rgba(255,255,255,0.04);
      color: rgba(212, 226, 240, 0.85); font-size: 10.5px; font-weight: 500; cursor: pointer;
    }
    #btn-reset-eye:hover { background: rgba(255,255,255,0.12); color: #fff; }
    #btn-reset-eye:disabled { opacity: 0.34; cursor: default; pointer-events: none; }

    /* Optics controls inside right rail */
    .opt-section { display: flex; flex-direction: column; gap: 8px; }
    .opt-head {
      display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
      font-size: 11px; font-weight: 500; color: rgba(208, 222, 238, 0.86);
    }
    .opt-readout {
      font: 500 10.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #93c5fd; font-variant-numeric: tabular-nums;
    }
    #em-track-wrap { position: relative; padding: 4px 0 2px; }
    #em-track {
      position: relative; height: 10px; border-radius: 999px; cursor: pointer;
      background: linear-gradient(90deg, #3b82f6 0%, #6366f1 14%, #38bdf8 26%, #e2f2ff 34%, #fde68a 49%, #ef4444 67%, #f97316 84%, #b45309 100%);
      box-shadow: inset 0 0 0 1px rgba(255,255,255,0.18);
    }
    #em-thumb {
      position: absolute; top: 50%; left: 34%; width: 16px; height: 16px;
      transform: translate(-50%, -50%); border-radius: 50%;
      background: #ffffff; border: 2px solid #090d15;
      box-shadow: 0 2px 8px rgba(0,0,0,0.65), 0 0 0 1px rgba(255,255,255,0.8);
      pointer-events: none;
    }
    #em-ticks { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin-top: 8px; }
    #ev-ticks { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
    #em-ticks button, #ev-ticks button {
      border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.03);
      border-radius: 7px; padding: 5px 4px; color: rgba(186, 204, 224, 0.80);
      font-size: 10px; font-weight: 500; cursor: pointer; text-align: center;
      transition: background 0.12s, color 0.12s, border-color 0.12s;
    }
    #em-ticks button:hover, #ev-ticks button:hover { background: rgba(255,255,255,0.09); color: #fff; }
    #em-ticks button[aria-pressed="true"], #ev-ticks button[aria-pressed="true"] {
      background: rgba(255,255,255,0.14); border-color: rgba(255,255,255,0.26); color: #fff;
    }
    #ev-wrap { display: flex; flex-direction: column; gap: 8px; }
    #ev-slider {
      -webkit-appearance: none; appearance: none; width: 100%; height: 6px;
      border-radius: 999px; outline: none; cursor: pointer;
      background: linear-gradient(90deg, rgba(251,191,36,0.45) 0%, rgba(148,163,184,0.28) 50%, rgba(99,102,241,0.58) 100%);
    }
    #ev-slider::-webkit-slider-thumb {
      -webkit-appearance: none; appearance: none; width: 16px; height: 16px; border-radius: 50%;
      background: #fff; border: 2px solid #090d15;
      box-shadow: 0 2px 6px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.8);
      cursor: pointer;
    }

    /* Clean compact toggle row inside rail cards */
    .rail-toggle-row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.08);
    }
    .rail-toggle-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .rail-toggle-title { font-size: 11.5px; font-weight: 500; color: #e2eeff; }
    .rail-toggle-sub { font-size: 10px; color: rgba(154, 176, 200, 0.72); }
    .pill-switch {
      position: relative; width: 34px; height: 20px; border-radius: 999px; flex-shrink: 0;
      border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.08);
      padding: 0; cursor: pointer; transition: background 0.16s, border-color 0.16s;
    }
    .pill-switch::after {
      content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px;
      border-radius: 50%; background: rgba(226,236,248,0.88);
      transition: transform 0.16s ease, background 0.16s;
    }
    .pill-switch[aria-pressed="true"] { background: rgba(56, 189, 248, 0.42); border-color: rgba(125,211,252,0.65); }
    .pill-switch.warm[aria-pressed="true"] { background: rgba(251, 146, 60, 0.42); border-color: rgba(253,186,116,0.65); }
    .pill-switch[aria-pressed="true"]::after { transform: translateX(14px); background: #fff; }

    /* Space Weather compact telemetry layout inside right rail */
    #wx-grid { display: flex; flex-direction: column; gap: 6px; }
    .wx-row {
      display: flex; align-items: baseline; justify-content: space-between; gap: 10px;
      font-size: 11px;
    }
    .wx-k { color: rgba(160, 182, 206, 0.78); }
    .wx-v {
      font: 500 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #e6f0fb; font-variant-numeric: tabular-nums;
      text-align: right; max-width: 170px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .wx-v.elevated { color: #fbbf24; }
    .wx-v.severe { color: #fb7185; }
    #wx-storm-box {
      display: flex; flex-direction: column; gap: 8px;
      padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.08);
    }
    #btn-trigger-cme {
      width: 100%; height: 32px; padding: 0 12px; border-radius: 9px;
      border: 1px solid rgba(251, 146, 60, 0.42);
      background: rgba(251, 146, 60, 0.16); color: #ffedd5;
      font-size: 11.5px; font-weight: 500; cursor: pointer;
      transition: background 0.14s, border-color 0.14s;
    }
    #btn-trigger-cme:hover { background: rgba(251, 146, 60, 0.28); border-color: rgba(253,186,116,0.72); color: #fff; }
    #wx-storm-status {
      font: 500 10.5px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: rgba(176, 198, 220, 0.76); text-align: center; font-variant-numeric: tabular-nums;
    }
    #wx-storm-status.active { color: #fdba74; }

    /* Search Palette */
    #search-panel {
      width: min(352px, calc(100vw - 48px)); border-radius: 14px;
      background: rgba(8, 12, 20, 0.92); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px);
      border: 1px solid rgba(255,255,255,0.13); box-shadow: 0 24px 60px rgba(0,0,0,0.68);
      padding: 12px; pointer-events: auto;
    }
    #search-panel[hidden] { display: none; }
    #search-input-row {
      display: flex; align-items: center; gap: 8px;
      padding: 0 12px; height: 36px; border-radius: 9px;
      background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.10);
    }
    #search-input { flex: 1; background: transparent; border: 0; outline: none; color: #fff; font-size: 12.5px; }
    #search-input::placeholder { color: #7b90a6; }
    #search-close { border: 0; background: transparent; color: #8da2b8; font-size: 17px; cursor: pointer; padding: 2px 4px; }
    #search-close:hover { color: #fff; }
    #search-tabs { display: flex; gap: 4px; margin: 10px 0 8px; flex-wrap: wrap; }
    .s-tab {
      padding: 4px 9px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.08);
      background: transparent; color: #9eb3c7; font-size: 10.5px; font-weight: 500; cursor: pointer;
    }
    .s-tab[aria-pressed="true"] { background: rgba(255,255,255,0.14); color: #fff; border-color: rgba(255,255,255,0.22); }
    #search-list { max-height: min(44vh, 360px); overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 2px; }
    .s-item {
      width: 100%; text-align: left; padding: 8px 10px; border: 0; border-radius: 9px;
      background: transparent; color: #e8f1f9; cursor: pointer;
      display: flex; align-items: center; gap: 10px; transition: background 0.12s;
    }
    .s-item:hover, .s-item[aria-selected="true"] { background: rgba(125, 211, 252, 0.16); }
    .s-swatch { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
    .s-swatch.craft { border-radius: 2px; transform: rotate(45deg); }
    .s-item-main { min-width: 0; flex: 1; }
    .s-item-name { font-size: 12.5px; font-weight: 500; color: #f4f8fc; display: block; }
    .s-item-sub { font-size: 10.5px; color: #8fa6ba; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #search-footer {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      margin-top: 10px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.09);
      font-size: 11px; color: #8ca3b8;
    }
    #search-vol { width: 72px; height: 14px; accent-color: #7dd3fc; cursor: pointer; }
    #search-footer button {
      border: 0; background: transparent; color: #9bc5e2; font-size: 11px; font-weight: 500;
      cursor: pointer; padding: 3px 8px; border-radius: 6px;
    }
    #search-footer button:hover { background: rgba(255,255,255,0.09); color: #fff; }

    /* Bottom-left Scale Comparator */
    #scale-ruler {
      position: fixed; left: 24px; bottom: 20px; z-index: 28;
      display: flex; flex-direction: column; gap: 3px;
      text-shadow: 0 1px 10px rgba(0,0,0,0.95);
    }
    #scale-top { display: flex; align-items: center; gap: 8px; }
    #scale-ruler-bar {
      width: 88px; height: 4px;
      border-bottom: 1.5px solid rgba(226, 236, 246, 0.65);
      border-left: 1.5px solid rgba(226, 236, 246, 0.65);
      border-right: 1.5px solid rgba(226, 236, 246, 0.65);
    }
    #scale-ruler-label { color: #eef5fc; font: 600 10.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
    #scale-sub { font-size: 10px; color: rgba(182, 202, 222, 0.72); }

    /* Unified Observatory Bottom Dock */
    #dock-anchor {
      position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%);
      z-index: 44; display: flex; flex-direction: column; align-items: center;
      pointer-events: none; max-width: calc(100vw - 32px);
    }
    #obs-dock {
      display: inline-flex; align-items: center; gap: 2px; padding: 4px 6px;
      border-radius: 13px;
      background: rgba(9, 13, 21, 0.80); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px);
      border: 1px solid rgba(255,255,255,0.11);
      box-shadow: 0 14px 40px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.05);
      pointer-events: auto; position: relative;
    }
    .dock-sep { width: 1px; height: 18px; background: rgba(255,255,255,0.10); margin: 0 5px; flex-shrink: 0; }
    .mode-seg {
      display: inline-flex; padding: 2px; border-radius: 9px;
      background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08);
      gap: 2px;
    }
    .mode-seg button {
      height: 24px; padding: 0 9px; border: 0; border-radius: 7px;
      background: transparent; color: rgba(188,204,222,0.74);
      font-size: 11px; font-weight: 500; cursor: pointer; white-space: nowrap;
      transition: background 0.14s, color 0.14s;
    }
    .mode-seg button:hover { color: #fff; }
    .mode-seg button[aria-pressed="true"] {
      background: rgba(255,255,255,0.16); color: #fff;
    }
    .mode-seg button[data-view="illustrated"][aria-pressed="true"] {
      background: rgba(251, 191, 36, 0.24); color: #fef3c7;
    }
    .dock-btn {
      height: 30px; padding: 0 10px; border: 1px solid transparent; border-radius: 8px;
      background: transparent; color: rgba(206, 220, 236, 0.80);
      font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap;
      display: inline-flex; align-items: center; gap: 6px;
      transition: background 0.14s, color 0.14s, border-color 0.14s;
    }
    .dock-btn:hover { background: rgba(255,255,255,0.08); color: #fff; }
    .dock-btn:focus-visible { outline: 2px solid rgba(125,211,252,0.75); outline-offset: 1px; }
    .dock-btn[aria-pressed="true"], .dock-btn[aria-expanded="true"] {
      background: rgba(255,255,255,0.12); color: #fff;
    }
    #btn-mag[aria-pressed="true"] {
      background: rgba(56, 189, 248, 0.18);
      border-color: rgba(125, 211, 252, 0.42);
      color: #e0f2fe;
    }
    #btn-weather[aria-pressed="true"] {
      background: rgba(251, 146, 60, 0.18);
      border-color: rgba(253, 186, 116, 0.42);
      color: #ffedd5;
    }
    .dock-icon-btn { width: 30px; padding: 0; justify-content: center; }
    .dock-dot { width: 6px; height: 6px; border-radius: 50%; background: rgba(148,163,184,0.36); transition: background 0.15s, box-shadow 0.15s; }
    .dock-btn[aria-pressed="true"] .dock-dot { background: #7dd3fc; box-shadow: 0 0 8px rgba(125,211,252,0.65); }

    #utc-clock {
      font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: rgba(176, 196, 218, 0.74); padding: 0 6px 0 2px; white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    #btn-optics { padding: 0 10px; gap: 7px; }
    #optics-swatch { width: 7px; height: 7px; border-radius: 50%; background: #e2e8f0; flex-shrink: 0; }
    #optics-label { color: #f4f8fc; font-weight: 500; }
    #optics-meta {
      font: 500 10.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: rgba(164, 186, 210, 0.80); font-variant-numeric: tabular-nums;
    }
    #optics-chev { display: inline-flex; align-items: center; opacity: 0.62; transition: transform 0.16s, opacity 0.16s; }
    #btn-optics[aria-expanded="true"] #optics-chev { transform: rotate(180deg); opacity: 0.95; }

    /* Compact Secondary Popover above ⋯ */
    #more-wrap { position: relative; }
    #more-pop {
      position: absolute; right: 0; bottom: 42px; width: 204px;
      padding: 6px; border-radius: 12px;
      background: rgba(9, 13, 21, 0.90); backdrop-filter: blur(22px); -webkit-backdrop-filter: blur(22px);
      border: 1px solid rgba(255,255,255,0.11); box-shadow: 0 16px 40px rgba(0,0,0,0.58);
      display: none; flex-direction: column; gap: 2px;
    }
    #more-pop.open { display: flex; }
    .layer-row {
      width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 7px 9px; border: 0; border-radius: 8px; background: transparent;
      color: #d6e4f2; font-size: 11.5px; font-weight: 450; cursor: pointer; text-align: left;
      transition: background 0.12s;
    }
    .layer-row:hover { background: rgba(255,255,255,0.08); color: #fff; }
    .layer-val {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px;
      color: rgba(148, 168, 188, 0.72);
    }
    .layer-row[aria-pressed="true"] .layer-val { color: #7dd3fc; }
    .layer-row#btn-nd5[aria-pressed="true"] .layer-val { color: #fbbf24; }

    /* High-contrast text inversion in full-screen blinding star glare */
    body.glare-bright #identity,
    body.glare-bright #tel-name,
    body.glare-bright #tel-summary,
    body.glare-bright #btn-details,
    body.glare-bright #scale-ruler,
    body.glare-bright #scale-ruler-label,
    body.glare-bright #scale-sub {
      color: rgba(15, 23, 42, 0.88) !important;
      text-shadow: 0 1px 10px rgba(255,255,255,0.85) !important;
    }
    body.glare-bright #scale-ruler-bar { border-color: rgba(15, 23, 42, 0.74) !important; }

    /* Hover tooltip & toggleable screen-space pins */
    #hover-tooltip {
      position: fixed; z-index: 48; pointer-events: none; display: none;
      transform: translate(14px, -14px);
      padding: 5px 10px; border-radius: 8px;
      background: rgba(9, 14, 22, 0.88); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(255,255,255,0.14); color: #f1f5f9;
      font-size: 11.5px; font-weight: 500; white-space: nowrap;
    }
    #hover-tooltip small { color: #8fb0cc; font-weight: 400; margin-left: 6px; font-size: 10.5px; }

    #locator-layer { position: fixed; inset: 0; pointer-events: none; z-index: 20; overflow: hidden; }
    .loc-pin {
      position: fixed; transform: translate(-50%, -50%);
      display: inline-flex; align-items: center; gap: 5px;
      padding: 2px 7px 2px 5px; border-radius: 999px;
      background: rgba(6, 10, 16, 0.64); border: 1px solid rgba(255,255,255,0.15);
      color: #d8e6f4; font-size: 10px; font-weight: 500; cursor: pointer; pointer-events: auto; white-space: nowrap;
    }
    .loc-pin:hover { background: rgba(16, 28, 44, 0.92); border-color: rgba(125,211,252,0.55); color: #fff; }
    .loc-dot { width: 5px; height: 5px; border-radius: 50%; background: #94a3b8; }

    @media (max-width: 960px) {
      #scale-ruler { display: none; }
      #utc-clock { display: none; }
      #optics-meta { display: none; }
    }
  `;
  document.head.appendChild(style);

  const root = document.createElement("div");
  root.id = "hud-root";
  root.innerHTML = `
    <div id="transit-hairline"><div id="transit-hairline-fill"></div></div>
    <div id="hover-tooltip" role="status"></div>
    <div id="locator-layer" aria-hidden="true"></div>

    <section id="identity" aria-label="Target identity">
      <div id="id-row">
        <h1 id="tel-name">Inner Solar System</h1>
        <button type="button" id="btn-details" aria-expanded="false">Details ▾</button>
      </div>
      <p id="tel-summary">True 1:1 physical scale · 2.40 AU</p>
      <div id="tel-band-pill"></div>
      <div id="details-card">
        <p id="tel-desc"></p>
        <div id="tel-grid"></div>
      </div>
    </section>

    <div id="top-right">
      <div id="top-right-row">
        <button id="search-trigger" class="glass-btn" type="button" aria-expanded="false" title="Search Solar System, spacecraft, stars & nebulae (⌘K or /)">
          ${ICON_SEARCH}
          <span>Explore</span>
          <kbd>⌘K</kbd>
        </button>
        <button id="btn-sound" class="glass-btn icon-circle" type="button" aria-pressed="true" aria-label="Toggle ambient audio" title="Toggle ambient audio">
          ${ICON_SOUND_ON}
        </button>
      </div>

      <div id="transit-chip" aria-live="polite">
        <span id="transit-dest">→ Saturn</span>
        <span id="transit-meta">9.4 AU · 12s</span>
        <button id="transit-boost" class="transit-act" type="button" aria-pressed="false" title="Hold Space or Shift (or click) for 8× travel speed">Space 8×</button>
        <button id="transit-skip" class="transit-act" type="button" title="Jump instantly to destination (J)">Jump (J)</button>
      </div>

      <div id="search-panel" hidden>
        <div id="search-input-row">
          <input id="search-input" type="text" placeholder="Search planets, craft, 109k stars (e.g. Vega, HIP 32349)…" autocomplete="off" />
          <button id="search-close" type="button" aria-label="Close search">×</button>
        </div>
        <div id="search-tabs" role="tablist">
          <button type="button" class="s-tab" data-cat="all" aria-pressed="true">All</button>
          <button type="button" class="s-tab" data-cat="solar" aria-pressed="false">Solar System</button>
          <button type="button" class="s-tab" data-cat="craft" aria-pressed="false">Spacecraft</button>
          <button type="button" class="s-tab" data-cat="star" aria-pressed="false">Stars</button>
          <button type="button" class="s-tab" data-cat="dso" aria-pressed="false">Nebulae</button>
        </div>
        <div id="search-list" role="listbox"></div>
        <div id="search-footer">
          <button type="button" id="btn-overview">Inner System</button>
          <label style="display:inline-flex;align-items:center;gap:6px;">
            <span>Volume</span>
            <input id="search-vol" type="range" min="0" max="1" step="0.02" value="0.68" aria-label="Ambient volume" />
          </label>
        </div>
      </div>

      <section id="optics-drawer" class="rail-card" aria-label="Sensor and optical controls">
        <div class="rail-head">
          <div class="rail-title-wrap">
            <span class="rail-status-dot optics"></span>
            <span class="rail-title">Sensor &amp; optics</span>
          </div>
          <div class="rail-head-acts">
            <button type="button" id="btn-reset-eye" disabled>Reset</button>
            <button type="button" id="btn-optics-close" class="rail-close" aria-label="Close optics panel">${ICON_CLOSE}</button>
          </div>
        </div>

        <div class="opt-section">
          <div class="opt-head">
            <span>Wavelength</span>
            <span class="opt-readout" id="em-readout">550 nm · Optical</span>
          </div>
          <div id="em-track-wrap">
            <div id="em-track" role="slider" tabindex="0" aria-label="Electromagnetic wavelength" aria-valuemin="0" aria-valuemax="100" aria-valuenow="34">
              <div id="em-thumb"></div>
            </div>
            <div id="em-ticks">
              <button type="button" data-pos="0.00" aria-pressed="false">UV / X</button>
              <button type="button" data-pos="0.34" aria-pressed="true">Optical</button>
              <button type="button" data-pos="0.67" aria-pressed="false">H-α</button>
              <button type="button" data-pos="1.00" aria-pressed="false">IR</button>
            </div>
          </div>
        </div>

        <div class="opt-section">
          <div class="opt-head">
            <span>Sensitivity</span>
            <span class="opt-readout" id="ev-readout">0.0 EV · Human eye</span>
          </div>
          <div id="ev-wrap">
            <input id="ev-slider" type="range" min="-5" max="5" step="0.1" value="0" aria-label="Sensor sensitivity EV" />
            <div id="ev-ticks">
              <button type="button" data-ev="-5" aria-pressed="false">ND-5 (−5)</button>
              <button type="button" data-ev="0" aria-pressed="true">Eye (0)</button>
              <button type="button" data-ev="5" aria-pressed="false">Deep (+5)</button>
            </div>
          </div>
        </div>

        <div class="rail-toggle-row">
          <div class="rail-toggle-meta">
            <span class="rail-toggle-title">Coronagraph occulter</span>
            <span class="rail-toggle-sub">Masks the star disk to reveal corona</span>
          </div>
          <button type="button" id="btn-occulter" class="pill-switch" aria-pressed="false" aria-label="Toggle coronagraph occulter"></button>
        </div>
      </section>

      <section id="weather-drawer" class="rail-card" aria-label="Stellar wind and radiation readout">
        <div class="rail-head">
          <div class="rail-title-wrap">
            <span class="rail-status-dot wind"></span>
            <span class="rail-title" id="wx-title">Solar wind</span>
          </div>
          <div class="rail-head-acts">
            <button type="button" id="btn-wx-close" class="rail-close" aria-label="Close wind readout">${ICON_CLOSE}</button>
          </div>
        </div>

        <div id="wx-grid">
          <div class="wx-row">
            <span class="wx-k">Region</span>
            <span class="wx-v" id="wx-regime">Heliosphere</span>
          </div>
          <div class="wx-row">
            <span class="wx-k" id="wx-wind-label">Wind speed</span>
            <span class="wx-v" id="wx-wind">420 km/s</span>
          </div>
          <div class="wx-row">
            <span class="wx-k">Ion flux</span>
            <span class="wx-v" id="wx-dose">0.08 mSv/h</span>
          </div>
        </div>

        <div id="wx-storm-box">
          <button type="button" id="btn-trigger-cme">Launch CME storm</button>
          <span id="wx-storm-status">Quiet</span>
        </div>

        <div class="rail-toggle-row">
          <div class="rail-toggle-meta">
            <span class="rail-toggle-title">Plasma particles &amp; hits</span>
            <span class="rail-toggle-sub">Local streaks, CCD noise &amp; bursts</span>
          </div>
          <button type="button" id="btn-chaos" class="pill-switch warm" aria-pressed="true" aria-label="Toggle plasma particles and sensor hits"></button>
        </div>
      </section>
    </div>

    <div id="scale-ruler" aria-hidden="true">
      <div id="scale-top">
        <div id="scale-ruler-bar"></div>
        <span id="scale-ruler-label">0.1 AU</span>
      </div>
      <span id="scale-sub">10× Sun Ø · 50 lt-s of light</span>
    </div>

    <div id="dock-anchor">
      <nav id="obs-dock" aria-label="Observatory controls">
        <button type="button" id="btn-pause" class="dock-btn dock-icon-btn" aria-pressed="false" aria-label="Pause or resume clock" title="Pause / Resume (Space)">${ICON_PAUSE}</button>
        <button type="button" id="btn-rate" class="dock-btn" title="Cycle time speed">1d/s</button>
        <span id="utc-clock">Dec 31, 2026</span>

        <span class="dock-sep" aria-hidden="true"></span>

        <div class="mode-seg" role="group" aria-label="View style">
          <button type="button" data-view="physical" aria-pressed="true" title="Closer to true 1:1 scale, lighting & glare">Physical</button>
          <button type="button" data-view="illustrated" aria-pressed="false" title="Textbook Solar System model: larger planets on clean spaced orbits">Illustrated</button>
        </div>

        <span class="dock-sep" aria-hidden="true"></span>

        <button type="button" id="btn-optics" class="dock-btn" aria-expanded="false" title="Wavelength, sensitivity EV, ND-5 & coronagraph">
          <span id="optics-swatch"></span>
          <span id="optics-label">Optical</span>
          <span id="optics-meta">0.0 EV</span>
          <span id="optics-chev" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg></span>
        </button>

        <span class="dock-sep" aria-hidden="true"></span>

        <button type="button" id="btn-orbits" class="dock-btn" aria-pressed="true" title="Cycle orbital paths (O)">
          <span class="dock-dot"></span>
          <span id="val-orbits">Orbits</span>
        </button>
        <button type="button" id="btn-labels" class="dock-btn" aria-pressed="false" title="Toggle object labels (L)">
          <span class="dock-dot"></span>
          <span>Labels</span>
        </button>
        <button type="button" id="btn-mag" class="dock-btn" aria-pressed="false" title="Toggle planetary magnetospheres & spinning stellar Parker magnetic fields (M)">
          ${ICON_FIELD}
          <span>Field</span>
        </button>
        <button type="button" id="btn-weather" class="dock-btn" aria-pressed="false" aria-expanded="false" title="Toggle solar/stellar wind, radiation & CME storms (W)">
          ${ICON_WIND}
          <span>Wind</span>
        </button>

        <div id="more-wrap">
          <div id="more-pop" role="menu">
            <button type="button" class="layer-row" id="btn-nd5" aria-pressed="false"><span>ND-5 Solar Filter</span><span class="layer-val" id="val-nd5">Off</span></button>
            <button type="button" class="layer-row" id="btn-grid" aria-pressed="false"><span>Ecliptic Grid (G)</span><span class="layer-val" id="val-grid">Off</span></button>
            <button type="button" class="layer-row" id="btn-exp" aria-pressed="true"><span>Auto Exposure</span><span class="layer-val" id="val-exp">On</span></button>
          </div>
          <button type="button" id="btn-more" class="dock-btn dock-icon-btn" aria-expanded="false" aria-label="More options" title="ND-5 Filter, Ecliptic Grid & Auto Exposure">⋯</button>
        </div>
      </nav>
    </div>
  `;
  document.body.appendChild(root);

  // --- Details Disclosure ---
  const btnDetails = root.querySelector("#btn-details");
  const detailsCard = root.querySelector("#details-card");
  btnDetails.onclick = () => {
    const open = detailsCard.classList.toggle("open");
    btnDetails.setAttribute("aria-expanded", String(open));
    btnDetails.textContent = open ? "Details ▴" : "Details ▾";
  };

  // --- Hover tooltip guard ---
  const dockAnchor = root.querySelector("#dock-anchor");
  const topRight = root.querySelector("#top-right");
  const hoverTooltip = root.querySelector("#hover-tooltip");
  dockAnchor.addEventListener("pointermove", () => {
    if (hoverTooltip) hoverTooltip.style.display = "none";
  });
  topRight.addEventListener("pointermove", () => {
    if (hoverTooltip) hoverTooltip.style.display = "none";
  });

  // --- Optics Panel (right edge rail, zero center obstruction) ---
  const btnOptics = root.querySelector("#btn-optics");
  const btnOpticsClose = root.querySelector("#btn-optics-close");
  const opticsDrawer = root.querySelector("#optics-drawer");
  const opticsSwatch = root.querySelector("#optics-swatch");
  const opticsLabel = root.querySelector("#optics-label");
  const opticsMeta = root.querySelector("#optics-meta");
  const btnResetEye = root.querySelector("#btn-reset-eye");
  const btnNd5 = root.querySelector("#btn-nd5");
  const valNd5 = root.querySelector("#val-nd5");
  const bandPill = root.querySelector("#tel-band-pill");
  const emTrack = root.querySelector("#em-track");
  const emThumb = root.querySelector("#em-thumb");
  const emReadout = root.querySelector("#em-readout");
  const evSlider = root.querySelector("#ev-slider");
  const evReadout = root.querySelector("#ev-readout");
  const btnOcculter = root.querySelector("#btn-occulter");

  let preNd5Ev = 0.0;

  function formatSpectrumLabel(pos) {
    if (pos < 0.16) return { wave: `${Math.round(17 + (pos / 0.16) * 28)} nm`, band: "UV / X", swatch: "#60a5fa", idx: 0 };
    if (pos < 0.52) {
      const nm = Math.round(380 + ((pos - 0.16) / 0.36) * 240);
      return { wave: `${nm} nm`, band: "Optical", swatch: "#e2f2ff", idx: 1 };
    }
    if (pos < 0.82) return { wave: "656.3 nm", band: "H-α", swatch: "#f87171", idx: 2 };
    const um = (1.2 + ((pos - 0.82) / 0.18) * 13.8).toFixed(1);
    return { wave: `${um} µm`, band: "IR", swatch: "#f59e0b", idx: 3 };
  }

  function formatEvLabel(ev) {
    const sign = ev > 0.05 ? "+" : ev < -0.05 ? "−" : "";
    const evTxt = `${sign}${Math.abs(ev).toFixed(1)} EV`;
    if (ev <= -4.4) return { short: "−5.0 EV", full: `${evTxt} · ND-5`, snap: -5 };
    if (ev < -0.3) return { short: evTxt, full: `${evTxt} · ND ${(-ev).toFixed(1)}`, snap: null };
    if (ev <= 0.3) return { short: "0.0 EV", full: "0.0 EV · Human eye", snap: 0 };
    const mLim = (6.0 + (ev / 5.0) * 5.8).toFixed(1);
    return { short: evTxt, full: `${evTxt} · ${mLim} mag`, snap: ev >= 4.4 ? 5 : null };
  }

  function syncOpticsUi() {
    const pos = opts.spectralBus.getSpectrumPos ? opts.spectralBus.getSpectrumPos() : 0.34;
    const ev = opts.spectralBus.getSensitivity ? opts.spectralBus.getSensitivity() : 0.0;
    const occOn = opts.spectralBus.getOcculter ? opts.spectralBus.getOcculter() : false;
    const spec = formatSpectrumLabel(pos);
    const evInfo = formatEvLabel(ev);
    const isNd5On = ev <= -4.4;
    const isDefaultEye = Math.abs(pos - 0.34) < 0.04 && Math.abs(ev) < 0.2 && !occOn;

    emThumb.style.left = `${(pos * 100).toFixed(1)}%`;
    emTrack.setAttribute("aria-valuenow", String(Math.round(pos * 100)));
    emReadout.textContent = `${spec.wave} · ${spec.band}`;

    opticsDrawer.querySelectorAll("#em-ticks button").forEach((b, i) => {
      b.setAttribute("aria-pressed", String(i === spec.idx));
    });

    evSlider.value = String(ev);
    evReadout.textContent = evInfo.full;
    opticsDrawer.querySelectorAll("#ev-ticks button").forEach((b) => {
      b.setAttribute("aria-pressed", String(evInfo.snap === parseFloat(b.dataset.ev)));
    });

    btnOcculter.setAttribute("aria-pressed", String(occOn));
    btnResetEye.disabled = isDefaultEye;

    btnNd5.setAttribute("aria-pressed", String(isNd5On));
    valNd5.textContent = isNd5On ? "On" : "Off";

    opticsSwatch.style.background = spec.swatch;
    opticsLabel.textContent = occOn ? `${spec.band} · Occ` : spec.band;
    opticsMeta.textContent = evInfo.short;

    if (!isDefaultEye) {
      bandPill.style.display = "block";
      bandPill.textContent = `${occOn ? "Occulter · " : ""}${spec.band} (${spec.wave}) · ${evInfo.short}`;
    } else {
      bandPill.style.display = "none";
    }
  }

  function closeRightPanels() {
    opticsDrawer.classList.remove("open");
    btnOptics.setAttribute("aria-expanded", "false");
    weatherDrawer.classList.remove("open");
    btnWeather.setAttribute("aria-expanded", "false");
  }

  function setSpectrum(id) {
    opts.spectralBus.setMode(id);
    syncOpticsUi();
  }

  btnOptics.onclick = () => {
    const open = !opticsDrawer.classList.contains("open");
    closeRightPanels();
    closeSearch();
    morePop.classList.remove("open");
    btnMore.setAttribute("aria-expanded", "false");
    opticsDrawer.classList.toggle("open", open);
    btnOptics.setAttribute("aria-expanded", String(open));
  };
  btnOpticsClose.onclick = () => {
    opticsDrawer.classList.remove("open");
    btnOptics.setAttribute("aria-expanded", "false");
  };

  btnResetEye.onclick = () => {
    opts.spectralBus.setMode("visible");
    if (opts.spectralBus.setOcculter) opts.spectralBus.setOcculter(false);
    syncOpticsUi();
  };

  btnOcculter.onclick = () => {
    const next = !(opts.spectralBus.getOcculter && opts.spectralBus.getOcculter());
    if (opts.spectralBus.setOcculter) opts.spectralBus.setOcculter(next);
    syncOpticsUi();
  };

  btnNd5.onclick = () => {
    const curEv = opts.spectralBus.getSensitivity ? opts.spectralBus.getSensitivity() : 0;
    if (curEv <= -4.4) {
      opts.spectralBus.setSensitivity(preNd5Ev > -4.0 ? preNd5Ev : 0.0);
    } else {
      preNd5Ev = curEv;
      opts.spectralBus.setSensitivity(-5.0);
    }
    syncOpticsUi();
  };

  let draggingEm = false;
  function applyEmPointer(clientX) {
    const rect = emTrack.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    if (opts.spectralBus.setSpectrumPos) opts.spectralBus.setSpectrumPos(t);
    syncOpticsUi();
  }
  emTrack.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    draggingEm = true;
    emTrack.setPointerCapture?.(e.pointerId);
    applyEmPointer(e.clientX);
  });
  emTrack.addEventListener("pointermove", (e) => {
    if (!draggingEm) return;
    e.stopPropagation();
    applyEmPointer(e.clientX);
  });
  emTrack.addEventListener("pointerup", () => { draggingEm = false; });
  emTrack.addEventListener("pointercancel", () => { draggingEm = false; });

  opticsDrawer.querySelectorAll("#em-ticks button").forEach((b) => {
    b.onclick = () => {
      if (opts.spectralBus.setSpectrumPos) opts.spectralBus.setSpectrumPos(parseFloat(b.dataset.pos));
      syncOpticsUi();
    };
  });
  evSlider.addEventListener("input", (e) => {
    if (opts.spectralBus.setSensitivity) opts.spectralBus.setSensitivity(parseFloat(e.target.value));
    syncOpticsUi();
  });
  opticsDrawer.querySelectorAll("#ev-ticks button").forEach((b) => {
    b.onclick = () => {
      if (opts.spectralBus.setSensitivity) opts.spectralBus.setSensitivity(parseFloat(b.dataset.ev));
      syncOpticsUi();
    };
  });
  syncOpticsUi();

  // --- Space Weather / Stellar Wind Panel (decoupled from Field!) ---
  const weatherDrawer = root.querySelector("#weather-drawer");
  const btnWeather = root.querySelector("#btn-weather");
  const btnWxClose = root.querySelector("#btn-wx-close");
  const btnTriggerCme = root.querySelector("#btn-trigger-cme");
  const btnChaos = root.querySelector("#btn-chaos");
  const wxTitleEl = root.querySelector("#wx-title");
  const wxRegimeEl = root.querySelector("#wx-regime");
  const wxWindLabelEl = root.querySelector("#wx-wind-label");
  const wxWindEl = root.querySelector("#wx-wind");
  const wxDoseEl = root.querySelector("#wx-dose");
  const wxStormStatusEl = root.querySelector("#wx-storm-status");

  let weatherOn = false;
  let chaosOn = true;

  function setSpaceWeatherUi(on, openPanel = on) {
    weatherOn = Boolean(on);
    btnWeather.setAttribute("aria-pressed", String(weatherOn));
    if (opts.onSpaceWeatherToggle) opts.onSpaceWeatherToggle(weatherOn);
    if (openPanel && weatherOn) {
      closeRightPanels();
      closeSearch();
      morePop.classList.remove("open");
      btnMore.setAttribute("aria-expanded", "false");
      weatherDrawer.classList.add("open");
      btnWeather.setAttribute("aria-expanded", "true");
    } else if (!weatherOn) {
      weatherDrawer.classList.remove("open");
      btnWeather.setAttribute("aria-expanded", "false");
    }
  }

  function setChaosUi(on) {
    chaosOn = Boolean(on);
    btnChaos.setAttribute("aria-pressed", String(chaosOn));
    if (opts.onChaosToggle) opts.onChaosToggle(chaosOn);
  }

  // Clicking Wind directly toggles Wind on/off cleanly; turning on opens the compact right-rail readout
  btnWeather.onclick = () => {
    setSpaceWeatherUi(!weatherOn, !weatherOn);
  };
  btnWxClose.onclick = () => {
    weatherDrawer.classList.remove("open");
    btnWeather.setAttribute("aria-expanded", "false");
  };
  btnChaos.onclick = () => setChaosUi(!chaosOn);
  btnTriggerCme.onclick = () => {
    if (!weatherOn) setSpaceWeatherUi(true, true);
    if (opts.onTriggerSolarStorm) opts.onTriggerSolarStorm();
  };

  function updateWeatherTelemetry(tel) {
    if (!tel) return;
    if (wxTitleEl) wxTitleEl.textContent = tel.windLabel || "Solar wind";
    if (wxRegimeEl) wxRegimeEl.textContent = tel.regime || "Heliosphere";
    if (wxWindEl) {
      const isInterstellar = Boolean(tel.regime && tel.regime.includes("Interstellar"));
      if (wxWindLabelEl) wxWindLabelEl.textContent = isInterstellar ? "ISM wind" : (tel.windLabel || "Solar wind");
      wxWindEl.textContent = `${Math.round(tel.windSpeedKmS)} km/s`;
    }
    if (wxDoseEl) {
      const d = tel.doseMSvHr || 0;
      const fmt = d >= 100 ? `${Math.round(d)}` : d >= 10 ? d.toFixed(1) : d.toFixed(2);
      wxDoseEl.textContent = `${fmt} mSv/h`;
      wxDoseEl.classList.toggle("severe", d > 12);
      wxDoseEl.classList.toggle("elevated", d > 1.5 && d <= 12);
    }
    if (wxStormStatusEl) {
      if (tel.activeStormLabel) {
        wxStormStatusEl.textContent = tel.activeStormLabel;
        wxStormStatusEl.classList.add("active");
      } else {
        wxStormStatusEl.textContent = tel.doseLevel || "Quiet";
        wxStormStatusEl.classList.remove("active");
      }
    }
  }

  // --- View Style (Physical vs Illustrated) ---
  let viewMode = "physical";
  const viewBtns = root.querySelectorAll(".mode-seg button[data-view]");
  function setViewModeUi(mode) {
    viewMode = mode === "illustrated" ? "illustrated" : "physical";
    viewBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === viewMode)));
    if (opts.onViewModeChange) opts.onViewModeChange(viewMode);
  }
  viewBtns.forEach((b) => {
    b.onclick = () => setViewModeUi(b.dataset.view);
  });

  // --- Primary Layers & Secondary Overflow ---
  const moreWrap = root.querySelector("#more-wrap");
  const morePop = root.querySelector("#more-pop");
  const btnMore = root.querySelector("#btn-more");
  btnMore.onclick = () => {
    const open = morePop.classList.toggle("open");
    btnMore.setAttribute("aria-expanded", String(open));
  };

  const orbitModes = ["planets", "all", "off"];
  const orbitLabels = { planets: "Orbits", all: "All Orbits", off: "Orbits" };
  let orbitIdx = 0;
  const btnOrbits = root.querySelector("#btn-orbits");
  const valOrbits = root.querySelector("#val-orbits");
  function cycleOrbits() {
    orbitIdx = (orbitIdx + 1) % orbitModes.length;
    const mode = orbitModes[orbitIdx];
    valOrbits.textContent = orbitLabels[mode];
    btnOrbits.setAttribute("aria-pressed", String(mode !== "off"));
    opts.onOrbitModeChange(mode);
  }
  btnOrbits.onclick = cycleOrbits;

  let labelsOn = false;
  const btnLabels = root.querySelector("#btn-labels");
  const locatorLayer = root.querySelector("#locator-layer");
  function toggleLabels() {
    labelsOn = !labelsOn;
    btnLabels.setAttribute("aria-pressed", String(labelsOn));
    locatorLayer.style.display = labelsOn ? "block" : "none";
    opts.onLabelsToggle(labelsOn);
  }
  btnLabels.onclick = toggleLabels;
  locatorLayer.style.display = "none";

  let magOn = false;
  const btnMag = root.querySelector("#btn-mag");
  function setMagUi(on) {
    magOn = Boolean(on);
    btnMag.setAttribute("aria-pressed", String(magOn));
    opts.onMagToggle(magOn);
  }
  function toggleMag() {
    setMagUi(!magOn);
  }
  btnMag.onclick = toggleMag;

  let gridOn = false;
  const btnGrid = root.querySelector("#btn-grid");
  const valGrid = root.querySelector("#val-grid");
  function toggleGrid() {
    gridOn = !gridOn;
    btnGrid.setAttribute("aria-pressed", String(gridOn));
    valGrid.textContent = gridOn ? "On" : "Off";
    if (opts.onGridToggle) opts.onGridToggle(gridOn);
  }
  btnGrid.onclick = toggleGrid;

  let autoEv = true;
  const btnExp = root.querySelector("#btn-exp");
  const valExp = root.querySelector("#val-exp");
  btnExp.onclick = () => {
    autoEv = !autoEv;
    btnExp.setAttribute("aria-pressed", String(autoEv));
    valExp.textContent = autoEv ? "On" : "Off";
    opts.onExposureToggle(autoEv);
  };

  // --- Time & Sound ---
  let paused = false;
  const btnPause = root.querySelector("#btn-pause");
  function togglePause() {
    paused = !paused;
    btnPause.innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
    btnPause.setAttribute("aria-pressed", String(paused));
    opts.onPauseToggle(paused);
  }
  btnPause.onclick = togglePause;

  let rateIdx = 3;
  const btnRate = root.querySelector("#btn-rate");
  btnRate.textContent = TIME_RATES[rateIdx].label;
  btnRate.title = TIME_RATES[rateIdx].title;
  btnRate.onclick = () => {
    rateIdx = (rateIdx + 1) % TIME_RATES.length;
    btnRate.textContent = TIME_RATES[rateIdx].label;
    btnRate.title = TIME_RATES[rateIdx].title;
    opts.onTimeRateChange(TIME_RATES[rateIdx].daysPerSec);
  };

  let soundOn = true;
  const btnSound = root.querySelector("#btn-sound");
  btnSound.onclick = () => {
    soundOn = !soundOn;
    btnSound.setAttribute("aria-pressed", String(soundOn));
    btnSound.innerHTML = soundOn ? ICON_SOUND_ON : ICON_SOUND_OFF;
    opts.onSoundToggle(soundOn);
  };

  const volSlider = root.querySelector("#search-vol");
  if (volSlider && opts.onVolumeChange) {
    volSlider.addEventListener("input", (e) => {
      const v = parseFloat(e.target.value);
      opts.onVolumeChange(v);
      if (v > 0 && !soundOn) {
        soundOn = true;
        btnSound.setAttribute("aria-pressed", "true");
        btnSound.innerHTML = ICON_SOUND_ON;
        opts.onSoundToggle(true);
      }
    });
  }

  const btnBoost = root.querySelector("#transit-boost");
  btnBoost.onclick = (e) => {
    e.stopPropagation();
    if (opts.onBoostTransit) opts.onBoostTransit();
  };
  root.querySelector("#transit-skip").onclick = (e) => {
    e.stopPropagation();
    opts.onSkipTransit();
  };

  // --- Search Palette ---
  const searchTrigger = root.querySelector("#search-trigger");
  const searchPanel = root.querySelector("#search-panel");
  const searchInput = root.querySelector("#search-input");
  const searchList = root.querySelector("#search-list");
  let catalogItems = [];
  let activeCat = "all";
  let filtered = [];
  let selectedIdx = 0;

  function renderSearchList() {
    const q = (searchInput.value || "").trim().toLowerCase();
    const base = catalogItems.filter((item) => {
      if (activeCat !== "all" && item.cat !== activeCat) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || (item.sub || "").toLowerCase().includes(q);
    });
    if ((activeCat === "all" || activeCat === "star") && opts.onSearchStars) {
      const seenNames = new Set(base.map((b) => b.name.toLowerCase()));
      const extra = opts.onSearchStars(q, q ? 48 : 30);
      for (let i = 0; i < extra.length; i++) {
        if (!seenNames.has(extra[i].name.toLowerCase())) {
          seenNames.add(extra[i].name.toLowerCase());
          base.push(extra[i]);
        }
      }
    }
    filtered = base;
    selectedIdx = Math.min(selectedIdx, Math.max(0, filtered.length - 1));
    searchList.innerHTML = "";
    const frag = document.createDocumentFragment();
    filtered.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "s-item";
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", String(idx === selectedIdx));
      btn.innerHTML = `<span class="s-swatch ${item.cat === "craft" ? "craft" : ""}" style="background:${item.color || "#94a3b8"}"></span><span class="s-item-main"><span class="s-item-name">${item.name}</span><span class="s-item-sub">${item.sub || ""}</span></span>`;
      btn.onclick = () => {
        const targetObj = item.materialize ? item.materialize() : item.target;
        if (targetObj) opts.onSelectTarget(targetObj);
        closeSearch();
      };
      frag.appendChild(btn);
    });
    searchList.appendChild(frag);
  }

  function openSearch() {
    closeRightPanels();
    searchPanel.hidden = false;
    searchTrigger.setAttribute("aria-expanded", "true");
    renderSearchList();
    searchInput.focus();
    searchInput.select();
  }
  function closeSearch() {
    searchPanel.hidden = true;
    searchTrigger.setAttribute("aria-expanded", "false");
  }

  searchTrigger.onclick = () => (searchPanel.hidden ? openSearch() : closeSearch());
  root.querySelector("#search-close").onclick = closeSearch;
  root.querySelector("#btn-overview").onclick = () => {
    opts.onResetOverview();
    closeSearch();
  };
  root.querySelectorAll(".s-tab").forEach((tab) => {
    tab.onclick = () => {
      activeCat = tab.dataset.cat;
      root.querySelectorAll(".s-tab").forEach((t) => t.setAttribute("aria-pressed", String(t === tab)));
      selectedIdx = 0;
      renderSearchList();
    };
  });
  searchInput.addEventListener("input", () => {
    selectedIdx = 0;
    renderSearchList();
  });
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      selectedIdx = Math.min(filtered.length - 1, selectedIdx + 1);
      updateSelected();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selectedIdx = Math.max(0, selectedIdx - 1);
      updateSelected();
    } else if (e.key === "Enter" && filtered[selectedIdx]) {
      e.preventDefault();
      const item = filtered[selectedIdx];
      const targetObj = item.materialize ? item.materialize() : item.target;
      if (targetObj) opts.onSelectTarget(targetObj);
      closeSearch();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeSearch();
    }
  });

  function updateSelected() {
    const rows = searchList.querySelectorAll(".s-item");
    rows.forEach((r, i) => r.setAttribute("aria-selected", String(i === selectedIdx)));
    if (rows[selectedIdx]) rows[selectedIdx].scrollIntoView({ block: "nearest" });
  }

  function closeAllPanels() {
    closeSearch();
    closeRightPanels();
    morePop.classList.remove("open");
    btnMore.setAttribute("aria-expanded", "false");
    detailsCard.classList.remove("open");
    btnDetails.setAttribute("aria-expanded", "false");
    btnDetails.textContent = "Details ▾";
  }

  document.addEventListener("pointerdown", (e) => {
    const insideTopRight = topRight.contains(e.target);
    const insideDock = dockAnchor.contains(e.target);
    const insideIdentity = root.querySelector("#identity").contains(e.target);
    if (!searchPanel.hidden && !insideTopRight) closeSearch();
    if (opticsDrawer.classList.contains("open") && !insideTopRight && !insideDock) {
      opticsDrawer.classList.remove("open");
      btnOptics.setAttribute("aria-expanded", "false");
    }
    if (weatherDrawer.classList.contains("open") && !insideTopRight && !insideDock) {
      weatherDrawer.classList.remove("open");
      btnWeather.setAttribute("aria-expanded", "false");
    }
    if (morePop.classList.contains("open") && !moreWrap.contains(e.target)) {
      morePop.classList.remove("open");
      btnMore.setAttribute("aria-expanded", "false");
    }
    if (detailsCard.classList.contains("open") && !insideIdentity) {
      detailsCard.classList.remove("open");
      btnDetails.setAttribute("aria-expanded", "false");
      btnDetails.textContent = "Details ▾";
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (
      !searchPanel.hidden ||
      opticsDrawer.classList.contains("open") ||
      weatherDrawer.classList.contains("open") ||
      morePop.classList.contains("open") ||
      detailsCard.classList.contains("open")
    )) {
      e.preventDefault();
      e.stopPropagation();
      closeAllPanels();
      return;
    }
    if (e.target && e.target.matches?.("input,textarea")) return;
    if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") || e.key === "/") {
      e.preventDefault();
      openSearch();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const flyingNow = Boolean(opts.isFlying && opts.isFlying());
    if (e.key === " ") {
      e.preventDefault();
      if (flyingNow) {
        if (opts.onBoostHold) opts.onBoostHold(true);
      } else {
        togglePause();
      }
      return;
    }
    if (e.key === "Shift" && flyingNow) {
      if (opts.onBoostHold) opts.onBoostHold(true);
      return;
    }
    if (e.key.toLowerCase() === "j" && flyingNow) {
      e.preventDefault();
      opts.onSkipTransit();
      return;
    }
    else if (e.key.toLowerCase() === "o") cycleOrbits();
    else if (e.key.toLowerCase() === "l") toggleLabels();
    else if (e.key.toLowerCase() === "m") toggleMag();
    else if (e.key.toLowerCase() === "g") toggleGrid();
    else if (e.key.toLowerCase() === "w") setSpaceWeatherUi(!weatherOn, !weatherOn);
    else if (e.key >= "1" && e.key <= "7") {
      const idx = parseInt(e.key, 10) - 1;
      if (SPECTRAL_MODES[idx]) setSpectrum(SPECTRAL_MODES[idx].id);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === " " || e.key === "Shift") {
      if (opts.onBoostHold) opts.onBoostHold(false);
    }
  });
  window.addEventListener("blur", () => {
    if (opts.onBoostHold) opts.onBoostHold(false);
  });

  // --- Screen-Space Locator Pool ---
  const pinPool = [];
  function ensurePin(idx) {
    if (!pinPool[idx]) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "loc-pin";
      el.innerHTML = `<span class="loc-dot"></span><span class="loc-txt"></span>`;
      el.style.display = "none";
      locatorLayer.appendChild(el);
      pinPool[idx] = el;
    }
    return pinPool[idx];
  }

  function updateLocators(pins) {
    if (!labelsOn) return;
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const el = ensurePin(i);
      el.style.display = "inline-flex";
      el.style.left = `${(Number.isFinite(p.x) ? p.x : 0).toFixed(1)}px`;
      el.style.top = `${(Number.isFinite(p.y) ? p.y : 0).toFixed(1)}px`;
      el.querySelector(".loc-dot").style.background = p.color || "#94a3b8";
      el.querySelector(".loc-txt").textContent = p.label || p.name || "";
      el.onclick = () => opts.onSelectTarget(p.target);
    }
    for (let i = pins.length; i < pinPool.length; i++) {
      pinPool[i].style.display = "none";
    }
  }

  // --- Telemetry, Scale Comparator & Flight Chip ---
  const telName = root.querySelector("#tel-name");
  const telSummary = root.querySelector("#tel-summary");
  const telDesc = root.querySelector("#tel-desc");
  const telGrid = root.querySelector("#tel-grid");
  const utcClock = root.querySelector("#utc-clock");
  const scaleBar = root.querySelector("#scale-ruler-bar");
  const scaleLabel = root.querySelector("#scale-ruler-label");
  const scaleSub = root.querySelector("#scale-sub");
  const transitHairline = root.querySelector("#transit-hairline");
  const transitHairFill = root.querySelector("#transit-hairline-fill");
  const transitChip = root.querySelector("#transit-chip");
  const transitDest = root.querySelector("#transit-dest");
  const transitMeta = root.querySelector("#transit-meta");

  const SCALE_BAR_TARGET_PX = 88;
  const SCALE_UNITS = [
    { label: "m", km: 1e-3, maxKm: 1.0 },
    { label: "km", km: 1.0, maxKm: 1e6 },
    { label: "M km", km: 1e6, maxKm: 2e7 },
    { label: "AU", km: AU_KM, maxKm: LY_KM * 0.1 },
    { label: "ly", km: LY_KM, maxKm: LY_KM * 10000 },
    { label: "kly", km: LY_KM * 1000, maxKm: Infinity },
  ];

  function niceRound(x) {
    if (!Number.isFinite(x) || x <= 0) return 1;
    const exp = Math.floor(Math.log10(x));
    const f = x / Math.pow(10, exp);
    const nf = f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10;
    return nf * Math.pow(10, exp);
  }

  function formatNiceValue(val) {
    if (val >= 1) return Math.round(val).toLocaleString();
    const decimals = Math.max(1, -Math.floor(Math.log10(val)));
    return val.toFixed(decimals);
  }

  function computeScaleBar(kmPerPx) {
    if (!Number.isFinite(kmPerPx) || kmPerPx <= 0) {
      return { km: 1, px: SCALE_BAR_TARGET_PX, label: "1 km" };
    }
    const rawKm = kmPerPx * SCALE_BAR_TARGET_PX;
    let unit = SCALE_UNITS.find((u) => rawKm < u.maxKm) || SCALE_UNITS[SCALE_UNITS.length - 1];
    let val = niceRound(rawKm / unit.km);
    if (unit.label === "m" && val >= 1000) {
      unit = SCALE_UNITS[1];
      val /= 1000;
    }
    const km = val * unit.km;
    const px = Math.max(40, Math.min(160, km / kmPerPx));
    return { km, px, label: `${formatNiceValue(val)} ${unit.label}` };
  }

  function updateTelemetry(jd, target, camDistKm, fovDeg, transitStatus) {
    utcClock.textContent = formatShortUtc(jd);

    const viewH = Math.max(1, window.innerHeight);
    const kmPerPx = (2 * camDistKm * Math.tan((fovDeg * Math.PI) / 360)) / viewH;
    const bar = computeScaleBar(kmPerPx);
    scaleBar.style.width = `${bar.px.toFixed(1)}px`;
    scaleLabel.textContent = bar.label;
    scaleSub.textContent = `${humanScaleAnchor(bar.km)} · ${formatLightTimeKm(bar.km)} of light`;

    if (transitStatus) {
      transitHairline.style.opacity = "1";
      const prog = Number.isFinite(transitStatus.progress) ? transitStatus.progress : 0;
      transitHairFill.style.width = `${(Math.max(0, Math.min(1, prog)) * 100).toFixed(1)}%`;
      transitChip.style.display = "inline-flex";
      transitDest.textContent = `→ ${transitStatus.destName}`;
      transitMeta.textContent = transitStatus.phase === "aim"
        ? "Centering…"
        : `${transitStatus.remText}${transitStatus.speedText ? ` · ${transitStatus.speedText}` : ""}${transitStatus.etaText ? ` · ${transitStatus.etaText}` : ""}`;
      btnBoost.setAttribute("aria-pressed", String(Boolean(transitStatus.boosted)));
      btnBoost.textContent = transitStatus.boosted ? (transitStatus.boostLabel || "8×") : "Space 8×";
    } else {
      transitHairline.style.opacity = "0";
      transitChip.style.display = "none";
    }

    if (!target) return;
    const cfg = target.cfg || target;
    telName.textContent = cfg.name || target.name || "Solar System";

    const sunDistKm = target.posKm ? Math.hypot(target.posKm[0], target.posKm[1], target.posKm[2]) : 0;
    const relSize = formatRelativeSize(target);
    const typeStr = cfg.type || cfg.spec || "";

    const bits = [];
    if (typeStr) bits.push(typeStr);
    if (target.id === "inner-system" || target.id === "solar-system-overview") {
      bits.push(`${formatDistanceKm(camDistKm)} range`);
    } else {
      if (relSize) bits.push(relSize);
      if (sunDistKm > 1e4) bits.push(formatDistanceKm(sunDistKm));
    }
    telSummary.textContent = bits.join(" · ");

    if (detailsCard.classList.contains("open")) {
      telDesc.textContent = cfg.desc || target.desc || "";
      telDesc.style.display = telDesc.textContent ? "block" : "none";
      const rows = [];
      if (relSize && target.id !== "inner-system" && target.id !== "solar-system-overview") rows.push(["Scale", `${formatDistanceKm(target.radiusKm || 0)} · ${relSize}`]);
      rows.push(["Camera range", formatDistanceKm(camDistKm)]);
      if (sunDistKm > 1e4) rows.push([target.isDso ? "From Earth" : "From Sun", `${formatDistanceKm(sunDistKm)} (${formatLightTimeKm(sunDistKm)})`]);
      if (target.isStar && cfg.tempK) rows.push(["Surface temp", `${cfg.tempK.toLocaleString()} K`]);
      if (Number.isFinite(target.speedKmS) && target.speedKmS > 0) rows.push(["Orbital speed", `${target.speedKmS.toFixed(2)} km/s`]);
      if (target.isSpacecraft && target.rangeLabel) rows.push(["Orbit", target.rangeLabel]);
      telGrid.innerHTML = rows
        .map(([k, v]) => `<div class="tel-row"><span class="tel-k">${k}</span><span class="tel-v">${v}</span></div>`)
        .join("");
    }
  }

  return {
    setCatalog: (items) => { catalogItems = items; },
    setSpectrum,
    setSpaceWeather: (on) => setSpaceWeatherUi(on, Boolean(on)),
    setMag: setMagUi,
    setViewMode: setViewModeUi,
    updateTelemetry,
    updateWeatherTelemetry,
    updateLocators,
    getInitialTimeRate: () => TIME_RATES[rateIdx].daysPerSec,
    isSearchOpen: () => !searchPanel.hidden,
    isAnyPanelOpen: () =>
      !searchPanel.hidden ||
      opticsDrawer.classList.contains("open") ||
      weatherDrawer.classList.contains("open") ||
      morePop.classList.contains("open") ||
      detailsCard.classList.contains("open"),
    closeAllPanels,
  };
}
