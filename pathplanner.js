/*
 * pathplanner.js — 俯视战场避障的纯几何模块（无 DOM / 无 Fabric 依赖）
 *
 * 模型约定：
 *  - 障碍为轴对齐矩形，路径规划使用「膨胀矩形」= 原矩形四周外扩选手半径 r，
 *    这样圆点选手可按点处理（Minkowski 和，严格几何关系）。
 *  - 路径 = 起点、目标点、各膨胀矩形角点组成的可见性图中的最短路径（Dijkstra）。
 *  - 某条边只要端点是障碍角点，即记为绕行边（直连线走不到，必须贴角绕行）。
 *
 * 全部计算基于坐标（页面像素单位），展示层再按 PX_PER_M 换算成米。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PathPlanner = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /* ---------- 矩形工具 ---------- */

  // 原矩形（中心 cx,cy；半宽 hw，半高 hh）按半径 r 膨胀
  function inflatedRect(o, r) {
    return {
      id: o.id,
      hw: o.hw + r,
      hh: o.hh + r,
      hw0: o.hw,
      hh0: o.hh,
    };
  }

  // 某时刻矩形的轴对齐包围盒
  function rectAt(rec, t, state) {
    const o = state.obstacles[rec.id];
    return {
      x: o.x(t) - rec.hw,
      y: o.y(t) - rec.hh,
      x2: o.x(t) + rec.hw,
      y2: o.y(t) + rec.hh,
    };
  }

  function pointInRect(p, b) {
    return p.x > b.x && p.x < b.x2 && p.y > b.y && p.y < b.y2;
  }

  function rectCorners(b) {
    return [
      { x: b.x, y: b.y },
      { x: b.x2, y: b.y },
      { x: b.x2, y: b.y2 },
      { x: b.x, y: b.y2 },
    ];
  }

  /*
   * 线段 p1->p2 与轴对齐矩形的相交参数区间 [t0,t1]（t 为线段归一化参数 0..1）。
   * Liang–Barsky 裁剪。返回 null 表示不穿入矩形内部。
   * eps>0 时按内缩 eps 的开矩形判定 —— 贴边/仅切角不算遮挡（膨胀边界允许贴着走）。
   */
  function segmentRectInterval(p1, p2, b, eps = 0) {
    const bx = b.x + eps;
    const by = b.y + eps;
    const bx2 = b.x2 - eps;
    const by2 = b.y2 - eps;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    let t0 = 0;
    let t1 = 1;
    const checks = [
      [-dx, p1.x - bx],
      [dx, bx2 - p1.x],
      [-dy, p1.y - by],
      [dy, by2 - p1.y],
    ];
    for (const [p, q] of checks) {
      if (p === 0) {
        if (q < 0) return null; // 平行且在该侧之外
      } else {
        const t = q / p;
        if (p < 0) {
          if (t > t1) return null;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return null;
          if (t < t1) t1 = t;
        }
      }
    }
    if (t1 - t0 <= 1e-12) return null;
    return [Math.max(0, t0), Math.min(1, t1)];
  }

  // 线段是否穿过矩形内部（静态）；贴边/切角不算
  function segmentBlocked(p1, p2, b) {
    return segmentRectInterval(p1, p2, b, 1e-9) !== null;
  }

  /* ---------- 可见性图 + Dijkstra 最短路径 ---------- */

  /*
   * planPath(start, goal, obstacles, r)
   * obstacles: [{id, x, y, hw, hh}] 当前时刻位置
   * 返回 {
   *   points: 路径顶点 [{x,y,kind:'start'|'goal'|'corner', obs}],
   *   edges:  [{a,b,len,detour, blockedBy}],   // blockedBy: 边当前穿入的障碍 id（运动中的实际矩形）
   *   length, detourLength, straightLength, reachable
   * }
   */
  function planPath(start, goal, obstacles, r) {
    const recs = obstacles.map((o) => inflatedRect(o, r));
    const boxes = recs.map((rec) => ({
      x: obstacles[rec.id].x - rec.hw,
      y: obstacles[rec.id].y - rec.hh,
      x2: obstacles[rec.id].x + rec.hw,
      y2: obstacles[rec.id].y + rec.hh,
    }));
    // 实际（未膨胀）矩形，用于标注当前被运动障碍压住的边
    const realBoxes = obstacles.map((o) => ({
      x: o.x - o.hw,
      y: o.y - o.hh,
      x2: o.x + o.hw,
      y2: o.y + o.hh,
    }));

    const nodes = [
      { x: start.x, y: start.y, kind: 'start' },
      { x: goal.x, y: goal.y, kind: 'goal' },
    ];
    recs.forEach((rec, i) => {
      for (const c of rectCorners(boxes[i])) {
        // 角点若落入别的膨胀矩形内部则不可用
        if (recs.some((_, j) => j !== i && pointInRect(c, boxes[j]))) continue;
        nodes.push({ x: c.x, y: c.y, kind: 'corner', obs: rec.id });
      }
    });

    const n = nodes.length;
    const adj = Array.from({ length: n }, () => []);
    const edgeMeta = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = nodes[i];
        const b = nodes[j];
        // 同一矩形相邻角点的边就是膨胀边界，允许；只检查是否穿入其它矩形内部
        const sameObs = a.kind === 'corner' && b.kind === 'corner' && a.obs === b.obs;
        let ok = true;
        for (let k = 0; k < recs.length; k++) {
          if (sameObs && recs[k].id === a.obs) continue;
          if (segmentBlocked(a, b, boxes[k])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const len = dist(a, b);
        const detour = a.kind === 'corner' || b.kind === 'corner';
        let blockedBy = null;
        for (let k = 0; k < obstacles.length; k++) {
          if (sameObs && obstacles[k].id === a.obs) continue;
          if (segmentBlocked(a, b, realBoxes[k])) {
            blockedBy = obstacles[k].id;
            break;
          }
        }
        const meta = { i, j, len, detour, blockedBy };
        edgeMeta.push(meta);
        const idx = edgeMeta.length - 1;
        adj[i].push({ to: j, w: len, e: idx });
        adj[j].push({ to: i, w: len, e: idx });
      }
    }

    // Dijkstra（0 号 = 起点，1 号 = 目标）
    const INF = Infinity;
    const d = new Array(n).fill(INF);
    const prev = new Array(n).fill(-1);
    const prevEdge = new Array(n).fill(-1);
    const used = new Array(n).fill(false);
    d[0] = 0;
    for (let iter = 0; iter < n; iter++) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!used[i] && (u === -1 || d[i] < d[u])) u = i;
      if (u === -1 || d[u] === INF) break;
      used[u] = true;
      for (const { to, w, e } of adj[u]) {
        if (d[u] + w + 1e-9 < d[to]) {
          d[to] = d[u] + w;
          prev[to] = u;
          prevEdge[to] = e;
        }
      }
    }

    if (!isFinite(d[1])) {
      return {
        points: [nodes[0], nodes[1]],
        edges: [],
        length: 0,
        detourLength: 0,
        straightLength: dist(start, goal),
        reachable: false,
      };
    }

    const pathNodes = [];
    const pathEdges = [];
    let cur = 1;
    while (cur !== -1) {
      pathNodes.push(cur);
      if (prev[cur] !== -1) pathEdges.push(prevEdge[cur]);
      cur = prev[cur];
    }
    pathNodes.reverse();
    pathEdges.reverse();

    const points = pathNodes.map((idx) => ({ ...nodes[idx] }));
    const edges = pathEdges.map((eidx) => {
      const m = edgeMeta[eidx];
      return {
        a: { ...nodes[m.i] },
        b: { ...nodes[m.j] },
        len: m.len,
        detour: m.detour,
        blockedBy: m.blockedBy,
      };
    });
    const length = edges.reduce((s, e) => s + e.len, 0);
    const detourLength = edges.filter((e) => e.detour).reduce((s, e) => s + e.len, 0);

    return {
      points,
      edges,
      length,
      detourLength,
      straightLength: dist(start, goal),
      reachable: true,
    };
  }

  /* ---------- 运动障碍：直连线被挡住的时长（严格按速度/几何求解析区间） ---------- */

  /*
   * 一维匀速乒乓运动的分段直线生成器。
   * 返回 [{t0,t1, x0, v}]，段内 x(τ)=x0+v·(τ-t0)，覆盖 [0,T]。
   */
  function pingPongLegs(x0, v0, min, max, T) {
    const legs = [];
    let t = 0;
    let x = x0;
    let v = v0;
    let guard = 0;
    while (t < T - 1e-12 && guard++ < 10000) {
      let dt;
      if (v > 0) {
        dt = (max - x) / v;
        legs.push({ t0: t, t1: Math.min(t + dt, T), x0: x, v });
        x = max;
        v = -v;
      } else if (v < 0) {
        dt = (min - x) / v; // (负距离)/(负速度) = 正时间
        legs.push({ t0: t, t1: Math.min(t + dt, T), x0: x, v });
        x = min;
        v = -v;
      } else {
        legs.push({ t0: t, t1: T, x0: x, v: 0 });
        break;
      }
      t += dt;
      if (t >= T - 1e-12) break;
    }
    return legs;
  }

  /*
   * 匀速移动点 (px(τ),py(τ)) 与「中心匀速移动的膨胀矩形」相交的时间区间。
   * 矩形：半宽 hw、半高 hh，中心 (cx0+vcx·s, cy0+vcy·s)，s = τ - leg.t0
   * 点：(p0x+vpx·τ, p0y+vpy·τ)
   * 相对运动 w(τ) = 点 - 矩形中心；相交 ⇔ |wx|≤hw 且 |wy|≤hh（SAT，两个轴）。
   * 每个轴是关于 τ 的一次绝对值不等式，求交后再两轴求交。
   */
  function movingPointBoxInterval(leg, p0, vp, cx0, cy0, hw, hh, horizon) {
    const tL = leg.t0;
    const tR = Math.min(leg.t1, horizon);
    // 以 τ（绝对时间）表示，cx0/cy0 为该匀速腿起点(t0)处的矩形中心：
    // wx(τ) = (p0x + vpx·τ) - (cx0 + vcx·(τ - t0))
    //       = (vpx-vcx)·τ + (p0x - cx0 + vcx·t0)
    const axes = [
      { A: vp.x - leg.vx, B: p0.x - cx0 + leg.vx * tL, half: hw },
      { A: vp.y - leg.vy, B: p0.y - cy0 + leg.vy * tL, half: hh },
    ];
    let lo = tL;
    let hi = tR;
    for (const ax of axes) {
      let ival;
      if (Math.abs(ax.A) < 1e-12) {
        if (Math.abs(ax.B) > ax.half + 1e-9) return null;
        ival = [tL, tR];
      } else {
        const t1 = (-ax.half - ax.B) / ax.A;
        const t2 = (ax.half - ax.B) / ax.A;
        ival = [Math.min(t1, t2), Math.max(t1, t2)];
      }
      // 与本匀速腿的时间窗求交，防止外推解串到相邻腿
      lo = Math.max(lo, ival[0], tL);
      hi = Math.min(hi, ival[1], tR);
      if (hi - lo <= 1e-9) return null;
    }
    if (hi - lo <= 1e-9) return null;
    return [Math.max(0, lo), Math.min(horizon, hi)];
  }

  function unionIntervals(ivs) {
    const sorted = ivs
      .filter(Boolean)
      .map(([a, b]) => [a, b])
      .sort((p, q) => p[0] - q[0]);
    const out = [];
    for (const [a, b] of sorted) {
      if (out.length && a <= out[out.length - 1][1] + 1e-9) {
        out[out.length - 1][1] = Math.max(out[out.length - 1][1], b);
      } else {
        out.push([a, b]);
      }
    }
    return out;
  }

  /*
   * blockedDuration(start, goal, obstacleStates, r, horizon)
   * 计算「选手沿起→终直线、以恒速 playerSpeed 前进」时，在 horizon 秒内
   * 被各运动障碍（膨胀 r 后的矩形）挡住的时间区间并集、总时长与首次受挡时刻。
   *
   * obstacleStates: [{
   *   id, hw, hh, x0, y0, vx, vy,
   *   bounds: {minX,maxX,minY,maxY}  // 中心的乒乓活动范围
   * }]
   */
  function blockedDuration(start, goal, obstacleStates, r, horizon, playerSpeed) {
    const straight = dist(start, goal);
    const T = Math.min(horizon, straight / playerSpeed); // 走到终点后不再受挡
    if (straight < 1e-9 || T <= 0) {
      return { intervals: [], total: 0, firstBlock: null, travelTime: T, horizon };
    }
    const vp = {
      x: ((goal.x - start.x) / straight) * playerSpeed,
      y: ((goal.y - start.y) / straight) * playerSpeed,
    };
    const raw = [];
    obstacleStates.forEach((o) => {
      const hw = o.hw + r;
      const hh = o.hh + r;
      // 静止维度：单条常量腿（x0 即全程位置）；运动维度：乒乓分段
      const xLegs = o.vx === 0
        ? [{ t0: 0, t1: T, x0: o.x0, v: 0 }]
        : pingPongLegs(o.x0, o.vx, o.bounds.minX, o.bounds.maxX, T);
      const yLegs = o.vy === 0
        ? [{ t0: 0, t1: T, x0: o.y0, v: 0 }]
        : pingPongLegs(o.y0, o.vy, o.bounds.minY, o.bounds.maxY, T);
      // 两个维度的腿在时间上做笛卡尔分段，段内中心两维都匀速
      for (const lx of xLegs) {
        for (const ly of yLegs) {
          const t0 = Math.max(lx.t0, ly.t0);
          const t1 = Math.min(lx.t1, ly.t1);
          if (t1 - t0 <= 1e-12) continue;
          const leg = {
            t0,
            t1,
            vx: lx.v,
            vy: ly.v,
          };
          // 段起点处中心位置（常量腿 x0 不随时间变，公式同样成立）
          const cx0 = lx.x0 + lx.v * (t0 - lx.t0);
          const cy0 = ly.x0 + ly.v * (t0 - ly.t0);
          const ival = movingPointBoxInterval(leg, start, vp, cx0, cy0, hw, hh, T);
          if (ival) raw.push(ival);
        }
      }
    });
    const intervals = unionIntervals(raw);
    const total = intervals.reduce((s, [a, b]) => s + (b - a), 0);
    return {
      intervals,
      total,
      firstBlock: intervals.length ? intervals[0][0] : null,
      travelTime: T,
      horizon,
    };
  }

  return {
    dist,
    inflatedRect,
    rectAt,
    pointInRect,
    rectCorners,
    segmentRectInterval,
    segmentBlocked,
    planPath,
    pingPongLegs,
    movingPointBoxInterval,
    unionIntervals,
    blockedDuration,
  };
});
