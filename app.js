/* ============================================================
 * 食品封罐机内部机构演示 —— PixiJS 7 + pixi-viewport
 * 单位：mm（世界坐标 1 单位 = 1 mm）
 * 传动链：手柄齿轮 z1=18 → 主轴齿轮 z2=14 → 双轨凸轮
 *         → 摆杆（直角杠杆）→ 一号 / 二号卷封轮
 * ============================================================ */

/* ---------------- 基础常量 ---------------- */
const C = { x: 0, y: -170 };                 // 主轴 / 凸轮中心
const K = { x: 0, y: 240 };                  // 罐体中心（罐口）
const CAN_R = 95;                            // 罐口半径
const ROLL_R = 13;                           // 卷封轮半径
const CONTACT_R = CAN_R + ROLL_R;            // 接触时轮心到罐心距离 = 108
const REST_GAP = 13;                         // 静止罐口间隙 mm
const F0 = 150;                              // 弹簧预紧力 N
const SPRING_K = 25;                         // 弹簧刚度 N/mm

const GEAR = {
  z0: 18, z1: 14, pitch: 7,                  // z0 手柄轮 / z1 主轴轮
  get r0() { return this.z0 * this.pitch / 2; },  // 63
  get r1() { return this.z1 * this.pitch / 2; },  // 49
};
const HANDLE_C = { x: -(GEAR.r0 + GEAR.r1), y: C.y };  // 手柄齿轮中心（外啮合相切）
const RATIO = GEAR.z0 / GEAR.z1;             // i = 18/14

/* 两条凸轮轨道：峰值世界角在 init 时按从动件方向自动标定
 * 紧凑直角摆杆几何下，升程 ~9-10mm（真实封罐凸轮量级）即可闭合 13mm 静止间隙 */
const TRACKS = [
  { name: '一轮外轨', r0: 62, H: 9.21, halfWidth: 20, rise: 10, color: 0xd9a456, peak: 0 },
  { name: '二轮内轨', r0: 40, H: 10.02, halfWidth: 20, rise: 10, color: 0xb9823c, peak: 0 },
];
const PIVOTS = [{ x: 210, y: -60 }, { x: -210, y: -60 }];  // 右：一轮摆杆；左：二轮摆杆
const TAU = 40;        // 从动件静止接触点相对 C→P 的偏置角 °（避开共线死点）
const ETA0 = 12;       // 卷封轮臂静止时相对 P→K 的偏置角 °（升程时扫过对齐位置）

const DEG = Math.PI / 180;
const norm360 = a => ((a % 360) + 360) % 360;
const angDiff = (a, b) => { let d = norm360(a - b); return d > 180 ? d - 360 : d; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = a => ({ x: Math.cos(a * DEG), y: Math.sin(a * DEG) });
const smooth = t => t * t * (3 - 2 * t);

/* ---------------- PIXI 初始化 ---------------- */
const canvas = document.getElementById('stage');
const app = new PIXI.Application({
  view: canvas,
  resizeTo: window,
  antialias: true,
  backgroundColor: 0x11161d,
  resolution: window.devicePixelRatio || 1,
  autoDensity: true,
});

const viewport = new PIXI.Viewport({
  screenWidth: window.innerWidth,
  screenHeight: window.innerHeight,
  events: app.renderer.events,
});
viewport
  .drag()
  .wheel({ percent: 0.18, center: viewport.center })
  .pinch()
  .clampZoom({ minScale: 0.3, maxScale: 4 });   // 不限平移边界，保证外壳可精确居中
app.stage.addChild(viewport);

/* ---------------- 程序化材质贴图 ---------------- */
function makeTexture(draw, size = 64) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  draw(cv.getContext('2d'), size);
  const tex = PIXI.Texture.from(cv);
  tex.wrapMode = PIXI.WRAP_MODES.REPEAT;
  return tex;
}
const texGear = makeTexture((g, s) => {           // 蓝灰锻钢：竖向拉丝
  g.fillStyle = '#7d93ad'; g.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x += 4) {
    g.strokeStyle = x % 8 === 0 ? 'rgba(255,255,255,.14)' : 'rgba(20,32,48,.25)';
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke();
  }
});
const texCam = makeTexture((g, s) => {            // 锡青铜：斜向铜纹
  g.fillStyle = '#c08a42'; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(90,55,15,.35)'; g.lineWidth = 2;
  for (let i = -s; i < s * 2; i += 8) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke();
  }
  g.strokeStyle = 'rgba(255,225,170,.18)';
  for (let i = -s; i < s * 2; i += 8) {
    g.beginPath(); g.moveTo(i + 4, 0); g.lineTo(i + s + 4, s); g.stroke();
  }
});
const texLever = makeTexture((g, s) => {          // 铸铁：细颗粒灰
  g.fillStyle = '#7b838c'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 180; i++) {
    g.fillStyle = `rgba(${i % 2 ? '40,44,50' : '200,205,212'},.12)`;
    g.fillRect(Math.random() * s, Math.random() * s, 1.5, 1.5);
  }
});
const texCan = makeTexture((g, s) => {            // 马口铁：亮色斜纹
  g.fillStyle = '#c9d0d9'; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2;
  for (let i = -s; i < s * 2; i += 10) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke();
  }
});
/* 旧式 v7 API：开始纹理填充，绘制形状后需显式 endFill() */
function fillTex(g, tex, cx, cy, scale = 1) {
  const matrix = new PIXI.Matrix();
  matrix.translate(cx, cy); matrix.scale(scale, scale);
  g.beginTextureFill({ texture: tex, matrix });
}

