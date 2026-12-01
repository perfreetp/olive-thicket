// 把 index.html 与本地 Babylon / 业务脚本打包成单个自包含 dist/momei.html
// 用法: node tools/build-standalone.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const write = (p, s) => {
  const full = path.join(root, p);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, s);
};

// 内联脚本中防止 </script> 提前闭合标签
const inline = js => js.replace(/<\/script>/g, '<\\/script>');

let html = read('index.html');
const babylon = read('lib/babylon.min.js');
const fractal = read('src/fractal.js');
const scene = read('src/ink-scene.js');

const repl = (from, to) => {
  if (!html.includes(from)) throw new Error('未找到标记: ' + from);
  // 用函数返回替换串，避免 to 中的 $& / $' 等被当作替换模式（Babylon 源码含此类序列）
  html = html.replace(from, function () { return to; });
};

repl(
  '<script src="lib/babylon.min.js" onerror="window.__babylonLocalFailed=true;"></script>',
  '<script>\n/* Babylon.js 7.22.0 (本地内联) */\n' + inline(babylon) + '\n</script>'
);
repl('<script src="src/fractal.js"></script>',
  '<script>\n/* src/fractal.js */\n' + inline(fractal) + '\n</script>');
repl('<script src="src/ink-scene.js"></script>',
  '<script>\n/* src/ink-scene.js */\n' + inline(scene) + '\n</script>');

write('dist/momei.html', html);
const stat = fs.statSync(path.join(root, 'dist', 'momei.html'));
console.log('built dist/momei.html', (stat.size / 1024 / 1024).toFixed(2), 'MB');
console.log('has BABYLON marker:', html.includes('Babylon.js v7') || html.includes('BABYLON'));
console.log('has hook:', html.includes('__MOMEI__'));
console.log('remaining external src refs:', (html.match(/<script[^>]+src=/g) || []).length);

/* ---- Artifact 发布用片段：按 Artifact 页面契约，不含 doctype/html/head/body 骨架 ---- */
const styleMatch = html.match(/<style>[\s\S]*?<\/style>/);
const bodyMatch = html.match(/<body>([\s\S]*?)<\/body>/);
if (!styleMatch || !bodyMatch) throw new Error('无法提取 style/body');
let frag = '<title>墨梅 · 分形生长动画</title>\n' + styleMatch[0] + '\n' + bodyMatch[1];
// body 内的三个外部脚本标签替换为内联（此时 babylon 标签仍是原始外部引用形态）
frag = frag.replace(
  '<script src="lib/babylon.min.js" onerror="window.__babylonLocalFailed=true;"></script>',
  function () { return '<script>\n/* Babylon.js 7.22.0 (内联) */\n' + inline(babylon) + '\n</script>'; }
);
frag = frag.replace('<script src="src/fractal.js"></script>',
  function () { return '<script>\n/* src/fractal.js */\n' + inline(fractal) + '\n</script>'; });
frag = frag.replace('<script src="src/ink-scene.js"></script>',
  function () { return '<script>\n/* src/ink-scene.js */\n' + inline(scene) + '\n</script>'; });
write('dist/artifact.html', frag);
console.log('built dist/artifact.html', (fs.statSync(path.join(root, 'dist', 'artifact.html')).size / 1024 / 1024).toFixed(2), 'MB');
