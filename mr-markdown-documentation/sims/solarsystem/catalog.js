// Strictly Milky Way astrophysical catalog with real J2000 (RA, Dec, parallax distance),
// real physical stellar radii (solar radii), effective temperatures, and real Milky Way
// deep-sky nebulae / clusters. Zero extragalactic visitables.

import { LY_KM, SUN_RADIUS_KM, equatorialToEcliptic, kelvinToHex } from "./constants.js";

// Named Milky Way stars with real Hipparcos/Gaia DR3 J2000 coordinates & physical sizes.
// Every star's 3D position is exact 1:1 linear distance in km (distLy * LY_KM).
const RAW_STARS = [
  {
    id: "proxima-centauri", name: "Proxima Centauri", designation: "α Cen C",
    ra: 217.4289, dec: -62.6795, ly: 4.2465, rSolar: 0.1542, tempK: 3042, spec: "M5.5Ve Red Dwarf", mag: "+11.13",
    desc: "Closest star to the Sun; active flare red dwarf hosting rocky planets Proxima d and temperate Proxima b.",
    exoplanets: [
      { name: "Proxima d", rKm: 5160, aAu: 0.02885, periodDays: 5.122, color: 0x9e7d69, style: "rocky" },
      { name: "Proxima b", rKm: 6820, aAu: 0.04856, periodDays: 11.186, color: 0x4f84b0, style: "ocean", atmo: 0x62a8e5 },
    ],
  },
  {
    id: "alpha-centauri", name: "Alpha Centauri AB", designation: "Rigil Kentaurus",
    ra: 219.9021, dec: -60.8340, ly: 4.344, rSolar: 1.2175, tempK: 5790, spec: "G2V + K1V Binary", mag: "-0.27",
    desc: "Closest Sun-like stellar system: golden G2V primary paired with K1V companion α Cen B (23 AU average separation).",
    companion: { name: "Alpha Centauri B", rSolar: 0.8591, tempK: 5260, sepAu: 17.5, periodDays: 29184 },
  },
  {
    id: "barnards-star", name: "Barnard's Star", designation: "GJ 699",
    ra: 269.4521, dec: 4.6934, ly: 5.9629, rSolar: 0.187, tempK: 3195, spec: "M4V Red Dwarf", mag: "+9.51",
    desc: "Fastest proper-motion star in Earth's sky, an ancient halo red dwarf 6 light-years away.",
  },
  {
    id: "wolf-359", name: "Wolf 359", designation: "CN Leonis",
    ra: 164.1203, dec: 7.0147, ly: 7.856, rSolar: 0.144, tempK: 2800, spec: "M6.5Ve Flare Dwarf", mag: "+13.54",
    desc: "Ultra-cool faint red dwarf in Leo producing powerful X-ray superflares.",
  },
  {
    id: "sirius", name: "Sirius", designation: "α Canis Majoris",
    ra: 101.2872, dec: -16.7161, ly: 8.60, rSolar: 1.711, tempK: 9940, spec: "A1V + DA2 White Dwarf", mag: "-1.46",
    desc: "Brightest star in Earth's night sky; luminous blue-white A1V star orbited by dense Earth-sized white dwarf Sirius B.",
    companion: { name: "Sirius B", rSolar: 0.0084, tempK: 25200, sepAu: 19.8, periodDays: 18309 },
  },
  {
    id: "epsilon-eridani", name: "Epsilon Eridani", designation: "Ran",
    ra: 53.2327, dec: -9.4583, ly: 10.475, rSolar: 0.735, tempK: 5084, spec: "K2V Orange Dwarf", mag: "+3.73",
    desc: "Young 800-million-year-old K-dwarf surrounded by an asteroid belt and gas giant AEgir.",
    debrisDisk: { innerAu: 3.0, outerAu: 35.0 },
    exoplanets: [
      { name: "AEgir (ε Eri b)", rKm: 71000, aAu: 3.48, periodDays: 2688, color: 0xc29e74, style: "gas" },
    ],
  },
  {
    id: "procyon", name: "Procyon", designation: "α Canis Minoris",
    ra: 114.8255, dec: 5.2250, ly: 11.46, rSolar: 2.048, tempK: 6530, spec: "F5IV-V Subgiant", mag: "+0.34",
    desc: "Warm ivory F-type subgiant with a faint white dwarf companion in Canis Minor.",
    companion: { name: "Procyon B", rSolar: 0.0123, tempK: 7740, sepAu: 15.0, periodDays: 14916 },
  },
  {
    id: "tau-ceti", name: "Tau Ceti", designation: "τ Ceti",
    ra: 26.0170, dec: -15.9375, ly: 11.912, rSolar: 0.793, tempK: 5344, spec: "G8V Solar Analog", mag: "+3.50",
    desc: "Quiet nearby Sun-like star surrounded by a dense Kuiper-like debris disk.",
    debrisDisk: { innerAu: 10.0, outerAu: 55.0 },
  },
  {
    id: "altair", name: "Altair", designation: "α Aquilae",
    ra: 297.6958, dec: 8.8683, ly: 16.73, rSolar: 1.79, tempK: 7550, spec: "A7V Rapid Rotator", mag: "+0.76",
    oblateness: 0.20, gravityDarkening: 0.38,
    desc: "Spins once every 8.9 hours, flattening its equator by 20% and making its poles significantly hotter and brighter.",
  },
  {
    id: "vega", name: "Vega", designation: "α Lyrae",
    ra: 279.2347, dec: 38.7837, ly: 25.04, rSolar: 2.362, tempK: 9602, spec: "A0Va Pole-On Rapid Rotator", mag: "+0.03",
    oblateness: 0.19, gravityDarkening: 0.35,
    debrisDisk: { innerAu: 11.0, outerAu: 120.0 },
    desc: "Viewed nearly pole-on; spins near breakup speed with a dusty circumstellar debris disk.",
  },
  {
    id: "fomalhaut", name: "Fomalhaut", designation: "α Piscis Austrini",
    ra: 344.4127, dec: -29.6222, ly: 25.13, rSolar: 1.842, tempK: 8590, spec: "A3V + Icy Debris Ring", mag: "+1.16",
    debrisDisk: { innerAu: 133.0, outerAu: 158.0 },
    desc: "Young luminous A-type star ringed by a sharp eccentric belt of icy planetesimals imaged by JWST.",
  },
  {
    id: "pollux", name: "Pollux", designation: "β Geminorum",
    ra: 116.3290, dec: 28.0262, ly: 33.78, rSolar: 9.06, tempK: 4666, spec: "K0III Orange Giant", mag: "+1.14",
    desc: "Closest giant star to the Sun; evolved orange giant hosting giant exoplanet Thestias.",
  },
  {
    id: "arcturus", name: "Arcturus", designation: "α Boötis",
    ra: 213.9153, dec: 19.1824, ly: 36.7, rSolar: 25.4, tempK: 4286, spec: "K1.5III Red-Orange Giant", mag: "-0.05",
    desc: "Brightest star in the northern celestial hemisphere; thick-disk visitor plunging across the galactic plane.",
  },
  {
    id: "trappist-1", name: "TRAPPIST-1", designation: "2MASS J23062928-0502285",
    ra: 346.6223, dec: -5.0414, ly: 40.66, rSolar: 0.1192, tempK: 2566, spec: "M8V Ultra-Cool Dwarf", mag: "+18.80",
    desc: "Jupiter-sized ultra-cool red dwarf orbited by seven compact, resonant Earth-sized worlds.",
    exoplanets: [
      { name: "TRAPPIST-1b", rKm: 7110, aAu: 0.01154, periodDays: 1.511, color: 0x8a4838, style: "lava" },
      { name: "TRAPPIST-1c", rKm: 6990, aAu: 0.01580, periodDays: 2.422, color: 0xa2684c, style: "rocky" },
      { name: "TRAPPIST-1d", rKm: 5020, aAu: 0.02227, periodDays: 4.049, color: 0x7b8899, style: "rocky" },
      { name: "TRAPPIST-1e", rKm: 5860, aAu: 0.02925, periodDays: 6.101, color: 0x4b87ba, style: "ocean", atmo: 0x62b0ff },
      { name: "TRAPPIST-1f", rKm: 6660, aAu: 0.03849, periodDays: 9.208, color: 0x7ba4be, style: "ocean", atmo: 0x84c9ff },
      { name: "TRAPPIST-1g", rKm: 7190, aAu: 0.04683, periodDays: 12.352, color: 0x9cb6c8, style: "ice" },
      { name: "TRAPPIST-1h", rKm: 4810, aAu: 0.06189, periodDays: 18.770, color: 0xc8d5e0, style: "ice" },
    ],
  },
  {
    id: "capella", name: "Capella", designation: "α Aurigae",
    ra: 79.1723, dec: 45.9980, ly: 42.9, rSolar: 11.98, tempK: 4970, spec: "G8III + G0III Giant Binary", mag: "+0.08",
    desc: "Golden spectroscopic pair of evolved G-type giants circling each other every 104 days.",
    companion: { name: "Capella Ab", rSolar: 8.83, tempK: 5730, sepAu: 0.74, periodDays: 104.0 },
  },
  {
    id: "aldebaran", name: "Aldebaran", designation: "α Tauri",
    ra: 68.9802, dec: 16.5093, ly: 65.3, rSolar: 44.13, tempK: 3910, spec: "K5III Orange Giant", mag: "+0.86",
    desc: "The fiery eye of Taurus; Pioneer 10 is cruising in its general direction, arriving in ~2 million years.",
  },
  {
    id: "regulus", name: "Regulus", designation: "α Leonis",
    ra: 152.0929, dec: 11.9672, ly: 79.3, rSolar: 3.14, tempK: 12460, spec: "B8IVn Rapid Rotator", mag: "+1.35",
    oblateness: 0.24, gravityDarkening: 0.45,
    desc: "Egg-shaped blue-white star spinning every 15.9 hours, close to centrifugal breakup.",
  },
  {
    id: "achernar", name: "Achernar", designation: "α Eridani",
    ra: 24.4285, dec: -57.2368, ly: 139.0, rSolar: 9.16, tempK: 15000, spec: "B6Vep Extreme Oblate Star", mag: "+0.46",
    oblateness: 0.35, gravityDarkening: 0.55,
    desc: "Most flattened star known in the Milky Way; its equatorial diameter is 56% wider than its polar diameter.",
  },
  {
    id: "spica", name: "Spica", designation: "α Virginis",
    ra: 201.2983, dec: -11.1613, ly: 250.0, rSolar: 7.47, tempK: 25300, spec: "B1III-IV + B2V Close Binary", mag: "+0.97",
    desc: "Scorching blue giant pair orbiting only 0.12 AU apart, tidally distorting each other into ellipsoids.",
    companion: { name: "Spica B", rSolar: 3.74, tempK: 20900, sepAu: 0.12, periodDays: 4.0145 },
  },
  {
    id: "canopus", name: "Canopus", designation: "α Carinae",
    ra: 95.9880, dec: -52.6957, ly: 310.0, rSolar: 73.3, tempK: 7400, spec: "A9II Bright Supergiant", mag: "-0.74",
    desc: "Second-brightest star in the night sky and primary southern-hemisphere star-tracker lock for deep-space probes.",
  },
  {
    id: "polaris", name: "Polaris", designation: "α Ursae Minoris",
    ra: 37.9546, dec: 89.2641, ly: 433.0, rSolar: 37.5, tempK: 6015, spec: "F7Ib Classical Cepheid", mag: "+1.98",
    pulse: true,
    desc: "Earth's North Star, located 0.74° from the North Celestial Pole; pulsating yellow supergiant.",
  },
  {
    id: "antares", name: "Antares", designation: "α Scorpii",
    ra: 247.3519, dec: -26.4320, ly: 550.0, rSolar: 680.0, tempK: 3660, spec: "M1.5Iab Red Supergiant", mag: "+0.96",
    pulse: true, supergiant: true,
    desc: "Heart of Scorpius; colossal boiling red supergiant wider than the orbit of Mars.",
  },
  {
    id: "betelgeuse", name: "Betelgeuse", designation: "α Orionis",
    ra: 88.7929, dec: 7.4071, ly: 642.0, rSolar: 764.0, tempK: 3600, spec: "M1-2Ia-ab Red Supergiant", mag: "+0.50",
    pulse: true, supergiant: true,
    desc: "Massive turbulent red supergiant in Orion's shoulder with continent-sized boiling convective plumes.",
  },
  {
    id: "rigel", name: "Rigel", designation: "β Orionis",
    ra: 78.6345, dec: -8.2016, ly: 860.0, rSolar: 78.9, tempK: 12100, spec: "B8Ia Blue Supergiant", mag: "+0.13",
    desc: "Blazing blue-white supergiant at Orion's foot radiating ~120,000 times the Sun's luminosity.",
  },
  {
    id: "alnitak", name: "Alnitak", designation: "ζ Orionis (Orion's Belt)",
    ra: 85.1897, dec: -1.9426, ly: 1260.0, rSolar: 20.0, tempK: 29500, spec: "O9.5Iab Blue Supergiant", mag: "+1.77",
    desc: "Easternmost star of Orion's Belt; fiercely ionizing ultraviolet O-type supergiant.",
  },
  {
    id: "alnilam", name: "Alnilam", designation: "ε Orionis (Orion's Belt)",
    ra: 84.0534, dec: -1.2019, ly: 1970.0, rSolar: 32.4, tempK: 27500, spec: "B0Ia Blue Supergiant", mag: "+1.69",
    desc: "Center star of Orion's Belt radiating half a million solar luminosities with fierce stellar winds.",
  },
  {
    id: "deneb", name: "Deneb", designation: "α Cygni",
    ra: 310.3580, dec: 45.2803, ly: 2615.0, rSolar: 203.0, tempK: 8525, spec: "A2Ia White Supergiant", mag: "+1.25",
    desc: "One of the most luminous stars in the Milky Way, shining across 2,600 light-years in Cygnus.",
  },
];

