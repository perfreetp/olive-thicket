/* 响应式冒烟：1366x768 矮屏桌面 与 430x932 手机宽 */
const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });
  for (const [name, w, h] of [['short', 1366, 768], ['phone', 430, 932]]) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.goto('file:///D:/ccfb/runs/45637/workspace/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.RPApp);
    await sleep(1200);
    const fit = await page.evaluate(() => ({
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      soilW: document.getElementById('soilStage').clientWidth,
      soilH: document.getElementById('soilStage').clientHeight,
      rootW: document.getElementById('rootStage').clientWidth,
      rootH: document.getElementById('rootStage').clientHeight
    }));
    console.log(name, JSON.stringify(fit), 'pageerrors:', errs.length);
    await page.screenshot({ path: `D:\\ccfb\\runs\\45637\\workspace\\tools\\shot-${name}.png`, fullPage: name === 'phone' });
    await page.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
