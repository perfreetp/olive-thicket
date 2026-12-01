// 补充 QA：粒子归属诊断、暗色主题、放大特写、真实滑块拖拽。
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'],
  defaultViewport: { width: 1600, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`CONSOLE: ${m.text()}`); });

await page.goto('http://127.0.0.1:8123/', { waitUntil: 'networkidle0', timeout: 40000 });
await page.waitForFunction(() => !!(window.__wardDemo && document.querySelector('#pixi-mount canvas')), { timeout: 20000 });
await new Promise((r) => setTimeout(r, 1500));

// 1) 混流模式粒子诊断：不应有 y>58（污物通道）的粒子
await page.evaluate(() => { window.__wardDemo.setIso(24); window.__wardDemo.setSplit(false); });
await new Promise((r) => setTimeout(r, 900));
const mot = await page.evaluate(() => {
  const sc = window.__wardDemo.scene;
  return sc.motions.map((m) => ({ x: +m.sprite.position.x.toFixed(1), y: +m.sprite.position.y.toFixed(1) }));
});
const onD = mot.filter((m) => m.y > 58);
const onC = mot.filter((m) => m.y >= 26 && m.y <= 32);
console.log(`motions=${mot.length} onCleanCorridor=${onC.length} onDirtyCorridor=${onD.length}`);
if (onD.length) console.log('UNEXPECTED D PARTICLES:', JSON.stringify(onD));
await page.screenshot({ path: 'shots/10-qa-mixed.png' });

// 2) 暗色主题
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await page.evaluate(() => {
  window.__wardDemo.setSplit(true);
  window.__wardDemo.setIso(10);
  window.__wardDemo.setPreset('A');
  window.__wardDemo.select(null);
});
await new Promise((r) => setTimeout(r, 1200));
await page.screenshot({ path: 'shots/11-dark.png' });
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);

// 3) 放大特写 S4
await page.evaluate(() => window.__wardDemo.focusSelect('S4'));
await new Promise((r) => setTimeout(r, 1000));
const zoom = await page.evaluate(() => window.__wardDemo.scene.viewport.scale.x);
console.log('focus S4 scale =', zoom.toFixed(2), 'selected =', await page.evaluate(() => window.__wardDemo.state.selectedId));
await page.screenshot({ path: 'shots/12-zoom-S4.png' });

// 4) 真实鼠标拖拽滑块
const sb = await page.$eval('#iso-slider', (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
await page.mouse.move(sb.x + sb.w * 0.17, sb.y + sb.h / 2);
await page.mouse.down();
await page.mouse.move(sb.x + sb.w * 0.55, sb.y + sb.h / 2, { steps: 10 });
await page.mouse.up();
await new Promise((r) => setTimeout(r, 800));
const sliderVal = await page.$eval('#iso-slider', (el) => el.value);
const stateIso = await page.evaluate(() => window.__wardDemo.state.isoBeds);
console.log(`real drag -> slider.value=${sliderVal} state.isoBeds=${stateIso}`);
await page.screenshot({ path: 'shots/13-real-slider.png' });

// 5) 真实点击右侧排名列表第 3 行（8号病房 S2）
const row = await page.$('.rank-row[data-room="S2"]');
const rb = await row.boundingBox();
await page.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2);
await new Promise((r) => setTimeout(r, 900));
const picked = await page.evaluate(() => window.__wardDemo.state.selectedId);
console.log('rank-list click -> selected =', picked);
await page.screenshot({ path: 'shots/14-rank-click-S2.png' });

console.log('ERRORS:', errors.length ? `\n${[...new Set(errors)].join('\n')}` : 'none');
await browser.close();
process.exit(errors.length ? 1 : 0);
