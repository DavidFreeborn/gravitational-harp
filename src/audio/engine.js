// Web Audio engine: renders plucks off the main thread, schedules them with
// sample accuracy, and runs a small studio chain (soundboard voicing, room,
// limiter). The same graph renders offline for WAV export.

import { renderPluck } from './synth.js';
import { pluckModes, stringProps, DEFAULT_MOBILITY, contactWidth, stringLength } from '../physics/strings.js';

const WORKER_SRC = `const renderPluck = ${renderPluck.toString()};
self.onmessage = (e) => {
  const { id, modes, fs, opts } = e.data;
  const buf = renderPluck(modes, fs, opts);
  self.postMessage({ id, buf }, [buf.buffer]);
};`;

export const PREROLL = 0.004; // s of plectrum loading before release
// Soundboard radiation (see synth.js and couplingFrequency below).
export const RADIATION_RATIO = 5, RADIATION_MIN = 250, RADIATION_MAX = 2000;
const REF_DEPTH = 2e-3;
const HEADROOM = 0.25;

// Key that identifies a distinct pluck sound for caching.
export function pluckKey(s, beta, width, mobility) {
  const b = Math.round(beta * 192);
  return `${s.material}|${s.d.toPrecision(7)}|${s.T.toPrecision(7)}|${(s.w || 1).toPrecision(5)}|${Math.hypot(s.x2 - s.x1, s.y2 - s.y1).toPrecision(7)}|${b}|${width.toPrecision(3)}|${mobility.toPrecision(3)}`;
}

// Soundboard coupling frequency for a string of fundamental f0. A harp soundboard
// is graded along its length (broad and thin under the bass, narrow under the
// treble), so the frequency at which it turns from stiffness- to mass-controlled
// radiation follows the strings it carries: f_c = RADIATION_RATIO f0, kept within
// the range of real boards.
export function couplingFrequency(f0) {
  return Math.max(RADIATION_MIN, Math.min(RADIATION_MAX, RADIATION_RATIO * f0));
}

export function modesFor(s, beta, width, mobility, fs) {
  const fMax = Math.min(17000, 0.45 * fs);
  const m = pluckModes(s, { beta: Math.round(beta * 192) / 192, width, mobility, maxFreq: fMax });
  // band-limit smoothly: a raised-cosine taper over the top fifth of the band
  // avoids Gibbs ringing from truncating the mode series abruptly
  const amp = Float64Array.from(m.amp);
  for (let i = 0; i < amp.length; i++) {
    const q = (m.freq[i] / fMax - 0.8) / 0.2;
    if (q > 0) amp[i] *= 0.5 * (1 + Math.cos(Math.PI * Math.min(1, q)));
  }
  return { freq: m.freq, amp, decay: m.decay, fc: m.freq.length ? couplingFrequency(m.freq[0]) : RADIATION_MIN };
}

// Synthetic stereo room impulse response: pre-delay, sparse early reflections,
// then a decorrelated exponential tail whose brightness falls with time.
export function makeImpulseResponse(ctx, rt60 = 2.1, length = 3.2) {
  const fs = ctx.sampleRate;
  const N = Math.floor(length * fs);
  const ir = ctx.createBuffer(2, N, fs);
  let seed = 0x2f6b1a3d;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) / 4294967296) * 2 - 1; };
  const pre = Math.floor(0.011 * fs);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < N; i++) {
      const t = (i - pre) / fs;
      const env = Math.exp((-6.907755 * t) / rt60);
      // one-pole low-pass whose cutoff drops from ~9 kHz to ~1.5 kHz over the tail
      const fc = 1500 + 7500 * Math.exp(-t / 0.35);
      const a = Math.exp((-2 * Math.PI * fc) / fs);
      lp = (1 - a) * rnd() + a * lp;
      const fadeIn = Math.min(1, t / 0.025);
      d[i] = lp * env * fadeIn;
    }
    const taps = ch ? [[0.017, 0.5], [0.029, -0.36], [0.041, 0.3], [0.057, -0.22], [0.071, 0.17]]
      : [[0.019, 0.48], [0.026, -0.38], [0.044, 0.28], [0.053, -0.24], [0.078, 0.15]];
    for (const [t, g] of taps) { const i = pre + Math.floor(t * fs); if (i < N) d[i] += g * 0.08; }
    let e = 0;
    for (let i = 0; i < N; i++) e += d[i] * d[i];
    const k = 1 / Math.sqrt(e / 2.5);
    for (let i = 0; i < N; i++) d[i] *= k;
  }
  return ir;
}

