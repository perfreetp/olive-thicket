/*!
 * 墨梅 · Babylon.js 场景与生长导演
 * 依赖：window.BABYLON（lib/babylon.min.js）、window.InkPlum（src/fractal.js）
 */
(function () {
  'use strict';

  var B = window.BABYLON;
  var F = window.InkPlum;

  var fatalEl = document.getElementById('fatal');
  var fatalMsg = document.getElementById('fatalMsg');
  function fatal(msg) {
    if (fatalMsg && msg) fatalMsg.textContent = msg;
    if (fatalEl) fatalEl.style.display = 'grid';
    console.error('[墨梅]', msg);
  }
  window.addEventListener('error', function (e) {
    fatal('运行错误：' + (e.message || '未知错误') +
      (e.filename ? '（' + String(e.filename).split('/').pop().split('\\').pop() + ':' + e.lineno + '）' : ''));
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    fatal('异步错误：' + (r && r.message ? r.message : String(r)));
  });
  if (!B) { fatal('Babylon.js 未能加载（lib/babylon.min.js 缺失且 CDN 不可用）。请联网后刷新。'); return; }
  if (!F) { fatal('分形逻辑 src/fractal.js 未能加载。'); return; }

  /* ================= 常量 / 构图 ================= */
  var CX = 0;               // 相机中心 X：老干居中，左侧预置枝系向留白处舒展
  var CY = -0.15;          // 相机中心 Y
  var NEED_HALF_H = 4.5;   // 竖方向至少容纳的半高（尺）
  var NEED_HALF_W = 5.2;   // 窄屏时横方向至少容纳的半宽（保证左侧枝系不入裁）

  var MAX_TREES = 4;
  var PETAL_DIST = 0.065;  // 花瓣中心距花心
  var PETAL_W = 0.24, PETAL_H = 0.30;
  var BUD_SIZE = 0.19;
  var CENTER_SIZE = 0.075;

  var canvas = document.getElementById('renderCanvas');
  var hintEl = document.getElementById('anchorHint');
  var statusEl = document.getElementById('status');
  var statusText = document.getElementById('statusText');
  var hudLevel = document.getElementById('hudLevel');
  var hudLength = document.getElementById('hudLength');
  var hudFlowers = document.getElementById('hudFlowers');
  var hudFlowerTotal = document.getElementById('hudFlowerTotal');
  var pipsEl = document.getElementById('levelPips');

  for (var pi = 0; pi < 5; pi++) {
    var sp = document.createElement('span');
    pipsEl.appendChild(sp);
  }
  var pipEls = Array.prototype.slice.call(pipsEl.children);

  /* ================= 引擎 / 场景 / 相机 ================= */
  var engine;
  try {
    engine = new B.Engine(canvas, true, {
      antialias: true, stencil: true, alpha: false,
      preserveDrawingBuffer: false, powerPreference: 'high-performance'
    });
  } catch (e) { fatal('WebGL 初始化失败：' + e.message); return; }

  var scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0.949, 0.918, 0.843, 1); // #f2ead7 纸色兜底

  var camera = new B.UniversalCamera('inkCam', new B.Vector3(CX, CY, -14), scene);
  camera.setTarget(new B.Vector3(CX, CY, 0));
  camera.mode = B.Camera.ORTHOGRAPHIC_CAMERA;
  camera.minZ = 0.1;
  camera.maxZ = 80;

  function applyOrtho() {
    var w = canvas.clientWidth || window.innerWidth;
    var h = canvas.clientHeight || window.innerHeight;
    var aspect = w / Math.max(1, h);
    var halfH = NEED_HALF_H;
    var halfW = halfH * aspect;
    if (halfW < NEED_HALF_W) { halfW = NEED_HALF_W; halfH = halfW / aspect; }
    camera.orthoTop = halfH;
    camera.orthoBottom = -halfH;
    camera.orthoLeft = -halfW;
    camera.orthoRight = halfW;
    orthoSize = { halfW: halfW, halfH: halfH, aspect: aspect };
    return orthoSize;
  }
  var orthoSize = applyOrtho();
  // 纸平面略大于视锥，纹理分辨率与视口接近，避免纤维被放大成划痕
  function fitPaper() {
    if (!paper) return;
    paper.scaling.set(orthoSize.halfW * 2.12, orthoSize.halfH * 2.12, 1);
  }

  // 墨材采用自发光（emissive）平涂：不依赖灯光，墨色与色阶严格可控，
  // 呈现宣纸水墨的平面感；透明墨晕走 alpha 混合。
  function inkMaterial(name, hex, alpha) {
    var m = new B.StandardMaterial(name, scene);
    m.specularColor = B.Color3.Black();
    m.diffuseColor = B.Color3.Black();
    m.emissiveColor = B.Color3.FromHexString(hex);
    m.alpha = (alpha == null) ? 1 : alpha;
    if (m.alpha < 1 && B.Material && B.Material.MATERIAL_ALPHABLEND !== undefined) {
      m.transparencyMode = B.Material.MATERIAL_ALPHABLEND;
    }
    return m;
  }

  // 带画布纹理的墨材：纹理同时作为 emissive（呈色）与 diffuse（供 alpha 通道）
  function inkTextureMaterial(name, tex, opts) {
    opts = opts || {};
    var m = new B.StandardMaterial(name, scene);
    m.specularColor = B.Color3.Black();
    m.diffuseColor = B.Color3.White();
    m.diffuseTexture = tex;
    m.emissiveTexture = tex;
    m.emissiveColor = B.Color3.White();
    m.alpha = opts.alpha == null ? 1 : opts.alpha;
    if (opts.useAlpha) m.useAlphaFromDiffuseTexture = true;
    if ((opts.alpha < 1 || opts.useAlpha) && B.Material && B.Material.MATERIAL_ALPHABLEND !== undefined) {
      m.transparencyMode = B.Material.MATERIAL_ALPHABLEND;
    }
    m.backFaceCulling = false;
    return m;
  }

  /* ================= 程序化纹理（纸 / 墨点 / 树皮） ================= */
  function lcg(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function canvasTexture(c, name) {
    var tex = new B.Texture(c.toDataURL('image/png'), scene, false, false);
    tex.name = name;
    tex.hasAlpha = true;
    tex.wrapU = B.Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  function makePaperTexture() {
    var PW = 1600, PH = 1000;
    var c = document.createElement('canvas');
    c.width = PW; c.height = PH;
    var x = c.getContext('2d');
    var rnd = lcg(7788);
    x.fillStyle = '#f2ead7';
    x.fillRect(0, 0, PW, PH);
    // 淡淡墨晕 / 纸斑
    for (var i = 0; i < 22; i++) {
      var bx = rnd() * PW, by = rnd() * PH, br = 70 + rnd() * 220;
      var g = x.createRadialGradient(bx, by, 0, bx, by, br);
      var tone = rnd() < 0.5 ? '120,100,70' : '150,132,96';
      g.addColorStop(0, 'rgba(' + tone + ',' + (0.02 + rnd() * 0.028) + ')');
      g.addColorStop(1, 'rgba(' + tone + ',0)');
      x.fillStyle = g;
      x.beginPath(); x.arc(bx, by, br, 0, Math.PI * 2); x.fill();
    }
    // 纸纤维（短、细、淡，贴近像素尺度）
    x.lineCap = 'round';
    for (i = 0; i < 1500; i++) {
      var fx = rnd() * PW, fy = rnd() * PH;
      var fl = 4 + rnd() * 18, fa = rnd() * Math.PI;
      x.strokeStyle = 'rgba(128,110,78,' + (0.018 + rnd() * 0.032) + ')';
      x.lineWidth = 0.5 + rnd() * 0.8;
      x.beginPath();
      x.moveTo(fx, fy);
      x.lineTo(fx + Math.cos(fa) * fl, fy + Math.sin(fa) * fl);
      x.stroke();
    }
    // 细 speckle
    for (i = 0; i < 3200; i++) {
      x.fillStyle = 'rgba(96,80,52,' + (0.025 + rnd() * 0.04) + ')';
      x.fillRect(rnd() * PW, rnd() * PH, 1.1, 1.1);
    }
    return canvasTexture(c, 'paperTex');
  }

  function makeBarkTexture() {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 1024;
    var x = c.getContext('2d');
    var rnd = lcg(2026);
    x.fillStyle = '#2a2115';
    x.fillRect(0, 0, 256, 1024);
    x.lineCap = 'round';
    // 纵向皴纹（浓淡墨）
    for (var i = 0; i < 150; i++) {
      var sx = rnd() * 256;
      var dark = rnd() < 0.62;
      if (dark) {
        x.strokeStyle = 'rgba(12,8,4,' + (0.25 + rnd() * 0.4) + ')';
      } else {
        x.strokeStyle = 'rgba(96,80,54,' + (0.12 + rnd() * 0.22) + ')';
      }
      x.lineWidth = 1 + rnd() * 4.5;
      x.beginPath();
      var y = -20, wob = (rnd() - 0.5) * 14;
      x.moveTo(sx, y);
      while (y < 1044) {
        y += 40 + rnd() * 70;
        wob += (rnd() - 0.5) * 10;
        x.lineTo(sx + wob, y);
      }
      x.stroke();
    }
    // 横向裂纹
    for (i = 0; i < 26; i++) {
      var cy = rnd() * 1024, cx = rnd() * 256, cl = 14 + rnd() * 60;
      x.strokeStyle = 'rgba(10,7,3,' + (0.2 + rnd() * 0.25) + ')';
      x.lineWidth = 1 + rnd() * 1.6;
      x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + cl, cy + (rnd() - 0.5) * 8); x.stroke();
    }
    var tex = canvasTexture(c, 'barkTex');
    tex.wrapU = B.Texture.WRAP_ADDRESSMODE;
    tex.wrapV = B.Texture.WRAP_ADDRESSMODE;
    return tex;
  }

  // 淡墨花瓣：柔润的椭圆墨点（点染法），内实外晕，两档墨色
  function makePetalTexture(variant) {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var x = c.getContext('2d');
    var core = variant === 0 ? [112, 102, 82] : [138, 128, 106];
    var a0 = variant === 0 ? 0.85 : 0.8;
    var col = core.join(',');
    // 主瓣：纵向微拉长的柔墨团
    x.save();
    x.translate(64, 66);
    x.scale(0.86, 1.02);
    var g = x.createRadialGradient(0, -8, 4, 0, 0, 60);
    g.addColorStop(0, 'rgba(' + col + ',' + a0 + ')');
    g.addColorStop(0.45, 'rgba(' + col + ',' + (a0 * 0.42) + ')');
    g.addColorStop(1, 'rgba(' + col + ',0)');
    x.fillStyle = g;
    x.beginPath(); x.arc(0, 0, 60, 0, Math.PI * 2); x.fill();
    x.restore();
    // 瓣根处稍重的墨，增加点染层次
    var g2 = x.createRadialGradient(64, 92, 2, 64, 92, 24);
    g2.addColorStop(0, 'rgba(64,54,38,0.34)');
    g2.addColorStop(1, 'rgba(64,54,38,0)');
    x.fillStyle = g2;
    x.beginPath(); x.arc(64, 92, 24, 0, Math.PI * 2); x.fill();
    // 干笔飞白
    x.strokeStyle = 'rgba(50,42,30,0.12)';
    x.lineWidth = 2.2;
    x.lineCap = 'round';
    x.beginPath(); x.moveTo(61, 98); x.quadraticCurveTo(67, 66, 63, 36); x.stroke();
    return canvasTexture(c, 'petalTex' + variant);
  }

  function makeDotTexture(name, rgb, dense, radius) {
    radius = radius || 46;
    var c = document.createElement('canvas');
    c.width = c.height = 96;
    var x = c.getContext('2d');
    var g = x.createRadialGradient(48, 48, 1, 48, 48, radius);
    g.addColorStop(0, 'rgba(' + rgb + ',' + (dense ? 0.95 : 0.9) + ')');
    g.addColorStop(0.55, 'rgba(' + rgb + ',0.5)');
    g.addColorStop(1, 'rgba(' + rgb + ',0)');
    x.fillStyle = g;
    x.beginPath(); x.arc(48, 48, radius, 0, Math.PI * 2); x.fill();
    return canvasTexture(c, name);
  }

  var paperTex = makePaperTexture();
  var barkTex = makeBarkTexture();
  var petalTexA = makePetalTexture(0);
  var petalTexB = makePetalTexture(1);
  var budTex = makeDotTexture('budTex', '52,44,32', false, 42);
  var centerTex = makeDotTexture('centerTex', '42,34,22', true, 24);

  /* ================= 材质 ================= */
  var paperMat = inkTextureMaterial('paperMat', paperTex, {});
  var trunkMat = inkTextureMaterial('trunkMat', barkTex, {});

  var inkMats = F.INK_SHADES.map(function (hex, i) { return inkMaterial('ink' + i, hex, 1); });
  var haloMats = F.INK_SHADES.map(function (hex, i) { return inkMaterial('halo' + i, hex, i === 0 ? 0.10 : 0.15); });
  var knotMat = inkMaterial('knotMat', '#100c07', 1);
  var knotRingMat = inkMaterial('knotRingMat', '#4d3f2b', 1);
  var ringMat = inkMaterial('anchorRingMat', '#a43c2e', 0.85);
  var anchorHitMat = inkMaterial('anchorHitMat', '#a43c2e', 0);

  function spritePlaneMaterial(name, tex) {
    return inkTextureMaterial(name, tex, { useAlpha: true });
  }
  var petalMatA = spritePlaneMaterial('petalMatA', petalTexA);
  var petalMatB = spritePlaneMaterial('petalMatB', petalTexB);
  var budMat = spritePlaneMaterial('budMat', budTex);
  var centerMat = spritePlaneMaterial('centerMat', centerTex);

  /* ================= 纸面背景 ================= */
  var paper = B.MeshBuilder.CreatePlane('paper', { width: 1, height: 1 }, scene);
  paper.position.set(CX, CY, 6);   // 相机在 -Z 侧，纸面置于远处 +Z
  paper.material = paperMat;
  paper.isPickable = false;
  fitPaper();

  /* ================= 老梅干（静态） ================= */
  function makeStroke(name, a, b, rA, rB, mat, metadata) {
    var dx = b.x - a.x, dy = b.y - a.y;
    var L = Math.hypot(dx, dy) || 1e-4;
    var mesh = B.MeshBuilder.CreateCylinder(name, {
      height: L,
      diameterBottom: rA * 2,
      diameterTop: rB * 2,
      tessellation: 9,
      cap: true
    }, scene);
    // 圆柱长轴为本地 +Y；绕 Z 转 (angle - 90°) 后 +Y 对齐方向 (cos angle, sin angle)
    mesh.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
    mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    mesh.material = mat;
    mesh.metadata = metadata || null;
    return mesh;
  }

  var TRUNK_META = { ink: 'trunk' };
  F.TRUNK.forEach(function (p, i) {
    if (i < F.TRUNK.length - 1) {
      var q = F.TRUNK[i + 1];
      makeStroke('trunkSeg' + i, p, q, p.r, q.r, trunkMat, TRUNK_META);
    }
    var knob = B.MeshBuilder.CreateSphere('trunkKnob' + i, { diameter: p.r * 2.04, segments: 12 }, scene);
    knob.position.set(p.x, p.y, 0);
    knob.material = trunkMat;
    knob.metadata = TRUNK_META;
  });

  F.STUBS.forEach(function (st, i) {
    var end = { x: st.x + Math.cos(st.angle) * st.len, y: st.y + Math.sin(st.angle) * st.len };
    makeStroke('oldStub' + i, st, end, st.r0, st.r1, trunkMat, TRUNK_META);
    var cap = B.MeshBuilder.CreateSphere('stubKnob' + i, { diameter: st.r0 * 2.1, segments: 10 }, scene);
    cap.position.set(st.x, st.y, 0);
    cap.material = trunkMat;
    cap.metadata = TRUNK_META;
  });

  // 节疤（树洞 + 环纹）——贴在朝向相机的 -Z 表面
  var knotDisc = B.MeshBuilder.CreateDisc('knotDisc', { radius: 0.075, tessellation: 24 }, scene);
  knotDisc.position.set(0.015, -0.95, -0.225);
  knotDisc.material = knotMat;
  knotDisc.metadata = TRUNK_META;
  var knotRing = B.MeshBuilder.CreateTorus('knotRing', { diameter: 0.19, thickness: 0.026, tessellation: 28 }, scene);
  knotRing.position.set(0.015, -0.95, -0.228);
  knotRing.rotation.x = Math.PI / 2;
  knotRing.material = knotRingMat;
  knotRing.metadata = TRUNK_META;

  // 左侧预置萌发点：朱砂环 + 加大的透明点击区
  var anchorRing = B.MeshBuilder.CreateTorus('anchorRing', { diameter: 0.5, thickness: 0.034, tessellation: 40 }, scene);
  anchorRing.position.set(F.PRESET_ANCHOR.x, F.PRESET_ANCHOR.y, -0.32);
  anchorRing.rotation.x = Math.PI / 2;
  anchorRing.material = ringMat;
  anchorRing.metadata = { ink: 'anchor' };

  var anchorHit = B.MeshBuilder.CreateDisc('anchorHit', { radius: 0.46, tessellation: 32 }, scene);
  anchorHit.position.set(F.PRESET_ANCHOR.x, F.PRESET_ANCHOR.y, -0.55);
  anchorHit.material = anchorHitMat;
  anchorHit.metadata = { ink: 'anchor' };

  /* ================= 枝系视图构建 ================= */
  function buildTreeView(layout) {
    var meshes = [];
    var strokes = [];
    var flowers = [];

    layout.nodes.forEach(function (node) {
      var A = new B.Vector3(node.x0, node.y0, 0);
      var dx = node.x1 - node.x0, dy = node.y1 - node.y0;
      var L = node.length;
      var dir = new B.Vector3(dx / L, dy / L, 0);
      var rotZ = node.angle - Math.PI / 2;

      var mesh = B.MeshBuilder.CreateCylinder('br' + node.id, {
        height: L,
        diameterBottom: node.r0 * 2,
        diameterTop: node.r1 * 2,
        tessellation: node.depth >= 4 ? 7 : 9,
        cap: true
      }, scene);
      mesh.rotation.z = rotZ;
      mesh.material = inkMats[node.depth];
      mesh.metadata = { ink: 'branch' };
      mesh.isPickable = false;
      mesh.scaling.y = 1e-4;
      mesh.isVisible = false;
      meshes.push(mesh);

      var halo = B.MeshBuilder.CreateCylinder('halo' + node.id, {
        height: L,
        diameterBottom: node.r0 * 2.35,
        diameterTop: node.r1 * 2.35,
        tessellation: 9,
        cap: true
      }, scene);
      halo.rotation.z = rotZ;
      halo.material = haloMats[node.depth];
      halo.isPickable = false;
      halo.scaling.y = 1e-4;
      halo.isVisible = false;
      meshes.push(halo);

      // 分叉节处的墨点（盖住接缝，形如墨节）
      var joint = B.MeshBuilder.CreateSphere('joint' + node.id, {
        diameter: node.r0 * 2.15, segments: 10
      }, scene);
      joint.position.set(node.x0, node.y0, 0);
      joint.material = inkMats[node.depth];
      joint.isPickable = false;
      joint.scaling.setAll(1e-4);
      joint.isVisible = false;
      meshes.push(joint);

      strokes.push({ node: node, mesh: mesh, halo: halo, joint: joint, A: A, dir: dir, L: L, grown: 0 });
    });

    layout.flowers.forEach(function (f) {
      var fz = -f.z;   // 相机在 -Z 侧，花层整体置于枝前（更负的 z）
      var bud = B.MeshBuilder.CreatePlane('bud' + f.id, { width: 1, height: 1 }, scene);
      bud.position.set(f.x, f.y, fz - 0.02);
      bud.material = budMat;
      bud.isPickable = false;
      bud.scaling.set(BUD_SIZE, BUD_SIZE, 1);
      bud.isVisible = false;
      meshes.push(bud);

      var center = B.MeshBuilder.CreatePlane('fc' + f.id, { width: 1, height: 1 }, scene);
      center.position.set(f.x, f.y, fz - 0.045);
      center.material = centerMat;
      center.isPickable = false;
      center.scaling.set(CENTER_SIZE, CENTER_SIZE, 1);
      center.isVisible = false;
      meshes.push(center);

      var petals = [];
      var pmat = f.shadeIndex === 0 ? petalMatA : petalMatB;
      for (var i = 0; i < 5; i++) {
        var a = i * F.TAU / 5;                 // 自正上方起，顺时针排列
        var rdx = Math.sin(a), rdy = Math.cos(a);
        var pm = B.MeshBuilder.CreatePlane('petal' + f.id + '_' + i, { width: 1, height: 1 }, scene);
        pm.material = pmat;
        pm.isPickable = false;
        pm.rotation.z = -a;                    // 纹理长轴（+Y）对准径向
        pm.scaling.set(PETAL_W, PETAL_H, 1);
        pm.isVisible = false;
        meshes.push(pm);
        petals.push({ mesh: pm, rdx: rdx, rdy: rdy, delay: i * 0.055, zoff: i * 0.0016 });
      }

      flowers.push({ f: f, fz: fz, bud: bud, center: center, petals: petals, counted: false, opened: false });
    });

    return { meshes: meshes, strokes: strokes, flowers: flowers };
  }

  /* ================= 枝系管理 ================= */
  var trees = [];

  function nowSec() { return performance.now() / 1000; }

  function disposeTree(tree) {
    tree.view.meshes.forEach(function (m) { m.dispose(); });
    // 材质 / 纹理为全局共享，不在此释放
    var idx = trees.indexOf(tree);
    if (idx >= 0) trees.splice(idx, 1);
  }

  function addTree(layout) {
    var view = buildTreeView(layout);
    var tree = { layout: layout, view: view, born: nowSec(), opened: 0, grownLength: 0 };
    trees.push(tree);
    while (trees.length > MAX_TREES) {
      disposeTree(trees[0]);
    }
    return tree;
  }

  function spawnPreset() {
    var layout = F.generateTree({ preset: true });
    addTree(layout);
    anchorRing.isVisible = false;
    anchorHit.isVisible = false;
    hintEl.hidden = true;
    statusEl.classList.remove('done');
    setStatus('左侧预置枝系萌发 —— 主枝先长，逐级分叉');
  }

  function spawnFree(xy) {
    var layout = F.treeFromPoint({ x: xy.x, y: xy.y }, false);
    addTree(layout);
    statusEl.classList.remove('done');
    setStatus('新枝自点按处萌发 —— 分形逐级分叉');
  }

  function resetAll() {
    trees.slice().forEach(disposeTree);
    trees = [];
    anchorRing.isVisible = true;
    anchorHit.isVisible = true;
    hintEl.hidden = false;
    statusEl.classList.remove('done');
    setStatus('待萌发 —— 点按老干任意位置');
    lastHud = {};
    updateHud(0, true);
  }

  function setStatus(text) { statusText.textContent = text; }

  /* ================= 每帧更新 ================= */
  function updateTree(tree, t) {
    var lt = t - tree.born;
    var grown = 0;

    tree.view.strokes.forEach(function (s) {
      var n = s.node;
      var g = F.clamp((lt - n.growStart) / n.growDur, 0, 1);
      if (g <= 0) {
        s.mesh.isVisible = false; s.halo.isVisible = false; s.joint.isVisible = false;
        s.mesh.scaling.y = 1e-4; s.halo.scaling.y = 1e-4;
        s.grown = 0;
        return;
      }
      var p = F.easeOutCubic(g);
      var sy = Math.max(p, 1e-4);
      s.mesh.isVisible = true; s.halo.isVisible = true; s.joint.isVisible = true;
      s.mesh.scaling.y = sy;
      s.halo.scaling.y = sy;
      var half = s.L * p / 2;
      s.mesh.position.set(s.A.x + s.dir.x * half, s.A.y + s.dir.y * half, 0);
      s.halo.position.copyFrom(s.mesh.position);
      var jp = F.easeOutBack(F.clamp(g * 1.7, 0, 1));
      s.joint.scaling.setAll(Math.max(jp, 1e-4));
      s.grown = s.L * p;
      grown += s.grown;
    });
    tree.grownLength = grown;

    var cfg = tree.layout.config;
    tree.view.flowers.forEach(function (fv) {
      var f = fv.f;
      var bt = F.clamp((lt - f.budAt) / cfg.budIn, 0, 1);
      var budPop = F.easeOutBack(bt);
      var op = F.clamp((lt - f.openStart) / f.openDur, 0, 1);

      if (op > 0 && !fv.counted) { fv.counted = true; tree.opened++; }
      if (op >= 1) fv.opened = true;

      // 花苞：浮现后在开放初期收缩隐去
      var budHide = 1 - F.clamp(op / 0.25, 0, 1);
      var bs = budPop * budHide;
      fv.bud.isVisible = bt > 0.01 && bs > 0.02;
      if (fv.bud.isVisible) fv.bud.scaling.set(BUD_SIZE * bs, BUD_SIZE * bs, 1);
      fv.bud.position.set(f.x, f.y, fv.fz - 0.02);

      // 花心
      var cp = F.easeOutCubic(F.clamp(op / 0.55, 0, 1));
      fv.center.isVisible = cp > 0.02;
      if (fv.center.isVisible) fv.center.scaling.set(CENTER_SIZE * cp, CENTER_SIZE * cp, 1);
      fv.center.position.set(f.x, f.y, fv.fz - 0.045);

      // 五瓣依次绽出
      fv.petals.forEach(function (pt) {
        var pp = F.clamp((op - pt.delay) / 0.72, 0, 1);
        if (pp <= 0.001) { pt.mesh.isVisible = false; return; }
        var pe = F.easeOutBack(pp);
        pt.mesh.isVisible = true;
        var spread = PETAL_DIST * Math.min(pe, 1.12);
        pt.mesh.position.set(
          f.x + pt.rdx * spread,
          f.y + pt.rdy * spread,
          fv.fz - 0.012 - pt.zoff
        );
        pt.mesh.scaling.set(PETAL_W * pe, PETAL_H * pe, 1);
      });
    });
  }

  /* ================= HUD ================= */
  var lastHud = {};
  function setText(el, key, val) {
    if (lastHud[key] !== val) { el.textContent = val; lastHud[key] = val; }
  }
  function updateHud(t, force) {
    var primary = trees[trees.length - 1];
    var level = 0, lengthSum = 0, openSum = 0, totalFlowers = 0;

    trees.forEach(function (tr) {
      lengthSum += tr.grownLength;
      openSum += tr.opened;
      totalFlowers += tr.layout.flowers.length;
    });

    if (primary) {
      var lt = t - primary.born;
      primary.layout.nodes.forEach(function (n) {
        if (lt >= n.growStart) level = Math.max(level, n.depth);
      });
    }

    setText(hudLevel, 'level', String(level));
    setText(hudLength, 'len', lengthSum.toFixed(1));
    setText(hudFlowers, 'flowers', String(openSum));
    setText(hudFlowerTotal, 'ftotal', totalFlowers ? ('/ ' + totalFlowers + ' 蕾') : '');

    pipEls.forEach(function (p, i) {
      var on = i < level;
      if (p.classList.contains('on') !== on) p.classList.toggle('on', on);
    });

    // 状态文案随阶段推进
    if (!primary) {
      if (force) setStatus('待萌发 —— 点按老干任意位置');
    } else {
      var lt2 = t - primary.born;
      if (lt2 < primary.layout.branchEnd + 0.5) {
        setStatus('枝系逐级分叉中 · 当前第 ' + Math.max(1, level) + ' 级');
      } else if (primary.opened < primary.layout.flowers.length) {
        setStatus('花苞按序开放 · 先主枝，后侧枝（' + primary.opened + '/' + primary.layout.flowers.length + '）');
      } else {
        if (!statusEl.classList.contains('done')) {
          statusEl.classList.add('done');
          setStatus('枝系已成 · 满枝淡墨梅 —— 可继续点按老干新发');
        }
      }
    }
  }

  /* ================= 锚点提示投影 ================= */
  var projVec = new B.Vector3(0, 0, 0);
  function placeHint() {
    if (hintEl.hidden) return;
    projVec.set(F.PRESET_ANCHOR.x, F.PRESET_ANCHOR.y, -0.5);
    var p = B.Vector3.Project(
      projVec, B.Matrix.Identity(), scene.getTransformMatrix(),
      camera.viewport.toGlobal(canvas.clientWidth, canvas.clientHeight)
    );
    hintEl.style.left = p.x + 'px';
    hintEl.style.top = p.y + 'px';
  }

  /* ================= 交互：点按老干 ================= */
  scene.onPointerObservable.add(function (info) {
    if (info.type !== B.PointerEventTypes.POINTERDOWN) return;
    var ev = info.event;
    if (!ev) return;
    var pick = scene.pick(ev.clientX, ev.clientY, function (m) {
      return !!(m.metadata && (m.metadata.ink === 'trunk' || m.metadata.ink === 'anchor'));
    });
    if (!pick || !pick.hit || !pick.pickedMesh) return;

    if (pick.pickedMesh.metadata.ink === 'anchor') {
      spawnPreset();
      return;
    }
    var pt = pick.pickedPoint;
    if (!pt) return;
    var dAnchor = Math.hypot(pt.x - F.PRESET_ANCHOR.x, pt.y - F.PRESET_ANCHOR.y);
    if (dAnchor < 0.78) {
      spawnPreset();           // 左侧预置区域：播放 curated 布局
    } else {
      spawnFree({ x: pt.x, y: pt.y }); // 干上任意位置：就地生成分形枝系
    }
  });

  document.getElementById('btnPreset').addEventListener('click', spawnPreset);
  document.getElementById('btnReset').addEventListener('click', resetAll);

  window.addEventListener('resize', function () {
    engine.resize();
    applyOrtho();
    fitPaper();
  });

  /* ================= 主循环 ================= */
  engine.runRenderLoop(function () {
    var t = nowSec();
    trees.forEach(function (tr) { updateTree(tr, t); });
    updateHud(t, false);

    // 朱砂环呼吸
    if (anchorRing.isVisible) {
      var pulse = 1 + 0.13 * Math.sin(t * 3.2);
      anchorRing.scaling.set(pulse, pulse, pulse);
      ringMat.alpha = 0.62 + 0.28 * (0.5 + 0.5 * Math.sin(t * 3.2));
    }
    placeHint();
    scene.render();
  });

  // 供自动化验证 / 调试
  window.__MOMEI__ = {
    scene: scene, engine: engine, camera: camera,
    spawnPreset: spawnPreset, spawnFree: spawnFree, reset: resetAll,
    snapshot: function () {
      var p = trees[trees.length - 1];
      return {
        trees: trees.length,
        level: parseInt(hudLevel.textContent, 10),
        length: hudLength.textContent,
        flowers: parseInt(hudFlowers.textContent, 10),
        flowerTotal: hudFlowerTotal.textContent,
        primaryBorn: p ? p.born : null,
        primaryOpened: p ? p.opened : 0,
        nodeCount: p ? p.layout.nodes.length : 0,
        flowerCount: p ? p.layout.flowers.length : 0
      };
    }
  };

  // URL 参数：?autostart=preset 用于自动演示 / 无头截图
  try {
    var params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === 'preset') {
      window.setTimeout(spawnPreset, 450);
    }
  } catch (e) { /* ignore */ }

  updateHud(nowSec(), true);
})();
