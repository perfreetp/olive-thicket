/* ============================================================
 * 一模四腔 浇注系统充填顺序模拟
 * PixiJS 7 + pixi-viewport 5
 * 排序模型: R_i = L_i / A_i  (分支流程长度 / 浇口截面积)
 * 到达时刻: tau_i = T_FEED + K_TIME * R_i   (统一时间标定)
 * ============================================================ */
(function () {
  'use strict';

  var PIXI = window.PIXI;
  var VP = window.pixi_viewport && window.pixi_viewport.Viewport;
  var fatal = document.getElementById('fatal');
  function fail(msg) {
    if (fatal) { fatal.hidden = false; fatal.textContent = msg; }
    throw new Error(msg);
  }
  if (!PIXI) fail('PixiJS 未加载');
  if (!VP) fail('pixi-viewport 未加载');

  /* ---------------- 常量与几何 (1 世界单位 = 1 mm) ---------------- */
  var WORLD_W = 1600, WORLD_H = 950;

  // 主流道主干: 浇口套出口 P0 -> 分流节点 J
  var MAIN_PTS = [{ x: 800, y: 150 }, { x: 800, y: 330 }];
  var MAIN_LEN = pathLen(MAIN_PTS);            // 180 mm
  var J = { x: MAIN_PTS[MAIN_PTS.length - 1].x, y: MAIN_PTS[MAIN_PTS.length - 1].y };
  // 注料口/浇口套 + 主流道 (用于开场预充色带)
  var FEED_PTS = [{ x: 800, y: 58 }, { x: 800, y: 150 }, { x: 800, y: 330 }];
  var FEED_LEN = pathLen(FEED_PTS);            // 272 mm

  var T_FEED = 0.6;    // 主流道先行充填时长 (s)
  var T_CAV = 0.9;     // 型腔从到达至充满时长 (s)
  var T_INJ = 5.5;     // 注射窗口时长 (s) —— 本轮观察窗口
  var K_TIME = 0.030;  // R -> 分支流动时长 标定系数 (s / R)
  var PULSE_SPEED = 150; // 色带流动光点速度 (世界单位/s)

  // 四个型腔 + 四条分支路径 + 默认浇口截面
  var CAV = [
    {
      name: '型腔 1', tag: 'C1', color: 0x38bdf8, css: '#38bdf8',
      rect: { x: 150, y: 150, w: 280, h: 180 },
      gate: { x: 430, y: 240 }, gateSide: 'right',
      path: [{ x: 800, y: 330 }, { x: 720, y: 330 }, { x: 720, y: 240 }, { x: 430, y: 240 }],
      A: 9.0
    },
    {
      name: '型腔 2', tag: 'C2', color: 0xa78bfa, css: '#a78bfa',
      rect: { x: 1170, y: 170, w: 280, h: 180 },
      gate: { x: 1170, y: 260 }, gateSide: 'left',
      path: [{ x: 800, y: 330 }, { x: 880, y: 330 }, { x: 880, y: 260 }, { x: 1170, y: 260 }],
      A: 7.5
    },
    {
      name: '型腔 3', tag: 'C3', color: 0x34d399, css: '#34d399',
      rect: { x: 160, y: 610, w: 280, h: 180 },
      gate: { x: 440, y: 700 }, gateSide: 'right',
      path: [{ x: 800, y: 330 }, { x: 800, y: 430 }, { x: 560, y: 430 }, { x: 560, y: 700 }, { x: 440, y: 700 }],
      A: 12.0
    },
    {
      // 预置严重滞后腔: 路径最长(蛇形) + 浇口最窄
      name: '型腔 4', tag: 'C4', color: 0xfb7185, css: '#fb7185',
      rect: { x: 1140, y: 600, w: 300, h: 200 },
      gate: { x: 1140, y: 700 }, gateSide: 'left',
      path: [
        { x: 800, y: 330 }, { x: 900, y: 380 }, { x: 1060, y: 380 },
        { x: 1060, y: 450 }, { x: 900, y: 450 }, { x: 900, y: 520 },
        { x: 1060, y: 520 }, { x: 1060, y: 590 }, { x: 940, y: 590 },
        { x: 940, y: 660 }, { x: 1080, y: 660 }, { x: 1080, y: 700 },
        { x: 1140, y: 700 }
      ],
      A: 4.0
    }
  ];

  CAV.forEach(function (c) {
    c.L = pathLen(c.path);            // 分支流程长度
    c.Lfull = MAIN_LEN + c.L;         // 主流道 -> 型腔 完整路径长度
    c.route = MAIN_PTS.concat(c.path.slice(1));
    c.routeLen = pathLen(c.route);
    c.rank = 0;
  });

  /* ---------------- 路径几何工具 ---------------- */
  function dist(a, b) { var dx = b.x - a.x, dy = b.y - a.y; return Math.sqrt(dx * dx + dy * dy); }
  function pathLen(pts) { var L = 0; for (var i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]); return L; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function pointAt(pts, d) {
    d = clamp(d, 0, pathLen(pts));
    var acc = 0;
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], seg = dist(a, b);
      if (d <= acc + seg || i === pts.length - 1) {
        var u = seg === 0 ? 0 : clamp((d - acc) / seg, 0, 1);
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, ang: Math.atan2(b.y - a.y, b.x - a.x) };
      }
      acc += seg;
    }
    var last = pts[pts.length - 1];
    return { x: last.x, y: last.y, ang: 0 };
  }
  function sampleTo(pts, dEnd, step) {
    var out = [{ x: pts[0].x, y: pts[0].y }];
    for (var d = step; d < dEnd; d += step) { var p = pointAt(pts, d); out.push({ x: p.x, y: p.y }); }
    var e = pointAt(pts, dEnd);
    out.push({ x: e.x, y: e.y });
    return out;
  }

  /* ---------------- 颜色 ---------------- */
  var MELT_STOPS = [
    [0.00, [255, 64, 0]],
    [0.38, [255, 122, 16]],
    [0.72, [255, 184, 52]],
    [1.00, [255, 244, 205]]
  ];
  function meltColor(u) {
    u = clamp(u, 0, 1);
    for (var i = 1; i < MELT_STOPS.length; i++) {
      if (u <= MELT_STOPS[i][0]) {
        var s0 = MELT_STOPS[i - 1], s1 = MELT_STOPS[i];
        var t = (u - s0[0]) / (s1[0] - s0[0]);
        var r = Math.round(s0[1][0] + (s1[1][0] - s0[1][0]) * t);
        var g = Math.round(s0[1][1] + (s1[1][1] - s0[1][1]) * t);
        var b = Math.round(s0[1][2] + (s1[1][2] - s0[1][2]) * t);
        return (r << 16) | (g << 8) | b;
      }
    }
    return 0xfff4cd;
  }
  function rankColor(rank) { return [0x2dd4bf, 0x38bdf8, 0xfbbf24, 0xfb7185][rank - 1] || 0x94a3b8; }
  function rankCss(rank) { return ['#2dd4bf', '#38bdf8', '#fbbf24', '#fb7185'][rank - 1] || '#94a3b8'; }

  /* ---------------- Pixi 应用 ---------------- */
  var app;
  try {
    app = new PIXI.Application({
      resizeTo: window,
      antialias: true,
      background: 0x070b14,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true
    });
  } catch (e) {
    app = new PIXI.Application({ resizeTo: window, forceCanvas: true, background: 0x070b14 });
  }
  var stageEl = document.getElementById('stage');
  stageEl.appendChild(app.view);
  app.view.style.display = 'block';
  app.view.style.touchAction = 'none';

  var viewport = new VP({
    screenWidth: window.innerWidth,
    screenHeight: window.innerHeight,
    worldWidth: WORLD_W,
    worldHeight: WORLD_H,
    events: app.renderer.events,
    threshold: 6
  });
  app.stage.addChild(viewport);
  viewport.drag();
  viewport.pinch();
  viewport.wheel();
  viewport.decelerate();
  viewport.clampZoom({ minScale: 0.12, maxScale: 4 });

  /* 图层顺序 */
  var gGrid = new PIXI.Graphics();      // 工程网格
  var gPlate = new PIXI.Graphics();     // 模架/衬套
  var gRunner = new PIXI.Graphics();    // 流道管壁 (参数变化重绘)
  var gCav = new PIXI.Graphics();       // 型腔本体
  var gBadge = new PIXI.Graphics();     // 排序徽章圆底
  var gDyn = new PIXI.Graphics();       // 熔体色带/停滞标记 (每帧重绘)
  var gSel = new PIXI.Graphics();       // 选中路径高亮 (每帧重绘)
  var fxLayer = new PIXI.Container();   // 前端辉光
  var textLayer = new PIXI.Container(); // 文字标签
  viewport.addChild(gGrid, gPlate, gRunner, gCav, gBadge, gDyn, fxLayer, gSel, textLayer);

  /* 辉光纹理 */
  function glowTexture(inner, outer) {
    var cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    var ctx = cv.getContext('2d');
    var g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, inner);
    g.addColorStop(0.28, outer);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return PIXI.Texture.from(cv);
  }
  var glowHot = glowTexture('rgba(255,246,214,1)', 'rgba(255,150,40,0.75)');
  var glowBad = glowTexture('rgba(255,214,214,1)', 'rgba(251,113,133,0.7)');
  var headGlows = [];
  for (var gi = 0; gi < CAV.length + 1; gi++) {
    var sp = new PIXI.Sprite(glowHot);
    sp.anchor.set(0.5);
    sp.blendMode = PIXI.BLEND_MODES.ADD;
    sp.visible = false;
    fxLayer.addChild(sp);
    headGlows.push(sp);
  }

  /* 文字标签 */
  var FONT = '"Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
  function makeText(txt, size, color, opts) {
    var t = new PIXI.Text(txt, {
      fontFamily: FONT, fontSize: size, fill: color,
      fontWeight: opts && opts.weight || '600',
      align: 'center',
      stroke: opts && opts.stroke || '#05080f',
      strokeThickness: opts && opts.strokeThickness != null ? opts.strokeThickness : 4,
      dropShadow: true, dropShadowColor: 0x000000, dropShadowBlur: 6, dropShadowDistance: 2
    });
    t.anchor.set(opts && opts.anchor != null ? opts.anchor : 0.5);
    textLayer.addChild(t);
    return t;
  }
  var cavNameTexts = [], cavStatusTexts = [], badgeTexts = [], gateTagTexts = [], lenTexts = [];
  CAV.forEach(function (c, i) {
    var r = c.rect;
    var nt = makeText(c.name, 19, 0xe6edff, { weight: '700' });
    nt.position.set(r.x + r.w / 2, r.y - 16);
    cavNameTexts.push(nt);

    var st = makeText('待充填', 15, 0x8fa0c0, { weight: '700' });
    st.position.set(r.x + r.w / 2, r.y + r.h + 22);
    cavStatusTexts.push(st);

    var bt = makeText('', 17, 0x08101f, { weight: '800', strokeThickness: 0 });
    bt.position.set(r.x + r.w - 2, r.y + 2);
    badgeTexts.push(bt);

    var gt = makeText('G' + (i + 1), 13, c.color, { weight: '800', strokeThickness: 3 });
    var gp = pointAt(c.path, Math.max(0, c.L - 78));
    var nxv = -Math.sin(gp.ang), nyv = Math.cos(gp.ang);
    gt.position.set(gp.x + nxv * 20, gp.y + nyv * 20);
    gateTagTexts.push(gt);

    var lt = makeText('L=' + Math.round(c.L) + ' mm', 13, 0x8296c2, { weight: '600', strokeThickness: 3 });
    var mp = pointAt(c.path, c.L / 2);
    var mnx = -Math.sin(mp.ang), mny = Math.cos(mp.ang);
    lt.position.set(mp.x + mnx * 16, mp.y + mny * 16);
    lenTexts.push(lt);
  });
  var plateLabel = makeText('模架示意范围 1600 × 950 mm　（画布 1 世界单位 = 1 mm）', 14, 0x5d6f97, { weight: '500', strokeThickness: 3 });
  plateLabel.position.set(WORLD_W / 2, 866);

  /* ---------------- 静态场景绘制 ---------------- */
  function strokePts(g, pts, w, color, alpha) {
    g.lineStyle({ width: w, color: color, alpha: alpha == null ? 1 : alpha, cap: 'round', join: 'round' });
    g.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  }

  function drawGrid() {
    gGrid.clear();
    for (var x = -200; x <= WORLD_W + 200; x += 50) {
      var major = x % 250 === 0;
      gGrid.lineStyle(1, major ? 0x3a527d : 0x2c3f63, major ? 0.22 : 0.10);
      gGrid.moveTo(x, -200); gGrid.lineTo(x, WORLD_H + 200);
    }
    for (var y = -200; y <= WORLD_H + 200; y += 50) {
      var maj = y % 250 === 0;
      gGrid.lineStyle(1, maj ? 0x3a527d : 0x2c3f63, maj ? 0.22 : 0.10);
      gGrid.moveTo(-200, y); gGrid.lineTo(WORLD_W + 200, y);
    }
  }

  function drawPlate() {
    gPlate.clear();
    // 模架板
    gPlate.lineStyle(2, 0x2a3a5e, 1);
    gPlate.beginFill(0x0d1628, 0.94);
    gPlate.drawRoundedRect(70, 6, 1460, 884, 30);
    gPlate.endFill();
    gPlate.lineStyle(1.5, 0x1c2a47, 1);
    gPlate.drawRoundedRect(86, 22, 1428, 852, 22);
    // 螺栓孔
    var bolts = [[112, 48], [1488, 48], [112, 848], [1488, 848], [800, 40], [800, 856]];
    bolts.forEach(function (b) {
      gPlate.lineStyle(2, 0x33466e, 1);
      gPlate.beginFill(0x18233c, 1);
      gPlate.drawCircle(b[0], b[1], 11);
      gPlate.endFill();
      gPlate.beginFill(0x0a1120, 1);
      gPlate.drawCircle(b[0], b[1], 4.5);
      gPlate.endFill();
    });
    // 注料口/浇口套 (梯形)
    gPlate.lineStyle(2, 0x4c5f8c, 1);
    gPlate.beginFill(0x28344f, 1);
    gPlate.drawPolygon([766, 36, 834, 36, 812, 150, 788, 150]);
    gPlate.endFill();
    gPlate.lineStyle(2, 0x5a6f9e, 1);
    gPlate.beginFill(0x101a2e, 1);
    gPlate.drawRoundedRect(758, 26, 84, 16, 7);
    gPlate.endFill();
  }

  function gateWidth(A) { return 7 + A * 0.45; } // 截面 A -> 浇口视觉厚度

  function drawRunners() {
    gRunner.clear();
    // 主流道
    strokePts(gRunner, MAIN_PTS, 22, 0x05080f, 1);
    strokePts(gRunner, MAIN_PTS, 15, 0x2b3a5c, 1);
    strokePts(gRunner, MAIN_PTS, 9, 0x0c1424, 1);
    // 节点
    [MAIN_PTS[0], J].forEach(function (p) {
      gRunner.lineStyle(2, 0x46567a, 1);
      gRunner.beginFill(0x2b3a5c, 1);
      gRunner.drawCircle(p.x, p.y, 12);
      gRunner.endFill();
    });
    CAV.forEach(function (c) {
      var p = c.path;
      // 管壁 / 钢管 / 流道内腔
      strokePts(gRunner, p, 21, 0x05080f, 1);
      strokePts(gRunner, p, 14, 0x2b3a5c, 1);
      strokePts(gRunner, p, 9, 0x0c1424, 1);
      // 分流节点盖
      gRunner.lineStyle(2, 0x46567a, 1);
      gRunner.beginFill(0x2b3a5c, 1);
      gRunner.drawCircle(J.x, J.y, 11);
      gRunner.endFill();
      // 浇口段 (末端 30mm), 厚度随滑块截面变化
      var gw = gateWidth(c.A);
      var g0 = pointAt(p, c.L - 30);
      var g1 = c.gate;
      strokePts(gRunner, [{ x: g0.x, y: g0.y }, g1], gw + 5, 0x05080f, 1);
      strokePts(gRunner, [{ x: g0.x, y: g0.y }, g1], gw, 0x93a3cf, 0.95);
      // 浇口两端垂直刻线
      var nx = -Math.sin(g0.ang), ny = Math.cos(g0.ang);
      gRunner.lineStyle(2, 0xb9c6ec, 0.9);
      gRunner.moveTo(g0.x - nx * (gw / 2 + 5), g0.y - ny * (gw / 2 + 5));
      gRunner.lineTo(g0.x + nx * (gw / 2 + 5), g0.y + ny * (gw / 2 + 5));
      var eang = pointAt(p, c.L).ang;
      var enx = -Math.sin(eang), eny = Math.cos(eang);
      gRunner.moveTo(g1.x - enx * (gw / 2 + 6), g1.y - eny * (gw / 2 + 6));
      gRunner.lineTo(g1.x + enx * (gw / 2 + 6), g1.y + eny * (gw / 2 + 6));
      // 浇口标签随截面更新
      gateTagTexts[CAV.indexOf(c)].text = 'G' + (CAV.indexOf(c) + 1) + '  A=' + c.A.toFixed(1);
    });
  }

  function drawCavities() {
    gCav.clear();
    CAV.forEach(function (c) {
      var r = c.rect;
      gCav.lineStyle(3, 0x42557f, 1);
      gCav.beginFill(0x101a2e, 1);
      gCav.drawRoundedRect(r.x, r.y, r.w, r.h, 26);
      gCav.endFill();
      gCav.lineStyle(2, 0x2a3a5e, 1);
      gCav.beginFill(0x0a1120, 1);
      gCav.drawRoundedRect(r.x + 12, r.y + 12, r.w - 24, r.h - 24, 18);
      gCav.endFill();
    });
  }

  function drawBadges() {
    gBadge.clear();
    CAV.forEach(function (c, i) {
      var r = c.rect;
      var bx = r.x + r.w - 2, by = r.y + 2;
      gBadge.lineStyle(2.5, 0x070b14, 0.9);
      gBadge.beginFill(rankColor(c.rank), 1);
      gBadge.drawCircle(bx, by, 17);
      gBadge.endFill();
      badgeTexts[i].position.set(bx, by + 1);
      badgeTexts[i].text = '#' + c.rank;
    });
  }

  drawGrid();
  drawPlate();
  drawCavities();
  drawRunners();
  drawBadges();

  /* ---------------- 交互: 型腔点击/悬停 ---------------- */
  var hoverIdx = -1, sel = -1;
  var downX = 0, downY = 0;
  app.view.addEventListener('pointerdown', function (e) { downX = e.clientX; downY = e.clientY; });
  function isTap(e) {
    var ne = e.nativeEvent || e;
    return Math.hypot(ne.clientX - downX, ne.clientY - downY) < 9;
  }

  var hitContainers = [];
  CAV.forEach(function (c, i) {
    var r = c.rect;
    var hc = new PIXI.Container();
    hc.eventMode = 'static';
    hc.cursor = 'pointer';
    hc.hitArea = new PIXI.Rectangle(r.x - 10, r.y - 10, r.w + 20, r.h + 20);
    hc.on('pointertap', function (e) {
      if (!isTap(e)) return;
      e.stopPropagation();
      selectCavity(i);
    });
    hc.on('pointerover', function () { hoverIdx = i; });
    hc.on('pointerout', function () { if (hoverIdx === i) hoverIdx = -1; });
    viewport.addChild(hc);
    hitContainers.push(hc);
  });
  viewport.on('pointertap', function (e) {
    if (!isTap(e)) return;
    selectCavity(-1);
  });

  /* ---------------- DOM UI ---------------- */
  var gateList = document.getElementById('gate-list');
  var hudRows = document.getElementById('hud-rows');
  var chipsBox = document.getElementById('order-chips');
  var pathCard = document.getElementById('path-card');
  var pcTitle = document.getElementById('pc-title');
  var pcBody = document.getElementById('pc-body');
  var clockText = document.getElementById('clock-text');
  var clockFill = document.getElementById('clock-fill');
  var verdictEl = document.getElementById('verdict');
  var hudLongest = document.getElementById('hud-longest');
  var hudLongestCav = document.getElementById('hud-longest-cav');
  var btnFill = document.getElementById('btn-fill');
  var btnFillLabel = document.getElementById('btn-fill-label');
  var btnPause = document.getElementById('btn-pause');
  var btnReset = document.getElementById('btn-reset');

  var rowRefs = [];
  CAV.forEach(function (c, i) {
    var row = document.createElement('div');
    row.className = 'gate-row';
    row.dataset.i = i;
    row.style.setProperty('--gc', c.css);
    row.innerHTML =
      '<div class="gr-head">' +
        '<span class="gr-name"><i class="gr-dot"></i>' + c.name + '</span>' +
        '<span class="gr-rank" data-ref="rank">–</span>' +
        '<span class="gr-a"><b data-ref="A">' + c.A.toFixed(1) + '</b> mm²</span>' +
      '</div>' +
      '<input class="gr-slider" type="range" min="2" max="30" step="0.5" value="' + c.A +
        '" aria-label="' + c.name + '浇口截面积">' +
      '<div class="gr-meta">' +
        '<span>分支 L=<b data-ref="L">' + Math.round(c.L) + '</b> mm</span>' +
        '<span>R=L/A=<b data-ref="R">–</b></span>' +
        '<span>τ=<b data-ref="tau">–</b> s</span>' +
      '</div>' +
      '<div class="gr-state"><span data-ref="status">待充填</span><span data-ref="pct"></span></div>' +
      '<div class="bar"><i data-ref="bar"></i></div>';
    gateList.appendChild(row);
    var refs = {
      row: row,
      slider: row.querySelector('.gr-slider'),
      rank: row.querySelector('[data-ref=rank]'),
      A: row.querySelector('[data-ref=A]'),
      L: row.querySelector('[data-ref=L]'),
      R: row.querySelector('[data-ref=R]'),
      tau: row.querySelector('[data-ref=tau]'),
      status: row.querySelector('[data-ref=status]'),
      pct: row.querySelector('[data-ref=pct]'),
      bar: row.querySelector('[data-ref=bar]')
    };
    refs.slider.addEventListener('input', function () {
      c.A = parseFloat(refs.slider.value);
      recomputeRanks();
    });
    rowRefs.push(refs);

    var hr = document.createElement('div');
    hr.className = 'hud-row';
    hr.dataset.i = i;
    hr.style.setProperty('--gc', c.css);
    hr.innerHTML =
      '<span class="hud-rank" data-ref="hrank">–</span>' +
      '<div class="hud-main">' +
        '<div class="hud-name">' + c.name + '<em data-ref="hstatus">待充填</em></div>' +
        '<div class="hud-nums">到达 <b data-ref="htau">–</b> · 全路径 <b data-ref="hL">' +
          Math.round(c.Lfull) + '</b> mm · R <b data-ref="hR">–</b></div>' +
        '<div class="bar slim"><i data-ref="hbar"></i></div>' +
      '</div>';
    hudRows.appendChild(hr);
    refs.hrank = hr.querySelector('[data-ref=hrank]');
    refs.hstatus = hr.querySelector('[data-ref=hstatus]');
    refs.htau = hr.querySelector('[data-ref=htau]');
    refs.hR = hr.querySelector('[data-ref=hR]');
    refs.hbar = hr.querySelector('[data-ref=hbar]');
    hr.addEventListener('click', function () { selectCavity(i); });
  });

  /* 最长流程 */
  var longest = CAV.reduce(function (a, c) { return c.Lfull > a.Lfull ? c : a; }, CAV[0]);
  hudLongest.textContent = Math.round(longest.Lfull) + ' mm';
  hudLongestCav.textContent = '（' + longest.name + '）';

  /* ---------------- 排序 (R = L / A) ---------------- */
  var order = [];
  function recomputeRanks() {
    order = CAV.map(function (c, i) {
      var R = c.L / c.A;
      var tau = T_FEED + K_TIME * R;
      return { i: i, R: R, tau: tau };
    }).sort(function (a, b) { return a.R - b.R; });
    order.forEach(function (o, rank) {
      CAV[o.i].rank = rank + 1;
    });
    // 左侧行
    CAV.forEach(function (c, i) {
      var r = rowRefs[i];
      r.A.textContent = c.A.toFixed(1);
      r.R.textContent = (c.L / c.A).toFixed(1);
      r.tau.textContent = (T_FEED + K_TIME * c.L / c.A).toFixed(2);
      r.rank.textContent = '#' + c.rank;
      r.rank.style.background = rankCss(c.rank);
      r.rank.style.color = '#08101f';
      r.hrank.textContent = '#' + c.rank;
      r.hrank.style.background = rankCss(c.rank);
      r.htau.textContent = (T_FEED + K_TIME * c.L / c.A).toFixed(2) + 's';
      r.hR.textContent = (c.L / c.A).toFixed(1);
    });
    // 顺序 chips
    chipsBox.innerHTML = '';
    order.forEach(function (o, k) {
      var c = CAV[o.i];
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.style.setProperty('--rc', rankCss(c.rank));
      chip.innerHTML = '<b>#' + c.rank + '</b>' + c.name + '<span>' + o.tau.toFixed(2) + 's</span>';
      chip.addEventListener('click', function () { selectCavity(o.i); });
      chipsBox.appendChild(chip);
      if (k < order.length - 1) {
        var ar = document.createElement('span');
        ar.className = 'chip-arrow';
        ar.textContent = '→';
        chipsBox.appendChild(ar);
      }
    });
    drawRunners();
    drawBadges();
    if (sel >= 0) buildCard();
  }

  /* ---------------- 模拟状态 ---------------- */
  var mode = 'idle'; // idle | running | paused | done
  var t = 0, animTime = 0, wallTime = 0, speed = 1;

  function startRun() {
    t = 0; animTime = 0; mode = 'running';
    btnFillLabel.textContent = '重新充填';
    btnPause.textContent = '⏸';
  }
  function resetSim() {
    t = 0; animTime = 0; mode = 'idle';
    btnFillLabel.textContent = '开始充填';
    btnPause.textContent = '⏸';
  }
  btnFill.addEventListener('click', startRun);
  btnReset.addEventListener('click', resetSim);
  btnPause.addEventListener('click', function () {
    if (mode === 'running') { mode = 'paused'; btnPause.textContent = '▶'; }
    else if (mode === 'paused') { mode = 'running'; btnPause.textContent = '⏸'; }
    else { startRun(); }
  });
  document.getElementById('speed-row').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-speed]');
    if (!b) return;
    speed = parseFloat(b.dataset.speed);
    this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
  });
  document.getElementById('btn-view-reset').addEventListener('click', frameWorld);
  document.getElementById('pc-close').addEventListener('click', function () { selectCavity(-1); });
  document.querySelectorAll('.collapse-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      var p = document.getElementById(b.dataset.collapse);
      p.classList.toggle('collapsed');
      b.textContent = p.classList.contains('collapsed') ? '+' : '−';
    });
  });
  window.addEventListener('keydown', function (e) {
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if (e.code === 'Space' && tag !== 'INPUT' && tag !== 'BUTTON' && tag !== 'TEXTAREA') {
      e.preventDefault();
      if (mode === 'running' || mode === 'paused') btnPause.click();
      else startRun();
    }
  });

  /* ---------------- 视图取景 ---------------- */
  function frameWorld() {
    var w = window.innerWidth, h = window.innerHeight, wide = w > 980;
    var ml = wide ? 352 : 10, mr = wide ? 360 : 10;
    var mt = wide ? 84 : 178, mb = wide ? 24 : 208;
    var aw = w - ml - mr, ah = h - mt - mb;
    var s = Math.min(aw / WORLD_W, ah / WORLD_H);
    var tx = ml + aw / 2, ty = mt + ah / 2;
    viewport.scale.set(s);
    viewport.x = tx - WORLD_W / 2 * s;
    viewport.y = ty - WORLD_H / 2 * s;
  }
  window.addEventListener('resize', function () {
    viewport.resize(window.innerWidth, window.innerHeight);
  });
  frameWorld();

  /* ---------------- 型腔选中卡片 ---------------- */
  function selectCavity(i) {
    sel = i;
    pathCard.hidden = (i < 0);
    rowRefs.forEach(function (r, k) { r.row.classList.toggle('selected', k === i); });
    if (i >= 0) buildCard();
  }
  function buildCard() {
    if (sel < 0) return;
    var c = CAV[sel];
    pcTitle.textContent = c.name + ' · 完整路径';
    pcBody.innerHTML =
      '<div class="pc-route">' +
        '<span class="pc-seg">主流道 <b>' + MAIN_LEN + '</b> mm</span>' +
        '<i>→</i>' +
        '<span class="pc-seg">分支 <b>' + Math.round(c.L) + '</b> mm · ' + (c.path.length - 1) + ' 段折线</span>' +
        '<i>→</i>' +
        '<span class="pc-seg">浇口 G' + (sel + 1) + ' A=' + c.A.toFixed(1) + ' mm²</span>' +
        '<i>→</i>' +
        '<span class="pc-seg">型腔</span>' +
      '</div>' +
      '<table class="pc-table">' +
        '<tr><td>完整流程长度</td><td><b>' + Math.round(c.Lfull) + ' mm</b></td></tr>' +
        '<tr><td>浇口截面积 A</td><td>' + c.A.toFixed(1) + ' mm²</td></tr>' +
        '<tr><td>流动指数 R = L / A</td><td>' + (c.L / c.A).toFixed(1) + '</td></tr>' +
        '<tr><td>当前到达排序</td><td><b style="color:' + rankCss(c.rank) + '">第 ' + c.rank + ' 位</b></td></tr>' +
        '<tr><td>计划到达时刻 τ</td><td>' + (T_FEED + K_TIME * c.L / c.A).toFixed(2) + ' s</td></tr>' +
        '<tr><td>当前状态</td><td id="pc-status">–</td></tr>' +
      '</table>';
  }
  function positionCard() {
    if (sel < 0 || pathCard.hidden) return;
    var c = CAV[sel], r = c.rect;
    var s = viewport.scale.x;
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    var sx = viewport.x + cx * s, sy = viewport.y + cy * s;
    var cw = pathCard.offsetWidth || 312, ch = pathCard.offsetHeight || 220;
    var vw = window.innerWidth, vh = window.innerHeight;
    // 右列型腔(1/3 索引)卡片放左侧, 左列放右侧, 避免压住角落 HUD / 控制面板
    var preferRight = (sel % 2 === 0);
    var left = preferRight ? sx + 24 : sx - cw - 24;
    if (left < 10) left = sx + 24;
    if (left + cw > vw - 10) left = sx - cw - 24;
    left = clamp(left, 10, Math.max(10, vw - cw - 10));
    var top = clamp(sy - ch / 2, 60, Math.max(60, vh - ch - 10));
    pathCard.style.left = left + 'px';
    pathCard.style.top = top + 'px';
  }

  /* ---------------- 每帧状态计算 ---------------- */
  function states() {
    return CAV.map(function (c) {
      var R = c.L / c.A;
      var tauB = K_TIME * R;
      var tb = Math.max(0, t - T_FEED);
      var p = clamp(tb / tauB, 0, 1);
      var tau = T_FEED + tauB;
      var cf = clamp((t - tau) / T_CAV, 0, 1);
      return { R: R, tau: tau, p: p, cf: cf };
    });
  }

  function branchStatusText(c, st) {
    if (mode === 'idle') return { txt: '待充填', color: '#8fa0c0' };
    if (t < T_FEED) return { txt: '主流道充填中', color: '#7dd3fc' };
    if (st.cf >= 1) return { txt: '已填满 ✓', color: '#34d399' };
    if (st.p >= 1) return { txt: '型腔充填 ' + Math.round(st.cf * 100) + '%', color: '#ffb454' };
    if (mode === 'done' && st.p < 1) return { txt: '中途停滞 ' + Math.round(st.p * 100) + '%', color: '#fb7185' };
    if (mode === 'paused') return { txt: '已暂停 · 推进 ' + Math.round(st.p * 100) + '%', color: '#fbbf24' };
    return { txt: '熔体推进 ' + Math.round(st.p * 100) + '%', color: '#ffb454' };
  }

  /* ---------------- 动态绘制 ---------------- */
  function drawMeltBand(g, pts, totalLen, fillDist, width) {
    if (fillDist <= 1) return null;
    var sampled = sampleTo(pts, fillDist, 10);
    // 外层辉光
    strokePts(g, sampled, width + 10, 0xff7a1a, 0.14);
    // 渐变段 (颜色沿已充填长度从尾到头)
    var step = 11;
    for (var d = 0; d < fillDist; d += step) {
      var d2 = Math.min(d + step, fillDist);
      var a = pointAt(pts, d), b = pointAt(pts, d2);
      var u = (d + d2) / 2 / fillDist;
      g.lineStyle({ width: width, color: meltColor(u), alpha: 0.97, cap: 'round', join: 'round' });
      g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
    }
    // 流动光点
    var phase = (animTime * PULSE_SPEED) % 96;
    for (var pd = phase - 96; pd < fillDist - 14; pd += 96) {
      if (pd < 2) continue;
      var pa = pointAt(pts, pd), pb = pointAt(pts, Math.min(fillDist, pd + 20));
      g.lineStyle({ width: 4.5, color: 0xfff6d8, alpha: 0.85, cap: 'round' });
      g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y);
    }
    return pointAt(pts, fillDist);
  }

  function renderDynamic(ss) {
    gDyn.clear();
    // 主流道预充色带
    var pf = clamp(t / T_FEED, 0, 1);
    var feedHead = drawMeltBand(gDyn, FEED_PTS, FEED_LEN, pf * FEED_LEN, 10);
    headGlows[4].visible = !!(feedHead && pf > 0.02 && pf < 0.999);
    if (headGlows[4].visible) {
      headGlows[4].position.set(feedHead.x, feedHead.y);
      var fs = 40 + 5 * Math.sin(wallTime * 7);
      headGlows[4].width = headGlows[4].height = fs;
    }
    // 四分支
    CAV.forEach(function (c, i) {
      var st = ss[i];
      var head = drawMeltBand(gDyn, c.path, c.L, st.p * c.L, 9.5);
      var glow = headGlows[i];
      var stalled = mode === 'done' && st.p < 1;
      if (head && st.p > 0.01 && !stalled) {
        glow.visible = true;
        glow.texture = glowHot;
        glow.tint = 0xffffff;
        glow.position.set(head.x, head.y);
        var gs = (st.p >= 1 ? 34 : 46) + 6 * Math.sin(wallTime * 8 + i);
        glow.width = glow.height = gs;
      } else if (stalled && head) {
        glow.visible = true;
        glow.texture = glowBad;
        glow.position.set(head.x, head.y);
        glow.width = glow.height = 40 + 4 * Math.sin(wallTime * 3 + i);
        // 停滞标记: 红环 + 截流横杠
        gDyn.lineStyle(3.5, 0xfb7185, 0.95);
        gDyn.drawCircle(head.x, head.y, 15);
        gDyn.lineStyle(2, 0xfb7185, 0.45);
        gDyn.drawCircle(head.x, head.y, 22);
        var nx = -Math.sin(head.ang), ny = Math.cos(head.ang);
        gDyn.lineStyle(5, 0xfb7185, 0.95, 'round');
        gDyn.moveTo(head.x - nx * 13, head.y - ny * 13);
        gDyn.lineTo(head.x + nx * 13, head.y + ny * 13);
      } else {
        glow.visible = false;
      }
      // 型腔熔体充填 (从浇口侧向内生长)
      var r = c.rect, ix = r.x + 12, iy = r.y + 12, iw = r.w - 24, ih = r.h - 24;
      if (st.cf > 0.001) {
        var fw = iw * st.cf;
        var fx0 = c.gateSide === 'right' ? ix + iw - fw : ix;
        gDyn.lineStyle(0);
        gDyn.beginFill(0xff7d1a, 0.92);
        gDyn.drawRoundedRect(fx0, iy, fw, ih, Math.min(16, fw / 2));
        gDyn.endFill();
        // 前沿亮带
        var frontX = c.gateSide === 'right' ? ix + iw - fw : ix + fw;
        gDyn.beginFill(0xffd27a, 0.85);
        gDyn.drawRoundedRect(frontX - 5, iy + 4, 10, ih - 8, 5);
        gDyn.endFill();
        // 已充满的整体暖调
        if (st.cf >= 1) {
          gDyn.beginFill(0xff9a3c, 0.18);
          gDyn.drawRoundedRect(ix, iy, iw, ih, 16);
          gDyn.endFill();
        }
      }
    });
    renderSelection();
  }

  function renderSelection() {
    gSel.clear();
    // 悬停框
    if (hoverIdx >= 0 && hoverIdx !== sel) {
      var hr = CAV[hoverIdx].rect;
      gSel.lineStyle(2.5, 0xffffff, 0.55);
      gSel.drawRoundedRect(hr.x - 5, hr.y - 5, hr.w + 10, hr.h + 10, 30);
    }
    if (sel < 0) return;
    var c = CAV[sel], route = c.route;
    // 完整路径高亮: 辉光 + 主芯 +  marching ants
    strokePts(gSel, route, 27, 0x22d3ee, 0.13);
    strokePts(gSel, route, 15, 0x22d3ee, 0.32);
    strokePts(gSel, route, 5, 0x67e8f9, 0.95);
    var total = c.routeLen, off = (wallTime * 46) % 34;
    gSel.lineStyle({ width: 4, color: 0xffffff, alpha: 0.9, cap: 'round' });
    for (var d = off - 34; d < total; d += 34) {
      var a = pointAt(route, Math.max(0, d));
      var b = pointAt(route, Math.min(total, d + 16));
      gSel.moveTo(a.x, a.y); gSel.lineTo(b.x, b.y);
    }
    // 起点/终点环
    [route[0], c.gate].forEach(function (p) {
      gSel.lineStyle(3, 0xa5f3fc, 0.95);
      gSel.drawCircle(p.x, p.y, 11);
      gSel.lineStyle(2, 0x22d3ee, 0.5);
      gSel.drawCircle(p.x, p.y, 17 + 3 * Math.sin(wallTime * 5));
    });
    // 选中型腔脉冲框
    var r = c.rect;
    gSel.lineStyle(4, 0x22d3ee, 0.95);
    gSel.drawRoundedRect(r.x - 6, r.y - 6, r.w + 12, r.h + 12, 30);
    gSel.lineStyle(10, 0x22d3ee, 0.16 + 0.1 * Math.sin(wallTime * 4));
    gSel.drawRoundedRect(r.x - 10, r.y - 10, r.w + 20, r.h + 20, 34);
  }

  /* ---------------- DOM 数值同步 ---------------- */
  var cache = {};
  function setText(el, key, val) {
    if (cache[key] !== val) { cache[key] = val; el.textContent = val; }
  }
  function updateUI(ss) {
    setText(clockText, 'clock', t.toFixed(2) + ' / ' + T_INJ.toFixed(2) + ' s');
    clockFill.style.width = (t / T_INJ * 100).toFixed(1) + '%';
    var fullCount = 0;
    ss.forEach(function (st, i) {
      var c = CAV[i], refs = rowRefs[i];
      var bs = branchStatusText(c, st);
      if (st.cf >= 1) fullCount++;
      setText(refs.status, 'st' + i, bs.txt);
      refs.status.style.color = bs.color;
      setText(refs.hstatus, 'hs' + i, bs.txt);
      refs.hstatus.style.color = bs.color;
      var pctVal;
      if (st.cf > 0 && st.cf < 1) pctVal = '型腔 ' + Math.round(st.cf * 100) + '%';
      else if (st.p < 1) pctVal = '分支 ' + Math.round(st.p * 100) + '%';
      else pctVal = '';
      setText(refs.pct, 'pct' + i, pctVal);
      var fill = st.cf > 0 ? st.cf : st.p;
      var barColor = mode === 'done' && st.p < 1 ? '#fb7185' : (st.cf >= 1 ? '#34d399' : c.css);
      refs.bar.style.width = (fill * 100).toFixed(1) + '%';
      refs.bar.style.background = barColor;
      refs.hbar.style.width = (fill * 100).toFixed(1) + '%';
      refs.hbar.style.background = barColor;
      // 画布状态文字
      if (cavStatusTexts[i].text !== bs.txt) {
        cavStatusTexts[i].text = bs.txt;
        cavStatusTexts[i].style.fill = PIXI.utils.string2hex(bs.color);
      }
      if (sel === i) {
        var ps = document.getElementById('pc-status');
        if (ps) { ps.textContent = bs.txt; ps.style.color = bs.color; }
      }
    });
    // 结论
    var v;
    if (mode === 'idle') {
      v = '就绪：拖动浇口滑块改变 A，到达顺序实时重排；按「开始充填」观看熔体按 R=L/A 依次到达。';
    } else if (mode === 'paused') {
      v = '已暂停（t=' + t.toFixed(2) + ' s）。按暂停按钮或空格继续。';
    } else if (mode === 'running') {
      var arrived = ss.filter(function (s) { return s.p >= 1; }).length;
      v = '充填进行中 t=' + t.toFixed(2) + ' s：已到达 ' + arrived + '/4 腔，' + fullCount + ' 腔已填满。';
    } else {
      var stalled = [], partial = [];
      ss.forEach(function (s, i) {
        if (s.cf >= 1) return;
        if (s.p < 1) stalled.push({ i: i, p: s.p });
        else partial.push({ i: i, cf: s.cf });
      });
      if (stalled.length === 0 && partial.length === 0) {
        v = '注射窗口结束：四腔全部按当前 R = L/A 顺序填满 ✓  拖动滑块改变截面后可再次充填对比顺序。';
      } else {
        var parts = ['窗口结束：' + fullCount + '/4 腔填满'];
        if (stalled.length) {
          parts.push(stalled.map(function (o) { return CAV[o.i].name + ' 停滞于分支 ' + Math.round(o.p * 100) + '%'; }).join('；'));
        }
        if (partial.length) {
          parts.push(partial.map(function (o) { return CAV[o.i].name + ' 已到浇口、型腔充填 ' + Math.round(o.cf * 100) + '%'; }).join('；'));
        }
        if (stalled.length) parts.push('把滞后腔的浇口 A 调大（R = L/A 下降），到达顺序即翻转');
        v = parts.join('；') + '。';
      }
    }
    setText(verdictEl, 'verdict', v);
    verdictEl.className = 'verdict' + (mode === 'done' ? ' done' : (mode === 'running' ? ' running' : ''));
  }

  /* ---------------- 主循环 (独立 rAF, 时间单位秒) ---------------- */
  var lastNow = performance.now();
  function frame(now) {
    var dt = Math.min(Math.max((now - lastNow) / 1000, 0), 0.1);
    lastNow = now;
    wallTime += dt;
    if (mode === 'running') {
      t += dt * speed;
      animTime += dt * speed;
      if (t >= T_INJ) { t = T_INJ; mode = 'done'; btnFillLabel.textContent = '再次充填'; }
    }
    var ss = states();
    renderDynamic(ss);
    updateUI(ss);
    positionCard();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  recomputeRanks();
  selectCavity(-1);

  /* 轻量调试/自动化钩子 (不影响界面) */
  window.__runnerSim = {
    getTransform: function () {
      return { x: viewport.x, y: viewport.y, s: viewport.scale.x, w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 };
    },
    worldToScreen: function (wx, wy) {
      var t = this.getTransform();
      return { x: t.x + wx * t.s, y: t.y + wy * t.s };
    },
    select: selectCavity,
    getState: function () {
      return { mode: mode, t: t, order: order.map(function (o) { return { i: o.i, rank: CAV[o.i].rank, R: o.R, tau: o.tau }; }) };
    }
  };
})();
