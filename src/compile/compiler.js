// Score -> gravitational harp.
//
// 1. Events are grouped (initially by part). Each group is given the cheapest
//    orbit plan (factor.js): orbit period P, planet offsets, string times.
// 2. Groups are merged when one orbit can carry their union more cheaply
//    (canons, rounds, doublings), and periods are re-chosen jointly so that
//    orbits are not too small and do not crowd one another.
// 3. Geometry: Kepler's third law fixes each semi-major axis from its period.
//    Groups that share a period share a semi-major axis; they are separated
//    as a rosette of confocal ellipses whose eccentricity and phases are
//    optimised for clearance between strings, orbits and planets.
// 4. Each string is a straight segment through the point where its planet must
//    be at the note time, chosen from candidate lengths, tilts and pluck
//    positions so that it crosses its own orbit exactly once and no other
//    orbit or string. Material, diameter, winding and tension are then
//    designed to sound the exact pitch at that length.
// 5. The result is verified by computing every crossing in closed form and
//    comparing it with the score.

import { planGroup, splitLanes, KEY } from './factor.js';
import { scoreEvents, secondsPerTick, ticksPerBar, beatTicks } from '../music/score.js';
import { frequency, keyFifths, noteName } from '../music/pitch.js';
import { designString, preferredLength, maxLengthForFrequency } from '../physics/strings.js';
import { G, TAU, positionFromE, solveKepler, segmentOrbitCrossings, distanceToOrbit, meanMotion } from '../physics/kepler.js';
import { segmentSegmentDistance, pointSegmentDistance } from '../physics/geometry.js';
import { Dynamics } from '../physics/dynamics.js';

const W_PLANET = 2.5, W_ORBIT = 5, W_SAME = 40, W_CLOSE = 12, W_MIX = 10, W_REGISTER = 0.06;
const STAR_R = 0.05;        // normalised units (outermost semi-major axis = 1)
const PLANET_R = 0.016;
const MIN_A = 0.2;          // smallest admissible semi-major axis
const MAX_MULT = 6;         // an orbit may last up to six loops

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- grouping

function majority(list) {
  const c = new Map();
  for (const x of list) c.set(x, (c.get(x) || 0) + 1);
  let best = list[0], n = -1;
  for (const [k, v] of c) if (v > n) { n = v; best = k; }
  return best;
}

