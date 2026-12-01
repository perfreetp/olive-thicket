// 验证直接以 file:// 打开根 index.html 是否可用（无服务器、无网络）。
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'file:///D:/ccfb/runs/46366/workspace/index.html';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1600, height: 900 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`CONSOLE: ${m.text()}`); });
await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
await page.waitForFunction(() => !!(window.__wardDemo && document.querySelector('#pixi-mount canvas')), { timeout: 20000 });
await new Promise((r) => setTimeout(r, 1800));
const ok = await page.evaluate(() => {
  const d = window.__wardDemo.compute();
  return { beds: d.totals.beds, iso: d.totals.isoWards, routes: d.routes.length, canvas: !!document.querySelector('#pixi-mount canvas') };
});
await page.screenshot({ path: 'shots/15-file-protocol.png' });
console.log('FILE:// OK', JSON.stringify(ok));
console.log('ERRORS:', errors.length ? `\n${[...new Set(errors)].join('\n')}` : 'none');
await browser.close();
process.exit(errors.length ? 1 : 0);
