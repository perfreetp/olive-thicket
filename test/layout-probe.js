/* 布局候选探针：验证「密集混流车队」预置在高速下形成大簇、低速下节奏分散 */
const SortSim = require('../js/sim.js');

const LAYOUT = [
  // A 队：左段，含 L→S、M→S 追尾界面，前导小果驶向 1 号口
  ['L', 110], ['S', 180], ['M', 245], ['S', 310],
  // B 队：跨 1 号口，含 L→S、L→M 追尾
  ['L', 400], ['S', 468], ['M', 530], ['L', 595], ['M', 655],
  // C 队：跨 2 号口，驶向 3 号口
  ['M', 720], ['L', 785], ['L', 855], ['L', 925]
];

function run(label, slider, seconds) {
  const st = SortSim.createState();
  SortSim.reset(st); // 清掉默认预置
  st.fruits.length = 0; st.nextId = 1; st.counts = [0, 0, 0];
  LAYOUT.forEach(([t, x]) => SortSim.spawnFruit(st, t, x));
  SortSim.setSpeedSlider(st, slider);
  const dt = 1 / 60;
  const dropTimes = [[], [], []];
  let prev = [0, 0, 0], maxCluster = 1;
  const perSecond = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    SortSim.step(st, dt);
    for (let p = 0; p < 3; p++) { if (st.counts[p] > prev[p]) dropTimes[p].push(+(i * dt).toFixed(1)); prev[p] = st.counts[p]; }
    const roll = st.fruits.filter(f => f.state === 'roll').sort((a, b) => a.x - b.x);
    let cluster = 1, cur = 1, contact = 0;
    for (let j = 0; j < roll.length - 1; j++) {
      const minD = roll[j].r + roll[j + 1].r + 3;
      if (roll[j + 1].x - roll[j].x < minD + 2) { contact++; cur++; cluster = Math.max(cluster, cur); }
      else cur = 1;
    }
    maxCluster = Math.max(maxCluster, cluster);
    if (i % 60 === 0) perSecond.push(`t=${(i*dt).toFixed(0)} roll=${roll.length} contact=${contact} cluster=${cluster} c=${st.counts.join('')}`);
  }
  console.log(`\n=== ${label} slider=${slider} === maxCluster=${maxCluster}`);
  console.log('drops:', JSON.stringify(dropTimes));
  console.log(perSecond.join('\n'));
}

run('HIGH replay', 95, 20);
run('LOW replay', 12, 45);
run('MID replay', 42, 40);
