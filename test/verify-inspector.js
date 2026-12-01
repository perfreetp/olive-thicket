/* 聚焦验证：点击果子后档案卡完整滚动可见 */
const fs = require('fs');
const path = require('path');
const HTTP = 'http://127.0.0.1:9333';
const sleep = ms => new Promise(r => setTimeout(r, ms));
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
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params) => new Promise((resolve, reject) => {
    const mid = ++id; pend.set(mid, m => m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result));
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.exceptionDetails) throw new Error('EVAL: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(2500);

  const diag = await ev(`JSON.stringify({ url: location.href, ready: document.readyState, hasSortLine: !!window.SortLine, pixi: typeof window.PIXI })`);
  console.log('DIAG', diag);

  const click = await ev(`(() => {
    const s = window.SortLine.state;
    const f = s.fruits.find(x => x.state === 'roll') || s.fruits[0];
    const r = document.querySelector('#stage-wrap canvas').getBoundingClientRect();
    return { x: r.left + f.x * (r.width/1280), y: r.top + f.y * (r.height/760), id: f.id };
  })()`);
  console.log('click', JSON.stringify(click));
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: click.x, y: click.y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: click.x, y: click.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(900);

  const m = await ev(`(() => {
    const side = document.querySelector('.side');
    const card = document.getElementById('inspect-card').getBoundingClientRect();
    const port = document.getElementById('in-port').getBoundingClientRect();
    return {
      id: document.getElementById('in-id').textContent,
      mm: document.getElementById('in-mm').textContent,
      weight: document.getElementById('in-weight').textContent,
      port: document.getElementById('in-port').textContent,
      emptyHidden: document.getElementById('inspect-empty').hidden,
      detailHidden: document.getElementById('inspect-detail').hidden,
      sideScrollTop: Math.round(side.scrollTop), sideScrollMax: Math.round(side.scrollHeight - side.clientHeight),
      cardTop: Math.round(card.top), cardBottom: Math.round(card.bottom),
      portTop: Math.round(port.top), portBottom: Math.round(port.bottom), vh: innerHeight
    };
  })()`);
  console.log('METRICS', JSON.stringify(m, null, 1));
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, 'verify-inspector.png'), Buffer.from(shot.data, 'base64'));
  console.log('verify-inspector.png saved');
  ws.close(); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
