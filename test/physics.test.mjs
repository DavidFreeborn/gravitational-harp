import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  G, TAU, solveKepler, stateAt, elementsFromState, positionAt, meanMotion,
  segmentOrbitCrossings, semiMajorForPeriod, period, positionFromE,
} from '../src/physics/kepler.js';
import { Dynamics } from '../src/physics/dynamics.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} |${a} - ${b}| = ${Math.abs(a - b)} > ${tol}`);

test('Kepler equation solved to machine precision', () => {
  let worst = 0;
  for (let i = 0; i < 2000; i++) {
    const M = (i * 0.731) % TAU;
    const e = (i % 50) / 51; // up to 0.98
    const E = solveKepler(M, e);
    const r = Math.abs(((E - e * Math.sin(E) - M + 3 * Math.PI) % TAU) - Math.PI);
    worst = Math.max(worst, r);
  }
  assert.ok(worst < 1e-13, `residual ${worst}`);
});

test('state <-> elements round trip (prograde and retrograde)', () => {
  const GM = 0.7;
  for (const dir of [1, -1]) for (const e of [0, 0.01, 0.3, 0.8]) {
    const o = { a: 0.8, e, w: 1.1, M0: 2.3, dir };
    for (const u of [0, 1.7, 13.2]) {
      const s = stateAt(o, GM, u);
      const el = elementsFromState(s.x, s.y, s.vx, s.vy, GM, u);
      const s2 = stateAt(el, GM, u);
      close(s.x, s2.x, 1e-12); close(s.y, s2.y, 1e-12);
      close(s.vx, s2.vx, 1e-12); close(s.vy, s2.vy, 1e-12);
      close(el.a, o.a, 1e-12); close(el.e, e, 1e-12);
      assert.equal(el.dir, dir);
    }
  }
});

test('velocity equals the time derivative of position', () => {
  const GM = 1.3, o = { a: 1, e: 0.6, w: 0.4, M0: 0.2, dir: -1 };
  const h = 1e-6;
  for (const u of [0.3, 1.9, 4.4]) {
    const s = stateAt(o, GM, u);
    const p1 = positionAt(o, GM, u + h), p0 = positionAt(o, GM, u - h);
    close(s.vx, (p1[0] - p0[0]) / (2 * h), 1e-7);
    close(s.vy, (p1[1] - p0[1]) / (2 * h), 1e-7);
  }
});

test('vis-viva and angular momentum are constant along the orbit', () => {
  const GM = 2, o = { a: 1.2, e: 0.5, w: 0, M0: 0, dir: 1 };
  const s0 = stateAt(o, GM, 0);
  const h0 = s0.x * s0.vy - s0.y * s0.vx;
  for (let u = 0; u < 10; u += 0.37) {
    const s = stateAt(o, GM, u);
    const r = Math.hypot(s.x, s.y);
    close(s.vx ** 2 + s.vy ** 2, GM * (2 / r - 1 / o.a), 1e-12, 'vis-viva');
    close(s.x * s.vy - s.y * s.vx, h0, 1e-12, 'angular momentum');
  }
});

test("Kepler's third law: period depends only on a", () => {
  const GM = 0.45;
  const a = semiMajorForPeriod(GM, 8);
  close(period(GM, a), 8, 1e-12);
  for (const e of [0, 0.4, 0.7]) {
    const o = { a, e, w: 0.3, M0: 1, dir: 1 };
    const p0 = positionAt(o, GM, 1.234), p1 = positionAt(o, GM, 1.234 + 8);
    close(p0[0], p1[0], 1e-12); close(p0[1], p1[1], 1e-12);
  }
});

test('segment-ellipse crossings agree with brute force', () => {
  let rng = 12345;
  const rnd = () => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let trial = 0; trial < 300; trial++) {
    const o = { a: 0.5 + rnd(), e: rnd() * 0.8, w: rnd() * TAU, M0: 0, dir: rnd() < 0.5 ? 1 : -1 };
    const ax = (rnd() - 0.5) * 4, ay = (rnd() - 0.5) * 4, bx = (rnd() - 0.5) * 4, by = (rnd() - 0.5) * 4;
    const exact = segmentOrbitCrossings(o, ax, ay, bx, by);
    // brute force: sign changes of the line function along E, then check segment parameter
    const N = 20000; let count = 0;
    const nx = -(by - ay), ny = bx - ax;
    let prev = null;
    for (let i = 0; i <= N; i++) {
      const p = positionFromE(o, (i / N) * TAU);
      const f = nx * (p[0] - ax) + ny * (p[1] - ay);
      if (prev !== null && (f < 0) !== (prev.f < 0)) {
        const s = ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2);
        if (s > 1e-3 && s < 1 - 1e-3) count++;
        else if (s > 0 && s < 1) count = -1e9; // ambiguous near endpoint, skip
      }
      prev = { f };
    }
    if (count >= 0) assert.equal(exact.length, count, `trial ${trial}`);
    for (const c of exact) {
      const p = positionFromE(o, c.E);
      close(p[0], c.x, 1e-12);
      const f = nx * (p[0] - ax) + ny * (p[1] - ay);
      close(f, 0, 1e-10);
    }
  }
});

