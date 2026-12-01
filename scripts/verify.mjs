// 无头验证：启动系统 Chrome，加载页面，采集控制台错误，驱动状态并截图。
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

mkdirSync('shots', { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.env.URL || 'http://127.0.0.1:8123/';

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-dev-shm-usage',
    '--window-size=1600,900',
  ],
  defaultViewport: { width: 1600, height: 900, deviceScaleFactor: 1 },
});

const page = await browser.newPage();
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`CONSOLE: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}\n${e.stack || ''}`));

await page.goto(URL, { waitUntil: 'networkidle0', timeout: 40000 });
await page.waitForFunction(() => !!(window.__wardDemo && document.querySelector('#pixi-mount canvas')), { timeout: 20000 });
await new Promise((r) => setTimeout(r, 1800));

const init = await page.evaluate(() => {
  const d = window.__wardDemo.compute();
  const c = document.querySelector('#pixi-mount canvas');
  return {
    beds: d.totals.beds,
    isoWards: d.totals.isoWards,
    isoBeds: d.totals.isoBeds,
    counts: d.totals.counts,
    routes: d.routes.length,
    canvas: c ? { w: c.width, h: c.height, cssW: c.clientWidth, cssH: c.clientHeight } : null,
    slider: document.getElementById('iso-slider').value,
    presetBtns: document.querySelectorAll('.preset').length,
    rankRows: document.querySelectorAll('.rank-row').length,
    cmpRows: document.querySelectorAll('.cmp-table tbody tr').length,
  };
});
console.log('INIT', JSON.stringify(init, null, 2));
await page.screenshot({ path: 'shots/01-initial.png' });

// 滑块 -> 24（应划入 S4,S3,S2 = 22 床，再加 S1? 目标24: 序列 S4 6, S3 14, S2 22, S1 28 -> iso 4 间 28 床）
await page.evaluate(() => window.__wardDemo.setIso(24));
await new Promise((r) => setTimeout(r, 700));
const s24 = await page.evaluate(() => {
  const d = window.__wardDemo.compute();
  return { iso: d.expansion.map((e) => e.id), isoBeds: d.totals.isoBeds, near: d.totals.nearBeds, counts: d.totals.counts };
});
console.log('ISO24', JSON.stringify(s24));
await page.screenshot({ path: 'shots/02-iso24-A.png' });

// 切配比 B
await page.evaluate(() => window.__wardDemo.setPreset('B'));
await new Promise((r) => setTimeout(r, 700));
const bCounts = await page.evaluate(() => window.__wardDemo.compute().totals.counts);
console.log('PRESET-B counts', JSON.stringify(bCounts));
await page.screenshot({ path: 'shots/03-iso24-B.png' });

// 关洁污分流
await page.evaluate(() => window.__wardDemo.setSplit(false));
await new Promise((r) => setTimeout(r, 900));
const modes = await page.evaluate(() => {
  const d = window.__wardDemo.compute();
  return { families: [...new Set(d.routes.map((r) => r.family))], loads: Object.fromEntries(Object.entries(d.loads).map(([k, m]) => [k, m.size])) };
});
console.log('MIXED mode', JSON.stringify(modes));
await page.screenshot({ path: 'shots/04-mixed-B.png' });

// 选中 N3（最远之一，路径经西端核）
await page.evaluate(() => window.__wardDemo.select('N3'));
await new Promise((r) => setTimeout(r, 600));
const card = await page.$eval('#info-card', (el) => el.innerText);
console.log('CARD N3:\n' + card.slice(0, 900));
await page.screenshot({ path: 'shots/05-select-N3.png' });

// 回到分流开 + 默认滑块 + 选 S4（最近）
await page.evaluate(() => { window.__wardDemo.setSplit(true); window.__wardDemo.setIso(10); window.__wardDemo.setPreset('A'); window.__wardDemo.select('S4'); });
await new Promise((r) => setTimeout(r, 700));
await page.screenshot({ path: 'shots/06-select-S4-default.png' });

// 真实鼠标点击画布中央偏下区域（验证 viewport 点击拾取链路）——先取画布位置
const box = await page.$eval('#pixi-mount canvas', (c) => {
  const r = c.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
console.log('CANVAS BOX', JSON.stringify(box));
// 移动到 S4 屏幕位置：用 scene 视口变换把世界(116,45)映射到屏幕
const s4screen = await page.evaluate(() => {
  const sc = window.__wardDemo.scene;
  const p = sc.viewport.toScreen({ x: 116 * 10, y: 45 * 10 });
  return { x: p.x, y: p.y, scale: sc.viewport.scale.x };
});
console.log('S4 screen in viewport coords', JSON.stringify(s4screen));
await page.mouse.move(box.x + s4screen.x, box.y + s4screen.y);
await new Promise((r) => setTimeout(r, 300));
await page.mouse.click(box.x + s4screen.x, box.y + s4screen.y);
await new Promise((r) => setTimeout(r, 600));
const afterClick = await page.evaluate(() => window.__wardDemo.state.selectedId);
console.log('after real mouse click selected =', afterClick);
await page.screenshot({ path: 'shots/07-mouse-click-S4.png' });

// 移动端视口
await page.setViewport({ width: 420, height: 900, deviceScaleFactor: 1 });
await new Promise((r) => setTimeout(r, 1000));
await page.screenshot({ path: 'shots/08-mobile.png' });

// Artifact 片段页
await page.goto('http://127.0.0.1:8123/build/artifact.html', { waitUntil: 'networkidle0', timeout: 40000 });
await page.waitForFunction(() => !!(window.__wardDemo && document.querySelector('#pixi-mount canvas')), { timeout: 20000 });
await new Promise((r) => setTimeout(r, 2000));
await page.screenshot({ path: 'shots/09-artifact.png' });

console.log('\nERRORS:', errors.length ? `\n${errors.join('\n')}` : 'none');
await browser.close();
process.exit(errors.length ? 1 : 0);
