const { PARAMS, fullState, beamSolve } = require('./physics-core');
const p = PARAMS;

console.log('===== 场景演示 =====');
function line(s, tag) {
  const f = s.heel.map(t =>
    `#${t.x}m d=${t.draft.toFixed(2)}/${t.Tmax}${t.draft >= t.Tmax ? '⚠' : ' '} dDn=${t.dDn.toFixed(2)}`
  ).join(' | ');
  console.log(`[${tag}] ${f}`);
  console.log(`        Mmax=${(s.Mmax / 1000).toFixed(1)}kN·m@${s.MmaxX}m 最深=#${s.dmaxIdx} ${s.dmax.toFixed(2)}m ` +
    `Ksys=${isFinite(s.K_sys) ? s.K_sys.toFixed(2) : '∞'} phi=${(s.phiSys * 180 / Math.PI).toFixed(2)}° ` +
    `触限=${s.draftLimitHit} 倾覆=${s.capsizeHit}`);
}

line(fullState(p, null, 0), '空载 v=0');
line(fullState(p, 1, 0), '车刚上桥');
line(fullState(p, 10.5, 0), '车在1/4跨');
line(fullState(p, 21, 0), '车在跨中');

console.log('\n===== 车辆从岸向中拖动(v=0):谁先触吃水极限 =====');
let first = null;
for (let xv = 0; xv <= 21; xv += 1) {
  const s = fullState(p, xv, 0);
  if (s.draftLimitHit >= 0 && !first) first = { xv, idx: s.draftLimitHit };
  process.stdout.write(`x=${String(xv).padStart(2)}:${s.heel.map(t => t.draft.toFixed(2)).join('/')}  `);
  if (xv % 4 === 3) console.log();
}
console.log(`\n>>> 首次触限: x=${first.xv}m, 浮箱#${first.idx}`);

console.log('\n===== 触限后提高流速:倾覆从哪端先出现 =====');
for (let v = 0; v <= 4.01; v += 0.25) {
  const s = fullState(p, first.xv, v);
  console.log(`v=${v.toFixed(2)}  Ksys=${isFinite(s.K_sys) ? s.K_sys.toFixed(2) : '∞'}  phi=${(s.phiSys * 180 / Math.PI).toFixed(2)}°  ` +
    `最深下游=#${s.dDnIdx} ${s.dDnMax.toFixed(3)}m  边缘没入=${s.edgeLimitHit}  倾覆临界=${s.capsizeHit}`);
}

console.log('\n===== 流速平方关系校验(跨中,仅看总水动力) =====');
const s1 = fullState(p, 21, 1), s2 = fullState(p, 21, 2);
const F1 = s1.heel.reduce((a, t) => a + t.Ftot, 0), F2 = s2.heel.reduce((a, t) => a + t.Ftot, 0);
console.log(`v=1 总水动力=${F1.toFixed(0)}N; v=2 =${F2.toFixed(0)}N; 比值=${(F2 / F1).toFixed(2)} (应=4.00)`);

console.log('\n===== FEM 解析解对照 =====');
const p2 = JSON.parse(JSON.stringify(p)); p2.floats = []; p2.deckWeight = 0;
const b = beamSolve(p2, 21);
console.log(`集中力 Mmax FEM=${(Math.max(...b.Mnode.map(Math.abs)) / 1000).toFixed(1)} vs PL/4=${(p2.P * p2.L / 4 / 1000).toFixed(1)} kN·m`);
const p3 = JSON.parse(JSON.stringify(p)); p3.floats = []; p3.P = 0;
const b3 = beamSolve(p3, null);
console.log(`均布   Mmax FEM=${(Math.max(...b3.Mnode.map(Math.abs)) / 1000).toFixed(1)} vs qL²/8=${(p3.deckWeight * p3.L ** 2 / 8 / 1000).toFixed(1)} kN·m`);

console.log('\n===== 竖向平衡(全部工况) =====');
for (const [xv, v] of [[null, 0], [21, 0], [10.5, 2.5]]) {
  const s = fullState(p, xv, v);
  const totalR = s.heel.reduce((a, t) => a + t.R, 0) + s.beam.endR[0] + s.beam.endR[1];
  const load = p.deckWeight * p.L + (xv != null ? p.P : 0);
  console.log(`xv=${xv} v=${v}: 误差=${((totalR - load) / load * 100).toFixed(4)}%`);
}