function makeDoc(mode, extra = {}) {
  const M = 6.7e9;
  const GM = G * M;
  const planets = [
    { a: 0.9, e: 0, w: 0, M0: 0.3, dir: 1, radius: 0.015, massRatio: 1e-9 },
    { a: 0.55, e: 0.3, w: 1.2, M0: 2.0, dir: 1, radius: 0.015, massRatio: 1e-9 },
    { a: 0.3, e: 0.1, w: 4.0, M0: 5.0, dir: -1, radius: 0.015, massRatio: 1e-9 },
  ];
  const strings = [];
  for (let i = 0; i < 24; i++) {
    const th = (i / 24) * TAU + 0.05;
    const r0 = 0.2 + 0.03 * (i % 5), r1 = 1.05 - 0.02 * (i % 3);
    strings.push({ x1: r0 * Math.cos(th), y1: r0 * Math.sin(th), x2: r1 * Math.cos(th + 0.1), y2: r1 * Math.sin(th + 0.1) });
  }
  return { star: { mass: M, radius: 0.04 }, planets, strings, dynamics: { mode, ...extra }, GM };
}

test('Kepler events are exactly periodic and land on the strings', () => {
  const doc = makeDoc('kepler');
  const d = new Dynamics(doc);
  const P0 = period(d.GM, 0.9);
  const ev = d.events(0, P0 * 3);
  assert.ok(ev.length > 50);
  for (const e of ev) {
    const p = d.planets[e.planet], s = doc.strings[e.string];
    const pos = positionAt(p, d.GM, e.u);
    const x = s.x1 + e.s * (s.x2 - s.x1), y = s.y1 + e.s * (s.y2 - s.y1);
    close(pos[0], x, 1e-10); close(pos[1], y, 1e-10);
  }
  // windowed queries concatenate to the same list
  const parts = [];
  for (let u = 0; u < P0 * 3; u += 0.0137) d.events(u, Math.min(u + 0.0137, P0 * 3), parts);
  assert.equal(parts.length, ev.length);
  parts.forEach((e, i) => close(e.u, ev[i].u, 1e-12));
});

test('spiral mode with an infinite timescale reproduces Kepler crossings', () => {
  const k = new Dynamics(makeDoc('kepler'));
  const s = new Dynamics(makeDoc('spiral', { law: 'drag', timescale: 1e15, direction: -1 }));
  const a = k.events(0, 20), b = [];
  for (let u = 0; u < 20; u += 0.05) s.events(u, Math.min(u + 0.05, 20), b);
  assert.equal(b.length, a.length);
  a.forEach((e, i) => { close(b[i].u, e.u, 1e-8); assert.equal(b[i].string, e.string); assert.equal(b[i].planet, e.planet); });
});

test('spiral mean anomaly is the integral of the mean motion', () => {
  for (const law of ['drag', 'gw']) {
    const d = new Dynamics(makeDoc('spiral', { law, timescale: 40, direction: -1 }));
    const p = d.planets[0];
    const h = 1e-4;
    for (const u of [0.5, 5, 20]) {
      const e0 = d._spiralElements(p, u - h), e1 = d._spiralElements(p, u + h), em = d._spiralElements(p, u);
      close((e1.M - e0.M) / (2 * h), meanMotion(d.GM, em.a), 1e-6, law);
    }
    if (law === 'gw') {
      // da/du = -beta / a^3
      const em = d._spiralElements(p, 3), e0 = d._spiralElements(p, 3 - h), e1 = d._spiralElements(p, 3 + h);
      close((e1.a - e0.a) / (2 * h), -d.beta / em.a ** 3, 1e-8);
    }
  }
});

test('N-body with negligible planet masses reproduces Kepler crossings', () => {
  const k = new Dynamics(makeDoc('kepler'));
  const n = new Dynamics(makeDoc('nbody'));
  const a = k.events(0, 30), b = [];
  for (let u = 0; u < 30; u += 0.1) n.events(u, Math.min(u + 0.1, 30), b);
  assert.equal(b.length, a.length);
  a.forEach((e, i) => { close(b[i].u, e.u, 2e-6); assert.equal(b[i].string, e.string); });
});

test('N-body conserves energy for massive interacting planets', () => {
  const doc = makeDoc('nbody');
  doc.planets = [
    { a: 1.0, e: 0.02, w: 0, M0: 0.3, dir: 1, radius: 0.015, massRatio: 3e-3 },
    { a: 0.62, e: 0.05, w: 1.2, M0: 2.0, dir: 1, radius: 0.015, massRatio: 3e-3 },
    { a: 0.38, e: 0.03, w: 4.0, M0: 5.0, dir: 1, radius: 0.015, massRatio: 3e-3 },
  ];
  const d = new Dynamics(doc);
  const P = period(d.GM, 0.9);
  const st = {};
  d.stateAt(P * 60, st);
  assert.equal(d.collisions || 0, 0);
  assert.ok(d.energyError() < 1e-8, `energy error ${d.energyError()}`);
});