/* ---------------- 图层 ---------------- */
const L = {};
['grid', 'frame', 'gear', 'camBase', 'camRot', 'can', 'lever', 'trace', 'label', 'door'].forEach(n => {
  L[n] = new PIXI.Container();
  viewport.addChild(L[n]);
});

/* ---------------- 网格与机架 ---------------- */
(function drawGrid() {
  const g = new PIXI.Graphics();
  for (let x = -800; x <= 800; x += 50) {
    const major = x % 200 === 0;
    g.lineStyle(major ? 1.2 : 0.6, major ? 0x2a3a50 : 0x1d2836, 1);
    g.moveTo(x, -600).lineTo(x, 700);
  }
  for (let y = -600; y <= 700; y += 50) {
    const major = y % 200 === 0;
    g.lineStyle(major ? 1.2 : 0.6, major ? 0x2a3a50 : 0x1d2836, 1);
    g.moveTo(-800, y).lineTo(800, y);
  }
  L.grid.addChild(g);
})();

const SHELL = { x0: -470, y0: -370, x1: 470, y1: 430 };
(function drawFrame() {
  const g = new PIXI.Graphics();
  const w = SHELL.x1 - SHELL.x0, h = SHELL.y1 - SHELL.y0;
  // 底座
  g.lineStyle(3, 0x3a4c66, 1);
  g.beginFill(0x1a2330, 0.85).drawRect(SHELL.x0, SHELL.y0, w, h).endFill();
  // 外壳门架（四周边框）
  g.lineStyle(10, 0x55677e, 0.9).drawRect(SHELL.x0, SHELL.y0, w, h);
  // 四角立柱
  g.lineStyle(2, 0x7789a0, 1);
  for (const [px, py] of [[SHELL.x0, SHELL.y0], [SHELL.x1, SHELL.y0], [SHELL.x0, SHELL.y1], [SHELL.x1, SHELL.y1]]) {
    g.beginFill(0x39475c, 1).drawCircle(px, py, 12).endFill();
  }
  L.frame.addChild(g);
})();

/* ---------------- 文字标签 ---------------- */
function worldText(str, x, y, size = 15, color = 0xbfd0e4, anchor = 0.5) {
  const t = new PIXI.Text(str, {
    fontFamily: '"Microsoft YaHei","PingFang SC",sans-serif',
    fontSize: size, fill: color, fontWeight: '600',
    stroke: 0x0c1118, strokeThickness: 3,
  });
  t.anchor.set(anchor, anchor);
  t.position.set(x, y);
  L.label.addChild(t);
  return t;
}
worldText('手柄齿轮 z₁=18', HANDLE_C.x - 6, HANDLE_C.y - 150, 14);
worldText('主轴齿轮 z₂=14', C.x + 130, C.y - 120, 14);
worldText('双轨凸轮（青铜）', C.x, C.y - 105, 14, 0xe8c07a);
worldText('罐体 / 罐口', K.x, K.y + CAN_R + 26, 14);
// 两轮对置：一轮由右侧摆杆经直角杠杆驱动、落在罐口左侧；二轮反之
worldText('① 一号卷封轮（初封）', -150, 150, 14, 0x9fd0ff);
worldText('② 二号卷封轮（复压）', 150, 150, 14, 0xffd29a);
worldText('右摆杆 → 一轮', 250, -10, 12, 0x7d8ea3);
worldText('左摆杆 → 二轮', -250, -10, 12, 0x7d8ea3);

/* ---------------- 齿轮（每帧重绘以表现转动） ---------------- */
function drawGear(g, cx, cy, r, teeth, rot, tex) {
  const root = r * 0.92, tip = r * 1.06;
  const pts = [cx + tip, cy];
  for (let i = 0; i < teeth; i++) {
    const a0 = rot + (i / teeth) * Math.PI * 2;
    const a1 = rot + ((i + 0.28) / teeth) * Math.PI * 2;
    const a2 = rot + ((i + 0.5) / teeth) * Math.PI * 2;
    const a3 = rot + ((i + 0.78) / teeth) * Math.PI * 2;
    const pt = (a, rr) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
    pts.push(...pt(a0, tip), ...pt(a1, tip), ...pt(a1, root),
      ...pt(a2, root), ...pt(a2, tip), ...pt(a3, tip),
      ...pt(a3, root), ...pt(((i + 1) / teeth) * Math.PI * 2 + rot, root));
  }
  g.lineStyle(2, 0x2c3d52, 1);
  fillTex(g, tex, cx, cy);
  g.drawPolygon(pts);
  g.endFill();
  // 轮辐
  g.lineStyle(5, 0x44546a, 1);
  for (let i = 0; i < 4; i++) {
    const a = rot + i * Math.PI / 2;
    g.moveTo(cx + Math.cos(a) * r * 0.18, cy + Math.sin(a) * r * 0.18)
      .lineTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
  }
  g.lineStyle(2, 0x22303f, 1).beginFill(0x61778f, 1).drawCircle(cx, cy, r * 0.32).endFill();
  g.lineStyle(2.5, 0x1c2733, 1).beginFill(0x8ea3bc, 1).drawCircle(cx, cy, r * 0.14).endFill();
  // 节圆参考线
  g.lineStyle(1, 0xa9c2dd, 0.35).drawCircle(cx, cy, r);
}

