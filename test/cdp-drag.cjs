/* 真实指针交互测试：CDP 鼠标拖动 A1 到北岭坡后，再拖旋转手柄改朝向 */
const fs = require('fs');
const http = require('http');
function getJson(url, method='GET'){return new Promise((res,rej)=>{const req=http.request(url,{method},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(JSON.parse(d)));});req.on('error',rej);req.end();});}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

(async()=>{
  const url='file:///D:/ccfb/runs/46350/workspace/index.html';
  let t; try{ t=await getJson('http://127.0.0.1:9222/json/new?'+encodeURIComponent(url),'PUT'); }catch(e){ t=await getJson('http://127.0.0.1:9222/json/new?'+encodeURIComponent(url)); }
  const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pend=new Map(); const logs=[];
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);
    if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);return;}
    if(m.method==='Runtime.exceptionThrown') logs.push('[exc] '+(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text));
    if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error') logs.push('[console.error] '+m.params.args.map(a=>a.value||a.description).join(' '));
  });
  await new Promise(r=>ws.addEventListener('open',r));
  const send=(method,params={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate',{url}); await sleep(2800);

  const evalJs = async expr => (await send('Runtime.evaluate',{returnByValue:true,expression:expr})).result.result.value;
  const geometry = async () => evalJs(`(()=>{
    const st=Konva.stages[0]; const w=st.children[0].children[0];
    const c=document.getElementById('stageContainer').getBoundingClientRect();
    const P=(wx,wy)=>({x:c.left + w.x() + wx*w.scaleX(), y:c.top + w.y() + wy*w.scaleY()});
    return { P, a1:P(560,700), handle:P(560,756), at: document.getElementById('rAz').textContent,
      mask:document.getElementById('rMask').textContent, area:document.getElementById('rArea1').textContent };
  })()`);
  let g = await geometry();
  console.log('START:', JSON.stringify({a1:g.a1, handle:g.handle, at:g.at, mask:g.mask, area:g.area}));

  async function mouse(type,x,y,buttons=0){
    await send('Input.dispatchMouseEvent',{type,x:Math.round(x*10)/10,y:Math.round(y*10)/10,button:type==='mouseReleased'?'left':'left',buttons,clickCount:1});
  }
  async function drag(from,to,steps=16){
    await mouse('mouseMoved',from.x,from.y,0); await sleep(60);
    await mouse('mousePressed',from.x,from.y,1); await sleep(80);
    for(let i=1;i<=steps;i++){
      const x=from.x+(to.x-from.x)*i/steps, y=from.y+(to.y-from.y)*i/steps;
      await mouse('mouseMoved',x,y,1); await sleep(45);
    }
    await sleep(120);
    await mouse('mouseReleased',to.x,to.y,0); await sleep(500);
  }

  // 1) 拖动 A1 本体：(560,700) -> 世界 (820,210)（北岭北缘外）
  const targetMove = await evalJs(`(()=>{const st=Konva.stages[0];const w=st.children[0].children[0];const c=document.getElementById('stageContainer').getBoundingClientRect();
    return {x:c.left+w.x()+820*w.scaleX(), y:c.top+w.y()+210*w.scaleY()};})()`);
  await drag(g.a1, targetMove);
  const afterMove = await evalJs(`({at:rAz.textContent, mask:rMask.textContent, verdict:rVerdict.textContent.slice(0,40), area:rArea1.textContent, union:rAreaU.textContent, row:document.querySelector('.ant-row.active .row-sub').textContent})`);
  console.log('AFTER MOVE A1->坡后:', JSON.stringify(afterMove,null,1));
  const shot1 = await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync('test/shots/drag-move.png', Buffer.from(shot1.result.data,'base64'));

  // 2) 拖动旋转手柄：当前 A1≈(820,210) az=180，手柄世界 (820,266) -> 拖到世界 (876,210)（正东，期望 az≈90）
  const handleNow = await evalJs(`(()=>{const st=Konva.stages[0];const w=st.children[0].children[0];const c=document.getElementById('stageContainer').getBoundingClientRect();
    return {x:c.left+w.x()+820*w.scaleX(), y:c.top+w.y()+266*w.scaleY()};})()`);
  const handleTarget = await evalJs(`(()=>{const st=Konva.stages[0];const w=st.children[0].children[0];const c=document.getElementById('stageContainer').getBoundingClientRect();
    return {x:c.left+w.x()+876*w.scaleX(), y:c.top+w.y()+210*w.scaleY()};})()`);
  await drag(handleNow, handleTarget, 14);
  const afterRot = await evalJs(`({at:rAz.textContent, numAz:numAz.value, mask:rMask.textContent, area:rArea1.textContent, crest:rCrest.textContent.slice(0,60)})`);
  console.log('AFTER ROTATE HANDLE -> east:', JSON.stringify(afterRot,null,1));
  const shot2 = await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync('test/shots/drag-rotate.png', Buffer.from(shot2.result.data,'base64'));

  console.log('LOGS:', logs.length?logs.join('\n'):'(no exceptions/errors)');
  ws.close(); process.exit(0);
})().catch(e=>{console.error('DRAG TEST FAIL',e);process.exit(1);});
