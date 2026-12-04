// Transport: maps the orbital clock u (seconds of model time) onto audio-context
// time, schedules crossing events ahead of the audio thread, and reports the
// clock currently being heard (for animation).
//
//   u(t) = uRef + (t - tRef) * rate,   rate = sqrt(M / M_design)
//
// so that the tempo control rescales the whole orbital system.

export class Transport {
  constructor(engine) {
    this.engine = engine;
    this.playing = false;
    this.u = 0;
    this.rate = 1;
    this.uRef = 0;
    this.tRef = 0;
    this.uScheduled = 0;
    this.lookahead = 0.16;
    this.dyn = null;
    this.resolve = null;
    this.listeners = new Set();
  }

  attach(dyn, resolve) {
    this.dyn = dyn;
    this.resolve = resolve;
    if (this.playing) this.invalidate();
  }

  onEvent(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  // Clock time being heard now.
  clock() {
    if (!this.playing) return this.u;
    const t = this.engine.outputTime();
    return Math.max(this.uRef, this.uRef + (t - this.tRef) * this.rate);
  }

  contextTimeOf(u) { return this.tRef + (u - this.uRef) / this.rate; }

  async play() {
    if (this.playing) return;
    await this.engine.init();
    const ctx = this.engine.ctx;
    this.tRef = ctx.currentTime + 0.06;
    this.uRef = this.u;
    this.uScheduled = this.u;
    this.playing = true;
    this.tick();
  }

  pause() {
    if (!this.playing) return;
    this.u = this.clock();
    this.playing = false;
    this.engine.cancel();
  }

  // Jump to clock time u (0 = start). Ringing strings are faded.
  seek(u = 0) {
    this.engine.cancel({ fadeRinging: true });
    this.u = u;
    if (this.dyn && u === 0) this.dyn.reset();
    if (this.playing) {
      const ctx = this.engine.ctx;
      this.tRef = ctx.currentTime + 0.06;
      this.uRef = u;
      this.uScheduled = u;
      this.tick();
    }
  }

  setRate(rate) {
    if (rate === this.rate) return;
    if (this.playing) {
      const ctx = this.engine.ctx;
      // re-anchor at the earliest moment not yet scheduled-in-stone
      const tNow = ctx.currentTime + 0.03;
      const uNow = this.uRef + (tNow - this.tRef) * this.rate;
      this.engine.cancel();
      this.rate = rate;
      this.uRef = uNow;
      this.tRef = tNow;
      this.uScheduled = uNow;
      this.tick();
    } else {
      this.rate = rate;
    }
  }

  // The model changed: drop scheduled-but-unplayed events and recompute.
  invalidate() {
    if (!this.playing) return;
    const ctx = this.engine.ctx;
    const tNow = ctx.currentTime + 0.025;
    const uNow = this.uRef + (tNow - this.tRef) * this.rate;
    this.engine.cancel();
    this.uScheduled = Math.max(this.uRef, uNow);
  }

  tick() {
    if (!this.playing || !this.dyn) return;
    const ctx = this.engine.ctx;
    const ahead = typeof document !== 'undefined' && document.hidden ? 2.0 : this.lookahead;
    const uTarget = this.uRef + (ctx.currentTime + ahead - this.tRef) * this.rate;
    if (uTarget <= this.uScheduled) return;
    const evs = this.dyn.events(this.uScheduled, uTarget);
    for (const ev of evs) {
      const when = this.contextTimeOf(ev.u);
      const p = this.resolve(ev);
      if (!p) continue;
      this.engine.pluck({ ...p, when });
      for (const fn of this.listeners) fn(ev, when, p);
    }
    this.uScheduled = uTarget;
  }
}