function choosePlans(groups, L, score) {
  // initial plans, splitting groups that no single orbit can carry
  const expanded = [];
  for (const g of groups) {
    const plans = planGroup(g.events, L, { wp: W_PLANET, wo: W_ORBIT });
    if (plans.length) expanded.push({ ...g, plans });
    else for (const lane of splitLanes(g.events)) {
      const lp = planGroup(lane, L, { wp: W_PLANET, wo: W_ORBIT });
      if (!lp.length) throw new Error('A part could not be assigned to an orbit');
      expanded.push({ events: lane, parts: g.parts, plans: lp, raw: lane });
    }
  }
  // greedy merging: whole set, groups with identical note content (canons,
  // rounds), and pairs; accept the merge with the largest saving
  const sig = (g) => g.sig || (g.sig = g.raw.map((e) => e.p).sort((a, b) => a - b).join(','));
  let guard = 0;
  while (expanded.length > 1 && guard++ < 20) {
    const cands = [];
    const idx = expanded.map((_, i) => i);
    if (expanded.length <= 8) cands.push(idx);
    const bySig = new Map();
    for (const i of idx) { const k = sig(expanded[i]); if (!bySig.has(k)) bySig.set(k, []); bySig.get(k).push(i); }
    for (const list of bySig.values()) if (list.length > 1 && list.length < expanded.length) cands.push(list);
    for (let i = 0; i < expanded.length; i++) for (let j = i + 1; j < expanded.length; j++) cands.push([i, j]);
    let best = null;
    for (const c of cands) {
      const union = dedupe(c.flatMap((i) => expanded[i].events));
      const plans = planGroup(union, L, { wp: W_PLANET, wo: W_ORBIT });
      if (!plans.length) continue;
      // merging different material hides the voices: only worthwhile for large savings
      const kinds = new Set(c.map((i) => sig(expanded[i]))).size;
      const gain = c.reduce((acc, i) => acc + expanded[i].plans[0].cost, 0) - plans[0].cost - W_MIX * (kinds - 1);
      if (gain > 0.5 && (!best || gain > best.gain)) best = { c, gain, plans, union };
    }
    if (!best) break;
    const members = best.c.map((i) => expanded[i]);
    const merged = {
      events: best.union, parts: [...new Set(members.flatMap((m) => m.parts))], plans: best.plans,
      raw: members.flatMap((m) => m.raw),
    };
    const keep = expanded.filter((_, i) => !best.c.includes(i));
    expanded.length = 0;
    expanded.push(merged, ...keep);
  }
  // joint choice of periods by branch and bound: distinct, well-separated
  // orbits where possible, no orbit too small relative to the largest
  const assign = (Pref) => {
    const minP = Pref * Math.pow(MIN_A, 1.5);
    const options = expanded.map((g) => {
      const plans = planGroup(g.events, L, { wp: W_PLANET, wo: W_ORBIT, minP, Pref, maxMult: MAX_MULT });
      const meanPitch = g.events.reduce((acc, e) => acc + e.p, 0) / g.events.length;
      const byP = new Map();
      for (const pl of plans) {
        const c = pl.cost + W_REGISTER * (meanPitch - 62) * Math.log2(pl.P / L);
        if (!byP.has(pl.P) || c < byP.get(pl.P).c) byP.set(pl.P, { pl, c });
      }
      return [...byP.values()].sort((a, b) => a.c - b.c).slice(0, 7);
    });
    const order = options.map((_, i) => i).sort((a, b) => options[a].length - options[b].length);
    let best = null, bestCost = Infinity;
    const chosen = new Array(expanded.length);
    let nodes = 0;
    const pairCost = (P1, P2) => {
      if (P1 === P2) return W_SAME;
      const r = Math.cbrt((Math.max(P1, P2) / Math.min(P1, P2)) ** 2);
      return r < 1.16 ? (W_CLOSE * (1.16 - r)) / 0.16 : 0;
    };
    const dfs = (k, acc) => {
      if (acc >= bestCost || ++nodes > 200000) return;
      if (k === order.length) { bestCost = acc; best = chosen.slice(); return; }
      const gi = order[k];
      for (const o of options[gi]) {
        let c = acc + o.c;
        for (let m = 0; m < k; m++) c += pairCost(o.pl.P, chosen[order[m]].pl.P);
        chosen[gi] = o;
        dfs(k + 1, c);
      }
      chosen[gi] = undefined;
    };
    dfs(0, 0);
    return best.map((o) => o.pl);
  };
  let choice = assign(L * MAX_MULT);
  for (let iter = 0; iter < 3; iter++) {
    const Pref = Math.max(...choice.map((p) => p.P));
    const next = assign(Pref);
    const same = next.every((p, i) => p.P === choice[i].P && p.q === choice[i].q);
    choice = next;
    if (same) break;
  }
  return expanded.map((g, i) => ({ ...g, plan: choice[i] }));
}

function dedupe(events) {
  const seen = new Map();
  for (const e of events) { const k = KEY(e.t, e.p); if (!seen.has(k)) seen.set(k, e); }
  return [...seen.values()].sort((a, b) => a.t - b.t || a.p - b.p);
}

// ---------------------------------------------------------------- geometry helpers

function radiusAt(o, theta) {
  // polar equation about the focus (dir = +1)
  return (o.a * (1 - o.e * o.e)) / (1 + o.e * Math.cos(theta - o.w));
}
function flightCos(o, theta) {
  const nu = theta - o.w;
  const t = (o.e * Math.sin(nu)) / (1 + o.e * Math.cos(nu));
  return 1 / Math.sqrt(1 + t * t);
}
function posAtPhase(o, frac, out = [0, 0]) {
  // frac = fraction of the period elapsed since u = 0
  return positionFromE(o, solveKepler(o.M0 + TAU * frac, o.e), out);
}

// ---------------------------------------------------------------- main

