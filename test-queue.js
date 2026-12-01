/* 排队证据：记录杯群在窄口前的车头间距与速度变化 */
const G = require('./geom.js');
const CUP_A = 13, CUP_B = 8, G_EFF = 850, TILT_MAX = 0.5;
const LAT_K = 3.2, LAT_RETURN = 0.9, LAT_SPEED_MAX = 75, ACC_MAX = 260, LOOK_AHEAD = 95;
const path = G.createPreset();
let sNeck = 0, hMin = Infinity;
for (let i = 0; i < path.N; i++) if (path.halfW[i] < hMin) { hMin = path.halfW[i]; sNeck = path.s[i]; };
const stones = [
  { s: sNeck, lateral: 33, r: 14 },
  { s: sNeck, lateral: -33, r: 14 }
];
function stoneConstraints(cup) {
  let left = Infinity, right = -Infinity, brake = null;
  const steer = [];
  for (const st of stones) {
    const ds = st.s - cup.s, reach = st.r + CUP_A;
    if (Math.abs(ds) <= reach) {
      if (st.lateral > 0) left = Math.min(left, st.lateral - st.r - CUP_B - 1);
      else right = Math.max(right, st.lateral + st.r + CUP_B + 1);
    } else if (ds > 0 && ds <= LOOK_AHEAD + st.r) {
      const edge = st.lateral > 0 ? st.lateral - st.r - CUP_B - 1 : st.lateral + st.r + CUP_B + 1;
      steer.push({ edge, side: st.lateral > 0 ? -1 : 1, ds });
      if (st.lateral > 0 && cup.d > edge) brake = brake || { dist: ds - st.r };
      if (st.lateral < 0 && cup.d < edge) brake = brake || { dist: ds - st.r };
    }
  }
  return { left, right, brake, steer };
}
function step(cups, dt) {
  cups.sort((a, b) => b.s - a.s);
  for (const cup of cups) {
    const fr = path.frameAt(cup.s);
    let vTarget = fr.v;
    const sc = stoneConstraints(cup);
    let boundL = fr.halfW - CUP_B - 1, boundR = -(fr.halfW - CUP_B - 1);
    if (isFinite(sc.left)) boundL = Math.min(boundL, sc.left);
    if (isFinite(sc.right)) boundR = Math.max(boundR, sc.right);
    let dTarget = cup.d;
    for (const st0 of sc.steer) {
      if (st0.side < 0) dTarget = Math.min(dTarget, st0.edge - 2);
      else dTarget = Math.max(dTarget, st0.edge + 2);
    }
    if (sc.steer.length === 0) dTarget = cup.d * (1 - LAT_RETURN * 0.25 * dt * 6);
    if (sc.brake && sc.brake.dist < 70) vTarget = Math.min(vTarget, Math.max(0, sc.brake.dist * 2.2));
    let dodgeSide = 0;
    for (const o of cups) {
      if (o === cup) continue;
      const dLong = o.s - cup.s;
      if (dLong <= 0 || dLong > LOOK_AHEAD) continue;
      const needGap = CUP_A * 2 + 4;
      if (dLong < needGap) {
        vTarget = Math.min(vTarget, o.v * Math.max(0, dLong / needGap));
        if (Math.abs(cup.d - o.d) < CUP_B * 2 + 3) {
          const roomL = boundL - Math.max(cup.d, o.d), roomR = Math.min(cup.d, o.d) - boundR;
          dodgeSide = roomL > roomR ? -1 : 1;
        }
      } else if (dLong < needGap + 26 && dodgeSide === 0) {
        const closeness = 1 - (dLong - needGap) / 26;
        vTarget = Math.min(vTarget, o.v + (fr.v - o.v) * (1 - closeness * 0.7));
      }
    }
    if (dodgeSide !== 0) dTarget += dodgeSide * (CUP_B * 2 + 4);
    dTarget = Math.max(boundR, Math.min(boundL, dTarget));
    const a = Math.max(-ACC_MAX, Math.min(ACC_MAX, (vTarget - cup.v) / Math.max(dt, 1e-4)));
    cup.v = Math.max(0, cup.v + a * dt);
    cup.s += cup.v * dt;
    let dDot = Math.max(-LAT_SPEED_MAX, Math.min(LAT_SPEED_MAX, LAT_K * (dTarget - cup.d)));
    cup.d = Math.max(boundR, Math.min(boundL, cup.d + dDot * dt));
    const f2 = path.frameAt(cup.s);
    const alphaT = Math.max(-TILT_MAX, Math.min(TILT_MAX, Math.atan(cup.v * cup.v * f2.kappa / G_EFF)));
    cup.tilt += (alphaT - cup.tilt) * Math.min(1, dt * 6);
  }
}

const cups = [];
for (let i = 0; i < 5; i++) cups.push({ s: sNeck - 320 + i * 55, d: 0, v: 80, tilt: 0 });
const dt = 1 / 60;
console.log('时间(s) | 窄口前150px内杯数 | 车头间距(px) | 各杯速度(px/s)');
let maxQueue = 0;
for (let f = 0; f < 60 * 30; f++) {
  step(cups, dt);
  if (f % 24 === 0) {
    const near = cups.filter(c => c.s > sNeck - 150 && c.s < sNeck + 30).sort((a, b) => b.s - a.s);
    maxQueue = Math.max(maxQueue, near.length);
    if (near.length >= 2) {
      const gaps = [], vs = [];
      for (let i = 0; i < near.length - 1; i++) gaps.push((near[i].s - near[i + 1].s).toFixed(0));
      near.forEach(c => vs.push(c.v.toFixed(0)));
      console.log((f / 60).toFixed(1).padStart(5), '|', String(near.length).padStart(15), '| [', gaps.join(','), '] | [', vs.join(','), ']');
    }
  }
  if (cups.every(c => c.s > sNeck + 150)) break;
}
console.log('\n窄口前同时排队的最大杯数:', maxQueue, maxQueue >= 3 ? '✓ 形成排队通过' : '✗ 排队不明显');
