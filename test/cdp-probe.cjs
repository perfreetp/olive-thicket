/* 诊断：连接已运行的 CDP Chrome，打开页面，检查 Konva 地形 Line 属性与像素 */
const http = require('http');
function getJson(url, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method }, res => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>resolve(JSON.parse(d))); });
    req.on('error', reject); req.end();
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const url = 'file:///D:/ccfb/runs/46350/workspace/index.html';
  let target;
  try { target = await getJson('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url), 'PUT'); }
  catch (e) { target = await getJson('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url)); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pend = new Map(); const logs = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') logs.push('[exc] ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled') logs.push('[console] ' + m.params.args.map(a => a.value || a.description || '').join(' '));
  });
  await new Promise(r => ws.addEventListener('open', r));
  const send = (method, params={}) => new Promise(res => { const i=++id; pend.set(i,res); ws.send(JSON.stringify({id:i,method,params})); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url });
  await sleep(2500);
  const ev = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
    const stages = window.Konva && Konva.stages;
    const info = { stageCount: stages ? stages.length : -1, lines: [] };
    if (stages && stages[0]) {
      const st = stages[0];
      st.find('Line').forEach((ln, i) => {
        const f = ln.fill();
        if (f && (String(f).includes('b08d57') || String(f).includes('a9854f') || String(f).includes('9fb0c3') || String(f).includes('b7945c') || String(f).includes('ad8a52'))) {
          const pts = ln.points();
          info.lines.push({ i, fill: f, closed: ln.closed(), visible: ln.visible(), opacity: ln.opacity(),
            npts: pts.length, first: pts.slice(0,4), stroke: ln.stroke(), strokeWidth: ln.strokeWidth(),
            parentVisible: ln.getParent() && ln.getParent().visible(),
            parentClass: ln.getParent() && ln.getParent().className,
            fillEnabled: ln.fillEnabled(), strokeEnabled: ln.strokeEnabled(),
            clientRect: (()=>{ const r=ln.getClientRect(); return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}; })() });
        }
      });
      const c = document.querySelector('#stageContainer canvas');
      const ctx = c.getContext('2d'); const rect = c.getBoundingClientRect();
      const sample = (sx,sy) => { const d = ctx.getImageData(Math.round(sx*(c.width/rect.width)), Math.round(sy*(c.height/rect.height)),1,1).data; return [d[0],d[1],d[2],d[3]]; };
      info.canvas = { cw: c.width, ch: c.height, cssW: rect.width, cssH: rect.height, nCanvas: document.querySelectorAll('#stageContainer canvas').length };
      info.pxR1 = sample(649,280);
      info.pxR1edge = sample(649,250);
      info.pxBg = sample(120,120);
    }
    return info;
  })()` });
  console.log(JSON.stringify(ev.result.result.value, null, 1));
  console.log('LOGS:', logs.length ? logs.join('\n') : '(none)');
  ws.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
