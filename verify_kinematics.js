/* 最终机构验证：对置双卷封轮布局（真实封罐机结构，两轮分居罐口两侧） */
const DEG = Math.PI / 180;
const norm360 = a => ((a % 360) + 360) % 360;
const angDiff = (a, b) => { let d = norm360(a - b); return d > 180 ? d - 360 : d; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const smooth = t => t * t * (3 - 2 * t);

const C = { x: 0, y: -170 }, K = { x: 0, y: 240 };
const CONTACT_R = 108, REST_GAP = 13, TAU = 40, ETA0 = 12;
const TRACKS = [
  { r0: 62, H: 9.21, halfWidth: 20, rise: 10, peak: 0 },
  { r0: 40, H: 10.02, halfWidth: 20, rise: 10, peak: 0 },
];
const PIVOTS = [{ x: 210, y: -60 }, { x: -210, y: -60 }];
function camLift(tr, w) {
  const d = Math.abs(angDiff(w, tr.peak));
  if (d <= tr.halfWidth - tr.rise) return tr.H;
  if (d >= tr.halfWidth) return 0;
  return tr.H * smooth((tr.halfWidth - d) / tr.rise);
}
const levers = PIVOTS.map((P, i) => {
  const tr = TRACKS[i], mirror = i === 0 ? 1 : -1, D = dist(P, C);
  const angCP = Math.atan2(P.y - C.y, P.x - C.x) / DEG;
  const angPC = Math.atan2(C.y - P.y, C.x - P.x) / DEG;
  const angPK = Math.atan2(K.y - P.y, K.x - P.x) / DEG;
  const gamma = angCP + mirror * TAU;
  const T0 = { x: C.x + tr.r0 * Math.cos(gamma * DEG), y: C.y + tr.r0 * Math.sin(gamma * DEG) };
  const Lf = dist(P, T0), uf0 = Math.atan2(T0.y - P.y, T0.x - P.x) / DEG;
  const phi0 = Math.acos(clamp((D * D + Lf * Lf - tr.r0 ** 2) / (2 * D * Lf), -1, 1)) / DEG;
  const s = Math.abs(angDiff(uf0, angPC + phi0)) < Math.abs(angDiff(uf0, angPC - phi0)) ? 1 : -1;
  const v0 = angPK - s * ETA0, beta = v0 - s * phi0, PK = dist(P, K), target = CONTACT_R + REST_GAP;
  const Lr = PK * Math.cos(ETA0 * DEG) + Math.sqrt(target * target - PK * PK * Math.sin(ETA0 * DEG) ** 2);
  const alpha = norm360(angCP);
  tr.peak = i === 0 ? norm360(alpha - 11) : norm360(alpha + 169);
  return { i, P, tr, D, Lf, Lr, angPC, angPK, phi0, s, beta, alpha };
});
function solve(lv, h) {
  const r = lv.tr.r0 + h;
  const phi = Math.acos(clamp((lv.D ** 2 + lv.Lf ** 2 - r ** 2) / (2 * lv.D * lv.Lf), -1, 1)) / DEG;
  const uf = lv.angPC + lv.s * phi;
  const T = { x: lv.P.x + lv.Lf * Math.cos(uf * DEG), y: lv.P.y + lv.Lf * Math.sin(uf * DEG) };
  const rollAng = lv.beta + lv.s * phi;
  const Q = { x: lv.P.x + lv.Lr * Math.cos(rollAng * DEG), y: lv.P.y + lv.Lr * Math.sin(rollAng * DEG) };
  const gFree = dist(Q, K) - CONTACT_R;
  let gap = gFree, delta = 0, contact = false;
  if (gFree <= 0) { contact = true; gap = 0; delta = -gFree; }
  return { h, phi, T, Q, gFree, gap, delta, contact, force: contact ? 150 + 25 * delta : 0 };
}
// 对置断言：两轮轮心始终分居罐心两侧、互不越过对方半区
let overlap = 0, c1 = 0, c2 = 0, sideFail = 0, maxF = 0;
let minSep = Infinity;
const qx = [[Infinity, -Infinity], [Infinity, -Infinity]];
for (let th = 0; th < 360; th++) {
  const o = levers.map(lv => solve(lv, camLift(lv.tr, norm360(lv.alpha - th))));
  o.forEach((x, i) => { qx[i][0] = Math.min(qx[i][0], x.Q.x); qx[i][1] = Math.max(qx[i][1], x.Q.x); });
  // 轮1 应在左半区(x<0)，轮2 在右半区(x>0) —— 对置
  if (!(o[0].Q.x < 0 && o[1].Q.x > 0)) sideFail++;
  minSep = Math.min(minSep, dist(o[0].Q, o[1].Q));
  if (o[0].contact && o[1].contact) overlap++;
  if (o[0].contact) c1++; if (o[1].contact) c2++;
  maxF = Math.max(maxF, o[0].force, o[1].force);
}
const r0 = solve(levers[0], 0), p0 = solve(levers[0], TRACKS[0].H);
const r1 = solve(levers[1], 0), p1 = solve(levers[1], TRACKS[1].H);
console.log('一轮（右摆杆驱动，轮在罐口左侧）: 静Qx=' + r0.Q.x.toFixed(1) + ' 峰Qx=' + p0.Q.x.toFixed(1) +
  ' 峰过盈=' + p0.delta.toFixed(2) + ' F=' + p0.force.toFixed(0));
console.log('二轮（左摆杆驱动，轮在罐口右侧）: 静Qx=' + r1.Q.x.toFixed(1) + ' 峰Qx=' + p1.Q.x.toFixed(1) +
  ' 峰过盈=' + p1.delta.toFixed(2) + ' F=' + p1.force.toFixed(0));
console.log('轮1 Qx范围=[' + qx[0][0].toFixed(1) + ',' + qx[0][1].toFixed(1) + ']  轮2 Qx范围=[' + qx[1][0].toFixed(1) + ',' + qx[1][1].toFixed(1) + ']');
console.log('对置断言失败帧=' + sideFail + '（应0） 两轮最小间距=' + minSep.toFixed(1) + 'mm（>轮径26即不碰撞）');
console.log('同时压合=' + overlap + '°（应0） 压合窗口 c1=' + c1 + '° c2=' + c2 + '° 峰值力=' + maxF.toFixed(0) + 'N');
