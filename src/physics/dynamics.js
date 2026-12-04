// Orbital dynamics and string-crossing detection.
//
// Three regimes:
//   kepler  each planet follows a fixed Kepler ellipse (test particles). Crossing
//           times are computed in closed form from line-ellipse intersections.
//   spiral  each planet's semi-major axis evolves slowly (adiabatic migration),
//           with e and periapsis held fixed. Two laws are offered:
//             drag: a(u) = a0 exp(k u)              (constant e-folding time)
//             gw:   a(u) = (a0^4 - 4 beta u)^(1/4)  (the gravitational-radiation law)
//           The mean anomaly is the exact integral of n(u) = sqrt(GM / a(u)^3).
//   nbody   full Newtonian gravity between star and planets, integrated with an
//           adaptive Dormand-Prince 5(4) scheme in the barycentric frame.
// Time u is the orbital clock in seconds (see engine for the tempo mapping).

import {
  G, TAU, meanMotion, solveKepler, positionFromE, wrapAngle,
  segmentOrbitCrossings, elementsFromState, stateAt as keplerState,
} from './kepler.js';
import { SegmentGrid, segmentIntersection, cross } from './geometry.js';

const SAMPLES_PER_ORBIT = 720;

export class Dynamics {
  constructor(doc) {
    this.doc = doc;
    this.mode = doc.dynamics?.mode || 'kepler';
    this.GM = G * doc.star.mass;
    this.starRadius = doc.star.radius;
    this.planets = doc.planets.map((p) => ({ ...p }));
    this.strings = doc.strings;
    const span = this.strings.reduce((m, s) => Math.max(m, Math.hypot(s.x2 - s.x1, s.y2 - s.y1)), 0.05);
    this.grid = new SegmentGrid(this.strings, Math.max(span, 0.05));
    this._cand = new Set();
    if (this.mode === 'kepler') this._buildKepler();
    else if (this.mode === 'spiral') this._buildSpiral();
    else this._buildNbody();
  }

  // ---------------------------------------------------------------- Kepler
  _buildKepler() {
    this.table = this.planets.map((p) => {
      const n = meanMotion(this.GM, p.a);
      const P = TAU / n;
      const list = [];
      this.strings.forEach((s, k) => {
        for (const c of segmentOrbitCrossings(p, s.x1, s.y1, s.x2, s.y2)) {
          let tau = wrapAngle(c.M - p.M0) / n;
          if (tau >= P) tau -= P;
          list.push({ tau, k, s: c.s });
        }
      });
      list.sort((x, y) => x.tau - y.tau);
      return { n, P, list };
    });
  }

  // ---------------------------------------------------------------- spiral
  _buildSpiral() {
    const d = this.doc.dynamics || {};
    this.law = d.law || 'drag';
    const tau = Math.max(1e-3, d.timescale || 60);
    const sign = d.direction === 1 ? 1 : -1;
    const aMax = Math.max(...this.planets.map((p) => p.a), 1e-9);
    this.kappa = sign / tau; // drag: da/du = kappa a
    this.beta = Math.pow(aMax, 4) / (4 * tau); // gw: merger time of outermost planet = tau
    this.escapeRadius = 5 * aMax;
    for (const p of this.planets) {
      p.n0 = meanMotion(this.GM, p.a);
      const rAbs = this.starRadius + (p.radius || 0);
      const aAbs = rAbs / (1 - p.e);
      if (this.law === 'gw') {
        p.uEnd = p.a > aAbs ? (Math.pow(p.a, 4) - Math.pow(aAbs, 4)) / (4 * this.beta) : 0;
      } else if (this.kappa < 0) {
        p.uEnd = p.a > aAbs ? Math.log(aAbs / p.a) / this.kappa : 0;
      } else {
        const aEsc = this.escapeRadius / (1 + p.e);
        p.uEnd = Math.log(Math.max(aEsc / p.a, 1)) / this.kappa;
      }
    }
  }

