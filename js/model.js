/* ============================================================
 * 根构型剖面仪 — 数据模型层
 * 纯逻辑：种子随机、含水率场、孔隙网络、拓扑根系生成、RLD 计算
 * 不依赖 Konva / DOM，可在 Node 中直接自测。
 * ============================================================ */
(function (global) {
  'use strict';
  var RP = (global.RP = global.RP || {});

  RP.DMAX = 100;            // 土壤柱总深度 cm
  RP.COLUMN_WIDTH_CM = 30;  // 土壤柱横向代表宽度 cm
  RP.RLD_VOLUME = 4;        // 标定体积常数（1 cm 切片对应的代表性土壤体积 cm^3）

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  RP.clamp = clamp;

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
  RP.wrapAngle = wrapAngle;

  /* ---------- 种子随机（mulberry32） ---------- */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  RP.mulberry32 = mulberry32;

  /* ---------- 确定性二维值噪声（0..1） ---------- */
  function makeNoise2D(seed) {
    var rnd = mulberry32(seed >>> 0);
    var p = new Uint8Array(256);
    for (var i = 0; i < 256; i++) p[i] = i;
    for (var j = 255; j > 0; j--) {
      var k = Math.floor(rnd() * (j + 1));
      var tmp = p[j]; p[j] = p[k]; p[k] = tmp;
    }
    var perm = new Uint8Array(512);
    for (var m = 0; m < 512; m++) perm[m] = p[m & 255];
    function hash(ix, iy) {
      return perm[(perm[ix & 255] + (iy & 255)) & 255] / 255;
    }
    function smooth(t) { return t * t * (3 - 2 * t); }
    return function (x, y) {
      var x0 = Math.floor(x), y0 = Math.floor(y);
      var fx = smooth(x - x0), fy = smooth(y - y0);
      var n00 = hash(x0, y0), n10 = hash(x0 + 1, y0);
      var n01 = hash(x0, y0 + 1), n11 = hash(x0 + 1, y0 + 1);
      var nx0 = n00 * (1 - fx) + n10 * fx;
      var nx1 = n01 * (1 - fx) + n11 * fx;
      return nx0 * (1 - fy) + nx1 * fy;
    };
  }
  RP.makeNoise2D = makeNoise2D;

  /* ---------- 含水率场（体积含水率，分数） ----------
   * d: 深度 cm（0=地表）；u: 柱内横向归一化坐标 0..1
   * comp: {top,bottom} 压实层深度区间，压实层持水更强 */
  function moistureAt(d, u, comp, noise) {
    var th = 0.27
      + 0.120 * Math.exp(-((d - 16) * (d - 16)) / (2 * 81))   // 雨后湿润锋 ~16cm
      - 0.070 * Math.exp(-(d * d) / (2 * 25))                 // 地表蒸发干层
      + 0.025 * Math.sin(d * 0.21 + 1.7)
      + (noise(u * 3.2 + 10, d * 0.11) - 0.5) * 0.09
      + (noise(u * 9.0 + 40, d * 0.33) - 0.5) * 0.035;
    if (comp && d >= comp.top && d <= comp.bottom) {
      th += 0.055 + (noise(u * 5 + 7, d * 0.4) - 0.5) * 0.03; // 压实层保水
    }
    return clamp(th, 0.10, 0.52);
  }
  RP.moistureAt = moistureAt;

  function sliceMoisture(d, comp, noise, samples) {
    samples = samples || 28;
    var s = 0;
    for (var i = 0; i < samples; i++) s += moistureAt(d, i / (samples - 1), comp, noise);
    return s / samples;
  }
  RP.sliceMoisture = sliceMoisture;

  /* 含水率色标：干沙色 → 壤棕 → 湿暗蓝 */
  var MOIST_STOPS = [
    [0.10, [203, 168, 110]],
    [0.20, [176, 132, 82]],
    [0.30, [128, 92, 56]],
    [0.38, [86, 92, 96]],
    [0.46, [52, 104, 148]],
    [0.55, [30, 74, 128]]
  ];
  RP.moistureColor = function (th, alpha) {
    th = clamp(th, MOIST_STOPS[0][0], MOIST_STOPS[MOIST_STOPS.length - 1][0]);
    var i = 0;
    while (i < MOIST_STOPS.length - 2 && th > MOIST_STOPS[i + 1][0]) i++;
    var a = MOIST_STOPS[i], b = MOIST_STOPS[i + 1];
    var t = (th - a[0]) / (b[0] - a[0]);
    var r = Math.round(a[1][0] + (b[1][0] - a[1][0]) * t);
    var g = Math.round(a[1][1] + (b[1][1] - a[1][1]) * t);
    var bl = Math.round(a[1][2] + (b[1][2] - a[1][2]) * t);
    if (alpha === undefined || alpha === 1) return 'rgb(' + r + ',' + g + ',' + bl + ')';
    return 'rgba(' + r + ',' + g + ',' + bl + ',' + alpha + ')';
  };

  /* ---------- 土壤孔隙网络（节点=孔隙体，边=孔喉） ---------- */
  RP.buildPores = function (seed) {
    var rnd = mulberry32((seed ^ 0x51f15e) >>> 0);
    var nodes = [];
    var ROWS = 17, COLS = 7;
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        nodes.push({
          u: clamp((c + 0.5) / COLS + (rnd() - 0.5) * 0.13, 0.04, 0.96),
          d: clamp(((r + 0.5) / ROWS) * RP.DMAX + (rnd() - 0.5) * (RP.DMAX / ROWS) * 0.9, 1, 99),
          ru: 0.010 + rnd() * 0.024,          // 孔隙半径 / 柱宽
          ch: rnd() < 0.16                     // 优势通道孔
        });
      }
    }
    var edges = [];
    var seen = {};
    for (var i = 0; i < nodes.length; i++) {
      var a = nodes[i], cand = [];
      for (var j = 0; j < nodes.length; j++) {
        if (i === j) continue;
        var b = nodes[j];
        var dx = (b.u - a.u) * RP.COLUMN_WIDTH_CM;
        var dd = b.d - a.d;
        var dist = Math.sqrt(dx * dx + dd * dd);
        if (dist < 11) cand.push({ j: j, dist: dist });
      }
      cand.sort(function (p, q) { return p.dist - q.dist; });
      var k = 2 + Math.floor(rnd() * 2);
      for (var t = 0; t < Math.min(k, cand.length); t++) {
        var jj = cand[t].j;
        var key = i < jj ? i + '-' + jj : jj + '-' + i;
        if (seen[key]) continue;
        if (rnd() < 0.82) { seen[key] = 1; edges.push({ a: i, b: jj, w: 0.5 + rnd() * 0.9 }); }
      }
    }
    return { nodes: nodes, edges: edges };
  };

  /* ---------- 折线工具 ---------- */
  function lengthOf(pts) {
    var L = 0;
    for (var i = 0; i < pts.length - 1; i++) {
      L += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].d - pts[i].d);
    }
    return L;
  }
  RP.lengthOf = lengthOf;

  function tangentAt(pts, dist) {
    var acc = 0;
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var seg = Math.hypot(b.x - a.x, b.d - a.d) || 1e-6;
      if (acc + seg >= dist || i === pts.length - 2) {
        var t = clamp((dist - acc) / seg, 0, 1);
        return {
          x: a.x + (b.x - a.x) * t,
          d: a.d + (b.d - a.d) * t,
          phi: Math.atan2(b.d - a.d, b.x - a.x)
        };
      }
      acc += seg;
    }
    var last = pts[pts.length - 1];
    return { x: last.x, d: last.d, phi: 0 };
  }

  /* 沿航向逐步生长一条根；遇到压实层则偏转、短穿后停止 */
  function growPath(rnd, x0, d0, phi0, maxLen, comp, step) {
    step = step || 1.0;
    var pts = [{ x: x0, d: d0 }];
    var x = x0, d = d0, phi = phi0;
    var sgn = Math.cos(phi0) >= 0 ? 1 : -1;
    var crossed = false, inBand = 0;
    var nSteps = Math.max(2, Math.round(maxLen / step));
    for (var k = 0; k < nSteps; k++) {
      phi += (rnd() - 0.5) * 0.12 + (Math.PI / 2 - phi) * 0.015; // 随机弯曲 + 向地性
      if (crossed) {
        var horiz = sgn === 1 ? 0.08 : Math.PI - 0.08;          // 压实层内沿层横向伸展
        phi += (horiz - phi) * 0.22;
      }
      x += Math.cos(phi) * step;
      d += Math.sin(phi) * step;
      pts.push({ x: x, d: d });
      if (comp && d >= comp.top && d <= comp.bottom) { crossed = true; inBand++; }
      if (crossed && inBand >= 2 + Math.floor(rnd() * 3)) break; // 穿透受阻 → 明显变短
      if (d > 99.5 || d < -1 || Math.abs(x) > 47) break;
    }
    return { pts: pts, crossed: crossed };
  }

  function growFine(rnd, x0, d0, phi0, len) {
    var step = 0.7;
    var pts = [{ x: x0, d: d0 }];
    var x = x0, d = d0, phi = phi0;
    var n = Math.max(2, Math.round(len / step));
    for (var k = 0; k < n; k++) {
      phi += (rnd() - 0.5) * 0.28 + (Math.PI / 2 - phi) * 0.03;
      x += Math.cos(phi) * step;
      d += Math.sin(phi) * step;
      pts.push({ x: x, d: d });
      if (d > 99 || Math.abs(x) > 48) break;
    }
    return { pts: pts };
  }

  /* ---------- 拓扑根系生成（压实层位置会改变侧根长度与分枝密度） ---------- */
  RP.buildRoots = function (seed, comp) {
    var rnd = mulberry32(seed >>> 0);
    var model = { seed: seed, comp: comp ? { top: comp.top, bottom: comp.bottom, center: comp.center } : null, tap: [], laterals: [] };

    // 主根：近直立、轻微摆动、逐渐变细由渲染分段宽度表达
    var phase = rnd() * Math.PI * 2;
    for (var i = 0; i <= 20; i++) {
      var td = (i / 20) * 88;
      model.tap.push({ x: Math.sin(td * 0.09 + phase) * 1.8 + (rnd() - 0.5) * 1.4, d: td });
    }

    var M = 14; // 一级侧根数量（拓扑编号稳定，便于掰角状态跨重建保留）
    for (var i2 = 0; i2 < M; i2++) {
      var attD = clamp(4 + ((i2 + 0.5) / M) * 82 + (rnd() - 0.5) * 3.5, 3, 92);
      var sgn = rnd() < 0.5 ? 1 : -1;
      var tilt = 0.10 + rnd() * 0.42;
      var phi0 = sgn === 1 ? tilt : Math.PI - tilt;
      var depthFactor = 1 - 0.30 * (attD / 100);
      var maxLen = (22 + rnd() * 12) * depthFactor;

      var g = growPath(rnd, 0, attD, phi0, maxLen, comp, 1.0);
      var lat = { id: i2, sgn: sgn, attD: attD, phi0: phi0, pts: g.pts, crossed: g.crossed, subs: [] };

      // 二级侧根：沿一级根按弧长规则着生，交替两侧
      var L = lengthOf(g.pts);
      var spacing = 3.4 + rnd() * 1.8;
      for (var dist = 2.2 + rnd() * 1.2; dist < L - 0.8; dist += spacing) {
        var tg = tangentAt(g.pts, dist);
        var side = rnd() < 0.5 ? 1 : -1;
        var ang = tg.phi + side * (0.5 + rnd() * 0.6) + (rnd() - 0.5) * 0.2;
        var len = (2.0 + rnd() * 3.4) * (0.75 + 0.35 * (1 - dist / L));
        lat.subs.push({ pts: growFine(rnd, tg.x, tg.d, ang, len).pts, cluster: false });
      }

      // 压实层响应：穿层侧根在层内密集萌生短二级根（变密）
      if (g.crossed && comp) {
        var bandAnchors = g.pts.filter(function (p) {
          return p.d >= comp.top - 1.5 && p.d <= comp.bottom + 1.5;
        });
        var clusterN = 4 + Math.floor(rnd() * 4);
        for (var c = 0; c < clusterN; c++) {
          var anchor = bandAnchors.length
            ? bandAnchors[Math.floor(rnd() * bandAnchors.length)]
            : g.pts[g.pts.length - 1];
          var cang = phi0 + (rnd() - 0.5) * 2.4 + (rnd() - 0.5) * 0.4;
          lat.subs.push({
            pts: growFine(rnd, anchor.x, anchor.d, cang, 1.1 + rnd() * 2.4).pts,
            cluster: true
          });
        }
        for (var c2 = 0; c2 < 3; c2++) {
          var a2 = bandAnchors.length ? bandAnchors[Math.floor(rnd() * bandAnchors.length)] : g.pts[g.pts.length - 1];
          lat.subs.push({
            pts: growFine(rnd, a2.x, a2.d, phi0 + (rnd() - 0.5) * 3.0, 0.8 + rnd() * 1.2).pts,
            cluster: true
          });
        }
      }
      model.laterals.push(lat);
    }
    return model;
  };

  /* ---------- 根长密度：深度带 [dC-half, dC+half] 内的根长 ---------- */
  RP.lengthInDepthBand = function (pts, dC, half) {
    var L = 0;
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var d0 = Math.min(a.d, b.d), d1 = Math.max(a.d, b.d);
      var lo = Math.max(d0, dC - half), hi = Math.min(d1, dC + half);
      if (hi <= lo) continue;
      var dd = b.d - a.d;
      var t0, t1;
      if (Math.abs(dd) < 1e-6) { t0 = 0; t1 = 1; }
      else {
        t0 = clamp((lo - a.d) / dd, 0, 1);
        t1 = clamp((hi - a.d) / dd, 0, 1);
      }
      if (t1 > t0) L += Math.hypot(b.x - a.x, b.d - a.d) * (t1 - t0);
    }
    return L;
  };

  /* 当前切片的基础 RLD（未计掰开扰动），单位 cm·cm^-3 */
  RP.rldAt = function (model, dC) {
    var half = 0.5; // 切片厚度 1 cm
    var L = RP.lengthInDepthBand(model.tap, dC, half) * 0.9;
    for (var i = 0; i < model.laterals.length; i++) {
      var lat = model.laterals[i];
      L += RP.lengthInDepthBand(lat.pts, dC, half);
      for (var j = 0; j < lat.subs.length; j++) {
        L += RP.lengthInDepthBand(lat.subs[j].pts, dC, half);
      }
    }
    return L / RP.RLD_VOLUME;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
