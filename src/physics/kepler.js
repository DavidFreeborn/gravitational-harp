// Two-body Kepler problem in the plane, with the star at a focus.
//
// An orbit is described by osculating elements
//   a    semi-major axis (m)
//   e    eccentricity, 0 <= e < 1
//   w    longitude of periapsis (rad), measured anticlockwise from +x
//   M0   mean anomaly at clock time u = 0 (rad)
//   dir  +1 for anticlockwise (prograde) motion, -1 for clockwise
// Positions follow from Kepler's equation  M = E - e sin E,  M = M0 + n u,
// with mean motion n = sqrt(GM / a^3).

export const G = 6.674e-11; // m^3 kg^-1 s^-2 (CODATA 2018: 6.67430e-11)
export const TAU = Math.PI * 2;

export function wrapAngle(x) {
  x %= TAU;
  return x < 0 ? x + TAU : x;
}

export function meanMotion(GM, a) {
  return Math.sqrt(GM / (a * a * a));
}

export function period(GM, a) {
  return TAU / meanMotion(GM, a);
}

// Semi-major axis with orbital period P (Kepler's third law).
export function semiMajorForPeriod(GM, P) {
  return Math.cbrt((GM * P * P) / (TAU * TAU));
}

// Solve Kepler's equation E - e sin E = M for E (Newton-Raphson with a
// third-order Danby-type starter). Converges to ~1e-15 for e < 0.99.
export function solveKepler(M, e) {
  M = wrapAngle(M);
  if (e === 0) return M;
  let E = M + 0.85 * e * Math.sign(Math.sin(M) || 1);
  for (let i = 0; i < 30; i++) {
    const s = Math.sin(E), c = Math.cos(E);
    const f = E - e * s - M;
    const f1 = 1 - e * c;
    const f2 = e * s;
    const f3 = e * c;
    // Halley-Danby quartic correction
    let d = -f / f1;
    d = -f / (f1 + 0.5 * d * f2);
    d = -f / (f1 + 0.5 * d * f2 + (d * d * f3) / 6);
    E += d;
    if (Math.abs(d) < 1e-15) break;
  }
  return E;
}

export function eccentricToTrue(E, e) {
  return 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
}

export function trueToEccentric(nu, e) {
  return 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
}

export function eccentricToMean(E, e) {
  return E - e * Math.sin(E);
}

// Position in the inertial frame for eccentric anomaly E.
export function positionFromE(o, E, out = [0, 0]) {
  const b = o.a * Math.sqrt(1 - o.e * o.e);
  const xp = o.a * (Math.cos(E) - o.e);
  const yp = o.dir * b * Math.sin(E);
  const cw = Math.cos(o.w), sw = Math.sin(o.w);
  out[0] = cw * xp - sw * yp;
  out[1] = sw * xp + cw * yp;
  return out;
}

// Position and velocity at clock time u (seconds) for gravitational parameter GM.
export function stateAt(o, GM, u, out = { x: 0, y: 0, vx: 0, vy: 0 }) {
  const n = meanMotion(GM, o.a);
  const E = solveKepler(o.M0 + n * u, o.e);
  const cE = Math.cos(E), sE = Math.sin(E);
  const sq = Math.sqrt(1 - o.e * o.e);
  const xp = o.a * (cE - o.e);
  const yp = o.dir * o.a * sq * sE;
  const Edot = n / (1 - o.e * cE);
  const vxp = -o.a * sE * Edot;
  const vyp = o.dir * o.a * sq * cE * Edot;
  const cw = Math.cos(o.w), sw = Math.sin(o.w);
  out.x = cw * xp - sw * yp;
  out.y = sw * xp + cw * yp;
  out.vx = cw * vxp - sw * vyp;
  out.vy = sw * vxp + cw * vyp;
  return out;
}

export function positionAt(o, GM, u, out = [0, 0]) {
  const n = meanMotion(GM, o.a);
  return positionFromE(o, solveKepler(o.M0 + n * u, o.e), out);
}