export function compileScore(score, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const L = score.length;
  const spt = secondsPerTick(score);
  const tuning = opts.tuning || { system: 'equal', a4: 440, tonic: score.key?.tonic || 0 };
  const tilt = ((opts.tiltDeg ?? 24) * Math.PI) / 180;
  const raw = scoreEvents(score);
  if (!raw.length) throw new Error('The score has no notes');
  const events = dedupe(raw);
  const byPart = new Map();
  for (const e of events) { if (!byPart.has(e.part)) byPart.set(e.part, []); byPart.get(e.part).push(e); }
  const rawByPart = new Map();
  for (const e of raw) { if (!rawByPart.has(e.part)) rawByPart.set(e.part, []); rawByPart.get(e.part).push(e); }
  const groups0 = [...byPart.entries()].map(([part, ev]) => ({ events: ev, parts: [part], raw: rawByPart.get(part) }));
  const groups = choosePlans(groups0, L, score);

  // ---- orbit sizes
  const Pmax = Math.max(...groups.map((g) => g.plan.P));
  groups.forEach((g, i) => { g.id = i; g.a = Math.cbrt((g.plan.P / Pmax) ** 2); });
  // order: outermost first
  groups.sort((x, y) => y.a - x.a || y.plan.strings.length - x.plan.strings.length);
  groups.forEach((g, i) => { g.id = i; });

  // ---- orbits: circles, or rosettes for shared periods
  const clusters = new Map();
  for (const g of groups) { if (!clusters.has(g.plan.P)) clusters.set(g.plan.P, []); clusters.get(g.plan.P).push(g); }
  for (const g of groups) g.orbit = { a: g.a, e: 0, w: 0, M0: Math.PI / 2, dir: 1 };
  const rand = rng(1234567);
  const clusterList = [...clusters.values()].sort((A, B) => B.length - A.length);
  // phase of each string within its orbit period
  for (const g of groups) g.fracs = g.plan.strings.map((s) => s.t / g.plan.P);
  // ---- physical scale
  const freqs = [];
  for (const g of groups) for (const s of g.plan.strings) freqs.push(frequency(s.p, tuning));
  const prefs = freqs.map((f) => preferredLength(f)).sort((a, b) => a - b);
  const median = prefs[Math.floor(prefs.length / 2)];
  // metres per normalised unit: strings of typical pitch about 0.2 long, but the
  // highest note must still fit a string comfortably longer than the planet gap
  const fMax = Math.max(...freqs);
  const S = Math.max(0.3, Math.min(4, median / 0.2, maxLengthForFrequency(fMax) / 0.075));

  // ---- geometry and strings, retried with larger eccentricities if needed
  let bestAttempt = null;
  for (const eMin of [0.26, 0.34, 0.42, 0.18]) {
    for (const g of groups) g.orbit = { a: g.a, e: 0, w: 0, M0: Math.PI / 2, dir: 1 };
    let shaped = false;
    for (const cl of clusterList) if (cl.length > 1) { optimiseRosette(cl, groups, rand, L, eMin); shaped = true; }
    for (const cl of clusterList) if (cl.length === 1 && overlapsAny(cl[0], groups)) { optimiseRosette(cl, groups, rand, L, Math.min(eMin, 0.14)); shaped = true; }
    const attempt = placeAll(groups, tuning, S, tilt);
    if (!bestAttempt || attempt.failures.length < bestAttempt.failures.length) {
      bestAttempt = { ...attempt, orbits: groups.map((g) => ({ ...g.orbit })) };
    }
    if (!attempt.failures.length || !shaped) break;
  }
  groups.forEach((g, i) => { g.orbit = bestAttempt.orbits[i]; g.strings = bestAttempt.byGroup[i]; });
  const placed = bestAttempt.placed;
  const failures = bestAttempt.failures;

  // ---- assemble document in SI units
  const Pmax_s = Pmax * spt;
  const GM = (TAU * TAU * S * S * S) / (Pmax_s * Pmax_s);
  const doc = {
    format: 'gravitational-harp', version: 1,
    title: score.title || 'Untitled',
    star: { mass: GM / G, radius: STAR_R * S },
    dynamics: { mode: 'kepler', law: 'drag', timescale: 240, direction: -1 },
    tuning,
    sound: opts.sound || null,
    planets: [],
    strings: [],
    score,
    loop: { seconds: L * spt, ticks: L },
  };
  const parts = score.parts;
  groups.forEach((g) => {
    const o = g.orbit;
    const plan = g.plan;
    const planetParts = plan.offsets.map((off) => {
      const ps = [];
      for (const s of plan.strings) {
        const t = (s.t + off) % plan.P;
        for (const e of g.events) if (e.p === s.p && e.t % plan.P === t) ps.push(e.part);
      }
      return ps.length ? majority(ps) : g.parts[0];
    });
    plan.offsets.forEach((off, k) => {
      const part = planetParts[k];
      doc.planets.push({
        a: o.a * S, e: o.e, w: o.w, M0: wrap(o.M0 - (TAU * off) / plan.P), dir: 1,
        radius: PLANET_R * S, massRatio: 1e-9,
        depth: 2e-3 * (parts[part]?.level ?? 1), part, group: g.id,
      });
    });
  });
  for (const s of placed) {
    const x1 = s.x1 * S, y1 = s.y1 * S, x2 = s.x2 * S, y2 = s.y2 * S;
    const l = Math.hypot(x2 - x1, y2 - y1);
    const des = designString(s.freq, l);
    doc.strings.push({ x1, y1, x2, y2, material: des.material, d: des.d, T: des.T, w: des.w, note: s.note, group: s.group });
  }
  doc.strings.forEach((s, i) => { s.id = i + 1; });
  doc.planets.forEach((p, i) => { p.id = i + 1; });

  // ---- verification
  const verification = verifyDoc(doc, score);
  const report = {
    orbits: groups.map((g) => ({
      period: g.plan.P, bars: g.plan.P / ticksPerBar(score.meter), planets: g.plan.offsets.length,
      strings: g.strings.length, parts: g.parts, eccentricity: g.orbit.e, repeat: g.plan.p0, q: g.plan.q, F: g.plan.F,
      events: g.events.length,
    })),
    planets: doc.planets.length, strings: doc.strings.length, notes: events.length,
    scale: S, failures, verification,
    ms: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
  };
  doc.report = report;
  return { doc, report };
}