const gearG0 = new PIXI.Graphics();
const gearG1 = new PIXI.Graphics();
L.gear.addChild(gearG0, gearG1);

/* 手柄（随齿轮 0 转动） */
const handleG = new PIXI.Graphics();
L.gear.addChild(handleG);
function drawHandle(psiDeg) {
  handleG.clear();
  const a = psiDeg * DEG;
  const tip = { x: HANDLE_C.x + 78 * Math.cos(a), y: HANDLE_C.y + 78 * Math.sin(a) };
  handleG.lineStyle(9, 0x8a5a2e, 1);
  handleG.moveTo(HANDLE_C.x, HANDLE_C.y).lineTo(tip.x, tip.y);
  handleG.lineStyle(2, 0x2a1c10, 1).beginFill(0xd98a3c, 1).drawCircle(tip.x, tip.y, 17).endFill();
  handleG.beginFill(0xf0b066, 1).drawCircle(tip.x - 4, tip.y - 4, 6).endFill();
}

/* ---------------- 双轨凸轮 ---------------- */
(function drawCamBase() {
  const g = new PIXI.Graphics();
  // 外轨基环（40~62 环形）
  g.lineStyle(2.5, 0x6e4d1e, 1);
  fillTex(g, texCam, C.x, C.y);
  g.drawCircle(C.x, C.y, TRACKS[0].r0);
  g.endFill();
  // 内轨基盘（0~40，深一档铜色区分两条轨道）
  g.lineStyle(2, 0x5e4018, 1).beginFill(0x9c6c31, 1).drawCircle(C.x, C.y, TRACKS[1].r0).endFill();
  // 中心轴孔
  g.lineStyle(2, 0x1c2733, 1).beginFill(0x334256, 1).drawCircle(C.x, C.y, 12).endFill();
  // 轨道分界线
  g.lineStyle(1.5, 0x6e4d1e, 0.8).drawCircle(C.x, C.y, TRACKS[1].r0);
  L.camBase.addChild(g);
})();

/* 凸轮升程轮廓（梯形运动规律，smoothstep 过渡） */
function camLift(track, worldDeg) {
  const d = Math.abs(angDiff(worldDeg, track.peak));
  if (d <= track.halfWidth - track.rise) return track.H;             // 远休止
  if (d >= track.halfWidth) return 0;                                 // 近休止
  const t = (track.halfWidth - d) / track.rise;                       // 升程段 0..1
  return track.H * smooth(t);
}

/* 凸轮轮廓块绘制在可旋转容器内（局部角 = 世界角 − θ） */
const camLobeG = new PIXI.Graphics();
L.camRot.addChild(camLobeG);
function drawCamLobes() {
  camLobeG.clear();
  TRACKS.forEach((tr, i) => {
    const pts = [];
    for (let a = tr.peak - tr.halfWidth; a <= tr.peak + tr.halfWidth; a += 2) {
      const r = tr.r0 + camLift(tr, a);
      pts.push(C.x + r * Math.cos(a * DEG), C.y + r * Math.sin(a * DEG));
    }
    for (let a = tr.peak + tr.halfWidth; a >= tr.peak - tr.halfWidth; a -= 2) {
      pts.push(C.x + tr.r0 * Math.cos(a * DEG), C.y + tr.r0 * Math.sin(a * DEG));
    }
    camLobeG.lineStyle(2, i === 0 ? 0x7a5520 : 0x5e4018, 1);
    camLobeG.beginFill(i === 0 ? 0xe0ac60 : 0xc98f48, 0.95);
    camLobeG.drawPolygon(pts);
    camLobeG.endFill();
    // 峰值标记刻线
    camLobeG.lineStyle(2, 0xffe9c2, 1);
    camLobeG.moveTo(C.x + tr.r0 * Math.cos(tr.peak * DEG), C.y + tr.r0 * Math.sin(tr.peak * DEG))
      .lineTo(C.x + (tr.r0 + tr.H + 6) * Math.cos(tr.peak * DEG),
              C.y + (tr.r0 + tr.H + 6) * Math.sin(tr.peak * DEG));
  });
}