// Osculating elements from a heliocentric state (x, y, vx, vy) at clock time u.
// Returns null for unbound or degenerate (radial) motion.
export function elementsFromState(x, y, vx, vy, GM, u = 0) {
  const r = Math.hypot(x, y);
  const v2 = vx * vx + vy * vy;
  const h = x * vy - y * vx;
  if (r === 0 || Math.abs(h) < 1e-12 * r * Math.sqrt(v2 + 1e-30)) return null;
  const energy = v2 / 2 - GM / r;
  if (energy >= 0) return null;
  const a = -GM / (2 * energy);
  const rv = x * vx + y * vy;
  const ex = ((v2 - GM / r) * x - rv * vx) / GM;
  const ey = ((v2 - GM / r) * y - rv * vy) / GM;
  let e = Math.hypot(ex, ey);
  const dir = h > 0 ? 1 : -1;
  let w;
  if (e < 1e-10) {
    e = 0;
    w = Math.atan2(y, x); // periapsis undefined: put it at the current position
  } else {
    w = Math.atan2(ey, ex);
  }
  // True anomaly, measured in the direction of motion from periapsis.
  const cw = Math.cos(w), sw = Math.sin(w);
  const xp = cw * x + sw * y;
  const ypm = -sw * x + cw * y;
  const nu = Math.atan2(dir * ypm, xp);
  const E = trueToEccentric(nu, e);
  const M = eccentricToMean(E, e);
  const n = meanMotion(GM, a);
  return { a, e, w: wrapAngle(w), M0: wrapAngle(M - n * u), dir };
}

// Circular-orbit speed at radius r.
export function circularSpeed(GM, r) {
  return Math.sqrt(GM / r);
}

// Intersections of the straight segment A->B with the orbit ellipse.
// Returns [{E, M, s, x, y}] where s in (0,1) is the fractional position along
// the segment, E the eccentric anomaly and M the mean anomaly of the crossing.
export function segmentOrbitCrossings(o, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return [];
  // Unit normal of the line and its offset: nx*X + ny*Y = c.
  const L = Math.sqrt(len2);
  const nx = -dy / L, ny = dx / L;
  const c = nx * ax + ny * ay;
  // Rotate the normal into the orbital frame.
  const cw = Math.cos(o.w), sw = Math.sin(o.w);
  const m1 = cw * nx + sw * ny;
  const m2 = -sw * nx + cw * ny;
  const b = o.a * Math.sqrt(1 - o.e * o.e);
  // m1 * a (cos E - e) + m2 * dir * b sin E = c
  const alpha = o.a * m1;
  const beta = o.dir * b * m2;
  const gamma = c + o.a * o.e * m1;
  const rho = Math.hypot(alpha, beta);
  if (rho === 0 || Math.abs(gamma) >= rho) return [];
  const phi = Math.atan2(beta, alpha);
  const dE = Math.acos(gamma / rho);
  const out = [];
  for (const E of [phi + dE, phi - dE]) {
    const p = positionFromE(o, E);
    const s = ((p[0] - ax) * dx + (p[1] - ay) * dy) / len2;
    if (s > 0 && s < 1) {
      const Ew = wrapAngle(E);
      out.push({ E: Ew, M: wrapAngle(eccentricToMean(Ew, o.e)), s, x: p[0], y: p[1] });
    }
  }
  return out;
}

// Does the segment intersect the orbit (anywhere strictly inside the segment)?
export function segmentHitsOrbit(o, ax, ay, bx, by) {
  return segmentOrbitCrossings(o, ax, ay, bx, by).length > 0;
}

// Minimum distance from point (px,py) to the orbit ellipse (sampled + refined).
export function distanceToOrbit(o, px, py, samples = 96) {
  if (o.e < 1e-12) return Math.abs(Math.hypot(px, py) - o.a); // circle: exact
  let best = Infinity, bestE = 0;
  const p = [0, 0];
  for (let i = 0; i < samples; i++) {
    const E = (i / samples) * TAU;
    positionFromE(o, E, p);
    const d = (p[0] - px) ** 2 + (p[1] - py) ** 2;
    if (d < best) { best = d; bestE = E; }
  }
  // golden-section refinement around the best sample
  let lo = bestE - TAU / samples, hi = bestE + TAU / samples;
  const f = (E) => { positionFromE(o, E, p); return (p[0] - px) ** 2 + (p[1] - py) ** 2; };
  const g = 0.6180339887498949;
  let x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo), f1 = f(x1), f2 = f(x2);
  for (let i = 0; i < 40; i++) {
    if (f1 < f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - g * (hi - lo); f1 = f(x1); }
    else { lo = x1; x1 = x2; f1 = f2; x2 = lo + g * (hi - lo); f2 = f(x2); }
  }
  return Math.sqrt(Math.min(best, f1, f2));
}