function wrap(x) { x %= TAU; return x < 0 ? x + TAU : x; }

// Uniform grid of placed strings for fast proximity tests.
class PlacedGrid {
  constructor(cell = 0.06) { this.cell = cell; this.map = new Map(); this.list = []; }
  _keys(x1, y1, x2, y2, pad) {
    const c = this.cell, out = [];
    const gx0 = Math.floor((Math.min(x1, x2) - pad) / c), gx1 = Math.floor((Math.max(x1, x2) + pad) / c);
    const gy0 = Math.floor((Math.min(y1, y2) - pad) / c), gy1 = Math.floor((Math.max(y1, y2) + pad) / c);
    for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) out.push(gx * 92821 + gy);
    return out;
  }
  push(s) {
    this.list.push(s);
    for (const k of this._keys(s.x1, s.y1, s.x2, s.y2, 0)) { let l = this.map.get(k); if (!l) this.map.set(k, (l = [])); l.push(s); }
  }
  near(x1, y1, x2, y2, pad) {
    const seen = new Set();
    for (const k of this._keys(x1, y1, x2, y2, pad)) { const l = this.map.get(k); if (l) for (const s of l) seen.add(s); }
    return seen;
  }
  get length() { return this.list.length; }
  [Symbol.iterator]() { return this.list[Symbol.iterator](); }
}

function placeAll(groups, tuning, S, tilt) {
  const placed = new PlacedGrid();
  const allOrbits = groups.map((g) => g.orbit);
  let maxExtent = 0;
  for (const g of groups) maxExtent = Math.max(maxExtent, g.orbit.a * (1 + g.orbit.e));
  const fieldR = maxExtent + 0.45;
  const failures = [];
  const byGroup = groups.map(() => []);
  const order = [...groups].sort((x, y) => roomOf(x, groups) - roomOf(y, groups));
  for (const g of order) {
    g.plan.strings.forEach((s, si) => {
      const f = frequency(s.p, tuning);
      const target = Math.min(0.48, Math.max(0.07, preferredLength(f) / S));
      const X = posAtPhase(g.orbit, g.fracs[si]);
      let seg = placeString(g, X, target, tilt, allOrbits, placed, fieldR, maxLengthForFrequency(f) / S, false);
      if (!seg) seg = placeString(g, X, target, tilt, allOrbits, placed, fieldR, maxLengthForFrequency(f) / S, true);
      if (!seg) { failures.push({ group: g.id, t: s.t, p: s.p }); return; }
      const str = { ...seg, group: g.id, note: s.p, freq: f };
      placed.push(str);
      byGroup[groups.indexOf(g)].push(str);
    });
  }
  return { placed: placed.list, failures, byGroup };
}

