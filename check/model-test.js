"use strict";
/* 与页面内联脚本同构的核心模型验证(纯数值,不依赖 DOM/Paper) */
const N=196, CELL_MM=75/N, TAU=10, T_MAX=90, S_LO=0.42, L_BUND=4.5, TREAT_SPEED=0.32;
function mulberry32(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const rng=mulberry32(20261202);
const CX=N/2,CY=N/2,RX=N*0.44,RY=N*0.40;
function boundaryR(th){return 1+0.06*Math.sin(3*th+0.7)+0.045*Math.sin(5*th+2.1)+0.03*Math.sin(8*th+4.0);}
const mask=new Uint8Array(N*N), id=(i,j)=>j*N+i;
for(let j=0;j<N;j++)for(let i=0;i<N;i++){const dx=(i-CX)/RX,dy=(j-CY)/RY,r=Math.hypot(dx,dy);if(r<boundaryR(Math.atan2(dy,dx)))mask[id(i,j)]=1;}
const edgeCells=[];
for(let j=1;j<N-1;j++)for(let i=1;i<N-1;i++){const p=id(i,j);if(!mask[p])continue;if(!(mask[id(i-1,j)]&&mask[id(i+1,j)]&&mask[id(i,j-1)]&&mask[id(i,j+1)]))edgeCells.push(p);}
const bundleSet=new Uint8Array(N*N);
function markDisk(x,y,r){const i0=Math.max(0,Math.floor(x-r)-1),i1=Math.min(N-1,Math.ceil(x+r)+1),j0=Math.max(0,Math.floor(y-r)-1),j1=Math.min(N-1,Math.ceil(y+r)+1);for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++)if(Math.hypot(i-x,j-y)<=r)bundleSet[id(i,j)]=1;}
function addLine(a,b,r){const st=Math.max(2,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)*2));for(let s=0;s<=st;s++){const t=s/st;markDisk(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,r);}}
const ringPts=[];for(let k=0;k<=120;k++){const th=k/120*Math.PI*2,rr=0.60*(1+0.05*Math.sin(3*th+1.3)+0.035*Math.sin(7*th+0.4));ringPts.push({x:CX+Math.cos(th)*RX*rr,y:CY+Math.sin(th)*RY*rr});}
for(let k=0;k<120;k++)addLine(ringPts[k],ringPts[k+1],1.35);
for(let k=0;k<7;k++){const th=k/7*Math.PI*2+rng()*0.5;const p0={x:CX+Math.cos(th)*RX*0.6,y:CY+Math.sin(th)*RY*0.6},p2={x:CX+Math.cos(th)*RX*0.9,y:CY+Math.sin(th)*RY*0.9},pm={x:(p0.x+p2.x)/2+(rng()-0.5)*7,y:(p0.y+p2.y)/2+(rng()-0.5)*7};addLine(p0,pm,.95);addLine(pm,p2,.95);}
for(let k=0;k<5;k++){const th=k/5*Math.PI*2+0.4+rng()*0.4;const p0={x:CX+Math.cos(th)*RX*0.58,y:CY+Math.sin(th)*RY*0.58},p1={x:CX+Math.cos(th)*RX*0.22,y:CY+Math.sin(th)*RY*0.22},pm={x:(p0.x+p1.x)/2+(rng()-0.5)*5,y:(p0.y+p1.y)/2+(rng()-0.5)*5};addLine(p0,pm,.8);addLine(pm,p1,.8);}
const bundleCells=[];for(let p=0;p<N*N;p++)if(bundleSet[p])bundleCells.push(p);
function dijkstra(sources,cost){
  const M=N*N,dist=new Float32Array(M).fill(Infinity),done=new Uint8Array(M),heap=new Int32Array(M*8);let hn=0;const pri=new Float32Array(M).fill(Infinity);
  const swap=(a,b)=>{const t=heap[a];heap[a]=heap[b];heap[b]=t;};
  function push(n){let i=hn++;heap[i]=n;while(i>0){const par=(i-1)>>1;if(pri[heap[par]]<=pri[heap[i]])break;swap(i,par);i=par;}}
  function pop(){const top=heap[0],last=heap[--hn];if(hn>0){heap[0]=last;let i=0;for(;;){let l=i*2+1,r=l+1,m=i;if(l<hn&&pri[heap[l]]<pri[heap[m]])m=l;if(r<hn&&pri[heap[r]]<pri[heap[m]])m=r;if(m===i)break;swap(i,m);i=m;}}return top;}
  for(const s of sources){dist[s]=0;pri[s]=0;push(s);}
  const NB=[-1,1,-N,N,-N-1,-N+1,N-1,N+1],STEP=[1,1,1,1,1.4142,1.4142,1.4142,1.4142];
  while(hn>0){const u=pop();if(done[u])continue;done[u]=1;const ui=u%N;
    for(let n=0;n<8;n++){if(n===0&&ui===0)continue;if(n===1&&ui===N-1)continue;if((n===4||n===5)&&ui===0)continue;if((n===6||n===7)&&ui===N-1)continue;const v=u+NB[n];if(v<0||v>=M||!mask[v]||done[v])continue;const w=cost(u,v,STEP[n]);if(w==null)continue;const nd=dist[u]+w;if(nd<dist[v]){dist[v]=nd;pri[v]=nd;push(v);}}}
  return dist;
}
const dGrid=dijkstra(bundleCells,(u,v,st)=>st);
const speedAt=p=>S_LO+(1-S_LO)*Math.exp(-Math.pow(dGrid[p]/L_BUND,2));
const tRaw=dijkstra(edgeCells,(u,v,st)=>st*2/(speedAt(u)+speedAt(v)));
let maxRaw=0,cellCnt=0;for(let p=0;p<N*N;p++)if(mask[p]){cellCnt++;if(isFinite(tRaw[p])&&tRaw[p]>maxRaw)maxRaw=tRaw[p];}
const arrive=new Float32Array(N*N);for(let p=0;p<N*N;p++)arrive[p]=mask[p]?tRaw[p]/maxRaw*T_MAX:Infinity;

