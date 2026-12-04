// Physical demonstrations: instruments built directly rather than from a score.

import { G, TAU, wrapAngle } from '../physics/kepler.js';
import { designString, maxLengthForFrequency, DEFAULT_MOBILITY } from '../physics/strings.js';
import { frequency } from '../music/pitch.js';
import { assignIds } from '../state.js';

const DEG = Math.PI / 180;
const tuning = { system: 'equal', a4: 440, tonic: 0 };

// A radial string spanning [r1, r2], shortened around radius rc if it would be
// too long to reach its note safely.
function radialString(theta, r1, r2, note, rc = (r1 + r2) / 2) {
  const lmax = 0.92 * maxLengthForFrequency(frequency(note, tuning));
  if (r2 - r1 > lmax) {
    const lo = Math.max(r1, rc - 0.45 * lmax);
    r1 = lo; r2 = Math.min(r2, lo + lmax);
  }
  const x1 = r1 * Math.cos(theta), y1 = r1 * Math.sin(theta);
  const x2 = r2 * Math.cos(theta), y2 = r2 * Math.sin(theta);
  const des = designString(frequency(note, tuning), r2 - r1);
  return { x1, y1, x2, y2, material: des.material, d: des.d, T: des.T, w: des.w, note };
}

function base(title, GM, extra = {}) {
  return {
    format: 'gravitational-harp', version: 1, title,
    star: { mass: GM / G, radius: 0.045 },
    dynamics: { mode: 'kepler', law: 'drag', timescale: 120, direction: -1 },
    tuning: { ...tuning }, sound: { reverb: 0.34, mobility: DEFAULT_MOBILITY },
    tempo: { bpm: 90, beatsPerBar: 4, beatUnit: 4 },
    planets: [], strings: [], score: null, built: false,
    ...extra,
  };
}

// Mercury to Mars with their true relative sizes, eccentricities, perihelion
// longitudes and J2000 mean longitudes; each crosses five strings of a
// pentatonic scale in its own register.
function spheres() {
  const AU = 0.9 / 1.523679; // metres per AU in this model: Mars at 0.9 m
  const yearSeconds = 7.2;
  const GM = (TAU * TAU * AU ** 3) / yearSeconds ** 2;
  const d = base('The inner planets', GM);
  d.note = 'Mercury, Venus, Earth and Mars with their real relative orbits (J2000 elements), one year lasting 7.2 s. Their periods are incommensurable, so the music never repeats. Each planet sweeps five strings of a D major pentatonic scale in its own register; Kepler\'s second law makes eccentric Mercury and Mars speed up and slow down.';
  const planets = [
    { name: 'Mercury', a: 0.387098, e: 0.205630, varpi: 77.456, L: 252.251, notes: [86, 88, 90, 93, 95] },
    { name: 'Venus', a: 0.723332, e: 0.006772, varpi: 131.533, L: 181.980, notes: [74, 76, 78, 81, 83] },
    { name: 'Earth', a: 1.000000, e: 0.016709, varpi: 102.937, L: 100.464, notes: [62, 66, 69, 71, 74] },
    { name: 'Mars', a: 1.523679, e: 0.093400, varpi: 336.041, L: 355.453, notes: [50, 54, 57, 59, 62] },
  ];
  planets.forEach((p, i) => {
    d.planets.push({ a: p.a * AU, e: p.e, w: p.varpi * DEG, M0: wrapAngle((p.L - p.varpi) * DEG), dir: 1, radius: 0.016, massRatio: 1e-7, depth: 2e-3, part: i });
  });
  // bands between orbits (perihelion/aphelion extents) for the strings
  const ext = planets.map((p) => [p.a * (1 - p.e) * AU, p.a * (1 + p.e) * AU]);
  planets.forEach((p, i) => {
    const inner = i === 0 ? 0.09 : ext[i - 1][1] + 0.04;
    const outer = i === planets.length - 1 ? ext[i][1] + 0.2 : ext[i + 1][0] - 0.04;
    p.notes.forEach((n, k) => {
      const th = (k / 5) * TAU + (i * 17 + 9) * DEG;
      // place the string so that it spans the planet's orbit at this angle
      const nu = th - p.varpi * DEG;
      const r = (p.a * AU * (1 - p.e * p.e)) / (1 + p.e * Math.cos(nu));
      const half = Math.min(r - inner, outer - r, 0.11);
      d.strings.push(radialString(th, r - 0.85 * half, r + half, n, r));
    });
  });
  return assignIds(d);
}

