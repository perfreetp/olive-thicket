/* ============================================================
 * 根构型剖面仪 — Konva 视图 / 交互 / 实时读数
 * 依赖：Konva 10 UMD、js/model.js（window.RP）
 * ============================================================ */
(function () {
  'use strict';

  if (!window.Konva || !window.RP) {
    var el = document.getElementById('hudTheta');
    if (el) el.textContent = 'Konva 未加载';
    return;
  }

  var Konva = window.Konva;
  var RP = window.RP;
  var $ = function (id) { return document.getElementById(id); };
  var TAU = Math.PI * 2;
  var FONT = '"Segoe UI","Microsoft YaHei","PingFang SC",system-ui,sans-serif';

  /* ---------------- 常量与状态 ---------------- */
  var DEFAULT_SLICE = 70;
  var DEFAULT_COMP_CENTER = 26;
  var COMP_THICK = 12;
  var MAX_PEEL = 1.15; // 最大掰开角 rad（约 66°）

  function compFromCenter(c) {
    return { center: c, thick: COMP_THICK, top: c - COMP_THICK / 2, bottom: c + COMP_THICK / 2 };
  }

  var state = {
    sliceCm: DEFAULT_SLICE,
    comp: compFromCenter(DEFAULT_COMP_CENTER),
    seed: (Math.random() * 1e9) | 0,
    showPores: true,
    showMoist: true,
    showAnnot: true,
    drag: null
  };

  var peel = []; // 每个一级侧根的掰角弹簧状态 {a, v, drag}
  var pores = RP.buildPores(state.seed);
  var noise = RP.makeNoise2D(state.seed + 12345);
  var model = RP.buildRoots(state.seed, state.comp);

  function resetPeelStates() {
    peel = model.laterals.map(function () { return { a: 0, v: 0, drag: false }; });
  }
  resetPeelStates();

  var smooth = { theta: null, rld: null };

  /* ---------------- 布局（数据 cm 坐标 → 像素） ---------------- */
  var L = null;
  function computeLayout() {
    var soilEl = $('soilStage'), rootEl = $('rootStage');
    var sw = soilEl.clientWidth || 820;
    var sh = soilEl.clientHeight || 720;
    var rw = rootEl.clientWidth || 820;
    var rh = rootEl.clientHeight || 720;

    var yTop = 44;
    var stageH = Math.min(sh, rh);
    var stripH = RP.clamp(sh * 0.135, 72, 96);
    var H = Math.max(170, stageH - yTop - stripH - 46);
    var yBot = yTop + H;
    var SY = H / RP.DMAX;

    var colW = Math.max(220, Math.min(296, sw * 0.44));
    var colX0 = 60 + Math.max(0, (sw - 60 - 26 - colW) / 2);
    var colX1 = colX0 + colW;

    var stripW = colW, stripX = colX0;
    var stripY = sh - stripH - 20;

    var crownX = rw * 0.44;
    var SX = Math.min((crownX - 28) / 48, (rw - crownX - 28) / 48);
    SX = Math.max(3.4, SX);

    L = {
      sw: sw, sh: sh, rw: rw, rh: rh,
      yTop: yTop, yBot: yBot, H: H, SY: SY,
      colX0: colX0, colX1: colX1, colW: colW,
      stripX: stripX, stripY: stripY, stripW: stripW, stripH: stripH,
      crownX: crownX, SX: SX
    };
  }
  function mapY(d) { return L.yTop + d * L.SY; }
  function mapRootX(x) { return L.crownX + x * L.SX; }
  function dFromY(y) { return RP.clamp((y - L.yTop) / L.SY, 0, RP.DMAX); }
  function inComp(d) { return d >= state.comp.top && d <= state.comp.bottom; }

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ---------------- Konva 舞台与图层 ---------------- */
  var soilStage = new Konva.Stage({ container: 'soilStage', width: 800, height: 700 });
  var rootStage = new Konva.Stage({ container: 'rootStage', width: 800, height: 700 });

  var soilLayer = new Konva.Layer(); soilStage.add(soilLayer);
  var stripLayer = new Konva.Layer(); soilStage.add(stripLayer);
  var bandLayer = new Konva.Layer(); soilStage.add(bandLayer);
  var soilSliceLayer = new Konva.Layer(); soilStage.add(soilSliceLayer);

  var rootCompLayer = new Konva.Layer(); rootStage.add(rootCompLayer);
  var rootLayer = new Konva.Layer(); rootStage.add(rootLayer);
  var annotLayer = new Konva.Layer(); rootStage.add(annotLayer);
  var rootSliceLayer = new Konva.Layer(); rootStage.add(rootSliceLayer);

  /* ---------------- 左：土壤柱场景（含水率热力 + 孔隙网络） ---------------- */
  function drawSoil(ctx) {
    var c = state.comp;

    // 柱体投影
    ctx.save();
    rr(ctx, L.colX0 - 5, L.yTop - 6, L.colW + 10, L.H + 12, 14);
    ctx.fillStyle = 'rgba(58,36,18,0.16)';
    ctx.fill();
    ctx.restore();

    ctx.save();
    rr(ctx, L.colX0, L.yTop, L.colW, L.H, 10);
    ctx.clip();

    // 含水率分布热力网格
    if (state.showMoist) {
      var COLS = 16, ROWS = 64;
      var cw = L.colW / COLS, ch = L.H / ROWS;
      for (var r = 0; r < ROWS; r++) {
        var d = (r + 0.5) / ROWS * RP.DMAX;
        for (var ci = 0; ci < COLS; ci++) {
          var u = (ci + 0.5) / COLS;
          ctx.fillStyle = RP.moistureColor(RP.moistureAt(d, u, c, noise));
          ctx.fillRect(L.colX0 + ci * cw - 0.6, L.yTop + r * ch - 0.6, cw + 1.2, ch + 1.2);
        }
      }
    } else {
      var g = ctx.createLinearGradient(0, L.yTop, 0, L.yBot);
      g.addColorStop(0, '#9c6b3f');
      g.addColorStop(1, '#6b4426');
      ctx.fillStyle = g;
      ctx.fillRect(L.colX0, L.yTop, L.colW, L.H);
    }

    // 深度参考线
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1;
    for (var dk = 10; dk < 100; dk += 10) {
      var yk = mapY(dk);
      ctx.beginPath(); ctx.moveTo(L.colX0, yk); ctx.lineTo(L.colX1, yk); ctx.stroke();
    }

    // 孔隙网络：孔喉 + 孔隙体
    if (state.showPores) {
      var ns = pores.nodes, es = pores.edges;
      ctx.lineCap = 'round';
      for (var e = 0; e < es.length; e++) {
        var ed = es[e], a = ns[ed.a], b = ns[ed.b];
        var shrink = (inComp(a.d) || inComp(b.d)) ? 0.55 : 1;
        var ax = L.colX0 + a.u * L.colW, ay = mapY(a.d);
        var bx = L.colX0 + b.u * L.colW, by = mapY(b.d);
        ctx.strokeStyle = 'rgba(30,18,9,' + (0.30 + ed.w * 0.12).toFixed(3) + ')';
        ctx.lineWidth = Math.max(0.6, ed.w * (a.ru + b.ru) * L.colW * 0.10 * shrink);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      }
      for (var n = 0; n < ns.length; n++) {
        var nd = ns[n];
        var px = L.colX0 + nd.u * L.colW, py = mapY(nd.d);
        var rad = nd.ru * L.colW * 0.62 * (inComp(nd.d) ? 0.55 : 1);
        ctx.beginPath(); ctx.arc(px, py, rad, 0, TAU);
        ctx.fillStyle = 'rgba(30,18,9,0.72)'; ctx.fill();
        var th = RP.moistureAt(nd.d, nd.u, c, noise);
        if (th > 0.36) {
          ctx.beginPath(); ctx.arc(px, py, rad * 0.68, 0, TAU);
          ctx.fillStyle = RP.moistureColor(th, 0.45); ctx.fill();
        }
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = 'rgba(15,8,4,0.8)';
        ctx.stroke();
        if (nd.ch) {
          ctx.beginPath(); ctx.arc(px - rad * 0.25, py - rad * 0.25, Math.max(0.8, rad * 0.28), 0, TAU);
          ctx.fillStyle = 'rgba(255,235,200,0.15)'; ctx.fill();
        }
      }
    }
    ctx.restore();

    // 柱边框
    rr(ctx, L.colX0, L.yTop, L.colW, L.H, 10);
    ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(74,47,24,0.95)'; ctx.stroke();

    // 地表草茬
    var tuftRnd = RP.mulberry32(state.seed ^ 0x77);
    ctx.strokeStyle = '#5d8a3e'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    for (var t = 0; t < 16; t++) {
      var tx = L.colX0 + 10 + tuftRnd() * (L.colW - 20);
      var th2 = 6 + tuftRnd() * 8;
      ctx.beginPath();
      ctx.moveTo(tx, L.yTop + 1);
      ctx.quadraticCurveTo(tx + (tuftRnd() - 0.5) * 5, L.yTop - th2 * 0.6,
                           tx + (tuftRnd() - 0.5) * 8, L.yTop - th2);
      ctx.stroke();
    }
  }

  var soilShape = new Konva.Shape({ listening: false, sceneFunc: function (ctx) { drawSoil(ctx); } });
  soilLayer.add(soilShape);

  // 深度刻度
  var axisTicks = [];
  for (var ad = 0; ad <= 100; ad += 10) {
    var tickLine = new Konva.Line({ points: [0, 0, 6, 0], stroke: '#7c8aa0', strokeWidth: 1.2, listening: false });
    var tickLab = new Konva.Text({ text: String(ad), fontSize: 11, fill: '#64748b', fontFamily: FONT, align: 'right', width: 40, listening: false });
    soilLayer.add(tickLine, tickLab);
    axisTicks.push({ d: ad, line: tickLine, text: tickLab });
  }
  var axisTitle = new Konva.Text({ text: '深度 Depth (cm)', fontSize: 12, fontStyle: 'bold', fill: '#475569', fontFamily: FONT, align: 'center', listening: false });
  soilLayer.add(axisTitle);

  /* ---------------- 左：切片横断面小窗 ---------------- */
  function drawStrip(ctx) {
    var x = L.stripX, y = L.stripY, w = L.stripW, h = L.stripH, d = state.sliceCm;
    rr(ctx, x, y, w, h, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.94)'; ctx.fill();
    ctx.lineWidth = 1.2; ctx.strokeStyle = '#c3cedb'; ctx.stroke();

    var pad = 10, innerX = x + pad, innerW = w - pad * 2;
    var cellY = y + 24, cellH = h - 34;

    var N = 36, cw = innerW / N;
    for (var i = 0; i < N; i++) {
      var u = (i + 0.5) / N;
      ctx.fillStyle = RP.moistureColor(RP.moistureAt(d, u, state.comp, noise), 0.92);
      ctx.fillRect(innerX + i * cw, cellY, cw + 0.5, cellH);
    }

    if (state.showPores) {
      var win = 3.5;
      for (var n = 0; n < pores.nodes.length; n++) {
        var nd = pores.nodes[n];
        if (Math.abs(nd.d - d) > win) continue;
        var px = innerX + nd.u * innerW;
        var py = cellY + ((nd.d - (d - win)) / (2 * win)) * cellH;
        var rad = Math.max(2.2, nd.ru * L.colW * 0.95);
        ctx.beginPath(); ctx.arc(px, py, rad, 0, TAU);
        ctx.fillStyle = 'rgba(24,14,7,0.80)'; ctx.fill();
        var th = RP.moistureAt(nd.d, nd.u, state.comp, noise);
        if (th > 0.33) {
          ctx.beginPath(); ctx.arc(px, py, rad * 0.62, 0, TAU);
          ctx.fillStyle = RP.moistureColor(th, 0.55); ctx.fill();
        }
      }
    }

    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(8,145,178,0.9)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(innerX, cellY + cellH / 2); ctx.lineTo(innerX + innerW, cellY + cellH / 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  var stripShape = new Konva.Shape({ listening: false, sceneFunc: function (ctx) { drawStrip(ctx); } });
  stripLayer.add(stripShape);
  var stripTitle = new Konva.Text({ fontSize: 13, fontStyle: 'bold', fill: '#334155', fontFamily: FONT, listening: false });
  stripLayer.add(stripTitle);
  var stripCap = new Konva.Text({ fontSize: 10.5, fill: '#7c8aa0', fontFamily: FONT, align: 'right', listening: false });
  stripLayer.add(stripCap);

  /* ---------------- 左：压实耕作层（可拖动带状层） ---------------- */
  var bandRect = { x: 0, y: 0, w: 0, h: 0 };
  var compFill = new Konva.Rect({ cornerRadius: 7, fill: 'rgba(154,106,53,0.32)', stroke: '#9a6a35', strokeWidth: 1.6, dash: [7, 5], listening: false });
  var compHatch = new Konva.Shape({
    listening: false,
    sceneFunc: function (ctx) {
      var b = bandRect;
      if (b.h <= 0) return;
      ctx.save();
      rr(ctx, b.x, b.y, b.w, b.h, 7); ctx.clip();
      ctx.strokeStyle = 'rgba(96,58,24,0.38)'; ctx.lineWidth = 1;
      var gap = 9;
      for (var x = b.x - b.h; x < b.x + b.w + b.h; x += gap) {
        ctx.beginPath(); ctx.moveTo(x, b.y + b.h); ctx.lineTo(x + b.h, b.y); ctx.stroke();
      }
      ctx.restore();
    }
  });
  var compHit = new Konva.Rect({ fill: 'rgba(0,0,0,0.001)', cursor: 'ns-resize' });
  var compTag = new Konva.Group({ listening: false });
  var compPill = new Konva.Rect({ width: 178, height: 26, cornerRadius: 13, fill: 'rgba(74,44,18,0.92)', stroke: '#e0b57e', strokeWidth: 1 });
  var compGrip = new Konva.Group();
  for (var gx = 0; gx < 2; gx++) for (var gy = 0; gy < 3; gy++) {
    compGrip.add(new Konva.Circle({ x: 11 + gx * 6, y: 8 + gy * 5, radius: 1.5, fill: '#e0b57e', listening: false }));
  }
  var compTagText = new Konva.Text({ x: 30, y: 6, fontSize: 12.5, fontStyle: 'bold', fill: '#ffe9c7', fontFamily: FONT });
  compTag.add(compPill, compGrip, compTagText);
  bandLayer.add(compFill, compHatch, compHit, compTag);
  compHit.on('pointerdown', function (e) {
    e.cancelBubble = true;
    beginDrag({ kind: 'comp', stage: soilStage }, e.evt);
  });

  /* ---------------- 右：压实层影响带 + 深度轴 ---------------- */
  var rootCompRect = new Konva.Rect({ fill: 'rgba(176,122,58,0.13)', stroke: 'rgba(154,106,53,0.85)', strokeWidth: 1.4, dash: [8, 6], listening: false });
  var rootCompLabel = new Konva.Text({ fontSize: 11.5, fontStyle: 'bold', fill: '#8a5a2b', fontFamily: FONT, shadowColor: 'rgba(255,255,255,0.9)', shadowBlur: 3, listening: false });
  rootCompLayer.add(rootCompRect, rootCompLabel);
  var rootAxis = [];
  for (var rad = 25; rad <= 100; rad += 25) {
    var rlab = new Konva.Text({ text: rad + ' cm', fontSize: 10.5, fill: '#9aa7b8', fontFamily: FONT, align: 'right', width: 44, listening: false });
    rootCompLayer.add(rlab);
    rootAxis.push({ d: rad, text: rlab });
  }
  var rootGrid = [];
  for (var gd = 0; gd <= 100; gd += 25) {
    var gl = new Konva.Line({ points: [0, 0, 10, 0], stroke: 'rgba(100,116,139,0.16)', strokeWidth: 1, listening: false });
    rootCompLayer.add(gl);
    rootGrid.push({ d: gd, line: gl });
  }

  /* ---------------- 右：根系节点 ---------------- */
  var GRADE_TAP = '#5f3a1c';
  var GRADE_L1 = '#c9772e';
  var GRADE_L2 = '#b98a4e';
  var TAP_SEG = 20;
  var tapSegs = [];
  for (var ti = 0; ti < TAP_SEG; ti++) {
    var tw = 8.2 * (1 - (ti / TAP_SEG) * 0.72);
    var tseg = new Konva.Line({
      stroke: GRADE_TAP, strokeWidth: tw, lineCap: 'round', lineJoin: 'round',
      listening: false, shadowColor: 'rgba(40,22,8,0.35)', shadowBlur: 3, shadowOffsetX: 0, shadowOffsetY: 1
    });
    rootLayer.add(tseg);
    tapSegs.push(tseg);
  }

  var latViews = [];
  function makeLatView(i) {
    var view = { subs: [], arcData: null };
    var main = new Konva.Line({
      stroke: GRADE_L1, strokeWidth: 4.4, lineCap: 'round', lineJoin: 'round',
      hitStrokeWidth: 20, cursor: 'grab',
      shadowColor: 'rgba(90,50,15,0.4)', shadowBlur: 3, shadowOffsetX: 0, shadowOffsetY: 1
    });
    main.on('pointerdown', function (e) { e.cancelBubble = true; startRootDrag(i, e.evt); });
    main.on('pointerenter', function () { rootStage.container().style.cursor = 'grab'; });
    main.on('pointerleave', function () { if (!state.drag) rootStage.container().style.cursor = 'default'; });
    rootLayer.add(main);
    view.main = main;

    var junc = new Konva.Circle({ radius: 4.8, fill: '#3f2712', stroke: '#f6e7c8', strokeWidth: 1.7, listening: false });
    rootLayer.add(junc);
    view.junc = junc;

    var ring = new Konva.Circle({ radius: 12, fill: 'rgba(245,158,11,0.16)', stroke: '#f59e0b', strokeWidth: 2.4, visible: false, listening: false });
    annotLayer.add(ring);
    view.ring = ring;

    var arc = new Konva.Shape({
      listening: false,
      sceneFunc: function (ctx) {
        var d = view.arcData;
        if (!d) return;
        var lo = Math.min(d.a0, d.a1), hi = Math.max(d.a0, d.a1);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(d.bx, d.by);
        ctx.arc(d.bx, d.by, d.r, lo, hi);
        ctx.closePath();
        ctx.fillStyle = 'rgba(245,158,11,0.14)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(d.bx, d.by, d.r, lo, hi);
        ctx.strokeStyle = '#d97706'; ctx.lineWidth = 2.2; ctx.stroke();
        ctx.restore();
      }
    });
    annotLayer.add(arc);
    view.arc = arc;

    var atxt = new Konva.Text({
      fontSize: 12.5, fontStyle: 'bold', fill: '#b45309', fontFamily: FONT, padding: 2,
      visible: false, listening: false, shadowColor: 'rgba(255,255,255,0.9)', shadowBlur: 3
    });
    annotLayer.add(atxt);
    view.atxt = atxt;
    return view;
  }
  for (var li = 0; li < model.laterals.length; li++) latViews.push(makeLatView(li));

  function syncSubs(view, n) {
    while (view.subs.length < n) {
      var ln = new Konva.Line({ stroke: GRADE_L2, strokeWidth: 1.9, lineCap: 'round', lineJoin: 'round', listening: false });
      rootLayer.add(ln);
      view.subs.push(ln);
    }
    while (view.subs.length > n) {
      var old = view.subs.pop();
      old.destroy();
    }
  }

  /* ---------------- 右：切片条套件（线 + 热区 + 标签） ---------------- */
  function makeSliceKit(layer, side) {
    var hit = new Konva.Line({ points: [0, 0, 10, 0], stroke: 'rgba(0,0,0,0)', strokeWidth: 1, hitStrokeWidth: 26, cursor: 'ns-resize' });
    var line = new Konva.Line({
      points: [0, 0, 10, 0], stroke: '#0e7490', strokeWidth: 2.4,
      shadowColor: '#22d3ee', shadowBlur: 7, shadowOpacity: 0.9, listening: false
    });
    var chip = new Konva.Group({ cursor: 'ns-resize' });
    var pill = new Konva.Rect({ width: 134, height: 28, cornerRadius: 14, fill: '#0e7490', stroke: '#67e8f9', strokeWidth: 1.2 });
    var dots = new Konva.Group();
    for (var dgx = 0; dgx < 2; dgx++) for (var dgy = 0; dgy < 3; dgy++) {
      dots.add(new Konva.Circle({ x: 11 + dgx * 6, y: 9 + dgy * 5, radius: 1.5, fill: '#a5f3fc', listening: false }));
    }
    var txt = new Konva.Text({ x: 28, y: 7, fontSize: 13, fontStyle: 'bold', fill: '#ecfeff', fontFamily: FONT, text: '' });
    chip.add(pill, dots, txt);
    layer.add(line, hit, chip);

    function down(e) { e.cancelBubble = true; beginDrag({ kind: 'slice', stage: layer.getStage() }, e.evt); }
    hit.on('pointerdown', down);
    chip.on('pointerdown', down);
    return { line: line, hit: hit, chip: chip, txt: txt, side: side };
  }
  var soilSliceKit = makeSliceKit(soilSliceLayer, 'right');
  var rootSliceKit = makeSliceKit(rootSliceLayer, 'left');

  /* ---------------- 几何变换 / 切片裁剪 ---------------- */
  function transformPoints(pts, alpha, bx, by) {
    var out = new Array(pts.length);
    var ca = Math.cos(alpha), sa = Math.sin(alpha);
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      var x = mapRootX(p.x), y = mapY(p.d);
      if (alpha !== 0) {
        var dx = x - bx, dy = y - by;
        x = bx + dx * ca - dy * sa;
        y = by + dx * sa + dy * ca;
      }
      out[i] = { x: x, y: y };
    }
    return out;
  }

  /* 只保留 y <= yCut（切片深度以上）的折线，跨切面处线性插值 */
  function clipAbove(pts, yCut) {
    var res = [];
    if (!pts.length) return res;
    var prev = pts[0], prevIn = prev.y <= yCut + 0.01;
    if (prevIn) res.push(prev);
    for (var i = 1; i < pts.length; i++) {
      var cur = pts[i], curIn = cur.y <= yCut + 0.01;
      if (prevIn && curIn) {
        res.push(cur);
      } else if (prevIn !== curIn) {
        var den = cur.y - prev.y;
        var t = den === 0 ? 0 : (yCut - prev.y) / den;
        res.push({ x: prev.x + (cur.x - prev.x) * t, y: yCut });
        if (curIn) res.push(cur);
      }
      prev = cur; prevIn = curIn;
    }
    return res;
  }

  function flatPoints(pts) {
    var a = [];
    for (var i = 0; i < pts.length; i++) a.push(pts[i].x, pts[i].y);
    return a;
  }

  function setLineClip(line, screenPts, yCut) {
    var clipped = clipAbove(screenPts, yCut);
    if (clipped.length >= 2) {
      line.visible(true);
      line.points(flatPoints(clipped));
    } else {
      line.visible(false);
    }
  }

  /* ---------------- 指针拖拽（切片 / 压实层 / 侧根掰开） ---------------- */
  function eventPos(stage, ev) {
    var rect = stage.container().getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  function beginDrag(drag, nativeEv) {
    state.drag = drag;
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragEnd);
    onDragMove({ clientX: nativeEv.clientX, clientY: nativeEv.clientY });
  }

  function onDragMove(ev) {
    var d = state.drag;
    if (!d) return;
    var p = eventPos(d.stage, ev);
    if (d.kind === 'slice') {
      state.sliceCm = dFromY(p.y);
      syncRangeUI();
    } else if (d.kind === 'comp') {
      var c = RP.clamp(dFromY(p.y), state.comp.thick / 2, RP.DMAX - state.comp.thick / 2);
      setCompCenter(c);
    } else if (d.kind === 'root') {
      var i = d.idx, lat = model.laterals[i], st = peel[i];
      if (!lat || !st) return;
      var bx = L.crownX, by = mapY(lat.attD);
      var phiPtr = Math.atan2(p.y - by, p.x - bx);
      var a0 = Math.atan2(Math.sin(lat.phi0) * L.SY, Math.cos(lat.phi0) * L.SX);
      var target = RP.clamp(RP.wrapAngle(phiPtr - a0), -MAX_PEEL, MAX_PEEL);
      st.drag = true;
      st.a += (target - st.a) * 0.55;
      st.v = 0;
    }
  }

  function onDragEnd() {
    var d = state.drag;
    if (d && d.kind === 'root' && peel[d.idx]) peel[d.idx].drag = false;
    state.drag = null;
    document.body.style.userSelect = '';
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragEnd);
    rootStage.container().style.cursor = 'default';
  }

  function startRootDrag(i, nativeEv) {
    if (!peel[i]) return;
    peel[i].drag = true;
    rootStage.container().style.cursor = 'grabbing';
    beginDrag({ kind: 'root', stage: rootStage, idx: i }, nativeEv);
  }

  /* ---------------- HTML 控件 ---------------- */
  function syncRangeUI() {
    $('sliceRange').value = String(state.sliceCm);
    $('sliceCtlVal').textContent = state.sliceCm.toFixed(1) + ' cm';
  }

  function setCompCenter(c) {
    state.comp = compFromCenter(c);
    $('compRange').value = String(c);
    $('compCtlVal').textContent = c.toFixed(0) + ' cm';
    model = RP.buildRoots(state.seed, state.comp);
    while (latViews.length < model.laterals.length) latViews.push(makeLatView(latViews.length));
    while (latViews.length > model.laterals.length) {
      var v = latViews.pop();
      v.main.destroy(); v.junc.destroy(); v.ring.destroy(); v.arc.destroy(); v.atxt.destroy();
      v.subs.forEach(function (s) { s.destroy(); });
    }
  }

  $('sliceRange').addEventListener('input', function (e) { state.sliceCm = parseFloat(e.target.value); });
  $('compRange').addEventListener('input', function (e) { setCompCenter(parseFloat(e.target.value)); });
  $('chkPores').addEventListener('change', function (e) { state.showPores = e.target.checked; });
  $('chkMoist').addEventListener('change', function (e) { state.showMoist = e.target.checked; });
  $('chkAnnot').addEventListener('change', function (e) { state.showAnnot = e.target.checked; });

  $('btnRegen').addEventListener('click', function () {
    state.seed = (Math.random() * 1e9) | 0;
    pores = RP.buildPores(state.seed);
    noise = RP.makeNoise2D(state.seed + 12345);
    model = RP.buildRoots(state.seed, state.comp);
    resetPeelStates();
  });

  $('btnResetPeel').addEventListener('click', function () {
    peel.forEach(function (st) { st.drag = false; st.v = 0; });
  });

  $('btnResetAll').addEventListener('click', function () {
    state.sliceCm = DEFAULT_SLICE;
    syncRangeUI();
    setCompCenter(DEFAULT_COMP_CENTER);
    state.showPores = state.showMoist = state.showAnnot = true;
    $('chkPores').checked = $('chkMoist').checked = $('chkAnnot').checked = true;
    peel.forEach(function (st) { st.drag = false; st.a = 0; st.v = 0; });
  });

  /* ---------------- 尺寸自适应 ---------------- */
  function resize() {
    computeLayout();
    soilStage.size({ width: $('soilStage').clientWidth, height: $('soilStage').clientHeight });
    rootStage.size({ width: $('rootStage').clientWidth, height: $('rootStage').clientHeight });
  }
  window.addEventListener('resize', resize);
  if (window.ResizeObserver) {
    var ro = new ResizeObserver(function () { resize(); });
    ro.observe($('soilStage'));
    ro.observe($('rootStage'));
  }
  resize();
  syncRangeUI();

  /* ---------------- 掰开扰动 → RLD 衰减 ---------------- */
  function peelMetrics() {
    var p = 0, maxDeg = 0;
    for (var i = 0; i < peel.length; i++) {
      var m = Math.abs(peel[i].a) / MAX_PEEL;
      p += m * m * 0.30;
      var deg = Math.abs(peel[i].a) * 180 / Math.PI;
      if (deg > maxDeg) maxDeg = deg;
    }
    return { penalty: Math.min(0.45, p), maxDeg: maxDeg };
  }

  function updateKit(k, w, y) {
    k.line.points([0, y, w, y]);
    k.hit.points([0, y, w, y]);
    k.chip.position({ x: k.side === 'right' ? w - 144 : 10, y: y - 14 });
    k.txt.text('切片 ' + state.sliceCm.toFixed(1) + ' cm');
  }

  /* ---------------- 每帧渲染 ---------------- */
  function render(time) {
    var yCut = mapY(state.sliceCm);

    // 左：深度刻度与标题
    for (var a = 0; a < axisTicks.length; a++) {
      var tk = axisTicks[a], y = mapY(tk.d);
      tk.line.points([L.colX0 - 7, y, L.colX0, y]);
      tk.text.position({ x: L.colX0 - 50, y: y - 7 });
    }
    axisTitle.setAttrs({ x: L.colX0, y: L.yTop - 30, width: L.colW, align: 'center' });

    // 左：切片横断面标题
    stripTitle.text('切片横断面 · 水平取样 @ ' + state.sliceCm.toFixed(1) + ' cm');
    stripTitle.position({ x: L.stripX, y: L.stripY - 21 });
    stripCap.setAttrs({
      x: L.stripX + 8, y: L.stripY + 4, width: L.stripW - 16, align: 'right',
      text: '孔隙断面投影 · 切片 ±3.5 cm', visible: state.showPores
    });

    // 左：压实层几何
    var bandY = mapY(state.comp.top);
    var bandH = (state.comp.bottom - state.comp.top) * L.SY;
    bandRect.x = L.colX0; bandRect.y = bandY; bandRect.w = L.colW; bandRect.h = bandH;
    compFill.position({ x: L.colX0, y: bandY });
    compFill.size({ width: L.colW, height: bandH });
    compHit.position({ x: L.colX0 - 12, y: bandY - 8 });
    compHit.size({ width: L.colW + 24, height: bandH + 16 });
    compTag.position({ x: L.colX0 + 8, y: bandY + 8 });
    compTagText.text('压实耕作层 · ' + state.comp.center.toFixed(0) + ' cm ↕');

    // 右：压实影响带与深度刻度
    rootCompRect.position({ x: 0, y: bandY });
    rootCompRect.size({ width: L.rw, height: bandH });
    rootCompLabel.text('压实耕作层影响带 · ' + state.comp.center.toFixed(0) + ' cm');
    rootCompLabel.position({ x: 12, y: bandY + 5 });
    for (var ra = 0; ra < rootAxis.length; ra++) {
      rootAxis[ra].text.position({ x: L.rw - 48, y: mapY(rootAxis[ra].d) - 7 });
    }
    for (var rg = 0; rg < rootGrid.length; rg++) {
      var gy = mapY(rootGrid[rg].d);
      rootGrid[rg].line.points([0, gy, L.rw, gy]);
    }

    // 切片条
    updateKit(soilSliceKit, L.sw, yCut);
    updateKit(rootSliceKit, L.rw, yCut);

    // 主根分段（逐段裁剪，保留粗细渐变）
    for (var ti2 = 0; ti2 < TAP_SEG; ti2++) {
      var p0 = model.tap[ti2], p1 = model.tap[ti2 + 1];
      var tapScreen = [
        { x: mapRootX(p0.x), y: mapY(p0.d) },
        { x: mapRootX(p1.x), y: mapY(p1.d) }
      ];
      setLineClip(tapSegs[ti2], tapScreen, yCut);
    }

    // 一级侧根 + 二级侧根 + 掰开标注
    var activeIdx = -1;
    for (var i = 0; i < model.laterals.length; i++) {
      var lat = model.laterals[i];
      var st = peel[i];
      var view = latViews[i];
      if (!view || !st) continue;

      var bx = L.crownX, by = mapY(lat.attD);
      var alpha = st.a;
      var juncVisible = lat.attD <= state.sliceCm + 0.5;

      setLineClip(view.main, transformPoints(lat.pts, alpha, bx, by), yCut);
      var emphasizing = (state.drag && state.drag.kind === 'root' && state.drag.idx === i) || Math.abs(alpha) > 0.05;
      view.main.strokeWidth(emphasizing ? 5.8 : 4.4);

      view.junc.visible(juncVisible);
      view.junc.position({ x: bx, y: by });

      syncSubs(view, lat.subs.length);
      for (var s = 0; s < lat.subs.length; s++) {
        setLineClip(view.subs[s], transformPoints(lat.subs[s].pts, alpha, bx, by), yCut);
      }

      var deg = Math.abs(alpha) * 180 / Math.PI;
      if (deg > 1.5) activeIdx = i;
      if (state.showAnnot && juncVisible && Math.abs(alpha) > 0.035) {
        var a0 = Math.atan2(Math.sin(lat.phi0) * L.SY, Math.cos(lat.phi0) * L.SX);
        var a1 = a0 + alpha;
        view.arcData = { bx: bx, by: by, r: 26, a0: a0, a1: a1 };
        view.arc.visible(true);
        view.ring.visible(true);
        view.ring.position({ x: bx, y: by });
        view.ring.radius(11 + 2.5 * Math.sin(time * 7));
        view.atxt.visible(true);
        view.atxt.text(deg.toFixed(0) + '°');
        var mid = (a0 + a1) / 2;
        view.atxt.position({
          x: bx + Math.cos(mid) * 46 - 14,
          y: by + Math.sin(mid) * 46 - 10
        });
      } else {
        view.arc.visible(false);
        view.ring.visible(false);
        view.atxt.visible(false);
        view.arcData = null;
      }
    }

    // 顶部读数（轻量 EMA 平滑，保证拖动时连续稳定）
    var thetaRaw = RP.sliceMoisture(state.sliceCm, state.comp, noise);
    var rldRaw = RP.rldAt(model, state.sliceCm);
    if (smooth.theta === null) { smooth.theta = thetaRaw; smooth.rld = rldRaw; }
    smooth.theta += (thetaRaw - smooth.theta) * 0.4;
    smooth.rld += (rldRaw - smooth.rld) * 0.35;

    var pm = peelMetrics();
    var rldShown = smooth.rld * (1 - pm.penalty);

    $('hudDepth').textContent = state.sliceCm.toFixed(1);
    $('hudDepthBar').style.width = state.sliceCm + '%';
    $('hudTheta').textContent = (smooth.theta * 100).toFixed(1);
    $('hudThetaBar').style.width = RP.clamp((smooth.theta - 0.10) / 0.42 * 100, 2, 100) + '%';
    $('hudRld').textContent = rldShown.toFixed(2);
    $('hudRldBar').style.width = RP.clamp(rldShown / 5 * 100, 2, 100) + '%';
    $('hudPeelDeg').textContent = pm.maxDeg.toFixed(0);
    $('hudPeelPen').textContent = '−' + (pm.penalty * 100).toFixed(0) + '%';
    $('hudPeelBar').style.width = RP.clamp(pm.penalty / 0.45 * 100, 0, 100) + '%';

    var ro = $('peelReadout');
    if (state.drag && state.drag.kind === 'root') {
      var di = state.drag.idx, dst = peel[di], dl = model.laterals[di];
      ro.textContent = '正在掰开 一级侧根 #' + (di + 1) + '：连接点位于主根 ' +
        dl.attD.toFixed(1) + ' cm 深处，掰开角 ' +
        (Math.abs(dst.a) * 180 / Math.PI).toFixed(0) + '°，RLD 随角度增大而下降';
    } else if (pm.maxDeg > 1.5 && activeIdx >= 0) {
      ro.textContent = '一级侧根 #' + (activeIdx + 1) + ' 弹性回位中：当前掰角 ' +
        pm.maxDeg.toFixed(0) + '°，松手后弹回原角度';
    } else {
      ro.textContent = '连接点观察：抓住橙色一级侧根拖动，可绕主根连接点掰开；角度越大，RLD 读数越小';
    }

    soilStage.batchDraw();
    rootStage.batchDraw();
  }

  /* ---------------- 弹簧动画主循环 ---------------- */
  var lastT = performance.now();
  function tick(now) {
    var dt = Math.min(0.033, (now - lastT) / 1000);
    lastT = now;
    for (var i = 0; i < peel.length; i++) {
      var st = peel[i];
      if (!st.drag) {
        var k = 120, c = 13; // 欠阻尼弹簧 → 弹回带轻微过冲
        st.v += (-k * st.a - c * st.v) * dt;
        st.a += st.v * dt;
        if (Math.abs(st.a) < 0.0006 && Math.abs(st.v) < 0.008) { st.a = 0; st.v = 0; }
      }
    }
    render(now / 1000);
    requestAnimationFrame(tick);
  }
  /* ---------------- 调试 / 自动化验证钩子 ---------------- */
  window.RPApp = {
    get state() { return state; },
    get model() { return model; },
    get peel() { return peel; },
    layout: function () { return L; },
    setSlice: function (v) { state.sliceCm = RP.clamp(v, 0, RP.DMAX); syncRangeUI(); },
    setComp: function (c) { setCompCenter(c); },
    resetPeel: function () { peel.forEach(function (st) { st.drag = false; st.a = 0; st.v = 0; }); },
    snapshots: function () {
      var pm = peelMetrics();
      return {
        depth: state.sliceCm,
        theta: $('hudTheta').textContent,
        rld: $('hudRld').textContent,
        peelDeg: $('hudPeelDeg').textContent,
        peelPen: $('hudPeelPen').textContent,
        maxPeel: pm.maxDeg,
        penalty: pm.penalty,
        laterals: model.laterals.length,
        subs: model.laterals.reduce(function (n, l) { return n + l.subs.length; }, 0)
      };
    }
  };

  requestAnimationFrame(tick);
})();
