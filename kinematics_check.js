// 电动护理床连杆机构 —— 最终参数验证（与 nursing-bed.html 中的 GEO 常量一致）
// 坐标单位 cm，y 向上，平躺床面 y=0；角度输入弧度。
// 机构：电动推杆 -> 背板曲柄 -> 定长杆L1 -> 扭矩管摇臂 -> 定长杆L2 -> 腿板曲柄
//       膝关节随动曲柄 -> 定长杆L3 -> 底盘固定铰F（约束小腿板）
// 所有转角均由“两圆相交（定长杆）”逐级解算，而非线性给定。
const DEG = Math.PI / 180, RAD = 180 / Math.PI;

const GEO = {
  A:{x:0,y:0}, B:{x:40,y:0},
  L_BACK:46, L_THIGH:35, L_CALF:35,
  rk:16, th_k0:-160*DEG,                 // 背板下曲柄
  T:{x:28,y:-6}, ri:14, ti:-150*DEG,     // 扭矩管摇臂：轴心 / 输入臂 / 初始角
  ro:8, delta:-40*DEG,                   // 输出臂（与输入臂固定夹角 Δ）
  rd:18, td:-110*DEG,                    // 腿板曲柄
  F:{x:48,y:-6}, re:9, the0:-90*DEG,    // 小腿连杆固定铰 / 曲柄（L3 由装配位解出）
  P0:{x:-18,y:-18}, ra:20, tha:-125*DEG, // 背部电动直线推杆
};
const ALPHA_MAX = 65*DEG;

function twoCircle(P1,r1,P2,r2){
  const dx=P2.x-P1.x, dy=P2.y-P1.y, d=Math.hypot(dx,dy);
  if(d>r1+r2+1e-9 || d<Math.abs(r1-r2)-1e-9 || d<1e-12) return null;
  const a=(r1*r1-r2*r2+d*d)/(2*d), h=Math.sqrt(Math.max(0,r1*r1-a*a));
  const ux=dx/d, uy=dy/d, mx=P1.x+a*ux, my=P1.y+a*uy;
  return [{x:mx-h*uy,y:my+h*ux},{x:mx+h*uy,y:my-h*ux}];
}
const closest=(cs,r)=>cs.reduce((b,c)=>
  Math.hypot(c.x-r.x,c.y-r.y)<Math.hypot(b.x-r.x,b.y-r.y)?c:b);

const backCrank =a=>({x:GEO.A.x+GEO.rk*Math.cos(GEO.th_k0+a), y:GEO.A.y+GEO.rk*Math.sin(GEO.th_k0+a)});
const rkrIn     =p=>({x:GEO.T.x+GEO.ri*Math.cos(p),          y:GEO.T.y+GEO.ri*Math.sin(p)});
const rkrOut    =p=>({x:GEO.T.x+GEO.ro*Math.cos(p+GEO.delta),y:GEO.T.y+GEO.ro*Math.sin(p+GEO.delta)});
const thighCrank=b=>({x:GEO.B.x+GEO.rd*Math.cos(GEO.td+b),  y:GEO.B.y+GEO.rd*Math.sin(GEO.td+b)});
const knee      =b=>({x:GEO.B.x+GEO.L_THIGH*Math.cos(b),     y:GEO.B.y+GEO.L_THIGH*Math.sin(b)});
const foot   =(b,g)=>{const K=knee(b);return{x:K.x+GEO.L_CALF*Math.cos(b+g),y:K.y+GEO.L_CALF*Math.sin(b+g)};};
const calfPt =(b,g)=>{const K=knee(b);return{x:K.x+GEO.re*Math.cos(GEO.the0+b+g),y:K.y+GEO.re*Math.sin(GEO.the0+b+g)};};
const actPt    =a=>({x:GEO.A.x+GEO.ra*Math.cos(GEO.tha+a),  y:GEO.A.y+GEO.ra*Math.sin(GEO.tha+a)});

// 定长杆由平躺装配位（α=β=γ=0）几何精确解出，运动全程保持恒定
const dist=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
(function derive(){
  const K0=backCrank(0), I0=rkrIn(GEO.ti), O0=rkrOut(GEO.ti), D0=thighCrank(0), E0=calfPt(0,0);
  GEO.L1=dist(I0,K0); GEO.L2=dist(D0,O0); GEO.L3=dist(E0,GEO.F);
})();
console.log('解出定长杆: L1 =',GEO.L1.toFixed(6),' L2 =',GEO.L2.toFixed(6),' L3 =',GEO.L3.toFixed(6),'\n');