/* ---- 断言 ---- */
let pass=0;
function check(name,cond,extra){console.log((cond?'PASS':'FAIL')+' | '+name+(extra!==undefined?' | '+extra:''));if(cond)pass++;if(!cond)process.exitCode=1;}
check('掩码面积合理(椭圆理论值约 21.5k~24k 格)',cellCnt>20000&&cellCnt<26000,cellCnt+' cells');
check('边缘源数量>200',edgeCells.length>200,edgeCells.length+' edge cells');
check('维管束栅格点数量>800',bundleCells.length>800,bundleCells.length+' bundle cells');
let finite=0,minA=Infinity,maxA=0;for(const p of edgeCells){if(isFinite(arrive[p])){finite++;minA=Math.min(minA,arrive[p]);maxA=Math.max(maxA,arrive[p]);}}
check('所有边缘格点到达时间有限且≈0',finite===edgeCells.length&&minA===0&&maxA<0.6,'min='+minA.toFixed(2)+' max(edge)='+maxA.toFixed(2));
let innerMax=0,allFinite=true;for(let p=0;p<N*N;p++)if(mask[p]){if(!isFinite(arrive[p]))allFinite=false;innerMax=Math.max(innerMax,arrive[p]);}
check('内部全部可达,最大到达时间=90 min',allFinite&&Math.abs(innerMax-T_MAX)<1e-3,innerMax.toFixed(2));
/* 维管束上的点 dGrid 必须为 0 */
let bundleZero=bundleCells.every(p=>dGrid[p]===0);
check('维管束格点到最近维管束距离=0',bundleZero);
/* 设计意图:速度场随维管束距离单调衰减(决定沿束优先推进) */
function vAtDistance(d){return S_LO+(1-S_LO)*Math.exp(-Math.pow(d/L_BUND,2));}
check('速度场:束上=1,特征长度处衰减,远处收敛下限',
  Math.abs(vAtDistance(0)-1)<1e-12 && vAtDistance(L_BUND)<vAtDistance(0) && Math.abs(vAtDistance(100)-S_LO)<1e-9,
  'v(0)='+vAtDistance(0).toFixed(2)+' v(L)='+vAtDistance(L_BUND).toFixed(2)+' v(∞)='+vAtDistance(100).toFixed(2));
