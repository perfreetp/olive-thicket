// Unit tests for occlusion geometry. Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  segIntersects, pointInPolygon, segmentPolygonFirstHit,
  polygonCentroid, rotatedRect, cellOcclusionRatio,
} from './geometry.mjs';

const square = (cx, cy, s) => [
  { x: cx - s, y: cy - s }, { x: cx + s, y: cy - s },
  { x: cx + s, y: cy + s }, { x: cx - s, y: cy + s },
];

test('segment intersection: crossing, disjoint, collinear overlap', () => {
  assert.equal(segIntersects({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 }), true);
  assert.equal(segIntersects({ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 6, y: 6 }, { x: 10, y: 10 }), false);
  assert.equal(segIntersects({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 0 }, { x: 15, y: 0 }), true); // collinear overlap
  assert.equal(segIntersects({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 5, y: 0 }, { x: 15, y: 0 }), false);
  assert.equal(segIntersects({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: -5 }, { x: 10, y: 5 }), true); // endpoint touch
});

test('point in polygon incl. boundary', () => {
  const p = square(0, 0, 10);
  assert.equal(pointInPolygon({ x: 0, y: 0 }, p), true);
  assert.equal(pointInPolygon({ x: 50, y: 50 }, p), false);
  assert.equal(pointInPolygon({ x: 10, y: 0 }, p), true);  // edge
  assert.equal(pointInPolygon({ x: 10, y: 10 }, p), true); // corner
});

test('first hit returns nearest intersection along the ray', () => {
  const near = square(100, 0, 10);
  const far = square(200, 0, 10);
  const hit1 = segmentPolygonFirstHit({ x: 0, y: 0 }, { x: 300, y: 0 }, near);
  assert.ok(hit1 && Math.abs(hit1.x - 90) < 1e-9);
  const hit2 = segmentPolygonFirstHit({ x: 0, y: 0 }, { x: 300, y: 0 }, far);
  assert.ok(hit2 && Math.abs(hit2.x - 190) < 1e-9);
  assert.equal(segmentPolygonFirstHit({ x: 0, y: 0 }, { x: 50, y: 0 }, far), null);
});

test('centroid of rotated rect', () => {
  const r = rotatedRect(320, 240, 100, 60, 37);
  const c = polygonCentroid(r);
  assert.ok(Math.abs(c.x - 320) < 1e-9 && Math.abs(c.y - 240) < 1e-9);
});

test('occlusion: cell inside an occluder is fully blocked', () => {
  const occ = [
    { poly: square(200, 200, 40), center: { x: 200, y: 200 } },
    { poly: square(500, 300, 40), center: { x: 500, y: 300 } },
  ];
  assert.equal(cellOcclusionRatio({ x: 210, y: 205 }, occ), 1);
});

test('occlusion: line blocked by intervening occluder counts as blocked', () => {
  // Two occluders in a row; a cell beyond both along x.
  const occ = [
    { poly: square(200, 0, 20), center: { x: 200, y: 0 } },
    { poly: square(400, 0, 20), center: { x: 400, y: 0 } },
  ];
  // Cell at (600, 0): line from occ[1] (400) -> 600 is clear;
  // line from occ[0] (200) -> 600 passes through occ[1] -> blocked. ratio 1/2.
  const ratio = cellOcclusionRatio({ x: 600, y: 0 }, occ);
  assert.ok(Math.abs(ratio - 0.5) < 1e-9, `expected 0.5 got ${ratio}`);
});

test('occlusion: clear sight lines give ratio 0', () => {
  // Three occluders forming a fan around the cell; each centre->cell line
  // stays in its own wedge and crosses no other polygon.
  const occ = [
    { poly: square(200, 200, 20), center: { x: 200, y: 200 } },
    { poly: square(800, 250, 20), center: { x: 800, y: 250 } },
    { poly: square(500, 650, 20), center: { x: 500, y: 650 } },
  ];
  const ratio = cellOcclusionRatio({ x: 500, y: 100 }, occ);
  assert.equal(ratio, 0);
});

test('occlusion: rotated occluder blocks the line by actual intersection', () => {
  // Thin rotated rectangle crossing the horizontal sight line near x=300.
  const blocker = rotatedRect(300, 0, 20, 160, 45);
  const occ = [
    { poly: square(150, 0, 15), center: { x: 150, y: 0 } },
    { poly: blocker, center: polygonCentroid(blocker) },
  ];
  // Cell at (500, 0): from blocker centre the segment leaves its own polygon
  // (start excluded); from occ[0] the segment must cross the rotated blocker.
  const ratio = cellOcclusionRatio({ x: 500, y: 0 }, occ);
  assert.ok(ratio >= 0.5, `expected blocking, got ${ratio}`);
});
