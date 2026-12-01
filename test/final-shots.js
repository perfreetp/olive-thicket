/* 最终视觉验证：1600x1000 视口、异常收集、默认/高速/低速场景截图 + 点选 */
const fs = require('fs');
const path = require('path');
const HTTP = 'http://127.0.0.1:9222';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = n => path.join(__dirname, n);
const errors = [];

async function getTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(HTTP + '/json/list')).json();
      const t = list.find(t => t.type === 'page' && t.url.includes('index.html')) || list.find(t => t.type === 'page');
      if (t && t.webSocketDebuggerUrl) return t;
    } catch (e) {}
    await sleep(500);
  }
  throw new Error('no target');
}

(async () => {
  const ws = new WebSocket((await getTarget()).webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push('EXCEPTION: ' + (d.exception && d.exception.description || d.text));
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push('CONSOLE: ' + m.params.args.map(a => a.value || a.description || '').join(' '));
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      errors.push('LOG: ' + m.params.entry.text);
    }
  };
  const send = (method, params) => new Promise((resolve, reject) => {
    const mid = ++id; pend.set(mid, m => m.error ? reject(new Error(method + ' ' + JSON.stringify(m.error))) : resolve(m.result));
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('EVAL: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const shot = async n => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(out(n), Buffer.from(r.data, 'base64')); console.log('shot', n); };
  const snap = () => ev(`(() => { const s=window.SortLine.state; return { t:+s.time.toFixed(1), slider:s.speedSlider, base:Math.round(s.speedBase), counts:s.counts.slice(),
    states:s.fruits.reduce((a,f)=>{a[f.state]=(a[f.state]||0)+1;return a;},{}) }; })()`);

  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(2200);

  console.log('view', JSON.stringify(await ev(`[innerWidth,innerHeight,devicePixelRatio]`)));
  await shot('final-1-default-2s.png');
  await sleep(5200);
  console.log('default @7s', JSON.stringify(await snap()));
  await shot('final-2-default-7s.png');

  // 点选一个果子
  const click = await ev(`(() => {
    const s = window.SortLine.state;
    const f = s.fruits.find(x => x.state === 'roll') || s.fruits[0];
    const r = document.querySelector('#stage-wrap canvas').getBoundingClientRect();
    return { id: f.id, x: r.left + f.x * (r.width/1280), y: r.top + f.y * (r.height/760), st: f.state };
  })()`);
  console.log('click', JSON.stringify(click));
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: click.x, y: click.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: click.x, y: click.y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: click.x, y: click.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(600);
  const insp = await ev(`(() => { const c=document.getElementById('inspect-card').getBoundingClientRect();
    return { detailHidden: document.getElementById('inspect-detail').hidden,
      id: document.getElementById('in-id').textContent, mm: document.getElementById('in-mm').textContent,
      w: document.getElementById('in-weight').textContent, port: document.getElementById('in-port').textContent,
      cardBottom: Math.round(c.bottom), vh: window.innerHeight }; })()`);
  console.log('inspector', JSON.stringify(insp));
  await shot('final-3-selected.png');

  // 高速 + 重置
  await ev(`(() => { const sl=document.getElementById('speed'); sl.value='95'; sl.dispatchEvent(new Event('input',{bubbles:true}));
    document.getElementById('btn-reset').click(); return 1; })()`);
  await sleep(1300);
  const h1 = await snap();
  console.log('high @1.3s', JSON.stringify(h1));
  await shot('final-4-high-cluster.png');
  await sleep(3200);
  console.log('high @4.5s', JSON.stringify(await snap()));
  await shot('final-5-high-4s.png');

  // 低速 + 重置
  await ev(`(() => { const sl=document.getElementById('speed'); sl.value='8'; sl.dispatchEvent(new Event('input',{bubbles:true}));
    document.getElementById('btn-reset').click(); return 1; })()`);
  await sleep(11000);
  console.log('low @11s', JSON.stringify(await snap()));
  await shot('final-6-low.png');

  console.log('ERRORS:', errors.length ? '\n' + errors.join('\n') : 'none');
  ws.close(); process.exit(errors.length ? 2 : 0);
})().catch(e => { console.error('SCRIPT FAIL', e); process.exit(1); });
