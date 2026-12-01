/* CDP 自动化验证：真实浏览器里跑仿真、查状态、模拟点选/滑块/重置、截图 */
const fs = require('fs');
const path = require('path');

const HTTP = 'http://127.0.0.1:9222';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = name => path.join(__dirname, name);

async function getTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(HTTP + '/json/list');
      const list = await r.json();
      const t = list.find(t => t.type === 'page' && t.url.includes('index.html'))
        || list.find(t => t.type === 'page');
      if (t && t.webSocketDebuggerUrl) return t;
    } catch (e) { /* wait */ }
    await sleep(500);
  }
  throw new Error('no devtools target');
}

(async () => {
  const target = await getTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let msgId = 0;
  const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      console.log('!! PAGE EXCEPTION:', d.exception && d.exception.description || d.text);
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      console.log('!! CONSOLE ERROR:', m.params.args.map(a => a.value || a.description || '').join(' '));
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      console.log('!! LOG ERROR:', m.params.entry.text);
    }
  };
  function send(method, params) {
    const id = ++msgId;
    return new Promise((resolve, reject) => {
      pending.set(id, m => m.error ? reject(new Error(method + ' -> ' + JSON.stringify(m.error))) : resolve(m.result));
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async function evalJS(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error('EVAL FAIL: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    }
    return r.result.value;
  }
  async function shot(name) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(out(name), Buffer.from(r.data, 'base64'));
    console.log('shot ->', name);
  }
  const snap = () => evalJS(`(() => {
    const s = window.SortLine.state;
    const r = document.querySelector('#stage-wrap canvas').getBoundingClientRect();
    return { t: +s.time.toFixed(2), running: s.running, slider: s.speedSlider, base: Math.round(s.speedBase),
      counts: s.counts.slice(),
      states: s.fruits.reduce((a, f) => { a[f.state] = (a[f.state] || 0) + 1; return a; }, {}),
      fruits: s.fruits.map(f => ({ id: f.id, t: f.tier, x: Math.round(f.x), y: Math.round(f.y), st: f.state, port: f.port })),
      canvas: { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } };
  })()`);

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await sleep(1800);

  const s1 = await snap();
  console.log('SNAP @~1.8s:', JSON.stringify({ t: s1.t, counts: s1.counts, states: s1.states, canvas: s1.canvas }));
  await shot('cdp-01-load.png');

  await sleep(6500);
  const s2 = await snap();
  console.log('SNAP @~8.3s:', JSON.stringify({ t: s2.t, counts: s2.counts, states: s2.states }));
  await shot('cdp-02-run8s.png');

  // 真实鼠标点击一个滚道上的果子
  const click = await evalJS(`(() => {
    const s = window.SortLine.state;
    const f = s.fruits.find(x => x.state === 'roll') || s.fruits[0];
    const r = document.querySelector('#stage-wrap canvas').getBoundingClientRect();
    const sc = r.width / 1280;
    return { id: f.id, x: r.left + f.x * sc, y: r.top + f.y * sc, st: f.state };
  })()`);
  console.log('CLICK target:', JSON.stringify(click));
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: click.x, y: click.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: click.x, y: click.y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: click.x, y: click.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(400);
  const insp = await evalJS(`(() => ({
    hidden: document.getElementById('inspect-detail').hidden,
    id: document.getElementById('in-id').textContent,
    tier: document.getElementById('in-tier').textContent,
    mm: document.getElementById('in-mm').textContent,
    px: document.getElementById('in-px').textContent,
    w: document.getElementById('in-weight').textContent,
    state: document.getElementById('in-state').textContent,
    port: document.getElementById('in-port').textContent
  }))()`);
  console.log('INSPECTOR:', JSON.stringify(insp));
  await shot('cdp-03-selected.png');

  // 高速 + 重置
  await evalJS(`(() => {
    const sl = document.getElementById('speed');
    sl.value = '95';
    sl.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btn-reset').click();
    return true;
  })()`);
  await sleep(1300);
  const h1 = await snap();
  console.log('HIGH reset @1.3s counts:', JSON.stringify(h1.counts), 'states:', JSON.stringify(h1.states));
  console.log('HIGH rolling:', h1.fruits.filter(f => f.st === 'roll').map(f => f.t + f.id + '@' + f.x).join(' '));
  await shot('cdp-04-high1s.png');
  await sleep(2600);
  const h2 = await snap();
  console.log('HIGH reset @3.9s counts:', JSON.stringify(h2.counts), 'states:', JSON.stringify(h2.states));
  await shot('cdp-05-high4s.png');

  // 低速 + 重置，观察依次落口
  await evalJS(`(() => {
    const sl = document.getElementById('speed');
    sl.value = '8';
    sl.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btn-reset').click();
    return true;
  })()`);
  await sleep(10000);
  const l1 = await snap();
  console.log('LOW reset @10s counts:', JSON.stringify(l1.counts), 'states:', JSON.stringify(l1.states));
  await shot('cdp-06-low10s.png');

  // 暂停按钮
  await evalJS(`document.getElementById('btn-pause').click(); true`);
  const paused = await evalJS(`({ running: window.SortLine.state.running, btn: document.getElementById('btn-pause').textContent, pill: document.getElementById('status-text').textContent })`);
  console.log('PAUSE:', JSON.stringify(paused));
  await sleep(800);
  const pt = await evalJS(`window.SortLine.state.time`);
  await sleep(800);
  const pt2 = await evalJS(`window.SortLine.state.time`);
  console.log('pause time frozen:', pt.toFixed(3), pt2.toFixed(3), pt2 - pt < 0.01 ? 'YES' : 'NO');

  ws.close();
  console.log('CDP CHECK DONE');
  process.exit(0);
})().catch(e => { console.error('CDP SCRIPT FAILED:', e); process.exit(1); });
