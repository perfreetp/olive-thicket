/* 仿真核心冒烟测试：无重叠、分级正确、计数一致、高低速聚拢对比 */
const SortSim = require('../js/sim.js');

function run(label, slider, seconds) {
  const st = SortSim.createState();
  SortSim.reset(st);
  SortSim.setSpeedSlider(st, slider);
  const dt = 1 / 60;
  let maxOverlap = 0;
  let maxCluster = 1;
  let contactFrames = 0;
  let frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) {
    SortSim.step(st, dt);
    // 检查滚道相邻果间距
    const roll = st.fruits.filter(f => f.state === 'roll').sort((a, b) => a.x - b.x);
    let cluster = 1, cur = 1;
    for (let j = 0; j < roll.length - 1; j++) {
      const a = roll[j], b = roll[j + 1];
      const minD = a.r + b.r + 3;
      const gap = b.x - a.x;
      maxOverlap = Math.max(maxOverlap, minD - gap);
      if (gap < minD + 10) { contactFrames++; cur++; cluster = Math.max(cluster, cur); }
      else cur = 1;
    }
    maxCluster = Math.max(maxCluster, cluster);
    // 料箱内已落定果子不得重叠（网格槽位保证）
    const landedNow = st.fruits.filter(f => f.state === 'landed');
    for (let a = 0; a < landedNow.length; a++) {
      for (let b = a + 1; b < landedNow.length; b++) {
        const f = landedNow[a], g = landedNow[b];
        if (f.port !== g.port) continue;
        const dd = Math.hypot(f.x - g.x, f.y - g.y);
        const need = (f.d + g.d) / 2 + 2;
        if (dd < need - 0.5) throw new Error(`[${label}] bin overlap f${f.id} g${g.id}: ${dd.toFixed(1)} < ${need}`);
      }
    }
  }
  const landed = st.fruits.filter(f => f.state === 'landed');
  const byPort = [0, 0, 0];
  for (const f of landed) byPort[f.port]++;
  // 每个料口只允许对应档位
  for (const f of st.fruits) {
    if (f.port >= 0) {
      const expectTier = ['S', 'M', 'L'][f.port];
      if (f.tier !== expectTier) throw new Error(`[${label}] tier ${f.tier} 进了 ${f.port} 号口`);
    }
  }
  const countSum = st.counts.reduce((a, b) => a + b, 0);
  const dropped = st.fruits.filter(f => f.port >= 0).length;
  if (countSum !== dropped) throw new Error(`[${label}] counts ${st.counts} != dropped ${dropped}`);
  if (byPort.some((c, i) => c !== st.counts[i])) throw new Error(`[${label}] landed ${byPort} vs counts ${st.counts}`);
  console.log(`[${label}] t=${seconds}s fruits=${st.fruits.length} counts=${st.counts} landed=${landed.length} maxOverlap=${maxOverlap.toFixed(2)}px maxCluster=${maxCluster} contactFrames=${contactFrames}`);
  if (maxOverlap > 0.6) throw new Error(`[${label}] track overlap ${maxOverlap.toFixed(2)}px`);
  return st;
}

run('low-speed', 12, 90);
run('high-speed', 95, 60);
run('default', 42, 90);

// 重置 + 手动加果
const st = SortSim.createState();
SortSim.reset(st);
if (st.fruits.length !== 13) throw new Error('preset should be 13');
SortSim.spawnNext(st);
const last = st.fruits[st.fruits.length - 1];
if (st.fruits.length !== 14 || last.tier !== 'S') throw new Error('spawn cycle wrong');
SortSim.reset(st);
if (st.fruits.length !== 13 || st.counts[0] !== 0) throw new Error('reset failed');
console.log('smoke OK');
