const RP = require('../js/model.js');
const seed = 42;
const noise = RP.makeNoise2D(seed + 12345);
function makeComp(c) { return { center: c, thick: 12, top: c - 6, bottom: c + 6 }; }

for (const cc of [26, 55, 12]) {
  const comp = makeComp(cc);
  const m = RP.buildRoots(seed, comp);
  let cross = 0, subTotal = 0, cluster = 0, lenCross = 0, lenOther = 0;
  for (const lat of m.laterals) {
    const L = RP.lengthOf(lat.pts);
    subTotal += lat.subs.length;
    cluster += lat.subs.filter(s => s.cluster).length;
    if (lat.crossed) { cross++; lenCross += L; } else lenOther += L;
  }
  console.log(`\n=== comp center ${cc}cm [${comp.top}-${comp.bottom}] ===`);
  console.log(`laterals=${m.laterals.length} crossing=${cross} avgLenCross=${(lenCross/Math.max(1,cross)).toFixed(1)} avgLenOther=${(lenOther/Math.max(1,m.laterals.length-cross)).toFixed(1)}`);
  console.log(`secondaries total=${subTotal} clusterExtra=${cluster}`);
  const rows = [];
  for (let d = 0; d <= 100; d += 10) {
    const th = RP.sliceMoisture(d, comp, noise);
    const rld = RP.rldAt(m, d);
    rows.push(`d${String(d).padStart(3)} θ=${(th*100).toFixed(1)}% RLD=${rld.toFixed(2)}`);
  }
  console.log(rows.join('\n'));
}
// pore counts
const pores = RP.buildPores(seed);
console.log('\npores nodes=', pores.nodes.length, 'edges=', pores.edges.length);