  _spiralElements(p, u) {
    if (this.law === 'gw') {
      const a4 = Math.pow(p.a, 4) - 4 * this.beta * u;
      if (a4 <= 0) return null;
      const a = Math.pow(a4, 0.25);
      const M = p.M0 + Math.sqrt(this.GM) * (Math.pow(p.a, 2.5) - Math.pow(a, 2.5)) / (2.5 * this.beta);
      return { a, e: p.e, w: p.w, dir: p.dir, M };
    }
    const k = this.kappa;
    const a = p.a * Math.exp(k * u);
    const x = 1.5 * k * u;
    // integral of n0 exp(-1.5 k u): n0 (1 - exp(-x)) / (1.5 k); use expm1 for accuracy
    const M = p.M0 + (Math.abs(x) < 1e-12 ? p.n0 * u : (-p.n0 * Math.expm1(-x)) / (1.5 * k));
    return { a, e: p.e, w: p.w, dir: p.dir, M };
  }

  _spiralPos(p, u, out) {
    if (u >= p.uEnd) return null;
    const el = this._spiralElements(p, u);
    if (!el) return null;
    return positionFromE(el, solveKepler(el.M, el.e), out);
  }

  // ---------------------------------------------------------------- N-body
  _buildNbody() {
    const N = this.planets.length + 1;
    this.N = N;
    const Ms = this.doc.star.mass;
    this.mass = new Float64Array(N);
    this.mass[0] = Ms;
    this.planets.forEach((p, i) => { this.mass[i + 1] = Ms * (p.massRatio ?? 1e-6); });
    this.radius = new Float64Array(N);
    this.radius[0] = this.starRadius;
    this.planets.forEach((p, i) => { this.radius[i + 1] = p.radius || 0; });
    this._resetNbody();
  }

  _resetNbody() {
    const N = this.N;
    const y = new Float64Array(4 * N);
    // Heliocentric Kepler states with mu = G (M + m), then shift to barycentre.
    this.planets.forEach((p, i) => {
      const mu = G * (this.mass[0] + this.mass[i + 1]);
      const s = keplerState(p, mu, 0);
      y[4 * (i + 1)] = s.x; y[4 * (i + 1) + 1] = s.y;
      y[4 * (i + 1) + 2] = s.vx; y[4 * (i + 1) + 3] = s.vy;
    });
    let mt = 0, cx = 0, cy = 0, cvx = 0, cvy = 0;
    for (let i = 0; i < N; i++) {
      const m = this.mass[i]; mt += m;
      cx += m * y[4 * i]; cy += m * y[4 * i + 1]; cvx += m * y[4 * i + 2]; cvy += m * y[4 * i + 3];
    }
    for (let i = 0; i < N; i++) {
      y[4 * i] -= cx / mt; y[4 * i + 1] -= cy / mt; y[4 * i + 2] -= cvx / mt; y[4 * i + 3] -= cvy / mt;
    }
    this.alive = new Uint8Array(N).fill(1);
    this.massLive = Float64Array.from(this.mass);
    const minP = Math.min(...this.planets.map((p) => TAU / meanMotion(G * this.mass[0], p.a)), 10);
    this.h = minP / 2000;
    this.hMax = minP / 60;
    this.history = [{ u: 0, y, dy: this._deriv(y, new Float64Array(4 * N)), alive: this.alive.slice() }];
    this.uHorizon = 0;
    this.energy0 = this.energy(y);
    this.lastEventU = 0;
    this.pendingEvents = [];
  }

