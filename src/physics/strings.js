// Physics of the plucked stiff string.
//
// A string of vibrating length l, core diameter d, tension T and linear density
// mu has transverse wave speed c = sqrt(T / mu). With pinned ends and bending
// stiffness E I (I = pi d^4 / 64 for the solid core) its partials are
//     f_n = n f0 sqrt(1 + B n^2),   f0 = c / (2 l),   B = pi^3 E d^4 / (64 T l^2)
// (Fletcher 1964). Wound strings carry a copper wrap that multiplies the linear
// density by w >= 1 without adding bending stiffness.
//
// A pluck releases the string from rest in a triangular shape with apex height h
// at fraction beta of its length. Projected onto the modes this gives
// displacement amplitudes a_n = 2 h sin(n pi beta) / (n^2 pi^2 beta (1 - beta)).
// We listen to the transverse force on the anchor at x = 0,
//     F(t) = T dy/dx(0, t) = sum_n T k_n a_n exp(-gamma_n t) cos(2 pi f_n t),
// as a bridge pickup or soundboard would. A plectrum of finite width w_p smooths
// the corner, multiplying mode n by sinc(n pi w_p / 2 l).
//
// Damping per mode combines air drag (Stokes, after Valette 1995), viscoelastic
// loss in bending, intrinsic material loss, and loss into the anchors, which we
// treat as a bridge of real mobility G (s/kg): energy leaves through the anchor at
// the rate gamma = 2 f0 Z0 G, Z0 = sqrt(T mu) being the string's wave impedance:
//     gamma_n = R(f_n) / (2 mu) + pi f_n [ (E I k_n^2 / T) delta_ve + 1/Q_mat ] + 2 f0 Z0 G.

export const MATERIALS = {
  nylon: { key: 'nylon', name: 'Nylon', rho: 1140, E: 4.0e9, sigmaU: 7.0e8, Q: 2500, deltaVE: 0.02, bias: 0 },
  gut: { key: 'gut', name: 'Gut', rho: 1300, E: 5.0e9, sigmaU: 3.5e8, Q: 1200, deltaVE: 0.03, bias: 0.25 },
  steel: { key: 'steel', name: 'Steel', rho: 7850, E: 2.0e11, sigmaU: 2.4e9, Q: 6000, deltaVE: 0.002, bias: 0.35 },
};
export const COPPER_DENSITY = 8960;
export const AIR = { eta: 1.81e-5, rho: 1.204 }; // dynamic viscosity (Pa s), density (kg/m^3), 20 C
export const MAX_WINDING = { nylon: 6, gut: 4, steel: 25 };
export const SAFE_STRESS = 0.65; // fraction of tensile strength allowed by the designer
export const D_MIN = 0.15e-3, D_MAX = 2.2e-3;

export function stringLength(s) {
  return Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
}

// Outer diameter of a wound string with a closely packed copper wrap.
export function outerDiameter(d, w, mat) {
  if (w <= 1) return d;
  const packing = 0.78;
  return d * Math.sqrt(1 + ((w - 1) * mat.rho) / (COPPER_DENSITY * packing));
}

// Derived physical properties of a stored string {x1,y1,x2,y2, material, d, T, w}.
export function stringProps(s) {
  const mat = MATERIALS[s.material] || MATERIALS.nylon;
  const l = stringLength(s);
  const w = s.w || 1;
  const area = (Math.PI * s.d * s.d) / 4;
  const mu = w * mat.rho * area;
  const c = Math.sqrt(s.T / mu);
  const f0 = c / (2 * l);
  const B = (Math.PI ** 3 * mat.E * s.d ** 4) / (64 * s.T * l * l);
  const f1 = f0 * Math.sqrt(1 + B);
  const stress = s.T / area;
  return { mat, l, w, mu, c, f0, B, f1, stress, stressRatio: stress / mat.sigmaU, dOuter: outerDiameter(s.d, w, mat) };
}

// Longest string that can sound frequency f without exceeding the safe stress
// in any material: sigma = rho (2 f l)^2 for a plain string.
export function maxLengthForFrequency(f) {
  let best = 0;
  for (const m of Object.values(MATERIALS)) best = Math.max(best, Math.sqrt((SAFE_STRESS * m.sigmaU) / m.rho));
  return best / (2 * f);
}

// Choose material, core diameter, winding and tension so that a string of length l
// sounds fundamental f1 (including stiffness). Returns {material, d, T, w, quality}.
export function designString(f1, l, prefer = null) {
  let best = null;
  const mats = prefer ? [MATERIALS[prefer]] : Object.values(MATERIALS);
  for (const mat of mats) {
    for (const wind of [false, true]) {
      const r = designFor(mat, f1, l, wind);
      if (r && (!best || r.score < best.score)) best = r;
    }
  }
  if (!best) {
    // Nothing safe: use the strongest plain material at its stress limit (flagged).
    const r = designFor(MATERIALS.nylon, f1, l, false, true);
    return r;
  }
  return best;
}

