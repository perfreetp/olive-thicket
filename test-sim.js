/*
 * test-sim.js — 无头仿真：验证窄口排队、杯间避让、绕石、倾角物理
 * 逻辑与 app.js 保持同一套规则（Frenet 坐标）
 */
const G = require('./geom.js');

const CUP_A = 13, CUP_B = 8;
const G_EFF = 850, TILT_MAX = 0.5;
const LAT_K = 3.2, LAT_RETURN = 0.9, LAT_SPEED_MAX = 75, ACC_MAX = 260;
const LOOK_AHEAD = 95;

const path = G.createPreset();
let sNeck = 0, hMin = Infinity;
for (let i = 0; i < path.N; i++) {
  if (path.halfW[i] < hMin) { hMin = path.halfW[i]; sNeck = path.s[i]; }
}

// 与 app.js 相同的两块窄口石
const stones = [
  { s: sNeck, lateral: 33, r: 14 },
  { s: sNeck, lateral: -33, r: 14 }
];
console.log('窄口 s =', sNeck.toFixed(0), ' 半宽 =', hMin, ' 石块:', stones.map(st => 'lat=' + st.lateral).join(', '));
// 杯心允许区间：左石（lateral>0）内缘给上界，右石（lateral<0）内缘给下界
const boundFromLeftStone = stones[0].lateral - stones[0].r - CUP_B - 1;  // 负值
const boundFromRightStone = stones[1].lateral + stones[1].r + CUP_B + 1; // 正值
const gateMin = Math.min(boundFromLeftStone, boundFromRightStone);
const gateMax = Math.max(boundFromLeftStone, boundFromRightStone);
console.log('杯可通行横向区间: [', gateMin.toFixed(1), ',', gateMax.toFixed(1), '] 净宽', (gateMax - gateMin).toFixed(1), 'px（单杯需', CUP_B * 2, 'px，双杯并排需', CUP_B * 4, 'px）');

function stoneConstraints(cup) {
  let left = Infinity, right = -Infinity, brake = null;
  const steer = [];
  for (const st of stones) {
    const ds = st.s - cup.s;
    const reach = st.r + CUP_A;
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
    let boundL = fr.halfW - CUP_B - 1;
    let boundR = -(fr.halfW - CUP_B - 1);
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
          const roomL = boundL - Math.max(cup.d, o.d);
          const roomR = Math.min(cup.d, o.d) - boundR;
          dodgeSide = roomL > roomR ? -1 : 1;
        }
      } else if (dLong < needGap + 26 && dodgeSide === 0) {
        const closeness = 1 - (dLong - needGap) / 26;
        vTarget = Math.min(vTarget, o.v + (fr.v - o.v) * (1 - closeness * 0.7));
        if (Math.abs(cup.d - o.d) < CUP_B * 2 + 3) {
          const roomL = boundL - Math.max(cup.d, o.d);
          const roomR = Math.min(cup.d, o.d) - boundR;
          dodgeSide = roomL > roomR ? -1 : 1;
        }
      }
    }
    if (dodgeSide !== 0) dTarget += dodgeSide * (CUP_B * 2 + 4);
    dTarget = Math.max(boundR, Math.min(boundL, dTarget));

    const a = Math.max(-ACC_MAX, Math.min(ACC_MAX, (vTarget - cup.v) / Math.max(dt, 1e-4)));
    cup.v = Math.max(0, cup.v + a * dt);
    cup.s += cup.v * dt;
    let dDot = LAT_K * (dTarget - cup.d);
    dDot = Math.max(-LAT_SPEED_MAX, Math.min(LAT_SPEED_MAX, dDot));
    cup.d = Math.max(boundR, Math.min(boundL, cup.d + dDot * dt));

    const f2 = path.frameAt(cup.s);
    const aN = cup.v * cup.v * f2.kappa;
    const alphaT = Math.max(-TILT_MAX, Math.min(TILT_MAX, Math.atan(aN / G_EFF)));
    cup.tilt += (alphaT - cup.tilt) * Math.min(1, dt * 6);
  }
}

