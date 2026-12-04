// Score model. Times are integer ticks, TPQ ticks per quarter note.
//   score = { title, composer, meter: [num, den], bpm (quarter notes per minute),
//             key: { tonic, mode }, length (ticks, the loop), parts: [Part] }
//   Part  = { name, level (0..1.5), notes: [{ t, d, p }] }   p = MIDI pitch

export const TPQ = 480;

export function ticksPerBar(meter) {
  return Math.round((TPQ * 4 * meter[0]) / meter[1]);
}

// Beats as felt (dotted quarter in compound metres).
export function beatTicks(meter) {
  const [n, d] = meter;
  if (d === 8 && n % 3 === 0 && n > 3) return (TPQ * 3) / 2;
  return (TPQ * 4) / d;
}

export function secondsPerTick(score) {
  return 60 / (score.bpm * TPQ);
}

export function loopSeconds(score) {
  return score.length * secondsPerTick(score);
}

export function createScore(opts = {}) {
  const meter = opts.meter || [4, 4];
  const bars = opts.bars || 4;
  return {
    title: opts.title || 'Untitled',
    composer: opts.composer || '',
    meter,
    bpm: opts.bpm || 96,
    key: opts.key || { tonic: 0, mode: 'major' },
    length: opts.length || bars * ticksPerBar(meter),
    parts: opts.parts || [{ name: 'Part 1', level: 1, notes: [] }],
  };
}

export function cloneScore(s) {
  return JSON.parse(JSON.stringify(s));
}

// All distinct onsets (loop-wrapped) of every part: [{t, p, part}]
export function scoreEvents(score) {
  const out = [];
  const L = score.length;
  score.parts.forEach((part, pi) => {
    const seen = new Set();
    for (const n of part.notes) {
      const t = ((n.t % L) + L) % L;
      const k = t * 256 + n.p;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ t, p: n.p, part: pi });
    }
  });
  out.sort((a, b) => a.t - b.t || a.p - b.p);
  return out;
}

export function scoreRange(score) {
  let lo = 127, hi = 0;
  for (const part of score.parts) for (const n of part.notes) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); }
  return lo > hi ? [60, 72] : [lo, hi];
}

export function sortNotes(score) {
  for (const p of score.parts) p.notes.sort((a, b) => a.t - b.t || a.p - b.p);
  return score;
}

// Validate and normalise an imported score object.
export function normaliseScore(s) {
  if (!s || !Array.isArray(s.parts)) throw new Error('Not a score');
  const out = createScore({
    title: String(s.title || 'Untitled'),
    composer: String(s.composer || ''),
    meter: Array.isArray(s.meter) && s.meter.length === 2 ? s.meter.map((x) => Math.max(1, Math.min(32, x | 0))) : [4, 4],
    bpm: Math.max(20, Math.min(320, +s.bpm || 96)),
    key: { tonic: ((s.key?.tonic | 0) % 12 + 12) % 12, mode: s.key?.mode || 'major' },
    length: Math.max(TPQ, s.length | 0),
    parts: s.parts.slice(0, 16).map((p, i) => ({
      name: String(p.name || `Part ${i + 1}`),
      level: Math.max(0.1, Math.min(1.6, +p.level || 1)),
      notes: (p.notes || []).filter((n) => Number.isFinite(n.t) && Number.isFinite(n.p))
        .map((n) => ({ t: Math.max(0, Math.round(n.t)), d: Math.max(1, Math.round(n.d || TPQ / 2)), p: Math.max(12, Math.min(115, Math.round(n.p))) })),
    })),
  });
  return sortNotes(out);
}
