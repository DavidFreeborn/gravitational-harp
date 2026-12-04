import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseABC } from '../src/music/abc.js';
import { compileScore } from '../src/compile/compiler.js';
import { planGroup, planEvents, KEY } from '../src/compile/factor.js';
import { SCORES } from '../src/presets/scores.js';
import { createScore, ticksPerBar, TPQ } from '../src/music/score.js';
import { stringProps } from '../src/physics/strings.js';
import { frequency } from '../src/music/pitch.js';
import { segmentOrbitCrossings } from '../src/physics/kepler.js';

const sameSet = (a, b) => {
  const A = new Set(a.map((e) => KEY(e.t, e.p))), B = new Set(b.map((e) => KEY(e.t, e.p)));
  return A.size === B.size && [...A].every((k) => B.has(k));
};

test('factorisation: AABB form becomes two planets on one orbit', () => {
  const A = [60, 62, 64, 65, 67, 65, 64, 62], B = [69, 67, 65, 64, 62, 64, 65, 67];
  const ev = [];
  A.forEach((p, i) => { ev.push({ t: i, p, part: 0 }, { t: 8 + i, p, part: 0 }); });
  B.forEach((p, i) => { ev.push({ t: 16 + i, p, part: 0 }, { t: 24 + i, p, part: 0 }); });
  const pl = planGroup(ev, 32)[0];
  assert.equal(pl.offsets.length, 2);
  assert.equal(pl.strings.length, 16);
  assert.ok(sameSet(planEvents(pl, 32), ev));
});

test('factorisation: periodic chords spread over a longer orbit', () => {
  const ev = [];
  for (let b = 0; b < 16; b++) {
    ev.push({ t: b * 3, p: b % 2 ? 50 : 43, part: 0 });
    for (const p of b % 2 ? [57, 61, 66] : [59, 62, 66]) ev.push({ t: b * 3 + 1, p, part: 0 });
  }
  const pl = planGroup(ev, 48)[0];
  assert.equal(pl.strings.length, 8);
  assert.ok(pl.offsets.length >= 3);
  assert.ok(sameSet(planEvents(pl, 48), ev));
  // strings on one orbit never coincide in time
  assert.equal(new Set(pl.strings.map((s) => s.t)).size, pl.strings.length);
});

for (const preset of SCORES) {
  test(`preset "${preset.title}" compiles to an exact, physically valid harp`, () => {
    const score = parseABC(preset.abc);
    const { doc, report } = compileScore(score);
    assert.equal(report.failures.length, 0);
    assert.ok(report.verification.ok, JSON.stringify(report.verification).slice(0, 300));
    assert.ok(report.verification.maxTimingError < 1e-9);
    for (const s of doc.strings) {
      const p = stringProps(s);
      // every string sounds its note exactly and is not over-stressed
      assert.ok(Math.abs(p.f1 / frequency(s.note, doc.tuning) - 1) < 1e-9);
      assert.ok(p.stressRatio <= 0.651);
      // each string is crossed by exactly one orbit, exactly once
      const hits = new Set();
      for (const pl of doc.planets) {
        const c = segmentOrbitCrossings(pl, s.x1, s.y1, s.x2, s.y2);
        if (c.length) { assert.equal(c.length, 1); hits.add([pl.a, pl.e, pl.w].join()); }
      }
      assert.equal(hits.size, 1);
    }
    assert.ok(report.ms < 3000);
  });
}

test('compiler: random scores (fuzz) always verify', () => {
  let seed = 4242;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 40; k++) {
    const meter = [[4, 4], [3, 4], [6, 8], [2, 4]][Math.floor(rnd() * 4)];
    const bars = 1 + Math.floor(rnd() * 6);
    const bar = ticksPerBar(meter);
    const grid = [TPQ, TPQ / 2, TPQ / 4][Math.floor(rnd() * 3)];
    const parts = [];
    for (let i = 0, n = 1 + Math.floor(rnd() * 4); i < n; i++) {
      const notes = [];
      const lo = 40 + Math.floor(rnd() * 30);
      for (let t = 0; t < bar * bars; t += grid) if (rnd() < 0.5) {
        const chord = rnd() < 0.1 ? 2 : 1;
        for (let c = 0; c < chord; c++) notes.push({ t, d: grid, p: lo + Math.floor(rnd() * 14) + 4 * c });
      }
      if (!notes.length) notes.push({ t: 0, d: grid, p: 60 });
      parts.push({ name: 'P' + i, level: 1, notes });
    }
    const score = createScore({ meter, bars, bpm: 90, parts });
    const { report } = compileScore(score);
    assert.ok(report.verification.ok && !report.failures.length, `case ${k}`);
  }
});

test('compiler: extreme range and single notes', () => {
  for (const notes of [[{ t: 0, d: 480, p: 60 }], [{ t: 0, d: 480, p: 24 }, { t: 480, d: 480, p: 108 }, { t: 960, d: 480, p: 36 }]]) {
    const { report } = compileScore(createScore({ bars: 1, parts: [{ name: 'a', notes }] }));
    assert.ok(report.verification.ok);
  }
});

test('every preset string is a well-made string: safe stress, firm tension, small inharmonicity', async () => {
  const { SYSTEMS } = await import('../src/presets/systems.js');
  const docs = [...SCORES.map((p) => compileScore(parseABC(p.abc)).doc), ...SYSTEMS.map((s) => s.build())];
  for (const doc of docs) {
    for (const s of doc.strings) {
      const p = stringProps(s);
      assert.ok(p.stressRatio <= 0.65, `${doc.title}: stress ${p.stressRatio}`);
      assert.ok(s.T >= 15, `${doc.title}: tension ${s.T}`);
      assert.ok(p.B <= 2e-3, `${doc.title}: B ${p.B}`);
    }
  }
});
