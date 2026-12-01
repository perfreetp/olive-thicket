/* 路径端点检查 */
require('../js/sim.js');
const S = globalThis.StationSim;
const sim = S.createSim();
const GW = 80;
const grid = sim.grid;
const cell = (gx, gy) => grid[gy * GW + gx];
console.log('grid cell (36,21) [stair goal 580,338]:', cell(36, 21), 'center', 36 * 16 + 8, 21 * 16 + 8);
console.log('grid cell (21,21) [mystery 344,344]:', cell(21, 21));
console.log('grid cell (2,30) [mystery 40,488]:', cell(2, 30));
console.log('grid cell (71,5) [exit goal 1145,94]:', cell(71, 5));
for (const a of sim.agents) {
  const g = a.goal;
  const last = a.path[a.path.length - 1];
  const first = a.path[0];
  console.log(`${a.name} goal=(${g.x.toFixed(0)},${g.y.toFixed(0)}) kind=${g.kind} pathLen=${a.path.length} first=(${first.x.toFixed(0)},${first.y.toFixed(0)}) last=(${last.x.toFixed(0)},${last.y.toFixed(0)})`);
}