// A planet spirals in under gravitational radiation, a^4 = a0^4 - 4 beta t,
// passing through rings of strings tuned to I - vi - IV - V - I. The system is
// about five metres across so that each ring's strings (25 to 35 cm) suit
// their register.
function inspiral() {
  const k = 3.1; // metres per unit of the layout below
  const P0 = 2.9, a0 = 0.865 * k;
  const GM = (TAU * TAU * a0 ** 3) / (P0 * P0);
  const d = base('Inspiral', GM);
  d.star.radius = 0.045 * k;
  d.dynamics = { mode: 'spiral', law: 'gw', timescale: 50, direction: -1 };
  d.note = 'One planet loses orbital energy to gravitational radiation and spirals into the star in 50 s. Its orbit shrinks through five rings of strings tuned to a C major progression, so each arpeggio comes faster than the last. Press Restart to hear it again.';
  d.planets.push({ a: a0, e: 0, w: 0, M0: Math.PI / 2, dir: 1, radius: 0.016 * k, massRatio: 1e-7, depth: 2e-3, part: 1 });
  const chords = [
    [55, 60, 64, 67, 72, 76], // C
    [57, 64, 69, 72, 76, 81], // Am
    [53, 60, 65, 69, 72, 77], // F
    [55, 62, 67, 71, 74, 79], // G
    [60, 64, 67, 72, 76, 79], // C
  ];
  // ring edges at equal fractions of a^4: the planet spends 32, 24, 18, 13 and 8 % of its life in each
  const edges = [0.88, 0.8, 0.716, 0.628, 0.528, 0.416].map((r) => r * k);
  chords.forEach((ch, j) => {
    const r1 = edges[j + 1] + 0.012 * k, r2 = edges[j] - 0.012 * k;
    ch.forEach((n, i) => d.strings.push(radialString((i / ch.length) * TAU + j * 12 * DEG + Math.PI / 2 + 8 * DEG, r1, r2, n)));
  });
  return assignIds(d);
}

// Three moons in a 1:2:4 Laplace resonance, as Io, Europa and Ganymede, with
// masses large enough for their mutual pulls to be heard.
function laplace() {
  const P1 = 2.0, a1 = 0.36;
  const GM = (TAU * TAU * a1 ** 3) / (P1 * P1);
  const d = base('Laplace resonance', GM);
  d.dynamics = { mode: 'nbody', law: 'drag', timescale: 120, direction: -1 };
  d.note = 'Three moons with periods in the ratio 1 : 2 : 4 and the resonant phase lock of Io, Europa and Ganymede (λ₁ − 3λ₂ + 2λ₃ = 180°). Their masses are one thousandth of the central body’s, so they tug one another, their orbits librate, and the rhythm breathes rather than repeating exactly.';
  const moons = [
    { P: P1, lam: 0, notes: [79, 83, 86, 88] },
    { P: 2 * P1, lam: 60, notes: [67, 71, 74, 76] },
    { P: 4 * P1, lam: 0, notes: [43, 50, 55, 59] },
  ];
  // phase lock: lam1 - 3 lam2 + 2 lam3 = 180
  moons[0].lam = 180 + 3 * moons[1].lam - 2 * moons[2].lam;
  moons.forEach((m, i) => {
    const a = Math.cbrt((GM * m.P * m.P) / (TAU * TAU));
    m.a = a;
    d.planets.push({ a, e: 0, w: 0, M0: wrapAngle(m.lam * DEG), dir: 1, radius: 0.016, massRatio: 1e-3, depth: 2e-3, part: i });
  });
  moons.forEach((m, i) => {
    const inner = i === 0 ? 0.12 : moons[i - 1].a + 0.06;
    const outer = i === moons.length - 1 ? m.a + 0.26 : moons[i + 1].a - 0.06;
    m.notes.forEach((n, k) => {
      const th = (k / m.notes.length) * TAU + (i * 23 + 14) * DEG;
      const half = Math.min(m.a - inner, outer - m.a, 0.13);
      d.strings.push(radialString(th, m.a - half, m.a + half, n, m.a));
    });
  });
  return assignIds(d);
}

export const SYSTEMS = [
  { id: 'spheres', title: 'The inner planets', short: 'real orbits', composer: 'Kepler orbits with real elements', build: spheres },
  { id: 'inspiral', title: 'Inspiral', short: 'gravitational radiation', composer: 'Spiralling orbit, gravitational-wave law', build: inspiral },
  { id: 'laplace', title: 'Laplace resonance', short: 'mutual gravity', composer: 'Mutual gravity, 1 : 2 : 4 resonance', build: laplace },
];