function designFor(mat, f1, l, wound, force = false) {
  const targetT = mat.key === 'steel' ? 110 : mat.key === 'gut' ? 70 : 60;
  const targetR = 0.42;
  let f0 = f1; // flexible-string fundamental; corrected for stiffness below
  let res = null;
  for (let it = 0; it < 6; it++) {
    const c = 2 * f0 * l;
    const plain = mat.rho * c * c; // core stress of an unwound string
    let w = 1;
    if (wound) {
      w = Math.min(MAX_WINDING[mat.key], Math.max(1, (targetR * mat.sigmaU) / plain));
      if (w <= 1.05) return null; // winding pointless; the plain option covers it
    }
    const sigma = w * plain;
    let d = Math.sqrt((4 * targetT) / (Math.PI * sigma));
    d = Math.min(D_MAX, Math.max(D_MIN, d));
    const T = (sigma * Math.PI * d * d) / 4;
    const B = (Math.PI ** 3 * mat.E * d ** 4) / (64 * T * l * l);
    res = { material: mat.key, d, T, w, B, ratio: sigma / mat.sigmaU };
    const f0new = f1 / Math.sqrt(1 + B);
    if (Math.abs(f0new - f0) < 1e-12 * f1) break;
    f0 = f0new;
  }
  if (!force && res.ratio > SAFE_STRESS) return null;
  const tPenalty = Math.abs(Math.log(res.T / targetT));
  // comfortable working stress: 12-55 % of tensile strength
  const rPenalty = res.ratio < 0.12 ? Math.log(0.12 / res.ratio) * (res.ratio < 0.05 ? 3 : 1) : res.ratio > 0.55 ? 4 * Math.log(res.ratio / 0.55) : 0;
  const bPenalty = res.B > 1.5e-4 ? 1.6 * Math.log10(res.B / 1.5e-4) : 0;
  const lowT = res.T < 8 ? 2 * Math.log(8 / res.T) : 0;
  res.score = rPenalty + 0.4 * tPenalty + bPenalty + lowT + mat.bias + (res.w > 1 ? 0.6 + 0.15 * Math.log(res.w) : 0);
  res.quality = res.score;
  delete res.ratio;
  delete res.B;
  return res;
}

// Natural pitch for a freshly drawn string of length l: a harp-like scaling law
// l(f) = 0.45 m (261.63 Hz / f)^0.62, inverted.
export function naturalFrequency(l) {
  return 261.63 * Math.pow(0.45 / l, 1 / 0.62);
}
export function preferredLength(f) {
  return Math.min(0.45 * Math.pow(261.63 / f, 0.62), 0.92 * maxLengthForFrequency(f));
}

// Width of contact between a round plucker (a planet of radius R) and the string.
// Displaced by depth h at fraction beta of its length l, the string turns through
// the corner angle  dtheta = h / (beta (1 - beta) l)  (small slopes) and wraps the
// sphere over the arc  w = R dtheta.  Along that arc the curvature is constant
// (1/R), so the corner is a box-car in curvature: exactly the sinc factor in
// pluckModes. The arc cannot exceed half the circumference.
export function contactWidth(R, depth, beta, l) {
  beta = Math.min(0.97, Math.max(0.03, beta));
  return Math.min(Math.PI * R, (R * depth) / (beta * (1 - beta) * l));
}

// Air-drag force coefficient per unit length per unit velocity (N s / m^2).
function airR(dOuter, f) {
  return 2 * Math.PI * AIR.eta + 2 * Math.PI * dOuter * Math.sqrt(Math.PI * AIR.eta * AIR.rho * f);
}

// Modal description of a pluck.
//   beta     fractional pluck position (0..1)
//   depth    pluck displacement h (m)
//   width    plectrum contact width (m)
//   mobility anchor (bridge) mobility G in s/kg (the sustain control)
//   maxFreq  highest partial to include (Hz)
// Returns {freq: Float64Array, amp: Float64Array (bridge force, N), decay: Float64Array (1/s)}.
export const DEFAULT_MOBILITY = 0.006;
export function pluckModes(s, { beta = 0.33, depth = 2e-3, width = 4e-3, mobility = DEFAULT_MOBILITY, maxFreq = 16000, maxModes = 72 } = {}) {
  const p = stringProps(s);
  const { mat, l, mu, B, f0 } = p;
  const I = (Math.PI * s.d ** 4) / 64;
  beta = Math.min(0.97, Math.max(0.03, beta));
  const gBridge = 2 * f0 * Math.sqrt(s.T * mu) * mobility;
  const freq = [], amp = [], decay = [];
  for (let n = 1; n <= maxModes; n++) {
    const fn = n * f0 * Math.sqrt(1 + B * n * n);
    if (fn > maxFreq) break;
    const kn = (n * Math.PI) / l;
    const an = (2 * depth * Math.sin(n * Math.PI * beta)) / (n * n * Math.PI * Math.PI * beta * (1 - beta));
    const x = (n * Math.PI * width) / (2 * l);
    const sinc = x === 0 ? 1 : Math.sin(x) / x;
    const F = s.T * kn * an * sinc;
    const gAir = airR(p.dOuter, fn) / (2 * mu);
    const qve = ((mat.E * I * kn * kn) / s.T) * mat.deltaVE;
    const g = gAir + Math.PI * fn * (qve + 1 / mat.Q) + gBridge;
    freq.push(fn); amp.push(F); decay.push(g);
  }
  return { freq: Float64Array.from(freq), amp: Float64Array.from(amp), decay: Float64Array.from(decay) };
}

// Displacement envelope for drawing: upper bound of |y(x,t)| at m points.
export function displacementModes(s, beta, depth, count = 10) {
  const out = [];
  for (let n = 1; n <= count; n++) {
    out.push((2 * depth * Math.sin(n * Math.PI * beta)) / (n * n * Math.PI * Math.PI * beta * (1 - beta)));
  }
  return out;
}
