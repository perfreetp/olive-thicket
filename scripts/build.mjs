// 打包 src/main.js -> build/app.js（Pixi + pixi-viewport 全部内联），
// 并从根 index.html 抽取样式与 markup 生成 Artifact 用片段页 build/artifact.html。
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

mkdirSync('build', { recursive: true });

await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  outfile: 'build/app.js',
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
});

const html = readFileSync('index.html', 'utf8');
const styleMatch = html.match(/<style>[\s\S]*?<\/style>/);
const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/);
if (!styleMatch || !bodyMatch) throw new Error('index.html 中缺少 style/body');
const fragment = [
  '<title>病区院感分区推演</title>',
  '<meta name="claude:viewport-fit-sides" content="cover">',
  styleMatch[0],
  bodyMatch[1].replace(
    /<script[^>]*src=["'][^"']*app\.js["'][^>]*><\/script>/,
    '<script src="app.js" defer></script>',
  ),
].join('\n');
writeFileSync('build/artifact.html', fragment, 'utf8');

const size = (await import('node:fs')).statSync('build/app.js').size;
console.log(`[build] app.js ${(size / 1024).toFixed(0)} KB; artifact.html generated`);
