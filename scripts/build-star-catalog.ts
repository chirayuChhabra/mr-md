// Compiles the official HYG v3.8 real star database (Hipparcos + Yale Bright Star + Gliese)
// into an ultra-compact Float32 3D binary catalog (`stars_hyg.bin`) + compact searchable name index (`stars_names.json`).
// Frame matches `constants.js`: right-handed J2000 Ecliptic (+X Vernal Equinox, +Y North Ecliptic Pole, -Z lon +90).

import { gunzipSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const OBLIQUITY = (23.4392911 * Math.PI) / 180;
const COS_E = Math.cos(OBLIQUITY);
const SIN_E = Math.sin(OBLIQUITY);
const PC_TO_LY = 3.261563777;

// Known real distances (ly) for famous distant supergiants whose Hipparcos parallax hit the 100,000 pc sentinel
const KNOWN_SUPERGIANT_LY: Record<string, number> = {
  Deneb: 2615,
  Alnilam: 2000,
  Alnitak: 1260,
  Mintaka: 1200,
  Saiph: 650,
  Rigel: 860,
  Betelgeuse: 642,
  Antares: 550,
  Wezen: 1600,
  Aludra: 2000,
  Naos: 1080,
  Sadr: 1800,
  Mirfak: 510,
  "Eta Carinae": 7500,
  "Mu Cephei": 2800,
  "VV Cephei": 4900,
  "VY Canis Majoris": 3900,
  "Rho Cassiopeiae": 3400,
  "P Cygni": 5100,
};

function spectToTempK(spect: string): number {
  const s = (spect || "").trim().toUpperCase();
  if (!s) return 5778;
  if (s.startsWith("D")) return 14000; // White dwarf
  const letter = s[0];
  const sub = Number.parseFloat(s[1] || "5");
  const f = Number.isFinite(sub) ? Math.max(0, Math.min(9, sub)) / 10 : 0.5;
  switch (letter) {
    case "O": return Math.round(38000 - f * 9000);
    case "B": return Math.round(28000 - f * 17500);
    case "A": return Math.round(9800 - f * 2400);
    case "F": return Math.round(7300 - f * 1300);
    case "G": return Math.round(5950 - f * 750);
    case "K": return Math.round(5150 - f * 1350);
    case "M": return Math.round(3750 - f * 1300);
    case "L": return 2100;
    case "C": case "R": case "N": case "S": return 3100;
    default: return 5778;
  }
}

function ciToTempK(ciStr: string, spect: string): number {
  const ci = Number.parseFloat(ciStr);
  if (Number.isFinite(ci) && ci > -0.45 && ci < 2.6) {
    // Ballesteros (2012) physical B-V color index to effective temperature
    const t = 4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62));
    return Math.round(Math.max(2100, Math.min(38000, t)));
  }
  return spectToTempK(spect);
}

// Approximate bolometric correction BC_V(T) so Stefan-Boltzmann radius R_solar is physically realistic
function bolometricCorrection(tempK: number): number {
  if (tempK >= 25000) return -2.8;
  if (tempK >= 15000) return -1.3;
  if (tempK >= 10000) return -0.35;
  if (tempK >= 7500) return -0.08;
  if (tempK >= 5000) return -0.12;
  if (tempK >= 4000) return -0.65;
  if (tempK >= 3400) return -1.55;
  return -2.6;
}

function computeRSolar(lumVis: number, tempK: number, spect: string): number {
  const s = (spect || "").trim().toUpperCase();
  if (s.startsWith("D")) return 0.011; // White dwarf (~Earth-sized!)
  const lum = Number.isFinite(lumVis) && lumVis > 0 ? lumVis : 1.0;
  const bc = bolometricCorrection(tempK);
  const lBol = lum * Math.pow(10, -bc / 2.5);
  const r = Math.sqrt(Math.max(1e-7, lBol)) * Math.pow(5778 / Math.max(2000, tempK), 2);
  return Math.max(0.008, Math.min(1800, r));
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQ = !inQ;
    } else if (ch === "," && !inQ) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

