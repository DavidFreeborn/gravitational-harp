// Editing operations on the document. All changes go through app.mutate so
// that they are undoable and the model is rebuilt consistently.

import { G, TAU, meanMotion, solveKepler, positionFromE, elementsFromState, semiMajorForPeriod, wrapAngle, eccentricToMean, trueToEccentric } from '../physics/kepler.js';
import { naturalFrequency, maxLengthForFrequency, designString, stringProps, SAFE_STRESS } from '../physics/strings.js';
import { frequency, inScale } from '../music/pitch.js';
import { retuneString, redesignString, beatSeconds } from '../state.js';

export class Editor {
  constructor(app) { this.app = app; }
  get doc() { return this.app.doc; }
  get GM() { return G * this.doc.star.mass; }

  // ---------------------------------------------------------------- strings
  // Pitch for a newly drawn string: the nearest note of the current scale to the
  // natural (harp-like) pitch for its length, lowered if the string would be overstressed.
  designNewString(A, B) {
    const l = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const { tonic, mode } = this.app.scaleForNewStrings();
    const fNat = naturalFrequency(l);
    let m = Math.round(69 + 12 * Math.log2(fNat / this.doc.tuning.a4));
    m = Math.max(24, Math.min(105, m));
    let best = null;
    for (let k = 0; k < 13 && !best; k++) {
      for (const c of [m - k, m + k]) {
        if (c < 24 || c > 105 || !inScale(c, tonic, mode)) continue;
        if (l <= 0.97 * maxLengthForFrequency(frequency(c, this.doc.tuning))) { best = c; break; }
      }
    }
    if (best === null) return null;
    const des = designString(frequency(best, this.doc.tuning), l);
    return { x1: A[0], y1: A[1], x2: B[0], y2: B[1], material: des.material, d: des.d, T: des.T, w: des.w, note: best };
  }

  addString(s) {
    this.app.mutate('Add string', (d) => {
      s.id = d.nextId++;
      d.strings.push(s);
    });
    this.app.select({ type: 'string', id: s.id });
    this.app.audition(s);
  }

  moveString(s, orig, dx, dy) {
    s.x1 = orig.x1 + dx; s.y1 = orig.y1 + dy; s.x2 = orig.x2 + dx; s.y2 = orig.y2 + dy;
    this.app.liveChange();
  }

  moveStringEnd(s, end, x, y) {
    const ox = end === 1 ? s.x2 : s.x1, oy = end === 1 ? s.y2 : s.y1;
    if (Math.hypot(x - ox, y - oy) < 0.01) return;
    if (end === 1) { s.x1 = x; s.y1 = y; } else { s.x2 = x; s.y2 = y; }
    this.keepInTune(s);
    this.app.liveChange();
  }

  // After a length change: turn the peg (tension) if the string can take it,
  // otherwise restring it.
  keepInTune(s) {
    if (s.note === null || s.note === undefined) return;
    retuneString(s, this.doc.tuning);
    const p = stringProps(s);
    if (p.stressRatio > SAFE_STRESS || s.T < 6 || p.B > 5e-3) {
      const f = frequency(s.note, this.doc.tuning);
      if (p.l > maxLengthForFrequency(f)) {
        // too long to reach this pitch safely: drop to the highest note it can carry
        let m = s.note;
        while (m > 24 && p.l > 0.97 * maxLengthForFrequency(frequency(m, this.doc.tuning))) m--;
        s.note = m;
      }
      redesignString(s, s.note, this.doc.tuning);
    }
  }

  setStringNote(s, note) {
    this.app.mutate('Change note', () => {
      const f = frequency(note, this.doc.tuning);
      if (stringProps(s).l > 0.97 * maxLengthForFrequency(f)) throw new Error('This string is too long to reach that note without breaking. Shorten it first.');
      redesignString(s, note, this.doc.tuning);
    });
    this.app.audition(s);
  }

  setStringMaterial(s, material) {
    this.app.mutate('Change material', () => {
      const des = designString(frequency(s.note, this.doc.tuning), stringProps(s).l, material);
      Object.assign(s, { material: des.material, d: des.d, T: des.T, w: des.w });
    });
  }

  // Change core diameter or winding at constant pitch (the tension follows).
  setStringGauge(s, patch) {
    this.app.mutate('Change gauge', () => {
      Object.assign(s, patch);
      retuneString(s, this.doc.tuning);
      if (stringProps(s).stressRatio > 0.95) throw new Error('At that gauge the string would break before reaching its note.');
    });
  }

  // ---------------------------------------------------------------- planets
  snapPeriod(P) {
    if (!this.app.options.snap) return P;
    const beat = beatSeconds(this.doc);
    const unit = P < 2 * beat ? beat / 2 : beat;
    return Math.max(unit, Math.round(P / unit) * unit);
  }

