// 输出枝系布局 JSON：node tools/emit.js preset [out.json]
//                node tools/emit.js free <x> <y> [out.json]
const fs = require('fs');
const path = require('path');
const F = require(path.join(__dirname, '..', 'src', 'fractal.js'));

const args = process.argv.slice(2);
const kind = args[0] || 'preset';
let tree, out;
if (kind === 'preset') {
  tree = F.generateTree({ preset: true });
  out = args[1] || path.join(__dirname, 'preset.json');
} else if (kind === 'free') {
  const x = parseFloat(args[1] ?? '0.2');
  const y = parseFloat(args[2] ?? '-0.4');
  tree = F.treeFromPoint({ x, y }, false);
  out = args[3] || path.join(__dirname, 'free.json');
} else if (kind === 'selfcheck') {
  // 多组种子/位置的健全性检查
  let bad = 0;
  for (let i = 0; i < 200; i++) {
    const t = F.generateTree({ preset: false, seed: 1000 + i, origin: { x: 0, y: 0 } });
    for (const n of t.nodes) {
      if (![n.x0, n.y0, n.x1, n.y1, n.length, n.r0, n.r1, n.growStart].every(Number.isFinite)) {
        console.error('NaN node', i, n.id); bad++; break;
      }
      if (n.r1 > n.r0 + 1e-9) { console.error('radius grows', i, n.id); bad++; }
    }
    if (t.flowers.length !== Math.pow(2, t.maxDepth - 1)) { console.error('flower count', i); bad++; }
  }
  console.log(bad === 0 ? 'SELFCHECK_OK 200 trees' : `SELFCHECK_FAIL ${bad}`);
  process.exit(bad ? 1 : 0);
} else {
  console.error('unknown kind', kind);
  process.exit(2);
}

fs.writeFileSync(out, JSON.stringify(tree));
console.log(`wrote ${out}: ${tree.nodes.length} segments, ${tree.flowers.length} flowers, branchEnd=${tree.branchEnd.toFixed(2)}s bloomEnd=${tree.bloomEnd.toFixed(2)}s len=${tree.totalLength.toFixed(2)}`);
console.log('bounds', JSON.stringify({
  minX: tree.bounds.minX.toFixed(2), maxX: tree.bounds.maxX.toFixed(2),
  minY: tree.bounds.minY.toFixed(2), maxY: tree.bounds.maxY.toFixed(2)
}));
