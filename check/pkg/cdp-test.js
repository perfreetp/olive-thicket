// 用 CDP 原生 WebSocket 驱动 Chrome,无需 puppeteer
const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'file:///D:/ccfb/runs/46362/workspace/potato-browning.html';
const PORT = 9223;

function getJSON(path){
  return new Promise((res,rej)=>{
    http.get('http://127.0.0.1:'+PORT+path,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(JSON.parse(d)));}).on('error',rej);
  });
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

(async()=>{
  const chrome=spawn(CHROME,['--headless=new','--disable-gpu','--no-sandbox',
    '--remote-debugging-port='+PORT,'--user-data-dir=D:\\ccfb\\runs\\46362\\workspace\\check\\profile-cdp',
    '--window-size=1180,1500','about:blank'],{stdio:'ignore'});
  try{
    let tabs;
    for(let i=0;i<40;i++){try{tabs=await getJSON('/json');if(tabs.length)break;}catch{};await sleep(250);}
    const ws=new WebSocket(tabs[0].webSocketDebuggerUrl);
    await new Promise(r=>ws.on('open',r));
    let id=0; const pending=new Map();
    ws.on('message',m=>{const msg=JSON.parse(m);if(msg.id&&pending.has(msg.id)){pending.get(msg.id)(msg);pending.delete(msg.id);}});
    const send=(method,params={})=>new Promise(r=>{const mid=++id;pending.set(mid,r);ws.send(JSON.stringify({id:mid,method,params}));});
    await send('Page.enable');
    await send('Page.navigate',{url:URL});
    await sleep(3500); // 等初始化(两次 Dijkstra + 快照构建)

    async function readouts(){
      const r=await send('Runtime.evaluate',{expression:`JSON.stringify({
        dEA:document.getElementById('dE_A').textContent,
        dEB:document.getElementById('dE_B').textContent,
        arA:document.getElementById('area_A').textContent,
        arB:document.getElementById('area_B').textContent,
        stA:document.getElementById('st_A').textContent,
        stB:document.getElementById('st_B').textContent,
        lab:document.getElementById('timeLabel').textContent
      })`,returnByValue:true});
      return JSON.parse(r.result.result.value);
    }
    async function setTime(t){
      await send('Runtime.evaluate',{expression:`(function(){const s=document.getElementById('timeSlider');s.value=${t};s.dispatchEvent(new Event('input',{bubbles:true}));})()`});
      await sleep(400);
    }
    async function shot(name){
      const r=await send('Page.captureScreenshot',{format:'png'});
      require('fs').writeFileSync('D:\\ccfb\\runs\\46362\\workspace\\check\\'+name,Buffer.from(r.result.data,'base64'));
    }
    async function clickAndRead(x,y){
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
      await sleep(300);
      const r=await send('Runtime.evaluate',{expression:`(function(){const p=document.querySelectorAll('canvas')[0];return p.getBoundingClientRect().toJSON();})()`,returnByValue:true});
      return r.result.result.value;
    }

    const out={};
    out.t0=await readouts();
    await setTime(45); out.t45=await readouts(); await shot('shot-t45.png');
    await setTime(90); out.t90=await readouts(); await shot('shot-t90.png');
    // 点击查询:左面板马铃薯中心区域
    const rect=await send('Runtime.evaluate',{expression:`document.getElementById('canvasA').getBoundingClientRect().toJSON()`,returnByValue:true});
    const bb=rect.result.result.value;
    await setTime(45);
    await clickAndRead(bb.left+bb.width*0.5, bb.top+bb.height*0.5);
    await shot('shot-click.png');
    // 拖回 t=10 验证向后回放
    await setTime(10); out.t10=await readouts(); await shot('shot-t10.png');
    require('fs').writeFileSync('D:\\ccfb\\runs\\46362\\workspace\\check\\readouts.json',JSON.stringify(out,null,2));
    console.log(JSON.stringify(out,null,2));
    ws.close();
  } finally {
    chrome.kill();
  }
})().catch(e=>{console.error(e);process.exit(1);});