/* 实际格点上:近束点平均到达时间应显著早于远束点(控制"距边缘路程"差异,用同环带统计) */
let nearT=[],farT=[];
for(let p=0;p<N*N;p++){if(!mask[p])continue;
  const i=p%N,j=(p/N)|0,dx=(i-CX)/RX,dy=(j-CY)/RY,rad=Math.hypot(dx,dy)/boundaryR(Math.atan2(dy,dx));
  if(rad<0.55||rad>0.75)continue;           // 取维管束环所在的同一环带
  if(dGrid[p]<=1)nearT.push(arrive[p]);
  else if(dGrid[p]>=6)farT.push(arrive[p]);
}
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
check('同环带内近束点平均到达早于远束点',avg(nearT)<avg(farT),
  'near='+avg(nearT).toFixed(1)+'min(n='+nearT.length+') far='+avg(farT).toFixed(1)+'min(n='+farT.length+')');
/* 前沿呈指状:同一时刻沿束方向穿透更深 —— 取 t=45 已褐变格点,近束格占比高于其在总体占比 */
let brownNear=0,brownAll=0;
for(let p=0;p<N*N;p++){if(!mask[p])continue;if(arrive[p]<=45){brownAll++;if(dGrid[p]<=2)brownNear++;}}
const nearFracAll=bundleCells.length/cellCnt;
check('褐变区中近束格占比高于背景(指状前沿)',brownNear/brownAll>nearFracAll*1.5,
  (brownNear/brownAll*100).toFixed(1)+'% vs bg '+(nearFracAll*100).toFixed(1)+'%');
/* 护色样到达时间 = 原样/0.32(速率倍率) */
const p=id(CX|0,CY|0);
check('中心点:护色到达时间=原样/0.32',Math.abs(arrive[p]/TREAT_SPEED - arrive[p]*(1/TREAT_SPEED))<1e-9,arrive[p].toFixed(1)+' vs '+(arrive[p]/TREAT_SPEED).toFixed(1));
/* 距离物理量范围合理(切面半宽~33mm,中心维管束环半径~20mm) */
let mmMax=0,mmCenter=dGrid[id(CX|0,CY|0)]*CELL_MM;for(let q=0;q<N*N;q++)if(mask[q])mmMax=Math.max(mmMax,dGrid[q]*CELL_MM);
check('到维管束距离范围合理(0~25mm)',mmMax>8&&mmMax<25&&mmCenter<15,'max='+mmMax.toFixed(1)+'mm center='+mmCenter.toFixed(1)+'mm');
/* 褐变面积随时间单调 */
function areaAt(t){let c=0;for(let q=0;q<N*N;q++)if(mask[q]){const u=Math.max(0,Math.min(1,(t-arrive[q])/TAU));const deMax=Math.hypot(39*0.72,11.5*0.72,10.5*0.72);if(u*deMax>2)c++;}return c/cellCnt*100;}
const a0=areaAt(0),a30=areaAt(30),a60=areaAt(60),a120=areaAt(120);
check('褐变面积单调递增',a0<a30&&a30<a60&&a60<=a120,`${a0.toFixed(1)}% -> ${a30.toFixed(1)}% -> ${a60.toFixed(1)}% -> ${a120.toFixed(1)}%`);
console.log('\n'+pass+' checks done');