// Build the processing chain on any (real or offline) context.
export function buildChain(ctx, settings) {
  const input = ctx.createGain();
  const send = ctx.createGain();
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 32; hp.Q.value = 0.707;
  const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 240; body.Q.value = 0.9; body.gain.value = 1.5;
  const air = ctx.createBiquadFilter(); air.type = 'highshelf'; air.frequency.value = 7000; air.gain.value = -1.5;
  const board = ctx.createBiquadFilter(); board.type = 'lowpass'; board.frequency.value = 15000; board.Q.value = 0.6;
  const conv = ctx.createConvolver();
  conv.normalize = false;
  conv.buffer = makeImpulseResponse(ctx);
  const wet = ctx.createGain();
  const dry = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -9; comp.knee.value = 6; comp.ratio.value = 12; comp.attack.value = 0.003; comp.release.value = 0.25;
  const master = ctx.createGain();
  input.connect(hp); hp.connect(body); body.connect(board); board.connect(air);
  air.connect(dry); dry.connect(comp);
  air.connect(send); send.connect(conv); conv.connect(wet); wet.connect(comp);
  comp.connect(master); master.connect(ctx.destination);
  const chain = { input, send, wet, dry, comp, master, conv };
  applySettings(chain, settings, ctx);
  return chain;
}

