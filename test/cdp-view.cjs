/* 测量实际视图变换、A3 屏幕位置、卡片与容器矩形 */
const http = require('http');
function getJson(url, method='GET'){return new Promise((res,rej)=>{const req=http.request(url,{method},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(JSON.parse(d)));});req.on('error',rej);req.end();});}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const url='file:///D:/ccfb/runs/46350/workspace/index.html';
  let t; try{ t=await getJson('http://127.0.0.1:9222/json/new?'+encodeURIComponent(url),'PUT'); }catch(e){ t=await getJson('http://127.0.0.1:9222/json/new?'+encodeURIComponent(url)); }
  const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pend=new Map();
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}});
  await new Promise(r=>ws.addEventListener('open',r));
  const send=(method,params={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate',{url}); await sleep(2200);
  const ev=await send('Runtime.evaluate',{returnByValue:true,expression:`(()=>{
    const st=Konva.stages[0];
    const layer=st.children[0]; const world=layer.children[0];
    const cont=document.getElementById('stageContainer').getBoundingClientRect();
    const card=document.getElementById('profileCard').getBoundingClientRect();
    const toPage=(wx,wy)=>({x:cont.x + world.x() + wx*world.scaleX(), y:cont.y + world.y() + wy*world.scaleY()});
    const a3=toPage(300,420), a1=toPage(560,700), a2=toPage(330,1000), r1=toPage(820,300);
    return { stageSize:{w:st.width(),h:st.height()}, view:{s:world.scaleX(),ox:world.x(),oy:world.y()},
      container:{x:cont.x,y:cont.y,w:cont.width,h:cont.height},
      card:{x:card.x,y:card.y,w:card.width,h:card.height,bottom:card.bottom,right:card.right},
      a3Page:a3, a1Page:a1, a2Page:a2, r1Page:r1,
      inner:{w:window.innerWidth,h:window.innerHeight,dpr:window.devicePixelRatio} };
  })()`});
  console.log(JSON.stringify(ev.result.result.value,null,1));
  ws.close(); process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
