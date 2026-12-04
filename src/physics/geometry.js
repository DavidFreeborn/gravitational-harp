// Small planar geometry helpers.

export function cross(ax, ay, bx, by) {
  return ax * by - ay * bx;
}

// Proper intersection of segments p1p2 and q1q2 (endpoints excluded).
// Returns {t, s} parameters along each segment, or null.
export function segmentIntersection(p1x, p1y, p2x, p2y, q1x, q1y, q2x, q2y) {
  const rx = p2x - p1x, ry = p2y - p1y;
  const sx = q2x - q1x, sy = q2y - q1y;
  const den = rx * sy - ry * sx;
  if (den === 0) return null;
  const qpx = q1x - p1x, qpy = q1y - p1y;
  const t = (qpx * sy - qpy * sx) / den;
  const s = (qpx * ry - qpy * rx) / den;
  if (t > 0 && t < 1 && s > 0 && s < 1) return { t, s };
  return null;
}

// Distance from point to segment.
export function pointSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = ax + t * dx - px, y = ay + t * dy - py;
  return Math.sqrt(x * x + y * y);
}

// Minimum distance between two segments (0 if they intersect).
export function segmentSegmentDistance(a1x, a1y, a2x, a2y, b1x, b1y, b2x, b2y) {
  if (segmentIntersection(a1x, a1y, a2x, a2y, b1x, b1y, b2x, b2y)) return 0;
  return Math.min(
    pointSegmentDistance(a1x, a1y, b1x, b1y, b2x, b2y),
    pointSegmentDistance(a2x, a2y, b1x, b1y, b2x, b2y),
    pointSegmentDistance(b1x, b1y, a1x, a1y, a2x, a2y),
    pointSegmentDistance(b2x, b2y, a1x, a1y, a2x, a2y),
  );
}

// Uniform grid over segments for fast candidate lookup.
export class SegmentGrid {
  constructor(segments, cell) {
    this.cell = cell;
    this.map = new Map();
    segments.forEach((sg, i) => {
      const x0 = Math.floor(Math.min(sg.x1, sg.x2) / cell), x1 = Math.floor(Math.max(sg.x1, sg.x2) / cell);
      const y0 = Math.floor(Math.min(sg.y1, sg.y2) / cell), y1 = Math.floor(Math.max(sg.y1, sg.y2) / cell);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const k = gx * 73856093 ^ gy * 19349663;
        let list = this.map.get(k);
        if (!list) this.map.set(k, (list = []));
        list.push(i);
      }
    });
  }
  // Indices of segments whose cells overlap the box [x0,x1]x[y0,y1].
  query(x0, y0, x1, y1, out) {
    const c = this.cell;
    const gx0 = Math.floor(x0 / c), gx1 = Math.floor(x1 / c);
    const gy0 = Math.floor(y0 / c), gy1 = Math.floor(y1 / c);
    out.clear();
    if ((gx1 - gx0 + 1) * (gy1 - gy0 + 1) > 4096) { // huge box: everything
      for (const list of this.map.values()) for (const i of list) out.add(i);
      return out;
    }
    for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
      const list = this.map.get(gx * 73856093 ^ gy * 19349663);
      if (list) for (const i of list) out.add(i);
    }
    return out;
  }
}
