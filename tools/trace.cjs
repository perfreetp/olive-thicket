/* 追踪乘客轨迹，定位卡死/异常聚集 */
require('../js/sim.js');
const S = globalThis.StationSim;
const sim = S.createSim();
const DT = sim.constants.STEP;
const watch = [0, 1, 2, 3, 13, 15];

function snap(tag) {
  for (const id of watch) {
    const a = sim.agents[id];
    const g = a.goal;
    const gtxt = g ? (g.kind === 'queue' ? 'q:' + g.q.id : 'wander') : '-';
    const wp = a.path[a.pathIdx];
    console.log(`${tag} ${a.name} pos=(${a.x.toFixed(0)},${a.y.toFixed(0)}) st=${a.state} q=${a.q ? a.q.id : '-'} pi=${a.pathIdx}/${a.path.length} goal=${gtxt} wp=${wp ? `(${wp.x.toFixed(0)},${wp.y.toFixed(0)})` : '-'} v=(${a.vx.toFixed(1)},${a.vy.toFixed(1)})`);
  }
  console.log('');
}
snap('t=0 ');
for (let s = 1; s <= 40; s++) {
  for (let k = 0; k < 60; k++) sim.step(DT);
  if (s % 5 === 0) snap('t=' + s + 's');
}
// 卡住检测：统计每个 agent 每 10s 位移
console.log('=== 10s 窗口位移 ===');
let prev = sim.agents.map(a => [a.x, a.y]);
for (let w = 0; w < 6; w++) {
  for (let k = 0; k < 600; k++) sim.step(DT);
  const moves = sim.agents.map((a, i) => Math.hypot(a.x - prev[i][0], a.y - prev[i][1]).toFixed(0));
  console.log(`window${w}:`, moves.join(' '));
  prev = sim.agents.map(a => [a.x, a.y]);
}
