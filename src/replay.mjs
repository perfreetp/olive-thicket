// Built-in coordinate-stream replay package.
// Deterministic synthetic match: two teams, 5 players each, 10 Hz over 180 s.
// Team centroids drift in opposite directions so the heat visibly migrates
// from one side of the pitch to the other as the time window slides.

export const FIELD = { width: 1050, height: 700, margin: 40 };
export const FPS = 10;
export const DURATION = 180; // seconds
export const FRAMES = FPS * DURATION;
export const PLAYERS_PER_TEAM = 5;

// mulberry32 — small deterministic PRNG.
function rng(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Team A centroid: starts on the left, ends on the right (with a mid-game pull-back).
function centroidAX(t) {
  const w = FIELD.width;
  if (t < 60) return w * 0.22 + (w * 0.42) * (t / 60);            // 0.22w -> 0.64w
  if (t < 110) return w * 0.64 - (w * 0.30) * ((t - 60) / 50);    // pull back to 0.34w
  return w * 0.34 + (w * 0.48) * ((t - 110) / 70);                // push to 0.82w
}
// Team B centroid: mirror of A, so the two heat masses swap sides over the match.
function centroidBX(t) { return FIELD.width - centroidAX(t); }

function centroidAY(t) {
  return FIELD.height * (0.5 + 0.18 * Math.sin(t / 22));
}
function centroidBY(t) {
  return FIELD.height * (0.5 - 0.15 * Math.sin(t / 26 + 1.2));
}

// Fixed per-player role offsets from the team centroid.
const ROLE_OFFSETS = [
  { x: -120, y: 0 },
  { x: -30, y: -150 },
  { x: -30, y: 150 },
  { x: 90, y: -90 },
  { x: 90, y: 90 },
];

function buildTracks(seed, isTeamA) {
  const rand = rng(seed);
  const noisePhase = Array.from({ length: PLAYERS_PER_TEAM }, () => rand() * Math.PI * 2);
  const data = new Float32Array(FRAMES * PLAYERS_PER_TEAM * 2);
  const cx = isTeamA ? centroidAX : centroidBX;
  const cy = isTeamA ? centroidAY : centroidBY;
  for (let f = 0; f < FRAMES; f++) {
    const t = f / FPS;
    for (let p = 0; p < PLAYERS_PER_TEAM; p++) {
      const ph = noisePhase[p];
      const off = ROLE_OFFSETS[p];
      // smooth wandering layered over the role offset
      const wx = 46 * Math.sin(t * 0.45 + ph) + 22 * Math.sin(t * 1.1 + ph * 2);
      const wy = 40 * Math.cos(t * 0.38 + ph * 1.7) + 20 * Math.sin(t * 0.9 + ph);
      let x = cx(t) + off.x + wx;
      let y = cy(t) + off.y + wy;
      x = Math.max(14, Math.min(FIELD.width - 14, x));
      y = Math.max(14, Math.min(FIELD.height - 14, y));
      const idx = (f * PLAYERS_PER_TEAM + p) * 2;
      data[idx] = x;
      data[idx + 1] = y;
    }
  }
  return data;
}

// One interleaved Float32Array: [x,y] per (frame, player), A team block then B team block.
function buildReplay() {
  const tracksA = buildTracks(0x5eed_a01, true);
  const tracksB = buildTracks(0xb0b_b02, false);
  const total = FRAMES * PLAYERS_PER_TEAM * 2;
  const tracks = new Float32Array(total * 2);
  tracks.set(tracksA, 0);
  tracks.set(tracksB, total);
  return {
    fps: FPS,
    frames: FRAMES,
    duration: DURATION,
    playersPerTeam: PLAYERS_PER_TEAM,
    tracks,
    // frame f, team t (0=A,1=B), player p -> tracks[offset + (f*P+p)*2]
    teamOffset: [0, total],
  };
}

export const REPLAY = buildReplay();

export function positionAt(team, player, frame) {
  const base = REPLAY.teamOffset[team] + (frame * PLAYERS_PER_TEAM + player) * 2;
  return { x: REPLAY.tracks[base], y: REPLAY.tracks[base + 1] };
}
