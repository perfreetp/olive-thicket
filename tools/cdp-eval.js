// 通用 CDP 求值：node tools/cdp-eval.js "<expression>"
const fs = require('fs');
let expr = process.argv[2];
if (expr && expr.startsWith('@')) expr = fs.readFileSync(expr.slice(1), 'utf8');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  let target;
  for (let i = 0; i < 20; i++) {
    try {
      const r = await fetch('http://127.0.0.1:9222/json/list');
      const list = await r.json();
      target = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl && t.url.includes('index.html'))
        || list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (target) break;
    } catch {}
    await sleep(500);
  }
  if (!target) throw new Error('no page target');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 0; const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
  });
  function send(method, params = {}) {
    const mid = ++id;
    return new Promise((resolve, reject) => { pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
  }
  await send('Runtime.enable');
  const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) {
    console.log('EVAL_EXCEPTION', JSON.stringify(res.exceptionDetails.exception?.description || res.exceptionDetails.text));
  } else {
    console.log(typeof res.result.value === 'string' ? res.result.value : JSON.stringify(res.result.value, null, 1));
  }
  ws.close(); process.exit(0);
})().catch(e => { console.error('CDP_EVAL_FAIL', e.message); process.exit(1); });