/* ---------------- 摆杆机构解算（非共线直角杠杆） ----------------
 * 静止接触点 T0 在基圆上、相对 C→P 偏置 TAU；轮臂相对 P→K 偏置 ETA0。
 * 升程时从动臂绕 P 摆过，轮臂同步扫向 P→K 对齐位置，把卷封轮推向罐口。 */
const levers = PIVOTS.map((P, i) => {
  const track = TRACKS[i];
  const mirror = i === 0 ? 1 : -1;
  const D = dist(P, C);
  const angCP = Math.atan2(P.y - C.y, P.x - C.x) / DEG;   // C→P
  const angPC = Math.atan2(C.y - P.y, C.x - P.x) / DEG;   // P→C
  const angPK = Math.atan2(K.y - P.y, K.x - P.x) / DEG;   // P→K
  // 静止接触点 T0
  const gamma = angCP + mirror * TAU;
  const T0 = { x: C.x + track.r0 * Math.cos(gamma * DEG), y: C.y + track.r0 * Math.sin(gamma * DEG) };
  const Lf = dist(P, T0);                                  // 从动臂长
  const uf0 = Math.atan2(T0.y - P.y, T0.x - P.x) / DEG;
  const phi0 = Math.acos(clamp((D * D + Lf * Lf - track.r0 * track.r0) / (2 * D * Lf), -1, 1)) / DEG;
  // 偏转方向：与静止接触点所在的一侧一致
  const s = Math.abs(angDiff(uf0, angPC + phi0)) < Math.abs(angDiff(uf0, angPC - phi0)) ? 1 : -1;
  // 轮臂长：由静止间隙反求 |Q0K| = CONTACT_R + REST_GAP
  const v0 = angPK - s * ETA0;
  const beta = v0 - s * phi0;
  const PK = dist(P, K);
  const target = CONTACT_R + REST_GAP;
  const Lr = PK * Math.cos(ETA0 * DEG) +
    Math.sqrt(target * target - PK * PK * Math.sin(ETA0 * DEG) ** 2);
  return {
    i, P, track, D, Lf, Lr, angPC, angPK, phi0, s, beta,
    u0ang: angPC, out: null,
  };
});

/* 每帧解算：余弦定理求摆杆角 → 轮心实际位置 → 间隙 / 过盈 / 压合力 */
function solveLever(lv, h) {
  const r = lv.track.r0 + h;
  const phi = Math.acos(clamp((lv.D * lv.D + lv.Lf * lv.Lf - r * r) / (2 * lv.D * lv.Lf), -1, 1)) / DEG;
  const ufAng = lv.angPC + lv.s * phi;                    // 从动臂当前方向
  const T = {                                                                     // 凸轮接触点（从动件端头）
    x: lv.P.x + lv.Lf * Math.cos(ufAng * DEG),
    y: lv.P.y + lv.Lf * Math.sin(ufAng * DEG),
  };
  const rollAng = lv.beta + lv.s * phi;
  const Qfree = {
    x: lv.P.x + lv.Lr * Math.cos(rollAng * DEG),
    y: lv.P.y + lv.Lr * Math.sin(rollAng * DEG),
  };
  const gFree = dist(Qfree, K) - CONTACT_R;          // 自由几何间隙，<0 表示理论过盈
  let Q, gap, delta = 0, contact = false;
  if (gFree > 0) {
    Q = Qfree; gap = gFree;
  } else {
    // 罐体刚性约束：轮心停在罐口表面，过盈量转化为弹簧压缩
    contact = true;
    const u = unit(Math.atan2(Qfree.y - K.y, Qfree.x - K.x) / DEG);
    Q = { x: K.x + CONTACT_R * u.x, y: K.y + CONTACT_R * u.y };
    gap = 0; delta = -gFree;
  }
  const force = contact ? F0 + SPRING_K * delta : 0;
  const bearing = Math.atan2(Q.y - K.y, Q.x - K.x);
  const contactPt = {
    x: K.x + CAN_R * Math.cos(bearing),
    y: K.y + CAN_R * Math.sin(bearing),
  };
  return { h, r, phi, T, Q, Qfree, gap, delta, contact, force, contactPt, rollAng, ufAng };
}

/* ---------------- 罐体 ---------------- */
const canG = new PIXI.Graphics();
L.can.addChild(canG);
(function drawCanStatic() {
  canG.lineStyle(2.5, 0x6d7680, 1);
  fillTex(canG, texCan, K.x, K.y);
  canG.drawCircle(K.x, K.y, CAN_R);
  canG.endFill();
  canG.lineStyle(2, 0x8a949f, 1).beginFill(0xb6bfc9, 1).drawCircle(K.x, K.y, CAN_R - 12).endFill();
  // 罐口翻边
  canG.lineStyle(4, 0xe3e8ee, 1).drawCircle(K.x, K.y, CAN_R);
  canG.lineStyle(1.5, 0x7c8590, 0.7).drawCircle(K.x, K.y, CAN_R - 12);
})();
const canSpinG = new PIXI.Graphics();   // 罐身旋转标记
L.can.addChild(canSpinG);
function drawCanSpin(theta) {
  canSpinG.clear();
  canSpinG.lineStyle(3, 0x7f8a96, 0.9);
  for (let k = 0; k < 3; k++) {
    const a = (theta * 0.4 + k * 120) * DEG;
    canSpinG.moveTo(K.x + 30 * Math.cos(a), K.y + 30 * Math.sin(a))
      .lineTo(K.x + 78 * Math.cos(a), K.y + 78 * Math.sin(a));
  }
}