// —— 场景 1：在窄口上游连续放 5 只杯，观察排队 ——
console.log('\n=== 场景1：窄口排队（5 杯，初始纵向间距 55px）===');
const cups = [];
for (let i = 0; i < 5; i++) {
  cups.push({ s: sNeck - 320 + i * 55, d: 0, v: 80, tilt: 0 });
}
const dt = 1 / 60;
let queueObserved = false;
let maxTilt = 0;
for (let frame = 0; frame < 60 * 40; frame++) {
  step(cups, dt);
  // 统计窄口断面附近（±40px）同时存在的杯数
  const inGate = cups.filter(c => Math.abs(c.s - sNeck) < 40).length;
  if (inGate >= 2) queueObserved = true;
  for (const c of cups) maxTilt = Math.max(maxTilt, Math.abs(c.tilt));
  // 检查无重叠
  for (let i = 0; i < cups.length; i++) {
    for (let j = i + 1; j < cups.length; j++) {
      const ds = Math.abs(cups[i].s - cups[j].s);
      const dd = Math.abs(cups[i].d - cups[j].d);
      if (ds < CUP_A * 2 && dd < CUP_B * 2) {
        console.log('✗ 重叠! frame=' + frame, 'ds=' + ds.toFixed(1), 'dd=' + dd.toFixed(1));
        process.exit(1);
      }
    }
  }
  if (cups.every(c => c.s > sNeck + 200)) break;
}
const passed = cups.filter(c => c.s > sNeck + 100).length;
console.log('通过窄口杯数:', passed, '/ 5');
console.log('窄口处出现多杯尾随(排队):', queueObserved ? '✓ 是' : '✗ 否');
console.log('全程最大酒面倾角:', (maxTilt * 180 / Math.PI).toFixed(1), '°');

// 快照：某时刻各杯相对窄口的位置与速度
const snap = cups.map(c => ({ ds: (c.s - sNeck).toFixed(0), v: c.v.toFixed(1), d: c.d.toFixed(1) }));
console.log('终态快照 (ds=相对窄口, v, d):', JSON.stringify(snap));

// —— 场景 2：单杯从阻挡侧接近窄口石，验证侧移绕行 ——
console.log('\n=== 场景2：绕石侧移（杯初始 d=+12，正对左石）===');
const solo = [{ s: sNeck - 220, d: 12, v: 100, tilt: 0 }];
let minD = 12;
for (let frame = 0; frame < 60 * 20; frame++) {
  step(solo, dt);
  const c = solo[0];
  if (Math.abs(c.s - sNeck) < 30) minD = Math.min(minD, c.d);
  if (c.s > sNeck + 40) break;
}
const c = solo[0];
console.log('通过窄口时横向位置 d =', c.d.toFixed(1), '(杯心允许区间 [', gateMin.toFixed(1), ',', gateMax.toFixed(1), '])');
console.log('绕石结果:', (c.d >= gateMin && c.d <= gateMax && c.s > sNeck + 40) ? '✓ 从两石之间缝隙通过' : '✗ 未通过');

// —— 场景 3：倾角方向跟随曲率符号 ——
console.log('\n=== 场景3：倾角方向（左弯/右弯符号相反）===');
// 找曲率绝对值较大且符号相反的两个位置
let sPos = 0, sNeg = 0;
for (let s = 100; s < path.L - 100; s += 20) {
  const k = path.frameAt(s).kappa;
  if (k > 0.015 && !sPos) sPos = s;
  if (k < -0.015 && !sNeg) sNeg = s;
}
// 直接在弯点上放置杯体，迭代到倾角稳态（不动弧长）
function steadyTiltAt(s) {
  const f = path.frameAt(s);
  const v = 120;
  const aN = v * v * f.kappa;
  return Math.max(-TILT_MAX, Math.min(TILT_MAX, Math.atan(aN / G_EFF)));
}
const tiltPos = steadyTiltAt(sPos);
const tiltNeg = steadyTiltAt(sNeg);
// 动态验证：杯经过弯点时记录倾角峰值
function peakTilt(sBend) {
  const cup = { s: sBend - 60, d: 0, v: 120, tilt: 0 };
  let peak = 0;
  for (let f = 0; f < 200 && cup.s < sBend + 60; f++) {
    step([cup], dt);
    if (Math.abs(cup.s - sBend) < 25) peak = cup.tilt;
  }
  return peak;
}
const dyPos = peakTilt(sPos);
const dyNeg = peakTilt(sNeg);
console.log('正曲率弯 s=', sPos.toFixed(0), 'κ=', path.frameAt(sPos).kappa.toFixed(4), ' 稳态倾角=', tiltPos.toFixed(4), ' 动态峰值=', dyPos.toFixed(4));
console.log('负曲率弯 s=', sNeg.toFixed(0), 'κ=', path.frameAt(sNeg).kappa.toFixed(4), ' 稳态倾角=', tiltNeg.toFixed(4), ' 动态峰值=', dyNeg.toFixed(4));
console.log('倾角符号跟随曲率:', (tiltPos * tiltNeg < 0 && dyPos * dyNeg < 0) ? '✓ 相反（左右弯倾斜方向相反）' : '✗ 异常');

// —— 场景 4：直道 vs 弯道稳态速度 ——
console.log('\n=== 场景4：几何速度对比 ===');
const straight = path.frameAt(path.L * 0.05);
const bend = path.frameAt(sNeck);
console.log('直道 v =', straight.v.toFixed(1), 'px/s  窄口急弯 v =', bend.v.toFixed(1), 'px/s  比值 1:', (straight.v / bend.v).toFixed(2));
console.log(bend.v < straight.v * 0.5 ? '✓ 弯道明显减速' : '✗ 减速不足');
