// Headless browser smoke test: load the page, drive the UI, assert no runtime errors.
import puppeteer from 'puppeteer-core';

const PAGE_URL = new URL('../../heatmap-arena.html', import.meta.url).href;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1400,900'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });

const errors = [];
page.on('console', (m) => { if (m.type() === 'error') { errors.push('console.error: ' + m.text()); console.log('[page]', m.text()); } });
page.on('pageerror', (e) => { errors.push('pageerror: ' + e.message); console.log('[pageerror]', e.message, e.stack?.split('\n')[1]); });

await page.goto(PAGE_URL, { waitUntil: 'networkidle0', timeout: 60000 });
// wait for the canvas with diagnostics
try {
  await page.waitForFunction(() => !!document.querySelector('#pixi-host canvas'), { timeout: 15000 });
} catch {
  const bodyHtml = await page.$eval('#pixi-host', (el) => el.innerHTML.slice(0, 300)).catch(() => 'host missing');
  console.log('pixi-host innerHTML:', bodyHtml);
  throw new Error('canvas never appeared');
}

// 1) canvas exists and WebGL is working
const canvasInfo = await page.evaluate(() => {
  const c = document.querySelector('#pixi-host canvas');
  return c ? { w: c.width, h: c.height } : null;
});
console.log('canvas:', JSON.stringify(canvasInfo));
if (!canvasInfo || canvasInfo.w === 0) throw new Error('canvas did not initialize');

// 2) initial heat computed
const ramp0 = await page.$eval('#ramp-max', (el) => el.textContent);
const win0 = await page.$eval('#win-label', (el) => el.textContent);
console.log('initial:', ramp0, '|', win0);

// 3) drag the timeline slider to the end -> heat must have migrated
await page.evaluate((dur) => {
  const s = document.getElementById('time-slider');
  s.value = String(dur - Number(document.querySelector('#window-seg button.on').dataset.win));
  s.dispatchEvent(new Event('input', { bubbles: true }));
}, 180);
await new Promise((r) => setTimeout(r, 400));
const win1 = await page.$eval('#win-label', (el) => el.textContent);
const ramp1 = await page.$eval('#ramp-max', (el) => el.textContent);
console.log('after slide:', win1, '|', ramp1);

// 4) toggle occlusion mode
await page.click('#mode-seg button[data-mode="none"]');
await new Promise((r) => setTimeout(r, 300));
const badge = await page.$eval('#mode-status', (el) => el.textContent.trim());
console.log('mode badge:', badge);
await page.click('#mode-seg button[data-mode="occ"]');

// 5) switch team filter and window length
await page.click('#team-seg button[data-team="1"]');
await page.click('#window-seg button[data-win="40"]');
await new Promise((r) => setTimeout(r, 300));
const status = await page.$eval('#status-line', (el) => el.textContent);
console.log('status:', status);