function roomOf(g, groups) {
  let room = Infinity;
  for (const h of groups) if (h !== g) room = Math.min(room, Math.abs(h.orbit.a - g.orbit.a) + 0.001);
  return room / Math.max(1, g.plan.strings.length / 40);
}

function overlapsAny(g, groups) {
  return groups.some((h) => h !== g && Math.abs(h.a - g.a) < 0.08);
}

// Optimise eccentricity and phases of a set of groups sharing one period.
// The member with most strings keeps a circular orbit; the others become
// confocal ellipses of the same semi-major axis (hence the same period),
// with periapses spread evenly. A lone circular orbit that crowds another
// one may also be given a modest eccentricity.
function optimiseRosette(cluster, groups, rand, L, eMin = 0.22) {
  cluster.sort((x, y) => y.plan.strings.length - x.plan.strings.length);
  const n = cluster.length;
  const others = groups.filter((g) => !cluster.includes(g));
  const a = cluster[0].a;
  const innerLimit = Math.max(STAR_R + 0.1, ...others.filter((o) => o.a < a).map((o) => o.orbit.a * (1 + o.orbit.e) + 0.07));
  const outerLimit = Math.min(...others.filter((o) => o.a > a).map((o) => o.orbit.a * (1 - o.orbit.e) - 0.07), Infinity);
  let eMax = Math.min(0.45, 1 - innerLimit / a, outerLimit < Infinity ? outerLimit / a - 1 : 0.45);
  if (n === 1) eMax = Math.min(eMax, 0.2);
  const eChoices = [];
  const lo = Math.min(eMin, eMax);
  for (let e = lo; e <= Math.max(lo, eMax) + 1e-9; e += 0.04) eChoices.push(e);
  const ell = n === 1 ? [0] : cluster.map((_, k) => k).slice(1);
  const P = cluster[0].plan.P;
  const samples = 160;
  const orbitOf = (k, params) => {
    const i = ell.indexOf(k);
    if (i < 0) return { a, e: 0, w: 0, M0: params.M0[k], dir: 1 };
    return { a, e: params.e, w: params.w0 + (TAU * i) / ell.length, M0: params.M0[k], dir: 1 };
  };
  const evalAll = (params) => {
    cluster.forEach((g, k) => { g.orbit = orbitOf(k, params); });
    let clearMin = Infinity, clearSum = 0, cnt = 0;
    const X = [0, 0];
    for (const g of cluster) {
      g.fracs.forEach((fr) => {
        posAtPhase(g.orbit, fr, X);
        const r = Math.hypot(X[0], X[1]);
        const th = Math.atan2(X[1], X[0]);
        let c = r - STAR_R - 0.03;
        for (const h of groups) {
          if (h === g) continue;
          const d = Math.abs(r - radiusAt(h.orbit, th)) * flightCos(h.orbit, th);
          if (d < c) c = d;
        }
        clearMin = Math.min(clearMin, c);
        clearSum += Math.min(c, 0.12);
        cnt++;
      });
    }
    let sepMin = Infinity;
    const pos = [];
    for (let s = 0; s < samples; s++) {
      const frac = s / samples;
      pos.length = 0;
      for (const g of groups) {
        const ratio = P / g.plan.P;
        for (const off of g.plan.offsets) pos.push(posAtPhase(g.orbit, frac * ratio - off / g.plan.P, [0, 0]));
      }
      for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) {
        const d = Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1]);
        if (d < sepMin) sepMin = d;
      }
    }
    return 14 * Math.min(clearMin, 0.06) + 4 * Math.min(sepMin, 5 * PLANET_R) + (0.8 * clearSum) / Math.max(1, cnt) - 0.08 * params.e;
  };
  let best = null;
  const steps = 36;
  for (const e of eChoices) {
    const params = { e, w0: -Math.PI / 2, M0: cluster.map((_, k) => wrap(Math.PI / 2 + (TAU * k) / n)) };
    let score = evalAll(params);
    for (let round = 0; round < 2; round++) {
      for (let k = 0; k < n; k++) {
        let bestM = params.M0[k], bestS = score;
        for (let s = 0; s < steps; s++) {
          params.M0[k] = (TAU * s) / steps + 0.03 * rand();
          const sc = evalAll(params);
          if (sc > bestS) { bestS = sc; bestM = params.M0[k]; }
        }
        params.M0[k] = bestM;
        score = bestS;
      }
    }
    if (!best || score > best.score) best = { score, params: { e, w0: params.w0, M0: [...params.M0] } };
  }
  cluster.forEach((g, k) => { g.orbit = orbitOf(k, best.params); });
}

