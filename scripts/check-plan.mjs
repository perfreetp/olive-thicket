import { plan, TOTAL_BEDS, shortestPath } from '../src/plan.js';

console.log('TOTAL_BEDS =', TOTAL_BEDS);
console.log('nodes =', plan.graph.nodes.size, 'edges =', plan.graph.edgeGeom.size);

console.log('\n病房距离排序（主键: 到污物通道网络; 次键: 到东污物电梯）:');
const order = [...plan.wards].sort((a, b) =>
  a.distDirty - b.distDirty || a.distDirtyLift - b.distDirtyLift || a.id.localeCompare(b.id));
for (const w of order) {
  console.log(
    `${w.id.padEnd(5)} ${w.name.padEnd(12)} beds=${String(w.bedCount).padStart(2)} ` +
    `distDirty=${w.distDirty.toFixed(1).padStart(6)}m lift=${w.distDirtyLift.toFixed(1).padStart(6)}m`
  );
  console.log(`       path: ${w.dirtyText}`);
}

console.log('\n滑块扩张序列:');
for (const n of [0, 1, 6, 7, 10, 14, 20, 28, 29, 32, 33, 38, 44, 50, 56, 57, 60]) {
  const iso = [];
  let a = 0;
  for (const w of order) {
    if (a >= n) break;
    iso.push(w.id);
    a += w.bedCount;
  }
  console.log(`slider=${String(n).padStart(2)} -> iso[${iso.join(',')}] actualBeds=${a}`);
}

// 路由查询验证
const G = plan.graph;
const C_ONLY = (l) => ['doorC', 'spineC'].includes(l);
const D_DIRECT = (l) => ['doorD', 'spineD'].includes(l);
const D_VIA_ENDS = (l) => ['doorC', 'spineC', 'connW', 'connE', 'spineD'].includes(l);
console.log('\n路由抽查（长度 m）:');
for (const id of ['N1', 'N3', 'N6', 'S1', 'S3', 'S4']) {
  const w = plan.wardById.get(id);
  const care = shortestPath(G, w.cleanDoorP, plan.endpoints.nurse, C_ONLY);
  const clean = shortestPath(G, w.cleanDoorP, plan.endpoints.cleanLift, C_ONLY);
  let dirty;
  if (w.dirtyDoorP) dirty = shortestPath(G, w.dirtyDoorP, plan.endpoints.dirtyLift, D_DIRECT);
  else dirty = shortestPath(G, w.cleanDoorP, plan.endpoints.dirtyLift, D_VIA_ENDS);
  console.log(`${id}: care=${care.length.toFixed(1)} clean=${clean.length.toFixed(1)} dirty=${dirty.length.toFixed(1)} dirtyNodes=${dirty.ids.length}`);
}

// 连续性校验：dirtyPoints 相邻坐标距离应与分段一致量级
let bad = 0;
for (const w of plan.wards) {
  for (const ids of []) { /* noop */ }
  const pts = w.dirtyPoints;
  for (let i = 0; i < pts.length - 1; i++) {
    if (!isFinite(Math.hypot(pts[i].x - pts[i + 1].x, pts[i].y - pts[i + 1].y))) bad++;
  }
}
console.log('\npoint continuity bad =', bad);
console.log('S2 beds:', plan.wardById.get('S2').beds.map((b) => `(${b.x.toFixed(1)},${b.y.toFixed(1)})`).join(' '));