  // Elements that keep the planet at its current anomaly while a changes.
  _withSemiMajor(el, a, u) {
    const M = el.M0 + meanMotion(this.GM, el.a) * u;
    return { ...el, a, M0: wrapAngle(M - meanMotion(this.GM, a) * u) };
  }

  designNewPlanet(pos, vel, u) {
    const [x, y] = pos;
    const r = Math.hypot(x, y);
    if (r < this.doc.star.radius * 2.2) return null;
    const vc = Math.sqrt(this.GM / r);
    let vx = (-y / r) * vc, vy = (x / r) * vc;
    if (vel) {
      const len = Math.hypot(vel[0], vel[1]);
      if (len > 1e-9) {
        const mag = vc * Math.min(1.36, Math.max(0.3, len / (0.55 * r)));
        vx = (vel[0] / len) * mag; vy = (vel[1] / len) * mag;
      }
    }
    let el = elementsFromState(x, y, vx, vy, this.GM, u);
    if (!el) return null;
    const P = TAU / meanMotion(this.GM, el.a);
    const Ps = this.snapPeriod(P);
    if (Ps !== P) el = this._withSemiMajor(el, semiMajorForPeriod(this.GM, Ps), u);
    if (el.a * (1 - el.e) < this.doc.star.radius * 1.5) return null;
    return el;
  }

  addPlanet(el, part = 0) {
    const ref = this.doc.planets[0];
    const p = {
      a: el.a, e: el.e < 1e-6 ? 0 : el.e, w: el.w, M0: el.M0, dir: el.dir,
      radius: ref ? ref.radius : 0.016 * this._scale(), massRatio: ref ? ref.massRatio : 1e-6, depth: 2e-3, part,
    };
    this.app.mutate('Add planet', (d) => { p.id = d.nextId++; d.planets.push(p); });
    this.app.select({ type: 'planet', id: p.id });
  }

  _scale() {
    let R = 0.5;
    for (const s of this.doc.strings) R = Math.max(R, Math.hypot(s.x1, s.y1), Math.hypot(s.x2, s.y2));
    for (const p of this.doc.planets) R = Math.max(R, p.a);
    return R;
  }

  // Drag a planet: scale and rotate its orbit about the star so that it passes
  // through the pointer, keeping shape, direction and orbital phase.
  movePlanet(p, x, y, u) {
    const n = meanMotion(this.GM, p.a);
    const q = positionFromE(p, solveKepler(p.M0 + n * u, p.e));
    const r0 = Math.hypot(q[0], q[1]), r1 = Math.hypot(x, y);
    if (r1 < this.doc.star.radius * 2.5 || r0 === 0) return;
    let a = p.a * (r1 / r0);
    const rot = Math.atan2(y, x) - Math.atan2(q[1], q[0]);
    const P = this.snapPeriod(TAU / meanMotion(this.GM, a));
    a = semiMajorForPeriod(this.GM, P);
    const el = this._withSemiMajor(p, a, u);
    p.a = el.a; p.M0 = el.M0; p.w = wrapAngle(p.w + rot);
    this.app.liveChange();
  }

  // Drag the periapsis handle: distance sets the eccentricity at fixed a (so the
  // period is unchanged), direction sets the orientation.
  setPeriapsis(p, x, y) {
    const r = Math.hypot(x, y);
    const e = Math.min(0.9, Math.max(0, 1 - r / p.a));
    p.e = e < 0.01 ? 0 : e;
    p.w = wrapAngle(Math.atan2(y, x));
    this.app.liveChange();
  }

  setPlanetPeriod(p, P, u) {
    this.app.mutate('Change period', () => {
      const el = this._withSemiMajor(p, semiMajorForPeriod(this.GM, P), u);
      p.a = el.a; p.M0 = el.M0;
    });
  }

  setPlanet(p, patch, label = 'Change planet') {
    this.app.mutate(label, () => Object.assign(p, patch));
  }

  deleteSelection(sel) {
    if (!sel) return;
    this.app.mutate(sel.type === 'planet' ? 'Delete planet' : 'Delete string', (d) => {
      if (sel.type === 'planet') d.planets = d.planets.filter((p) => p.id !== sel.id);
      else d.strings = d.strings.filter((s) => s.id !== sel.id);
    });
    this.app.select(null);
  }

  nudge(sel, dx, dy) {
    if (!sel) return;
    const d = this.doc;
    if (sel.type === 'string') {
      const s = d.strings.find((x) => x.id === sel.id);
      if (!s) return;
      this.app.mutate('Move string', () => { s.x1 += dx; s.x2 += dx; s.y1 += dy; s.y2 += dy; });
    }
  }
}

export { trueToEccentric, eccentricToMean };