/* ---------------- 摆杆 / 卷封轮 动态图层 ---------------- */
const leverG = new PIXI.Graphics();
const rollG = new PIXI.Graphics();
const hitG = [new PIXI.Graphics(), new PIXI.Graphics()];
L.lever.addChild(leverG, rollG, hitG[0], hitG[1]);

function drawLever(lv, o) {
  // 从动臂 P→T
  leverG.lineStyle(13, 0x565d65, 1);
  leverG.moveTo(lv.P.x, lv.P.y).lineTo(o.T.x, o.T.y);
  // 卷封轮臂 P→Q
  leverG.lineStyle(15, 0x6a727b, 1);
  leverG.moveTo(lv.P.x, lv.P.y).lineTo(o.Q.x, o.Q.y);
  // 材质描边高光
  leverG.lineStyle(3, 0x9aa3ad, 0.6);
  leverG.moveTo(lv.P.x, lv.P.y).lineTo(o.Q.x, o.Q.y);
  // 铰支座
  leverG.lineStyle(2.5, 0x222a33, 1).beginFill(0x8b949e, 1).drawCircle(lv.P.x, lv.P.y, 15).endFill();
  leverG.lineStyle(1.5, 0xcdd5de, 1).drawCircle(lv.P.x, lv.P.y, 6);
  // 从动件端头
  leverG.lineStyle(1.5, 0x3a2c14, 1).beginFill(0xc99a55, 1).drawCircle(o.T.x, o.T.y, 8).endFill();
}

function drawRoll(lv, o, selected) {
  const accent = lv.i === 0 ? 0x6fb6ff : 0xffb877;
  let ringColor = 0x4cc38a;
  if (o.contact) ringColor = 0xe0604f;
  else if (o.gap < 4) ringColor = 0xe0a345;
  // 轮体（工具钢）
  rollG.lineStyle(2, 0x333b44, 1).beginFill(0xaab3bd, 1).drawCircle(o.Q.x, o.Q.y, ROLL_R).endFill();
  rollG.lineStyle(1.4, 0x5c656f, 1).drawCircle(o.Q.x, o.Q.y, ROLL_R - 4);
  rollG.beginFill(0x77808a, 1).drawCircle(o.Q.x, o.Q.y, 4.5).endFill();
  // 状态环
  rollG.lineStyle(o.contact ? 3.5 : 2, ringColor, o.contact ? 1 : 0.75)
    .drawCircle(o.Q.x, o.Q.y, ROLL_R + 4);
  // 选中高亮
  if (selected) {
    rollG.lineStyle(2.5, accent, 0.9 + 0.1 * Math.sin(performance.now() / 180))
      .drawCircle(o.Q.x, o.Q.y, ROLL_R + 10);
  }
  // 编号
  const num = new PIXI.Text(lv.i === 0 ? '①' : '②', {
    fontFamily: 'sans-serif', fontSize: 15, fill: 0x1d2733, fontWeight: '700',
  });
  num.anchor.set(0.5);
  num.position.set(o.Q.x, o.Q.y - ROLL_R - 14);
  rollG.addChild(num);
  // 压合时画过盈 / 弹簧压缩箭头
  if (o.contact) {
    const a = Math.atan2(o.Q.y - K.y, o.Q.x - K.x);
    const qIdeal = { x: K.x + (CONTACT_R + o.delta) * Math.cos(a), y: K.y + (CONTACT_R + o.delta) * Math.sin(a) };
    rollG.lineStyle(2, 0xe0604f, 0.9);
    rollG.moveTo(qIdeal.x, qIdeal.y).lineTo(o.Q.x, o.Q.y);
    const ah = 5;
    rollG.lineStyle(1.5, 0xff9a8c, 1);
    rollG.moveTo(o.Q.x, o.Q.y)
      .lineTo(o.Q.x + ah * Math.cos(a + 2.5), o.Q.y + ah * Math.sin(a + 2.5))
      .moveTo(o.Q.x, o.Q.y)
      .lineTo(o.Q.x + ah * Math.cos(a - 2.5), o.Q.y + ah * Math.sin(a - 2.5));
  }
  // 隐形点击热区
  const h = hitG[lv.i];
  h.clear();
  h.eventMode = 'static';
  h.cursor = 'pointer';
  h.beginFill(0xffffff, 0.0001).drawCircle(o.Q.x, o.Q.y, 26).endFill();
  h.off('pointerdown').on('pointerdown', e => {
    e.stopPropagation();
    selectedWheel = lv.i;
  });
}

