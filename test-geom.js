/* Node 验证：曲率/速度场/窄口/自交风险 */
const G = require('./geom.js');

const path = G.createPreset();
console.log('采样点数 N =', path.N, ' 总长 L =', path.L.toFixed(1), 'px');

// 曲率与速度统计
let kMax = 0, kMaxS = 0, vMin = Infinity, vMinS = 0, vMax = 0;
for (let i = 0; i < path.N; i++) {
  const k = Math.abs(path.kappa[i]);
  if (k > kMax) { kMax = k; kMaxS = path.s[i]; }
  if (path.vGeom[i] < vMin) { vMin = path.vGeom[i]; vMinS = path.s[i]; }
  vMax = Math.max(vMax, path.vGeom[i]);
}
console.log('最大曲率 κ =', kMax.toFixed(5), '1/px  (最小转弯半径 R =', (1 / kMax).toFixed(1), 'px) 于 s =', kMaxS.toFixed(0));
console.log('速度场: vMax =', vMax.toFixed(1), ' vMin =', vMin.toFixed(1), 'px/s 于 s =', vMinS.toFixed(0));

// 窄口位置（P7 附近，找最小半宽）
let hMin = Infinity, hMinS = 0;
for (let i = 0; i < path.N; i++) {
  if (path.halfW[i] < hMin) { hMin = path.halfW[i]; hMinS = path.s[i]; }
}
console.log('窄口最小半宽 =', hMin.toFixed(1), 'px (全宽', (hMin * 2).toFixed(1), ') 于 s =', hMinS.toFixed(0));
const fNeck = path.frameAt(hMinS);
console.log('窄口处自然速度 =', fNeck.v.toFixed(1), 'px/s, 切线角 =', (fNeck.theta * 180 / Math.PI).toFixed(1), '°');

// 直道采样（取前 1/6 段）
const fStraight = path.frameAt(path.L * 0.08);
console.log('直道处: κ =', Math.abs(fStraight.kappa).toFixed(5), ' v =', fStraight.v.toFixed(1), 'px/s 半宽 =', fStraight.halfW.toFixed(1));

// 边界检查：河岸多边形不能超出画面
let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
for (let i = 0; i < path.N; i++) {
  const f = path.frameAt(path.s[i]);
  minX = Math.min(minX, f.x - f.halfW); maxX = Math.max(maxX, f.x + f.halfW);
  minY = Math.min(minY, f.y - f.halfW); maxY = Math.max(maxY, f.y + f.halfW);
}
console.log('水面外边界: x[' + minX.toFixed(0) + ', ' + maxX.toFixed(0) + '] y[' + minY.toFixed(0) + ', ' + maxY.toFixed(0) + ']');

// 粗略自交检测：非相邻线段最小距离，与两点处半宽之和比较
let minGap = Infinity, gapPair = null, gapClear = Infinity;
const STEP = 3;
function segDist(ax, ay, bx, by, cx, cy, dx, dy) {
  // 两线段最小距离的简化：端点到线段
  function ptSeg(px, py, qx, qy, rx, ry) {
    const vx = rx - qx, vy = ry - qy;
    const t = Math.max(0, Math.min(1, ((px - qx) * vx + (py - qy) * vy) / Math.max(1e-9, vx * vx + vy * vy)));
    return Math.hypot(px - (qx + t * vx), py - (qy + t * vy));
  }
  return Math.min(ptSeg(ax, ay, cx, cy, dx, dy), ptSeg(bx, by, cx, cy, dx, dy),
                  ptSeg(cx, cy, ax, ay, bx, by), ptSeg(dx, dy, ax, ay, bx, by));
}
for (let i = 0; i < path.N - STEP; i += STEP) {
  for (let j = i + 40; j < path.N - STEP; j += STEP) {
    const a = path.pts[i], b = path.pts[i + STEP], c = path.pts[j], d = path.pts[j + STEP];
    const g = segDist(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y);
    const clearance = g - (path.halfW[i] + path.halfW[j]);
    if (clearance < gapClear) { gapClear = clearance; minGap = g; gapPair = [i, j]; }
  }
}
console.log('非相邻河段最小净距 =', gapClear.toFixed(1), 'px (中心距', minGap.toFixed(1), ', 采样对', gapPair, ') — 正值=无自交');

// 最近点查询检查
const probe = path.frameAt(hMinS);
const near = path.nearest(probe.x + probe.nx * 10, probe.y + probe.ny * 10);
console.log('nearest() 检验: 横向偏移期望 +10, 实测', near.lateral.toFixed(2), ', |s 误差| =', Math.abs(near.s - hMinS).toFixed(2), '(折线投影近似，<3px 可接受)');

// 速度对弧长的单调性区域统计（窄口前后 200px 内的平均速度）
let sum = 0, cnt = 0;
for (let s = Math.max(0, hMinS - 200); s <= Math.min(path.L, hMinS + 200); s += 10) {
  sum += path.frameAt(s).v; cnt++;
}
console.log('窄口前后 200px 平均速度 =', (sum / cnt).toFixed(1), 'px/s（全流场均值见下）');
let allSum = 0;
for (let s = 0; s < path.L; s += 10) { allSum += path.frameAt(s).v; }
console.log('全流场平均自然速度 =', (allSum / Math.ceil(path.L / 10)).toFixed(1), 'px/s');