export function applySettings(chain, s, ctx) {
  const t = ctx.currentTime;
  const vol = s.muted ? 0 : s.volume;
  chain.master.gain.setTargetAtTime(vol * vol, t, 0.02);
  chain.wet.gain.setTargetAtTime(0.55 * s.reverb, t, 0.02);
  chain.dry.gain.setTargetAtTime(1 - 0.35 * s.reverb, t, 0.02);
  chain.send.gain.value = 1;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.cache = new Map();
    this.pending = new Map();
    this.lastVoice = new Map();
    this.scheduled = [];
    this.settings = { volume: 0.8, reverb: 0.3, muted: false, mobility: DEFAULT_MOBILITY };
    this.nextId = 1;
    this.callbacks = new Map();
  }

  get ready() { return !!this.ctx; }

  async init() {
    if (this.ctx) { if (this.ctx.state !== 'running') await this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    this.fs = this.ctx.sampleRate;
    this.chain = buildChain(this.ctx, this.settings);
    try {
      const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
      this.worker = new Worker(url);
      this.worker.onmessage = (e) => this._onWorker(e.data);
    } catch { this.worker = null; }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  // Context time currently reaching the listener's ears.
  outputTime() {
    const ctx = this.ctx;
    if (!ctx) return performance.now() / 1000;
    if (ctx.getOutputTimestamp) {
      const ts = ctx.getOutputTimestamp();
      if (ts.contextTime > 0 && ts.performanceTime > 0) return ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
    }
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  setSettings(patch) {
    const mobilityChanged = patch.mobility !== undefined && patch.mobility !== this.settings.mobility;
    Object.assign(this.settings, patch);
    if (this.ctx) applySettings(this.chain, this.settings, this.ctx);
    if (mobilityChanged) this.cache.clear();
  }

  _onWorker({ id, buf }) {
    const cb = this.callbacks.get(id);
    this.callbacks.delete(id);
    if (cb) cb(buf);
  }

  _makeBuffer(data) {
    const b = this.ctx.createBuffer(1, data.length, this.fs);
    b.copyToChannel(data, 0);
    return b;
  }

  // Ask for a pluck sound ahead of time (non-blocking).
  prepare(s, beta, width) {
    if (!this.ctx) return;
    const key = pluckKey(s, beta, width, this.settings.mobility);
    if (this.cache.has(key) || this.pending.has(key)) return;
    const modes = modesFor(s, beta, width, this.settings.mobility, this.fs);
    if (!this.worker) { this.cache.set(key, this._makeBuffer(renderPluck(modes, this.fs, { preroll: PREROLL }))); return; }
    const id = this.nextId++;
    this.pending.set(key, id);
    this.callbacks.set(id, (data) => { this.pending.delete(key); this.cache.set(key, this._makeBuffer(data)); this._trimCache(); });
    this.worker.postMessage({ id, modes, fs: this.fs, opts: { preroll: PREROLL } });
  }

  _trimCache() {
    if (this.cache.size <= 600) return;
    const drop = this.cache.size - 500;
    let i = 0;
    for (const k of this.cache.keys()) { if (i++ >= drop) break; this.cache.delete(k); }
  }

  _bufferNow(s, beta, width) {
    const key = pluckKey(s, beta, width, this.settings.mobility);
    let b = this.cache.get(key);
    if (!b) {
      const modes = modesFor(s, beta, width, this.settings.mobility, this.fs);
      b = this._makeBuffer(renderPluck(modes, this.fs, { preroll: PREROLL }));
      this.cache.set(key, b);
      if (this.pending.has(key)) { const id = this.pending.get(key); this.callbacks.delete(id); this.pending.delete(key); }
    } else {
      // refresh LRU position
      this.cache.delete(key); this.cache.set(key, b);
    }
    return b;
  }

  // Schedule a pluck whose release happens at context time `when`.
  // voiceKey identifies the physical string so that a new pluck damps the old one.
  pluck({ when, string, voiceKey, beta, width, depth = REF_DEPTH, level = 1, pan = 0 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const start = Math.max(ctx.currentTime + 0.002, when - PREROLL);
    const buf = this._bufferNow(string, beta, width);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    const amp = HEADROOM * level * (depth / REF_DEPTH);
    g.gain.value = amp;
    let node = g;
    src.connect(g);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      node = p;
    }
    node.connect(this.chain.input);
    const offset = Math.max(0, start - (when - PREROLL));
    src.start(start, offset);
    const end = start + buf.duration - offset;
    const voice = { src, g, start, end, amp };
    // a new pluck catches the string: damp the previous vibration while the plectrum loads it
    const prev = this.lastVoice.get(voiceKey);
    if (prev && prev.end > start && prev.start < start) {
      try {
        prev.g.gain.setValueAtTime(prev.amp, start);
        prev.g.gain.linearRampToValueAtTime(0, start + PREROLL + 0.004);
        prev.src.stop(start + PREROLL + 0.01);
      } catch { /* already stopped */ }
    }
    this.lastVoice.set(voiceKey, voice);
    this.scheduled.push(voice);
    src.onended = () => { try { node.disconnect(); g.disconnect(); } catch { /* ignore */ } };
    if (this.scheduled.length > 400) this._prune();
    this._limitPolyphony(start);
  }

  _prune() {
    const now = this.ctx.currentTime;
    this.scheduled = this.scheduled.filter((v) => v.end > now);
  }

  _limitPolyphony(at) {
    const LIMIT = 160;
    const live = this.scheduled.filter((v) => v.end > at && !v.killed);
    if (live.length <= LIMIT) return;
    live.sort((a, b) => a.start - b.start);
    for (let i = 0; i < live.length - LIMIT; i++) {
      const v = live[i];
      v.killed = true;
      try { v.g.gain.setTargetAtTime(0, Math.max(at, v.start), 0.03); v.src.stop(Math.max(at, v.start) + 0.2); } catch { /* ignore */ }
    }
  }

  // Cancel plucks that have not begun yet (after an edit), and optionally fade the ringing ones.
  cancel({ fadeRinging = false, fade = 0.08 } = {}) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const v of this.scheduled) {
      try {
        if (v.start > now + 0.005) { v.src.stop(); v.killed = true; }
        else if (fadeRinging && v.end > now) {
          v.g.gain.cancelScheduledValues(now);
          v.g.gain.setValueAtTime(v.g.gain.value, now);
          v.g.gain.setTargetAtTime(0, now, fade / 3);
          v.src.stop(now + fade + 0.05);
          v.killed = true;
        }
      } catch { /* ignore */ }
    }
    this.scheduled = this.scheduled.filter((v) => !v.killed && v.end > now);
    if (fadeRinging) this.lastVoice.clear();
  }

  // Short audition of a string (e.g. when it is created or selected).
  audition(string, beta = 0.35, width = null) {
    if (!this.ctx) return;
    if (width === null) width = contactWidth(0.025, REF_DEPTH, beta, stringLength(string));
    this.pluck({ when: this.ctx.currentTime + 0.02, string, voiceKey: 'audition:' + string.id, beta, width, level: 0.9 });
  }
}

