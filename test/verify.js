/* 几何核心 + 两组预置阵位的数值校验（Node 运行，不依赖浏览器） */
const C = require('../src/coverage.js');
const pc = require('../vendor/polygon-clipping.umd.min.js');

const terrain = C.createTerrain();
const F = C.FIELD;
const COLORS = { A1: '#f59e0b', A2: '#38bdf8', A3: '#a78bfa' };

const PRESETS = {
  A: {
    label: '方案A 坡前开阔组',
    antennas: [
      { id: 'A1', name: '甲·主站', color: COLORS.A1, x: 560, y: 700, az: 180, azWidth: 84, range: 620, h: 6, elMin: -12, elMax: 28 },
      { id: 'A2', name: '乙·南站', color: COLORS.A2, x: 330, y: 1000, az: 100, azWidth: 90, range: 600, h: 7, elMin: -10, elMax: 25 },
      { id: 'A3', name: '丙·北站', color: COLORS.A3, x: 300, y: 420, az: 352, azWidth: 70, range: 520, h: 6, elMin: -12, elMax: 26 }
    ]
  },
  B: {
    label: '方案B 坡后遮蔽组',
    antennas: [
      { id: 'A1', name: '甲·主站', color: COLORS.A1, x: 820, y: 202, az: 180, azWidth: 84, range: 620, h: 5, elMin: -12, elMax: 28 },
      { id: 'A2', name: '乙·东站', color: COLORS.A2, x: 1452, y: 700, az: 258, azWidth: 76, range: 560, h: 7, elMin: -10, elMax: 25 },
      { id: 'A3', name: '丙·西南站', color: COLORS.A3, x: 210, y: 830, az: 44, azWidth: 70, range: 520, h: 6, elMin: -12, elMax: 26 }
    ]
  }
};

function unionInfo(stations) {
  const u = pc.union(...stations.map(s => [s.ring]));
  let area = 0;
  for (const poly of u) poly.forEach((ring, ri) => { area += (ri === 0 ? 1 : -1) * C.ringArea(C.normalizeRing(ring)); });
  return { area, polygons: u.length, rings: u.reduce((n, p) => n + p.length, 0), u };
}

function report(key, preset) {
  console.log('\n================ ' + preset.label + ' ================');
  const stations = [];
  for (const ant of preset.antennas) {
    const inside = terrain.filter(o => C.pointInPoly({ x: ant.x, y: ant.y }, o.poly)).map(o => o.id);
    const st = C.computeStation(ant, terrain, F);
    stations.push(st);
    const cm = st.center;
    console.log(
      `${ant.id} pos=(${ant.x},${ant.y}) az=${ant.az} w=${ant.azWidth} R=${ant.range} h=${ant.h} inside=[${inside}]`
    );
    console.log(
      `   法线遮蔽角=${cm.maskDeg == null ? 'null' : cm.maskDeg.toFixed(2) + '°'} ` +
      `顶点=${cm.crest ? `${cm.crest.obsId} z=${cm.crest.z.toFixed(1)}m t=${cm.crest.t.toFixed(0)}m β=${cm.crest.betaDeg.toFixed(2)}°` : '无遮挡'} ` +
      `rCenter=${st.rCenter.toFixed(0)}m`
    );
    console.log(`   单站面积=${st.area.toFixed(0)} m² (${(st.area / 10000).toFixed(2)} ha)`);
    const masks = st.rays.map(r => r.mask == null ? null : r.mask);
    const valid = masks.filter(m => m != null);
    console.log(`   逐度遮蔽角: 有遮挡射线 ${valid.length}/${masks.length}, max=${valid.length ? Math.max(...valid).toFixed(1) : '-'}°`);
    const rs = st.rays.map(r => r.r);
    console.log(`   扇区半径 min/mean/max = ${Math.min(...rs).toFixed(0)} / ${(rs.reduce((a, b) => a + b, 0) / rs.length).toFixed(0)} / ${Math.max(...rs).toFixed(0)} m`);
  }
  const u = unionInfo(stations);
  console.log(`  >>> 并集: ${u.polygons} 个连通多边形 / ${u.rings} 环, 面积=${u.area.toFixed(0)} m² = ${(u.area / 10000).toFixed(2)} ha`);
  return { stations, u };
}

const resA = report('A', PRESETS.A);
const resB = report('B', PRESETS.B);

// 关键剧情：方案A 中只把同一副 A1 移到坡后（其余两站不动）
console.log('\n================ 剧情：方案A 阵列中仅移动 A1 -> 北岭坡后 ================');
const moved = PRESETS.A.antennas.map(a => ({ ...a }));
const a1 = moved.find(a => a.id === 'A1');
Object.assign(a1, { x: 820, y: 202, az: 180, h: 5 });
const stMoved = moved.map(a => C.computeStation(a, terrain, F));
const uMoved = unionInfo(stMoved);
console.log(`A1 面积=${stMoved[0].area.toFixed(0)} m², 遮蔽角=${stMoved[0].center.maskDeg?.toFixed(2)}°`);
console.log(`移动前并集面积=${resA.u.area.toFixed(0)} m² (${resA.u.polygons} 块)`);
console.log(`移动后并集面积=${uMoved.area.toFixed(0)} m² (${uMoved.polygons} 块)`);
console.log(`面积变化 ${((uMoved.area - resA.u.area) / resA.u.area * 100).toFixed(1)}%`);

// 断言：方案B 的 A1 必须被岭强烈削切
const bA1 = resB.stations[0];
if (bA1.area > 5000) throw new Error('方案B A1 削切不足: ' + bA1.area);
if (resA.stations[0].area < 80000) throw new Error('方案A A1 开阔扇区面积过小: ' + resA.stations[0].area);
if (resA.u.polygons < 2) throw new Error('方案A 应至少有一个合并并集块 + 北站');
console.log('\nALL ASSERTIONS PASSED');
