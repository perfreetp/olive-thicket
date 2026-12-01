/* 动态对比探针：低速 vs 高速下的聚拢程度与落口节奏 */
const SortSim = require('../js/sim.js');

function probe(label, slider, seconds, dragAt) {
  const st = SortSim.createState();
  SortSim.reset(st);
  SortSim.setSpeedSlider(st, slider);
  const dt = 1 / 60;
  const dropTimes = [[], [], []];
  let prevCounts = [0, 0, 0];
  let contactPairFrames = 0, totalRollFrames = 0, maxCluster = 1;
  const samples = [];
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) {
    const t = i * dt;
    if (dragAt && t === dragAt) SortSim.setSpeedSlider(st, 95);
    SortSim.step(st, dt);
    for (let p = 0; p < 3; p++) {
      if (st.counts[p] > prevCounts[p]) dropTimes[p].push(t.toFixed(1));
      prevCounts[p] = st.counts[p];
    }
    const roll = st.fruits.filter(f => f.state === 'roll').sort((a, b) => a.x - b.x);
    if (roll.length) {
      totalRollFrames++;
      let cp = 0, cluster = 1, cur = 1;
      for (let j = 0; j < roll.length - 1; j++) {
        const a = roll[j], b = roll[j + 1];
        const minD = a.r + b.r + 3;
        const gap = b.x - a.x;
        if (gap < minD + 2) { cp++; contactPairFrames++; cur++; cluster = Math.max(cluster, cur); }
        else cur = 1;
      }
      maxCluster = Math.max(maxCluster, cluster);
      if (i % 30 === 0) samples.push(`t=${t.toFixed(0)} roll=${roll.length} contactPairs=${cp} cluster=${cluster} counts=${st.counts.join('/')}`);
    }
  }
  console.log(`\n=== ${label} (slider ${slider}${dragAt ? ' ->95@' + dragAt : ''}) ${seconds}s ===`);
  console.log('drop times P1/P2/P3:', JSON.stringify(dropTimes));
  console.log(`maxCluster=${maxCluster} contact-pair frames=${contactPairFrames}/${totalRollFrames} roll-frames (${(100*contactPairFrames/Math.max(1,totalRollFrames)).toFixed(1)}% frames with a touching pair)`);
  console.log(samples.slice(0, 12).join('\n'));
}

probe('LOW', 10, 30);
probe('HIGH', 95, 30);
probe('DRAG', 25, 30, 8);