  _deriv(y, dy) {
    const N = this.N, m = this.massLive, al = this.alive;
    for (let i = 0; i < N; i++) {
      dy[4 * i] = y[4 * i + 2];
      dy[4 * i + 1] = y[4 * i + 3];
      dy[4 * i + 2] = 0;
      dy[4 * i + 3] = 0;
    }
    for (let i = 0; i < N; i++) {
      if (!al[i]) continue;
      const xi = y[4 * i], yi = y[4 * i + 1];
      for (let j = i + 1; j < N; j++) {
        if (!al[j]) continue;
        const dx = y[4 * j] - xi, dyy = y[4 * j + 1] - yi;
        const r2 = dx * dx + dyy * dyy;
        const inv = 1 / (r2 * Math.sqrt(r2));
        const fi = G * m[j] * inv, fj = G * m[i] * inv;
        dy[4 * i + 2] += fi * dx; dy[4 * i + 3] += fi * dyy;
        dy[4 * j + 2] -= fj * dx; dy[4 * j + 3] -= fj * dyy;
      }
    }
    return dy;
  }

  energy(y) {
    const N = this.N, m = this.massLive, al = this.alive;
    let K = 0, U = 0;
    for (let i = 0; i < N; i++) {
      if (!al[i]) continue;
      K += 0.5 * m[i] * (y[4 * i + 2] ** 2 + y[4 * i + 3] ** 2);
      for (let j = i + 1; j < N; j++) {
        if (!al[j]) continue;
        U -= (G * m[i] * m[j]) / Math.hypot(y[4 * j] - y[4 * i], y[4 * j + 1] - y[4 * i + 1]);
      }
    }
    return K + U;
  }

  // One adaptive Dormand-Prince 5(4) step from the last history entry.
  _stepNbody() {
    const last = this.history[this.history.length - 1];
    const y = last.y, n = y.length;
    const k1 = last.dy;
    const k2 = new Float64Array(n), k3 = new Float64Array(n), k4 = new Float64Array(n);
    const k5 = new Float64Array(n), k6 = new Float64Array(n), k7 = new Float64Array(n);
    const yt = new Float64Array(n), y5 = new Float64Array(n);
    const rtol = 1e-11;
    // scale for error control: positions ~ size, velocities ~ speed
    let h = this.h;
    for (let attempt = 0; attempt < 50; attempt++) {
      for (let i = 0; i < n; i++) yt[i] = y[i] + h * (1 / 5) * k1[i];
      this._deriv(yt, k2);
      for (let i = 0; i < n; i++) yt[i] = y[i] + h * ((3 / 40) * k1[i] + (9 / 40) * k2[i]);
      this._deriv(yt, k3);
      for (let i = 0; i < n; i++) yt[i] = y[i] + h * ((44 / 45) * k1[i] - (56 / 15) * k2[i] + (32 / 9) * k3[i]);
      this._deriv(yt, k4);
      for (let i = 0; i < n; i++) yt[i] = y[i] + h * ((19372 / 6561) * k1[i] - (25360 / 2187) * k2[i] + (64448 / 6561) * k3[i] - (212 / 729) * k4[i]);
      this._deriv(yt, k5);
      for (let i = 0; i < n; i++) yt[i] = y[i] + h * ((9017 / 3168) * k1[i] - (355 / 33) * k2[i] + (46732 / 5247) * k3[i] + (49 / 176) * k4[i] - (5103 / 18656) * k5[i]);
      this._deriv(yt, k6);
      for (let i = 0; i < n; i++) y5[i] = y[i] + h * ((35 / 384) * k1[i] + (500 / 1113) * k3[i] + (125 / 192) * k4[i] - (2187 / 6784) * k5[i] + (11 / 84) * k6[i]);
      this._deriv(y5, k7);
      let err = 0;
      for (let b = 0; b < this.N; b++) {
        if (!this.alive[b]) continue;
        for (let c = 0; c < 4; c++) {
          const i = 4 * b + c;
          const e = h * ((71 / 57600) * k1[i] - (71 / 16695) * k3[i] + (71 / 1920) * k4[i] - (17253 / 339200) * k5[i] + (22 / 525) * k6[i] - (1 / 40) * k7[i]);
          const sc = rtol * (Math.max(Math.abs(y[i]), Math.abs(y5[i])) + (c < 2 ? 1e-3 : 1e-3));
          err = Math.max(err, Math.abs(e) / sc);
        }
      }
      if (err <= 1 || h < 1e-9) {
        const fac = err === 0 ? 5 : Math.min(5, Math.max(0.2, 0.9 * Math.pow(err, -0.2)));
        this.h = Math.min(h * fac, this.hMax);
        const entry = { u: last.u + h, y: y5, dy: k7, alive: this.alive.slice() };
        this.history.push(entry);
        this._collisions(entry);
        this.uHorizon = entry.u;
        return entry;
      }
      h *= Math.max(0.1, 0.9 * Math.pow(err, -0.25));
    }
    throw new Error('N-body integrator failed to converge');
  }

