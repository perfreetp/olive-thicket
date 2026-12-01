/*
 * cdp-verify.js — end-to-end browser verification:
 *  1. load the page, wait for the first strike, burst-capture impact FX
 *  2. drive the slider to 120 rpm, sample strike frequency / read-outs
 *  3. report any page exceptions
 * Run: CDP_PORT=47821 node tools/cdp-verify.js
 */
const fs = require('fs');
const path = require('path');
const PORT = process.env.CDP_PORT || 47821;
const URL = 'file:///D:/ccfb/runs/46356/workspace/index.html';
const OUT = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  const list = await res.json();
  const target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!target) throw new Error('no page target on port ' + PORT);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', fail, { once: true }); });

  let id = 0;
  const pending = new Map();
  const logs = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('EXCEPTION: ' + (d.exception?.description || d.text));
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      logs.push('CONSOLE.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    }
  });
  const send = (method, params = {}) => new Promise((resolve) => {
    const mid = ++id; pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r.result?.result?.value;
  };
  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png' });
    if (s.result?.data) { fs.writeFileSync(path.join(OUT, name), Buffer.from(s.result.data, 'base64')); console.log('shot', name); }
  };

  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: URL });

  // wait for boot
  for (let i = 0; i < 50; i++) {
    if (await evalJs('!!window.__WTH')) break;
    await sleep(100);
  }
  console.log('booted:', await evalJs('JSON.stringify({rpm:__WTH.model.rpm})'));

  // ---- phase 1: first strike FX burst ----
  const t0 = Date.now();
  let struck = false;
  while (Date.now() - t0 < 18000) {
    const n = await evalJs('__WTH.model.strikes');
    if (n >= 1) { struck = true; break; }
    await sleep(50);
  }
  console.log('first strike detected after', ((Date.now() - t0) / 1000).toFixed(2), 's (poll wait)');
  if (struck) {
    await shot('verify-fx-0.png');
    await sleep(160); await shot('verify-fx-1.png');
    await sleep(260); await shot('verify-fx-2.png');
    await sleep(500); await shot('verify-fx-3.png');
    console.log('impact state:', await evalJs(`JSON.stringify({
      strikes:__WTH.model.strikes, peak:+__WTH.model.peakKN.toFixed(1),
      forceLive:+__WTH.model.forceLiveKN.toFixed(1), state:__WTH.model.state,
      fxQueued:__WTH.model.drainFx().length })`));
    // NOTE: drainFx above steals the queue from the main loop once!
    // (the main loop already drains each frame; this just returns [])
  } else {
    console.log('NO STRIKE within timeout; state:', await evalJs('JSON.stringify({phase:__WTH.model.phase,state:__WTH.model.state,rpm:__WTH.model.rpm})'));
  }

  // ---- phase 2: max speed ----
  await evalJs(`(() => { const s=document.getElementById('rpmSlider');
    s.value='120'; s.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  const samples = [];
  for (let i = 0; i < 8; i++) {
    await sleep(2000);
    const s = await evalJs(`JSON.stringify({rpm:+__WTH.model.rpm.toFixed(1),
      cam:+__WTH.model.camRpm.toFixed(2), strikes:__WTH.model.strikes,
      rate:+__WTH.model.strikeRatePerMin.toFixed(1), power:+__WTH.model.avgPowerW.toFixed(0),
      peak:+__WTH.model.peakKN.toFixed(1)})`);
    samples.push(s); console.log('fast sample', i, s);
  }
  await shot('verify-fast.png');

  console.log('\n---- errors ----');
  console.log(logs.length ? logs.join('\n') : '(none)');
  ws.close(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
