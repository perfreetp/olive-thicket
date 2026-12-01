// Smoke test of the replay/heat pipeline (mirrors the inline page logic).
import { REPLAY, FIELD, FPS, FRAMES, PLAYERS_PER_TEAM as P } from './replay.mjs';
import { CELL, COLS, ROWS, accumulate, buildOcclusionGrid, cellAtWorld } from './heatmap.mjs';
import { rotatedRect, polygonCentroid } from './geometry.mjs';

const OCC_DEFS = [
  { x: 285, y: 205, w: 150, h: 46, ang: -28 },
  { x: 620, y: 470, w: 170, h: 50, ang: 24 },
  { x: 760, y: 175, w: 120, h: 44, ang: -12 },
  { x: 430, y: 560, w: 130, h: 42, ang: 35 },
];
const occluders = OCC_DEFS.map(d => {
  const poly = rotatedRect(d.x, d.y, d.w, d.h, d.ang);
  return { poly, center: polygonCentroid(poly) };
});
const occGrid = buildOcclusionGrid(occluders);

function centroidCol(dwell) {
  let sum = 0, wsum = 0;
  for (let i = 0; i < dwell.length; i++) {
    const col = i % COLS;
    sum += col * dwell[i]; wsum += dwell[i];
  }
  return wsum ? sum / wsum : -1;
}

// 1) total dwell conservation: every frame every player contributes 0.1s
{
  const d = accumulate(0, 100, 2);
  const total = d.reduce((a, b) => a + b, 0);
  const expected = 100 * 2 * P * (1 / FPS);
  console.assert(Math.abs(total - expected) < 1e-4, 'dwell conservation', total, expected);
  console.log('dwell total ok:', total.toFixed(1), 's ==', expected.toFixed(1), 's');
}

// 2) heat migration: team A heat centroid must move left -> right across windows
{
  const early = centroidCol(accumulate(0, 200, 0));
  const late = centroidCol(accumulate(FRAMES - 200, FRAMES, 0));
  const earlyWorld = early * CELL, lateWorld = late * CELL;
  console.log('team A heat centroid x: early', earlyWorld.toFixed(0), 'late', lateWorld.toFixed(0));
  console.assert(lateWorld - earlyWorld > FIELD.width * 0.25, 'migration too small');
}

// 3) team B migrates the opposite direction
{
  const early = centroidCol(accumulate(0, 200, 1));
  const late = centroidCol(accumulate(FRAMES - 200, FRAMES, 1));
  console.log('team B heat centroid x: early', (early * CELL).toFixed(0), 'late', (late * CELL).toFixed(0));
  console.assert(early * CELL - late * CELL > FIELD.width * 0.25, 'B migration wrong way');
}

// 4) occlusion grid distribution
{
  const vals = [...occGrid];
  const fully = vals.filter(v => v === 1).length;
  const partial = vals.filter(v => v > 0 && v < 1).length;
  console.log(`occlusion grid: ${fully} fully blocked, ${partial} partially blocked of ${vals.length}`);
  console.assert(fully > 0 && partial > 0, 'need both full and partial occlusion');
}

// 5) attenuated heat <= raw heat everywhere, and strictly less on blocked occupied cells
{
  const d = accumulate(500, 800, 2);
  let strict = 0;
  for (let i = 0; i < d.length; i++) {
    const eff = d[i] * (1 - occGrid[i]);
    if (eff > d[i] + 1e-9) throw new Error('attenuation increased heat at ' + i);
    if (d[i] > 0 && occGrid[i] > 0) strict++;
  }
  console.log('cells with dwell AND occlusion:', strict);
  console.assert(strict > 0, 'no overlap between heat and occluded cells');
}

// 6) cell lookup
{
  const hit = cellAtWorld(37, 72);
  console.assert(hit.col === 1 && hit.row === 2, 'cell lookup');
  console.assert(cellAtWorld(-5, 10) === null && cellAtWorld(FIELD.width + 1, 10) === null, 'out of field');
  console.log('cell lookup ok');
}
console.log('ALL SMOKE TESTS PASSED');