  _collisions(entry) {
    const y = entry.y, N = this.N;
    let changed = false;
    for (let i = 0; i < N; i++) {
      if (!this.alive[i]) continue;
      for (let j = i + 1; j < N; j++) {
        if (!this.alive[j]) continue;
        const d = Math.hypot(y[4 * j] - y[4 * i], y[4 * j + 1] - y[4 * i + 1]);
        if (d < this.radius[i] + this.radius[j]) {
          // perfectly inelastic merger into the heavier body
          const [k, l] = this.massLive[i] >= this.massLive[j] ? [i, j] : [j, i];
          const mk = this.massLive[k], ml = this.massLive[l], mt = mk + ml;
          for (let c = 0; c < 4; c++) y[4 * k + c] = (mk * y[4 * k + c] + ml * y[4 * l + c]) / mt;
          this.massLive[k] = mt;
          this.alive[l] = 0;
          changed = true;
        }
      }
    }
    if (changed) {
      entry.alive = this.alive.slice();
      entry.dy = this._deriv(y, new Float64Array(y.length));
      this.energy0 = this.energy(y); // mergers are inelastic: restart the drift monitor
      this.collisions = (this.collisions || 0) + 1;
    }
  }

  _advanceNbody(u) {
    let guard = 0;
    while ((this.uHorizon < u || this.history.length < 2) && guard++ < 200000) this._stepNbody();
    // trim history: keep 40 s behind the horizon
    const keep = this.uHorizon - 40;
    if (this.history.length > 4000 && this.history[0].u < keep) {
      let i = 0;
      while (i < this.history.length - 2 && this.history[i + 1].u < keep) i++;
      if (i > 0) this.history.splice(0, i);
    }
  }