// Find a segment through X crossing only its own orbit.
function placeString(g, X, target, tilt, orbits, placed, fieldR, maxLen, relaxed = false) {
  const own = g.orbit;
  const r = Math.hypot(X[0], X[1]);
  const rx = X[0] / r, ry = X[1] / r;
  const tvec = orbitTangent(own, X); // direction of motion
  const candidates = [];
  const lens = relaxed ? [0.5, 0.4, 0.32, 0.25, 0.2, 0.16, 0.12, 0.09, 0.07] : [1, 0.88, 0.77, 0.67, 0.58, 0.5, 0.42, 0.35, 0.29, 0.24];
  // room along the radial line, inward (to the next orbit or the star) and outward
  let inward = r - STAR_R - 0.04, outward = 0.5;
  for (const o of orbits) {
    if (o === own) continue;
    const ro = radiusAt(o, Math.atan2(X[1], X[0]));
    if (ro < r) inward = Math.min(inward, r - ro); else outward = Math.min(outward, ro - r);
  }
  const bStar = Math.min(0.62, Math.max(0.22, inward / (inward + outward)));
  const betas = [...new Set([bStar, bStar + 0.08, bStar - 0.08, bStar + 0.16, bStar - 0.16, 0.5, 0.3, 0.7].map((b) => Math.round(Math.min(0.78, Math.max(0.18, b)) * 100) / 100))];
  const K = relaxed ? 40 : 16;
  for (let k = 0; k <= K; k++) {
    const da = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * ((relaxed ? 4.5 : 7) * Math.PI) / 180;
    const alpha = -tilt + da;
    if (Math.abs(alpha) > ((relaxed ? 85 : 72) * Math.PI) / 180) continue;
    const ux = rx * Math.cos(alpha) - ry * Math.sin(alpha);
    const uy = rx * Math.sin(alpha) + ry * Math.cos(alpha);
    const sinCross = Math.abs(ux * tvec[1] - uy * tvec[0]);
    if (sinCross < Math.sin(((relaxed ? 20 : 28) * Math.PI) / 180)) continue;
    for (const lf of lens) {
      const l = Math.min(relaxed ? Math.max(target, 0.2) * lf : target * lf, 0.95 * maxLen);
      if (l < Math.min(relaxed ? 0.03 : 0.045, 0.9 * maxLen)) continue;
      for (const b of betas) {
        const cost = 2 * Math.abs(Math.log(l / target)) + (4 * Math.abs(da)) / (Math.PI / 4) + 1.2 * Math.abs(b - bStar);
        candidates.push({ cost, ux, uy, l, b });
      }
    }
  }
  candidates.sort((x, y) => x.cost - y.cost);
  const pegClear = (relaxed ? 1.25 : 1.5) * PLANET_R;
  for (const c of candidates) {
    const x1 = X[0] - c.b * c.l * c.ux, y1 = X[1] - c.b * c.l * c.uy;
    const x2 = X[0] + (1 - c.b) * c.l * c.ux, y2 = X[1] + (1 - c.b) * c.l * c.uy;
    if (Math.hypot(x1, y1) > fieldR || Math.hypot(x2, y2) > fieldR) continue;
    if (pointSegmentDistance(0, 0, x1, y1, x2, y2) < STAR_R + 0.025) continue;
    let bad = false;
    for (const s of placed.near(x1, y1, x2, y2, 0.007)) {
      if (segmentSegmentDistance(x1, y1, x2, y2, s.x1, s.y1, s.x2, s.y2) < 0.007) { bad = true; break; }
    }
    if (bad) continue;
    // cheap radial test against other orbits first
    for (const o of orbits) {
      if (o === own) continue;
      const r1 = Math.hypot(x1, y1), r2 = Math.hypot(x2, y2);
      const rlo = Math.min(r1, r2, pointSegmentDistance(0, 0, x1, y1, x2, y2)), rhi = Math.max(r1, r2);
      if (rhi < o.a * (1 - o.e) - pegClear || rlo > o.a * (1 + o.e) + pegClear) continue;
      if (segmentOrbitCrossings(o, x1, y1, x2, y2).length) { bad = true; break; }
      if (distanceToOrbit(o, x1, y1, 64) < pegClear || distanceToOrbit(o, x2, y2, 64) < pegClear) { bad = true; break; }
    }
    if (bad) continue;
    if (segmentOrbitCrossings(own, x1, y1, x2, y2).length !== 1) continue;
    if (distanceToOrbit(own, x1, y1, 64) < pegClear || distanceToOrbit(own, x2, y2, 64) < pegClear) continue;
    return { x1, y1, x2, y2, beta: c.b };
  }
  return null;
}

