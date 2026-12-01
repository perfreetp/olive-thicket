/* 简易 CDP 校验：打开页面、收集控制台/异常、采样画布像素、点击方案B 并截图 */
const fs = require('fs');
const http = require('http');

function getJson(url, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method }, res => {
      let d = ''; res.on('data', c => d += c); res.on('end', () => resolve(JSON.parse(d)));
    });
    req.on('error', reject); req.end();
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const url = 'file:///D:/ccfb/runs/46350/workspace/index.html';
  const target = await getJson('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url), 'PUT').catch(async () => {
    return await getJson('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url));
  });
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let msgId = 0; const pending = new Map();
  const logs = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.consoleAPICalled') {
      logs.push('[console.' + m.params.type + '] ' + m.params.args.map(a => a.value || a.description || '').join(' '));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      logs.push('[exception] ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    }
    if (m.method === 'Log.entryAdded') logs.push('[log] ' + m.params.entry.text);
  });
  await new Promise(r => ws.addEventListener('open', r));
  function send(method, params = {}) {
    const id = ++msgId;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise(res => pending.set(id, res));
  }
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Page.navigate', { url });
  await sleep(2500);

  const probe = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const canvases = [...document.querySelectorAll('canvas')].map(c => ({w:c.width,h:c.height,cw:c.clientWidth,ch:c.clientHeight,disp:getComputedStyle(c).display}));
      const out = { konva: typeof window.Konva, charts: typeof window.Charts, coverage: typeof window.Coverage, pc: typeof window.polygonClipping, canvases };
      // 采样主画布像素（坐标相对视口；Konva 容器位于面板右侧）
      const c = document.querySelector('#stageContainer canvas');
      if (c) {
        const ctx = c.getContext('2d');
        const rect = c.getBoundingClientRect();
        const sample = (sx, sy) => {
          // sx/sy 为相对 #stageContainer 的 CSS 坐标
          const px = Math.round(sx * (c.width / rect.width));
          const py = Math.round(sy * (c.height / rect.height));
          const d = ctx.getImageData(px, py, 1, 1).data;
          return [d[0], d[1], d[2], d[3]];
        };
        out.rect = { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
        out.pixR1 = sample(649, 280);      // R1 北岭内部（世界 820,300）
        out.pixR2 = sample(300, 470);      // R2 斜脊内部附近
        out.pixSectorA1 = sample(451, 661);// A1 橙色扇区内部（世界 560,800）
        out.pixBg = sample(100, 100);      // 场地空白
      }
      out.rMaskText = document.getElementById('rMask').textContent;
      out.rArea1 = document.getElementById('rArea1').textContent;
      out.rAreaU = document.getElementById('rAreaU').textContent;
      out.antRows = document.querySelectorAll('.ant-row').length;
      return out;
    })()`
  });
  console.log('PROBE A:', JSON.stringify(probe.result.result.value, null, 1));
  console.log('LOGS:', logs.length ? '\n' + logs.join('\n') : '(none)');

  // 点击方案 B
  await send('Runtime.evaluate', { expression: "document.getElementById('btnPresetB').click()" });
  await sleep(1200);
  const shotB = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('test/shots/presetB.png', Buffer.from(shotB.result.data, 'base64'));
  const probeB = await send('Runtime.evaluate', { returnByValue: true, expression: `({
    rMask: document.getElementById('rMask').textContent,
    rCrest: document.getElementById('rCrest').textContent.slice(0,80),
    rArea1: document.getElementById('rArea1').textContent,
    rAreaU: document.getElementById('rAreaU').textContent,
    activeBtn: document.querySelector('.btn.preset.active')?.id
  })` });
  console.log('PROBE B:', JSON.stringify(probeB.result.result.value, null, 1));

  // 回到 A，点击“甲站移到坡后”
  await send('Runtime.evaluate', { expression: "document.getElementById('btnPresetA').click()" });
  await sleep(800);
  await send('Runtime.evaluate', { expression: "document.getElementById('btnMoveBehind').click()" });
  await sleep(1000);
  const shotM = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('test/shots/moveBehind.png', Buffer.from(shotM.result.data, 'base64'));
  const probeM = await send('Runtime.evaluate', { returnByValue: true, expression: `({
    rMask: document.getElementById('rMask').textContent,
    rArea1: document.getElementById('rArea1').textContent,
    rAreaU: document.getElementById('rAreaU').textContent
  })` });
  console.log('PROBE MOVE:', JSON.stringify(probeM.result.result.value, null, 1));

  ws.close();
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
