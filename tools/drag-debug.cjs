/* 拖拽与页面错误堆栈定位 */
const puppeteer = require('puppeteer-core');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = 'file:///D:/ccfb/runs/46359/workspace/station.html';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });
  page.on('pageerror', e => console.log('PAGEERROR STACK:\n' + (e.stack || e.message) + '\n---'));
  page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE:', m.text()); });
  await page.goto(url, { waitUntil: 'load' });
  await sleep(2000);
  await page.evaluate(() => { for (let k = 0; k < 3600; k++) window.__DEMO__.sim.step(1 / 60); window.__DEMO__.refresh(); });

  const mapping = await page.evaluate(() => {
    const cv = document.querySelector('#canvasHost canvas');
    const r = cv.getBoundingClientRect();
    const s = Math.min(r.width / 1280, r.height / 820);
    const ox = (r.width - 1280 * s) / 2, oy = (r.height - 820 * s) / 2;
    const toClient = (wx, wy) => ({ x: r.left + ox + wx * s, y: r.top + oy + wy * s });
    const p0 = window.__DEMO__.sim.pillars[0];
    return { rect: { l: r.left, t: r.top, w: r.width, h: r.height }, s, ox, oy,
      p0: { x: p0.x, y: p0.y }, start: toClient(p0.x, p0.y), end: toClient(720, 320) };
  });
  console.log('MAPPING', JSON.stringify(mapping, null, 1));

  // 方式 A：页面内直接派发 PointerEvent
  const dispatched = await page.evaluate(m => {
    const cv = document.querySelector('#canvasHost canvas');
    const pe = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse',
      clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1
    }));
    pe('pointerdown', m.start.x, m.start.y);
    for (let i = 1; i <= 10; i++) pe('pointermove',
      m.start.x + (m.end.x - m.start.x) * i / 10, m.start.y + (m.end.y - m.start.y) * i / 10);
    pe('pointerup', m.end.x, m.end.y);
    const p = window.__DEMO__.sim.pillars[0];
    return { x: +p.x.toFixed(1), y: +p.y.toFixed(1) };
  }, mapping);
  console.log('After in-page PointerEvent drag, pillar0 =', JSON.stringify(dispatched));
  await sleep(500);

  // 方式 B：Puppeteer 真实鼠标拖 2 号立柱 (852,232) -> (1000,300)
  const m2 = await page.evaluate(() => {
    const cv = document.querySelector('#canvasHost canvas');
    const r = cv.getBoundingClientRect();
    const s = Math.min(r.width / 1280, r.height / 820);
    const ox = (r.width - 1280 * s) / 2, oy = (r.height - 820 * s) / 2;
    const toC = (wx, wy) => ({ x: r.left + ox + wx * s, y: r.top + oy + wy * s });
    const p = window.__DEMO__.sim.pillars[2];
    return { a: toC(p.x, p.y), b: toC(1000, 300) };
  });
  await page.mouse.move(m2.a.x, m2.a.y); await sleep(150);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(m2.a.x + (m2.b.x - m2.a.x) * i / 10, m2.a.y + (m2.b.y - m2.a.y) * i / 10); await sleep(30); }
  await page.mouse.up();
  await sleep(600);
  console.log('After puppeteer mouse drag, pillar2 =', JSON.stringify(await page.evaluate(() => {
    const p = window.__DEMO__.sim.pillars[2]; return { x: +p.x.toFixed(1), y: +p.y.toFixed(1) };
  })));

  await sleep(2000);
  await browser.close();
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
