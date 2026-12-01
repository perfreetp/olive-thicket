/* 无头 Chrome CDP 冒烟/交互测试：加载构建产物 -> 跑充填 -> 拖滑块翻转 -> 点击型腔 -> 截图 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = __dirname;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const URL = 'file:///' + path.join(ROOT, 'runner-fill-sim.html').replace(/\\/g, '/');
const SHOTS = path.join(ROOT, 'shots');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function getJSON(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on('error', reject);
  });
}

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader',
  '--no-sandbox',
  '--no-first-run',
  '--no-default-browser-check',
  '--remote-debugging-port=' + PORT,
  '--remote-allow-origins=*',
  '--user-data-dir=' + path.join(ROOT, '.cdp-profile'),
  '--window-size=1600,1000',
  '--hide-scrollbars',
  URL
], { stdio: ['ignore', 'pipe', 'pipe'] });
chrome.stderr.on('data', d => { const s = d.toString(); if (/ERROR|exception|fatal/i.test(s)) process.stdout.write('[chrome] ' + s); });

let ws, msgId = 0;
const pending = new Map();
const consoleErrors = [];
const consoleLogs = [];

function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result && r.result.exceptionDetails) {
    throw new Error('JS exception: ' + JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  }
  return r.result?.value;
}

async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64'));
  console.log('shot saved:', name);
}

async function waitFor(expr, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const v = await evalJs(expr);
    if (v === true || v === 'true') return true;
    await sleep(400);
  }
  return false;
}

async function main() {
  // 等待 DevTools 端点
  let version;
  for (let i = 0; i < 40; i++) {
    try { version = await getJSON(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(500); }
  }
  if (!version) throw new Error('Chrome DevTools endpoint not ready');
  let targets = await getJSON(`http://127.0.0.1:${PORT}/json/list`);
  let page = targets.find(t => t.type === 'page' && t.url.includes('runner-fill-sim')) || targets.find(t => t.type === 'page');
  console.log('target:', page.url);
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result);
    }
    if (m.method === 'Runtime.consoleAPICalled') {
      const text = (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
      if (m.params.type === 'error') consoleErrors.push(text); else consoleLogs.push('[' + m.params.type + '] ' + text);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      consoleErrors.push('EXCEPTION: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    }
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await sleep(2500); // 让库初始化与首帧完成

  const boot = await evalJs(`JSON.stringify({
    pixi: !!window.PIXI, viewport: !!(window.pixi_viewport && window.pixi_viewport.Viewport),
    canvas: !!document.querySelector('#stage canvas'),
    fatalHidden: document.getElementById('fatal').hidden,
    chips: document.getElementById('order-chips').innerText.replace(/\\n/g,' '),
    longest: document.getElementById('hud-longest').textContent,
    rows: [...document.querySelectorAll('.hud-row')].map(r => r.innerText.replace(/\\n/g,' | '))
  })`);
  console.log('BOOT:', boot);
  const geom = await evalJs(`(function(){const b=document.getElementById('btn-fill').getBoundingClientRect();
    const v=document.getElementById('verdict').getBoundingClientRect();
    const p=document.getElementById('panel-controls').getBoundingClientRect();
    return JSON.stringify({vh:window.innerHeight,btnTop:Math.round(b.top),btnBottom:Math.round(b.bottom),
      verdictTop:Math.round(v.top),verdictBottom:Math.round(v.bottom),panelBottom:Math.round(p.bottom)});})()`);
  console.log('PANEL GEOM:', geom);
  if (consoleErrors.length) console.log('EARLY CONSOLE ERRORS:', consoleErrors.join('\n'));

  await shot('00-initial.png');

  // 1) 开始充填，等待注射窗口结束
  await evalJs(`document.getElementById('btn-fill').click(); 'clicked'`);
  const ended1 = await waitFor(`window.__runnerSim.getState().mode==='done'`, 14000);
  console.log('preset run reached done:', ended1, 'state:', await evalJs(`JSON.stringify(window.__runnerSim.getState())`));
  await sleep(400);
  const doneState = await evalJs(`JSON.stringify({
    clock: document.getElementById('clock-text').textContent,
    verdict: document.getElementById('verdict').textContent,
    chipOrder: [...document.querySelectorAll('.chip')].map(c=>c.innerText.replace(/\\s+/g,' ')),
    statuses: [...document.querySelectorAll('.gate-row')].map(r=>r.querySelector('[data-ref=status]').textContent),
    pcts: [...document.querySelectorAll('.gate-row')].map(r=>r.querySelector('[data-ref=pct]').textContent)
  })`);
  console.log('DONE PRESET:', doneState);
  await shot('01-preset-done.png');

  // 2) 拖动型腔4滑块到 26 -> 顺序应翻转，冻结帧实时重算
  await evalJs(`(function(){const s=document.querySelectorAll('.gr-slider')[3];s.value=26;
    s.dispatchEvent(new Event('input',{bubbles:true})); return s.value;})()`);
  await sleep(600);
  const flipState = await evalJs(`JSON.stringify({
    chipOrder: [...document.querySelectorAll('.chip')].map(c=>c.innerText.replace(/\\s+/g,' ')),
    ranks: [...document.querySelectorAll('.gate-row')].map(r=>r.querySelector('[data-ref=rank]').textContent),
    verdict: document.getElementById('verdict').textContent,
    statuses: [...document.querySelectorAll('.gate-row')].map(r=>r.querySelector('[data-ref=status]').textContent)
  })`);
  console.log('AFTER SLIDER FLIP:', flipState);
  await shot('02-flip-live.png');

  // 3) 重新充填，观察新顺序动画 (约 2.2s 模拟时间截图)
  await evalJs(`document.getElementById('btn-fill').click(); 'replay'`);
  await sleep(2600);
  await shot('03-replay-mid.png');
  const ended2 = await waitFor(`window.__runnerSim.getState().mode==='done'`, 14000);
  console.log('replay reached done:', ended2);
  await sleep(400);
  await shot('04-replay-done.png');

  // 4) 真实鼠标点击画布上的型腔4 —— 坐标由页面内实时视口变换换算
  const metrics = await evalJs(`JSON.stringify(window.__runnerSim.getTransform())`);
  console.log('VIEW TRANSFORM:', metrics);
  const pt = await evalJs(`(function(){const p=window.__runnerSim.worldToScreen(1290,700);return JSON.stringify({x:Math.round(p.x),y:Math.round(p.y)});})()`);
  const clickPt = JSON.parse(pt);
  console.log('clicking canvas C4 at', clickPt.x, clickPt.y);
  // DOM 事件探针
  await evalJs(`(function(){window.__probe={down:null,up:null};const cv=document.querySelector('#stage canvas');
    cv.addEventListener('pointerdown',e=>{window.__probe.down=[Math.round(e.clientX),Math.round(e.clientY)];});
    cv.addEventListener('pointerup',e=>{window.__probe.up=[Math.round(e.clientX),Math.round(e.clientY)];});
    return 'probe ok';})()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: clickPt.x, y: clickPt.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clickPt.x, y: clickPt.y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(60);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clickPt.x, y: clickPt.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(800);
  const probe = await evalJs(`JSON.stringify(window.__probe)`);
  console.log('POINTER PROBE:', probe);
  const cardState = await evalJs(`JSON.stringify({
    hidden: document.getElementById('path-card').hidden,
    title: document.getElementById('pc-title').textContent,
    body: document.getElementById('pc-body').innerText.replace(/\\n/g,' | '),
    selectedRow: document.querySelector('.gate-row.selected') && document.querySelector('.gate-row.selected').dataset.i
  })`);
  console.log('PATH CARD (canvas click):', cardState);
  await shot('05-cavity-click.png');

  // 4b) 直接点顺序 chip 验证卡片内容联动
  await evalJs(`document.querySelectorAll('.chip')[0].click(); 'chip'`);
  await sleep(400);
  const card2 = await evalJs(`JSON.stringify({hidden:document.getElementById('path-card').hidden,title:document.getElementById('pc-title').textContent})`);
  console.log('PATH CARD (chip click):', card2);
  await shot('05b-chip-click.png');
  await evalJs(`document.getElementById('pc-close').click(); 'close'`);

  // 5) 滚轮缩放测试 (断言视口 scale 变化)
  const scaleBefore = await evalJs(`window.__runnerSim.getTransform().s`);
  const center = JSON.parse(await evalJs(`(function(){const t=window.__runnerSim.getTransform();return JSON.stringify({x:Math.round(t.w/2),y:Math.round(t.h/2)});})()`));
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: center.x, y: center.y, deltaX: 0, deltaY: -400 });
  await sleep(700);
  const scaleAfter = await evalJs(`window.__runnerSim.getTransform().s`);
  console.log('WHEEL ZOOM scale:', scaleBefore, '->', scaleAfter);
  await shot('06-wheel-zoom.png');

  // 6) 移动端视口
  await send('Emulation.setDeviceMetricsOverride', { width: 400, height: 820, deviceScaleFactor: 2, mobile: true });
  await sleep(800);
  await send('Page.reload', { ignoreCache: true });
  await sleep(2500);
  await evalJs(`document.getElementById('btn-fill').click(); 'm'`);
  await sleep(3000);
  await shot('07-mobile-mid.png');
  await sleep(4000);
  await shot('08-mobile-done.png');

  console.log('\\n=== CONSOLE ERRORS (' + consoleErrors.length + ') ===');
  console.log(consoleErrors.join('\\n') || '(none)');
  console.log('=== console logs (' + consoleLogs.length + ') ===');
  console.log(consoleLogs.slice(0, 20).join('\\n') || '(none)');

  ws.close();
  chrome.kill();
  process.exit(consoleErrors.length ? 1 : 0);
}

main().catch(e => { console.error('TEST HARNESS FAIL:', e); chrome.kill(); process.exit(2); });
