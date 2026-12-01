// Capture representative screenshots for visual verification.
import puppeteer from 'puppeteer-core';

const PAGE_URL = new URL('../../heatmap-arena.html', import.meta.url).href;
const OUT = new URL('./', import.meta.url).pathname.replace(/^\//, '');
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', args: ['--no-sandbox', '--window-size=1400,900'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
page.on('pageerror', (e) => { console.error('PAGEERROR:', e.message); process.exitCode = 1; });
await page.goto(PAGE_URL, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => !!document.querySelector('#pixi-host canvas'));
await new Promise((r) => setTimeout(r, 1200));

// 1) initial window, team A (red) with occlusion
await page.screenshot({ path: OUT + 'shot-1-initial-teamA.png' });

// 2) slide to last window -> heat migrated to the right
await page.evaluate(() => {
  const s = document.getElementById('time-slider');
  s.value = s.max; s.dispatchEvent(new Event('input', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: OUT + 'shot-2-migrated-right.png' });

// 3) no-occlusion control at the same window
await page.click('#mode-seg button[data-mode="none"]');
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: OUT + 'shot-3-no-occlusion.png' });
await page.click('#mode-seg button[data-mode="occ"]');

// 4) team B early window (heat on the right initially for B)
await page.evaluate(() => {
  const s = document.getElementById('time-slider');
  s.value = '0'; s.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#team-seg button[data-team="1"]');
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: OUT + 'shot-4-teamB-early.png' });

// 5) click a blocked hot cell to show the readout
await page.evaluate(() => {
  const cell = window.__findBlockedHotCell();
  if (!cell) return;
  const sp = window.__viewport.toScreen({ x: cell.col * 35 + 17.5, y: cell.row * 35 + 17.5 });
  window.__sp = sp;
});
const sp = await page.evaluate(() => window.__sp);
const box = await page.$eval('#pixi-host canvas', (c) => {
  const r = c.getBoundingClientRect(); return { x: r.x, y: r.y };
});
await page.mouse.click(box.x + sp.x, box.y + sp.y);
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: OUT + 'shot-5-readout.png' });

await browser.close();
console.log('screenshots done');
