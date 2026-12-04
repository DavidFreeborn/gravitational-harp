// Document model, validation, history and serialisation.
//
// doc = {
//   format: 'gravitational-harp', version: 1, title,
//   star:     { mass (kg), radius (m) },
//   dynamics: { mode: 'kepler' | 'spiral' | 'nbody', law: 'drag' | 'gw', timescale (s), direction: -1 | 1 },
//   tuning:   { system, a4, tonic },
//   sound:    { reverb, mobility },
//   tempo:    { bpm, beatsPerBar, beatUnit } (reference for readouts and snapping),
//   planets:  [{ id, a, e, w, M0, dir, radius, massRatio, depth, part }],
//   strings:  [{ id, x1, y1, x2, y2, material, d, T, w, note }],
//   score:    score | null      the score this harp was built from
//   built:    true if the harp is exactly as compiled from the score
// }

import { G, TAU, meanMotion } from './physics/kepler.js';
import { stringProps, designString, MATERIALS, DEFAULT_MOBILITY } from './physics/strings.js';
import { frequency } from './music/pitch.js';
import { normaliseScore, loopSeconds, ticksPerBar, TPQ } from './music/score.js';

export const FORMAT = 'gravitational-harp';
export const VERSION = 1;

export function emptyDoc() {
  // A 1 m system whose outermost practical orbit (0.9 m) lasts four bars at 90 bpm.
  const bpm = 90;
  const P = (4 * 4 * 60) / bpm;
  const a = 0.9;
  const GM = (TAU * TAU * a ** 3) / (P * P);
  return {
    format: FORMAT, version: VERSION, title: 'Untitled harp',
    star: { mass: GM / G, radius: 0.05 },
    dynamics: { mode: 'kepler', law: 'drag', timescale: 120, direction: -1 },
    tuning: { system: 'equal', a4: 440, tonic: 0 },
    sound: { reverb: 0.3, mobility: DEFAULT_MOBILITY },
    tempo: { bpm, beatsPerBar: 4, beatUnit: 4 },
    planets: [], strings: [], score: null, built: false,
  };
}

const num = (x, d, lo = -Infinity, hi = Infinity) => (Number.isFinite(+x) ? Math.min(hi, Math.max(lo, +x)) : d);

// Validate an untrusted document (from a file or a link). Throws on nonsense.
export function normaliseDoc(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Not a gravitational harp file');
  if (raw.format && raw.format !== FORMAT) throw new Error('Not a gravitational harp file');
  const base = emptyDoc();
  const d = {
    ...base,
    title: String(raw.title || base.title).slice(0, 120),
    star: { mass: num(raw.star?.mass, base.star.mass, 1, 1e40), radius: num(raw.star?.radius, base.star.radius, 1e-4, 1e3) },
    dynamics: {
      mode: ['kepler', 'spiral', 'nbody'].includes(raw.dynamics?.mode) ? raw.dynamics.mode : 'kepler',
      law: raw.dynamics?.law === 'gw' ? 'gw' : 'drag',
      timescale: num(raw.dynamics?.timescale, 120, 1, 1e6),
      direction: raw.dynamics?.direction === 1 ? 1 : -1,
    },
    tuning: {
      system: ['equal', 'just', 'pythagorean', 'meantone', 'werckmeister'].includes(raw.tuning?.system) ? raw.tuning.system : 'equal',
      a4: num(raw.tuning?.a4, 440, 380, 500), tonic: ((Math.round(num(raw.tuning?.tonic, 0)) % 12) + 12) % 12,
    },
    sound: { reverb: num(raw.sound?.reverb, 0.3, 0, 1), mobility: num(raw.sound?.mobility, DEFAULT_MOBILITY, 1e-4, 0.2) },
    tempo: { bpm: num(raw.tempo?.bpm, 90, 10, 400), beatsPerBar: Math.round(num(raw.tempo?.beatsPerBar, 4, 1, 32)), beatUnit: Math.round(num(raw.tempo?.beatUnit, 4, 1, 32)) },
    planets: [], strings: [],
    score: raw.score ? normaliseScore(raw.score) : null,
    built: !!raw.built,
  };
  if (!Array.isArray(raw.planets) || !Array.isArray(raw.strings)) throw new Error('The file has no planets or strings');
  for (const p of raw.planets.slice(0, 64)) {
    const a = num(p.a, NaN, 1e-6, 1e12);
    if (!Number.isFinite(a)) continue;
    d.planets.push({
      a, e: num(p.e, 0, 0, 0.95), w: num(p.w, 0), M0: num(p.M0, 0), dir: p.dir === -1 ? -1 : 1,
      radius: num(p.radius, 0.02, 1e-5, 1e3), massRatio: num(p.massRatio, 1e-9, 0, 0.5),
      depth: num(p.depth, 2e-3, 1e-4, 1e-2), part: Math.round(num(p.part, 0, 0, 63)),
      ...(Number.isInteger(p.group) ? { group: p.group } : {}),
    });
  }
  for (const s of raw.strings.slice(0, 2000)) {
    const v = [s.x1, s.y1, s.x2, s.y2].map((x) => num(x, NaN));
    if (v.some((x) => !Number.isFinite(x)) || Math.hypot(v[2] - v[0], v[3] - v[1]) < 1e-4) continue;
    d.strings.push({
      x1: v[0], y1: v[1], x2: v[2], y2: v[3],
      material: MATERIALS[s.material] ? s.material : 'nylon',
      d: num(s.d, 6e-4, 5e-5, 5e-3), T: num(s.T, 60, 0.01, 5000), w: num(s.w, 1, 1, 40),
      note: Number.isFinite(+s.note) ? Math.round(num(s.note, 60, 0, 127)) : null,
      ...(Number.isInteger(s.group) ? { group: s.group } : {}),
    });
  }
  assignIds(d);
  return d;
}