/* ---------------- 传动链追踪（暂停时高亮） ---------------- */
const traceG = new PIXI.Graphics();
L.trace.addChild(traceG);
const traceDots = new PIXI.Graphics();
L.trace.addChild(traceDots);
const arcG = new PIXI.Graphics();
L.trace.addChild(arcG);

function arcPath(g, cx, cy, r, a0, a1, color, width = 2.5) {
  g.lineStyle(width, color, 0.95);
  g.moveTo(cx + r * Math.cos(a0 * DEG), cy + r * Math.sin(a0 * DEG));
  const steps = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 6));
  for (let k = 1; k <= steps; k++) {
    const a = a0 + (a1 - a0) * k / steps;
    g.lineTo(cx + r * Math.cos(a * DEG), cy + r * Math.sin(a * DEG));
  }
}

function drawTrace(thetaDeg, psiDeg, march) {
  traceG.clear(); traceDots.clear(); arcG.clear();
  const paused = !state.playing;
  const alpha = paused ? 1 : 0.25;
  // 主链路段
  const segs = [[HANDLE_C, C]];
  levers.forEach(lv => {
    const o = lv.out;
    segs.push([C, o.T], [o.T, lv.P], [lv.P, o.Q], [o.Q, o.contactPt]);
  });
  traceG.lineStyle(paused ? 3.5 : 2, 0x4ea1ff, alpha);
  segs.forEach(([a, b]) => { traceG.moveTo(a.x, a.y).lineTo(b.x, b.y); });
  if (paused) {
    // 行进光点：表现转角沿传动链传递
    segs.forEach(([a, b], si) => {
      for (let k = 0; k < 4; k++) {
        const f = ((march + k / 4 + si * 0.07) % 1);
        const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
        traceDots.beginFill(0x9fd0ff, 0.95).drawCircle(x, y, 3.2).endFill();
      }
    });
    // 转角弧：ψ → θ → φ1 / φ2
    arcPath(arcG, HANDLE_C.x, HANDLE_C.y, GEAR.r0 + 22, 0, psiDeg, 0xffd29a, 2.5);
    arcPath(arcG, C.x, C.y, GEAR.r1 + 26, 0, thetaDeg, 0x9fd0ff, 2.5);
    levers.forEach(lv => {
      const o = lv.out;
      arcPath(arcG, lv.P.x, lv.P.y, 34, lv.u0ang, o.ufAng, lv.i === 0 ? 0x6fb6ff : 0xffb877, 2.5);
    });
  }
}

/* ---------------- 侧面盖板（可拖拽） ----------------
 * 门板宽 940，开门位移必须大于板宽才能完全移出画面右侧 */
const DOOR_OPEN = 1010;
const door = new PIXI.Container();
L.door.addChild(door);
const doorG = new PIXI.Graphics();
const doorHandleG = new PIXI.Graphics();
door.addChild(doorG, doorHandleG);
let doorX = 0;
let doorOpen = false;
let draggingDoor = false;
let dragLast = null;

function redrawDoor() {
  doorG.clear(); doorHandleG.clear();
  const w = SHELL.x1 - SHELL.x0, h = SHELL.y1 - SHELL.y0;
  doorG.lineStyle(3, 0x6b7d94, 1).beginFill(0x2a3647, 0.97)
    .drawRoundedRect(SHELL.x0, SHELL.y0, w, h, 8).endFill();
  // 门板加强筋
  doorG.lineStyle(2, 0x3d4c61, 0.9);
  for (let x = SHELL.x0 + 90; x < SHELL.x1 - 20; x += 110) {
    doorG.moveTo(x, SHELL.y0 + 18).lineTo(x, SHELL.y1 - 18);
  }
  doorG.moveTo(SHELL.x0 + 18, (SHELL.y0 + SHELL.y1) / 2).lineTo(SHELL.x1 - 18, (SHELL.y0 + SHELL.y1) / 2);
  // 警示标识
  const mark = new PIXI.Text('封罐机外壳 · 侧盖板', {
    fontFamily: '"Microsoft YaHei",sans-serif', fontSize: 22, fill: 0x9fb4cc, fontWeight: '700',
  });
  mark.anchor.set(0.5);
  mark.position.set((SHELL.x0 + SHELL.x1) / 2, SHELL.y0 + 90);
  doorG.addChild(mark);
  // 拉手
  const hx = SHELL.x1 - 46;
  const hy = (SHELL.y0 + SHELL.y1) / 2;
  doorHandleG.lineStyle(3, 0x1c2530, 1).beginFill(0xd98a3c, 1)
    .drawRoundedRect(hx - 10, hy - 52, 20, 104, 9).endFill();
  doorHandleG.lineStyle(2, 0xf0b066, 0.8)
    .moveTo(hx - 4, hy - 40).lineTo(hx - 4, hy + 40);
  door.eventMode = 'static';
  door.cursor = 'grab';
  door.hitArea = new PIXI.Rectangle(SHELL.x0, SHELL.y0, w, h);
  door.position.set(doorX, 0);
}
redrawDoor();

