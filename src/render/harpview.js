// Canvas view of the instrument: orbits, strings, star, planets and string
// vibrations, plus direct manipulation (select, move, add planets and strings).

import { TAU, positionFromE, solveKepler, meanMotion, elementsFromState, G, semiMajorForPeriod, stateAt } from '../physics/kepler.js';
import { stringProps, displacementModes, pluckModes, naturalFrequency, maxLengthForFrequency, designString } from '../physics/strings.js';
import { pointSegmentDistance } from '../physics/geometry.js';
import { frequency, noteName, inScale } from '../music/pitch.js';
import { partColor, withAlpha, mix, INK, ORBIT, STAR_CORE, STAR_LIMB, MUTED, C_STRING, F_STRING, FESTIVE } from './colors.js';
import { retuneString, beatSeconds } from '../state.js';

const VIS_GAIN = 7;       // px of drawn excursion for a reference pluck (displacement is exaggerated)
const TRAIL_TIME = 0.45;  // s of orbital clock shown behind each planet
const HIT = 8;
const BULB_GAP = 15;      // px between fairy lights along a string
const PLAIN = { orbit: ORBIT, ink: INK, label: MUTED, wire: INK, cWire: C_STRING, fWire: F_STRING };

// Deterministic pseudo-random numbers, so decorations do not jump between redraws.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class HarpView {
  constructor(canvas, app) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.app = app;
    this.static = document.createElement('canvas');
    this.sctx = this.static.getContext('2d');
    this.view = { ox: 0, oy: 0, k: 100, auto: true };
    this.tool = 'select';
    this.selection = null; // {type:'planet'|'string', id}
    this.hover = null;
    this.plucks = [];
    this.pending = [];
    this.drag = null;
    this.pointers = new Map();
    this.staticDirty = true;
    this.state = { planets: [], star: [0, 0] };
    this.options = { labels: false, trails: true, snap: true, festive: false, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches };
    this.dpr = 1; this.w = 600; this.h = 600;
    this.snowT = 0;          // seconds of falling snow (advances only while playing)
    this._lastFrame = null;
    this._flakes = null;
    this._glow = new Map();  // pre-rendered fairy-light halos by colour
    this._bind();
  }

  get theme() { return this.options.festive ? FESTIVE : PLAIN; }

  setFestive(on) {
    this.options.festive = !!on;
    this.staticDirty = true;
    this.app.requestFrame();
  }

  _wire(note) {
    const T = this.theme;
    if (note === null || note === undefined) return T.wire;
    const pc = ((note % 12) + 12) % 12;
    return pc === 0 ? T.cWire : pc === 5 ? T.fWire : T.wire;
  }

  // ------------------------------------------------------------ setup
  setDoc(doc, dyn) {
    this.doc = doc;
    this.dyn = dyn;
    this.state = { planets: [], star: [0, 0] };
    this.plucks = [];
    this.pending = [];
    if (this.selection && !this._find(this.selection)) this.selection = null;
    if (this.view.auto) this.fit(false);
    this.staticDirty = true;
    this.app.requestFrame();
  }

  modelChanged() {
    this.staticDirty = true;
    this.app.requestFrame();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.dpr = dpr;
    this.w = Math.max(10, r.width);
    this.h = Math.max(10, r.height);
    for (const c of [this.canvas, this.static]) {
      c.width = Math.round(this.w * dpr);
      c.height = Math.round(this.h * dpr);
    }
    this._flakes = null;
    this._glow.clear();
    if (this.view.auto) this.fit(false);
    this.staticDirty = true;
    this.app.requestFrame();
  }

  extent() {
    const d = this.doc;
    let R = d.star.radius * 4;
    for (const p of d.planets) R = Math.max(R, p.a * (1 + p.e) + p.radius);
    for (const s of d.strings) R = Math.max(R, Math.hypot(s.x1, s.y1), Math.hypot(s.x2, s.y2));
    return R;
  }

  fit(redraw = true) {
    if (!this.doc) return;
    const R = this.extent();
    this.view.ox = 0; this.view.oy = 0;
    this.view.k = Math.min(this.w, this.h) / (2 * R * 1.07);
    this.view.auto = true;
    if (redraw) { this.staticDirty = true; this.app.requestFrame(); }
  }

  sx(x) { return this.w / 2 + (x - this.view.ox) * this.view.k; }
  sy(y) { return this.h / 2 - (y - this.view.oy) * this.view.k; }
  wx(px) { return (px - this.w / 2) / this.view.k + this.view.ox; }
  wy(py) { return -(py - this.h / 2) / this.view.k + this.view.oy; }

  // ------------------------------------------------------------ plucks
  queuePluck(ev, string, planet, rate) {
    this.pending.push({ u: ev.u, string, planet, beta: ev.s, rate });
  }

  _activatePlucks(u) {
    if (!this.pending.length) return;
    this.pending.sort((a, b) => a.u - b.u);
    let i = 0;
    while (i < this.pending.length && this.pending[i].u <= u) {
      const p = this.pending[i++];
      const s = p.string;
      if (!this.doc.strings.includes(s)) continue;
      const amps = displacementModes(s, p.beta, 1, 8);
      const decay = pluckModes(s, { beta: p.beta, mobility: this.doc.sound.mobility, maxModes: 8 }).decay;
      // a new pluck replaces the old vibration of the same string
      this.plucks = this.plucks.filter((q) => q.string !== s);
      const depthScale = (p.planet.depth || 2e-3) / 2e-3;
      // the release moment in wall-clock time (the clock may be paused afterwards)
      const t0 = performance.now() / 1000 - Math.max(0, (u - p.u) / p.rate);
      this.plucks.push({ string: s, t0, amps, decay, color: partColor(p.planet.part || 0), gain: depthScale });
    }
    this.pending.splice(0, i);
    if (this.pending.length > 600) this.pending.splice(0, this.pending.length - 600);
  }

  clearPlucks() { this.plucks = []; this.pending = []; }

  get animating() { return this.plucks.length > 0 || !!this.drag; }

  // ------------------------------------------------------------ drawing
  draw(u) {
    if (!this.doc) return;
    const ctx = this.ctx;
    if (this.staticDirty) this._drawStatic();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.static, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.dyn.stateAt(u, this.state);
    this.u = u;
    const festive = this.options.festive;
    // snow falls while the music plays; it never keeps the page busy when paused
    const now = performance.now() / 1000;
    if (festive && this.app.transport.playing && !this.options.reducedMotion && this._lastFrame !== null) this.snowT += Math.min(0.1, now - this._lastFrame);
    this._lastFrame = now;
    if (festive) this._drawSnow(ctx);
    if (this.doc.dynamics.mode !== 'kepler') this._drawOsculating(ctx, u);
    this._activatePlucks(u);
    this._drawVibrations(ctx, u);
    this._drawSelection(ctx, u);
    if (festive) this._drawChristmasStar(ctx, this.state.star[0], this.state.star[1]);
    else if (this.doc.dynamics.mode === 'nbody') this._drawStar(ctx, this.state.star[0], this.state.star[1]);
    this._drawPlanets(ctx, u);
    this._drawDrag(ctx);
  }

  _drawStatic() {
    const ctx = this.sctx;
    const d = this.doc;
    const T = this.theme;
    const festive = this.options.festive;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.static.width, this.static.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.lineCap = 'round';
    if (festive) this._drawSky(ctx);
    if (d.dynamics.mode === 'kepler') {
      const seen = new Set();
      ctx.strokeStyle = T.orbit;
      ctx.lineWidth = festive ? 1.6 : 1;
      if (festive) ctx.setLineDash([0.1, 5]); // a string of gold beads
      for (const p of d.planets) {
        const key = `${p.a.toPrecision(9)}|${p.e.toPrecision(6)}|${(p.e ? p.w : 0).toFixed(6)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        this._orbitPath(ctx, p, 0, 0);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    d.strings.forEach((s, i) => this._drawString(ctx, s, null, i));
    if (this.options.labels) this._drawLabels(ctx);
    if (!festive && d.dynamics.mode !== 'nbody') this._drawStar(ctx, 0, 0);
    this.staticDirty = false;
  }

  // ------------------------------------------------------------ decorations
  _drawSky(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, this.h);
    g.addColorStop(0, FESTIVE.skyTop);
    g.addColorStop(1, FESTIVE.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
    // distant stars, fixed to the frame
    const r = rng(20261225);
    const n = Math.round(Math.min(160, this.w * this.h / 5200));
    for (let i = 0; i < n; i++) {
      const x = r() * this.w, y = r() * this.h, a = 0.18 + 0.5 * r() * r(), s = r() < 0.1 ? 1.3 : 0.8;
      ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      ctx.fillRect(x, y, s, s);
    }
    // holly in the upper corners when the instrument leaves room for it
    const cx = this.sx(0), cy = this.sy(0), R = this.extent() * this.view.k;
    const size = Math.min(64, Math.max(this.w, this.h) * 0.07);
    for (const side of [-1, 1]) {
      const x = side < 0 ? 14 + size * 0.55 : this.w - 14 - size * 0.55, y = 12 + size * 0.45;
      if (size >= 30 && Math.hypot(x - cx, y - cy) > R + size * 1.1) this._holly(ctx, x, y, size, side);
    }
  }

  _holly(ctx, x, y, s, side) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(-side * s / 60, s / 60);
    const leaf = (angle, len, wid) => {
      ctx.save();
      ctx.rotate(angle);
      const pts = [[0.2, 0.5], [0.45, 0.58], [0.72, 0.45]];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      let px = 0, py = 0;
      for (const [fx, fy] of [...pts, [1, 0]]) { const X = fx * len, Y = -fy * wid / 2 * 2; ctx.quadraticCurveTo((px + X) / 2, (py + Y) / 2 * 0.35, X, Y); px = X; py = Y; }
      for (const [fx, fy] of [...pts].reverse().concat([[0, 0]])) { const X = fx * len, Y = fy * wid / 2 * 2; ctx.quadraticCurveTo((px + X) / 2, (py + Y) / 2 * 0.35, X, Y); px = X; py = Y; }
      ctx.closePath();
      const g = ctx.createLinearGradient(0, -wid, len * 0.4, wid);
      g.addColorStop(0, '#3f9e57');
      g.addColorStop(1, '#16592b');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(214, 240, 200, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(len * 0.06, 0); ctx.lineTo(len * 0.9, 0); ctx.stroke();
      ctx.restore();
    };
    leaf(0.32, 46, 15);
    leaf(1.25, 42, 14);
    leaf(-0.5, 38, 13);
    for (const [bx, by] of [[-2, -3], [6, 4], [-5, 7]]) {
      const g = ctx.createRadialGradient(bx - 1.6, by - 1.8, 0.5, bx, by, 6);
      g.addColorStop(0, '#ff9b8f');
      g.addColorStop(0.45, '#e0262e');
      g.addColorStop(1, '#8e1018');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(bx, by, 5.6, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  _ensureFlakes() {
    const n = Math.round(Math.min(220, Math.max(50, this.w * this.h / 6500)));
    if (this._flakes && this._flakes.n === n) return this._flakes;
    const r = rng(1225);
    const f = { n, x: new Float32Array(n), y: new Float32Array(n), r: new Float32Array(n), v: new Float32Array(n), amp: new Float32Array(n), om: new Float32Array(n), ph: new Float32Array(n), layer: new Uint8Array(n) };
    for (let i = 0; i < n; i++) {
      const depth = r();                       // 0 far .. 1 near
      f.x[i] = r(); f.y[i] = r();
      f.r[i] = 0.7 + 1.7 * depth;
      f.v[i] = 9 + 26 * depth;                 // px s⁻¹: nearer flakes fall faster
      f.amp[i] = 3 + 10 * r();
      f.om[i] = 0.4 + 0.9 * r();
      f.ph[i] = TAU * r();
      f.layer[i] = depth < 0.4 ? 0 : depth < 0.8 ? 1 : 2;
    }
    return (this._flakes = f);
  }

  _drawSnow(ctx) {
    const f = this._ensureFlakes();
    const T = this.snowT, W = this.w, H = this.h + 8;
    const alpha = [0.38, 0.62, 0.85];
    for (let L = 0; L < 3; L++) {
      ctx.beginPath();
      for (let i = 0; i < f.n; i++) {
        if (f.layer[i] !== L) continue;
        const y = ((f.y[i] * H + f.v[i] * T) % H) - 4;
        const x = ((f.x[i] * W + f.amp[i] * Math.sin(f.om[i] * T + f.ph[i])) % W + W) % W;
        ctx.moveTo(x + f.r[i], y);
        ctx.arc(x, y, f.r[i], 0, TAU);
      }
      ctx.fillStyle = `rgba(255,255,255,${alpha[L]})`;
      ctx.fill();
    }
  }

  _drawChristmasStar(ctx, x, y) {
    const R = Math.max(6, this.doc.star.radius * this.view.k);
    const X = this.sx(x), Y = this.sy(y);
    const rot = this.options.reducedMotion ? 0 : this.snowT * 0.05;
    const halo = ctx.createRadialGradient(X, Y, 0, X, Y, R * 4.5);
    halo.addColorStop(0, 'rgba(255, 222, 140, 0.5)');
    halo.addColorStop(0.35, 'rgba(255, 210, 120, 0.16)');
    halo.addColorStop(1, 'rgba(255, 210, 120, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(X, Y, R * 4.5, 0, TAU); ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = rot + (i * Math.PI) / 8 - Math.PI / 2;
      const r = i % 2 ? R * 0.42 : i % 4 === 0 ? R * 2.4 : R * 1.45;
      const px = X + r * Math.cos(a), py = Y + r * Math.sin(a);
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(X, Y, 0, X, Y, R * 2.4);
    g.addColorStop(0, '#fffbe8');
    g.addColorStop(0.35, '#ffd863');
    g.addColorStop(1, '#d98f17');
    ctx.fillStyle = g;
    ctx.fill();
  }

  _glowSprite(color) {
    let c = this._glow.get(color);
    if (c) return c;
    const S = Math.round(48 * this.dpr);
    c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.12, mix(color, '#ffffff', 0.55));
    grad.addColorStop(0.3, withAlpha(color, 0.55));
    grad.addColorStop(1, withAlpha(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    this._glow.set(color, c);
    return c;
  }

  _bulbs(s, i, x1, y1, x2, y2) {
    const L = Math.hypot(x2 - x1, y2 - y1);
    const n = Math.max(1, Math.min(16, Math.floor(L / BULB_GAP)));
    const out = [];
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      out.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, FESTIVE.bulbs[(i * 2 + k) % FESTIVE.bulbs.length]]);
    }
    return out;
  }

  _orbitPath(ctx, o, cx, cy) {
    const N = Math.max(96, Math.min(360, Math.round(o.a * this.view.k * 0.8)));
    const q = [0, 0];
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      positionFromE(o, (i / N) * TAU, q);
      const X = this.sx(q[0] + cx), Y = this.sy(q[1] + cy);
      if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.closePath();
  }

  _stringWidth(s) {
    const dOut = stringProps(s).dOuter * 1000; // mm
    return Math.max(0.9, Math.min(2.8, 0.75 + 0.75 * dOut));
  }

  _drawString(ctx, s, color, index = 0) {
    const x1 = this.sx(s.x1), y1 = this.sy(s.y1), x2 = this.sx(s.x2), y2 = this.sy(s.y2);
    ctx.strokeStyle = color || this._wire(s.note);
    ctx.lineWidth = this.options.festive ? Math.max(0.8, this._stringWidth(s) * 0.75) : this._stringWidth(s);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    if (this.options.festive) {
      // fairy lights, softly lit; a pluck makes them flare
      ctx.globalCompositeOperation = 'lighter';
      for (const [x, y, c] of this._bulbs(s, index, x1, y1, x2, y2)) {
        ctx.globalAlpha = 0.32;
        ctx.drawImage(this._glowSprite(c), x - 6, y - 6, 12, 12);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      for (const [x, y, c] of this._bulbs(s, index, x1, y1, x2, y2)) {
        ctx.fillStyle = mix(c, '#ffffff', 0.15);
        ctx.beginPath(); ctx.arc(x, y, 1.7, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = FESTIVE.peg;
      for (const [x, y] of [[x1, y1], [x2, y2]]) { ctx.beginPath(); ctx.arc(x, y, 2.1, 0, TAU); ctx.fill(); }
      return;
    }
    // anchor pegs
    ctx.fillStyle = '#fff';
    ctx.lineWidth = 1;
    for (const [x, y] of [[x1, y1], [x2, y2]]) {
      ctx.beginPath(); ctx.arc(x, y, 1.9, 0, TAU); ctx.fill(); ctx.stroke();
    }
  }

  _drawLabels(ctx) {
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillStyle = this.theme.label;
    ctx.textBaseline = 'middle';
    const fifths = this.app.keyFifths();
    for (const s of this.doc.strings) {
      if (s.note === null || s.note === undefined) continue;
      const [ex, ey] = Math.hypot(s.x2, s.y2) > Math.hypot(s.x1, s.y1) ? [s.x2, s.y2] : [s.x1, s.y1];
      const r = Math.hypot(ex, ey) || 1;
      const X = this.sx(ex + (ex / r) * 9 / this.view.k), Y = this.sy(ey + (ey / r) * 9 / this.view.k);
      ctx.textAlign = ex >= 0 ? 'left' : 'right';
      ctx.fillText(noteName(s.note, fifths), X, Y);
    }
  }

  _drawStar(ctx, x, y) {
    const R = Math.max(5, this.doc.star.radius * this.view.k);
    const X = this.sx(x), Y = this.sy(y);
    // limb darkening (I(mu) ~ 0.4 + 0.6 mu), shown as a radial shade
    const g = ctx.createRadialGradient(X, Y, 0, X, Y, R);
    g.addColorStop(0, STAR_CORE);
    g.addColorStop(0.75, '#e0a63a');
    g.addColorStop(1, STAR_LIMB);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(X, Y, R, 0, TAU); ctx.fill();
  }

  _drawOsculating(ctx, u) {
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = this.theme.orbit;
    ctx.lineWidth = 1;
    this.doc.planets.forEach((p, i) => {
      if (!this.state.planets[i]?.alive) return;
      const el = this.dyn.osculatingAt(u, i);
      if (!el || el.e >= 0.98) return;
      this._orbitPath(ctx, el, el.cx || 0, el.cy || 0);
      ctx.stroke();
    });
    ctx.restore();
  }

  _drawVibrations(ctx, u) {
    const keep = [];
    for (const pk of this.plucks) {
      const t = performance.now() / 1000 - pk.t0; // real seconds since release
      const s = pk.string;
      let peak = 0;
      const env = new Float64Array(pk.amps.length);
      for (let n = 0; n < pk.amps.length; n++) { env[n] = Math.abs(pk.amps[n]) * Math.exp(-pk.decay[n] * Math.max(0, t)); peak += env[n]; }
      const norm = pk.amps.reduce((a, b) => a + Math.abs(b), 0) || 1;
      const level = peak / norm;
      if (t > 8 || level < 0.03) continue;
      keep.push(pk);
      const x1 = this.sx(s.x1), y1 = this.sy(s.y1), x2 = this.sx(s.x2), y2 = this.sy(s.y2);
      const L = Math.hypot(x2 - x1, y2 - y1);
      const nx = -(y2 - y1) / L, ny = (x2 - x1) / L;
      const scale = this.options.reducedMotion ? 0 : (VIS_GAIN * Math.min(1.4, pk.gain) * Math.min(1, L / 60)) / norm;
      const M = 28;
      if (scale > 0) {
        ctx.beginPath();
        for (let i = 0; i <= M; i++) {
          const x = i / M;
          let a = 0;
          for (let n = 0; n < env.length; n++) a += env[n] * Math.abs(Math.sin((n + 1) * Math.PI * x));
          const X = x1 + (x2 - x1) * x + nx * a * scale, Y = y1 + (y2 - y1) * x + ny * a * scale;
          if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
        }
        for (let i = M; i >= 0; i--) {
          const x = i / M;
          let a = 0;
          for (let n = 0; n < env.length; n++) a += env[n] * Math.abs(Math.sin((n + 1) * Math.PI * x));
          ctx.lineTo(x1 + (x2 - x1) * x - nx * a * scale, y1 + (y2 - y1) * x - ny * a * scale);
        }
        ctx.closePath();
        const tint = this.options.festive ? mix(pk.color, '#ffffff', 0.45) : pk.color;
        ctx.fillStyle = withAlpha(tint, (this.options.festive ? 0.32 : 0.28) * Math.min(1, level * 1.3));
        ctx.fill();
      }
      const line = this.options.festive ? mix(pk.color, '#ffffff', 0.5) : pk.color;
      ctx.strokeStyle = withAlpha(line, Math.min(1, 0.35 + level));
      ctx.lineWidth = this._stringWidth(s) + 0.6 * level;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (this.options.festive) {
        const idx = this.doc.strings.indexOf(s);
        const glow = Math.min(1, level * 1.5);
        const rad = 7 + 7 * glow;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = glow;
        for (const [x, y, c] of this._bulbs(s, idx, x1, y1, x2, y2)) ctx.drawImage(this._glowSprite(c), x - rad, y - rad, 2 * rad, 2 * rad);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    this.plucks = keep;
  }

  _drawPlanets(ctx, u) {
    const d = this.doc;
    d.planets.forEach((p, i) => {
      const st = this.state.planets[i];
      if (!st || !st.alive) return;
      const col = partColor(p.part || 0);
      if (this.options.trails && !this.options.reducedMotion) {
        // trail of fixed duration: its length shows the orbital speed (Kepler's second law)
        const steps = 18;
        let px = this.sx(st.x), py = this.sy(st.y);
        const q = [0, 0];
        ctx.lineWidth = Math.max(1.5, Math.min(3, p.radius * this.view.k * 0.7));
        for (let k = 1; k <= steps; k++) {
          const uu = u - (TRAIL_TIME * k) / steps;
          if (!this.dyn.pastPosition(i, uu, q)) break;
          const X = this.sx(q[0]), Y = this.sy(q[1]);
          ctx.strokeStyle = withAlpha(col, 0.4 * (1 - k / steps));
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(X, Y); ctx.stroke();
          px = X; py = Y;
        }
      }
      const R = Math.max(3.5, p.radius * this.view.k);
      const X = this.sx(st.x), Y = this.sy(st.y);
      if (this.options.festive) { this._bauble(ctx, X, Y, Math.max(6, R), col); return; }
      ctx.fillStyle = col;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.25;
      ctx.beginPath(); ctx.arc(X, Y, R, 0, TAU); ctx.fill(); ctx.stroke();
    });
  }

  // A glass bauble in the planet's part colour, hanging from a gold cap.
  _bauble(ctx, X, Y, r, col) {
    ctx.fillStyle = FESTIVE.gold;
    ctx.fillRect(X - r * 0.34, Y - r * 1.2, r * 0.68, r * 0.34);
    ctx.strokeStyle = FESTIVE.gold;
    ctx.lineWidth = Math.max(0.8, r * 0.14);
    ctx.beginPath(); ctx.arc(X, Y - r * 1.36, r * 0.2, 0, TAU); ctx.stroke();
    const g = ctx.createRadialGradient(X - r * 0.38, Y - r * 0.42, r * 0.05, X, Y, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.28, mix(col, '#ffffff', 0.35));
    g.addColorStop(1, mix(col, '#000000', 0.35));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(X, Y, r, 0, TAU); ctx.fill();
  }

  _find(sel) {
    if (!sel || !this.doc) return null;
    const list = sel.type === 'planet' ? this.doc.planets : this.doc.strings;
    return list.find((o) => o.id === sel.id) || null;
  }

  _drawSelection(ctx) {
    const obj = this._find(this.selection);
    const hov = this._find(this.hover);
    if (hov && hov !== obj) this._outline(ctx, this.hover.type, hov, false);
    if (!obj) return;
    this._outline(ctx, this.selection.type, obj, true);
  }

  _outline(ctx, type, obj, selected) {
    const ink = this.theme.ink;
    if (type === 'string') {
      const x1 = this.sx(obj.x1), y1 = this.sy(obj.y1), x2 = this.sx(obj.x2), y2 = this.sy(obj.y2);
      ctx.strokeStyle = selected ? ink : withAlpha(ink, 0.45);
      ctx.lineWidth = this._stringWidth(obj) + (selected ? 2.2 : 1.4);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      const w = this._wire(obj.note);
      ctx.strokeStyle = w === this.theme.wire ? (this.options.festive ? FESTIVE.skyTop : '#fff') : w;
      ctx.lineWidth = Math.max(0.8, this._stringWidth(obj) - 0.4);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (selected) for (const [x, y] of [[x1, y1], [x2, y2]]) this._handle(ctx, x, y);
    } else {
      if (this.doc.dynamics.mode === 'kepler') {
        ctx.setLineDash([]);
        ctx.strokeStyle = selected ? ink : withAlpha(ink, 0.4);
        ctx.lineWidth = selected ? 1.6 : 1.2;
        this._orbitPath(ctx, obj, 0, 0);
        ctx.stroke();
        if (selected) {
          const ph = this._periHandle(obj);
          ctx.strokeStyle = withAlpha(ink, 0.35);
          ctx.setLineDash([2, 3]);
          ctx.beginPath(); ctx.moveTo(this.sx(0), this.sy(0)); ctx.lineTo(this.sx(ph[0]), this.sy(ph[1])); ctx.stroke();
          ctx.setLineDash([]);
          this._handle(ctx, this.sx(ph[0]), this.sy(ph[1]));
        }
      }
      const i = this.doc.planets.indexOf(obj);
      const st = this.state.planets[i];
      if (st && st.alive) {
        const R = Math.max(this.options.festive ? 6 : 3.5, obj.radius * this.view.k) + 4;
        ctx.strokeStyle = selected ? ink : withAlpha(ink, 0.5);
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(this.sx(st.x), this.sy(st.y), R, 0, TAU); ctx.stroke();
      }
    }
  }

  _handle(ctx, x, y) {
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.fillRect(x - 4.5, y - 4.5, 9, 9);
    ctx.strokeRect(x - 4.5, y - 4.5, 9, 9);
  }

  _periHandle(p) {
    const r = p.a * (1 - p.e);
    return [r * Math.cos(p.w), r * Math.sin(p.w)];
  }

  _drawDrag(ctx) {
    const dr = this.drag;
    if (!dr) return;
    if (dr.kind === 'new-string') {
      const s = dr.preview;
      ctx.strokeStyle = s ? this._wire(s.note) : this.theme.label;
      ctx.lineWidth = s ? this._stringWidth(s) : 1;
      ctx.setLineDash(s ? [] : [4, 4]);
      ctx.beginPath(); ctx.moveTo(dr.x0, dr.y0); ctx.lineTo(dr.x, dr.y); ctx.stroke();
      ctx.setLineDash([]);
      if (s) this._tag(ctx, dr.x, dr.y, `${noteName(s.note, this.app.keyFifths())} · ${(Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * 100).toFixed(1)} cm`);
    } else if (dr.kind === 'new-planet') {
      ctx.fillStyle = withAlpha(partColor(dr.part || 0), 0.85);
      ctx.beginPath(); ctx.arc(dr.x0, dr.y0, 5, 0, TAU); ctx.fill();
      if (dr.orbit) {
        ctx.strokeStyle = withAlpha(this.theme.ink, 0.6);
        ctx.setLineDash([4, 4]);
        this._orbitPath(ctx, dr.orbit, 0, 0); ctx.stroke();
        ctx.setLineDash([]);
        if (dr.moved) {
          ctx.strokeStyle = this.theme.ink; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(dr.x0, dr.y0); ctx.lineTo(dr.x, dr.y); ctx.stroke();
        }
        this._tag(ctx, dr.x, dr.y, this.app.describePeriod(dr.orbit));
      }
    } else if (dr.kind === 'planet' || dr.kind === 'peri') {
      const p = this._find(this.selection);
      if (p) this._tag(ctx, dr.x, dr.y, this.app.describePeriod(p) + (p.e > 0.005 ? ` · e = ${p.e.toFixed(2)}` : ''));
    } else if (dr.kind === 'end') {
      const s = this._find(this.selection);
      if (s) this._tag(ctx, dr.x, dr.y, `${noteName(s.note, this.app.keyFifths())} · ${(stringProps(s).l * 100).toFixed(1)} cm`);
    }
  }

  _tag(ctx, x, y, text) {
    ctx.font = '13px system-ui, -apple-system, "Segoe UI", sans-serif';
    const w = ctx.measureText(text).width + 12;
    let X = x + 14, Y = y - 26;
    if (X + w > this.w - 4) X = x - w - 14;
    if (Y < 4) Y = y + 14;
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.strokeStyle = '#bbb';
    ctx.lineWidth = 1;
    ctx.fillRect(X, Y, w, 22); ctx.strokeRect(X + 0.5, Y + 0.5, w - 1, 21);
    ctx.fillStyle = INK;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, X + 6, Y + 11);
  }

  // ------------------------------------------------------------ hit testing
  hitTest(px, py) {
    const d = this.doc;
    const sel = this._find(this.selection);
    if (sel && this.selection.type === 'string') {
      for (const [k, x, y] of [[1, sel.x1, sel.y1], [2, sel.x2, sel.y2]]) {
        if (Math.hypot(this.sx(x) - px, this.sy(y) - py) < HIT + 3) return { type: 'end', obj: sel, end: k };
      }
    }
    if (sel && this.selection.type === 'planet' && d.dynamics.mode === 'kepler') {
      const h = this._periHandle(sel);
      if (Math.hypot(this.sx(h[0]) - px, this.sy(h[1]) - py) < HIT + 3) return { type: 'peri', obj: sel };
    }
    let best = null, bd = Infinity;
    d.planets.forEach((p, i) => {
      const st = this.state.planets[i];
      if (!st || !st.alive) return;
      const dist = Math.hypot(this.sx(st.x) - px, this.sy(st.y) - py) - Math.max(3.5, p.radius * this.view.k);
      if (dist < HIT && dist < bd) { bd = dist; best = { type: 'planet', obj: p }; }
    });
    if (best) return best;
    for (const s of d.strings) {
      const dist = pointSegmentDistance(px, py, this.sx(s.x1), this.sy(s.y1), this.sx(s.x2), this.sy(s.y2));
      if (dist < HIT * 0.8 && dist < bd) { bd = dist; best = { type: 'string', obj: s }; }
    }
    return best;
  }

  // ------------------------------------------------------------ interaction
  setTool(tool) {
    this.tool = tool;
    this.canvas.dataset.tool = tool;
    this.drag = null;
    this.app.requestFrame();
  }

  select(sel) {
    this.selection = sel;
    this.app.onSelection(sel ? this._find(sel) : null, sel ? sel.type : null);
    this.app.requestFrame();
  }

  _bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this._down(e));
    c.addEventListener('pointermove', (e) => this._move(e));
    c.addEventListener('pointerup', (e) => this._up(e));
    c.addEventListener('pointercancel', (e) => this._up(e, true));
    c.addEventListener('pointerleave', () => { if (!this.drag) { this.hover = null; this.app.hoverInfo(null); this.app.requestFrame(); } });
    c.addEventListener('wheel', (e) => this._wheel(e), { passive: false });
    c.addEventListener('dblclick', (e) => {
      const r = c.getBoundingClientRect();
      if (!this.hitTest(e.clientX - r.left, e.clientY - r.top)) this.fit();
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  _wheel(e) {
    e.preventDefault();
    const [px, py] = this._pos(e);
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
    this._zoomAt(px, py, factor);
  }

  _zoomAt(px, py, factor) {
    const wx = this.wx(px), wy = this.wy(py);
    const fitK = Math.min(this.w, this.h) / (2 * this.extent() * 1.07);
    this.view.k = Math.min(fitK * 40, Math.max(fitK * 0.4, this.view.k * factor));
    this.view.ox = wx - (px - this.w / 2) / this.view.k;
    this.view.oy = wy + (py - this.h / 2) / this.view.k;
    this.view.auto = false;
    this.staticDirty = true;
    this.app.requestFrame();
  }

  _down(e) {
    if (e.button === 2) return;
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const [px, py] = this._pos(e);
    this.pointers.set(e.pointerId, { x: px, y: py });
    if (this.pointers.size === 2) {
      // pinch zoom: cancel any single-pointer gesture
      this.drag = { kind: 'pinch', dist: this._pinchDist(), cx: this._pinchCenter() };
      return;
    }
    const hit = this.hitTest(px, py);
    const W = [this.wx(px), this.wy(py)];
    if (this.tool === 'string' && !(hit && hit.type === 'end')) {
      this.drag = { kind: 'new-string', x0: px, y0: py, x: px, y: py, w0: W };
      return;
    }
    if (this.tool === 'planet' && !hit) {
      this.drag = { kind: 'new-planet', x0: px, y0: py, x: px, y: py, w0: W, part: this.app.activePart() };
      this._updateNewPlanet();
      return;
    }
    if (hit) {
      if (hit.type === 'end' || hit.type === 'peri') {
        this.drag = { kind: hit.type, end: hit.end, x0: px, y0: py, x: px, y: py, started: false };
        return;
      }
      this.select({ type: hit.type, id: hit.obj.id });
      if (hit.type === 'string') this.app.audition(hit.obj);
      this.drag = { kind: hit.type, x0: px, y0: py, x: px, y: py, w0: W, started: false, orig: { ...hit.obj } };
      return;
    }
    // empty space: deselect and pan
    if (this.selection) this.select(null);
    this.drag = { kind: 'pan', x0: px, y0: py, x: px, y: py, ox: this.view.ox, oy: this.view.oy };
  }

  _pinchDist() { const [a, b] = [...this.pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); }
  _pinchCenter() { const [a, b] = [...this.pointers.values()]; return [(a.x + b.x) / 2, (a.y + b.y) / 2]; }

  _move(e) {
    const [px, py] = this._pos(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: px, y: py });
    const dr = this.drag;
    if (!dr) {
      const hit = this.hitTest(px, py);
      const h = hit && (hit.type === 'planet' || hit.type === 'string') ? { type: hit.type, id: hit.obj.id } : null;
      if ((h?.id) !== (this.hover?.id)) { this.hover = h; this.app.requestFrame(); }
      this.canvas.style.cursor = hit ? (hit.type === 'end' || hit.type === 'peri' ? 'move' : 'pointer') : this.tool === 'select' ? 'grab' : 'crosshair';
      this.app.hoverInfo(hit && (hit.type === 'planet' || hit.type === 'string') ? hit : null, px, py);
      return;
    }
    if (dr.kind === 'pinch') {
      if (this.pointers.size < 2) return;
      const dist = this._pinchDist();
      const [cx, cy] = this._pinchCenter();
      this._zoomAt(cx, cy, dist / dr.dist);
      dr.dist = dist;
      return;
    }
    dr.x = px; dr.y = py;
    const moved = Math.hypot(px - dr.x0, py - dr.y0) > 4;
    if (dr.kind === 'pan') {
      if (!moved && !dr.started) return;
      dr.started = true;
      this.view.ox = dr.ox - (px - dr.x0) / this.view.k;
      this.view.oy = dr.oy + (py - dr.y0) / this.view.k;
      this.view.auto = false;
      this.staticDirty = true;
      this.canvas.style.cursor = 'grabbing';
    } else if (dr.kind === 'new-string') {
      this._updateNewString();
    } else if (dr.kind === 'new-planet') {
      dr.moved = dr.moved || moved;
      this._updateNewPlanet();
    } else if (dr.kind === 'string' || dr.kind === 'planet' || dr.kind === 'end' || dr.kind === 'peri') {
      if (!dr.started) {
        if (!moved) return;
        dr.started = true;
        this.app.beginEdit();
      }
      const W = [this.wx(px), this.wy(py)];
      const obj = this._find(this.selection);
      if (!obj) return;
      if (dr.kind === 'string') this.app.edit.moveString(obj, dr.orig, W[0] - dr.w0[0], W[1] - dr.w0[1]);
      else if (dr.kind === 'end') this.app.edit.moveStringEnd(obj, dr.end, W[0], W[1]);
      else if (dr.kind === 'planet') this.app.edit.movePlanet(obj, W[0], W[1], this.u);
      else if (dr.kind === 'peri') this.app.edit.setPeriapsis(obj, W[0], W[1], this.u);
    }
    this.app.requestFrame();
  }

  _up(e, cancel = false) {
    this.pointers.delete(e.pointerId);
    const dr = this.drag;
    if (!dr) return;
    if (dr.kind === 'pinch') { if (this.pointers.size === 0) this.drag = null; return; }
    this.drag = null;
    if (cancel) { this.app.requestFrame(); return; }
    if (dr.kind === 'new-string' && dr.preview) this.app.edit.addString(dr.preview);
    else if (dr.kind === 'new-planet' && dr.orbit) this.app.edit.addPlanet(dr.orbit, dr.part);
    else if ((dr.kind === 'string' || dr.kind === 'planet' || dr.kind === 'end' || dr.kind === 'peri') && dr.started) this.app.endEdit();
    else if (dr.kind === 'pan') this.canvas.style.cursor = 'grab';
    this.app.requestFrame();
  }

  _updateNewString() {
    const dr = this.drag;
    const A = dr.w0, B = [this.wx(dr.x), this.wy(dr.y)];
    const l = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (l * this.view.k < 12 || l < 0.02) { dr.preview = null; return; }
    dr.preview = this.app.edit.designNewString(A, B);
  }

  _updateNewPlanet() {
    const dr = this.drag;
    dr.orbit = this.app.edit.designNewPlanet(dr.w0, dr.moved ? [this.wx(dr.x) - dr.w0[0], this.wy(dr.y) - dr.w0[1]] : null, this.u);
  }

  // keyboard nudges and cycling
  cycle(dir) {
    const items = [...this.doc.planets.map((p) => ({ type: 'planet', id: p.id })), ...this.doc.strings.map((s) => ({ type: 'string', id: s.id }))];
    if (!items.length) return;
    let i = this.selection ? items.findIndex((x) => x.id === this.selection.id) : -1;
    i = (i + dir + items.length) % items.length;
    this.select(items[i]);
  }
}

export { semiMajorForPeriod, stateAt, elementsFromState, naturalFrequency, maxLengthForFrequency, designString, frequency, inScale, retuneString, beatSeconds };
