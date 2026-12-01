/* QA 驱动脚本：用本机 Chrome 加载应用，截图并验证交互与读数。
 * 运行：node tools/qa/qa.js
 */
const path = require('path');
const fs = require('fs');
const puppeteer = require('puppeteer-core');

const ROOT = 'D:\\ccfb\\runs\\45637\\workspace';
const SHOT_DIR = path.join(ROOT, 'tools');
const URL = 'file:///D:/ccfb/runs/45637/workspace/index.html';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { consoleErrors: [], pageErrors: [], snapshots: [], assertions: [] };

function check(name, cond, detail) {
  results.assertions.push({ name, pass: !!cond, detail: detail || '' });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--force-color-profile=srgb', '--window-size=1600,1000'],
    defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 }
  });
  const page = await browser.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') results.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => results.pageErrors.push(String(err && err.stack || err)));

  await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(() => window.RPApp && document.getElementById('hudTheta').textContent !== '—', { timeout: 15000 });
  await sleep(1200);

  const snap = async (label) => {
    const s = await page.evaluate(() => window.RPApp.snapshots());
    s.label = label;
    results.snapshots.push(s);
    console.log(`[${label}]`, JSON.stringify(s));
    return s;
  };
  const shot = async (name) => {
    await page.screenshot({ path: path.join(SHOT_DIR, name) });
    console.log('shot ->', name);
  };

  const fit = await page.evaluate(() => ({
    scrollH: document.documentElement.scrollHeight,
    innerH: window.innerHeight,
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth
  }));
  console.log('viewport fit:', JSON.stringify(fit));
  check('1600x1000 下无纵向溢出', fit.scrollH <= fit.innerH + 2, `scrollH=${fit.scrollH} innerH=${fit.innerH}`);
  check('1600x1000 下无横向溢出', fit.scrollW <= fit.innerW + 2, `scrollW=${fit.scrollW} innerW=${fit.innerW}`);

  // 1) 默认状态：切片 70cm / 压实层 26cm
  const s0 = await snap('default slice=70 comp=26');
  await shot('shot-default.png');
  check('HUD 含水率有数值', /^\d+\.\d$/.test(s0.theta), s0.theta + '%');
  check('HUD RLD 有数值', /^\d+\.\d\d$/.test(s0.rld), s0.rld);
  check('根系拓扑 14 条一级侧根', s0.laterals === 14, String(s0.laterals));
  check('二级侧根数量充足(>60)', s0.subs > 60, String(s0.subs));
  const rldDefault = parseFloat(s0.rld);

  // 2) 滑块驱动切片到 25 / 95，读数应连续变化
  await page.evaluate(() => window.RPApp.setSlice(25));
  await sleep(600);
  const s25 = await snap('slice=25');
  await shot('shot-slice25.png');
  await page.evaluate(() => window.RPApp.setSlice(95));
  await sleep(600);
  const s95 = await snap('slice=95');
  await shot('shot-slice95.png');
  check('切片深度读数跟随', s25.depth === 25 && s95.depth === 95, `${s25.depth}/${s95.depth}`);
  check('含水率随深度变化', s25.theta !== s95.theta, `${s25.theta} vs ${s95.theta}`);
  check('RLD 随深度变化(非恒定)', s25.rld !== s95.rld, `${s25.rld} vs ${s95.rld}`);

  // 3) 移动压实层到 58cm，根系应重建（穿层根变短变密由模型保证）
  await page.evaluate(() => { window.RPApp.setSlice(70); window.RPApp.setComp(58); });
  await sleep(900);
  const sComp = await snap('comp=58 slice=70');
  await shot('shot-comp58.png');
  check('压实层移动后仍有丰富二级根', sComp.subs > 60, String(sComp.subs));

  // 回到默认压实层，准备掰开交互
  await page.evaluate(() => window.RPApp.setComp(26));
  await sleep(700);

  // 4) 真实鼠标拖拽一级侧根（绕主根连接点掰开）
  const geo = await page.evaluate(() => {
    const A = window.RPApp, L = A.layout(), m = A.model;
    const i = 0, lat = m.laterals[i];
    const base = { x: L.crownX, y: L.yTop + lat.attD * L.SY };
    const p = lat.pts[Math.min(6, lat.pts.length - 1)];
    const grab = { x: L.crownX + p.x * L.SX, y: L.yTop + p.d * L.SY };
    const rect = document.getElementById('rootStage').getBoundingClientRect();
    return { base, grab, rect: { left: rect.left, top: rect.top }, phi0: lat.phi0, SY: L.SY, SX: L.SX };
  });
  const a0screen = Math.atan2(Math.sin(geo.phi0) * geo.SY, Math.cos(geo.phi0) * geo.SX);
  const peelAlpha = 0.9;
  const ang = a0screen + peelAlpha;
  const targetStage = { x: geo.base.x + Math.cos(ang) * 150, y: geo.base.y + Math.sin(ang) * 150 };
  const toPage = (p) => ({ x: geo.rect.left + p.x, y: geo.rect.top + p.y });
  const g0 = toPage(geo.grab), t1 = toPage(targetStage);

  await page.mouse.move(g0.x, g0.y);
  await sleep(150);
  await page.mouse.down();
  await page.mouse.move(t1.x, t1.y, { steps: 12 });
  await sleep(500);
  const sPeel = await snap('peel-dragging');
  await shot('shot-peel-drag.png');
  check('拖拽产生掰角(>25°)', sPeel.maxPeel > 25, sPeel.peelDeg + '°');
  const rldPeel = parseFloat(sPeel.rld);
  check('掰角增大时 RLD 读数下降', rldPeel < rldDefault * 0.98, `default=${rldDefault} peel=${rldPeel}`);
  check('HUD 扰动百分比非零', /^−[1-9]\d?%$/.test(sPeel.peelPen), sPeel.peelPen);

  await page.mouse.up();
  await sleep(1500);
  const sBack = await snap('peel-spring-back');
  await shot('shot-peel-back.png');
  check('松手后弹回原角度(<3°)', sBack.maxPeel < 3, sBack.peelDeg + '°');

  // 5) 真实鼠标拖动青色切片条（右面板）从 70 → 35
  const sliceGeo = await page.evaluate(() => {
    const L = window.RPApp.layout();
    const rect = document.getElementById('rootStage').getBoundingClientRect();
    return { y70: L.yTop + 70 * L.SY, y35: L.yTop + 35 * L.SY, rect: { left: rect.left, top: rect.top } };
  });
  const sx = geo.rect.left + 320; // 右面板内 x=320 的切片线上
  await page.mouse.move(sx, sliceGeo.rect.top + sliceGeo.y70);
  await sleep(150);
  await page.mouse.down();
  await page.mouse.move(sx, sliceGeo.rect.top + sliceGeo.y35, { steps: 14 });
  await sleep(500);
  const sDragSlice = await snap('slice-mouse-drag=35');
  await shot('shot-slice-mouse.png');
  check('鼠标拖拽切片条生效(≈35cm)', Math.abs(sDragSlice.depth - 35) < 2, String(sDragSlice.depth));
  await page.mouse.up();
  await sleep(300);

  // 6) 压实层真实拖拽（左面板）26 → 48
  const compGeo = await page.evaluate(() => {
    const L = window.RPApp.layout();
    const y26 = L.yTop + 26 * L.SY; // 层中心
    const y48 = L.yTop + 48 * L.SY;
    const rect = document.getElementById('soilStage').getBoundingClientRect();
    return { y26, y48, x: L.colX0 + L.colW / 2, rect: { left: rect.left, top: rect.top } };
  });
  const cx = compGeo.rect.left + compGeo.x;
  await page.mouse.move(cx, compGeo.rect.top + compGeo.y26);
  await sleep(150);
  await page.mouse.down();
  await page.mouse.move(cx, compGeo.rect.top + compGeo.y48, { steps: 14 });
  await sleep(800);
  const sCompDrag = await snap('comp-mouse-drag=48');
  await shot('shot-comp-mouse.png');
  await page.mouse.up();
  await sleep(300);
  const compCenter = await page.evaluate(() => window.RPApp.state.comp.center);
  check('鼠标拖拽压实层生效(≈48cm)', Math.abs(compCenter - 48) < 2, String(compCenter));

  results.consoleErrors = results.consoleErrors.filter((t) => !/favicon|Failed to load resource/i.test(t));
  check('无页面 JS 错误', results.pageErrors.length === 0, results.pageErrors.join(' | '));
  check('无控制台错误', results.consoleErrors.length === 0, results.consoleErrors.slice(0, 3).join(' | '));

  fs.writeFileSync(path.join(ROOT, 'tools', 'qa-results.json'), JSON.stringify(results, null, 2), 'utf8');
  await browser.close();

  const failed = results.assertions.filter((a) => !a.pass);
  console.log(`\n==== ${results.assertions.length - failed.length}/${results.assertions.length} checks passed ====`);
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('QA HARNESS ERROR:', err);
  process.exit(2);
});