function pauseViewportDrag() {
  try { viewport.plugins.pause('drag'); } catch (e) { viewport.pause?.(); }
}
function resumeViewportDrag() {
  try { viewport.plugins.resume('drag'); } catch (e) { viewport.resume?.(); }
}
door.on('pointerdown', e => {
  draggingDoor = true; pauseViewportDrag();
  const w = viewport.toWorld(e.global.x, e.global.y);
  dragLast = { x: w.x, doorX };
  door.cursor = 'grabbing';
});
door.on('globalpointermove', e => {
  if (!draggingDoor) return;
  const w = viewport.toWorld(e.global.x, e.global.y);
  doorX = clamp(dragLast.doorX + (w.x - dragLast.x), 0, DOOR_OPEN);
  door.position.set(doorX, 0);
});
door.on('globalpointerup', () => {
  if (!draggingDoor) return;
  draggingDoor = false; resumeViewportDrag();
  door.cursor = 'grab';
  snapDoor(doorX > DOOR_OPEN * 0.4);
});

/* 通用补间：直接接收 getter / setter，避免访问器对象赋值静默失败 */
const tweens = [];
function tween(get, set, to, dur = 380, onDone) {
  tweens.push({ get, set, from: get(), to, t: 0, dur, onDone });
}
function snapDoor(open) {
  doorOpen = open;
  tween(() => doorX, v => { doorX = v; }, open ? DOOR_OPEN : 0, 420, () => {
    document.getElementById('door-hint').classList.toggle('hidden', doorOpen);
    document.getElementById('btn-door').textContent = doorOpen ? '关闭侧盖板' : '打开侧盖板';
    door.eventMode = doorOpen ? 'none' : 'static';
  });
}

/* ---------------- 状态与 UI ---------------- */
const state = {
  theta: 0,          // 主轴转角 °
  playing: false,
  speed: 18,         // °/s
  slow: false,
};
let selectedWheel = null;
let march = 0;

const $ = id => document.getElementById(id);
$('speed').addEventListener('input', e => {
  state.speed = +e.target.value;
  $('speed-val').textContent = state.speed + ' °/s';
});
$('btn-play').onclick = () => {
  state.playing = !state.playing;
  $('btn-play').textContent = state.playing ? '⏸ 暂停' : '▶ 转动主轴';
  $('live-dot').classList.toggle('paused', !state.playing);
};
$('btn-slow').onclick = () => {
  state.slow = !state.slow;
  $('btn-slow').classList.toggle('active', state.slow);
  $('btn-slow').textContent = state.slow ? '慢放 ×0.2' : '慢放';
};
$('btn-step-plus').onclick = () => { state.playing = false; $('btn-play').textContent = '▶ 转动主轴'; state.theta = norm360(state.theta + 1); };
$('btn-step-minus').onclick = () => { state.playing = false; $('btn-play').textContent = '▶ 转动主轴'; state.theta = norm360(state.theta - 1); };
$('btn-reset').onclick = () => { state.theta = 0; };
$('btn-door').onclick = () => snapDoor(!doorOpen);
$('btn-view').onclick = () => {
  viewport.setZoom(1);
  viewport.moveCenter(0, 30);
};
$('formula-toggle').onclick = () => $('formula-body').classList.toggle('collapsed');

/* ---------------- 读数面板 ---------------- */
function badge(o) {
  if (o.contact) return '<span class="badge press">压合中</span>';
  if (o.gap < 4) return '<span class="badge near">接近罐口</span>';
  return '<span class="badge free">未接触</span>';
}
function updatePanels(theta, psi) {
  const [o1, o2] = levers.map(lv => lv.out);
  // 传动链表
  $('t-psi').textContent = psi.toFixed(1) + '°';
  $('t-theta').textContent = theta.toFixed(1) + '°';
  $('t-h1').textContent = o1.h.toFixed(2) + ' mm';
  $('t-h2').textContent = o2.h.toFixed(2) + ' mm';
  $('t-phi1').textContent = o1.phi.toFixed(2) + '°';
  $('t-phi2').textContent = o2.phi.toFixed(2) + '°';
  $('t-g1').textContent = o1.contact ? '0.00 mm（过盈 ' + o1.delta.toFixed(2) + '）' : o1.gap.toFixed(2) + ' mm';
  $('t-g2').textContent = o2.contact ? '0.00 mm（过盈 ' + o2.delta.toFixed(2) + '）' : o2.gap.toFixed(2) + ' mm';
  const act = o1.contact ? '① 一号轮' : o2.contact ? '② 二号轮' : (o1.gap < o2.gap ? '① 接近中' : '② 接近中');
  $('t-active').textContent = act;
  $('trace-note').textContent = state.playing
    ? '运行中（链路半透明）：暂停后可沿光点逐段查看主轴转角的传递路径'
    : '已暂停：光点显示 ψ → θ → 凸轮升程 → 摆杆角 φ → 卷封轮位移 的传递方向';

  // 选中轮卡片
  if (selectedWheel !== null) {
    const lv = levers[selectedWheel], o = lv.out;
    $('wheel-card').innerHTML = `
      <div class="wc-title">${lv.i === 0 ? '① 一号卷封轮（初封卷轮）' : '② 二号卷封轮（复压卷轮）'} ${badge(o)}</div>
      <table>
        <tr><td>罐口间隙 g</td><td>${o.contact ? '0.00 mm' : o.gap.toFixed(2) + ' mm'}</td></tr>
        <tr><td>过盈量 Δ（弹簧压缩）</td><td>${o.delta.toFixed(2)} mm</td></tr>
        <tr><td>压合力 F = F₀+kΔ</td><td><b>${o.force.toFixed(0)} N</b></td></tr>
        <tr><td>凸轮升程 h</td><td>${o.h.toFixed(2)} mm</td></tr>
        <tr><td>摆杆角 φ</td><td>${o.phi.toFixed(2)}°</td></tr>
        <tr><td>轮心坐标 Q</td><td>(${o.Q.x.toFixed(1)}, ${o.Q.y.toFixed(1)})</td></tr>
        <tr><td>对应主轴相位</td><td>${norm360(state.theta).toFixed(1)}°</td></tr>
      </table>
      <div class="trace-note">读数随主轴转动逐帧刷新；间隙 ≤ 0 后轮心被罐口约束，过盈量按自由几何位置反算。</div>`;
  }
}

