/* 几何审计：导出果子/画布坐标，并对料箱底部区域做 2x 裁剪截图 */
const fs = require('fs');
const path = require('path');
const HTTP = 'http://127.0.0.1:9222';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = n => path.join(__dirname, n);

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
  const ev = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;
  await send('Runtime.enable'); await send('Page.enable');
  await sleep(1200);

  // 低速重置，跑 12 秒
  await ev(`(() => { const sl=document.getElementById('speed'); sl.value='8'; sl.dispatchEvent(new Event('input',{bubbles:true}));
    window.SortLine.Sim.reset(window.SortLine.state); window.SortLine.view.clearFruits(); return 1; })()`);
  await sleep(12000);

  const geo = await ev(`(() => {
    const s = window.SortLine.state;
    const c = document.querySelector('#stage-wrap canvas').getBoundingClientRect();
    return { inner: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio,
      canvas: { l: c.left, t: c.top, w: c.width, h: c.height },
      bins: window.SortLine.CFG.PORTS.map(p => ({ gx: p.gx, bin: p.bin, slot0: window.SortLine.Sim.slotPosition(p.id, p.tier, 0) })),
      fruits: s.fruits.filter(f => f.port >= 0).map(f => ({ id: f.id, t: f.tier, st: f.state, port: f.port, si: f.slotIndex, x: Math.round(f.x*10)/10, y: Math.round(f.y*10)/10 }))
    };
  })()`);
  console.log(JSON.stringify(geo, null, 1));

  const c = geo.canvas, sc = c.w / 1280;
  // 裁剪整个料箱带（舞台 y 500..760，x 380..1130）
  const clip = { x: c.l + 380 * sc, y: c.t + 500 * sc, width: 750 * sc, height: 260 * sc, scale: 2 };
  const shot = await send('Page.captureScreenshot', { format: 'png', clip });
  fs.writeFileSync(out('geo-bins-2x.png'), Buffer.from(shot.data, 'base64'));
  console.log('clip saved', JSON.stringify(clip));

  const full = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out('geo-full.png'), Buffer.from(full.data, 'base64'));
  ws.close(); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