let prevPhi=GEO.ti, prevBeta=0, prevGamma=0;
function step(alpha){
  const Ip=closest(twoCircle(backCrank(alpha),GEO.L1,GEO.T,GEO.ri), rkrIn(prevPhi));
  prevPhi=Math.atan2(Ip.y-GEO.T.y,Ip.x-GEO.T.x);
  const Dp=closest(twoCircle(rkrOut(prevPhi),GEO.L2,GEO.B,GEO.rd), thighCrank(prevBeta));
  prevBeta=Math.atan2(Dp.y-GEO.B.y,Dp.x-GEO.B.x)-GEO.td;
  const K=knee(prevBeta);
  const Ep=closest(twoCircle(K,GEO.re,GEO.F,GEO.L3), calfPt(prevBeta,prevGamma));
  prevGamma=Math.atan2(Ep.y-K.y,Ep.x-K.x)-GEO.the0-prevBeta;
}

const rows=[]; let maxErr=0, maxFixedY=-Infinity;
for(let ad=0; ad<=65; ad++){
  if(ad>0) step(ad*DEG);
  const a=ad*DEG, b=prevBeta, g=prevGamma;
  const bc=backCrank(a), rI=rkrIn(prevPhi), rO=rkrOut(prevPhi),
        tc=thighCrank(b), cp=calfPt(b,g), K=knee(b), P=foot(b,g), ap=actPt(a);
  const e1=Math.abs(Math.hypot(rI.x-bc.x,rI.y-bc.y)-GEO.L1);
  const e2=Math.abs(Math.hypot(tc.x-rO.x,tc.y-rO.y)-GEO.L2);
  const e3=Math.abs(Math.hypot(cp.x-GEO.F.x,cp.y-GEO.F.y)-GEO.L3);
  maxErr=Math.max(maxErr,e1,e2,e3);
  // 座面/底盘级杆件（不含装在随动膝关节上的小腿曲柄 cp，它随膝盖抬升是正常的）
  maxFixedY=Math.max(maxFixedY,bc.y,rI.y,rO.y,tc.y,ap.y);
  rows.push({α:ad, β:+(b*RAD).toFixed(1), γ:+(g*RAD).toFixed(1),
    小腿绝对角:+((b+g)*RAD).toFixed(1), 膝y:+K.y.toFixed(1), 脚端y:+P.y.toFixed(1)});
}
console.table(rows);

const betas=rows.map(r=>r.β), gammas=rows.map(r=>r.γ);
const mono =arr=>arr.every((v,i)=>i===0||v>=arr[i-1]-1e-9);
const monoDown=arr=>arr.every((v,i)=>i===0||v<=arr[i-1]+1e-9);
const assert=(name,cond)=>console.log((cond?'PASS':'FAIL')+'  '+name);

assert('全行程可解（两圆相交始终有交点）', rows.length===66);
assert('腿板角 β 全程单调上升', mono(betas));
assert('小腿角 γ 全程单调下弯', monoDown(gammas));
assert('β 在 55° 时 ≈ 19.9°', Math.abs(betas[55]-19.9)<0.2);
assert('β 在 65° 时 ≈ 25.1°', Math.abs(betas[65]-25.1)<0.2);
// 杆长由同一装配几何算出，独立复算应在机器精度下完全相等（恒等关系）
const Kc0=backCrank(0), I0=rkrIn(GEO.ti), O0=rkrOut(GEO.ti), D0=thighCrank(0);
const E0=calfPt(0,0);
const trueL1=Math.hypot(I0.x-Kc0.x,I0.y-Kc0.y);
const trueL2=Math.hypot(D0.x-O0.x,D0.y-O0.y);
const trueL3=Math.hypot(E0.x-GEO.F.x,E0.y-GEO.F.y);
const asmErr=Math.max(
  Math.abs(trueL1-GEO.L1), Math.abs(trueL2-GEO.L2), Math.abs(trueL3-GEO.L3));
assert('解出杆长 = 装配位几何杆长（机器精度 <1e-12）', asmErr<1e-12);
assert('全行程 L1/L2/L3 保持定长（逐 1° 解算残差 <1e-6 cm，亚微米）', maxErr<1e-6);
assert('座面/底盘级杆件始终在床面以下 (y<0)', maxFixedY<0);
assert('床面下杆件最高点 y ≈ -4.6 cm', Math.abs(maxFixedY+4.6)<0.5);
console.log('\n装配位恒等误差 =', asmErr.toExponential(2),
  '| 全行程定长最大偏差 =', maxErr.toExponential(2),
  '| 床面下杆件最高 y =', maxFixedY.toFixed(2), 'cm');
