/* 注入调试标记：黄色=槽位网格，品红=果子实际坐标圆，青色=铭牌矩形 */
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
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  await sleep(1500);

  await ev(`(() => {
    const sl = document.getElementById('speed'); sl.value='8'; sl.dispatchEvent(new Event('input',{bubbles:true}));
    window.SortLine.Sim.reset(window.SortLine.state); window.SortLine.view.clearFruits();
    return 1;
  })()`);
  await sleep(10000);

  await ev(`(() => {
    const PIXI = window.PIXI, SL = window.SortLine;
    const world = SL.view.app.stage.children[0];
    const g = new PIXI.Graphics();
    const CFG = SL.CFG;
    CFG.PORTS.forEach(p => {
      for (let i = 0; i < 12; i++) { const s = SL.Sim.slotPosition(p.id, p.tier, i); g.lineStyle(1.5, 0xffff00, 0.95).drawCircle(s.x, s.y, 3.5); }
      g.lineStyle(2, 0x00ffff, 1).drawRect(p.gx - p.bin.halfW, p.bin.labelY - 17, p.bin.halfW * 2, 34);
    });
    SL.state.fruits.forEach(f => { g.lineStyle(2, 0xff00ff, 0.9).drawCircle(f.x, f.y, f.r + 4); });
    world.addChild(g);
    return 'marked';
  })()`);
  await sleep(400);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out('debug-mark.png'), Buffer.from(shot.data, 'base64'));
  console.log('debug-mark.png saved');
  ws.close(); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