// 6) click the cell with maximum dwell (located via exposed data + viewport transform)
const box = await page.$eval('#pixi-host canvas', (c) => {
  const r = c.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
const clickPoint = await page.evaluate(() => {
  const dwell = window.__lastDwell;
  let best = 0, bi = 0;
  for (let i = 0; i < dwell.length; i++) if (dwell[i] > best) { best = dwell[i]; bi = i; }
  const COLS = 30, CELL = 35;
  const col = bi % COLS, row = Math.floor(bi / COLS);
  const world = { x: col * CELL + CELL / 2, y: row * CELL + CELL / 2 };
  const sp = window.__viewport.toScreen(world);
  return { screen: { x: sp.x, y: sp.y }, world, best, index: bi };
});
console.log('max cell:', JSON.stringify(clickPoint));
await page.mouse.click(box.x + clickPoint.screen.x, box.y + clickPoint.screen.y);
await new Promise((r) => setTimeout(r, 300));
const readoutShown = await page.$eval('#readout', (el) => el.classList.contains('show'));
const readout = await page.evaluate(() => ({
  cell: document.getElementById('ro-cell').textContent,
  dwell: document.getElementById('ro-dwell').textContent,
  occ: document.getElementById('ro-occ').textContent,
  eff: document.getElementById('ro-eff').textContent,
}));
console.log('readout shown:', readoutShown, JSON.stringify(readout));
if (!readoutShown) throw new Error('cell readout did not open');
if (!/s$/.test(readout.dwell)) throw new Error('readout dwell malformed');
if (parseFloat(readout.dwell) < clickPoint.best - 0.01 || parseFloat(readout.dwell) > clickPoint.best + 0.01) {
  throw new Error(`readout dwell ${readout.dwell} != computed ${clickPoint.best}`);
}

// 6b) occlusion A/B comparison on the same cell and same window
const occStats = await page.evaluate(async () => {
  const out = {};
  const dwell = window.__lastDwell;
  let best = 0, bi = 0;
  for (let i = 0; i < dwell.length; i++) if (dwell[i] > best) { best = dwell[i]; bi = i; }
  out.index = bi; out.raw = best;
  // occluded ratios live in closure; read via the readout panel instead
  const clickCell = (index) => {
    const COLS = 30, CELL = 35;
    return { col: index % COLS, row: Math.floor(index / COLS) };
  };
  out.cell = clickCell(bi);
  return out;
});
// find an occluded cell that actually has dwell, via the readout by scanning in-page geometry
const blockedSample = await page.evaluate(() => {
  // recompute occlusion on the fly using the same rule, exposed through __occluders
  return window.__findBlockedHotCell ? window.__findBlockedHotCell() : null;
});
if (blockedSample) {
  console.log('blocked hot cell:', JSON.stringify(blockedSample));
  const { col, row } = blockedSample;
  const CELL = 35;
  const sp = await page.evaluate(({ col, row, CELL }) =>
    window.__viewport.toScreen({ x: col * CELL + CELL / 2, y: row * CELL + CELL / 2 }), { col, row, CELL });
  await page.mouse.click(box.x + sp.x, box.y + sp.y);
  await new Promise((r) => setTimeout(r, 200));
  const occMode = await page.evaluate(() => ({
    occ: document.getElementById('ro-occ').textContent,
    eff: document.getElementById('ro-eff').textContent,
    dwell: document.getElementById('ro-dwell').textContent,
  }));
  await page.click('#mode-seg button[data-mode="none"]');
  await new Promise((r) => setTimeout(r, 200));
  const noneMode = await page.evaluate(() => ({
    eff: document.getElementById('ro-eff').textContent,
    mode: document.getElementById('ro-mode').textContent,
  }));
  await page.click('#mode-seg button[data-mode="occ"]');
  console.log('same cell | occ mode:', JSON.stringify(occMode), '| no-occ mode:', JSON.stringify(noneMode));
  if (parseFloat(occMode.occ) <= 0) throw new Error('expected blocked cell to show occlusion > 0');
  if (parseFloat(occMode.eff) >= parseFloat(occMode.dwell)) throw new Error('attenuated value must be below raw');
  if (Math.abs(parseFloat(noneMode.eff) - parseFloat(occMode.dwell)) > 0.01) {
    throw new Error('no-occ mode must show the raw dwell');
  }
}

// 7) zoom via wheel + verify the heat layer stays aligned in world coords
//    (round-trip a heat cell centre through toScreen/toWorld at several zoom levels)
const alignment = await page.evaluate(() => {
  const vp = window.__viewport;
  const probes = [
    { x: 35 * 7 + 17.5, y: 35 * 5 + 17.5 },
    { x: 35 * 22 + 17.5, y: 35 * 14 + 17.5 },
    { x: 525, y: 350 },
  ];
  const results = [];
  for (const zoom of [1, 1.6, 2.4, 0.8]) {
    vp.setZoom(zoom, true);
    for (const p of probes) {
      const s = vp.toScreen(p);
      const back = vp.toWorld(s); // screen -> world
      const err = Math.hypot(back.x - p.x, back.y - p.y);
      results.push({ zoom, err: Number(err.toFixed(6)) });
      if (err > 0.5) return { ok: false, results };
    }
  }
  return { ok: true, results };
});
console.log('world<->screen alignment across zooms:', alignment.ok, '| max err',
  Math.max(...alignment.results.map((r) => r.err)), 'px');
if (!alignment.ok) throw new Error('heat layer drifts from field coords under zoom');
const scaleBeforeWheel = await page.evaluate(() => window.__viewport.scale.x);
await page.mouse.move(box.x + box.w / 2, box.y + box.h / 2);
await page.mouse.wheel({ deltaY: -400 });
await new Promise((r) => setTimeout(r, 600));
const afterZoom = await page.evaluate(() => {
  const vp = window.__viewport;
  return vp ? { scale: vp.scale.x, x: vp.x, y: vp.y } : null;
});
console.log('wheel zoom scale:', scaleBeforeWheel.toFixed(3), '->', afterZoom.scale.toFixed(3));
if (!afterZoom || afterZoom.scale <= scaleBeforeWheel + 0.01) throw new Error('wheel zoom did not change scale');

// 8) pan via drag
await page.mouse.move(box.x + 300, box.y + 300);
await page.mouse.down();
await page.mouse.move(box.x + 420, box.y + 360, { steps: 8 });
await page.mouse.up();
await new Promise((r) => setTimeout(r, 300));
const afterPan = await page.evaluate(() => ({ x: window.__viewport.x, y: window.__viewport.y }));
console.log('viewport after drag pan:', JSON.stringify(afterPan));

// 9) play button advances the timeline (start mid-match so the 2.2s sample cannot wrap)
await page.evaluate(() => {
  const s = document.getElementById('time-slider');
  s.value = '40';
  s.dispatchEvent(new Event('input', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 200));
await page.click('#play-btn');
const tBefore = await page.$eval('#time-slider', (s) => s.value);
await new Promise((r) => setTimeout(r, 2200));
const tAfter = await page.$eval('#time-slider', (s) => s.value);
const playIcon = await page.$eval('#play-btn', (b) => b.textContent);
console.log('playback slider:', tBefore, '->', tAfter, '| icon:', playIcon);
if (Number(tAfter) <= Number(tBefore)) throw new Error('playback did not advance');
await page.click('#play-btn'); // pause again

await page.screenshot({ path: new URL('./shot-final.png', import.meta.url).pathname.replace(/^\//, '') });

if (errors.length) {
  console.error('RUNTIME ERRORS:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('BROWSER SMOKE TEST PASSED');
await browser.close();
