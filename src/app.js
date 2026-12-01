/* app.js — 野战阵地视域覆盖平面图（Konva）
 * 依赖：Konva 9、polygon-clipping（Martinez 真实多边形并集）、coverage.js、charts.js */
(function () {
  'use strict';

  var C = window.Coverage;
  var pc = window.polygonClipping;
  var K = window.Konva;
  if (!C || !pc || !K) {
    document.body.innerHTML = '<p style="color:#fff;padding:40px">依赖库加载失败，请确认 vendor/ 下的 konva 与 polygon-clipping 文件存在。</p>';
    return;
  }

  var FIELD = C.FIELD;
  var TERRAIN = C.createTerrain();

  /* ---------------- 预置两组阵位（数值已经 test/verify.js 校验） ---------------- */
  function makePreset(key) {
    if (key === 'A') {
      return [
        { id: 'A1', name: '甲·主站', color: '#f59e0b', x: 560, y: 700, az: 180, azWidth: 84, range: 620, h: 6, elMin: -12, elMax: 28 },
        { id: 'A2', name: '乙·南站', color: '#38bdf8', x: 330, y: 1000, az: 100, azWidth: 90, range: 600, h: 7, elMin: -10, elMax: 25 },
        { id: 'A3', name: '丙·北站', color: '#a78bfa', x: 300, y: 420, az: 352, azWidth: 70, range: 520, h: 6, elMin: -12, elMax: 26 }
      ];
    }
    return [
      { id: 'A1', name: '甲·主站', color: '#f59e0b', x: 820, y: 202, az: 180, azWidth: 84, range: 620, h: 5, elMin: -12, elMax: 28 },
      { id: 'A2', name: '乙·东站', color: '#38bdf8', x: 1452, y: 700, az: 258, azWidth: 76, range: 560, h: 7, elMin: -10, elMax: 25 },
      { id: 'A3', name: '丙·西南站', color: '#a78bfa', x: 210, y: 830, az: 44, azWidth: 70, range: 520, h: 6, elMin: -12, elMax: 26 }
    ];
  }

  var state = {
    antennas: makePreset('A'),
    selectedId: 'A1',
    presetKey: 'A',
    showUnion: true,
    showMarks: true,
    showLabels: true
  };
  var view = { s: 1, ox: 0, oy: 0 };
  var results = {};
  var unionResult = null;
  var unionArea = 0;
  var ui = { drag: null, pan: null, raf: false };

  /* ---------------- DOM ---------------- */
  var $ = function (id) { return document.getElementById(id); };
  var container = $('stageContainer');
  var profCanvas = $('profCanvas');
  var maskCanvas = $('maskCanvas');

  /* ---------------- Konva 场景 ---------------- */
  var stage = new K.Stage({ container: container, width: container.clientWidth || 1200, height: container.clientHeight || 800 });
  var layer = new K.Layer();
  stage.add(layer);
  var world = new K.Group();
  layer.add(world);
  var gBase = new K.Group(), gCoverage = new K.Group(), gTerrain = new K.Group(),
      gLabels = new K.Group(), gUnion = new K.Group(), gAnt = new K.Group(), gOverlay = new K.Group();
  [gBase, gCoverage, gTerrain, gLabels, gUnion, gAnt, gOverlay].forEach(function (g) { world.add(g); });

  function flatPoints(ring) {
    var pts = [];
    for (var i = 0; i < ring.length; i++) {
      var p = ring[i];
      if (Array.isArray(p)) pts.push(p[0], p[1]);       // [x, y] 环
      else pts.push(p.x, p.y);                          // {x, y} 多边形
    }
    return pts;
  }

  /** 带底色牌的地图标注（避免 Konva 粗描边压住文字填充） */
  function addMapLabel(group, x, y, text, color, plate) {
    var lines = String(text).split('\n');
    var w = 252, h = 12 + lines.length * 19;
    group.add(new K.Rect({
      x: x - w / 2, y: y - h / 2, width: w, height: h, cornerRadius: 9,
      fill: plate || 'rgba(248,243,230,0.88)', stroke: 'rgba(120,105,70,0.45)', strokeWidth: 1
    }));
    group.add(new K.Text({
      x: x - w / 2, y: y - h / 2 + 7, width: w, align: 'center',
      text: text, fontSize: 14.5, fontStyle: 'bold', fill: color || '#3d2f14'
    }));
  }

  function fitView() {
    var cw = container.clientWidth, ch = container.clientHeight;
    view.s = Math.min(cw / FIELD.w, ch / FIELD.h) * 0.96;
    view.ox = (cw - FIELD.w * view.s) / 2;
    view.oy = (ch - FIELD.h * view.s) / 2;
    applyView();
  }
  function applyView() { world.scale({ x: view.s, y: view.s }); world.position({ x: view.ox, y: view.oy }); }
  function toWorld(p) { return { x: (p.x - view.ox) / view.s, y: (p.y - view.oy) / view.s }; }
  function toScreen(w) { return { x: w.x * view.s + view.ox, y: w.y * view.s + view.oy }; }

  /* ---------------- 静态底图：场地 / 网格 / 指北针 / 比例尺 ---------------- */
  function buildBase() {
    gBase.add(new K.Rect({
      x: 0, y: 0, width: FIELD.w, height: FIELD.h, fill: '#ece5d0',
      stroke: '#7d7458', strokeWidth: 3, shadowColor: 'rgba(0,0,0,0.28)', shadowBlur: 20, shadowOffsetY: 6
    }));
    // 网格 100m
    for (var x = 0; x <= FIELD.w; x += 100) {
      var major = x % 500 === 0;
      gBase.add(new K.Line({ points: [x, 0, x, FIELD.h], stroke: major ? 'rgba(96,86,54,0.34)' : 'rgba(110,100,70,0.16)', strokeWidth: major ? 1.6 : 1 }));
      if (major && x > 0 && x < FIELD.w) {
        gBase.add(new K.Text({ x: x + 5, y: 8, text: String(x), fontSize: 13, fill: '#9a8f6d', fontFamily: 'Consolas, monospace' }));
      }
    }
    for (var y = 0; y <= FIELD.h; y += 100) {
      var majorY = y % 500 === 0;
      gBase.add(new K.Line({ points: [0, y, FIELD.w, y], stroke: majorY ? 'rgba(96,86,54,0.34)' : 'rgba(110,100,70,0.16)', strokeWidth: majorY ? 1.6 : 1 }));
      if (majorY && y > 0 && y < FIELD.h) {
        gBase.add(new K.Text({ x: 6, y: y + 5, text: String(y), fontSize: 13, fill: '#9a8f6d', fontFamily: 'Consolas, monospace' }));
      }
    }
    gBase.add(new K.Text({
      x: FIELD.w / 2 - 260, y: 16, width: 520, align: 'center',
      text: '野战阵地平面图 · 场地 1600m × 1100m（方位角：正北 0°，顺时针）',
      fontSize: 19, fontStyle: 'bold', fill: '#6f6440',
      stroke: 'rgba(236,229,208,0.9)', strokeWidth: 5, lineJoin: 'round'
    }));
    // 指北针（右下）
    var nx = FIELD.w - 92, ny = FIELD.h - 96;
    gBase.add(new K.Circle({ x: nx, y: ny, radius: 36, fill: 'rgba(255,255,255,0.72)', stroke: '#6b6348', strokeWidth: 2 }));
    gBase.add(new K.Line({ points: [nx, ny - 24, nx + 9, ny + 12, nx, ny + 5, nx - 9, ny + 12], closed: true, fill: '#b3402e', stroke: '#7e2a1d', strokeWidth: 1.5 }));
    gBase.add(new K.Text({ x: nx - 40, y: ny - 58, width: 80, align: 'center', text: 'N 北', fontSize: 17, fontStyle: 'bold', fill: '#5c5438' }));
    // 比例尺 200m（右下，指北针左侧）
    var sx = FIELD.w - 330, sy = FIELD.h - 40;
    gBase.add(new K.Rect({ x: sx, y: sy, width: 100, height: 9, fill: '#2f2b1e' }));
    gBase.add(new K.Rect({ x: sx + 100, y: sy, width: 100, height: 9, fill: '#f5efdc', stroke: '#2f2b1e', strokeWidth: 1.5 }));
    gBase.add(new K.Text({ x: sx - 4, y: sy - 18, text: '0', fontSize: 13, fill: '#5c5438', fontFamily: 'Consolas, monospace' }));
    gBase.add(new K.Text({ x: sx + 150, y: sy - 18, text: '200 m', fontSize: 13, fill: '#5c5438', fontFamily: 'Consolas, monospace' }));
  }

  /* ---------------- 静态地形 ---------------- */
  function polyCentroid(poly) {
    var x = 0, y = 0;
    poly.forEach(function (p) { x += p.x; y += p.y; });
    return { x: x / poly.length, y: y / poly.length };
  }
  function scaledPoly(poly, cx, cy, k) {
    return poly.map(function (p) { return { x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k }; });
  }
  function buildTerrain() {
    TERRAIN.forEach(function (o) {
      gTerrain.add(new K.Line({
        points: flatPoints(o.poly), closed: true, fill: o.fill, stroke: o.stroke, strokeWidth: 2.5,
        shadowColor: 'rgba(50,35,10,0.4)', shadowBlur: 10, shadowOffsetX: 4, shadowOffsetY: 5, opacity: 0.97
      }));
      if (o.kind === 'ridge') {
        var eL = { x: Math.cos(o.phi), y: Math.sin(o.phi) };
        var eW = { x: -Math.sin(o.phi), y: Math.cos(o.phi) };
        var hl = o.length / 2 - 26, hw = o.width / 2;
        [-0.66, -0.33, 0.33, 0.66].forEach(function (q) {
          var b = q * hw;
          var a1 = { x: o.cx + eL.x * (-hl) + eW.x * b, y: o.cy + eL.y * (-hl) + eW.y * b };
          var a2 = { x: o.cx + eL.x * hl + eW.x * b, y: o.cy + eL.y * hl + eW.y * b };
          gTerrain.add(new K.Line({ points: [a1.x, a1.y, a2.x, a2.y], stroke: o.contour, strokeWidth: 1.6 }));
        });
        var cb1 = { x: o.cx - eL.x * hl, y: o.cy - eL.y * hl };
        var cb2 = { x: o.cx + eL.x * hl, y: o.cy + eL.y * hl };
        gTerrain.add(new K.Line({ points: [cb1.x, cb1.y, cb2.x, cb2.y], stroke: 'rgba(74,52,20,0.85)', strokeWidth: 2.2, dash: [12, 9] }));
      } else if (o.kind === 'mound') {
        var c0 = polyCentroid(o.poly);
        [0.62, 0.3].forEach(function (k) {
          gTerrain.add(new K.Line({ points: flatPoints(scaledPoly(o.poly, c0.x, c0.y, k)), closed: true, stroke: o.contour, strokeWidth: 1.6 }));
        });
      } else {
        var cb = polyCentroid(o.poly);
        gTerrain.add(new K.Line({ points: flatPoints(scaledPoly(o.poly, cb.x, cb.y, 0.72)), closed: true, stroke: o.roof, strokeWidth: 1.6 }));
      }
      var c = polyCentroid(o.poly);
      var lp = o.labelPos || c;
      addMapLabel(
        gLabels, lp.x, lp.y,
        o.name + '\n高 ' + o.height + ' m',
        o.kind === 'building' ? '#1f2c44' : '#47340f'
      );
    });
    gLabels.visible(state.showLabels);
  }

  /* ---------------- 动态渲染 ---------------- */
  function selectedAnt() { return state.antennas.filter(function (a) { return a.id === state.selectedId; })[0] || state.antennas[0]; }

  function computeAll() {
    results = {};
    state.antennas.forEach(function (a) { results[a.id] = C.computeStation(a, TERRAIN, FIELD); });
    try {
      unionResult = pc.union.apply(null, state.antennas.map(function (a) { return [results[a.id].ring]; }));
      unionArea = 0;
      unionResult.forEach(function (poly) {
        poly.forEach(function (ring, ri) {
          unionArea += (ri === 0 ? 1 : -1) * C.ringArea(C.normalizeRing(ring));
        });
      });
    } catch (err) { unionResult = null; unionArea = 0; }
  }

  function drawSectors() {
    gCoverage.destroyChildren();
    var ordered = state.antennas.slice().sort(function (a, b) {
      return (a.id === state.selectedId ? 1 : 0) - (b.id === state.selectedId ? 1 : 0);
    });
    ordered.forEach(function (a) {
      var st = results[a.id];
      var sel = a.id === state.selectedId;
      gCoverage.add(new K.Line({
        points: flatPoints(st.ring), closed: true,
        fill: a.color, fillOpacity: sel ? 0.34 : 0.20,
        stroke: a.color, strokeWidth: sel ? 2.4 : 1.4, strokeOpacity: 0.95,
        perfectDrawEnabled: false
      }));
    });
  }

  function drawUnion() {
    gUnion.destroyChildren();
    if (!state.showUnion || !unionResult) return;
    unionResult.forEach(function (poly) {
      poly.forEach(function (ring) {
        var norm = C.normalizeRing(ring);
        var pts = flatPoints(norm);
        gUnion.add(new K.Line({ points: pts, closed: true, stroke: '#00e5ff', strokeWidth: 10, opacity: 0.16, lineJoin: 'round', perfectDrawEnabled: false }));
        gUnion.add(new K.Line({
          points: pts, closed: true, stroke: '#27e6ff', strokeWidth: 3.2, lineJoin: 'round',
          shadowColor: '#00e5ff', shadowBlur: 14, perfectDrawEnabled: false
        }));
      });
    });
    // 边界说明牌
    gUnion.add(new K.Rect({ x: FIELD.w - 492, y: 58, width: 482, height: 30, cornerRadius: 8, fill: 'rgba(248,243,230,0.88)', stroke: 'rgba(14,116,144,0.4)' }));
    gUnion.add(new K.Text({
      x: FIELD.w - 486, y: 64, width: 470, align: 'center',
      text: '青色亮线＝多站视域并集边界（Martinez 真实几何求交）',
      fontSize: 13.5, fontStyle: 'bold', fill: '#0e7490'
    }));
  }

  function drawAntennas() {
    gAnt.destroyChildren();
    state.antennas.forEach(function (a) {
      var sel = a.id === state.selectedId;
      var d = C.azDir(a.az);
      var p = { x: -d.y, y: d.x };
      var g = new K.Group({ x: a.x, y: a.y });
      if (sel) g.add(new K.Circle({ radius: 22, stroke: a.color, strokeWidth: 3, dash: [7, 6], opacity: 0.95 }));
      g.add(new K.Circle({ radius: 12, x: 2, y: 3, fill: 'rgba(0,0,0,0.35)' }));
      g.add(new K.Circle({ radius: 11, fill: '#101a2e', stroke: '#ffffff', strokeWidth: 2.2 }));
      g.add(new K.Line({ points: [-d.x * 15, -d.y * 15, d.x * 26, d.y * 26], stroke: a.color, strokeWidth: 4.5, lineCap: 'round' }));
      [[-9, 9], [3, 7.5], [15, 5.5]].forEach(function (t) {
        var tt = t[0], hl = t[1];
        g.add(new K.Line({
          points: [d.x * tt - p.x * hl, d.y * tt - p.y * hl, d.x * tt + p.x * hl, d.y * tt + p.y * hl],
          stroke: a.color, strokeWidth: 2.6, lineCap: 'round'
        }));
      });
      g.add(new K.Circle({ x: d.x * 26, y: d.y * 26, radius: 3.2, fill: a.color, stroke: '#fff', strokeWidth: 1 }));
      g.add(new K.Text({
        x: -70, y: -38, width: 140, align: 'center', text: a.id + ' ' + a.name,
        fontSize: 15, fontStyle: 'bold', fill: '#f4f8ff',
        stroke: 'rgba(8,14,28,0.92)', strokeWidth: 3.2, lineJoin: 'round'
      }));
      gAnt.add(g);
    });
  }

  function drawOverlay() {
    gOverlay.destroyChildren();
    var a = selectedAnt();
    var st = results[a.id];
    if (!st) return;
    var d = C.azDir(a.az);

    // 法线（贯穿前后的点划线 + 箭头）
    var L = Math.max(st.rCenter, 96);
    var tip = { x: a.x + d.x * L, y: a.y + d.y * L };
    var tail = { x: a.x - d.x * 34, y: a.y - d.y * 34 };
    gOverlay.add(new K.Line({ points: [tail.x, tail.y, tip.x, tip.y], stroke: a.color, strokeWidth: 2.4, dash: [16, 10], opacity: 0.95 }));
    var base = { x: tip.x - d.x * 17, y: tip.y - d.y * 17 };
    var perp = { x: -d.y, y: d.x };
    gOverlay.add(new K.Line({
      points: [tip.x, tip.y, base.x + perp.x * 9, base.y + perp.y * 9, base.x - perp.x * 9, base.y - perp.y * 9],
      closed: true, fill: a.color, stroke: '#ffffff', strokeWidth: 1.2
    }));

    // 旋转手柄
    var hx = a.x + d.x * 56, hy = a.y + d.y * 56;
    gOverlay.add(new K.Circle({ x: hx, y: hy, radius: 11, fill: '#ffffff', stroke: a.color, strokeWidth: 3 }));
    gOverlay.add(new K.Text({ x: hx - 11, y: hy - 8, width: 22, align: 'center', text: '转', fontSize: 12, fontStyle: 'bold', fill: a.color }));

    // 当前方位遮蔽最高点标记 + 遮蔽视线
    if (state.showMarks && st.center.crest) {
      var c = st.center.crest;
      var cx = a.x + d.x * c.t, cy = a.y + d.y * c.t;
      gOverlay.add(new K.Line({ points: [a.x, a.y, cx, cy], stroke: '#ff8a3d', strokeWidth: 3, dash: [2, 7], opacity: 0.95, lineCap: 'round' }));
      gOverlay.add(new K.Line({
        points: [cx, cy - 11, cx + 9, cy, cx, cy + 11, cx - 9, cy], closed: true,
        fill: '#ef4444', stroke: '#ffffff', strokeWidth: 2
      }));
      gOverlay.add(new K.Text({
        x: cx + 14, y: cy - 30, width: 240,
        text: '遮蔽角顶点 ' + c.obsId + ' · 高 ' + c.z.toFixed(0) + 'm · 距 ' + c.t.toFixed(0) + 'm',
        fontSize: 13.5, fontStyle: 'bold', fill: '#ffe4e6',
        stroke: 'rgba(60,8,12,0.9)', strokeWidth: 4, lineJoin: 'round'
      }));
    }
  }

  /* ---------------- 侧栏读数与列表 ---------------- */
  var rowEls = {};
  function buildAntList() {
    var list = $('antList');
    list.innerHTML = '';
    state.antennas.forEach(function (a) {
      var row = document.createElement('button');
      row.className = 'ant-row';
      row.dataset.id = a.id;
      row.style.setProperty('--row-color', a.color);
      row.innerHTML =
        '<span class="dot" style="background:' + a.color + ';box-shadow:0 0 8px ' + a.color + '"></span>' +
        '<span class="ant-meta"><b>' + a.id + ' ' + a.name + '</b><small class="row-sub"></small></span>' +
        '<span class="ant-tag">选中</span>';
      row.addEventListener('click', function () { selectAntenna(a.id); });
      list.appendChild(row);
      rowEls[a.id] = row;
    });
  }
  function updateAntList() {
    state.antennas.forEach(function (a) {
      var row = rowEls[a.id];
      if (!row) return;
      row.classList.toggle('active', a.id === state.selectedId);
      var sub = row.querySelector('.row-sub');
      if (sub) sub.textContent = '(' + a.x.toFixed(0) + ', ' + a.y.toFixed(0) + ') · 方位 ' + a.az.toFixed(0) + '° · 扇宽 ' + a.azWidth + '°';
    });
  }

  function fmtArea(v) { return Math.round(v).toLocaleString('zh-CN') + ' m²'; }

  function verdictOf(a, st) {
    var m = st.center.maskDeg;
    if (m == null) return { text: '当前法线方位无地形遮挡，扇区按作用半径/场地边界展开', cls: 'ok' };
    if (m < 0) return { text: '遮蔽角为负：剖面最高点低于天线相位中心，视通良好', cls: 'ok' };
    if (m >= a.elMax) return { text: '遮蔽角 ' + m.toFixed(1) + '° ≥ 俯仰上限 ' + a.elMax + '°：该方位俯仰波瓣被地形完全遮挡', cls: 'bad' };
    if (m > a.elMin) return { text: '遮蔽角切入俯仰窗口 [' + a.elMin + '°, ' + a.elMax + '°]：低仰角波瓣被山脊削切', cls: 'warn' };
    return { text: '遮蔽角低于俯仰下限，主瓣可越过地形', cls: 'ok' };
  }

  function updatePanel() {
    var a = selectedAnt();
    var st = results[a.id];
    if (!st) return;
    $('rAz').textContent = a.az.toFixed(1) + '°';
    var m = st.center.maskDeg;
    var maskEl = $('rMask');
    maskEl.textContent = m == null ? '—' : m.toFixed(1) + '°';
    maskEl.className = 'readout-num ' + (m == null || m < 0 ? 'ok' : (m >= a.elMax ? 'bad' : 'warn'));
    var vd = verdictOf(a, st);
    var badge = $('rVerdict');
    badge.textContent = vd.text;
    badge.className = 'verdict ' + vd.cls;
    if (st.center.crest) {
      var c = st.center.crest;
      $('rCrest').innerHTML = c.obsName + '（' + c.obsId + '）<br>剖面最高点 ' + c.z.toFixed(1) + ' m ｜ 距天线 ' + c.t.toFixed(0) + ' m ｜ 仰角 ' + c.betaDeg.toFixed(2) + '°';
    } else {
      $('rCrest').textContent = '当前法线射线未与任何土坡/建筑剖面相交';
    }
    $('rRange').textContent = st.rCenter.toFixed(0) + ' m（作用半径 ' + a.range + ' m）';
    $('rArea1').innerHTML = fmtArea(st.area) + '<small>≈ ' + (st.area / 10000).toFixed(2) + ' 公顷</small>';
    $('rAreaU').innerHTML = fmtArea(unionArea) + '<small>≈ ' + (unionArea / 10000).toFixed(2) + ' 公顷 · ' + (unionResult ? unionResult.length : 0) + ' 个连通边界</small>';
    $('profTitle').textContent = '当前方位地形折线剖面 · ' + a.id + ' ' + a.name + ' · 法线 az=' + a.az.toFixed(0) + '°';
    $('maskTitle').textContent = '扇区内逐度遮蔽角曲线（1° 步进，' + st.rays.length + ' 条射线）';
    updateAntList();
    syncControls();
    try {
      window.Charts.drawProfile(profCanvas, a, st.center);
      window.Charts.drawMask(maskCanvas, a, st.rays);
    } catch (e) { /* 图表失败不影响地图 */ }
  }

  /* ---------------- 控件绑定 ---------------- */
  var CONTROLS = [
    { id: 'slAz', val: 'slAzVal', key: 'az', fmt: function (v) { return v.toFixed(0) + '°'; } },
    { id: 'slWidth', val: 'slWidthVal', key: 'azWidth', fmt: function (v) { return v.toFixed(0) + '°'; } },
    { id: 'slRange', val: 'slRangeVal', key: 'range', fmt: function (v) { return v.toFixed(0) + ' m'; } },
    { id: 'slHeight', val: 'slHeightVal', key: 'h', fmt: function (v) { return v.toFixed(1) + ' m'; } },
    { id: 'slElMin', val: 'slElMinVal', key: 'elMin', fmt: function (v) { return v.toFixed(0) + '°'; } },
    { id: 'slElMax', val: 'slElMaxVal', key: 'elMax', fmt: function (v) { return v.toFixed(0) + '°'; } }
  ];
  function syncControls() {
    var a = selectedAnt();
    CONTROLS.forEach(function (c) {
      var el = $(c.id);
      if (document.activeElement !== el) el.value = a[c.key];
      $(c.val).textContent = c.fmt(a[c.key]);
    });
    var num = $('numAz');
    if (document.activeElement !== num) num.value = a.az.toFixed(0);
  }
  CONTROLS.forEach(function (c) {
    var el = $(c.id);
    el.addEventListener('input', function () {
      selectedAnt()[c.key] = parseFloat(el.value);
      $(c.val).textContent = c.fmt(parseFloat(el.value));
      if (c.key === 'az') $('numAz').value = parseFloat(el.value).toFixed(0);
      state.presetKey = 'custom'; markPresetButtons();
      scheduleRender();
    });
  });
  $('numAz').addEventListener('change', function () {
    var v = C.normDeg(parseFloat($('numAz').value) || 0);
    selectedAnt().az = v;
    $('slAz').value = v;
    state.presetKey = 'custom'; markPresetButtons();
    scheduleRender();
  });

  function selectAntenna(id) {
    state.selectedId = id;
    updateAntList();
    syncControls();
    scheduleRender();
  }

  function markPresetButtons() {
    $('btnPresetA').classList.toggle('active', state.presetKey === 'A');
    $('btnPresetB').classList.toggle('active', state.presetKey === 'B');
  }
  function applyPreset(key) {
    state.antennas = makePreset(key);
    state.selectedId = 'A1';
    state.presetKey = key;
    buildAntList();
    markPresetButtons();
    syncControls();
    scheduleRender();
  }
  $('btnPresetA').addEventListener('click', function () { applyPreset('A'); });
  $('btnPresetB').addEventListener('click', function () { applyPreset('B'); });
  $('btnMoveBehind').addEventListener('click', function () {
    var a = state.antennas.filter(function (x) { return x.id === 'A1'; })[0];
    Object.assign(a, { x: 820, y: 202, az: 180, azWidth: 84, range: 620, h: 5 });
    state.selectedId = 'A1';
    state.presetKey = 'custom';
    markPresetButtons();
    selectAntenna('A1');
  });
  $('btnFit').addEventListener('click', fitView);
  $('tgUnion').addEventListener('change', function (e) { state.showUnion = e.target.checked; scheduleRender(); });
  $('tgMarks').addEventListener('change', function (e) { state.showMarks = e.target.checked; scheduleRender(); });
  $('tgLabels').addEventListener('change', function (e) { state.showLabels = e.target.checked; gLabels.visible(state.showLabels); layer.draw(); });

  /* ---------------- 指针交互：拖站 / 转朝向 / 平移 / 悬停 ---------------- */
  function pointerPos(e) {
    var r = container.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function hitAntenna(p) {
    for (var i = state.antennas.length - 1; i >= 0; i--) {
      var a = state.antennas[i];
      var sp = toScreen({ x: a.x, y: a.y });
      if (Math.hypot(p.x - sp.x, p.y - sp.y) <= 26) return a;
    }
    return null;
  }
  function hitHandle(p) {
    var a = selectedAnt();
    if (!a) return null;
    var d = C.azDir(a.az);
    var hp = toScreen({ x: a.x + d.x * 56, y: a.y + d.y * 56 });
    return Math.hypot(p.x - hp.x, p.y - hp.y) <= 22 ? a : null;
  }

  container.addEventListener('pointerdown', function (e) {
    if (e.button !== undefined && e.button !== 0) return;
    var p = pointerPos(e);
    var h = hitHandle(p);
    if (h) {
      selectAntenna(h.id);
      ui.drag = { mode: 'rotate', id: h.id };
    } else {
      var a = hitAntenna(p);
      if (a) {
        selectAntenna(a.id);
        var w = toWorld(p);
        ui.drag = { mode: 'move', id: a.id, dx: w.x - a.x, dy: w.y - a.y };
      } else {
        ui.pan = { sx: p.x, sy: p.y, ox: view.ox, oy: view.oy };
      }
    }
    try { container.setPointerCapture(e.pointerId); } catch (err) {}
    container.style.cursor = 'grabbing';
    e.preventDefault();
  });

  window.addEventListener('pointermove', function (e) {
    var p = pointerPos(e);
    if (ui.drag) {
      var a = state.antennas.filter(function (x) { return x.id === ui.drag.id; })[0];
      if (!a) return;
      var w = toWorld(p);
      if (ui.drag.mode === 'move') {
        a.x = C.clamp(w.x - ui.drag.dx, 12, FIELD.w - 12);
        a.y = C.clamp(w.y - ui.drag.dy, 12, FIELD.h - 12);
      } else {
        a.az = C.normDeg(Math.atan2(w.x - a.x, -(w.y - a.y)) * C.DEG);
      }
      scheduleRender();
      $('coordTag').textContent = 'X ' + a.x.toFixed(0) + ' m · Y ' + a.y.toFixed(0) + ' m';
      return;
    }
    if (ui.pan) {
      view.ox = ui.pan.ox + (p.x - ui.pan.sx);
      view.oy = ui.pan.oy + (p.y - ui.pan.sy);
      applyView();
      return;
    }
    // 悬停反馈
    var tag = $('coordTag');
    var wp = toWorld(p);
    if (wp.x >= 0 && wp.x <= FIELD.w && wp.y >= 0 && wp.y <= FIELD.h) {
      tag.textContent = 'X ' + wp.x.toFixed(0) + ' m · Y ' + wp.y.toFixed(0) + ' m';
      tag.style.opacity = '1';
    } else tag.style.opacity = '0';
    if (hitHandle(p)) container.style.cursor = 'crosshair';
    else if (hitAntenna(p)) container.style.cursor = 'move';
    else container.style.cursor = 'grab';
  });

  function endPointer(e) {
    var wasDrag = !!ui.drag;
    if (ui.drag || ui.pan) {
      ui.drag = null; ui.pan = null;
      container.style.cursor = 'grab';
      if (wasDrag) { state.presetKey = 'custom'; markPresetButtons(); }
      scheduleRender();
    }
    try { container.releasePointerCapture(e.pointerId); } catch (err) {}
  }
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);

  container.addEventListener('wheel', function (e) {
    e.preventDefault();
    var p = pointerPos(e);
    var w = toWorld(p);
    var f = Math.exp(-e.deltaY * 0.0012);
    view.s = C.clamp(view.s * f, 0.22, 5);
    view.ox = p.x - w.x * view.s;
    view.oy = p.y - w.y * view.s;
    applyView();
  }, { passive: false });

  /* ---------------- 尺寸自适应 ---------------- */
  function resizeStage() {
    var cw = container.clientWidth, ch = container.clientHeight;
    if (cw > 0 && ch > 0) stage.size({ width: cw, height: ch });
  }
  if (window.ResizeObserver) new ResizeObserver(resizeStage).observe(container);
  window.addEventListener('resize', function () { resizeStage(); scheduleRender(); });

  /* ---------------- 渲染调度 ---------------- */
  function render() {
    computeAll();
    drawSectors();
    drawUnion();
    drawAntennas();
    drawOverlay();
    updatePanel();
    layer.draw();
  }
  function scheduleRender() {
    if (ui.raf) return;
    ui.raf = true;
    requestAnimationFrame(function () { ui.raf = false; render(); });
  }

  /* ---------------- 启动 ---------------- */
  buildBase();
  buildTerrain();
  buildAntList();
  fitView();
  markPresetButtons();
  syncControls();
  render();
  // 首帧后布局（图表 dock 高度等）稳定，再适配一次并重绘
  requestAnimationFrame(function () { fitView(); layer.draw(); });
  setTimeout(function () { resizeStage(); fitView(); layer.draw(); }, 300);
})();
