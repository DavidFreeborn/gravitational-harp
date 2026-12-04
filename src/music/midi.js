// Standard MIDI File (SMF) reading and writing.

import { TPQ, createScore, ticksPerBar, sortNotes } from './score.js';

export function readMidi(arrayBuffer, { name = 'Imported MIDI' } = {}) {
  const d = new DataView(arrayBuffer);
  let p = 0;
  const str = (n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; };
  const u32 = () => { const v = d.getUint32(p); p += 4; return v; };
  const u16 = () => { const v = d.getUint16(p); p += 2; return v; };
  if (str(4) !== 'MThd') throw new Error('Not a MIDI file');
  const hlen = u32();
  const format = u16(), ntrks = u16(), division = u16();
  p = 8 + hlen;
  if (division & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported');
  const scale = TPQ / division;
  let bpm = null, meter = null, key = null;
  const tracks = [];
  for (let t = 0; t < ntrks && p < d.byteLength; t++) {
    const id = str(4); const len = u32(); const end = p + len;
    if (id !== 'MTrk') { p = end; continue; }
    let tick = 0, status = 0, tname = '';
    const open = new Map();
    const notesByCh = new Map();
    const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
    while (p < end) {
      tick += vlq();
      let b = d.getUint8(p);
      if (b & 0x80) { status = b; p++; } else if (!status) throw new Error('Corrupt MIDI running status');
      const type = status & 0xf0, ch = status & 0x0f;
      if (status === 0xff) {
        const mt = d.getUint8(p++); const ml = vlq(); const mstart = p;
        if (mt === 0x51 && ml === 3 && bpm === null) bpm = 60000000 / ((d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2));
        else if (mt === 0x58 && ml >= 2 && meter === null) meter = [d.getUint8(p), Math.pow(2, d.getUint8(p + 1))];
        else if (mt === 0x59 && ml === 2 && key === null) { const sf = d.getInt8(p), mi = d.getUint8(p + 1); key = { sf, mi }; }
        else if (mt === 0x03 && !tname) { for (let i = 0; i < ml; i++) tname += String.fromCharCode(d.getUint8(p + i)); }
        p = mstart + ml;
        status = 0;
        continue;
      }
      if (status === 0xf0 || status === 0xf7) { const l = vlq(); p += l; status = 0; continue; }
      if (type === 0x90 || type === 0x80) {
        const note = d.getUint8(p++), vel = d.getUint8(p++);
        const k = ch * 128 + note;
        if (type === 0x90 && vel > 0) {
          if (!open.has(k)) open.set(k, []);
          open.get(k).push({ t: tick, v: vel });
        } else {
          const q = open.get(k);
          if (q && q.length) {
            const on = q.shift();
            if (!notesByCh.has(ch)) notesByCh.set(ch, []);
            notesByCh.get(ch).push({ t: Math.round(on.t * scale), d: Math.max(1, Math.round((tick - on.t) * scale)), p: note, v: on.v });
          }
        }
      } else if (type === 0xa0 || type === 0xb0 || type === 0xe0) p += 2;
      else if (type === 0xc0 || type === 0xd0) p += 1;
      else p++;
    }
    for (const [k, q] of open) for (const on of q) {
      const ch = Math.floor(k / 128);
      if (!notesByCh.has(ch)) notesByCh.set(ch, []);
      notesByCh.get(ch).push({ t: Math.round(on.t * scale), d: TPQ / 2, p: k % 128, v: on.v });
    }
    p = end;
    for (const [ch, notes] of notesByCh) {
      if (ch === 9 || !notes.length) continue; // General MIDI percussion
      tracks.push({ name: tname || `Channel ${ch + 1}`, notes });
    }
  }
  if (!tracks.length) throw new Error('The MIDI file contains no pitched notes');
  meter = meter || [4, 4];
  const bar = ticksPerBar(meter);
  let last = 0;
  for (const tr of tracks) for (const n of tr.notes) last = Math.max(last, n.t + 1);
  const length = Math.max(bar, Math.ceil(last / bar) * bar);
  let tonic = 0, mode = 'major';
  if (key) {
    const majorTonic = (((key.sf * 7) % 12) + 12) % 12;
    if (key.mi) { tonic = (majorTonic + 9) % 12; mode = 'minor'; } else tonic = majorTonic;
  }
  const score = createScore({
    title: name, meter, bpm: Math.round(bpm || 100), key: { tonic, mode }, length,
    parts: tracks.slice(0, 12).map((tr) => ({ name: tr.name, level: 1, notes: tr.notes.map(({ t, d, p }) => ({ t, d, p })) })),
  });
  return sortNotes(score);
}

export function writeMidi(score) {
  const bytes = [];
  const push = (...b) => bytes.push(...b);
  const u32 = (v) => push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const u16 = (v) => push((v >>> 8) & 255, v & 255);
  const vlq = (v, out) => {
    const tmp = [v & 0x7f];
    while ((v >>>= 7)) tmp.unshift((v & 0x7f) | 0x80);
    out.push(...tmp);
  };
  const track = (events) => {
    events.sort((a, b) => a.t - b.t || a.order - b.order);
    const out = [];
    let t = 0;
    for (const e of events) { vlq(e.t - t, out); t = e.t; out.push(...e.data); }
    vlq(0, out); out.push(0xff, 0x2f, 0x00);
    push(...'MTrk'.split('').map((c) => c.charCodeAt(0)));
    u32(out.length);
    push(...out);
  };
  push(...'MThd'.split('').map((c) => c.charCodeAt(0)));
  u32(6); u16(1); u16(score.parts.length + 1); u16(TPQ);
  const us = Math.round(60000000 / score.bpm);
  const meta = [
    { t: 0, order: 0, data: [0xff, 0x51, 0x03, (us >> 16) & 255, (us >> 8) & 255, us & 255] },
    { t: 0, order: 0, data: [0xff, 0x58, 0x04, score.meter[0], Math.round(Math.log2(score.meter[1])), 24, 8] },
  ];
  const title = unescape(encodeURIComponent(score.title || 'Untitled'));
  meta.push({ t: 0, order: 0, data: [0xff, 0x03, title.length, ...title.split('').map((c) => c.charCodeAt(0) & 255)] });
  track(meta);
  score.parts.forEach((part, i) => {
    const ch = i >= 9 ? i + 1 : i; // skip percussion channel
    const ev = [];
    const nm = unescape(encodeURIComponent(part.name || `Part ${i + 1}`));
    ev.push({ t: 0, order: 0, data: [0xff, 0x03, nm.length, ...nm.split('').map((c) => c.charCodeAt(0) & 255)] });
    ev.push({ t: 0, order: 0, data: [0xc0 | (ch & 15), 46] }); // GM 47: orchestral harp
    for (const n of part.notes) {
      const vel = Math.max(1, Math.min(127, Math.round(90 * (part.level || 1))));
      ev.push({ t: n.t, order: 2, data: [0x90 | (ch & 15), n.p, vel] });
      ev.push({ t: n.t + n.d, order: 1, data: [0x80 | (ch & 15), n.p, 0] });
    }
    track(ev);
  });
  return new Uint8Array(bytes);
}
