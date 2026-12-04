// Combinatorics of the score-to-orbit problem.
//
// An orbit of period P (ticks) carrying planets at time offsets Phi and strings
// at orbital times S produces the events  S (+) Phi  (mod P): every planet plucks
// every string on its orbit. A group of score events E (a set of (time, pitch)
// pairs on the loop Z_L) can be played by one orbit exactly when, for some P | L,
// E is P-periodic and E mod P = S (+) Phi with all sums distinct. Strings on one
// orbit must sit at distinct orbital times (a planet cannot pluck two at once).
//
// We search for such factorisations in two stages:
//  1. periodicity: E has minimal period p0. Choose a planet spacing q (a multiple
//     of p0 dividing P); the subgroup H = q Z_P of offsets makes every lift of a
//     class of E mod q equivalent, so strings may be spread over the orbit to
//     separate simultaneous notes. j = P / q planets.
//  2. repetition: E mod q = A (+) F, with F = {0, d, ..., (r-1) d} found by chain
//     decomposition along +d (this captures AABB forms and canons), applied
//     greedily and recursively.
// Cost = strings + w_p * planets + w_o (one orbit), minimised.

export const KEY = (t, p) => t * 128 + p;

export function divisors(n) {
  const out = [];
  for (let d = 1; d * d <= n; d++) if (n % d === 0) { out.push(d); if (d * d !== n) out.push(n / d); }
  return out.sort((a, b) => a - b);
}

export function minimalPeriod(events, L) {
  const set = new Set(events.map((e) => KEY(e.t, e.p)));
  for (const d of divisors(L)) {
    if (d === L) return L;
    let ok = true;
    for (const e of events) { if (!set.has(KEY((e.t + d) % L, e.p))) { ok = false; break; } }
    if (ok) return d;
  }
  return L;
}

// Classes of a q-periodic event set on the loop Z_L: one representative per
// (t mod q, p), taking all lifts t + kL when q is not a divisor of L.
export function restrict(events, q, L = null) {
  const copies = L ? lcm(q, L) / L : 1;
  const map = new Map();
  for (const e of events) {
    for (let k = 0; k < copies; k++) {
      const t = (e.t + k * (L || 0)) % q;
      const key = KEY(t, e.p);
      let c = map.get(key);
      if (!c) map.set(key, (c = { t, p: e.p, parts: [] }));
      c.parts.push(e.part);
    }
  }
  return [...map.values()].sort((a, b) => a.t - b.t || a.p - b.p);
}

export function gcd(a, b) { while (b) [a, b] = [b, a % b]; return a; }
export function lcm(a, b) { return (a / gcd(a, b)) * b; }

// Exact tiling E = A (+) {0, d, ..., (r-1) d} in Z_q. Returns anchors A or null.
export function tile(events, q, d, r) {
  const map = new Map(events.map((e) => [KEY(e.t, e.p), e]));
  const next = (e) => map.get(KEY((e.t + d) % q, e.p));
  const prev = (e) => map.get(KEY((e.t - d + q) % q, e.p));
  const seen = new Set();
  const anchors = [];
  for (const e of events) {
    if (seen.has(e) || prev(e)) continue;
    // start of an open chain
    const chain = [];
    for (let x = e; x && !seen.has(x); x = next(x)) { seen.add(x); chain.push(x); }
    if (chain.length % r) return null;
    for (let i = 0; i < chain.length; i += r) anchors.push(chain[i]);
  }
  for (const e of events) {
    if (seen.has(e)) continue;
    // closed cycle
    const cyc = [];
    for (let x = e; x && !seen.has(x); x = next(x)) { seen.add(x); cyc.push(x); }
    if (cyc.length % r) return null;
    // choose the phase whose anchors are earliest in time
    let best = 0, bestScore = Infinity;
    for (let s = 0; s < r; s++) {
      let sc = 0;
      for (let i = s; i < cyc.length; i += r) sc += cyc[i].t;
      if (sc < bestScore) { bestScore = sc; best = s; }
    }
    for (let i = best; i < cyc.length; i += r) anchors.push(cyc[i]);
  }
  return anchors.sort((a, b) => a.t - b.t || a.p - b.p);
}

// Candidate shifts: differences between same-pitch events.
function candidateShifts(events, q) {
  const byPitch = new Map();
  for (const e of events) { if (!byPitch.has(e.p)) byPitch.set(e.p, []); byPitch.get(e.p).push(e.t); }
  const count = new Map();
  for (const ts of byPitch.values()) {
    for (let i = 0; i < ts.length; i++) for (let j = 0; j < ts.length; j++) {
      if (i === j) continue;
      const d = (ts[j] - ts[i] + q) % q;
      if (d) count.set(d, (count.get(d) || 0) + 1);
    }
  }
  // shifts supported by at least half of the events are worth testing
  const need = Math.max(2, Math.floor(events.length / 2));
  return [...count.entries()].filter(([, c]) => c >= need).sort((a, b) => b[1] - a[1]).map(([d]) => d).slice(0, 400);
}