function orbitTangent(o, X) {
  // velocity direction at the point of the orbit nearest X (X lies on it)
  const th = Math.atan2(X[1], X[0]) - o.w;
  // for a conic about the focus: r = p / (1 + e cos nu); dr/dnu = r e sin nu / (1 + e cos nu)
  const r = Math.hypot(X[0], X[1]);
  const drdn = (r * o.e * Math.sin(th)) / (1 + o.e * Math.cos(th));
  const thAbs = th + o.w;
  // tangent = dr/dnu * rhat + r * thetahat
  const tx = drdn * Math.cos(thAbs) - r * Math.sin(thAbs);
  const ty = drdn * Math.sin(thAbs) + r * Math.cos(thAbs);
  const n = Math.hypot(tx, ty);
  return [tx / n, ty / n];
}

// Compare the closed-form crossing events of a document with its score.
export function verifyDoc(doc, score) {
  const spt = secondsPerTick(score);
  const L = score.length;
  const dyn = new Dynamics({ ...doc, dynamics: { mode: 'kepler' } });
  // over the full super-period (orbits may last several loops); every loop must match
  const P = Math.max(...doc.planets.map((p) => TAU / meanMotion(G * doc.star.mass, p.a)));
  const loops = Math.max(1, Math.min(12, Math.round(P / (L * spt))));
  const T = L * spt * loops;
  const evs = dyn.events(-1e-9, T - 1e-9);
  const expected = new Map();
  for (const e of dedupe(scoreEvents(score))) expected.set(KEY(e.t, e.p), loops);
  const got = new Map();
  let maxErr = 0;
  const extra = [];
  for (const e of evs) {
    const tick = Math.round(e.u / spt);
    maxErr = Math.max(maxErr, Math.abs(e.u - tick * spt));
    const k = KEY(((tick % L) + L) % L, doc.strings[e.string].note);
    got.set(k, (got.get(k) || 0) + 1);
    if (!expected.has(k)) extra.push({ t: tick, p: doc.strings[e.string].note });
  }
  const missing = [];
  for (const k of expected.keys()) if (!got.has(k)) missing.push({ t: Math.floor(k / 128), p: k % 128 });
  const doubled = [...got.values()].filter((v) => v > loops).length;
  for (const [k, v] of got) if (v < loops && expected.has(k)) missing.push({ t: Math.floor(k / 128), p: k % 128 });
  return { ok: !missing.length && !extra.length && !doubled && maxErr < 1e-6, missing, extra, doubled, maxTimingError: maxErr, events: evs.length, loops };
}

export function describeReport(report, score) {
  const bar = ticksPerBar(score.meter);
  const beat = beatTicks(score.meter);
  const fmt = (t) => {
    if (t % bar === 0) { const b = t / bar; return b === 1 ? '1 bar' : `${b} bars`; }
    if (t % beat === 0) { const b = t / beat; return b === 1 ? '1 beat' : `${b} beats`; }
    return `${(t / beat).toFixed(2)} beats`;
  };
  return report.orbits.map((o) => {
    const bits = [`period ${fmt(o.period)}`, `${o.planets} planet${o.planets > 1 ? 's' : ''}`, `${o.strings} string${o.strings !== 1 ? 's' : ''}`];
    if (o.eccentricity > 0) bits.push(`e = ${o.eccentricity.toFixed(2)}`);
    const why = [];
    if (o.repeat < o.period && o.planets > 1) why.push(`pattern repeats every ${fmt(o.repeat)}`);
    if (o.F && o.F.length > 1) why.push(`repeated material ${o.F.length}×`);
    if (o.parts.length > 1) why.push(`${o.parts.length} parts share one orbit`);
    return { parts: [...o.parts].sort((a, b) => a - b).map((p) => score.parts[p]?.name || `Part ${p + 1}`), text: bits.join(' · '), why: why.join('; ') };
  });
}

export { noteName, keyFifths };