  _bracket(u) {
    const H = this.history;
    let lo = 0, hi = H.length - 1;
    if (u <= H[0].u) return 0;
    if (u >= H[hi].u) return hi - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (H[mid].u <= u) lo = mid; else hi = mid;
    }
    return lo;
  }

  // Cubic Hermite interpolation of body b between history steps k and k+1.
  _hermite(k, b, u, out) {
    const A = this.history[k], B = this.history[k + 1];
    const h = B.u - A.u;
    const t = h > 0 ? (u - A.u) / h : 0;
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    const i = 4 * b;
    out[0] = h00 * A.y[i] + h10 * h * A.y[i + 2] + h01 * B.y[i] + h11 * h * B.y[i + 2];
    out[1] = h00 * A.y[i + 1] + h10 * h * A.y[i + 3] + h01 * B.y[i + 1] + h11 * h * B.y[i + 3];
    return out;
  }

  // ---------------------------------------------------------------- public API
  reset() {
    if (this.mode === 'nbody') this._resetNbody();
  }

  get loopPeriod() {
    return null;
  }

  // Fill out.planets[i] = {x, y, alive} and out.star = [x, y] for clock time u.
  stateAt(u, out) {
    out.star = out.star || [0, 0];
    if (!out.planets || out.planets.length !== this.planets.length) out.planets = this.planets.map(() => ({ x: 0, y: 0, alive: true }));
    const tmp = [0, 0];
    if (this.mode === 'kepler') {
      out.star[0] = 0; out.star[1] = 0;
      this.planets.forEach((p, i) => {
        positionFromE(p, solveKepler(p.M0 + this.table[i].n * u, p.e), tmp);
        const o = out.planets[i]; o.x = tmp[0]; o.y = tmp[1]; o.alive = true;
      });
    } else if (this.mode === 'spiral') {
      out.star[0] = 0; out.star[1] = 0;
      this.planets.forEach((p, i) => {
        const r = this._spiralPos(p, u, tmp);
        const o = out.planets[i];
        if (r) { o.x = tmp[0]; o.y = tmp[1]; o.alive = true; } else o.alive = false;
      });
    } else {
      if (u < this.history[0].u) { this._resetNbody(); }
      this._advanceNbody(u);
      const k = this._bracket(u);
      this._hermite(k, 0, u, tmp);
      out.star[0] = tmp[0]; out.star[1] = tmp[1];
      const al = this.history[k + 1] ? this.history[k + 1].alive : this.alive;
      this.planets.forEach((p, i) => {
        const o = out.planets[i];
        this._hermite(k, i + 1, u, tmp);
        o.x = tmp[0]; o.y = tmp[1]; o.alive = !!al[i + 1];
      });
    }
    return out;
  }

  // Position of planet i at an earlier time u (for trails); null if unavailable.
  pastPosition(i, u, out) {
    if (u < 0) return null;
    if (this.mode === 'kepler') { const p = this.planets[i]; return positionFromE(p, solveKepler(p.M0 + this.table[i].n * u, p.e), out); }
    if (this.mode === 'spiral') return this._spiralPos(this.planets[i], u, out);
    if (u < this.history[0].u || u > this.uHorizon) return null;
    const k = this._bracket(u);
    if (!this.history[k].alive[i + 1]) return null;
    return this._hermite(k, i + 1, u, out);
  }

  // Osculating orbit of planet i at time u, relative to the star (for drawing).
  osculatingAt(u, i) {
    const p = this.planets[i];
    if (this.mode === 'nbody') this._advanceNbody(u);
    if (this.mode === 'kepler') return p;
    if (this.mode === 'spiral') {
      if (u >= p.uEnd) return null;
      const el = this._spiralElements(p, u);
      return el ? { a: el.a, e: el.e, w: el.w, dir: el.dir, M0: 0 } : null;
    }
    const k = this._bracket(u);
    const A = this.history[k];
    if (!A.alive[i + 1]) return null;
    const b = 4 * (i + 1);
    const el = elementsFromState(A.y[b] - A.y[0], A.y[b + 1] - A.y[1], A.y[b + 2] - A.y[2], A.y[b + 3] - A.y[3],
      G * (this.massLive[0] + this.massLive[i + 1]), 0);
    if (!el) return null;
    el.cx = A.y[0]; el.cy = A.y[1];
    return el;
  }

  // Crossing events with clock time in [u0, u1), sorted.
  // Each event: {u, planet, string, s} where s is the fractional position on the string.
  events(u0, u1, out = []) {
    const start = out.length;
    if (u1 <= u0) return out;
    if (this.mode === 'kepler') {
      this.table.forEach((tb, p) => {
        const P = tb.P;
        if (!tb.list.length) return;
        let cycle = Math.floor(u0 / P);
        for (;;) {
          const base = cycle * P;
          if (base >= u1) break;
          for (const c of tb.list) {
            const u = base + c.tau;
            if (u >= u0 && u < u1) out.push({ u, planet: p, string: c.k, s: c.s });
          }
          cycle++;
        }
      });
    } else if (this.mode === 'spiral') {
      this._spiralEvents(u0, u1, out);
    } else {
      this._nbodyEvents(u0, u1, out);
    }
    const tail = out.splice(start).sort((a, b) => a.u - b.u);
    out.push(...tail);
    return out;
  }

  _testChord(px, py, qx, qy, cb) {
    const pad = 1e-6;
    this.grid.query(Math.min(px, qx) - pad, Math.min(py, qy) - pad, Math.max(px, qx) + pad, Math.max(py, qy) + pad, this._cand);
    for (const k of this._cand) {
      const s = this.strings[k];
      const hit = segmentIntersection(px, py, qx, qy, s.x1, s.y1, s.x2, s.y2);
      if (hit) cb(k, s, hit);
    }
  }

  _spiralEvents(u0, u1, out) {
    const a = [0, 0], b = [0, 0], m = [0, 0];
    this.planets.forEach((p, i) => {
      let u = u0;
      if (!this._spiralPos(p, u, a)) return;
      while (u < u1) {
        const el = this._spiralElements(p, u);
        if (!el) break;
        const du = Math.min((TAU / meanMotion(this.GM, el.a)) / SAMPLES_PER_ORBIT, u1 - u);
        const un = u + du;
        if (!this._spiralPos(p, un, b)) break;
        this._testChord(a[0], a[1], b[0], b[1], (k, s) => {
          const f = (uu) => { this._spiralPos(p, uu, m); return cross(s.x2 - s.x1, s.y2 - s.y1, m[0] - s.x1, m[1] - s.y1); };
          const root = bisect(f, u, un);
          this._spiralPos(p, root, m);
          const sv = projectParam(s, m[0], m[1]);
          if (sv > 0 && sv < 1 && root >= u0 && root < u1) out.push({ u: root, planet: i, string: k, s: sv });
        });
        a[0] = b[0]; a[1] = b[1];
        u = un;
      }
    });
  }

  _nbodyEvents(u0, u1, out) {
    if (u0 < this.history[0].u) this._resetNbody();
    this._advanceNbody(u1);
    const SUB = 6;
    const pa = [0, 0], pb = [0, 0], pm = [0, 0];
    let k = this._bracket(u0);
    for (; k < this.history.length - 1; k++) {
      const A = this.history[k], B = this.history[k + 1];
      if (A.u >= u1) break;
      for (let i = 0; i < this.planets.length; i++) {
        if (!A.alive[i + 1] || !B.alive[i + 1]) continue;
        for (let j = 0; j < SUB; j++) {
          const ua = A.u + ((B.u - A.u) * j) / SUB, ub = A.u + ((B.u - A.u) * (j + 1)) / SUB;
          if (ub <= u0 || ua >= u1) continue;
          this._hermite(k, i + 1, ua, pa);
          this._hermite(k, i + 1, ub, pb);
          this._testChord(pa[0], pa[1], pb[0], pb[1], (sk, s) => {
            const f = (uu) => { this._hermite(k, i + 1, uu, pm); return cross(s.x2 - s.x1, s.y2 - s.y1, pm[0] - s.x1, pm[1] - s.y1); };
            const root = bisect(f, ua, ub);
            this._hermite(k, i + 1, root, pm);
            const sv = projectParam(s, pm[0], pm[1]);
            if (sv > 0 && sv < 1 && root >= u0 && root < u1) out.push({ u: root, planet: i, string: sk, s: sv });
          });
        }
      }
    }
  }

  // Relative energy error of the N-body integration (diagnostic).
  energyError() {
    if (this.mode !== 'nbody') return 0;
    const last = this.history[this.history.length - 1];
    return Math.abs((this.energy(last.y) - this.energy0) / this.energy0);
  }
}

function projectParam(s, x, y) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  return ((x - s.x1) * dx + (y - s.y1) * dy) / (dx * dx + dy * dy);
}

function bisect(f, lo, hi) {
  let flo = f(lo);
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    const fm = f(mid);
    if ((fm < 0) === (flo < 0)) { lo = mid; flo = fm; } else hi = mid;
    if (hi - lo < 1e-10) break;
  }
  return 0.5 * (lo + hi);
}
