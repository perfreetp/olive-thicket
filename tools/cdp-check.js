// 极简 CDP 检查器（Node 内置 fetch + WebSocket，无依赖）
// 用法: node tools/cdp-check.js [waitMs] [shotPath] [clickX,clickY]
const fs = require('fs');
const path = require('path');

const WAIT = parseInt(process.argv[2] || '8000', 10);
const SHOT = process.argv[3] || path.join(__dirname, 'cdp-shot.png');
const CLICK = process.argv[4] ? process.argv[4].split(',').map(Number) : null;
const TARGET_URL = 'file:///D:/ccfb/runs/46357/workspace/index.html?autostart=preset';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function getPageTarget() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch('http://127.0.0.1:9222/json/list');
      const list = await r.json();
      const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch (e) { /* not up yet */ }
    await sleep(500);
  }
  throw new Error('DevTools endpoint not reachable');
}

function cdp(ws) {
  let id = 0;
  const pending = new Map();
  const handlers = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
    } else if (msg.method) {
      handlers.forEach(h => h(msg));
    }
  });
  return {
    send(method, params = {}) {
      const mid = ++id;
      return new Promise((resolve, reject) => {
        pending.set(mid, { resolve, reject });
        ws.send(JSON.stringify({ id: mid, method, params }));
      });
    },
    on(h) { handlers.push(h); }
  };
}

function argText(a) {
  if (!a) return '';
  if (a.type === 'string') return a.value;
  if (a.value !== undefined) { try { return JSON.stringify(a.value); } catch { return String(a.value); } }
  return a.description || a.type || '';
}

(async () => {
  const target = await getPageTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  const client = cdp(ws);

  const logs = [];
  client.on((msg) => {
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map(argText).join(' ');
      logs.push(`[console.${msg.params.type}] ${text}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      logs.push(`[EXCEPTION] ${d.exception ? (d.exception.description || d.exception.value) : d.text} @${d.lineNumber}:${d.columnNumber}`);
    } else if (msg.method === 'Log.entryAdded') {
      const e = msg.params.entry;
      if (e.level === 'error') logs.push(`[log.${e.level}] ${e.source}: ${e.text} ${e.url || ''}`);
    }
  });

  await client.send('Runtime.enable');
  await client.send('Log.enable');
  await client.send('Page.enable');
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // 始终重新导航（忽略缓存），确保加载最新脚本
  await client.send('Page.navigate', { url: TARGET_URL });
  await sleep(1800);

  const probe = await client.send('Runtime.evaluate', {
    expression: `(() => {
      const c = document.getElementById('renderCanvas');
      let gl = null;
      try { gl = c.getContext('webgl2') || c.getContext('webgl'); } catch(e) {}
      return JSON.stringify({
        babylon: !!(window.BABYLON),
        babylonVersion: window.BABYLON && window.BABYLON.Version,
        hook: !!(window.__MOMEI__),
        canvas: c ? { w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight } : null,
        gl: gl ? gl.getParameter(gl.VERSION) : null,
        fatal: document.getElementById('fatal').style.display,
        fatalMsg: document.getElementById('fatalMsg').textContent
      });
    })()`,
    returnByValue: true
  });
  console.log('PROBE', probe.result.value);

  await sleep(WAIT);

  if (CLICK) {
    const [x, y] = CLICK;
    await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    console.log('CLICKED', x, y);
    await sleep(2500);
  }

  const snap = await client.send('Runtime.evaluate', {
    expression: `window.__MOMEI__ ? JSON.stringify(window.__MOMEI__.snapshot()) : 'NO_HOOK'`,
    returnByValue: true
  });
  console.log('SNAPSHOT', snap.result.value);

  const hud = await client.send('Runtime.evaluate', {
    expression: `JSON.stringify({
      level: document.getElementById('hudLevel').textContent,
      len: document.getElementById('hudLength').textContent,
      flowers: document.getElementById('hudFlowers').textContent,
      total: document.getElementById('hudFlowerTotal').textContent,
      status: document.getElementById('statusText').textContent,
      hintHidden: document.getElementById('anchorHint').hidden,
      hintLeft: document.getElementById('anchorHint').style.left,
      hintTop: document.getElementById('anchorHint').style.top
    })`,
    returnByValue: true
  });
  console.log('HUD', hud.result.value);

  const shot = await client.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(SHOT, Buffer.from(shot.data, 'base64'));
  console.log('SHOT', SHOT, fs.statSync(SHOT).size);

  console.log('--- LOGS (' + logs.length + ') ---');
  logs.forEach(l => console.log(l));

  ws.close();
  process.exit(0);
})().catch(e => { console.error('CDP_FAIL', e); process.exit(1); });
