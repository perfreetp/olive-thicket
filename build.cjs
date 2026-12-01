/* 组装自包含的 runner-fill-sim.html：内联 PixiJS + pixi-viewport + app.js */
const fs = require('fs');
const path = require('path');
const root = __dirname;

const page = fs.readFileSync(path.join(root, 'src', 'page.html'), 'utf8');
const pixi = fs.readFileSync(path.join(root, 'vendor', 'pixi.min.js'), 'utf8');
const vp = fs.readFileSync(path.join(root, 'vendor', 'pixi-viewport.umd.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf8');

// 防止库代码中出现 </script> 提前闭合脚本块
const safe = (s) => s.replace(/<\/script>/gi, '<\\/script>');

let out = page
  .replace('/*__PIXI_LIB__*/', () => safe(pixi))
  .replace('/*__VIEWPORT_LIB__*/', () => safe(vp))
  .replace('/*__APP_JS__*/', () => safe(app));

const target = path.join(root, 'runner-fill-sim.html');
fs.writeFileSync(target, out, 'utf8');
console.log('built', target, (out.length / 1024).toFixed(1) + ' KB');
