/*!
 * 墨梅 · 分形枝系 —— 纯逻辑层（无 Babylon 依赖，可在 Node 中测试）
 * 坐标系：XY 平面，Y 向上，1 单位 ≈ 1 尺。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.InkPlum = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TAU = Math.PI * 2;

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeOutBack(t) {
    var c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  /* ------------------------------------------------------------------
   * 老梅干中心线（点 + 半径）。渲染与预置锚点共用这一份数据。
   * ------------------------------------------------------------------ */
  var TRUNK = [
    { x: -0.18, y: -3.90, r: 0.360 },
    { x:  0.06, y: -3.25, r: 0.320 },
    { x: -0.14, y: -2.55, r: 0.290 },
    { x:  0.12, y: -1.85, r: 0.265 },
    { x: -0.06, y: -1.15, r: 0.240 },
    { x:  0.10, y: -0.45, r: 0.215 },
    { x: -0.03, y:  0.35, r: 0.195 },  // 左侧预置萌发处
    { x:  0.11, y:  1.05, r: 0.170 },
    { x: -0.07, y:  1.75, r: 0.145 },
    { x:  0.06, y:  2.45, r: 0.120 },
    { x:  0.00, y:  3.10, r: 0.088 }
  ];

  // 老干左侧表面的预置萌发点（与 TRUNK 第 7 点左缘对齐）
  var PRESET_ANCHOR = { x: -0.235, y: 0.35 };

  // 老干上的断枝 / 节疤（静态老枝）
  var STUBS = [
    { x:  0.385, y: -1.85, angle: -0.32, len: 0.78, r0: 0.130, r1: 0.070 },
    { x: -0.215, y:  1.78, angle:  2.98, len: 0.62, r0: 0.100, r1: 0.058 },
    { x: -0.400, y: -2.62, angle:  3.62, len: 0.55, r0: 0.118, r1: 0.066 }
  ];

  // 墨色阶梯：老干最浓，枝级越高越淡（老嫩之别）
  var INK_SHADES = [
    '#1c160f', // 老干 / 断枝
    '#2b241a', // 第 1 级新枝
    '#372f23', // 第 2 级
    '#443b2d', // 第 3 级
    '#524838', // 第 4 级
    '#615645'  // 第 5 级（嫩梢淡墨）
  ];

  var PRESET_CONFIG = {
    seed: 20261202,
    origin: { x: PRESET_ANCHOR.x, y: PRESET_ANCHOR.y },
    angle: 2.55,          // 约 146°：向左上舒展
    levels: 5,
    firstLength: 1.55,    // 一级枝长度（尺）
    lengthRatio: 0.74,    // 每级长度 = 上一级 × 此系数（受上一级影响）
    spread: 0.42,         // 分叉半角（弧度，约 24°）
    curvature: 0.10,       // 每级轴向轻微曲拐
    radiusBase: 0.115,    // 一级枝基半径
    radiusTaper: 0.80,    // 段内收细；子枝基半径 = 父枝梢半径
    segDur: 0.78,         // 一级枝生长时长（秒），实际按长度缩放
    sideDelay: 0.22,      // 侧枝相对主枝的起步延迟（主枝先长）
    childOverlap: 0.80,   // 父枝长到 80% 时子枝萌发
    budIn: 0.38,          // 花苞浮现时长
    openInterval: 0.34,   // 相邻花苞开放间隔（秒，按生长顺序）
    openDur: 1.05          // 单朵花开放时长
  };

  var FREE_CONFIG = {
    seed: 1,
    angle: 1.7,
    levels: 5,
    firstLength: 1.35,
    lengthRatio: 0.73,
    spread: 0.46,
    curvature: 0.14,
    radiusBase: 0.105,
    radiusTaper: 0.80,
    segDur: 0.72,
    sideDelay: 0.20,
    childOverlap: 0.80,
    budIn: 0.35,
    openInterval: 0.30,
    openDur: 0.95
  };

  function deg2rad(d) { return d * Math.PI / 180; }

  /* 找老干中心线上距 p 最近的点（投影），返回中心点点位与切向角 */
  function trunkNearest(p) {
    var best = null, bestD2 = Infinity;
    for (var i = 0; i < TRUNK.length - 1; i++) {
      var a = TRUNK[i], b = TRUNK[i + 1];
      var abx = b.x - a.x, aby = b.y - a.y;
      var len2 = abx * abx + aby * aby;
      var t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / len2, 0, 1);
      var cx = a.x + abx * t, cy = a.y + aby * t;
      var dx = p.x - cx, dy = p.y - cy;
      var d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = {
          x: cx, y: cy,
          r: lerp(a.r, b.r, t),
          tangentAngle: Math.atan2(aby, abx),
          radialX: dx, radialY: dy,
          dist: Math.sqrt(d2)
        };
      }
    }
    return best;
  }

  /* 由点击点求萌发方向：沿“干表面径向向外”并略带上扬 */
  function outwardAngle(p) {
    var n = trunkNearest(p);
    var rx = n.radialX, ry = n.radialY;
    var rl = Math.hypot(rx, ry);
    var ux, uy;
    if (rl < 1e-4) { ux = -0.35; uy = 0.94; } // 点在轴线上：默认向上偏左
    else { ux = rx / rl; uy = ry / rl; }
    // 径向 0.9 + 上扬 0.45 合成，梅枝多向上舒展
    var dx = ux * 0.9 + 0.0;
    var dy = uy * 0.9 + 0.45;
    return Math.atan2(dy, dx);
  }

  /*
   * 生成分形枝系。
   * opts: { origin:{x,y}, angle, seed, preset:bool, overrides... }
   * 返回 nodes（枝段，含生长时刻表）与 flowers（末端花苞，含开放次序）。
   */
  function generateTree(opts) {
    opts = opts || {};
    var cfg = {};
    var base = opts.preset ? PRESET_CONFIG : FREE_CONFIG;
    for (var k in base) if (Object.prototype.hasOwnProperty.call(base, k)) cfg[k] = base[k];
    if (opts.overrides) for (var k2 in opts.overrides) cfg[k2] = opts.overrides[k2];
    if (opts.origin) cfg.origin = opts.origin;
    if (typeof opts.angle === 'number') cfg.angle = opts.angle;
    if (typeof opts.seed === 'number') cfg.seed = opts.seed;

    var rand = mulberry32(cfg.seed);
    var nodes = [];
    var flowers = [];
    var idSeq = 0;
    var branchEnd = 0;
    var totalLength = 0;
    var bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };

    function noteBounds(x, y, pad) {
      pad = pad || 0;
      if (x - pad < bounds.minX) bounds.minX = x - pad;
      if (x + pad > bounds.maxX) bounds.maxX = x + pad;
      if (y - pad < bounds.minY) bounds.minY = y - pad;
      if (y + pad > bounds.maxY) bounds.maxY = y + pad;
    }

    /*
     * 递归长枝：
     * depth 从 1 开始；t0 为该段开始生长的秒数（相对枝系诞生）。
     * isMain 标记是否为继续主轴方向的“主枝”（先长、先开）。
     */
    function grow(depth, t0, px, py, angle, len, r0, isMain, parentId) {
      var dur = clamp(len * 0.55, 0.42, cfg.segDur * 1.15);
      var gStart = t0;
      var gEnd = t0 + dur;
      if (gEnd > branchEnd) branchEnd = gEnd;

      var ex = px + Math.cos(angle) * len;
      var ey = py + Math.sin(angle) * len;
      var r1 = r0 * cfg.radiusTaper;

      var node = {
        id: idSeq++,
        depth: depth,
        parentId: parentId == null ? -1 : parentId,
        main: !!isMain,
        x0: px, y0: py, x1: ex, y1: ey,
        angle: angle,
        length: len,
        r0: r0, r1: r1,
        growStart: gStart,
        growDur: dur,
        shade: INK_SHADES[Math.min(depth, INK_SHADES.length - 1)]
      };
      nodes.push(node);
      totalLength += len;
      noteBounds(px, py, r0);
      noteBounds(ex, ey, r1);

      if (depth >= cfg.levels) {
        // 末端花苞：本段长完后浮现；rank 按 DFS 主枝优先的遍历顺序
        var f = {
          id: flowers.length,
          rank: flowers.length,
          x: ex, y: ey,
          z: 0.28 + depth * 0.02,
          depth: depth,
          nodeId: node.id,
          budAt: gEnd + 0.05,
          openStart: 0, openDur: cfg.openDur,
          shadeIndex: flowers.length % 2
        };
        flowers.push(f);
        return;
      }

      // ---- 分形分叉：长度与角度均由本级（上一级）参数推出 ----
      var levelFactor = 1 - 0.05 * (depth - 1);           // 越往后分叉角越收
      var childLenMain = len * cfg.lengthRatio * (0.95 + rand() * 0.10);
      var childLenSide = len * cfg.lengthRatio * (0.90 + rand() * 0.12);
      var spread = cfg.spread * levelFactor * (0.85 + rand() * 0.30);
      var bend = (rand() - 0.5) * 2 * cfg.curvature;        // 继承式曲拐

      // 主枝：沿父向小幅偏摆，略有上扬惯性
      var mainDev = (rand() - 0.5) * 0.16 + bend * 0.6;
      var mainAngle = angle + mainDev + 0.03;

      // 侧枝：按随机左右分出，角度差 = 分形张角 + 抖动
      var sideSign = rand() < 0.5 ? -1 : 1;
      var sideAngle = angle + sideSign * spread + bend + (rand() - 0.5) * 0.18;

      var childT = gStart + dur * cfg.childOverlap;
      var sideT = childT + cfg.sideDelay * (0.7 + rand() * 0.6);

      // 先递归主枝（其末端花 rank 更小 → 先开），再递归侧枝
      grow(depth + 1, childT, ex, ey, mainAngle, childLenMain, r1, true, node.id);
      grow(depth + 1, sideT,  ex, ey, sideAngle, childLenSide, r1, false, node.id);
    }

    grow(1, 0, cfg.origin.x, cfg.origin.y, cfg.angle, cfg.firstLength, cfg.radiusBase, true, -1);

    // 花苞依次开放：全部枝段成形后，按生长顺序（主枝谱系在前）排期
    var firstOpen = branchEnd + 0.55;
    for (var i = 0; i < flowers.length; i++) {
      flowers[i].openStart = firstOpen + i * cfg.openInterval;
    }
    var bloomEnd = flowers[flowers.length - 1].openStart + cfg.openDur;

    return {
      nodes: nodes,
      flowers: flowers,
      config: cfg,
      branchEnd: branchEnd,
      bloomEnd: bloomEnd,
      totalLength: totalLength,
      maxDepth: cfg.levels,
      bounds: bounds
    };
  }

  // 按点击坐标生成自由枝系（种子由坐标决定，同一位置结果稳定）
  function treeFromPoint(p, preset) {
    if (preset) {
      return generateTree({ preset: true });
    }
    var seed = (Math.floor(p.x * 1000) * 73856093) ^ (Math.floor(p.y * 1000) * 19349663);
    return generateTree({
      preset: false,
      origin: { x: p.x, y: p.y },
      angle: outwardAngle(p),
      seed: seed >>> 0
    });
  }

  return {
    TAU: TAU,
    mulberry32: mulberry32,
    clamp: clamp,
    lerp: lerp,
    easeOutCubic: easeOutCubic,
    easeOutBack: easeOutBack,
    TRUNK: TRUNK,
    STUBS: STUBS,
    INK_SHADES: INK_SHADES,
    PRESET_ANCHOR: PRESET_ANCHOR,
    PRESET_CONFIG: PRESET_CONFIG,
    FREE_CONFIG: FREE_CONFIG,
    deg2rad: deg2rad,
    trunkNearest: trunkNearest,
    outwardAngle: outwardAngle,
    generateTree: generateTree,
    treeFromPoint: treeFromPoint
  };
});
