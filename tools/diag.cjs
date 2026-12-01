/* 诊断：热格位置 + 队列/状态随时间分布 */
require('../js/sim.js');
const S = globalThis.StationSim;
const sim = S.createSim();
const DT = sim.constants.STEP;

function topCells(n) {
  const arr = [...sim.spatialHeat].map((v, k) => ({ v, gx: k % sim.constants.SGW, gy: (k / sim.constants.SGW) | 0 }))
    .filter(c => c.v > 0).sort((a, b) => b.v - a.v).slice(0, n);
  return arr.map(c => {
    const x = c.gx * 40 + 20, y = c.gy * 40 + 20;
    return `(${x},${y}) ${sim.zoneAt(x, y).name} v=${c.v.toFixed(0)}`;
  });
}

for (let s = 1; s <= 120; s++) {
  for (let k = 0; k < 60; k++) sim.step(DT);
  if (s % 10 === 0) {
    const states = {};
    for (const a of sim.agents) states[a.state] = (states[a.state] || 0) + 1;
    const q = sim.allQueues.map(q => `${q.id}:${q.order.length}`).join(' ');
    console.log(`t=${s}s states=${JSON.stringify(states)} queues=[${q}]`);
  }
}
console.log('\nTop heat cells:\n' + topCells(10).join('\n'));
console.log('\nZone contact:', Object.entries(sim.zoneContact).map(([k, v]) => `${k}=${v.toFixed(0)}`).join(' '));
console.log('Hottest pairs:', (() => {
  const ps = [];
  for (let i = 0; i < 16; i++) for (let j = i + 1; j < 16; j++) ps.push([i, j, sim.CM[i * 16 + j]]);
  return ps.sort((a, b) => b[2] - a[2]).slice(0, 6).map(p => `${S.NAMES[p[0]]}x${S.NAMES[p[1]]}=${p[2].toFixed(1)}`).join('  ');
})());
