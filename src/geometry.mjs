// Geometry primitives + occlusion logic, written as browser-compatible ESM.
// Node mirrors these functions in test-geometry.mjs for unit tests.

export function cross(ax, ay, bx, by) {
  return ax * by - ay * bx;
}

// Strict (proper or endpoint) segment-segment intersection, including collinear overlap.
export function segIntersects(p1, p2, q1, q2) {
  const d1x = p2.x - p1.x, d1y = p2.y - p1.y;
  const d2x = q2.x - q1.x, d2y = q2.y - q1.y;
  const denom = cross(d1x, d1y, d2x, d2y);
  const qpx = q1.x - p1.x, qpy = q1.y - p1.y;
  if (denom !== 0) {
    const t = cross(qpx, qpy, d2x, d2y) / denom;
    const u = cross(qpx, qpy, d1x, d1y) / denom;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  }
  // parallel: collinear?
  if (cross(qpx, qpy, d1x, d1y) !== 0) return false;
  const dot = d1x * d1x + d1y * d1y;
  const t0 = (qpx * d1x + qpy * d1y) / dot;
  const t1 = t0 + (d2x * d1x + d2y * d1y) / dot;
  const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
  return hi >= 0 && lo <= 1;
}

// Ray-casting point-in-polygon (boundary counts as inside).
export function pointInPolygon(pt, poly) {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) &&
      pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  if (inside) return true;
  // boundary check
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) continue;
    const t = ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / len2;
    if (t >= 0 && t <= 1) {
      const fx = a.x + t * dx, fy = a.y + t * dy;
      if (Math.hypot(pt.x - fx, pt.y - fy) < 1e-9) return true;
    }
  }
  return false;
}

// First intersection point along segment a->b with polygon edges (excluding start neighbourhood).
export function segmentPolygonFirstHit(a, b, poly, skipStart = 1e-6) {
  let bestT = Infinity, best = null;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (let i = 0; i < poly.length; i++) {
    const q1 = poly[i], q2 = poly[(i + 1) % poly.length];
    const d2x = q2.x - q1.x, d2y = q2.y - q1.y;
    const denom = cross(dx, dy, d2x, d2y);
    if (denom === 0) continue;
    const qpx = q1.x - a.x, qpy = q1.y - a.y;
    const t = cross(qpx, qpy, d2x, d2y) / denom;
    const u = cross(qpx, qpy, dx, dy) / denom;
    if (t >= skipStart && t <= 1 && u >= 0 && u <= 1 && t < bestT) {
      bestT = t;
      best = { x: a.x + t * dx, y: a.y + t * dy, t };
    }
  }
  return best;
}

export function polygonCentroid(poly) {
  let area = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const f = a.x * b.y - b.x * a.y;
    area += f;
    cx += (a.x + b.x) * f;
    cy += (a.y + b.y) * f;
  }
  area *= 0.5;
  if (Math.abs(area) < 1e-9) {
    cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
    cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
    return { x: cx, y: cy };
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

// Rotated rectangle polygon centred at (cx, cy).
export function rotatedRect(cx, cy, w, h, angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a);
  const local = [
    [-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2],
  ];
  return local.map(([x, y]) => ({
    x: cx + x * ca - y * sa,
    y: cy + x * sa + y * ca,
  }));
}

/**
 * Occlusion ratio for one grid cell, from sight-line intersection tests.
 *
 * Rule (per the task spec: "削弱程度由遮挡物到热区中心的连线是否被挡住决定",
 * and "遮挡判断要按连线与遮挡物的交点算"):
 *  - For every occluder i, cast a segment from occluder i's centre to the cell centre.
 *  - The line is "blocked" when the segment intersects any OTHER occluder polygon
 *    before reaching the cell centre (proper segment/polygon edge intersection).
 *  - A cell whose centre sits inside an occluder is fully blocked (ratio 1).
 *  - ratio = blockedLines / totalLines; the cell's heat is attenuated by (1 - ratio).
 */
export function cellOcclusionRatio(cellCenter, occluders) {
  for (const occ of occluders) {
    if (pointInPolygon(cellCenter, occ.poly)) return 1;
  }
  let blocked = 0;
  for (let i = 0; i < occluders.length; i++) {
    const a = occluders[i].center, b = cellCenter;
    let isBlocked = false;
    for (let j = 0; j < occluders.length; j++) {
      if (j === i) continue;
      const hit = segmentPolygonFirstHit(a, b, occluders[j].poly);
      if (hit) { isBlocked = true; break; }
    }
    if (isBlocked) blocked++;
  }
  return occluders.length ? blocked / occluders.length : 0;
}
