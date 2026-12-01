/*
 * Minimal CDP smoke harness (Node, global WebSocket/fetch, no deps).
 * Launched against a headless Chrome with --remote-debugging-port=9222.
 * Usage: node tools/cdp-check.js [url] [shotAtMs...]
 * Collects page console + exceptions, evaluates window.__WTH state,
 * and writes screenshots to tools/cdp-<ms>.png.
 */
const fs = require('fs');
const path = require('path');

const URL = process.argv[2] || 'file:///D:/ccfb/runs/46356/workspace/index.html';
const SHOTS = (process.argv[3] ? process.argv.slice(3).map(Number) : [2500, 6000, 10000]);
const OUT = __dirname;
const PORT = process.env.CDP_PORT || 9222;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error('DevTools endpoint not reachable');
}

async function main() {
  const target = await getTarget();
  console.log('target:', target.url);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });

  let msgId = 0;
  const pending = new Map();
  const logs = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('EXCEPTION: ' + (d.exception?.description || d.text) +
        (d.url ? ` @ ${d.url}:${d.lineNumber}:${d.columnNumber}` : ''));
    } else if (m.method === 'Runtime.consoleAPICalled') {
      const text = m.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ');
      logs.push(`CONSOLE[${m.params.type}]: ${text}`);
    } else if (m.method === 'Log.entryAdded') {
      logs.push(`LOG[${m.params.entry.level}]: ${m.params.entry.text}`);
    }
  });
  function send(method, params = {}) {
    const id = ++msgId;
    return new Promise((resolve) => { pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  }

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: URL });

  const shotDone = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < Math.max(...SHOTS) + 1500) {
    const el = Date.now() - t0;
    for (const s of SHOTS) {
      if (el >= s && !shotDone.has(s)) {
        shotDone.add(s);
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        if (shot.result?.data) {
          const file = path.join(OUT, `cdp-${s}.png`);
          fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
          console.log('screenshot ->', file);
        }
        const state = await send('Runtime.evaluate', {
          expression: `(() => {
            const w = window.__WTH;
            if (!w) return 'NO __WTH (main.js did not finish)';
            const m = w.model;
            return JSON.stringify({
              rpm: +m.rpm.toFixed(2), camRpm: +m.camRpm.toFixed(2),
              phase: +m.phase.toFixed(3), state: m.state, theta: +m.theta.toFixed(3),
              strikes: m.strikes, peakKN: +m.peakKN.toFixed(1),
              worldChildren: w.app.stage.children[0]?.children?.length,
              canvas: !!w.app.view,
            });
          })()`,
          returnByValue: true,
        });
        console.log(`STATE @${s}ms:`, state.result?.result?.value || JSON.stringify(state.result));
      }
    }
    await sleep(200);
  }
  console.log('\n---- page logs ----');
  console.log(logs.length ? logs.join('\n') : '(no console errors)');
  ws.close();
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