export function assignIds(d) {
  let n = 1;
  for (const p of d.planets) p.id = n++;
  for (const s of d.strings) s.id = n++;
  d.nextId = n;
  return d;
}

export function cloneDoc(d) {
  return JSON.parse(JSON.stringify(d));
}

export function serialise(d) {
  const out = cloneDoc(d);
  delete out.report;
  delete out.nextId;
  const r = (x) => (typeof x === 'number' ? +x.toPrecision(10) : x);
  for (const p of out.planets) for (const k of Object.keys(p)) p[k] = r(p[k]);
  for (const s of out.strings) for (const k of Object.keys(s)) s[k] = r(s[k]);
  return out;
}

export function GMof(d) { return G * d.star.mass; }

export function planetPeriod(d, p) { return TAU / meanMotion(GMof(d), p.a); }

// Beat length in seconds (reference tempo, rate 1).
export function beatSeconds(d) {
  if (d.score) return (60 / d.score.bpm) * (4 / d.score.meter[1]) * (isCompound(d.score.meter) ? 3 : 1);
  return 60 / d.tempo.bpm;
}
export function barSeconds(d) {
  if (d.score) return (ticksPerBar(d.score.meter) * 60) / (d.score.bpm * TPQ);
  return (60 / d.tempo.bpm) * d.tempo.beatsPerBar;
}
export function isCompound(m) { return m[1] === 8 && m[0] % 3 === 0 && m[0] > 3; }
export function loopLength(d) {
  return d.score && d.built ? loopSeconds(d.score) : null;
}

// Retune a string to its nominal note under a tuning, keeping material, core
// and winding (as a harpist would, with the tuning peg).
export function retuneString(s, tuning) {
  if (s.note === null || s.note === undefined) return s;
  const f = frequency(s.note, tuning);
  for (let i = 0; i < 4; i++) {
    const p = stringProps(s);
    // f1 = f0 sqrt(1+B), f0 = sqrt(T/mu)/(2l), B depends on T: iterate
    const f0 = f / Math.sqrt(1 + p.B);
    s.T = p.mu * (2 * p.l * f0) ** 2;
  }
  return s;
}

export function retuneAll(d) {
  for (const s of d.strings) retuneString(s, d.tuning);
}

// Fully redesign a string for a (new) note at its current length.
export function redesignString(s, note, tuning, material = null) {
  const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
  const des = designString(frequency(note, tuning), l, material);
  Object.assign(s, { material: des.material, d: des.d, T: des.T, w: des.w, note });
  return s;
}

// Undo/redo of whole-document snapshots.
export class History {
  constructor(limit = 120) { this.limit = limit; this.past = []; this.future = []; }
  push(snapshot) {
    this.past.push(snapshot);
    if (this.past.length > this.limit) this.past.shift();
    this.future.length = 0;
  }
  undo(current) { if (!this.past.length) return null; this.future.push(current); return this.past.pop(); }
  redo(current) { if (!this.future.length) return null; this.past.push(current); return this.future.pop(); }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  clear() { this.past.length = 0; this.future.length = 0; }
}

// Compact share links: deflate-raw + base64url in the URL hash.
export async function encodeLink(obj) {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  if (typeof CompressionStream === 'undefined') return 'j' + b64url(bytes);
  const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const buf = new Uint8Array(await new Response(cs).arrayBuffer());
  return 'z' + b64url(buf);
}

export async function decodeLink(str) {
  const kind = str[0];
  const bytes = unb64url(str.slice(1));
  if (kind === 'j') return JSON.parse(new TextDecoder().decode(bytes));
  if (kind !== 'z') throw new Error('Unrecognised link');
  const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(ds).text());
}

function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
