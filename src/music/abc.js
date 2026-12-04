// ABC notation reader (subset of ABC 2.1 sufficient for folk and simple art music):
// header fields X T C M L Q K V, notes with accidentals and octave marks, lengths,
// rests (z x Z X), chords [CEG], ties, broken rhythm (> <), tuplets ((3 and (p:q:r),
// repeats with first and second endings, multiple voices, inline fields.
// Grace notes, decorations, chord symbols, annotations and lyrics are skipped.

import { TPQ, createScore, ticksPerBar, sortNotes } from './score.js';
import { keyFifths } from './pitch.js';

const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
const MODE_ALIASES = { '': 'major', maj: 'major', major: 'major', ion: 'major', m: 'minor', min: 'minor', minor: 'minor', aeo: 'minor', dor: 'dorian', phr: 'phrygian', lyd: 'lydian', mix: 'mixolydian', loc: 'locrian' };

export function parseKey(str) {
  const s = (str || '').trim();
  if (!s || /^none/i.test(s)) return { tonic: 0, mode: 'major', fifths: 0 };
  if (/^h[pP]/.test(s)) return { tonic: 2, mode: 'mixolydian', fifths: 2 };
  const m = /^([A-Ga-g])([#b♯♭]?)\s*([A-Za-z]*)/.exec(s);
  if (!m) return { tonic: 0, mode: 'major', fifths: 0 };
  let tonic = LETTER_PC[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') tonic += 1;
  if (m[2] === 'b' || m[2] === '♭') tonic -= 1;
  tonic = (tonic + 12) % 12;
  const word = m[3].toLowerCase();
  const mode = MODE_ALIASES[word.slice(0, 3)] ?? MODE_ALIASES[word] ?? 'major';
  // Fifths from the letter spelling (keyFifths would pick an enharmonic).
  const letterFifths = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, F: -1 }[m[1].toUpperCase()];
  const accF = m[2] === '#' || m[2] === '♯' ? 7 : m[2] === 'b' || m[2] === '♭' ? -7 : 0;
  const modeOff = { major: 0, minor: -3, dorian: -2, mixolydian: -1, lydian: 1, phrygian: -4, locrian: -5 }[mode];
  const fifths = letterFifths + accF + modeOff;
  return { tonic, mode, fifths: Math.abs(fifths) <= 7 ? fifths : keyFifths(tonic, mode) };
}

function keyAccidentals(fifths) {
  const acc = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  if (fifths > 0) for (let i = 0; i < fifths; i++) acc[SHARP_ORDER[i]] = 1;
  if (fifths < 0) for (let i = 0; i < -fifths; i++) acc[FLAT_ORDER[i]] = -1;
  return acc;
}

function parseFraction(s, dflt) {
  const m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(s || '');
  return m ? +m[1] / +m[2] : dflt;
}

function parseMeter(s) {
  const t = (s || '').trim();
  if (/^C\|/.test(t)) return [2, 2];
  if (/^C/.test(t) || /^none/i.test(t)) return [4, 4];
  const m = /^(\d+)\s*\/\s*(\d+)/.exec(t);
  return m ? [+m[1], +m[2]] : [4, 4];
}

function parseTempo(s) {
  const t = (s || '').replace(/"[^"]*"/g, '').trim();
  const m = /(\d+)\s*\/\s*(\d+)\s*=\s*(\d+)/.exec(t);
  if (m) return (+m[3] * 4 * +m[1]) / +m[2];
  const n = /^(\d+)/.exec(t);
  return n ? +n[1] : null;
}

class Voice {
  constructor(id, name, ctx) {
    this.id = id;
    this.name = name;
    this.items = [];
    this.unit = ctx.unit;
    this.key = ctx.key;
    this.meter = ctx.meter;
  }
}

export function parseABC(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const head = { title: '', composer: '', meter: [4, 4], unit: null, bpm: null, key: parseKey('C') };
  let inBody = false;
  const voices = new Map();
  let cur = null;
  const ctx = () => ({ unit: head.unit, key: head.key, meter: head.meter });
  const getVoice = (id, name) => {
    if (!voices.has(id)) voices.set(id, new Voice(id, name || id, ctx()));
    else if (name) voices.get(id).name = name;
    return voices.get(id);
  };
  const body = [];
  for (let raw of lines) {
    const line = raw.replace(/(^|[^\\])%.*$/, '$1');
    if (!line.trim()) { if (inBody && cur) body.push({ voice: cur, text: '' }); continue; }
    const f = /^([A-Za-z]):(.*)$/.exec(line);
    if (f && !/^[|[]/.test(line)) {
      const [, k, vRaw] = f; const v = vRaw.trim();
      if (k === 'T' && !head.title) head.title = v;
      else if (k === 'C' && !head.composer) head.composer = v;
      else if (k === 'M') { const m = parseMeter(v); if (!inBody) head.meter = m; else if (cur) body.push({ voice: cur, field: 'M', value: m }); }
      else if (k === 'L') { const u = parseFraction(v, 1 / 8); if (!inBody) head.unit = u; else if (cur) body.push({ voice: cur, field: 'L', value: u }); }
      else if (k === 'Q') { const b = parseTempo(v); if (b && !head.bpm) head.bpm = b; }
      else if (k === 'K') {
        const key = parseKey(v);
        if (!inBody) { head.key = key; inBody = true; if (head.unit === null) head.unit = head.meter[0] / head.meter[1] < 0.75 ? 1 / 16 : 1 / 8; if (!cur && voices.size) cur = [...voices.values()][0]; if (!cur) cur = getVoice('1', ''); }
        else if (cur) body.push({ voice: cur, field: 'K', value: key });
      } else if (k === 'V') {
        const id = v.split(/\s+/)[0];
        const nm = /(?:nm|name)\s*=\s*"([^"]*)"/.exec(v)?.[1] || /(?:nm|name)\s*=\s*(\S+)/.exec(v)?.[1];
        if (head.unit === null && inBody) head.unit = 1 / 8;
        cur = getVoice(id, nm);
      }
      continue;
    }
    if (!inBody) continue;
    if (!cur) cur = getVoice('1', '');
    body.push({ voice: cur, text: line });
  }
  if (head.unit === null) head.unit = head.meter[0] / head.meter[1] < 0.75 ? 1 / 16 : 1 / 8;
  for (const v of voices.values()) { if (!v.unit) v.unit = head.unit; v.key = v.key || head.key; v.meter = v.meter || head.meter; }

  // Tokenise the body per voice.
  for (const entry of body) {
    const v = entry.voice;
    if (entry.field === 'M') { v.meter = entry.value; continue; }
    if (entry.field === 'L') { v.unit = entry.value; continue; }
    if (entry.field === 'K') { v.items.push({ type: 'key', key: entry.value }); continue; }
    if (entry.text !== undefined) tokenize(entry.text, v, getVoice, (nv) => { /* inline voice switch */ });
  }

  const voiceList = [...voices.values()].filter((v) => v.items.some((i) => i.type === 'note'));
  if (!voiceList.length) throw new Error('No notes found in the ABC text');
  const meter = head.meter;
  const bar = ticksPerBar(meter);
  const parts = voiceList.map((v) => ({ name: v.name && v.name !== '1' ? v.name : 'Melody', level: 1, notes: realise(v, head, bar) }));
  // Anacrusis: align bar lines with the loop by rotating the pickup into the last bar.
  const first = voiceList[0];
  const pickup = first.firstBarTicks;
  let offset = 0;
  if (pickup > 0 && pickup < bar) offset = bar - pickup;
  let total = 0;
  parts.forEach((p, i) => { total = Math.max(total, voiceList[i].totalTicks); });
  const length = Math.max(bar, Math.ceil(total / bar - 1e-9) * bar);
  for (const p of parts) for (const n of p.notes) n.t = (n.t + offset) % length;
  const score = createScore({
    title: head.title || 'Untitled', composer: head.composer, meter, bpm: Math.round(head.bpm || (meter[1] === 8 ? 110 : 100)),
    key: { tonic: head.key.tonic, mode: head.key.mode }, length, parts,
  });
  return sortNotes(score);
}

// Convert a voice's raw items into timed notes (expanding repeats).
function realise(v, head, bar) {
  // group into bars
  const bars = [];
  let curBar = { items: [], startRepeat: false, endRepeat: false, ending: null, sectionEnd: false };
  let ending = null;
  for (const it of v.items) {
    if (it.type === 'bar') {
      curBar.endRepeat = it.endRepeat;
      curBar.sectionEnd = it.double || it.endRepeat || it.startRepeat;
      if (curBar.items.length || curBar.startRepeat || curBar.ending) bars.push(curBar);
      if (it.ending) ending = it.ending;
      else if (it.endRepeat || it.double || it.startRepeat) ending = null;
      curBar = { items: [], startRepeat: it.startRepeat, endRepeat: false, ending, sectionEnd: false };
    } else if (it.type === 'ending') {
      ending = it.ending;
      curBar.ending = ending;
    } else curBar.items.push(it);
  }
  if (curBar.items.length) bars.push(curBar);

  // expand repeats
  const seq = [];
  let repStart = 0, pass = 1, prevEnding = null, i = 0, guard = 0;
  let jumped = false;
  while (i < bars.length && guard++ < 10000) {
    const b = bars[i];
    if (b.startRepeat && !jumped) { repStart = i; pass = 1; }
    jumped = false;
    if (pass === 2 && !b.ending && prevEnding) { pass = 1; repStart = i; }
    if (b.ending) {
      prevEnding = b.ending;
      if (!b.ending.includes(pass)) {
        // skipping a first-ending bar that closes the repeat on the second pass
        i++;
        continue;
      }
    } else prevEnding = null;
    seq.push(b);
    if (b.endRepeat) {
      if (pass === 1) { pass = 2; i = repStart; jumped = true; prevEnding = null; continue; }
      pass = 1; repStart = i + 1;
    } else if (b.sectionEnd && !b.ending) {
      repStart = i + 1;
    }
    i++;
  }

  // lay out in time
  const notes = [];
  let t = 0;
  let key = v.key;
  const tieOpen = new Map(); // pitch -> note
  v.firstBarTicks = null;
  seq.forEach((b, bi) => {
    const barStart = t;
    for (const it of b.items) {
      if (it.type === 'key') { key = it.key; continue; }
      if (it.type === 'rest') { t += it.dur; tieOpen.clear(); continue; }
      if (it.type === 'note') {
        const nowTied = new Map();
        for (const p of it.pitches) {
          const prev = tieOpen.get(p);
          if (prev) { prev.d += it.dur; if (it.tie) nowTied.set(p, prev); continue; }
          const n = { t, d: it.dur, p };
          notes.push(n);
          if (it.tie) nowTied.set(p, n);
        }
        tieOpen.clear();
        for (const [p, n] of nowTied) tieOpen.set(p, n);
        t += it.dur;
      }
    }
    if (bi === 0) v.firstBarTicks = t - barStart;
  });
  v.totalTicks = t;
  for (const n of notes) n.t = Math.round(n.t), n.d = Math.max(1, Math.round(n.d));
  return notes;
}

function tokenize(line, v0, getVoice) {
  let v = v0;
  let i = 0;
  const s = line;
  let barAcc = {};
  let tuplet = null; // {ratio, left}
  let broken = null; // pending factor for next note
  let lastNote = null;
  const unitTicks = () => TPQ * 4 * v.unit;
  const readLength = () => {
    let num = '', den = '';
    while (i < s.length && /\d/.test(s[i])) num += s[i++];
    let slashes = 0;
    while (i < s.length && s[i] === '/') {
      slashes++; i++;
      while (i < s.length && /\d/.test(s[i])) den += s[i++];
    }
    let f = num ? +num : 1;
    if (slashes) f /= den ? +den : Math.pow(2, slashes);
    return f;
  };
  const readPitch = () => {
    let acc = null;
    let st = i;
    while (i < s.length && /[\^_=]/.test(s[i])) i++;
    const accStr = s.slice(st, i);
    if (accStr) acc = accStr === '=' ? 0 : accStr === '^' ? 1 : accStr === '^^' ? 2 : accStr === '_' ? -1 : accStr === '__' ? -2 : 0;
    const ch = s[i];
    if (!ch || !/[A-Ga-g]/.test(ch)) { i = st; return null; }
    i++;
    const L = ch.toUpperCase();
    let oct = ch === L ? 4 : 5;
    while (i < s.length && (s[i] === "'" || s[i] === ',')) { oct += s[i] === "'" ? 1 : -1; i++; }
    const slot = L + oct;
    let a;
    if (acc !== null) { a = acc; barAcc[slot] = acc; }
    else if (slot in barAcc) a = barAcc[slot];
    else a = keyAccidentals(v.key.fifths)[L];
    return (oct + 1) * 12 + LETTER_PC[L] + a;
  };
  const pushNote = (pitches, mult, tie) => {
    let f = mult;
    if (broken) { f *= broken; broken = null; }
    if (tuplet) { f *= tuplet.ratio; if (--tuplet.left <= 0) tuplet = null; }
    const it = { type: pitches.length ? 'note' : 'rest', pitches, dur: f * unitTicks(), tie, base: mult };
    v.items.push(it);
    lastNote = it;
    // look for broken rhythm marker
    let j = i; while (s[j] === ' ') j++;
    if (s[j] === '>' || s[j] === '<') {
      let k = j, c = s[j], cnt = 0;
      while (s[k] === c) { k++; cnt++; }
      const short = Math.pow(0.5, cnt);
      const long = 2 - short;
      const mine = c === '>' ? long : short;
      it.dur *= mine;
      broken = c === '>' ? short : long;
      i = k;
    }
  };
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '`' || c === '\\' || c === 'y') { i++; continue; }
    if (c === '"') { const j = s.indexOf('"', i + 1); i = j < 0 ? s.length : j + 1; continue; }
    if (c === '!' || c === '+') { const j = s.indexOf(c, i + 1); i = j < 0 ? s.length : j + 1; continue; }
    if (c === '{') { const j = s.indexOf('}', i + 1); i = j < 0 ? s.length : j + 1; continue; }
    if (/[.~HLMOPSTuv]/.test(c) && i + 1 < s.length && /[\^_=A-Ga-g[.~HLMOPSTuv!+"]/.test(s[i + 1])) { i++; continue; }
    if (c === '&') { i++; continue; }
    if (c === '(') {
      const m = /^\((\d)(?::(\d)?)?(?::(\d))?/.exec(s.slice(i));
      if (m) {
        const p = +m[1];
        const compound = v.meter[1] === 8 && v.meter[0] % 3 === 0 && v.meter[0] > 3;
        const qd = { 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }[p] ?? (compound ? 3 : 2);
        const q = m[2] ? +m[2] : qd;
        const r = m[3] ? +m[3] : p;
        tuplet = { ratio: q / p, left: r };
        i += m[0].length;
      } else i++;
      continue;
    }
    if (c === ')') { i++; continue; }
    if (c === '[' && /^\[[A-Za-z]:/.test(s.slice(i))) {
      const j = s.indexOf(']', i);
      const field = s.slice(i + 1, j < 0 ? s.length : j);
      i = j < 0 ? s.length : j + 1;
      const k = field[0], val = field.slice(2).trim();
      if (k === 'K') { v.key = parseKey(val); v.items.push({ type: 'key', key: v.key }); }
      else if (k === 'L') v.unit = parseFraction(val, v.unit);
      else if (k === 'M') v.meter = parseMeter(val);
      else if (k === 'V') { const id = val.split(/\s+/)[0]; v = getVoice(id); barAcc = {}; }
      continue;
    }
    // bar lines and repeat/ending marks
    if (c === '|' || c === ':' || (c === '[' && (s[i + 1] === '|' || /\d/.test(s[i + 1])))) {
      let j = i, tok = '';
      if (c === '[' && /\d/.test(s[i + 1])) {
        // ending without bar line, e.g. "[2"
        j = i + 1; let num = '';
        while (j < s.length && /[\d,\-]/.test(s[j])) num += s[j++];
        v.items.push({ type: 'ending', ending: parseEnding(num) });
        i = j; continue;
      }
      while (j < s.length && /[|:\]\[]/.test(s[j])) {
        if (s[j] === '[' && !(s[j + 1] === '|' || /\d/.test(s[j + 1]))) break;
        if (s[j] === ']' && s[j - 1] !== '|') break;
        tok += s[j++];
        if (tok.endsWith('[') && /\d/.test(s[j])) break;
      }
      let num = '';
      while (j < s.length && /[\d]/.test(s[j]) && (tok.endsWith('|') || tok.endsWith('['))) {
        while (j < s.length && /[\d,\-]/.test(s[j])) num += s[j++];
      }
      const core = tok.replace(/\[$/, '');
      if (!core.includes('|') && !core.includes('::')) { i = j; if (!core && !num) i++; continue; }
      const endRepeat = /^:/.test(core) || core.includes('::');
      const startRepeat = /:$/.test(core) || core.includes('::');
      const double = /\|\||\|\]|\[\|/.test(core);
      v.items.push({ type: 'bar', endRepeat, startRepeat, double, ending: num ? parseEnding(num) : null });
      barAcc = {};
      i = j;
      continue;
    }
    if (c === '[') {
      // chord
      i++;
      const pitches = [];
      let firstMult = null;
      while (i < s.length && s[i] !== ']') {
        if (/[\^_=A-Ga-g]/.test(s[i])) {
          const p = readPitch();
          if (p === null) { i++; continue; }
          const m = readLength();
          if (firstMult === null) firstMult = m;
          pitches.push(p);
          if (s[i] === '-') i++;
        } else i++;
      }
      i++;
      const outer = readLength();
      let tie = false;
      if (s[i] === '-') { tie = true; i++; }
      pushNote([...new Set(pitches)], (firstMult ?? 1) * outer, tie);
      continue;
    }
    if (/[\^_=A-Ga-g]/.test(c)) {
      const p = readPitch();
      if (p === null) { i++; continue; }
      const m = readLength();
      let tie = false;
      if (s[i] === '-') { tie = true; i++; }
      pushNote([p], m, tie);
      continue;
    }
    if (c === 'z' || c === 'x') { i++; const m = readLength(); pushNote([], m, false); continue; }
    if (c === 'Z' || c === 'X') {
      i++;
      let num = '';
      while (i < s.length && /\d/.test(s[i])) num += s[i++];
      const barsN = num ? +num : 1;
      const ticks = barsN * ticksPerBar(v.meter);
      v.items.push({ type: 'rest', pitches: [], dur: ticks });
      continue;
    }
    if (c === '-') { if (lastNote) lastNote.tie = true; i++; continue; }
    i++;
  }
}

function parseEnding(str) {
  const out = [];
  for (const part of str.split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let k = a; k <= b; k++) out.push(k);
  }
  return out.length ? out : [1];
}
