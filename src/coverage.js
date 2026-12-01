/*
 * coverage.js — 野战阵地视域遮挡几何核心（无 DOM / 无 Konva 依赖）
 *
 * 坐标约定（与 Konva 画布一致，y 轴向下 = 南向）：
 *   方位角 az：正北为 0°，顺时针增加（东 90° / 南 180° / 西 270°）。
 *   单位方向向量 d(az) = (sin az, -cos az)。
 *
 * 遮挡模型（题目允许的简化）：
 *   每个土坡 / 建筑在平面图上有闭合轮廓 poly；沿每条方位射线求交，
 *   得到射线穿过地物的区间，并把地形展开成“距离—高程”折线剖面：
 *     - 垄状土坡 ridge：沿脊轴方向扫掠，横断面为给定折线 profile（q∈[-1,1]）；
 *     - 圆丘 mound：轮廓为确定性不规则多边形，射线弦上用固定折线剖面；
 *     - 建筑 building：平顶，剖面为阶跃（墙根 0 → 屋顶 H → 墙根 0）。
 *   遮蔽角 m(θ) = 剖面上所有高于地面的顶点中，相对天线相位中心仰角的最大值：
 *                 m = max atan2(z - hA, t)   （t 为沿射线水平距离，米）
 *   扇区逐度削切半径 rCut = 沿射线第一个高程不低于天线高度 hA 的剖面顶点距离
 *                 （地平线首次抬升到天线高度处；全程低于天线则不削）。
 *   最终该方位扇区半径 rEff = min(作用半径, 场地边界距离, rCut)。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Coverage = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var RAD = Math.PI / 180;
  var DEG = 180 / Math.PI;

  var FIELD = { w: 1600, h: 1100 };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function normDeg(a) { a = a % 360; if (a < 0) a += 360; return a; }

  /** 方位角 → 屏幕坐标单位方向（x 东，y 南） */
  function azDir(azDeg) {
    var a = azDeg * RAD;
    return { x: Math.sin(a), y: -Math.cos(a) };
  }

  /** 点是否在多边形内（射线法） */
  function pointInPoly(p, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if (((a.y > p.y) !== (b.y > p.y)) &&
          (p.x < (b.x - a.x) * (p.y - a.y) / ((b.y - a.y) || 1e-12) + a.x)) {
        inside = !inside;
      }
    }
    return inside;
  }

  /** 射线 O + t*D 与线段 AB 的交点参数 t（D 为单位向量）；无交返回 null */
  function raySegmentT(o, d, a, b) {
    var ex = b.x - a.x, ey = b.y - a.y;
    var den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-12) return null;
    var qx = a.x - o.x, qy = a.y - o.y;
    var t = (qx * ey - qy * ex) / den;
    var u = (qx * d.y - qy * d.x) / den; // Q × D / (D × E)
    if (t >= -1e-6 && u >= -1e-6 && u <= 1 + 1e-6) return Math.max(0, t);
    return null;
  }

  /** 射线与闭合多边形所有边的交点距离（排序、去重） */
  function rayPolygonTs(o, d, poly, maxT) {
    var ts = [];
    for (var i = 0; i < poly.length; i++) {
      var t = raySegmentT(o, d, poly[i], poly[(i + 1) % poly.length]);
      if (t != null && t <= maxT + 1e-6) ts.push(t);
    }
    ts.sort(function (a, b) { return a - b; });
    var out = [];
    for (var k = 0; k < ts.length; k++) {
      if (!out.length || Math.abs(ts[k] - out[out.length - 1]) > 0.6) out.push(ts[k]);
    }
    return out;
  }

  /** 射线在场地矩形内的可行长度（原点在场内时为到前方边界距离） */
  function fieldRayLength(o, d, field) {
    field = field || FIELD;
    var tmin = 0, tmax = Infinity;
    var axes = [
      [o.x, d.x, 0, field.w],
      [o.y, d.y, 0, field.h]
    ];
    for (var i = 0; i < 2; i++) {
      var p = axes[i][0], dd = axes[i][1], lo = axes[i][2], hi = axes[i][3];
      if (Math.abs(dd) < 1e-12) {
        if (p < lo || p > hi) return 0;
      } else {
        var t1 = (lo - p) / dd, t2 = (hi - p) / dd;
        if (t1 > t2) { var tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
      }
    }
    return Math.max(0, tmax - Math.max(0, tmin));
  }

  /** 折线剖面插值：qs 升序的 [q, frac] 控制点 */
  function profAt(profile, q) {
    if (q <= profile[0][0]) return profile[0][1];
    var last = profile[profile.length - 1];
    if (q >= last[0]) return last[1];
    for (var i = 0; i < profile.length - 1; i++) {
      var p0 = profile[i], p1 = profile[i + 1];
      if (q >= p0[0] && q <= p1[0]) {
        var f = (q - p0[0]) / ((p1[0] - p0[0]) || 1e-12);
        return p0[1] + (p1[1] - p0[1]) * f;
      }
    }
    return last[1];
  }

  /** 生成带切角的垄状土坡轮廓（8 点，同时用于绘制与求交） */
  function ridgePolygon(cx, cy, phi, L, W, chamfer) {
    var eL = { x: Math.cos(phi), y: Math.sin(phi) };
    var eW = { x: -Math.sin(phi), y: Math.cos(phi) };
    var hl = L / 2, hw = W / 2, ch = Math.min(chamfer || 18, hw * 0.6, hl * 0.3);
    var loc = [
      [-hl + ch, -hw], [hl - ch, -hw],
      [hl, -hw + ch], [hl, hw - ch],
      [hl - ch, hw], [-hl + ch, hw],
      [-hl, hw - ch], [-hl, -hw + ch]
    ];
    return loc.map(function (ab) {
      var a = ab[0], b = ab[1];
      return { x: cx + eL.x * a + eW.x * b, y: cy + eL.y * a + eW.y * b };
    });
  }

  /** 确定性不规则圆丘轮廓 */
  function moundPolygon(cx, cy, rx, ry, seed, n) {
    n = n || 22;
    var pts = [];
    for (var i = 0; i < n; i++) {
      var ang = (i / n) * Math.PI * 2;
      var wob = 1 + 0.1 * Math.sin(3 * ang + seed) + 0.06 * Math.sin(7 * ang + seed * 1.7);
      pts.push({ x: cx + Math.cos(ang) * rx * wob, y: cy + Math.sin(ang) * ry * wob });
    }
    return pts;
  }

  /** 弦向折线剖面（圆丘用）：[弦内位置比例, 高度比例] */
  var CHORD_PROFILE = [[0, 0], [0.18, 0.45], [0.5, 1], [0.82, 0.45], [1, 0]];

  /** 把交点距离组织成射线穿过地物的区间；末个交点超出 R 时以 R 收口 */
  function intervalsFromTs(ts, R) {
    var iv = [];
    for (var k = 0; k + 1 < ts.length; k += 2) iv.push([ts[k], ts[k + 1]]);
    if (ts.length % 2 === 1) iv.push([ts[ts.length - 1], R]);
    return iv;
  }

  /**
   * 求单种地物沿射线的地形折线剖面。
   * 返回 { polyline: [{t,z}] }，t 为距天线的水平距离，z 为该处地形高程。
   */
  function rayProfile(obs, o, d, R) {
    var poly = obs.poly;
    if (pointInPoly(o, poly)) return { polyline: [] }; // 天线位于地物内，跳过
    var ts = rayPolygonTs(o, d, poly, R);
    var line = [];
    var intervals = intervalsFromTs(ts, R);

    if (obs.kind === 'building') {
      for (var k = 0; k < intervals.length; k++) {
        var t0 = intervals[k][0], t1 = intervals[k][1];
        line.push({ t: t0, z: 0 }, { t: t0, z: obs.height },
                  { t: t1, z: obs.height }, { t: t1, z: 0 });
      }
      return { polyline: line };
    }

    if (obs.kind === 'ridge') {
      if (!intervals.length) return { polyline: [] };
      var ra = intervals[0][0], rb = intervals[0][1]; // 垄轮廓为凸多边形，取首区间
      var eL = { x: Math.cos(obs.phi), y: Math.sin(obs.phi) };
      var eW = { x: -Math.sin(obs.phi), y: Math.cos(obs.phi) };
      var hw = obs.width / 2;
      var b0 = (o.x - obs.cx) * eW.x + (o.y - obs.cy) * eW.y;
      var db = d.x * eW.x + d.y * eW.y;
      var cand = [ra, rb];
      for (var i = 0; i < obs.profile.length; i++) {
        var q = obs.profile[i][0];
        if (Math.abs(db) > 1e-9) {
          var tq = (q * hw - b0) / db;
          if (tq > ra - 0.6 && tq < rb + 0.6) cand.push(clamp(tq, ra, rb));
        }
      }
      cand.sort(function (a, b) { return a - b; });
      var uniq = [];
      for (var c = 0; c < cand.length; c++) {
        if (!uniq.length || Math.abs(cand[c] - uniq[uniq.length - 1]) > 0.4) uniq.push(cand[c]);
      }
      line.push({ t: ra, z: 0 });
      for (var u = 0; u < uniq.length; u++) {
        var t = uniq[u];
        var b = b0 + db * t;
        var qq = clamp(b / hw, -1, 1);
        line.push({ t: t, z: obs.height * profAt(obs.profile, qq) });
      }
      line.push({ t: rb, z: 0 });
      return { polyline: line };
    }

    if (obs.kind === 'mound') {
      for (var m = 0; m < intervals.length; m++) {
        var ma = intervals[m][0], mb = intervals[m][1];
        line.push({ t: ma, z: 0 });
        for (var cp = 1; cp < CHORD_PROFILE.length - 1; cp++) {
          var frac = CHORD_PROFILE[cp][0], hf = CHORD_PROFILE[cp][1];
          line.push({ t: ma + frac * (mb - ma), z: obs.height * hf });
        }
        line.push({ t: mb, z: 0 });
      }
      return { polyline: line };
    }

    return { polyline: line };
  }

  /**
   * 沿指定方位射线做完整遮挡计算。
   * 遮蔽角 maskDeg = 剖面上最高角点的仰角（max atan2(z-hA,t)）。
   * 削切距离 rCut = 沿射线第一个高程不低于天线相位中心的剖面顶点距离
   *                （即地平线首次抬升到天线高度处；无则 Infinity，扇区不削）。
   * 返回 { dir, maskDeg, crest, rCut, charts, points }
   */
  function castRay(terrain, o, azDeg, R, hA) {
    var d = azDir(azDeg);
    var charts = [];
    var above = []; // 高于地面的剖面顶点（参与遮蔽角/削切）

    for (var i = 0; i < terrain.length; i++) {
      var obs = terrain[i];
      var pr = rayProfile(obs, o, d, R);
      if (!pr.polyline.length) continue;
      charts.push({ obs: obs, polyline: pr.polyline });
      for (var j = 0; j < pr.polyline.length; j++) {
        var p = pr.polyline[j];
        if (p.t > 0.01 && p.z > 0.05) {
          above.push({ t: p.t, z: p.z, obsId: obs.id, obsName: obs.name, color: obs.color });
        }
      }
    }

    var maskDeg = null, crest = null, rCut = Infinity;
    // above 按地物遍历顺序收集；削切需沿距离排序取“第一个”
    var byT = above.slice().sort(function (a, b) { return a.t - b.t; });
    for (var k = 0; k < byT.length; k++) {
      var pt = byT[k];
      var beta = Math.atan2(pt.z - hA, pt.t) * DEG;
      pt.betaDeg = beta;
      if (crest === null || beta > crest.betaDeg) crest = pt;
      if (isFinite(rCut) === false && pt.z >= hA - 1e-6) rCut = pt.t;
    }
    if (crest) maskDeg = crest.betaDeg;

    return { dir: d, maskDeg: maskDeg, crest: crest, rCut: rCut, charts: charts, points: above };
  }

  /** 单副天线：逐度（1° 步进）计算扇形削切环与读数 */
  function computeStation(ant, terrain, field) {
    field = field || FIELD;
    var half = ant.azWidth / 2;
    var N = Math.max(6, Math.round(ant.azWidth)); // 每度一条射线
    var ring = [[ant.x, ant.y]];
    var rays = [];
    var rFieldCenter = fieldRayLength({ x: ant.x, y: ant.y }, azDir(ant.az), field);

    for (var i = 0; i <= N; i++) {
      var theta = ant.az - half + (ant.azWidth * i) / N;
      var cast = castRay(terrain, { x: ant.x, y: ant.y }, theta, ant.range, ant.h);
      var rf = fieldRayLength({ x: ant.x, y: ant.y }, cast.dir, field);
      var rMax = Math.min(ant.range, rf);
      var r = (cast.crest === null) ? rMax : Math.min(rMax, cast.rCut);
      r = Math.max(0, r);
      ring.push([ant.x + cast.dir.x * r, ant.y + cast.dir.y * r]);
      rays.push({
        theta: normDeg(theta),
        r: r,
        rMax: rMax,
        mask: cast.maskDeg,
        crest: cast.crest
      });
    }

    // 法线方位（精确 az）的当前遮蔽角读数
    var center = castRay(terrain, { x: ant.x, y: ant.y }, ant.az, ant.range, ant.h);
    var rfC = fieldRayLength({ x: ant.x, y: ant.y }, center.dir, field);
    var rCenterMax = Math.min(ant.range, rfC);
    var rCenter = center.crest === null ? rCenterMax : Math.min(rCenterMax, center.rCut);

    return {
      ring: ring,
      rays: rays,
      area: ringArea(ring),
      center: center,
      rCenter: Math.max(0, rCenter),
      rFieldCenter: rFieldCenter
    };
  }

  /** 鞋带公式求环面积（m²），ring 为 [x,y] 数组，不必闭合 */
  function ringArea(ring) {
    var s = 0;
    for (var i = 0, n = ring.length; i < n; i++) {
      var a = ring[i], b = ring[(i + 1) % n];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(s) / 2;
  }

  /** 归一化 clipping 库返回的环（去掉首尾重复点） */
  function normalizeRing(ring) {
    var out = ring.map(function (p) { return [p[0], p[1]]; });
    if (out.length > 1) {
      var a = out[0], b = out[out.length - 1];
      if (Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7) out.pop();
    }
    return out;
  }

  /**
   * 预置地形：若干土坡（垄/丘）+ 建筑轮廓。
   * 坐标单位米，场地 1600(x 东) × 1100(y 南)。
   */
  function createTerrain() {
    var terrain = [
      {
        id: 'R1', name: '北岭主土坡', kind: 'ridge',
        cx: 820, cy: 300, phi: 0.0, length: 640, width: 170, height: 26,
        labelPos: { x: 600, y: 192 },
        profile: [[-1, 0], [-0.65, 0.3], [-0.3, 0.78], [0, 1], [0.3, 0.78], [0.65, 0.3], [1, 0]],
        fill: '#b08d57', stroke: '#6f5326', contour: 'rgba(96,72,32,0.55)',
        poly: null
      },
      {
        id: 'R2', name: '西南斜脊', kind: 'ridge',
        cx: 372, cy: 662, phi: -28 * RAD, length: 470, width: 142, height: 15,
        profile: [[-1, 0], [-0.6, 0.34], [-0.25, 0.8], [0, 1], [0.25, 0.8], [0.6, 0.34], [1, 0]],
        fill: '#a9854f', stroke: '#684d22', contour: 'rgba(92,68,30,0.55)',
        poly: null
      },
      {
        id: 'R3', name: '东岗圆丘', kind: 'mound',
        cx: 1284, cy: 762, rx: 132, ry: 118, seed: 2.3, height: 12,
        fill: '#b7945c', stroke: '#74572a', contour: 'rgba(96,72,32,0.5)',
        poly: null
      },
      {
        id: 'R4', name: '南堤土坡', kind: 'ridge',
        cx: 985, cy: 985, phi: 0.04, length: 392, width: 112, height: 9,
        profile: [[-1, 0], [-0.55, 0.4], [0, 1], [0.55, 0.4], [1, 0]],
        fill: '#ad8a52', stroke: '#6b5024', contour: 'rgba(96,72,32,0.5)',
        poly: null
      },
      {
        id: 'B1', name: '东北建筑群', kind: 'building',
        poly: [
          { x: 1122, y: 208 }, { x: 1246, y: 208 }, { x: 1246, y: 292 }, { x: 1122, y: 292 }
        ],
        height: 24, fill: '#9fb0c3', stroke: '#41506a', roof: 'rgba(255,255,255,0.35)'
      },
      {
        id: 'B2', name: '西北营房', kind: 'building',
        poly: [
          { x: 104, y: 164 }, { x: 196, y: 164 }, { x: 196, y: 238 }, { x: 104, y: 238 }
        ],
        height: 16, fill: '#a7b4c4', stroke: '#46566e', roof: 'rgba(255,255,255,0.35)'
      },
      {
        id: 'B3', name: '中央L形楼', kind: 'building',
        poly: [
          { x: 636, y: 782 }, { x: 752, y: 782 }, { x: 752, y: 822 },
          { x: 832, y: 822 }, { x: 832, y: 912 }, { x: 762, y: 912 },
          { x: 762, y: 852 }, { x: 636, y: 852 }
        ],
        height: 20, fill: '#98a9bd', stroke: '#3f4e66', roof: 'rgba(255,255,255,0.35)'
      },
      {
        id: 'B4', name: '东侧高塔', kind: 'building',
        poly: [
          { x: 1330, y: 360 }, { x: 1432, y: 360 }, { x: 1432, y: 482 }, { x: 1330, y: 482 }
        ],
        height: 28, fill: '#8fa2ba', stroke: '#39485f', roof: 'rgba(255,255,255,0.4)'
      },
      {
        id: 'B5', name: '北岭脚下小屋', kind: 'building',
        poly: [
          { x: 392, y: 118 }, { x: 472, y: 118 }, { x: 472, y: 182 }, { x: 392, y: 182 }
        ],
        height: 12, fill: '#aab7c7', stroke: '#48576e', roof: 'rgba(255,255,255,0.35)'
      }
    ];
    // 生成轮廓多边形（几何与绘制共用同一份）
    terrain.forEach(function (o) {
      if (o.kind === 'ridge') o.poly = ridgePolygon(o.cx, o.cy, o.phi, o.length, o.width, 20);
      else if (o.kind === 'mound') o.poly = moundPolygon(o.cx, o.cy, o.rx, o.ry, o.seed);
    });
    return terrain;
  }

  return {
    FIELD: FIELD,
    RAD: RAD, DEG: DEG,
    clamp: clamp, normDeg: normDeg, azDir: azDir,
    pointInPoly: pointInPoly, rayPolygonTs: rayPolygonTs, fieldRayLength: fieldRayLength,
    ridgePolygon: ridgePolygon, moundPolygon: moundPolygon, profAt: profAt,
    rayProfile: rayProfile, castRay: castRay, computeStation: computeStation,
    ringArea: ringArea, normalizeRing: normalizeRing,
    createTerrain: createTerrain
  };
});
