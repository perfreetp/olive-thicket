/* ============================================================
 * 地铁站厅人群接触演示 —— 仿真内核（无 DOM / 无 Pixi 依赖）
 * 布局：站厅 + 闸机线(可拖) + 售票机 + 立柱(可拖) + 楼梯漏斗口 + 角落唯一出口
 * 机制：网格 A* 寻路、局部避障、窄口减速排队、硬碰撞防重叠、
 *       区域停留计时、同小格接触累计矩阵、历史曲线采样
 * ============================================================ */
(function (global) {
  'use strict';

  const W = 1280, H = 820;
  const N = 16, R = 9;
  const CELL = 16, GW = Math.ceil(W / CELL), GH = Math.ceil(H / CELL);
  const SP = 40, SGW = Math.ceil(W / SP), SGH = Math.ceil(H / SP);
  const STEP = 1 / 60, CONTACT_DT = 0.25;
  const BOUNDS = { minX: 50, minY: 58, maxX: 1230, maxY: 766 };
  const HALL_GRID = { minX: 48, minY: 52, maxX: 1232, maxY: 774 };
  const INFLATE = 14;

  const PALETTE = ['#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#10b981',
    '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6',
    '#a855f7', '#d946ef', '#ec4899', '#f43f5e'];
  const NAMES = Array.from({ length: N }, (_, i) => 'P' + String(i + 1).padStart(2, '0'));
  const hexNum = c => parseInt(c.slice(1), 16);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rand = (a, b) => a + Math.random() * (b - a);
  const hyp = Math.hypot;

  const ZONES = [
    { id: 'exit', name: '角落出口', x: 1050, y: 10, w: 220, h: 150, color: 0x34d399, css: '#34d399' },
    { id: 'stair', name: '楼梯', x: 430, y: 64, w: 280, h: 166, color: 0x60a5fa, css: '#60a5fa' },
    { id: 'mouth', name: '楼梯口', x: 500, y: 226, w: 160, h: 200, color: 0xfb923c, css: '#fb923c' },
    { id: 'gates', name: '闸机通道', x: 40, y: 430, w: 1200, h: 92, color: 0xa78bfa, css: '#a78bfa' },
    { id: 'machines', name: '售票机区', x: 118, y: 636, w: 332, h: 108, color: 0xf472b6, css: '#f472b6' },
    { id: 'entrance', name: '进站口', x: 40, y: 578, w: 172, h: 192, color: 0x22d3ee, css: '#22d3ee' },
    { id: 'hall', name: '站厅通道', x: 40, y: 44, w: 1200, h: 736, color: 0x94a3b8, css: '#94a3b8' }
  ];
  function zoneAt(x, y) {
    for (const z of ZONES) if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z;
    return ZONES[ZONES.length - 1];
  }

  /* ---------------- 布局（障碍物 / 队列点） ---------------- */
  function buildLayout() {
    const obstacles = [];
    const rect = o => { o.shape = 'rect'; obstacles.push(o); return o; };
    const circle = o => { o.shape = 'circle'; obstacles.push(o); return o; };

    const railL = rect({ id: 'railL', kind: 'railing', x: 52, y: 446, w: 137, h: 48 });
    const railR = rect({ id: 'railR', kind: 'railing', x: 1003, y: 446, w: 225, h: 48 });

    const machines = [];
    for (let i = 0; i < 4; i++) {
      const cx = 170 + i * 76;
      machines.push({ cx, fy: 646 });
      rect({ id: 'machine' + i, kind: 'machine', mi: i, x: cx - 20, y: 671, w: 40, h: 58 });
    }

    const stairBlock = rect({ id: 'stair', kind: 'stair', x: 430, y: 64, w: 280, h: 166 });
    const stairRailL = rect({ id: 'stairRailL', kind: 'stairRail', x: 520, y: 226, w: 20, h: 96 });
    const stairRailR = rect({ id: 'stairRailR', kind: 'stairRail', x: 620, y: 226, w: 20, h: 96 });

    const gates = [];
    for (let i = 0; i < 12; i++) {
      const cx = 200 + i * 72, cy = 470;
      gates.push(rect({ id: 'gate' + i, kind: 'gate', gi: i, x: cx - 11, y: cy - 28, w: 22, h: 56,
        draggable: true, hx: cx, hy: cy, view: null }));
    }
    const pillars = [];
    [[260, 262], [852, 232], [1082, 360], [520, 586], [782, 642], [1130, 622]].forEach(([x, y], i) => {
      pillars.push(circle({ id: 'pillar' + i, kind: 'pillar', pi: i, x, y, r: 16,
        draggable: true, hx: x, hy: y, view: null }));
    });

    const queues = {
      stair: { id: 'stair', px: 580, py: 338, dx: 0, dy: 1, spacing: 22, moveX: 580, moveY: 206, serveSpeed: 42, order: [] },
      exit: { id: 'exit', px: 1145, py: 94, dx: 0, dy: 1, spacing: 22, moveX: 1145, moveY: 54, serveSpeed: 36, order: [] },
      machines: machines.map((m, i) => ({ id: 'm' + i, px: m.cx, py: 646, dx: 0, dy: -1, spacing: 22, moveX: m.cx, moveY: 646, serveSpeed: 0, order: [] }))
    };
    const allQueues = [queues.stair, queues.exit, ...queues.machines];
    return { obstacles, gates, pillars, dragObjs: [...gates, ...pillars], machines, queues, allQueues,
      fixed: { railL, railR, stairBlock, stairRailL, stairRailR } };
  }

  /* ---------------- 仿真主体 ---------------- */
  function createSim() {
    const L = buildLayout();
    const { obstacles, gates, pillars, dragObjs, machines, queues, allQueues } = L;

    const grid = new Uint8Array(GW * GH);
    let agents = [];
    const CM = new Float64Array(N * N);
    const spatialHeat = new Float64Array(SGW * SGH);
    const zoneContact = {}, zoneDwell = {};
    ZONES.forEach(z => { zoneContact[z.id] = 0; zoneDwell[z.id] = 0; });
    let history = [];
    let simTime = 0, contactAcc = 0, histAcc = 0;
    let contactPairsNow = [];

    /* ---- 网格 / A* ---- */
    function pointRectDist(px, py, o) {
      const cx = clamp(px, o.x, o.x + o.w), cy = clamp(py, o.y, o.y + o.h);
      return hyp(px - cx, py - cy);
    }
    function buildGrid() {
      grid.fill(0);
      for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
        const cx = gx * CELL + CELL / 2, cy = gy * CELL + CELL / 2;
        let blocked = cx < HALL_GRID.minX || cx > HALL_GRID.maxX || cy < HALL_GRID.minY || cy > HALL_GRID.maxY;
        if (!blocked) for (const o of obstacles) {
          const d = o.shape === 'rect' ? pointRectDist(cx, cy, o) : hyp(cx - o.x, cy - o.y) - o.r;
          if (d < INFLATE) { blocked = true; break; }
        }
        grid[gy * GW + gx] = blocked ? 1 : 0;
      }
    }
    function blockedWorld(x, y) {
      const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
      if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) return true;
      return grid[gy * GW + gx] === 1;
    }
    function nearestFree(gx, gy) {
      gx = clamp(gx, 0, GW - 1); gy = clamp(gy, 0, GH - 1);
      if (!grid[gy * GW + gx]) return [gx, gy];
      for (let r = 1; r < 14; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = gx + dx, y = gy + dy;
        if (x >= 0 && y >= 0 && x < GW && y < GH && !grid[y * GW + x]) return [x, y];
      }
      return [gx, gy];
    }
    function findPath(sx, sy, tx, ty) {
      let [sgx, sgy] = nearestFree(Math.floor(sx / CELL), Math.floor(sy / CELL));
      let [tgx, tgy] = nearestFree(Math.floor(tx / CELL), Math.floor(ty / CELL));
      const S = sgy * GW + sgx, T = tgy * GW + tgx;
      const g = new Float32Array(GW * GH).fill(Infinity);
      const came = new Int32Array(GW * GH).fill(-1);
      const closed = new Uint8Array(GW * GH);
      const heap = [];
      const h = (x, y) => { const dx = Math.abs(x - tgx), dy = Math.abs(y - tgy); return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy); };
      const push = (i, fv) => { heap.push([i, fv]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][1] <= heap[k][1]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][1] < heap[m][1]) m = l; if (r < heap.length && heap[r][1] < heap[m][1]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
      g[S] = 0; push(S, h(sgx, sgy));
      const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
      let found = false;
      while (heap.length) {
        const [cur] = pop();
        if (closed[cur]) continue;
        if (cur === T) { found = true; break; }
        closed[cur] = 1;
        const cx = cur % GW, cy = (cur / GW) | 0;
        for (const [dx, dy, cost] of DIRS) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
          const ni = ny * GW + nx;
          if (grid[ni]) continue;
          if (dx && dy && (grid[cy * GW + nx] || grid[ny * GW + cx])) continue;
          const ng = g[cur] + cost;
          if (ng < g[ni] - 1e-6) { g[ni] = ng; came[ni] = cur; push(ni, ng + h(nx, ny)); }
        }
      }
      if (!found) return null;
      const cells = []; let cur = T;
      while (cur !== -1) { cells.push(cur); if (cur === S) break; cur = came[cur]; }
      cells.reverse();
      return cells.map(i => ({ x: (i % GW) * CELL + CELL / 2, y: ((i / GW) | 0) * CELL + CELL / 2 }));
    }
    function lineClear(a, b) {
      const d = hyp(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(d / 7));
      for (let k = 0; k <= n; k++) { const t = k / n; if (blockedWorld(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false; }
      return true;
    }
    function smoothPath(p) {
      if (p.length <= 2) return p.slice();
      const out = [p[0]]; let i = 0;
      while (i < p.length - 1) { let j = p.length - 1; while (j > i + 1 && !lineClear(p[i], p[j])) j--; out.push(p[j]); i = j; }
      return out;
    }
    function setPath(a, tx, ty) {
      const p = findPath(a.x, a.y, tx, ty);
      a.path = p && p.length ? smoothPath(p) : [{ x: tx, y: ty }];
      a.pathIdx = 0;
    }
    function recomputeAllPaths() {
      for (const a of agents) if (a.state === 'move' && a.goal) setPath(a, a.goal.x, a.goal.y);
    }

    /* ---- 位置采样 ---- */
    function posClear(x, y, rad) {
      if (x < BOUNDS.minX || x > BOUNDS.maxX || y < BOUNDS.minY || y > BOUNDS.maxY) return false;
      for (const o of obstacles) {
        const d = o.shape === 'rect' ? pointRectDist(x, y, o) : hyp(x - o.x, y - o.y) - o.r;
        if (d < rad + 3) return false;
      }
      for (const a of agents) if (hyp(x - a.x, y - a.y) < rad + a.r + 6) return false;
      return true;
    }
    function sampleRegion(rg, rad = R) {
      for (let t = 0; t < 200; t++) {
        const x = rand(rg.x0, rg.x1), y = rand(rg.y0, rg.y1);
        if (posClear(x, y, rad)) return { x, y };
      }
      return { x: clamp((rg.x0 + rg.x1) / 2, BOUNDS.minX, BOUNDS.maxX), y: clamp((rg.y0 + rg.y1) / 2, BOUNDS.minY, BOUNDS.maxY) };
    }
    function randomFreePoint() {
      for (let t = 0; t < 100; t++) {
        const x = rand(BOUNDS.minX + 20, BOUNDS.maxX - 20), y = rand(BOUNDS.minY + 20, BOUNDS.maxY - 20);
        if (!blockedWorld(x, y)) return { x, y };
      }
      return { x: 640, y: 400 };
    }

    /* ---- 目标 / 生命周期 ---- */
    const goalStair = () => ({ kind: 'queue', q: queues.stair, x: queues.stair.px, y: queues.stair.py });
    const goalExit = () => ({ kind: 'queue', q: queues.exit, x: queues.exit.px, y: queues.exit.py });
    const goalMachine = mi => ({ kind: 'queue', q: queues.machines[mi], x: queues.machines[mi].px, y: queues.machines[mi].py });
    const goalWander = () => { const p = randomFreePoint(); return { kind: 'wander', x: p.x, y: p.y }; };
    function assignGoal(a, g) { a.goal = g; a.state = 'move'; a.q = null; a.path = []; a.pathIdx = 0; setPath(a, g.x, g.y); }
    function chooseNextGoal(a) {
      const r = Math.random();
      if (r < 0.40) assignGoal(a, goalStair());
      else if (r < 0.65) assignGoal(a, goalExit());
      else if (r < 0.90) assignGoal(a, goalMachine((Math.random() * machines.length) | 0));
      else assignGoal(a, goalWander());
    }
    function makeAgent(id, x, y) {
      return { id, name: NAMES[id], color: PALETTE[id], hex: hexNum(PALETTE[id]), x, y, vx: 0, vy: 0, heading: rand(0, Math.PI * 2),
        speed: rand(52, 70), r: R, path: [], pathIdx: 0, goal: null, state: 'move', q: null,
        serviceDur: 1, serveT: 0, dwellT: 0, appear: 0, leaveT: 0, leaveTarget: null, ghost: false,
        stuckT: 0, zoneTime: Object.fromEntries(ZONES.map(z => [z.id, 0])), view: null, ring: null, body: null, label: null };
    }

    function joinQueue(a, q) {
      if (a.q === q) return;
      leaveQueue(a);
      q.order.push(a.id);
      a.q = q; a.state = 'queue';
      a.serviceDur = q === queues.stair ? rand(1.3, 2.1) : q === queues.exit ? rand(0.7, 1.1) : rand(2.4, 4.6);
      a.path = []; a.pathIdx = 0;
    }
    function leaveQueue(a) {
      if (a.q) { const arr = a.q.order, k = arr.indexOf(a.id); if (k >= 0) arr.splice(k, 1); a.q = null; }
    }
    function completeService(a, q) {
      leaveQueue(a);
      if (q.id[0] === 'm') { assignGoal(a, Math.random() < 0.65 ? goalStair() : goalExit()); return; }
      a.state = 'leaving'; a.leaveT = 0.4; a.ghost = true; a.leaveTarget = { x: q.moveX, y: q.moveY };
    }
    function respawnAgent(a) {
      const p = sampleRegion({ x0: 66, x1: 176, y0: 604, y1: 690 });
      a.x = p.x; a.y = p.y; a.vx = a.vy = 0; a.heading = 0;
      a.state = 'move'; a.q = null; a.path = []; a.pathIdx = 0; a.appear = 0.6; a.ghost = false;
      a.leaveT = 0; a.stuckT = 0;
      chooseNextGoal(a);
    }

    /* ---- 碰撞松弛（保证不重叠 / 不穿墙） ---- */
    function resolvePairs() {
      for (let i = 0; i < agents.length; i++) { const a = agents[i];
        for (let j = i + 1; j < agents.length; j++) { const b = agents[j];
          let dx = b.x - a.x, dy = b.y - a.y; let d = hyp(dx, dy); const min = 2 * R;
          if (d < min) {
            if (d < 1e-4) { dx = rand(-1, 1); dy = rand(-1, 1); d = hyp(dx, dy) || 1; }
            const push = (min - d) / 2, nx = dx / d, ny = dy / d;
            a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
          }
        }
      }
    }
    function resolveObstacles() {
      for (const a of agents) {
        if (a.ghost) continue;
        for (const o of obstacles) {
          if (o.shape === 'rect') {
            const cx = clamp(a.x, o.x, o.x + o.w), cy = clamp(a.y, o.y, o.y + o.h);
            let dx = a.x - cx, dy = a.y - cy, d = hyp(dx, dy);
            if (d < R) {
              if (d > 1e-4) { const p = R - d; a.x += dx / d * p; a.y += dy / d * p; }
              else {
                const left = a.x - o.x, right = o.x + o.w - a.x, top = a.y - o.y, bot = o.y + o.h - a.y;
                const m = Math.min(left, right, top, bot);
                if (m === left) a.x = o.x - R; else if (m === right) a.x = o.x + o.w + R;
                else if (m === top) a.y = o.y - R; else a.y = o.y + o.h + R;
              }
            }
          } else {
            const dx = a.x - o.x, dy = a.y - o.y, d = hyp(dx, dy), min = o.r + R;
            if (d < min) { if (d > 1e-4) { const p = min - d; a.x += dx / d * p; a.y += dy / d * p; } else a.y -= min; }
          }
        }
        a.x = clamp(a.x, BOUNDS.minX, BOUNDS.maxX);
        a.y = clamp(a.y, BOUNDS.minY, BOUNDS.maxY);
      }
    }
    function relax(iters = 3) { for (let i = 0; i < iters; i++) { resolvePairs(); resolveObstacles(); } }

    /* ---- 个体运动 ---- */
    function moveAgent(a, dt) {
      let tx = a.x, ty = a.y, want = a.speed, arrScale = 1;

      if (a.state === 'move' && a.goal && a.goal.kind === 'queue') {
        const q = a.goal.q, d = hyp(a.x - q.px, a.y - q.py);
        const pathDone = a.path.length === 0 || a.pathIdx >= a.path.length;
        if (d < 34 || (pathDone && d < 90)) joinQueue(a, q);
      }

      if (a.state === 'leaving') { tx = a.leaveTarget.x; ty = a.leaveTarget.y; want = 44; }
      else if (a.state === 'dwell') { want = 0; }
      else if (a.state === 'serving') { const q = a.q; tx = q.moveX; ty = q.moveY; want = q.serveSpeed; }
      else if (a.state === 'queue') {
        const q = a.q, idx = q.order.indexOf(a.id);
        if (idx <= 0) {
          tx = q.px; ty = q.py;
          if (hyp(a.x - tx, a.y - ty) < 13) { a.state = 'serving'; a.serveT = a.serviceDur; }
        } else {
          const pred = agents[q.order[idx - 1]];
          tx = pred.x + q.dx * q.spacing; ty = pred.y + q.dy * q.spacing;
          arrScale = clamp(hyp(tx - a.x, ty - a.y) / 24, 0.25, 1);
        }
      } else {
        if (a.path && a.pathIdx < a.path.length) {
          const wp = a.path[a.pathIdx]; tx = wp.x; ty = wp.y;
          if (hyp(a.x - tx, a.y - ty) < 11) a.pathIdx++;
          if (a.pathIdx >= a.path.length && a.goal && a.goal.kind === 'wander') { a.state = 'dwell'; a.dwellT = rand(1.4, 3.8); }
        } else if (a.goal) { tx = a.goal.x; ty = a.goal.y; }
      }

      let dx = tx - a.x, dy = ty - a.y, d = hyp(dx, dy);
      let ux = 0, uy = 0; if (d > 0.001) { ux = dx / d; uy = dy / d; }

      let cong = 1;
      if (want > 0) {
        for (const b of agents) { if (b === a) continue;
          const rx = b.x - a.x, ry = b.y - a.y, bd = hyp(rx, ry);
          if (bd < 46 && bd > 0.01) { const dot = (rx * ux + ry * uy) / bd; if (dot > 0.15) cong = Math.min(cong, clamp((bd - 2 * R) / 22, 0.12, 1)); }
        }
        if (a.y > 428 && a.y < 524 && a.x > 180 && a.x < 1010) cong *= 0.82; // 闸机窄口减速
      }
      const sp = want * cong * arrScale;

      let sx = 0, sy = 0; const sepR = 2 * R + 5;
      for (const b of agents) { if (b === a) continue;
        const ddx = a.x - b.x, ddy = a.y - b.y, dd = hyp(ddx, ddy);
        if (dd < sepR && dd > 0.001) { const p = (sepR - dd) / sepR; sx += ddx / dd * p; sy += ddy / dd * p; }
      }
      let vx = ux * sp + sx * 52, vy = uy * sp + sy * 52;
      const vm = hyp(vx, vy), maxV = a.speed * 1.45;
      if (vm > maxV) { vx = vx / vm * maxV; vy = vy / vm * maxV; }
      if (want === 0 && a.state !== 'leaving') { vx *= 0.2; vy *= 0.2; }
      a.vx = vx; a.vy = vy;
      a.x += vx * dt; a.y += vy * dt;
      if (vm > 6) a.heading = Math.atan2(vy, vx);

      if (a.state === 'move' && want > 20 && hyp(a.vx, a.vy) < 9) {
        a.stuckT += dt;
        if (a.stuckT > 1.4) { a.stuckT = 0; if (a.goal) setPath(a, a.goal.x, a.goal.y); }
      } else a.stuckT = 0;
    }

    /* ---- 统计：区域停留 / 接触矩阵 / 历史 ---- */
    function accumulateZones(dt) {
      for (const a of agents) { const z = zoneAt(a.x, a.y); zoneDwell[z.id] += dt; a.zoneTime[z.id] += dt; }
    }
    function sampleContacts(dt) {
      const buckets = new Map();
      for (const a of agents) {
        const gx = clamp(Math.floor(a.x / SP), 0, SGW - 1), gy = clamp(Math.floor(a.y / SP), 0, SGH - 1);
        const k = gy * SGW + gx; let arr = buckets.get(k); if (!arr) { arr = []; buckets.set(k, arr); } arr.push(a.id);
      }
      contactPairsNow = [];
      for (const [k, ids] of buckets) {
        const gx = k % SGW, gy = (k / SGW) | 0;
        const z = zoneAt(gx * SP + SP / 2, gy * SP + SP / 2);
        let pairs = 0;
        for (let ii = 0; ii < ids.length; ii++) for (let jj = ii + 1; jj < ids.length; jj++) {
          const i = ids[ii], j = ids[jj];
          CM[i * N + j] += dt; CM[j * N + i] += dt;
          pairs++; contactPairsNow.push([i, j]);
        }
        spatialHeat[k] += dt * pairs;
        zoneContact[z.id] += dt * pairs;
      }
    }
    function pushHistory() { history.push({ t: simTime, v: new Float64Array(CM) }); if (history.length > 1800) history.shift(); }

    function step(dt) {
      simTime += dt;
      for (const q of allQueues) {
        const head = agents[q.order[0]];
        if (head && head.state === 'serving') { head.serveT -= dt; if (head.serveT <= 0) completeService(head, q); }
      }
      for (const a of agents) moveAgent(a, dt);
      relax(3);
      for (const a of agents) {
        if (a.appear > 0) a.appear -= dt;
        if (a.state === 'dwell') { a.dwellT -= dt; if (a.dwellT <= 0) chooseNextGoal(a); }
        if (a.state === 'leaving') { a.leaveT -= dt; if (a.leaveT <= 0) respawnAgent(a); }
      }
      accumulateZones(dt);
      contactAcc += dt;
      if (contactAcc >= CONTACT_DT) { contactAcc -= CONTACT_DT; sampleContacts(CONTACT_DT); }
      histAcc += dt;
      if (histAcc >= 1) { histAcc -= 1; pushHistory(); }
    }

    /* ---- 重置（预置早高峰布局） ---- */
    function reset() {
      simTime = 0; contactAcc = 0; histAcc = 0;
      CM.fill(0); spatialHeat.fill(0); history = []; contactPairsNow = [];
      ZONES.forEach(z => { zoneContact[z.id] = 0; zoneDwell[z.id] = 0; });
      for (const o of dragObjs) {
        if (o.shape === 'rect') { o.x = o.hx - o.w / 2; o.y = o.hy - o.h / 2; } else { o.x = o.hx; o.y = o.hy; }
        if (o.view) o.view.position.set(o.shape === 'rect' ? o.hx : o.x, o.shape === 'rect' ? o.hy : o.y);
      }
      allQueues.forEach(q => (q.order.length = 0));
      agents = [];
      buildGrid();
      const cfgs = [];
      for (let i = 0; i < 8; i++) cfgs.push({ region: { x0: 130, x1: 960, y0: 545, y1: 745 }, goal: 'stair' });
      cfgs.push({ region: { x0: 140, x1: 430, y0: 560, y1: 640 }, goal: 'machine', mi: 0 });
      cfgs.push({ region: { x0: 140, x1: 430, y0: 560, y1: 640 }, goal: 'machine', mi: 1 });
      cfgs.push({ region: { x0: 140, x1: 430, y0: 560, y1: 640 }, goal: 'machine', mi: 2 });
      for (let i = 0; i < 2; i++) cfgs.push({ region: { x0: 880, x1: 1180, y0: 560, y1: 740 }, goal: 'exit' });
      for (let i = 0; i < 3; i++) cfgs.push({ region: { x0: 480, x1: 900, y0: 150, y1: 400 }, goal: 'stair' });
      cfgs.forEach((c, i) => { const p = sampleRegion(c.region); agents.push(makeAgent(i, p.x, p.y)); });
      agents.forEach((a, i) => {
        const c = cfgs[i];
        if (c.goal === 'stair') assignGoal(a, goalStair());
        else if (c.goal === 'exit') assignGoal(a, goalExit());
        else assignGoal(a, goalMachine(c.mi));
      });
    }

    /* ---- 供 UI / 测试使用的查询 ---- */
    function hottestPair() {
      let best = -1, bi = 0, bj = 1;
      for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) { const v = CM[i * N + j]; if (v > best) { best = v; bi = i; bj = j; } }
      return { i: bi, j: bj, v: best < 0 ? 0 : best };
    }
    function sameCell(i, j) {
      const a = agents[i], b = agents[j];
      return Math.floor(a.x / SP) === Math.floor(b.x / SP) && Math.floor(a.y / SP) === Math.floor(b.y / SP);
    }
    function moveDraggable(o, cx, cy) {
      if (o.shape === 'rect') {
        o.x = clamp(cx, 60 + o.w / 2, 1220 - o.w / 2) - o.w / 2;
        o.y = clamp(cy, 90 + o.h / 2, 740 - o.h / 2) - o.h / 2;
      } else {
        o.x = clamp(cx, 60 + o.r, 1220 - o.r);
        o.y = clamp(cy, 90 + o.r, 740 - o.r);
      }
      if (o.view) o.view.position.set(o.shape === 'rect' ? o.x + o.w / 2 : o.x, o.shape === 'rect' ? o.y + o.h / 2 : o.y);
    }
    function onLayoutChanged() { buildGrid(); recomputeAllPaths(); relax(3); }

    reset();
    return {
      constants: { W, H, N, R, CELL, GW, GH, SP, SGW, SGH, STEP, CONTACT_DT },
      ZONES, PALETTE, NAMES, hexNum, clamp, rand,
      obstacles, gates, pillars, dragObjs, machines, queues, allQueues,
      get agents() { return agents; }, get grid() { return grid; },
      CM, spatialHeat, zoneContact, zoneDwell, history,
      get simTime() { return simTime; }, get contactPairsNow() { return contactPairsNow; },
      step, reset, buildGrid, recomputeAllPaths, relax, setPath,
      hottestPair, sameCell, moveDraggable, onLayoutChanged, zoneAt
    };
  }

  global.StationSim = { createSim, W, H, N, R, SP, SGW, SGH, PALETTE, NAMES, ZONES };
})(typeof window !== 'undefined' ? window : globalThis);
