/* 端到端浏览器验证：node tools/browser-check.cjs */
const puppeteer = require('puppeteer-core');
const path = require('path');

const ROOT = 'D:\\ccfb\\runs\\46359\\workspace';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = 'file:///' + ROOT.replace(/\\/g, '/') + '/station.html';
const shot = n => path.join(ROOT, 'tools', n);
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-first-run-ui', '--enable-unsafe-swiftshader',
      '--use-angle=swiftshader', '--window-size=1600,1000']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE.ERROR: ' + m.text()); });

  try {
    await page.goto(url, { waitUntil: 'load', timeout: 60000 });
    await sleep(2500);
    console.log('PIXI canvas present:', await page.evaluate(() => !!document.querySelector('#canvasHost canvas')));
    console.log('Matrix probe:', JSON.stringify(await page.evaluate(() => ({
      cells: document.querySelectorAll('.mx-cell').length,
      sample: document.querySelector('.mx-cell') && document.querySelector('.mx-cell').outerHTML.slice(0, 140)
    }))));

    // 确定性推进 120 仿真秒（无头软件渲染下 rAF 很慢，直接驱动内核 + 同步重绘）
    const advanced = await page.evaluate(() => {
      const d = window.__DEMO__;
      for (let k = 0; k < 7200; k++) d.sim.step(1 / 60);
      d.refresh();
      return d.sim.simTime;
    });
    console.log('Advanced sim to t =', advanced.toFixed(1));

    const snap = async label => page.evaluate(lab => {
      const d = window.__DEMO__, s = d.sim;
      const hot = s.hottestPair();
      const nm = i => 'P' + String(i + 1).padStart(2, '0');
      return {
        label: lab, t: +s.simTime.toFixed(1),
        hot: `${nm(hot.i)}x${nm(hot.j)}=${hot.v.toFixed(1)}`,
        queues: s.allQueues.map(q => `${q.id}:${q.order.length}`),
        cmTotal: +(s.CM.reduce((a, b) => a + b, 0) / 2).toFixed(0),
        zoneContact: Object.fromEntries(s.ZONES.map(z => [z.id, +s.zoneContact[z.id].toFixed(0)])),
        hotValueText: document.getElementById('hotValue').textContent,
        queueText: document.getElementById('queueCount').textContent
      };
    }, label);
    console.log('SNAP1', JSON.stringify(await snap('t=120'), null, 1));
    await page.screenshot({ path: shot('live-1.png') });

    // 点击矩阵格子 (i=3,j=7)
    const clicked = await page.evaluate(() => {
      const b = document.querySelector('.mx-cell[data-i="3"][data-j="7"]');
      if (!b) return false; b.click(); return true;
    });
    await sleep(300);
    console.log('Matrix cell clicked:', clicked,
      '| title:', await page.$eval('#curveTitle', el => el.textContent),
      '| current:', await page.$eval('#curveCurrent', el => el.textContent));
    const curveEl = await page.$('#curveCanvas');
    await curveEl.screenshot({ path: shot('curve-pair.png') });

    // 真实鼠标拖拽 1 号立柱 (260,262) -> (720,320)
    const coords = await page.evaluate(() => {
      const cv = document.querySelector('#canvasHost canvas');
      const r = cv.getBoundingClientRect();
      const cw = r.width, ch = r.height;
      const s = Math.min(cw / 1280, ch / 820);
      const ox = (cw - 1280 * s) / 2, oy = (ch - 820 * s) / 2;
      const toClient = (wx, wy) => ({ x: r.left + ox + wx * s, y: r.top + oy + wy * s });
      return { a: toClient(260, 262), b: toClient(720, 320) };
    });
    await page.mouse.move(coords.a.x, coords.a.y);
    await sleep(200);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(coords.a.x + (coords.b.x - coords.a.x) * i / 12,
                            coords.a.y + (coords.b.y - coords.a.y) * i / 12, { steps: 2 });
      await sleep(40);
    }
    await page.mouse.up();
    await sleep(600);
    await page.evaluate(() => window.__DEMO__.refresh());
    console.log('Pillar0 after drag:', JSON.stringify(await page.evaluate(() => {
      const p = window.__DEMO__.sim.pillars[0];
      return { x: +p.x.toFixed(0), y: +p.y.toFixed(0) };
    })));
    await page.screenshot({ path: shot('after-drag.png') });

    // 暂停按钮
    await page.click('#btnPause');
    console.log('Pause flag:', await page.evaluate(() => window.__DEMO__.running));
    await page.click('#btnPause');

    // 再推进 40 秒（拖拽后的重路由结果）
    await page.evaluate(() => { for (let k = 0; k < 2400; k++) window.__DEMO__.sim.step(1 / 60); window.__DEMO__.refresh(); });
    console.log('SNAP2', JSON.stringify(await snap('t=160+drag'), null, 1));
    await page.screenshot({ path: shot('live-2.png') });
    await curveEl.screenshot({ path: shot('curve-pair-late.png') });

    // 重置
    await page.click('#btnReset');
    await sleep(500);
    console.log('AFTER RESET:', JSON.stringify(await page.evaluate(() => ({
      t: +window.__DEMO__.sim.simTime.toFixed(2),
      hot: window.__DEMO__.sim.hottestPair().v,
      agents: window.__DEMO__.sim.agents.length
    }))));
    await page.screenshot({ path: shot('after-reset.png') });
  } catch (e) {
    console.error('DRIVER FAIL', e);
    errors.push('DRIVER: ' + e.message);
  } finally {
    console.log('\nPAGE ERRORS:', errors.length ? '\n' + errors.join('\n') : 'none');
    await browser.close();
    process.exit(errors.length ? 1 : 0);
  }
})();