export const NAMED_STARS = RAW_STARS.map((s) => {
  const dir = equatorialToEcliptic(s.ra, s.dec);
  const distKm = s.ly * LY_KM;
  const colorHex = kelvinToHex(s.tempK);
  return {
    ...s,
    isStar: true,
    dir,
    distKm,
    posKm: [dir[0] * distKm, dir[1] * distKm, dir[2] * distKm],
    radiusKm: s.rSolar * SUN_RADIUS_KM,
    colorHex,
    colorCss: "#" + colorHex.toString(16).padStart(6, "0"),
  };
});

// Strictly Milky Way deep-sky objects with real J2000 (RA, Dec), real physical distance (ly),
// real physical radius (ly), true angular diameter on sky (deg), and real ESA/Hubble/JWST plates.
// Zero extragalactic objects!
const RAW_DSO = [
  {
    id: "orion-m42",
    name: "Orion Nebula (M42)",
    type: "H-II Emission Nebula",
    archetype: "orion",
    ra: 83.8221,
    dec: -5.3911,
    ly: 1344,
    radiusLy: 12.0,
    angDeg: 1.05,
    eyeVis: 0.24, // Brightest naked-eye nebula: delicate ghostly pale smudge in dark sky only
    rollDeg: 18,
    plateFile: "orion_m42.jpg",
    palette: { hAlpha: [0.95, 0.24, 0.34], oiii: [0.22, 0.82, 0.92], dust: [0.24, 0.14, 0.10], ir: [1.0, 0.54, 0.18] },
    desc: "Closest massive star-forming complex to Earth, sculpted by intense UV radiation from the central Trapezium O-stars.",
  },
  {
    id: "carina-ngc3372",
    name: "Carina Nebula (NGC 3372)",
    type: "Giant H-II Complex",
    archetype: "carina",
    ra: 161.265,
    dec: -59.867,
    ly: 8500,
    radiusLy: 150.0,
    angDeg: 2.0,
    eyeVis: 0.20, // Southern naked-eye misty patch in dark sky
    rollDeg: -22,
    plateFile: "carina_ngc3372.jpg",
    palette: { hAlpha: [0.94, 0.36, 0.20], oiii: [0.24, 0.72, 0.92], dust: [0.22, 0.13, 0.08], ir: [1.0, 0.62, 0.22] },
    desc: "Immense southern Milky Way star nursery containing Eta Carinae and JWST's Cosmic Cliffs dust mountain.",
  },
  {
    id: "eagle-m16",
    name: "Eagle Nebula (M16 · Pillars of Creation)",
    type: "H-II Star Nursery",
    archetype: "eagle",
    ra: 274.700,
    dec: -13.807,
    ly: 5700,
    radiusLy: 35.0,
    angDeg: 0.7,
    eyeVis: 0.0, // Too faint for naked human eye from Earth; blooms in Astrophoto / H-alpha / IR
    rollDeg: 8,
    plateFile: "eagle_m16.jpg",
    palette: { hAlpha: [0.88, 0.44, 0.20], oiii: [0.26, 0.68, 0.86], dust: [0.18, 0.11, 0.07], ir: [1.0, 0.56, 0.20] },
    desc: "Towering light-year-tall pillars of cool molecular hydrogen and dust eroding under young OB starlight.",
  },
  {
    id: "crab-m1",
    name: "Crab Nebula (M1)",
    type: "Supernova Remnant & Pulsar Wind",
    archetype: "crab",
    ra: 83.6331,
    dec: 22.0145,
    ly: 6500,
    radiusLy: 5.5,
    angDeg: 0.10, // Real angular diameter ~6 arcmin (~0.10 deg)
    eyeVis: 0.0, // Invisible to naked human eye; shines in Astrophoto / UV-X-Ray
    rollDeg: -35,
    plateFile: "crab_m1.jpg",
    palette: { hAlpha: [0.96, 0.34, 0.18], oiii: [0.30, 0.78, 1.0], dust: [0.15, 0.18, 0.25], ir: [0.92, 0.46, 0.22] },
    hasPulsar: true,
    desc: "Expanding debris web of the 1054 AD supernova energized by a neutron star spinning 30 times per second.",
  },
  {
    id: "veil-ngc6960",
    name: "Veil Nebula (Cygnus Loop)",
    type: "Supernova Remnant",
    archetype: "veil",
    ra: 311.41,
    dec: 30.71,
    ly: 2400,
    radiusLy: 65.0,
    angDeg: 3.0,
    eyeVis: 0.0, // Surface brightness ~23 mag/arcsec^2: invisible to naked human eye; blooms in Astrophoto / H-alpha / UV-X-Ray
    rollDeg: 42,
    plateFile: "veil_ngc6960.jpg",
    palette: { hAlpha: [0.95, 0.28, 0.22], oiii: [0.22, 0.86, 0.96], dust: [0.08, 0.12, 0.18], ir: [0.95, 0.48, 0.26] },
    desc: "Gossamer shockwave filaments from a star that detonated 10,000-20,000 years ago in Cygnus.",
  },
  {
    id: "helix-ngc7293",
    name: "Helix Nebula (NGC 7293)",
    type: "Planetary Nebula",
    archetype: "ring",
    ra: 337.4106,
    dec: -20.8371,
    ly: 655,
    radiusLy: 2.87,
    angDeg: 0.42, // Real angular diameter ~25 arcmin (~0.42 deg)
    eyeVis: 0.0, // Extremely low surface brightness: invisible to naked eye
    rollDeg: 14,
    plateFile: "helix_ngc7293.jpg",
    palette: { hAlpha: [0.96, 0.36, 0.18], oiii: [0.22, 0.76, 0.98], dust: [0.12, 0.08, 0.08], ir: [1.0, 0.50, 0.18] },
    desc: "One of the closest planetary nebulae to Earth, cast off by a dying Sun-like star leaving a hot white dwarf.",
  },
  {
    id: "ring-m57",
    name: "Ring Nebula (M57)",
    type: "Planetary Nebula",
    archetype: "ring",
    ra: 283.3962,
    dec: 33.0292,
    ly: 2567,
    radiusLy: 1.3,
    angDeg: 0.025, // Real angular diameter ~1.5 arcmin (sub-pixel pinpoint from Earth, NOT a glowing red ball!)
    eyeVis: 0.0, // Invisible to naked eye; telescopes & filters only
    rollDeg: -12,
    plateFile: "ring_m57.jpg",
    palette: { hAlpha: [0.98, 0.38, 0.16], oiii: [0.24, 0.84, 0.94], dust: [0.12, 0.10, 0.08], ir: [1.0, 0.58, 0.22] },
    desc: "Glowing toroidal shell of ionized gas in Lyra viewed nearly down its bipolar axis.",
  },
  {
    id: "lagoon-m8",
    name: "Lagoon Nebula (M8)",
    type: "H-II Emission Nebula",
    archetype: "lagoon",
    ra: 270.921,
    dec: -24.380,
    ly: 4100,
    radiusLy: 55.0,
    angDeg: 1.4,
    eyeVis: 0.12, // Faint misty Sagittarius patch to dark-adapted eye
    rollDeg: 10,
    plateFile: "lagoon_m8.jpg",
    palette: { hAlpha: [0.96, 0.26, 0.42], oiii: [0.30, 0.74, 0.94], dust: [0.20, 0.10, 0.08], ir: [1.0, 0.50, 0.20] },
    desc: "Luminous Sagittarius star-forming cloud bisected by a sweeping dark dust lane toward the Galactic Center.",
  },
  {
    id: "omega-centauri",
    name: "Omega Centauri (NGC 5139)",
    type: "Milky Way Globular Cluster",
    archetype: "globular",
    ra: 201.697,
    dec: -47.4795,
    ly: 17090,
    radiusLy: 86.0,
    angDeg: 0.60, // Real angular diameter ~36 arcmin (~0.60 deg)
    eyeVis: 0.34, // Brightest globular cluster: faint fuzzy silver star to naked eye
    rollDeg: 0,
    plateFile: "omega_cen.jpg",
    palette: { hAlpha: [0.95, 0.62, 0.38], oiii: [0.68, 0.84, 1.0], dust: [0.10, 0.10, 0.12], ir: [1.0, 0.78, 0.46] },
    desc: "Most massive globular cluster orbiting inside the Milky Way halo, binding ~10 million ancient stars.",
  },
];

export const MILKY_WAY_DSOS = RAW_DSO.map((d) => {
  const dir = equatorialToEcliptic(d.ra, d.dec);
  const distKm = d.ly * LY_KM;
  const radiusKm = d.radiusLy * LY_KM;
  return {
    ...d,
    isDso: true,
    dir,
    distKm,
    radiusKm,
    posKm: [dir[0] * distKm, dir[1] * distKm, dir[2] * distKm],
  };
});