const rawGz = readFileSync("/tmp/hyg_v38.csv.gz");
const csv = gunzipSync(rawGz).toString("utf8");
const lines = csv.split(/\r?\n/);
const header = parseCsvLine(lines[0]).map((h) => h.trim().replace(/^"|"$/g, ""));
const col = (name: string) => header.indexOf(name);

const iId = col("id");
const iHip = col("hip");
const iHd = col("hd");
const iGl = col("gl");
const iBf = col("bf");
const iProper = col("proper");
const iRa = col("ra");
const iDec = col("dec");
const iDist = col("dist");
const iMag = col("mag");
const iAbsMag = col("absmag");
const iSpect = col("spect");
const iCi = col("ci");
const iCon = col("con");
const iLum = col("lum");

interface StarRec {
  xLy: number;
  yLy: number;
  zLy: number;
  mag: number;
  absMag: number;
  tempK: number;
  rSolar: number;
  hipId: number;
  proper: string;
  bf: string;
  gl: string;
  hd: string;
  spect: string;
  con: string;
}

const stars: StarRec[] = [];

for (let li = 1; li < lines.length; li++) {
  const line = lines[li];
  if (!line) continue;
  const f = parseCsvLine(line);
  if (f.length < 20) continue;

  const id = Number.parseInt(f[iId], 10);
  if (id === 0) continue; // Skip Sol (handled as Solar System origin)

  const proper = (f[iProper] || "").trim();
  const bf = (f[iBf] || "").trim();
  const gl = (f[iGl] || "").trim();
  const hd = (f[iHd] || "").trim();
  const spect = (f[iSpect] || "").trim();
  const con = (f[iCon] || "").trim();

  const raHrs = Number.parseFloat(f[iRa]);
  const decDeg = Number.parseFloat(f[iDec]);
  let distPc = Number.parseFloat(f[iDist]);
  const mag = Number.parseFloat(f[iMag]);
  let absMag = Number.parseFloat(f[iAbsMag]);
  let lum = Number.parseFloat(f[iLum]);

  if (!Number.isFinite(raHrs) || !Number.isFinite(decDeg) || !Number.isFinite(mag)) continue;

  // Handle HYG's 100,000 pc invalid-parallax sentinel cleanly:
  // Keep every naked-eye / named star using its real known or spectroscopic distance; drop faint unmeasured sentinel stars.
  if (!Number.isFinite(distPc) || distPc <= 0 || distPc >= 90000) {
    if (proper && KNOWN_SUPERGIANT_LY[proper]) {
      distPc = KNOWN_SUPERGIANT_LY[proper] / PC_TO_LY;
    } else if (mag < 6.6 || proper || bf) {
      // Reasonable spectroscopic distance estimate for bright unmeasured parallax stars (e.g., distant supergiants)
      const estAbs = spect.includes("I") ? -5.0 : spect.includes("III") ? -0.5 : 1.0;
      distPc = Math.max(15, Math.min(3500, Math.pow(10, (mag - estAbs) / 5 + 1)));
    } else {
      continue;
    }
    absMag = mag - 5 * Math.log10(distPc / 10);
    lum = Math.pow(10, (4.83 - absMag) / 2.5);
  }

  if (!Number.isFinite(absMag)) {
    absMag = mag - 5 * Math.log10(distPc / 10);
  }

  const distLy = distPc * PC_TO_LY;
  const raRad = (raHrs * 15 * Math.PI) / 180;
  const decRad = (decDeg * Math.PI) / 180;
  const cosD = Math.cos(decRad);
  const eqX = cosD * Math.cos(raRad);
  const eqY = cosD * Math.sin(raRad);
  const eqZ = Math.sin(decRad);

  // Convert Equatorial -> Right-handed J2000 Ecliptic matching `constants.js`
  const eclX = eqX;
  const eclY = eqY * COS_E + eqZ * SIN_E;
  const eclZ = -eqY * SIN_E + eqZ * COS_E;
  const xLy = eclX * distLy;
  const yLy = eclZ * distLy;
  const zLy = -eclY * distLy;

  const tempK = ciToTempK(f[iCi], spect);
  const rSolar = computeRSolar(lum, tempK, spect);
  const hipNum = Number.parseInt(f[iHip], 10);
  const hipId = Number.isFinite(hipNum) && hipNum > 0 ? hipNum : (0x80000000 | (id & 0x7fffffff)) >>> 0;

  stars.push({
    xLy,
    yLy,
    zLy,
    mag,
    absMag,
    tempK,
    rSolar,
    hipId,
    proper,
    bf,
    gl,
    hd,
    spect,
    con,
  });
}

