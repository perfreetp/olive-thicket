/* 仿真内核无头冒烟测试：node tools/smoke.cjs */
require('../js/sim.js');
const S = globalThis.StationSim;
if (!S) { console.error('FAIL: StationSim not exported'); process.exit(1); }

const sim = S.createSim();
const DT = sim.constants.STEP;
let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

function minPairDist() {
  const a = sim.agents; let m = Infinity;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++)
    m = Math.min(m, Math.hypot(a[i].x - a[j].x, a[i].y - a[j].y));
  return m;
}
function finiteAll() {
  return sim.agents.every(a => Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.vx));
}

// 初始状态
ok(sim.agents.length === 16, '16 名乘客已生成');
ok(sim.history.length === 0, '初始历史为空');
ok(finiteAll(), '初始坐标全部有限');

// 运行 120 仿真秒
let minDistSeen = Infinity, maxQueue = 0;
const zoneSnap = () => Object.entries(sim.zoneContact).map(([k, v]) => `${k}:${v.toFixed(1)}`).join(' ');
for (let s = 0; s < 120; s++) {
  for (let k = 0; k < 60; k++) sim.step(DT);
  minDistSeen = Math.min(minDistSeen, minPairDist());
  const qc = sim.allQueues.reduce((n, q) => n + q.order.length, 0);
  maxQueue = Math.max(maxQueue, qc);
  for (const a of sim.agents) {
    if (!a.ghost && (a.x < 40 || a.x > 1240 || a.y < 44 || a.y > 780)) {
      ok(false, `乘客 ${a.name} 越界 (${a.x.toFixed(0)},${a.y.toFixed(0)}) state=${a.state}`);
      break;
    }
  }
}
ok(finiteAll(), '120s 后坐标全部有限');
ok(minDistSeen >= 14, `全程最小乘客间距 ${minDistSeen.toFixed(2)}px（无重叠，阈值14）`);
const hot = sim.hottestPair();
ok(hot.v > 5, `最热接触对 ${S.NAMES[hot.i]}×${S.NAMES[hot.j]} 累计 ${hot.v.toFixed(1)}s > 5s`);
const cmSum = sim.CM.reduce((a, b) => a + b, 0) / 2;
ok(cmSum > 60, `接触矩阵累计总共处时长 ${cmSum.toFixed(1)}s`);
ok(sim.history.length >= 118, `历史采样 ${sim.history.length} 点`);
ok(maxQueue >= 3, `窄口/服务点出现排队（峰值排队 ${maxQueue} 人）`);
console.log('  区域接触:', zoneSnap());
console.log('  区域停留:', Object.entries(sim.zoneDwell).map(([k, v]) => `${k}:${v.toFixed(0)}s`).join(' '));
console.log('  空间热格最大值:', Math.max(...sim.spatialHeat).toFixed(1));

// 叙事验证：楼梯口区域接触应处于前列
const zc = sim.zoneContact;
ok(zc.mouth + zc.stair > zc.hall * 0.5 || zc.mouth > 10, '楼梯口区域形成显著接触热区');

// 拖拽立柱 0 到楼梯口队列走廊，布局变更后重算并继续
const pillar = sim.pillars[0];
sim.moveDraggable(pillar, 580, 420);
sim.onLayoutChanged();
ok(true, '拖拽立柱至楼梯口并重建网格/重算路径无异常');
for (let s = 0; s < 30; s++) for (let k = 0; k < 60; k++) sim.step(DT);
ok(finiteAll(), '拖拽后再运行 30s 坐标有限');
ok(minPairDist() >= 13, `拖拽后最小间距 ${minPairDist().toFixed(2)}`);

// 拖拽闸机 5 堵上一条车道
const gate = sim.gates[5];
const gcx = gate.x + gate.w / 2, gcy = gate.y + gate.h / 2;
sim.moveDraggable(gate, gcx + 20, gcy);
sim.onLayoutChanged();
for (let s = 0; s < 20; s++) for (let k = 0; k < 60; k++) sim.step(DT);
ok(finiteAll(), '拖动闸机改变车道后运行正常');
ok(sim.hottestPair().v > hot.v, '接触值随时间继续升高');

// 重置
sim.reset();
ok(sim.hottestPair().v === 0, '重置后接触矩阵清零');
ok(sim.agents.length === 16, '重置后乘客恢复 16 人');
ok(sim.pillars[0].x === sim.pillars[0].hx, '立柱回到预置位置');
ok(sim.gates[5].x === sim.gates[5].hx - sim.gates[5].w / 2, '闸机回到预置位置');

console.log(failures === 0 ? '\nSMOKE PASSED' : `\nSMOKE FAILED: ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
