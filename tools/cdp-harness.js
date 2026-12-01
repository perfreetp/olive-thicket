// 自包含 CDP 验证台：启动 Edge → 打开页面 → 采集日志/状态 → 可选执行 tweak → 截图 → 关闭 Edge
// 用法: node tools/cdp-harness.js [tweakFile.js] [waitMs] [shotPath]
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9223;
const PROFILE = path.join(__dirname, 'edge-harness');
const URL = process.env.PAGE_URL || 'file:///D:/ccfb/runs/46357/workspace/index.html?autostart=preset';
const TWEAK = process.argv[2] && !process.argv[2].startsWith('shot=') ? process.argv[2] : null;
const WAIT = parseInt(process.argv[3] || '7000', 10);
const SHOT = process.argv[4] || path.join(__dirname, 'harness.png');

const sleep = ms => new Promise(r => setTimeout(r, ms));
function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on('error', reject);
  });
}

(async () => {
  fs.mkdirSync(PROFILE, { recursive: true });
  const edge = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*', '--hide-scrollbars',
    '--window-size=1440,900', `--user-data-dir=${PROFILE}`, 'about:blank'
  ], { stdio: 'ignore' });
  edge.on('exit', c => console.log('edge exited', c));

  let target = null;
  for (let i = 0; i < 40; i++) {
    try {
      const list = await getJson(`http://127.0.0.1:${PORT}/json/list`);
      target = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (target) break;
    } catch {}
    await sleep(500);
  }
  if (!target) throw new Error('CDP not reachable');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 0; const pending = new Map(); const logs = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method === 'Runtime.consoleAPICalled') {
      logs.push(`[console.${m.params.type}] ` + m.params.args.map(a => a.value !== undefined ? (typeof a.value === 'string' ? a.value : JSON.stringify(a.value)) : (a.description || a.type)).join(' '));
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      const stack = d.exception && d.exception.stackTrace && d.exception.stackTrace.callFrames
        ? d.exception.stackTrace.callFrames.slice(0, 6).map(f => `    at ${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}`).join('\n')
        : '';
      logs.push(`[EXCEPTION] ${d.exception ? (d.exception.description || d.exception.value) : d.text}\n  url=${d.url} line=${d.lineNumber}:${d.columnNumber}\n${stack}`);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return 'EVAL_EXCEPTION: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return typeof r.result.value === 'string' ? r.result.value : JSON.stringify(r.result.value);
  };

  await send('Runtime.enable'); await send('Page.enable');
  const VW = parseInt(process.env.VIEW_W || '1440', 10);
  const VH = parseInt(process.env.VIEW_H || '900', 10);
  await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: VW < 700 });
  await send('Page.navigate', { url: URL });
  await sleep(2000);

  const probe = await evalJs(fs.readFileSync(path.join(__dirname, 'probe-cam.js'), 'utf8'));
  console.log('PROBE\n' + probe);

  await sleep(WAIT);

  if (process.env.CLICK_X && process.env.CLICK_Y) {
    const cx = parseFloat(process.env.CLICK_X), cy = parseFloat(process.env.CLICK_Y);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', buttons: 0, clickCount: 1 });
    console.log('CLICKED', cx, cy);
    await sleep(parseInt(process.env.CLICK_WAIT || '3200', 10));
  }

  if (TWEAK) {
    const tweakExpr = fs.readFileSync(TWEAK.startsWith('@') ? TWEAK.slice(1) : TWEAK, 'utf8');
    console.log('TWEAK RESULT:', await evalJs(tweakExpr));
    await sleep(1500);
  }

  console.log('SNAPSHOT:', await evalJs('window.__MOMEI__ ? JSON.stringify(window.__MOMEI__.snapshot()) : "NO_HOOK"'));
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(SHOT, Buffer.from(shot.data, 'base64'));
  console.log('SHOT', SHOT, fs.statSync(SHOT).size);
  console.log('--- LOGS ---'); logs.forEach(l => console.log(l));

  ws.close();
  edge.kill();
  setTimeout(() => process.exit(0), 500);
})().catch(e => { console.error('HARNESS_FAIL', e); process.exit(1); });