// Sort brightest apparent magnitude from Earth first so search & picking prioritize bright stars instantly
stars.sort((a, b) => a.mag - b.mag);

const count = stars.length;
const STRIDE = 24;
const buf = new ArrayBuffer(16 + count * STRIDE);
const dv = new DataView(buf);
// Header: "HYG1"
dv.setUint8(0, 0x48);
dv.setUint8(1, 0x59);
dv.setUint8(2, 0x47);
dv.setUint8(3, 0x31);
dv.setUint32(4, count, true);
dv.setUint32(8, STRIDE, true);
dv.setUint32(12, 0, true);

const namedEntries: Array<[number, string, string, string, string]> = [];

for (let i = 0; i < count; i++) {
  const s = stars[i];
  const off = 16 + i * STRIDE;
  dv.setFloat32(off + 0, s.xLy, true);
  dv.setFloat32(off + 4, s.yLy, true);
  dv.setFloat32(off + 8, s.zLy, true);
  dv.setFloat32(off + 12, s.absMag, true);
  dv.setUint16(off + 16, Math.max(1800, Math.min(45000, s.tempK)), true);
  const rEnc = Math.round(Math.max(0, Math.min(65535, (Math.log10(Math.max(0.001, s.rSolar)) + 3.0) * 6000)));
  dv.setUint16(off + 18, rEnc, true);
  dv.setUint32(off + 20, s.hipId >>> 0, true);

  // Include every named star, Bayer/Flamsteed star, Gliese nearby star, and bright naked-eye star (< mag 5.8) in search index!
  if (s.proper || s.bf || (s.gl && s.mag < 11.5) || s.mag < 5.6) {
    const label = s.proper || s.bf || s.gl || (s.hipId < 0x80000000 ? `HIP ${s.hipId}` : s.hd ? `HD ${s.hd}` : `Star ${i}`);
    const desig = s.proper
      ? (s.bf || s.gl || (s.hipId < 0x80000000 ? `HIP ${s.hipId}` : ""))
      : (s.hipId < 0x80000000 ? `HIP ${s.hipId}` : s.hd ? `HD ${s.hd}` : "");
    namedEntries.push([i, label, desig, s.spect || "", s.con || ""]);
  }
}

mkdirSync("mr-markdown-documentation/assets/catalog", { recursive: true });
writeFileSync("mr-markdown-documentation/assets/catalog/stars_hyg.bin", Buffer.from(buf));
writeFileSync("mr-markdown-documentation/assets/catalog/stars_names.json", JSON.stringify(namedEntries));

console.log(`Compiled ${count.toLocaleString()} real 3D stars -> stars_hyg.bin (${(buf.byteLength / 1024 / 1024).toFixed(2)} MB)`);
console.log(`Indexed ${namedEntries.length.toLocaleString()} named/Bayer/Gliese/bright stars -> stars_names.json (${(JSON.stringify(namedEntries).length / 1024).toFixed(1)} KB)`);
console.log("Top 10 brightest:", namedEntries.slice(0, 10).map((e) => `${e[1]} (${e[3]})`).join(", "));
