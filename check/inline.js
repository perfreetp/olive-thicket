(function(){
"use strict";
/* ================= 基础参数 ================= */
const N = 196;                 // 网格边长(格)
const CELL_MM = 75 / N;        // 每格物理尺寸,切面长轴约 75 mm
const TAU = 10;                // 单点从起始到完全褐变的反应时间(min)
const T_MAX = 90;              // 归一化:未处理样最远点到达时刻(min)
const K = 48;                  // 颜色快照分级
const TREAT_SPEED = 0.32;      // 护色样速率倍率
const S_LO = 0.42;             // 远离维管束处的相对速率
const L_BUND = 4.5;            // 速率随维管束距离衰减的特征长度(格)
const SIM_RATE = 4;            // 播放:每秒推进 4 个仿真分钟
const FLESH = {L:81, a:1.6, b:13.5};
const BROWN_A = {dL:-39, da:11.5, db:10.5, scale:0.72};   // 未处理样褐变 Lab 增量
const BROWN_B = {dL:-24, da:7.0, db:7.5,  scale:0.38};    // 护色样(强度受抑)

function mulberry32(seed){
  return function(){
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261202);

/* ================= 切面轮廓与掩码 ================= */
const CX = N/2, CY = N/2, RX = N*0.44, RY = N*0.40;
function boundaryR(th){
  return 1 + 0.06*Math.sin(3*th+0.7) + 0.045*Math.sin(5*th+2.1) + 0.03*Math.sin(8*th+4.0);
}
const mask = new Uint8Array(N*N);
const id = (i,j)=> j*N + i;
for(let j=0;j<N;j++) for(let i=0;i<N;i++){
  const dx=(i-CX)/RX, dy=(j-CY)/RY, r=Math.hypot(dx,dy);
  if(r < boundaryR(Math.atan2(dy,dx))) mask[id(i,j)] = 1;
}
/* 边缘格点(与掩码外相邻) */
const edgeCells = [];
for(let j=1;j<N-1;j++) for(let i=1;i<N-1;i++){
  const p=id(i,j); if(!mask[p]) continue;
  if(!(mask[id(i-1,j)]&&mask[id(i+1,j)]&&mask[id(i,j-1)]&&mask[id(i,j+1)])) edgeCells.push(p);
}

/* ================= 维管束几何(格坐标,两试样共用) ================= */
const bundleSet = new Uint8Array(N*N);
const bundleLines = [];   // 供 Paper.js 绘制的折线
function markDisk(x,y,r){
  const i0=Math.max(0,Math.floor(x-r)-1), i1=Math.min(N-1,Math.ceil(x+r)+1);
  const j0=Math.max(0,Math.floor(y-r)-1), j1=Math.min(N-1,Math.ceil(y+r)+1);
  for(let j=j0;j<=j1;j++) for(let i=i0;i<=i1;i++){
    if(Math.hypot(i-x,j-y) <= r) bundleSet[id(i,j)] = 1;
  }
}
function addBundleLine(p0,p1,r){
  const steps = Math.max(2, Math.ceil(Math.hypot(p1.x-p0.x,p1.y-p0.y)*2));
  for(let s=0;s<=steps;s++){
    const t=s/steps;
    markDisk(p0.x+(p1.x-p0.x)*t, p0.y+(p1.y-p0.y)*t, r);
  }
  bundleLines.push([{x:p0.x,y:p0.y},{x:p1.x,y:p1.y}]);
}
/* 维管束环:波浪闭合环 */
const ringPts=[];
for(let k=0;k<=120;k++){
  const th=k/120*Math.PI*2;
  const rr=0.60*(1+0.05*Math.sin(3*th+1.3)+0.035*Math.sin(7*th+0.4));
  ringPts.push({x:CX+Math.cos(th)*RX*rr, y:CY+Math.sin(th)*RY*rr});
}
for(let k=0;k<120;k++) addBundleLine(ringPts[k],ringPts[k+1],1.35);
/* 外环分支(通向切口/芽眼)与内部髓射线 */
const branchAngles=[];
for(let k=0;k<7;k++){
  const th=k/7*Math.PI*2 + rng()*0.5;
  branchAngles.push(th);
  const r0=0.60, r1=0.90;
  const p0={x:CX+Math.cos(th)*RX*r0, y:CY+Math.sin(th)*RY*r0};
  const p2={x:CX+Math.cos(th)*RX*r1, y:CY+Math.sin(th)*RY*r1};
  const pm={x:(p0.x+p2.x)/2 + (rng()-0.5)*7, y:(p0.y+p2.y)/2 + (rng()-0.5)*7};
  addBundleLine(p0,pm,0.95); addBundleLine(pm,p2,0.95);
}
for(let k=0;k<5;k++){
  const th=k/5*Math.PI*2 + 0.4 + rng()*0.4;
  const p0={x:CX+Math.cos(th)*RX*0.58, y:CY+Math.sin(th)*RY*0.58};
  const p1={x:CX+Math.cos(th)*RX*0.22, y:CY+Math.sin(th)*RY*0.22};
  const pm={x:(p0.x+p1.x)/2 + (rng()-0.5)*5, y:(p0.y+p1.y)/2 + (rng()-0.5)*5};
  addBundleLine(p0,pm,0.8); addBundleLine(pm,p1,0.8);
}
const bundleCells=[];
for(let p=0;p<N*N;p++) if(bundleSet[p]) bundleCells.push(p);

/* 芽眼:位于外周皮层,两试样位置一致 */
const eyes=[];
for(let k=0;k<4;k++){
  const th = branchAngles[k % branchAngles.length] + 0.28 + rng()*0.2;
  const rr = 0.80 + rng()*0.07;
  eyes.push({x:CX+Math.cos(th)*RX*rr, y:CY+Math.sin(th)*RY*rr, r:2.6+rng()*1.2, ang:rng()*Math.PI});
}

/* ================= 二叉堆 Dijkstra 通用求解 ================= */
function dijkstra(sources, edgeCost){
  const M=N*N, dist=new Float32Array(M).fill(Infinity), done=new Uint8Array(M);
  /* 同一节点可被多次松弛入队,堆容量按最大松弛次数预留 */
  const heap=new Int32Array(M*8); let hn=0;
  const pri=new Float32Array(M).fill(Infinity);
  const swap=(a,b)=>{const t=heap[a];heap[a]=heap[b];heap[b]=t;};
  function push(node){
    let i=hn++; heap[i]=node;
    while(i>0){const par=(i-1)>>1; if(pri[heap[par]]<=pri[heap[i]]) break; swap(i,par); i=par;}
  }
  function pop(){
    const top=heap[0], last=heap[--hn];
    if(hn>0){heap[0]=last; let i=0;
      for(;;){let l=i*2+1,r=l+1,m=i;
        if(l<hn&&pri[heap[l]]<pri[heap[m]])m=l;
        if(r<hn&&pri[heap[r]]<pri[heap[m]])m=r;
        if(m===i)break; swap(i,m); i=m;}
    }
    return top;
  }
  for(const s of sources){ dist[s]=0; pri[s]=0; push(s); }
  const NB=[-1,1,-N,N,-N-1,-N+1,N-1,N+1], STEP=[1,1,1,1,1.4142,1.4142,1.4142,1.4142];
  while(hn>0){
    const u=pop(); if(done[u])continue; done[u]=1;
    const ui=u%N, uj=(u/N)|0;
    for(let n=0;n<8;n++){
      if(n===0&&ui===0) continue;
      if(n===1&&ui===N-1) continue;
      if((n===4||n===5)&&ui===0) continue;
      if((n===6||n===7)&&ui===N-1) continue;
      const v=u+NB[n];
      if(v<0||v>=M||!mask[v]||done[v]) continue;
      const w=edgeCost(u,v,STEP[n]); if(w==null) continue;
      const nd=dist[u]+w;
      if(nd<dist[v]){dist[v]=nd; pri[v]=nd; push(v);}
    }
  }
  return dist;
}
/* 1) 到最近维管束的距离场(mm) */
const dBundleGrid = dijkstra(bundleCells, (u,v,step)=> step);
const dBundleMM = new Float32Array(N*N);
for(let p=0;p<N*N;p++) dBundleMM[p]=dBundleGrid[p]*CELL_MM;
/* 2) 褐变到达时间场:边缘为源,近维管束处速度高 */
const speedAt = p => S_LO + (1-S_LO)*Math.exp(-Math.pow(dBundleGrid[p]/L_BUND,2));
const tRaw = dijkstra(edgeCells, (u,v,step)=> step*2/(speedAt(u)+speedAt(v)));
let maxRaw=0;
for(let p=0;p<N*N;p++) if(mask[p]&&isFinite(tRaw[p])&&tRaw[p]>maxRaw) maxRaw=tRaw[p];
const arrive = new Float32Array(N*N);       // 未处理样到达时间(min)
for(let p=0;p<N*N;p++) arrive[p]=mask[p]?tRaw[p]/maxRaw*T_MAX:Infinity;

/* ================= 肉质纹理噪声 + Lab 基色 ================= */
const coarse=new Float32Array(17*17);
for(let q=0;q<coarse.length;q++) coarse[q]=rng();
function vnoise(x,y){
  const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi;
  const sx=xf*xf*(3-2*xf),sy=yf*yf*(3-2*yf);
  const h=(a,b)=>coarse[((a&15)+(b&15)*16)];
  const a=h(xi,yi),b=h(xi+1,yi),c=h(xi,yi+1),d=h(xi+1,yi+1);
  return a+(b-a)*sx+(c-a)*sy+(a-b-c+d)*sx*sy;
}
const perm=new Uint8Array(256); for(let i=255;i>=0;i--){const j=(rng()*(i+1))|0;perm[i]=i;const t=perm[i];perm[i]=perm[j];perm[j]=t;}
const hash2=(i,j)=>perm[(perm[i&255]+j)&255]/255;

const baseL=new Float32Array(N*N),baseA=new Float32Array(N*N),baseB=new Float32Array(N*N);
const dEmaxA=new Float32Array(N*N),dEmaxB=new Float32Array(N*N);
for(let j=0;j<N;j++)for(let i=0;i<N;i++){const p=id(i,j); if(!mask[p])continue;
  const n=vnoise(i/26,j/26)*0.7 + (hash2(i,j)-0.5)*0.3;
  const dx=(i-CX)/RX,dy=(j-CY)/RY, rr=Math.min(1,Math.hypot(dx,dy)/boundaryR(Math.atan2(dy,dx)));
  const vignette = rr*rr*2.2;
  baseL[p]=FLESH.L + n*3.2 - vignette;
  baseA[p]=FLESH.a + n*1.1;
  baseB[p]=FLESH.b + n*2.4;
  const tA=BROWN_A, tB=BROWN_B;
  dEmaxA[p]=Math.hypot(tA.dL*tA.scale, tA.da*tA.scale, tA.db*tA.scale);
  dEmaxB[p]=Math.hypot(tB.dL*tB.scale, tB.da*tB.scale, tB.db*tB.scale);
}

/* Lab -> sRGB(gamma 用查表加速) */
const GAMMA=new Float32Array(1024);
for(let q=0;q<1024;q++){const c=q/1023; GAMMA[q]=c>0.0031308?1.055*Math.pow(c,1/2.4)-0.055:12.92*c;}
function labToRgb(L,a,b){
  const y=(L+16)/116, x=y+a/500, z=y-b/200;
  const f=t=>{const t3=t*t*t; return t3>0.008856?t3:(t-16/116)/7.787;};
  const X=0.95047*f(x), Y=f(y), Z=1.08883*f(z);
  let r=X*3.2406+Y*-1.5372+Z*-0.4986;
  let g=X*-0.9689+Y*1.8758+Z*0.0415;
  let bl=X*0.0557+Y*-0.2040+Z*1.0570;
  const cl=c=>{c=Math.max(0,Math.min(1,c)); return GAMMA[(c*1023)|0]*255;};
  return [cl(r),cl(g),cl(bl)];
}
/* 预计算颜色快照:每试样 K+1 张,帧内按反应进度取级 */
function buildSnapshots(treat){
  const snaps=new Array(K+1);
  for(let k=0;k<=K;k++){
    const u=k/K, eu=u*u*(3-2*u);
    const buf=new Uint8ClampedArray(N*N*4);
    for(let p=0;p<N*N;p++){
      const o=p*4;
      if(!mask[p]){buf[o+3]=0;continue;}
      const L=baseL[p]+treat.dL*treat.scale*eu;
      const A=baseA[p]+treat.da*treat.scale*eu;
      const B=baseB[p]+treat.db*treat.scale*eu;
      const rgb=labToRgb(L,A,B);
      buf[o]=rgb[0];buf[o+1]=rgb[1];buf[o+2]=rgb[2];buf[o+3]=255;
    }
    snaps[k]=buf;
  }
  return snaps;
}
const snapsA=buildSnapshots(BROWN_A), snapsB=buildSnapshots(BROWN_B);

/* ================= Paper.js 双视图 ================= */
/* 两个切面共享同一次点击查询(几何一致,到达时间随试样不同) */
let queryCell=null;

function buildView(canvas, snaps, dEmax, treated, frontColor){
  const scope=new paper.PaperScope();
  scope.setup(canvas);
  const s=scope;
  s.activate();
  const fit=()=>{
    const w=canvas.clientWidth||380;
    s.view.viewSize=new s.Size(w,w);
    s.view.zoom=w/N;
    s.view.center=new s.Point(N/2,N/2);
  };
  fit();
  new ResizeObserver(fit).observe(canvas);

  /* 色场栅格 */
  const raster=new s.Raster({size:new s.Size(N,N), position:new s.Point(N/2,N/2)});
  const imgCtx=document.createElement('canvas').getContext('2d');
  const imgData=imgCtx.createImageData(N,N);

  /* 切面轮廓 */
  const outline=[];
  for(let k=0;k<=110;k++){
    const th=k/110*Math.PI*2, rr=boundaryR(th);
    outline.push(new s.Point(CX+Math.cos(th)*RX*rr, CY+Math.sin(th)*RY*rr));
  }
  new s.Path({segments:outline, closed:true, strokeColor:new s.Color(0.32,0.24,0.16),
    strokeWidth:1.1, insert:true});

  /* 维管束矢量纹理:正片叠底,底色变暗后依然可辨 */
  const vg=new s.Group();
  const vcol=new s.Color(0.30,0.21,0.12);
  for(const ln of bundleLines){
    new s.Path({segments:[new s.Point(ln[0].x,ln[0].y),new s.Point(ln[1].x,ln[1].y)],
      strokeColor:vcol, strokeWidth:0.55, strokeCap:'round', parent:vg});
  }
  vg.blendMode='multiply'; vg.opacity=0.62;

  /* 芽眼 */
  const eyeGroup=new s.Group();
  for(const e of eyes){
    const g=new s.Group({parent:eyeGroup});
    new s.Path.Ellipse({center:[e.x,e.y], radius:[e.r*1.25,e.r],
      fillColor:new s.Color({red:0.36,green:0.27,blue:0.17,alpha:0.85}), parent:g,
      rotation:(e.ang*180/Math.PI)});
    new s.Path.Ellipse({center:[e.x,e.y], radius:[e.r*0.55,e.r*0.45],
      fillColor:new s.Color({red:0.22,green:0.16,blue:0.10,alpha:0.9}), parent:g});
    for(let q=0;q<3;q++){
      const a=e.ang+q*2.1;
      new s.Path({segments:[[e.x+Math.cos(a)*e.r,e.y+Math.sin(a)*e.r],
        [e.x+Math.cos(a)*e.r*1.9,e.y+Math.sin(a)*e.r*1.9]],
        strokeColor:new s.Color(0.30,0.22,0.14,0.7), strokeWidth:0.4, parent:g});
    }
  }
  eyeGroup.blendMode='multiply';

  let frontGroup=null, marker=null;

  /* 步进方块:绘制 T=t 褐变前沿等值线(浅色光晕 + 主色,深褐区也可辨) */
  function buildContour(time){
    s.activate();
    if(frontGroup){frontGroup.remove();frontGroup=null;}
    frontGroup=new s.Group();
    const T = treated ? (p)=>arrive[p]/TREAT_SPEED : (p)=>arrive[p];
    let pd='';
    const f=new Float32Array(N*N);
    for(let p=0;p<N*N;p++) f[p]=mask[p]?T(p)-time:Infinity;
    const interp=(a,b)=>{
      const fa=f[a],fb=f[b];
      return fa===fb?0.5:(-fa)/(fb-fa);
    };
    for(let j=0;j<N-1;j++)for(let i=0;i<N-1;i++){
      const p0=id(i,j),p1=id(i+1,j),p2=id(i+1,j+1),p3=id(i,j+1);
      if(f[p0]===Infinity||f[p1]===Infinity||f[p2]===Infinity||f[p3]===Infinity) continue;
      let idx=0;
      if(f[p0]<0)idx|=1; if(f[p1]<0)idx|=2; if(f[p2]<0)idx|=4; if(f[p3]<0)idx|=8;
      if(idx===0||idx===15) continue;
      const pts=[];
      const top=()=>{const t=interp(p0,p1);pts.push([i+t,j]);};
      const right=()=>{const t=interp(p1,p2);pts.push([i+1,j+t]);};
      const bottom=()=>{const t=interp(p3,p2);pts.push([i+t,j+1]);};
      const left=()=>{const t=interp(p0,p3);pts.push([i,j+t]);};
      if(idx===1||idx===14){left();top();} else if(idx===2||idx===13){top();right();}
      else if(idx===4||idx===11){right();bottom();} else if(idx===8||idx===7){bottom();left();}
      else if(idx===3||idx===12){left();right();} else if(idx===6||idx===9){top();bottom();}
      else { /* 鞍部,取两组线段 */
        if(idx===5){left();top();right();bottom();} else {top();right();bottom();left();}
      }
      for(let q=0;q+1<pts.length;q+=2){
        pd+='M'+pts[q][0].toFixed(1)+' '+pts[q][1].toFixed(1)+
            'L'+pts[q+1][0].toFixed(1)+' '+pts[q+1][1].toFixed(1)+' ';
      }
    }
    if(pd){
      new s.CompoundPath({pathData:pd, parent:frontGroup,
        strokeColor:new s.Color(1,1,1,0.85), strokeWidth:2.1, strokeCap:'round'});
      new s.CompoundPath({pathData:pd, parent:frontGroup,
        strokeColor:new s.Color(frontColor[0],frontColor[1],frontColor[2]),
        strokeWidth:1.0, strokeCap:'round'});
    }
  }

  /* 帧渲染:返回 {meanDE, areaPct} */
  function render(time){
    s.activate();
    let sumDE=0, brownCnt=0, cellCnt=0, fully=0;
    const data=imgData.data;
    const T = treated ? TREAT_SPEED : 1;
    for(let p=0;p<N*N;p++){
      const o=p*4;
      if(!mask[p]){data[o+3]=0;continue;}
      cellCnt++;
      const u=Math.max(0,Math.min(1,(time-arrive[p]/T)/TAU));
      const k=Math.round(u*K);
      const snap=snaps[k];
      data[o]=snap[o];data[o+1]=snap[o+1];data[o+2]=snap[o+2];data[o+3]=255;
      const de=u*dEmax[p];
      sumDE+=de; if(de>2)brownCnt++; if(u>=0.999)fully++;
    }
    raster.setImageData(imgData,new s.Point(0,0));
    buildContour(time);
    drawMarker(time);
    s.view.update();
    return {meanDE:sumDE/cellCnt, areaPct:brownCnt/cellCnt*100, fullFrac:fully/cellCnt};
  }

  /* 点击查询标注(两视图同步显示,内容随试样与时间更新) */
  function drawMarker(time){
    s.activate();
    if(marker){marker.remove();marker=null;}
    if(queryCell==null)return;
    const p=queryCell, gx=p%N, gy=(p/N)|0;
    const arrT=arrive[p]/(treated?TREAT_SPEED:1);
    const curU=Math.max(0,Math.min(1,(time-arrT)/TAU));
    marker=new s.Group();
    new s.Path.Circle({center:[gx,gy], radius:2.2, strokeColor:new s.Color(1,0.95,0.35),
      strokeWidth:0.9, fillColor:new s.Color(1,0.95,0.35,0.25), parent:marker});
    const lines=[
      '距最近维管束 '+dBundleMM[p].toFixed(1)+' mm',
      '预计褐变到达 '+arrT.toFixed(1)+' min',
      '当前 ΔE = '+(curU*dEmax[p]).toFixed(1)
    ];
    const txt=new s.PointText({point:[gx,gy-6], content:lines.join('\n'),
      fillColor:new s.Color(0.12,0.10,0.08), fontSize:4.6,
      justification:'center', parent:marker});
    let rect=txt.bounds.expand(2.6,2.2);
    if(rect.y<1.5) rect=rect.translate(new s.Point(0,1.5-rect.y));
    if(rect.x<1.5) rect=rect.translate(new s.Point(1.5-rect.x,0));
    if(rect.x+rect.width>N-1.5) rect=rect.translate(new s.Point(N-1.5-(rect.x+rect.width),0));
    new s.Path.Rectangle({rect, radius:1.4, parent:marker,
      fillColor:new s.Color(1,1,1,0.92), strokeColor:new s.Color(0.5,0.42,0.3,0.6),
      strokeWidth:0.35}).sendToBack();
  }

  /* 点击查询 */
  s.view.on('mousedown',(e)=>{
    const gx=e.point.x, gy=e.point.y;
    const i=Math.round(gx), j=Math.round(gy);
    if(i<0||j<0||i>=N||j>=N||!mask[id(i,j)]){
      window.dispatchEvent(new CustomEvent('potato-hint',{detail:treated?'护色样':'未处理样'}));
      return;
    }
    queryCell=id(i,j);
    renderAll();
  });

  return {scope, render, fit};
}

const viewA=buildView(document.getElementById('canvasA'),snapsA,dEmaxA,false,[0.71,0.33,0.11]);
const viewB=buildView(document.getElementById('canvasB'),snapsB,dEmaxB,true ,[0.12,0.49,0.53]);

/* ================= 时间控制 ================= */
const slider=document.getElementById('timeSlider');
const playBtn=document.getElementById('playBtn');
const resetBtn=document.getElementById('resetBtn');
const timeLabel=document.getElementById('timeLabel');
let curTime=0, playing=false, rafId=null, lastTs=0;
let renderQueued=false;

function statusText(r){
  if(r.areaPct<1) return '新鲜切面';
  if(r.fullFrac>0.995) return '完全褐变';
  return '褐变推进中';
}
function renderAll(){
  renderQueued=false;
  const rA=viewA.render(curTime), rB=viewB.render(curTime);
  document.getElementById('dE_A').textContent=rA.meanDE.toFixed(1);
  document.getElementById('area_A').innerHTML=rA.areaPct.toFixed(1)+'<small>%</small>';
  document.getElementById('t_A').innerHTML=curTime.toFixed(1)+'<small> min</small>';
  document.getElementById('st_A').textContent=statusText(rA);
  document.getElementById('dE_B').textContent=rB.meanDE.toFixed(1);
  document.getElementById('area_B').innerHTML=rB.areaPct.toFixed(1)+'<small>%</small>';
  document.getElementById('t_B').innerHTML=curTime.toFixed(1)+'<small> min</small>';
  document.getElementById('st_B').textContent=statusText(rB);
  timeLabel.textContent=curTime.toFixed(1)+' min';
}
function queueRender(){
  if(renderQueued)return; renderQueued=true;
  requestAnimationFrame(renderAll);
}
function tick(ts){
  if(!playing)return;
  if(!lastTs)lastTs=ts;
  const dt=(ts-lastTs)/1000; lastTs=ts;
  curTime=Math.min(120,curTime+dt*SIM_RATE);
  slider.value=curTime;
  if(curTime>=120){setPlaying(false);}
  queueRender();
  if(playing)rafId=requestAnimationFrame(tick);
}
function setPlaying(v){
  playing=v; playBtn.textContent=v?'暂停':'开始'; playBtn.classList.toggle('primary',!v);
  if(v){lastTs=0;rafId=requestAnimationFrame(tick);}
  else if(rafId)cancelAnimationFrame(rafId);
}
playBtn.addEventListener('click',()=>setPlaying(!playing));
resetBtn.addEventListener('click',()=>{
  setPlaying(false); curTime=0; slider.value=0; queueRender();
});
slider.addEventListener('input',()=>{
  curTime=parseFloat(slider.value); queueRender();
});
window.addEventListener('potato-hint',(e)=>{
  const el=document.querySelector('.legend span:last-child');
  const old=el.textContent;
  el.textContent='⚠ 请在「'+e.detail+'」切面的马铃薯轮廓范围内点击';
  clearTimeout(el._t);
  el._t=setTimeout(()=>{el.textContent=old;},2200);
});

queueRender();
})();
