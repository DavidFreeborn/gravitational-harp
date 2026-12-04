// Pitch, tuning and note spelling. MIDI numbers: C4 = 60, A4 = 69.

export const TUNINGS = {
  equal: { name: 'Equal temperament', cents: null },
  just: { name: 'Just intonation (5-limit)', ratios: [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8] },
  pythagorean: { name: 'Pythagorean', ratios: [1, 256 / 243, 9 / 8, 32 / 27, 81 / 64, 4 / 3, 729 / 512, 3 / 2, 128 / 81, 27 / 16, 16 / 9, 243 / 128] },
  meantone: { name: 'Quarter-comma meantone', cents: [0, 76.049, 193.157, 310.265, 386.314, 503.422, 579.471, 696.579, 772.627, 889.735, 1006.843, 1082.892] },
  werckmeister: { name: 'Werckmeister III', cents: [0, 90.225, 192.180, 294.135, 390.225, 498.045, 588.270, 696.090, 792.180, 888.270, 996.090, 1092.180] },
};

export function equalFrequency(m, a4 = 440) {
  return a4 * Math.pow(2, (m - 69) / 12);
}

// Frequency of MIDI note m. Non-equal systems are built on the tonic, which is
// itself tuned to its equal-tempered pitch.
export function frequency(m, tuning = {}) {
  const a4 = tuning.a4 || 440;
  const sys = TUNINGS[tuning.system] || TUNINGS.equal;
  if (!sys.ratios && !sys.cents) return equalFrequency(m, a4);
  const tonic = ((tuning.tonic || 0) % 12 + 12) % 12;
  const pc = (((m - tonic) % 12) + 12) % 12;
  const base = equalFrequency(m - pc, a4);
  const ratio = sys.ratios ? sys.ratios[pc] : Math.pow(2, sys.cents[pc] / 1200);
  return base * ratio;
}

export function centsDifference(f, ref) {
  return 1200 * Math.log2(f / ref);
}

const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

// Key signature as number of fifths (-7..7) from tonic pitch class and mode.
const MODE_OFFSET = { major: 0, ionian: 0, minor: -3, aeolian: -3, dorian: -2, mixolydian: -1, lydian: 1, phrygian: -4, locrian: -5 };
export function keyFifths(tonic, mode = 'major') {
  // fifths of the major key with this tonic
  const majorFifths = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
  let f = majorFifths[((tonic % 12) + 12) % 12] + (MODE_OFFSET[mode] ?? 0);
  if (f > 6) f -= 12;
  if (f < -6) f += 12;
  return f;
}

export function noteName(m, fifths = 0, withOctave = true) {
  const pc = ((m % 12) + 12) % 12;
  const names = fifths < 0 ? FLAT : SHARP;
  let name = names[pc];
  let oct = Math.floor(m / 12) - 1;
  // A few enharmonic spellings that keys with many accidentals require.
  if (fifths >= 6 && pc === 5) name = 'E♯';
  if (fifths >= 7 && pc === 0) { name = 'B♯'; oct -= 1; }
  if (fifths <= -6 && pc === 11) { name = 'C♭'; oct += 1; }
  if (fifths <= -7 && pc === 4) name = 'F♭';
  return withOctave ? name + oct : name;
}

export function plainNoteName(m) {
  return noteName(m, 0).replace('♯', '#');
}

// Parse names like "C#4", "Bb3", "F♯5" to MIDI.
export function parseNoteName(str) {
  const m = /^\s*([A-Ga-g])\s*([#♯b♭]*)\s*(-?\d+)\s*$/.exec(str);
  if (!m) return null;
  const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()];
  let acc = 0;
  for (const ch of m[2]) acc += ch === '#' || ch === '♯' ? 1 : -1;
  return (parseInt(m[3], 10) + 1) * 12 + base + acc;
}

export const KEY_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

// Is the pitch class in the diatonic scale of the key?
export function inScale(m, tonic, mode = 'major') {
  const steps = {
    major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
    mixolydian: [0, 2, 4, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11], phrygian: [0, 1, 3, 5, 7, 8, 10],
    locrian: [0, 1, 3, 5, 6, 8, 10], pentatonic: [0, 2, 4, 7, 9], 'minor pentatonic': [0, 3, 5, 7, 10],
    chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  }[mode] || [0, 2, 4, 5, 7, 9, 11];
  return steps.includes((((m - tonic) % 12) + 12) % 12);
}