// ------------------------------------------------------------------ WAV export

export async function renderOffline({ events, duration, settings, sampleRate = 48000, onProgress }) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new OAC(2, Math.ceil(duration * sampleRate), sampleRate);
  const chain = buildChain(ctx, { ...settings, muted: false, volume: settings.volume });
  const cache = new Map();
  const last = new Map();
  let done = 0;
  for (const e of events) {
    const key = pluckKey(e.string, e.beta, e.width, settings.mobility);
    let buf = cache.get(key);
    if (!buf) {
      const data = renderPluck(modesFor(e.string, e.beta, e.width, settings.mobility, sampleRate), sampleRate, { preroll: PREROLL });
      buf = ctx.createBuffer(1, data.length, sampleRate);
      buf.copyToChannel(data, 0);
      cache.set(key, buf);
    }
    const start = e.when - PREROLL;
    if (start + buf.duration < 0 || start >= duration) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    const amp = HEADROOM * (e.level ?? 1) * ((e.depth ?? REF_DEPTH) / REF_DEPTH);
    g.gain.value = amp;
    const p = ctx.createStereoPanner();
    p.pan.value = e.pan || 0;
    src.connect(g); g.connect(p); p.connect(chain.input);
    const offset = Math.max(0, -start);
    src.start(Math.max(0, start), offset);
    const v = { g, src, start: Math.max(0, start), amp, end: start + buf.duration };
    const prev = last.get(e.voiceKey);
    if (prev && prev.end > v.start && prev.start < v.start) {
      prev.g.gain.setValueAtTime(prev.amp, v.start);
      prev.g.gain.linearRampToValueAtTime(0, v.start + PREROLL + 0.004);
      prev.src.stop(v.start + PREROLL + 0.01);
    }
    last.set(e.voiceKey, v);
    if (onProgress && ++done % 50 === 0) { onProgress(done / events.length); await new Promise((r) => setTimeout(r, 0)); }
  }
  return ctx.startRendering();
}

export function encodeWav(audioBuffer, trimStart = 0, length = null) {
  const fs = audioBuffer.sampleRate;
  const s0 = Math.round(trimStart * fs);
  const N = length ? Math.round(length * fs) : audioBuffer.length - s0;
  const chans = [audioBuffer.getChannelData(0), audioBuffer.getChannelData(1)];
  const bytes = 44 + N * 4;
  const buf = new ArrayBuffer(bytes);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, bytes - 8, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, fs, true); v.setUint32(28, fs * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, N * 4, true);
  let o = 44;
  let seed = 22222;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < N; i++) {
    for (let c = 0; c < 2; c++) {
      const x = chans[c][s0 + i] || 0;
      const dither = (rnd() - rnd()) / 32768; // TPDF, 1 LSB
      let q = Math.round((x + dither) * 32767);
      q = q < -32768 ? -32768 : q > 32767 ? 32767 : q;
      v.setInt16(o, q, true);
      o += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}

export { stringProps };
