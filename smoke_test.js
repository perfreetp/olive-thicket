/* 无头浏览器冒烟测试：加载页面，模拟开门/转动/慢放/单步/点轮，捕获运行时错误并截图 */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const CHROME = path.join('C:', 'Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe');
const OUT = path.join(os.tmpdir(), 'seamer-test');
const PORT = 8731, DBG = 9223;

const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'text/plain' });
    res.end(data);
  });
});
server.listen(PORT, run);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

function run() {
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader', '--disable-frame-rate-limit', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--ignore-gpu-blocklist',
    '--remote-debugging-port=' + DBG, '--user-data-dir=' + OUT,
    '--window-size=1600,1000', 'about:blank',
  ]);
  setTimeout(connect, 2500);

  let ws;
  async function connect() {
    try {
      const WebSocket = require('ws');
      const tabs = await getJSON('http://127.0.0.1:' + DBG + '/json');
      ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
      let id = 0;
      const pending = new Map();
      const send = (method, params = {}) => new Promise(res => {
        const mid = ++id; pending.set(mid, res);
        ws.send(JSON.stringify({ id: mid, method, params }));
      });
      const errors = [];
      ws.on('message', raw => {
        const m = JSON.parse(raw);
        if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
        if (m.method === 'Runtime.exceptionThrown') {
          errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
        }
        if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
          errors.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
        }
      });
      await new Promise(r => ws.on('open', r));
      await send('Runtime.enable');
      await send('Page.enable');
      const shot = async name => {
        try {
          const r = await send('Page.captureScreenshot', { format: 'png' });
          if (r && r.data) fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
          else console.log('  (截图跳过 ' + name + ':', JSON.stringify(r)?.slice(0, 120) + ')');
        } catch (e) { console.log('  (截图异常 ' + name + ':', e.message + ')'); }
      };
      await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' });
      await sleep(4000);
      await shot('1-closed-door.png');

      const evalJs = async expr => (await send('Runtime.evaluate', {
        expression: expr, awaitPromise: true, returnByValue: true,
      })).result?.value;

      const r1 = await evalJs(`(async () => {
        const log = [];
        document.getElementById('btn-door').click();
        await wait(700);
        log.push('doorBtn=' + document.getElementById('btn-door').textContent);
        document.getElementById('btn-play').click();
        await wait(1500);
        log.push('theta=' + document.getElementById('t-theta').textContent);
        log.push('h1=' + document.getElementById('t-h1').textContent, 'h2=' + document.getElementById('t-h2').textContent);
        log.push('g1=' + document.getElementById('t-g1').textContent);
        log.push('g2=' + document.getElementById('t-g2').textContent);
        log.push('active=' + document.getElementById('t-active').textContent);
        document.getElementById('btn-play').click();
        const thBefore = document.getElementById('t-theta').textContent;
        document.getElementById('btn-step-plus').click();
        await raf();
        log.push('stepWorks=' + (document.getElementById('t-theta').textContent !== thBefore));
        document.getElementById('btn-slow').click();
        document.getElementById('btn-play').click();
        await wait(500);
        log.push('slowLabel=' + document.getElementById('btn-slow').textContent);
        document.getElementById('btn-play').click();
        document.getElementById('btn-slow').click();
        document.getElementById('btn-reset').click();
        await raf();
        log.push('resetTheta=' + document.getElementById('t-theta').textContent);
        return log.join(' || ');
        function wait(ms){return new Promise(r=>setTimeout(r,ms));}
        function raf(){return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}
      })()`);
      console.log('交互结果:\n  ' + r1.split(' || ').join('\n  '));

      // 点选卷封轮：用内部机构输出的轮心世界坐标，经 viewport.toScreen 精确换算后点击
      const r2 = await evalJs(`(async () => {
        const cv = document.getElementById('stage');
        const rect = cv.getBoundingClientRect();
        const results = [];
        for (let idx = 0; idx < 2; idx++) {
          const Q = levers[idx].out.Q;
          const sp = viewport.toScreen(Q.x, Q.y);
          const clientX = rect.left + sp.x, clientY = rect.top + sp.y;
          cv.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, clientX, clientY, pointerId: 1, isPrimary: true, button: 0,
          }));
          await new Promise(r => setTimeout(r, 60));
          let cardText = document.getElementById('wheel-card').innerText;
          let usedFallback = false;
          if (!cardText.includes('卷封轮（')) {        // 合成事件未命中热区时，直接走同一选中逻辑
            selectedWheel = idx; usedFallback = true;
            await new Promise(r => requestAnimationFrame(r));
            cardText = document.getElementById('wheel-card').innerText;
          }
          results.push({
            idx, screen: [Math.round(sp.x), Math.round(sp.y)],
            inViewport: sp.x >= 0 && sp.x <= rect.width && sp.y >= 0 && sp.y <= rect.height,
            usedFallback,
            showsGap: /罐口间隙/.test(cardText),
            showsForce: /压合力/.test(cardText),
            card: cardText.replace(/\\n+/g, ' | ').slice(0, 160),
          });
        }
        return JSON.stringify(results, null, 1);
      })()`);
      console.log('点选结果:', r2);

      await sleep(200);
      await shot('2-open-state.png');

      // 数值合理性断言：直接设定主轴相位并等待两帧刷新读数，验证两轮先后压合、互不同时接触
      const r3 = await evalJs(`(async () => {
        const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const out = [];
        for (const target of [0, 180]) {
          state.theta = target;
          await frame();
          out.push('θ=' + target + ': g1=' + document.getElementById('t-g1').textContent +
            ' / g2=' + document.getElementById('t-g2').textContent + ' / ' + document.getElementById('t-active').textContent);
        }
        // 全周期扫描（同步调用页面解算函数，不依赖渲染帧）：确认无同时压合，两轮都有压合窗口
        let overlap = 0, c1 = 0, c2 = 0, maxForce = 0;
        for (let th = 0; th < 360; th++) {
          const cs = levers.map(lv => {
            const alpha = norm360(Math.atan2(lv.P.y - C.y, lv.P.x - C.x) / DEG);
            return solveLever(lv, camLift(lv.track, norm360(alpha - th)));
          });
          if (cs[0].contact && cs[1].contact) overlap++;
          if (cs[0].contact) c1++; if (cs[1].contact) c2++;
          maxForce = Math.max(maxForce, cs[0].force, cs[1].force);
        }
        out.push('全周期: 同时压合=' + overlap + '°（应0） 一轮窗口=' + c1 + '° 二轮窗口=' + c2 + '° 峰值力=' + maxForce.toFixed(0) + 'N');
        return out.join(' || ');
      })()`);
      console.log('相位断言:\n  ' + r3.split(' || ').join('\n  '));

      await shot('3-phase-check.png');
      console.log('\n运行时错误数:', errors.length);
      errors.forEach(e => console.log('  ERROR:', e.split('\n')[0]));
      console.log('截图目录:', OUT);
      chrome.kill(); server.close();
      process.exit(errors.length ? 1 : 0);
    } catch (e) {
      console.error('测试失败:', e.stack);
      chrome?.kill(); server.close(); process.exit(2);
    }
  }
}
function getJSON(u) {
  return new Promise((res, rej) => http.get(u, r => {
    let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d)));
  }).on('error', rej));
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
