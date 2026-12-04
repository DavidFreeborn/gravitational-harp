// Piano-roll score editor. Time runs left to right, pitch bottom to top.
// A sticky canvas draws only the visible window of a large scrolling area.

import { TPQ, ticksPerBar, beatTicks } from '../music/score.js';
import { noteName, inScale } from '../music/pitch.js';
import { partColor, withAlpha, tint, INK, MUTED } from './colors.js';

const KEY_W = 50, HEAD_H = 24;
const LOW = 24, HIGH = 108; // C1 .. C8

export class ScoreView {
  constructor(scroller, canvas, spacer, app) {
    this.scroller = scroller;
    this.canvas = canvas;
    this.spacer = spacer;
    this.ctx = canvas.getContext('2d');
    this.app = app;
    this.pxPerBeat = 44;
    this.grid = TPQ / 2;
    this.selected = new Set();
    this.drag = null;
    this.playTick = null;
    this.rowH = matchMedia('(pointer: coarse)').matches ? 18 : 13;
    scroller.addEventListener('scroll', () => this.app.requestFrame());
    canvas.addEventListener('pointerdown', (e) => this._down(e));
    canvas.addEventListener('pointermove', (e) => this._move(e));
    canvas.addEventListener('pointerup', (e) => this._up(e));
    canvas.addEventListener('pointercancel', () => { this.drag = null; });
    canvas.addEventListener('dblclick', (e) => this._dbl(e));
    canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); this._erase(e); });
  }

  get score() { return this.app.doc.score; }
  get pxPerTick() { return this.pxPerBeat / TPQ; }

  setScore() {
    this.selected.clear();
    this.layout(true);
  }

  layout(center = false) {
    const sc = this.score;
    if (!sc) return;
    const W = this.scroller.clientWidth, H = this.scroller.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.dpr = dpr; this.w = W; this.h = H;
    this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(H * dpr);
    this.canvas.style.width = W + 'px'; this.canvas.style.height = H + 'px';
    const contentW = KEY_W + sc.length * this.pxPerTick + 40;
    const contentH = HEAD_H + (HIGH - LOW + 1) * this.rowH;
    this.spacer.style.width = Math.max(1, contentW) + 'px';
    this.spacer.style.height = Math.max(0, contentH - H) + 'px';
    if (center) {
      let lo = 127, hi = 0;
      for (const p of sc.parts) for (const n of p.notes) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); }
      if (lo > hi) { lo = 55; hi = 79; }
      const mid = (lo + hi) / 2;
      this.scroller.scrollTop = Math.max(0, this.yOf(mid) - H / 2);
      this.scroller.scrollLeft = 0;
    }
    this.app.requestFrame();
  }

  yOf(p) { return HEAD_H + (HIGH - p) * this.rowH; }      // content coordinates
  xOf(t) { return KEY_W + t * this.pxPerTick; }
  pitchAt(cy) { return HIGH - Math.floor((cy - HEAD_H) / this.rowH); }
  tickAt(cx) { return (cx - KEY_W) / this.pxPerTick; }

  draw() {
    const sc = this.score;
    if (!sc) return;
    const ctx = this.ctx;
    const sl = this.scroller.scrollLeft, st = this.scroller.scrollTop;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.save();
    ctx.translate(-sl, -st);
    const tonic = sc.key.tonic, mode = sc.key.mode;
    const fifths = this.app.keyFifths();
    const pLo = Math.max(LOW, this.pitchAt(st + this.h) - 1), pHi = Math.min(HIGH, this.pitchAt(st + HEAD_H) + 1);
    const x0 = KEY_W, x1 = this.xOf(sc.length);
    // rows: notes outside the key are shaded, like the black keys of a keyboard
    for (let p = pLo; p <= pHi; p++) {
      const y = this.yOf(p);
      ctx.fillStyle = inScale(p, tonic, mode) ? '#ffffff' : '#f2f2f2';
      ctx.fillRect(x0, y, x1 - x0, this.rowH);
      if (((p % 12) + 12) % 12 === 0) { ctx.fillStyle = '#d9d9d9'; ctx.fillRect(x0, y + this.rowH - 1, x1 - x0, 1); }
    }
    // beats and bars
    const bar = ticksPerBar(sc.meter), beat = beatTicks(sc.meter);
    const tVis0 = Math.max(0, this.tickAt(sl)), tVis1 = Math.min(sc.length, this.tickAt(sl + this.w));
    for (let t = Math.floor(tVis0 / this.grid) * this.grid; t <= tVis1; t += this.grid) {
      const x = Math.round(this.xOf(t)) + 0.5;
      ctx.strokeStyle = t % bar === 0 ? '#8a8a8a' : t % beat === 0 ? '#cfcfcf' : '#ececec';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, this.yOf(pHi)); ctx.lineTo(x, this.yOf(pLo) + this.rowH); ctx.stroke();
    }
    ctx.strokeStyle = '#8a8a8a';
    ctx.beginPath(); ctx.moveTo(Math.round(x1) + 0.5, this.yOf(pHi)); ctx.lineTo(Math.round(x1) + 0.5, this.yOf(pLo) + this.rowH); ctx.stroke();
    // notes. Inactive parts are drawn in an opaque tint, never by transparency, so
    // that overlapping notes cannot blend into colours that belong to no part.
    // Where several parts sound the same pitch at once, the row is shared in bands,
    // one per part (the active part takes the upper half).
    const active = this.app.activePart();
    const byPitch = new Map();
    sc.parts.forEach((part, pi) => {
      for (const n of part.notes) {
        if (n.p < pLo || n.p > pHi) continue;
        let a = byPitch.get(n.p); if (!a) byPitch.set(n.p, (a = []));
        a.push({ pi, n });
      }
    });
    const H = this.rowH - 2;
    for (const list of byPitch.values()) {
      for (const it of list) {
        const { pi, n } = it;
        const x = this.xOf(n.t), w = Math.max(3, n.d * this.pxPerTick - 1), y = this.yOf(n.p);
        if (x > sl + this.w || x + w < sl) continue;
        const parts = new Set([pi]);
        for (const o of list) if (o.pi !== pi && o.n.t < n.t + n.d && n.t < o.n.t + o.n.d) parts.add(o.pi);
        let top = 0, h = H;
        if (parts.size > 1) {
          const others = [...parts].filter((q) => q !== active).sort((a, b) => a - b);
          if (parts.has(active)) {
            if (pi === active) h = H / 2;
            else { const k = others.indexOf(pi); h = H / 2 / others.length; top = H / 2 + k * h; }
          } else { const k = others.indexOf(pi); h = H / others.length; top = k * h; }
        }
        const col = partColor(pi);
        ctx.fillStyle = pi === active ? col : tint(col, 0.38);
        ctx.fillRect(x + 0.5, y + 1 + top, w, h);
        if (this.selected.has(n)) { ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(x + 0.5, y + 1, w, H); }
      }
    }
    // playhead
    if (this.playTick !== null) {
      const x = this.xOf(this.playTick);
      ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, st + HEAD_H); ctx.lineTo(x, st + this.h); ctx.stroke();
    }
    ctx.restore();
    // fixed keyboard column
    ctx.save();
    ctx.translate(0, -st);
    ctx.fillStyle = '#fafafa'; ctx.fillRect(0, st, KEY_W, this.h);
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    for (let p = pLo; p <= pHi; p++) {
      const y = this.yOf(p);
      const black = [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
      ctx.fillStyle = black ? '#3a3a3a' : '#ffffff';
      ctx.fillRect(black ? 0 : 0, y, black ? KEY_W * 0.62 : KEY_W, this.rowH);
      ctx.strokeStyle = '#d0d0d0'; ctx.lineWidth = 1;
      ctx.strokeRect(0.5, y + 0.5, KEY_W - 1, this.rowH);
      if (((p % 12) + 12) % 12 === 0 || this.rowH >= 16) {
        if (!black) { ctx.fillStyle = MUTED; ctx.textAlign = 'right'; ctx.fillText(noteName(p, fifths), KEY_W - 4, y + this.rowH / 2 + 0.5); }
      }
    }
    ctx.restore();
    // fixed header with bar numbers
    ctx.save();
    ctx.translate(-sl, 0);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(sl, 0, this.w, HEAD_H);
    ctx.strokeStyle = '#bdbdbd'; ctx.beginPath(); ctx.moveTo(sl, HEAD_H - 0.5); ctx.lineTo(sl + this.w, HEAD_H - 0.5); ctx.stroke();
    ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillStyle = MUTED; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let b = 0; b * bar < sc.length; b++) {
      const x = this.xOf(b * bar);
      if (x < sl - 40 || x > sl + this.w) continue;
      ctx.fillText(String(b + 1), x + 4, HEAD_H / 2);
      ctx.strokeStyle = '#8a8a8a'; ctx.beginPath(); ctx.moveTo(x + 0.5, HEAD_H - 7); ctx.lineTo(x + 0.5, HEAD_H); ctx.stroke();
    }
    if (this.playTick !== null) {
      const x = this.xOf(this.playTick);
      ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(x - 5, HEAD_H - 8); ctx.lineTo(x + 5, HEAD_H - 8); ctx.lineTo(x, HEAD_H - 1); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#fafafa'; ctx.fillRect(0, 0, KEY_W, HEAD_H);
    ctx.strokeStyle = '#d0d0d0'; ctx.strokeRect(0.5, 0.5, KEY_W - 1, HEAD_H - 1);
  }

  // ---------------------------------------------------------------- input
  _content(e) {
    const r = this.canvas.getBoundingClientRect();
    const vx = e.clientX - r.left, vy = e.clientY - r.top;
    return { vx, vy, cx: vx + this.scroller.scrollLeft, cy: vy + this.scroller.scrollTop };
  }

  _noteAt(cx, cy) {
    const sc = this.score;
    const p = this.pitchAt(cy), t = this.tickAt(cx);
    const active = this.app.activePart();
    const order = sc.parts.map((_, i) => i).sort((a, b) => (b === active) - (a === active));
    for (const pi of order) {
      for (const n of sc.parts[pi].notes) {
        if (n.p === p && t >= n.t && t <= n.t + Math.max(n.d, 4 / this.pxPerTick)) return { note: n, part: pi };
      }
    }
    return null;
  }

  _down(e) {
    const { vx, vy, cx, cy } = this._content(e);
    if (e.button === 2) return;
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    if (vy < HEAD_H) { this._seek(cx); return; }
    if (vx < KEY_W) { const p = this.pitchAt(cy); if (p >= LOW && p <= HIGH) this.app.auditionPitch(p); return; }
    const sc = this.score;
    const hit = this._noteAt(cx, cy);
    if (hit) {
      if (hit.part !== this.app.activePart()) this.app.setActivePart(hit.part);
      if (!e.shiftKey && !this.selected.has(hit.note)) this.selected.clear();
      this.selected.add(hit.note);
      const edge = this.xOf(hit.note.t + hit.note.d) - cx < 7 && hit.note.d * this.pxPerTick > 14;
      this.drag = { kind: edge ? 'resize' : 'move', note: hit.note, cx0: cx, cy0: cy, t0: hit.note.t, p0: hit.note.p, d0: hit.note.d, started: false,
        others: [...this.selected].map((n) => ({ n, t: n.t, p: n.p })) };
      this.app.auditionPitch(hit.note.p);
      this.app.requestFrame();
      return;
    }
    if (e.pointerType === 'touch') {
      // on touch screens a drag on empty space scrolls; a tap adds a note
      this.drag = { kind: 'touch', vx0: vx, vy0: vy, sl: this.scroller.scrollLeft, st: this.scroller.scrollTop, cx, cy, moved: false };
      return;
    }
    this._addAt(cx, cy, true);
  }

  _addAt(cx, cy, dragToLengthen) {
    const sc = this.score;
    const p = this.pitchAt(cy);
    const t = Math.floor(this.tickAt(cx) / this.grid) * this.grid;
    if (p < LOW || p > HIGH || t < 0 || t >= sc.length) return;
    const part = this.app.activePart();
    const note = { t, d: this.grid, p };
    this.app.mutateScore('Add note', (s) => { s.parts[part].notes.push(note); });
    this.selected.clear(); this.selected.add(note);
    if (dragToLengthen) this.drag = { kind: 'resize', note, cx0: cx, cy0: cy, d0: note.d, started: true, fresh: true };
    this.app.auditionPitch(p);
  }

  _move(e) {
    const dr = this.drag;
    const { cx, cy, vx, vy } = this._content(e);
    if (dr && dr.kind === 'touch') {
      if (!dr.moved && Math.hypot(vx - dr.vx0, vy - dr.vy0) < 8) return;
      dr.moved = true;
      this.scroller.scrollLeft = dr.sl - (vx - dr.vx0);
      this.scroller.scrollTop = dr.st - (vy - dr.vy0);
      return;
    }
    if (!dr) {
      const hit = this._noteAt(cx, cy);
      this.canvas.style.cursor = hit ? (this.xOf(hit.note.t + hit.note.d) - cx < 7 && hit.note.d * this.pxPerTick > 14 ? 'ew-resize' : 'pointer') : 'crosshair';
      return;
    }
    if (dr.kind === 'seek') { this._seek(cx); return; }
    const sc = this.score;
    if (!dr.started) {
      if (Math.hypot(cx - dr.cx0, cy - dr.cy0) < 4) return;
      dr.started = true;
      this.app.beginScoreEdit();
    }
    if (dr.kind === 'resize') {
      const end = Math.max(dr.note.t + this.grid, Math.round((dr.note.t + dr.d0 + this.tickAt(cx) - this.tickAt(dr.cx0)) / this.grid) * this.grid);
      dr.note.d = Math.min(end, sc.length + this.grid * 64) - dr.note.t;
    } else {
      const dt = Math.round((this.tickAt(cx) - this.tickAt(dr.cx0)) / this.grid) * this.grid;
      const dp = this.pitchAt(cy) - this.pitchAt(dr.cy0);
      for (const o of dr.others) {
        o.n.t = Math.max(0, Math.min(sc.length - 1, o.t + dt));
        o.n.p = Math.max(LOW, Math.min(HIGH, o.p + dp));
      }
      if (dp && dr.lastP !== dr.note.p) { dr.lastP = dr.note.p; this.app.auditionPitch(dr.note.p); }
    }
    this.app.scoreLiveChange();
  }

  _up() {
    const dr = this.drag;
    this.drag = null;
    if (!dr) return;
    if (dr.kind === 'touch') { if (!dr.moved) this._addAt(dr.cx, dr.cy, false); return; }
    if (dr.started && !dr.fresh) this.app.endScoreEdit();
    else if (dr.fresh) this.app.scoreLiveChange(true);
    this.app.requestFrame();
  }

  _dbl(e) { this._erase(e); }

  _erase(e) {
    const { cx, cy } = this._content(e);
    const hit = this._noteAt(cx, cy);
    if (!hit) return;
    this.app.mutateScore('Delete note', (s) => { const ns = s.parts[hit.part].notes; ns.splice(ns.indexOf(hit.note), 1); });
    this.selected.delete(hit.note);
  }

  _seek(cx) {
    const t = Math.max(0, Math.min(this.score.length - 1, this.tickAt(cx)));
    this.app.seekTick(t);
    this.drag = { kind: 'seek' };
  }

  deleteSelected() {
    if (!this.selected.size) return false;
    const sel = this.selected;
    this.app.mutateScore('Delete notes', (s) => { for (const p of s.parts) p.notes = p.notes.filter((n) => !sel.has(n)); });
    this.selected = new Set();
    return true;
  }

  moveSelected(dt, dp) {
    if (!this.selected.size) return false;
    const sc = this.score;
    this.app.mutateScore('Move notes', () => {
      for (const n of this.selected) {
        n.t = Math.max(0, Math.min(sc.length - 1, n.t + dt * this.grid));
        n.p = Math.max(LOW, Math.min(HIGH, n.p + dp));
      }
    });
    const first = [...this.selected][0];
    if (dp && first) this.app.auditionPitch(first.p);
    return true;
  }

  selectAll() {
    this.selected = new Set(this.score.parts[this.app.activePart()].notes);
    this.app.requestFrame();
  }

  zoom(f) {
    const centerTick = this.tickAt(this.scroller.scrollLeft + this.w / 2);
    this.pxPerBeat = Math.max(12, Math.min(160, this.pxPerBeat * f));
    this.layout(false);
    this.scroller.scrollLeft = Math.max(0, this.xOf(centerTick) - this.w / 2);
  }

  follow(tick) {
    // keep the playhead in view while playing
    const x = this.xOf(tick) - this.scroller.scrollLeft;
    if (x < KEY_W + 20 || x > this.w - 40) this.scroller.scrollLeft = Math.max(0, this.xOf(tick) - KEY_W - 40);
  }
}