/* ---------------- 凸轮相位标定 ---------------- */
levers.forEach((lv, i) => {
  // 静止时从动件指向凸轮的世界角（C→P 方向）
  const alpha = norm360(Math.atan2(lv.P.y - C.y, lv.P.x - C.x) / DEG);
  if (i === 0) TRACKS[i].peak = norm360(alpha - 11);        // θ=0 时一轮正处远休止（压合）
  else TRACKS[i].peak = norm360(alpha + 169);               // θ≈180° 时二轮压合，两者错开
});
drawCamLobes();

/* ---------------- 视角初始化与自适应 ----------------
 * 外壳世界范围 x[-470,470]（宽940）y[-370,430]（高800）
 * 水平缩放保证视口可见世界宽度 ≤ 门板宽度，关门时门板铺满；两侧面板浮于其上 */
function resetView() {
  const worldW = 940, worldH = 800;
  const zoomFitW = window.innerWidth / (worldW - 8);   // 略微放大使门板铺满横向
  const zoomFitH = (window.innerHeight - 120) / worldH;
  viewport.setZoom(Math.max(0.35, Math.min(zoomFitW, zoomFitH, 1.25)));
  viewport.moveCenter(0, 30);
}
resetView();
window.addEventListener('resize', () => {
  viewport.resize(window.innerWidth, window.innerHeight);
});

/* ---------------- 主循环 ----------------
 * 注意：PIXI Ticker 回调参数是帧数 deltaTime 而非时间戳，dt 一律用墙钟 performance.now() 计算 */
let last = null;
app.ticker.add(() => {
  const nowMs = performance.now();
  if (last === null) { last = nowMs; return; }       // 首帧仅校准时间基准
  const dt = clamp((nowMs - last) / 1000, 0, 0.05);
  last = nowMs;
  if (state.playing) {
    state.theta = norm360(state.theta + state.speed * (state.slow ? 0.2 : 1) * dt);
  }
  const theta = state.theta;
  const psi = theta / RATIO;       // 外啮合反向，手柄转角 = θ / i（标注方向已取反）
  march = (march + dt * 0.45) % 1;

  // 机构解算：凸轮轮廓在旋转容器内，局部相位 = 从动件世界角 − 主轴转角
  levers.forEach(lv => {
    const alpha = norm360(Math.atan2(lv.P.y - C.y, lv.P.x - C.x) / DEG);
    const localPhase = norm360(alpha - theta);
    const h = camLift(lv.track, localPhase);
    lv.out = solveLever(lv, h);
  });

  // 齿轮 / 手柄 / 凸轮
  gearG0.clear(); gearG1.clear();
  drawGear(gearG0, HANDLE_C.x, HANDLE_C.y, GEAR.r0, GEAR.z0, psi * DEG, texGear);
  drawGear(gearG1, C.x, C.y, GEAR.r1, GEAR.z1, theta * DEG, texGear);
  drawHandle(psi);
  L.camRot.rotation = theta * DEG;
  drawCanSpin(theta);

  // 摆杆与卷封轮
  leverG.clear(); rollG.clear();
  rollG.removeChildren();
  levers.forEach(lv => {
    drawLever(lv, lv.out);
    drawRoll(lv, lv.out, selectedWheel === lv.i);
  });

  drawTrace(theta, psi, march);
  updatePanels(theta, psi);

  // 补间
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t += dt * 1000;
    const f = smooth(clamp(tw.t / tw.dur, 0, 1));
    tw.set(tw.from + (tw.to - tw.from) * f);
    if (tw.t >= tw.dur) { tweens.splice(i, 1); tw.onDone?.(); }
  }
  door.position.set(doorX, 0);
});
