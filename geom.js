/*
 * geom.js — 曲水流觞的路径几何（纯数学模块，无 Two.js 依赖，可在 Node 中验证）
 *
 * 用向心 Catmull-Rom 样条从控制点生成密集折线，预计算每个采样点的：
 *   - 切线角 theta、有符号曲率 kappa（按弧长参数化，1/px）
 *   - 水面半宽 halfW
 * 并给出沿路径的自然速度场 vGeom(s)：v = vMax / (1 + (kappa*Rc)^beta)
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.QSSGeom = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function dist(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }

  // 向心 Catmull-Rom（alpha=0.5），返回曲线上 t∈[0,1] 的点
  // 调用方须保证 p0..p3 互不相同（端点用外推虚点，见 buildPath）
  function catmullRom(p0, p1, p2, p3, t) {
    const alpha = 0.5;
    function tj(ti, pa, pb) {
      const d = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      return ti + Math.pow(Math.max(d, 1e-6), alpha);
    }
    const t0 = 0;
    const t1 = tj(t0, p0, p1);
    const t2 = tj(t1, p1, p2);
    const t3 = tj(t2, p2, p3);
    const tt = t1 + (t2 - t1) * t;

    function lerp(a, b, u) { return a + (b - a) * u; }
    function safeLerp(a, b, u) {
      if (!isFinite(u)) u = 0;
      u = Math.max(0, Math.min(1, u));
      return a + (b - a) * u;
    }
    const A1x = safeLerp(p0.x, p1.x, (tt - t0) / (t1 - t0));
    const A1y = safeLerp(p0.y, p1.y, (tt - t0) / (t1 - t0));
    const A2x = safeLerp(p1.x, p2.x, (tt - t1) / (t2 - t1));
    const A2y = safeLerp(p1.y, p2.y, (tt - t1) / (t2 - t1));
    const A3x = safeLerp(p2.x, p3.x, (tt - t2) / (t3 - t2));
    const A3y = safeLerp(p2.y, p3.y, (tt - t2) / (t3 - t2));
    const B1x = safeLerp(A1x, A2x, (tt - t1) / (t2 - t1));
    const B1y = safeLerp(A1y, A2y, (tt - t1) / (t2 - t1));
    const B2x = safeLerp(A2x, A3x, (tt - t2) / (t3 - t2));
    const B2y = safeLerp(A2y, A3y, (tt - t2) / (t3 - t2));
    return {
      x: safeLerp(B1x, B2x, (tt - t2) / (t2 - t1)),
      y: safeLerp(B1y, B2y, (tt - t2) / (t2 - t1))
    };
  }

  // 线性插值
  function interpLinear(a, b, u) { return a + (b - a) * u; }

  // 按控制点宽度做线性插值（每段内部），再给半宽
  function widthAt(controlWidths, segIndex, u) {
    const w0 = controlWidths[segIndex];
    const w1 = controlWidths[segIndex + 1];
    return interpLinear(w0, w1, u);
  }

  /**
   * 构建整条路径
   * @param {Array<{x:number,y:number,w:number}>} controls 控制点（含水面全宽 w）
   * @param {number} samplesPerSeg 每段采样数
   * @param {object} opts { vMax, Rc, beta }
   */
  function buildPath(controls, samplesPerSeg, opts) {
    opts = opts || {};
    const vMax = opts.vMax || 150;
    const Rc = opts.Rc || 90;
    const beta = opts.beta == null ? 1.6 : opts.beta;

    const pts = [];
    let widthFull = [];
    const n = controls.length;

    for (let i = 0; i < n - 1; i++) {
      // 端点用外推虚点，保证四点互不相同
      let p0;
      if (i === 0) {
        p0 = {
          x: controls[0].x - (controls[1].x - controls[0].x),
          y: controls[0].y - (controls[1].y - controls[0].y)
        };
      } else p0 = controls[i - 1];
      const p1 = controls[i];
      const p2 = controls[i + 1];
      let p3;
      if (i === n - 2) {
        const a = controls[n - 2], b = controls[n - 1];
        p3 = { x: b.x + (b.x - a.x), y: b.y + (b.y - a.y) };
      } else p3 = controls[i + 2];
      for (let j = 0; j < samplesPerSeg; j++) {
        const u = j / samplesPerSeg;
        const p = catmullRom(p0, p1, p2, p3, u);
        pts.push(p);
        widthFull.push(widthAt(controls.map(c => c.w), i, u));
      }
    }
    pts.push({ x: controls[n - 1].x, y: controls[n - 1].y });
    widthFull.push(controls[n - 1].w);

    // —— 等弧长重采样：消除样条停滞产生的零长度/重复点，保证差分稳定 ——
    const rawN = pts.length;
    const rawS = new Float64Array(rawN);
    for (let i = 1; i < rawN; i++) {
      rawS[i] = rawS[i - 1] + dist(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    }
    const rawL = rawS[rawN - 1];
    const targetCount = Math.max(400, Math.floor(rawL / 4)); // 间距约 4px
    const rsPts = [];
    const rsW = [];
    let ri = 0;
    for (let k = 0; k < targetCount; k++) {
      const target = rawL * k / (targetCount - 1);
      while (ri < rawN - 2 && rawS[ri + 1] < target) ri++;
      const segLen = Math.max(1e-9, rawS[ri + 1] - rawS[ri]);
      const u = (target - rawS[ri]) / segLen;
      rsPts.push({
        x: pts[ri].x + (pts[ri + 1].x - pts[ri].x) * u,
        y: pts[ri].y + (pts[ri + 1].y - pts[ri].y) * u
      });
      rsW.push(widthFull[ri] + (widthFull[ri + 1] - widthFull[ri]) * u);
    }
    pts.length = 0;
    pts.push.apply(pts, rsPts);
    widthFull = rsW;

    const N = pts.length;
    // 累积弧长
    const s = new Float64Array(N);
    s[0] = 0;
    for (let i = 1; i < N; i++) {
      s[i] = s[i - 1] + dist(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    }
    const L = s[N - 1];

    // 切线角与有符号曲率（中心差分）
    const theta = new Float64Array(N);
    const kappa = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(N - 1, i + 1)];
      theta[i] = Math.atan2(b.y - a.y, b.x - a.x);
    }
    for (let i = 0; i < N; i++) {
      const il = Math.max(0, i - 1);
      const ir = Math.min(N - 1, i + 1);
      let dtheta = theta[ir] - theta[il];
      while (dtheta > Math.PI) dtheta -= 2 * Math.PI;
      while (dtheta < -Math.PI) dtheta += 2 * Math.PI;
      const ds = Math.max(1e-6, s[ir] - s[il]);
      kappa[i] = dtheta / ds;
    }

    // 曲率轻度平滑（中心加权），避免折线噪声导致速度抖动
    const kSmooth = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const il = Math.max(0, i - 1);
      const ir = Math.min(N - 1, i + 1);
      kSmooth[i] = (kappa[il] + 2 * kappa[i] + kappa[ir]) / 4;
    }

    const halfW = new Float64Array(N);
    const vGeom = new Float64Array(N);
    const KAPPA_CAP = 0.03; // 曲率封顶（R≥33px），避免数值尖峰把速度压到近零
    for (let i = 0; i < N; i++) {
      halfW[i] = widthFull[i] / 2;
      const ratio = Math.min(Math.abs(kSmooth[i]), KAPPA_CAP) * Rc;
      vGeom[i] = vMax / (1 + Math.pow(ratio, beta));
    }

    // 分段弧长 → 采样索引的二分查找
    function indexAt(sVal) {
      if (sVal <= 0) return 0;
      if (sVal >= L) return N - 1;
      let lo = 0, hi = N - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (s[mid] <= sVal) lo = mid; else hi = mid;
      }
      return lo;
    }

    // 任意弧长处的 Frenet 帧（位置/切线角/曲率/半宽/自然速度）
    function frameAt(sVal) {
      const i = indexAt(sVal);
      if (i >= N - 1) {
        const last = N - 1;
        return {
          x: pts[last].x, y: pts[last].y, theta: theta[last],
          kappa: kSmooth[last], halfW: halfW[last], v: vGeom[last],
          nx: -Math.sin(theta[last]), ny: Math.cos(theta[last])
        };
      }
      const u = (sVal - s[i]) / Math.max(1e-9, s[i + 1] - s[i]);
      const th = interpLinear(theta[i], theta[i + 1], u);
      return {
        x: interpLinear(pts[i].x, pts[i + 1].x, u),
        y: interpLinear(pts[i].y, pts[i + 1].y, u),
        theta: th,
        kappa: interpLinear(kSmooth[i], kSmooth[i + 1], u),
        halfW: interpLinear(halfW[i], halfW[i + 1], u),
        v: interpLinear(vGeom[i], vGeom[i + 1], u),
        nx: -Math.sin(th),
        ny: Math.cos(th)
      };
    }

    // 最近点查询：返回 {s, idx, lateral(带符号：左侧正), dist}
    // 粗扫 + 局部精化（投影到线段）
    function nearest(px, py) {
      let best = { dist: Infinity, idx: 0, u: 0 };
      for (let i = 0; i < N - 1; i++) {
        const ax = pts[i].x, ay = pts[i].y;
        const bx = pts[i + 1].x, by = pts[i + 1].y;
        const dx = bx - ax, dy = by - ay;
        const seg2 = dx * dx + dy * dy;
        let u = seg2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / seg2 : 0;
        u = Math.max(0, Math.min(1, u));
        const cx = ax + u * dx, cy = ay + u * dy;
        const d = Math.hypot(px - cx, py - cy);
        if (d < best.dist) best = { dist: d, idx: i, u };
      }
      const i = best.idx;
      const sVal = s[i] + best.u * (s[i + 1] - s[i]);
      const f = frameAt(sVal);
      const lateral = (px - f.x) * f.nx + (py - f.y) * f.ny;
      return { s: sVal, idx: i, lateral, dist: best.dist, frame: f };
    }

    return {
      pts, s, L, theta, kappa: kSmooth, halfW, vGeom,
      indexAt, frameAt, nearest, N
    };
  }

  // —— 预置曲水：含急弯（P8 附近 U 形发夹弯）与窄口（P8 处两岸收窄+双石夹峙）——
  // 逻辑坐标 1000×640。控制点走向与 CR 切线保持一致，避免尖点环；
  // 发夹弯两臂中心距 >300px，水面不会自交
  const CONTROLS = [
    { x: -40, y: 90,  w: 92 },
    { x: 140, y: 70,  w: 92 },
    { x: 310, y: 130, w: 86 },
    { x: 480, y: 90,  w: 82 },
    { x: 650, y: 140, w: 80 },
    { x: 790, y: 210, w: 76 },
    { x: 810, y: 320, w: 70 },
    { x: 720, y: 400, w: 56 },
    { x: 560, y: 415, w: 50 },   // 窄口 + 急弯（U 形发夹弯底部）
    { x: 420, y: 360, w: 60 },
    { x: 380, y: 260, w: 72 },
    { x: 260, y: 230, w: 80 },
    { x: 140, y: 300, w: 84 },
    { x: 150, y: 430, w: 86 },
    { x: 300, y: 510, w: 88 },
    { x: 520, y: 540, w: 90 },
    { x: 740, y: 510, w: 92 },
    { x: 1040, y: 540, w: 92 }
  ];

  function createPreset(opts) {
    return buildPath(CONTROLS, 48, Object.assign({
      vMax: 150, Rc: 55, beta: 1.5
    }, opts || {}));
  }

  return {
    buildPath, createPreset, CONTROLS, catmullRom, dist
  };
});