// Greedy recursive factorisation of a class set in Z_q.
export function factorize(events, q, wp = 3, j = 1, depth = 0) {
  let best = { anchors: events, F: [0] };
  if (depth >= 3 || events.length < 4) return best;
  const baseCost = events.length;
  let bestGain = 0;
  for (const d of candidateShifts(events, q)) {
    for (const r of [2, 3, 4]) {
      if ((r * d) % q === 0) continue; // a subgroup: handled by periodicity
      if (events.length % r) continue;
      const A = tile(events, q, d, r);
      if (!A) continue;
      const gain = baseCost - A.length - wp * j * (r - 1);
      if (gain > bestGain) {
        bestGain = gain;
        best = { anchors: A, F: Array.from({ length: r }, (_, k) => (k * d) % q), d, r };
      }
    }
  }
  if (best.F.length > 1) {
    const sub = factorize(best.anchors, q, wp, j * best.F.length, depth + 1);
    if (sub.F.length > 1) {
      const F = [];
      for (const a of sub.F) for (const b of best.F) F.push((a + b) % q);
      return { anchors: sub.anchors, F };
    }
  }
  return best;
}

// Place anchors (times in [0,q)) on Z_P by choosing lifts t + i q, maximising
// the smallest cyclic spacing between strings. Returns null if two strings
// would coincide.
export function liftAnchors(anchors, q, P) {
  const j = P / q;
  const placed = [];
  const times = [];
  const order = [...anchors].sort((a, b) => a.t - b.t || b.p - a.p);
  for (const a of order) {
    let bestT = null, bestD = -1;
    for (let i = 0; i < j; i++) {
      const t = a.t + i * q;
      let dmin = Infinity;
      for (const s of times) { const d = Math.abs(s - t); dmin = Math.min(dmin, d, P - d); }
      if (dmin > bestD + 1e-9) { bestD = dmin; bestT = t; }
    }
    if (bestD === 0) return null;
    times.push(bestT);
    placed.push({ t: bestT, p: a.p, parts: a.parts });
  }
  placed.sort((a, b) => a.t - b.t);
  let minGap = Infinity;
  for (let i = 0; i < placed.length; i++) {
    const g = i + 1 < placed.length ? placed[i + 1].t - placed[i].t : placed[0].t + P - placed[i].t;
    minGap = Math.min(minGap, g);
  }
  return { strings: placed, minGap: placed.length > 1 ? minGap : P };
}

// Best orbit plan for an event set on the loop Z_L.
//  opts.minP     smallest admissible orbit period (ticks)
//  opts.wp, wo   planet and orbit weights
//  opts.minArc   minimum string spacing along the orbit, as a fraction of the
//                outermost orbit radius (needs opts.Pref, the reference period)
//  opts.maxMult  orbits may last up to maxMult loops (P <= maxMult * L)
export function planGroup(events, L, opts = {}) {
  const wp = opts.wp ?? 3, wo = opts.wo ?? 4;
  const minP = opts.minP ?? 1;
  const Pref = opts.Pref ?? L;
  const minArc = opts.minArc ?? 0.035;
  const maxMult = opts.maxMult ?? 4;
  const p0 = minimalPeriod(events, L);
  const plans = [];
  const superLoop = L * 60;
  const periods = divisors(superLoop).filter((P) => P % p0 === 0 && P >= minP && P <= maxMult * L);
  for (const P of periods) {
    for (const q of divisors(P)) {
      if (q % p0) continue;
      const j = P / q;
      if (j > 12) continue;
      const classes = restrict(events, q, L);
      const fac = factorize(classes, q, wp, j);
      const lifted = liftAnchors(fac.anchors, q, P);
      if (!lifted) continue;
      const a = Math.cbrt((P / Pref) ** 2);
      const arc = (2 * Math.PI * a * lifted.minGap) / P;
      const crowd = arc < minArc ? 40 * (minArc / Math.max(arc, 1e-6) - 1) : 0;
      const planets = fac.F.length * j;
      if (planets > 16) continue;
      const offsets = [];
      for (let i = 0; i < j; i++) for (const f of fac.F) offsets.push(f + i * q);
      offsets.sort((x, y) => x - y);
      const cost = lifted.strings.length + wp * planets + wo + crowd;
      plans.push({ P, q, j, p0, F: fac.F, offsets, strings: lifted.strings, minGap: lifted.minGap, arc, cost, events: events.length });
    }
  }
  plans.sort((x, y) => x.cost - y.cost || x.P - y.P);
  return plans;
}

// Split a polyphonic event set into monophonic lanes (by pitch rank at each onset).
export function splitLanes(events) {
  const byT = new Map();
  for (const e of events) { if (!byT.has(e.t)) byT.set(e.t, []); byT.get(e.t).push(e); }
  const lanes = [];
  for (const list of byT.values()) {
    list.sort((a, b) => b.p - a.p);
    list.forEach((e, i) => { (lanes[i] ||= []).push(e); });
  }
  return lanes;
}

// Events (mod L) produced by a plan over one full cycle of orbit and loop.
export function planEvents(plan, L) {
  const span = lcm(plan.P, L);
  const out = [];
  for (let base = 0; base < span; base += plan.P) {
    for (const s of plan.strings) for (const o of plan.offsets) out.push({ t: (base + s.t + o) % L, p: s.p });
  }
  return out;
}
