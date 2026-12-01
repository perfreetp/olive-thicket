// Heat grid: dwell-time accumulation over a sliding time window.
import { FIELD, FRAMES, FPS, PLAYERS_PER_TEAM, REPLAY } from './replay.mjs';
import { cellOcclusionRatio } from './geometry.mjs';

export const CELL = 35; // world units per heat cell (simplified precision allowed)
export const COLS = Math.ceil(FIELD.width / CELL);   // 30
export const ROWS = Math.ceil(FIELD.height / CELL);  // 20

export function cellCenter(col, row) {
  return {
    x: Math.min(col * CELL + CELL / 2, FIELD.width - CELL / 2),
    y: Math.min(row * CELL + CELL / 2, FIELD.height - CELL / 2),
  };
}

// Precompute static occlusion ratio per cell from the occluder geometry.
export function buildOcclusionGrid(occluders) {
  const grid = new Float32Array(COLS * ROWS);
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      grid[row * COLS + col] = cellOcclusionRatio(cellCenter(col, row), occluders);
    }
  }
  return grid;
}

/**
 * Accumulate dwell seconds per cell for [frameStart, frameEnd).
 * teamFilter: 0 = A only, 1 = B only, 2 = both.
 * Every sampled frame contributes 1/fps seconds per present player.
 */
export function accumulate(frameStart, frameEnd, teamFilter) {
  const dwell = new Float32Array(COLS * ROWS);
  const dt = 1 / FPS;
  const start = Math.max(0, Math.min(FRAMES, frameStart));
  const end = Math.max(start, Math.min(FRAMES, frameEnd));
  const teams = teamFilter === 2 ? [0, 1] : [teamFilter];
  for (const team of teams) {
    const base = REPLAY.teamOffset[team];
    for (let f = start; f < end; f++) {
      let idx = base + (f * PLAYERS_PER_TEAM) * 2;
      for (let p = 0; p < PLAYERS_PER_TEAM; p++, idx += 2) {
        const x = REPLAY.tracks[idx], y = REPLAY.tracks[idx + 1];
        const col = Math.min(COLS - 1, Math.floor(x / CELL));
        const row = Math.min(ROWS - 1, Math.floor(y / CELL));
        dwell[row * COLS + col] += dt;
      }
    }
  }
  return dwell;
}

export function cellAtWorld(x, y) {
  const col = Math.floor(x / CELL);
  const row = Math.floor(y / CELL);
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return null;
  return { col, row, index: row * COLS + col };
}
