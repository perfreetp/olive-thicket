/* app.js — Fabric.js 渲染与交互；几何结论全部来自 pathplanner.js */
(function () {
  'use strict';

  /* ---------------- 常量与场景配置（米 → 像素：20 px/m） ---------------- */
  const PX = 20;
  const FIELD = { w: 1000, h: 620, margin: 12 };
  const PLAYER_R = 10;                 // px（选手圆点半径 = 0.5 m）
  const PLAYER_SPEED = 4 * PX;         // 4 m/s → 80 px/s
  const HORIZON = 30;                  // 被挡时长解析时域（秒）

  // 障碍：中心位置（px）、半尺寸、速度（px/s）、中心乒乓活动范围
  const OBSTACLE_CFG = [
    {
      id: 0, name: 'A',
      hw: 40, hh: 70,                   // 80×140 px = 4.0m × 7.0m（主障碍，纵向平移）
      x0: 420, y0: 310, vx: 0, vy: 12,  // 0.6 m/s
      bounds: { minX: 420, maxX: 420, minY: 200, maxY: 460 },
      fill: 'rgba(255,140,90,0.28)', stroke: '#ff8c5a',
    },
    {
      id: 1, name: 'B',
      hw: 30, hh: 22,                   // 60×44 px = 3.0m × 2.2m（下方横向平移）
      x0: 720, y0: 540, vx: -10, vy: 0, // 0.5 m/s
      bounds: { minX: 600, maxX: 840, minY: 540, maxY: 540 },
      fill: 'rgba(160,120,255,0.25)', stroke: '#a078ff',
    },
  ];

  const START = { x: 110, y: 310 };
  // 两个对照布局的目标点
  const GOAL_BEHIND = { x: 860, y: 310 };   // ① 障碍 A 正后方（远距离，大绕行）
  const GOAL_SIDE = { x: 560, y: 250 };     // ② 障碍 A 侧方（近距离，小绕行，ETA 提前）

  const m = (px) => px / PX;
  const fmt = (v, d = 2) => v.toFixed(d);

  /* ---------------- 运行时状态 ---------------- */
  const canvas = new fabric.Canvas('c', {
    width: FIELD.w,
    height: FIELD.h,
    selection: false,
    backgroundColor: '#101a2c',
    preserveObjectStacking: true,
    renderOnAddRemove: true,
  });
  // 关闭对象缓存：路径/拐点每帧显隐切换，缓存会导致 visible 变化不重绘
  if (fabric.Object && fabric.Object.prototype) {
    fabric.Object.prototype.objectCaching = false;
  }

  // 障碍运动状态（中心位置 + 当前速度，乒乓反弹）
  const obstacles = OBSTACLE_CFG.map((c) => ({
    cfg: c,
    x: c.x0, y: c.y0, vx: c.vx, vy: c.vy,
  }));

  let goal = { ...GOAL_BEHIND };
  let player = { ...START };
  let playing = false;
  let obsPaused = false;
  let simTime = 0;
  let lastFrame = null;
  let lastPathSig = '';

  /* ---------------- 背景网格 ---------------- */
  function buildGrid() {
    const lines = [];
    for (let x = 0; x <= FIELD.w; x += PX) {
      lines.push(new fabric.Line([x, 0, x, FIELD.h], {
        stroke: x % 100 === 0 ? '#22304d' : '#18223a', selectable: false,
        evented: false, excludeFromExport: true,
      }));
    }
    for (let y = 0; y <= FIELD.h; y += PX) {
      lines.push(new fabric.Line([0, y, FIELD.w, y], {
        stroke: y % 100 === 0 ? '#22304d' : '#18223a', selectable: false,
        evented: false, excludeFromExport: true,
      }));
    }
    // 外框
    lines.push(new fabric.Rect({
      left: 0.5, top: 0.5, width: FIELD.w - 1, height: FIELD.h - 1,
      fill: undefined, stroke: '#33456b', strokeWidth: 1, selectable: false, evented: false,
    }));
    canvas.add(...lines);
  }

  /* ---------------- 障碍对象（实体 + 膨胀框 + 速度箭头） ---------------- */
  const obstacleViews = obstacles.map((o) => {
    const c = o.cfg;
    const infl = new fabric.Rect({
      left: o.x - c.hw - PLAYER_R, top: o.y - c.hh - PLAYER_R,
      width: (c.hw + PLAYER_R) * 2, height: (c.hh + PLAYER_R) * 2,
      fill: 'transparent', stroke: '#ff8c5a', strokeWidth: 1,
      strokeDashArray: [5, 4], selectable: false, evented: false, opacity: 0.75,
    });
    const body = new fabric.Rect({
      left: o.x - c.hw, top: o.y - c.hh, width: c.hw * 2, height: c.hh * 2,
      fill: c.fill, stroke: c.stroke, strokeWidth: 2,
      selectable: false, evented: false, rx: 3,
    });
    const arrow = new fabric.Line([0, 0, 0, 0], {
      stroke: c.stroke, strokeWidth: 2, selectable: false, evented: false,
    });
    const label = new fabric.Text('障碍' + c.name, {
      fontSize: 12, fill: c.stroke, selectable: false, evented: false,
      fontFamily: 'Segoe UI, Microsoft YaHei',
    });
    canvas.add(infl, body, arrow, label);
    return { infl, body, arrow, label };
  });

  function updateObstacleViews() {
    obstacles.forEach((o, i) => {
      const c = o.cfg;
      const v = obstacleViews[i];
      v.body.set({ left: o.x - c.hw, top: o.y - c.hh });
      v.infl.set({
        left: o.x - c.hw - PLAYER_R, top: o.y - c.hh - PLAYER_R,
        width: (c.hw + PLAYER_R) * 2, height: (c.hh + PLAYER_R) * 2,
      });
      v.label.set({ left: o.x - c.hw, top: o.y - c.hh - 18 });
      const sp = Math.hypot(o.vx, o.vy);
      if (sp > 0.1) {
        const k = 26 / sp;
        v.arrow.set({
          x1: o.x, y1: o.y,
          x2: o.x + o.vx * k, y2: o.y + o.vy * k,
          visible: true,
        });
      } else {
        v.arrow.set({ visible: false });
      }
    });
  }

  /* ---------------- 起点标记、选手、目标 ---------------- */
  const startMark = new fabric.Circle({
    left: START.x - 7, top: START.y - 7, radius: 7,
    fill: 'transparent', stroke: '#3ddc97', strokeWidth: 2,
    strokeDashArray: [3, 3], selectable: false, evented: false,
  });
  const startLabel = new fabric.Text('起点', {
    left: START.x - 14, top: START.y + 10, fontSize: 12, fill: '#3ddc97',
    selectable: false, evented: false, fontFamily: 'Segoe UI, Microsoft YaHei',
  });
  canvas.add(startMark, startLabel);

  const playerObj = new fabric.Circle({
    left: player.x - PLAYER_R, top: player.y - PLAYER_R, radius: PLAYER_R,
    fill: '#3ddc97', stroke: '#bff5e0', strokeWidth: 2,
    selectable: false, evented: false,
  });
  canvas.add(playerObj);

  const goalObj = new fabric.Circle({
    left: goal.x - 9, top: goal.y - 9, radius: 9,
    fill: 'rgba(77,163,255,0.35)', stroke: '#4da3ff', strokeWidth: 2.5,
    hasControls: false, hasBorders: true, borderColor: '#9cc8ff',
  });
  const goalLabel = new fabric.Text('目标点（可拖动）', {
    fontSize: 12, fill: '#9cc8ff', selectable: false, evented: false,
    fontFamily: 'Segoe UI, Microsoft YaHei',
  });
  canvas.add(goalObj, goalLabel);

  goalObj.on('moving', () => {
    goal = {
      x: clamp(goalObj.left + goalObj.radius, 20, FIELD.w - 20),
      y: clamp(goalObj.top + goalObj.radius, 20, FIELD.h - 20),
    };
    goalObj.set({ left: goal.x - 9, top: goal.y - 9 });
    goalLabel.set({ left: goal.x + 12, top: goal.y - 20 });
    refresh();
  });

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* ---------------- 路径图元池（边 + 拐点标记） ---------------- */
  const edgePool = [];
  const cornerPool = [];
  function getEdge(i) {
    if (!edgePool[i]) {
      const line = new fabric.Line([0, 0, 0, 0], {
        strokeWidth: 3, selectable: false, evented: false,
      });
      canvas.add(line);
      edgePool[i] = line;
    }
    return edgePool[i];
  }
  function getCorner(i) {
    if (!cornerPool[i]) {
      const g = new fabric.Group([
        new fabric.Circle({ radius: 5, fill: '#ffb340', stroke: '#1a1206', strokeWidth: 1.5,
          left: -5, top: -5 }),
        new fabric.Text('', { fontSize: 11, fill: '#ffd98a', left: 8, top: -16,
          fontFamily: 'Segoe UI, Microsoft YaHei', selectable: false }),
      ], { selectable: false, evented: false });
      canvas.add(g);
      cornerPool[i] = g;
    }
    return cornerPool[i];
  }

  function renderPath(plan) {
    const edges = plan.edges;
    edges.forEach((e, i) => {
      const line = getEdge(i);
      const color = e.blockedBy !== null ? '#ff5d5d' : (e.detour ? '#ffb340' : '#4da3ff');
      line.set({
        x1: e.a.x, y1: e.a.y, x2: e.b.x, y2: e.b.y,
        stroke: color,
        strokeDashArray: e.blockedBy !== null ? [7, 6] : null,
        visible: true,
      });
    });
    for (let i = edges.length; i < edgePool.length; i++) edgePool[i].set({ visible: false });

    // 拐点 = 路径中间的角点顶点（不含起终点）
    const corners = plan.points.filter((p) => p.kind === 'corner');
    corners.forEach((p, i) => {
      const g = getCorner(i);
      g.set({ left: p.x, top: p.y, visible: true });
      g.item(1).set({ text: 'P' + (i + 1) });
    });
    for (let i = corners.length; i < cornerPool.length; i++) {
      cornerPool[i].set({ visible: false });
    }
    canvas.requestRenderAll();
  }

  /* ---------------- 核心：每帧重算路径 + 更新读数 ---------------- */
  function currentObstacles() {
    return obstacles.map((o) => ({
      id: o.cfg.id, x: o.x, y: o.y, hw: o.cfg.hw, hh: o.cfg.hh,
    }));
  }

  function refresh(precomputed) {
    const plan = precomputed ||
      PathPlanner.planPath(player, goal, currentObstacles(), PLAYER_R);
    renderPath(plan);
    goalLabel.set({ left: goal.x + 12, top: goal.y - 20 });

    // —— 直连线被运动障碍挡住的时长（解析法，基于障碍乒乓速度模型）——
    const states = obstacles.map((o) => ({
      id: o.cfg.id, hw: o.cfg.hw, hh: o.cfg.hh,
      x0: o.x, y0: o.y, vx: obsPaused ? 0 : o.vx, vy: obsPaused ? 0 : o.vy,
      bounds: o.cfg.bounds,
    }));
    const block = PathPlanner.blockedDuration(
      player, goal, states, PLAYER_R, HORIZON, PLAYER_SPEED
    );

    updateReadouts(plan, block);

    // 顶点变化时重建分段表
    const sig = plan.points.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join('|');
    if (sig !== lastPathSig) {
      lastPathSig = sig;
      buildSegmentTable(plan);
    }
    return plan;
  }

  function updateReadouts(plan, block) {
    const lenM = m(plan.length);
    const straightM = m(plan.straightLength);
    const extraM = Math.max(0, plan.length - plan.straightLength) / PX;
    const detourM = m(plan.detourLength);
    const eta = plan.length / PLAYER_SPEED;
    const cornerCount = plan.points.filter((p) => p.kind === 'corner').length;

    document.getElementById('m-len').textContent = fmt(lenM) + ' m';
    document.getElementById('m-straight').textContent = fmt(straightM) + ' m';
    document.getElementById('m-extra').textContent = '+' + fmt(extraM) + ' m';
    document.getElementById('m-detour').textContent = fmt(detourM) + ' m';
    document.getElementById('m-corners').textContent = cornerCount + ' 个';
    document.getElementById('m-eta').textContent = fmt(eta, 1) + ' s';

    const blockedEl = document.getElementById('m-blocked');
    if (block.total <= 1e-9) {
      blockedEl.textContent = '0.00 s（直连不被挡）';
      blockedEl.className = 'v ok';
    } else {
      blockedEl.textContent = fmt(block.total, 2) + ' s / ' +
        block.intervals.length + ' 段';
      blockedEl.className = 'v danger';
    }
    const first = block.firstBlock === null ? '—' : fmt(block.firstBlock, 2) + ' s';
    document.getElementById('m-blocked-sub').textContent =
      '假设此刻沿起→终直线以 ' + (PLAYER_SPEED / PX) + ' m/s 恒速前进，按障碍当前位置与乒乓速度' +
      '解析预测未来 30 s；首次受挡 t=' + first + '，直连行程 ' +
      fmt(block.travelTime, 1) + ' s';

    const status = document.getElementById('status');
    if (!plan.reachable) {
      status.textContent = '⚠ 目标被膨胀矩形完全包围，无可达路径';
      status.className = 'status-line bad';
    } else if (cornerCount === 0) {
      status.textContent = '✓ 直线可达，无需绕行（障碍移开后路径已收直）';
      status.className = 'status-line good';
    } else {
      status.textContent = '↪ 存在绕行：' + cornerCount + ' 个拐点，绕行增加 ' +
        fmt(m(Math.max(0, plan.length - plan.straightLength))) + ' m';
      status.className = 'status-line warn';
    }
  }

  function buildSegmentTable(plan) {
    const tb = document.getElementById('seg-table');
    tb.innerHTML = '';
    if (plan.edges.length === 0) {
      tb.innerHTML = '<tr><td colspan="4">无可达路径</td></tr>';
      return;
    }
    plan.edges.forEach((e, i) => {
      const tr = document.createElement('tr');
      const type = e.detour ? '绕行段' : '直线段';
      const note = e.blockedBy !== null ? '（当前被障碍' +
        (OBSTACLE_CFG[e.blockedBy].name) + '压住）' : '';
      tr.innerHTML =
        '<td>' + (i + 1) + '</td>' +
        '<td class="' + (e.detour ? 'tag-detour' : '') + '">' + type + note + '</td>' +
        '<td>' + fmt(m(e.len)) + '</td>' +
        '<td>' + fmt(e.len / PLAYER_SPEED, 2) + '</td>';
      tb.appendChild(tr);
    });
  }

  /* ---------------- 障碍乒乓运动 ---------------- */
  function advanceObstacles(dt) {
    obstacles.forEach((o) => {
      const b = o.cfg.bounds;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      if (o.x <= b.minX) { o.x = b.minX; o.vx = Math.abs(o.vx); }
      if (o.x >= b.maxX) { o.x = b.maxX; o.vx = -Math.abs(o.vx); }
      if (o.y <= b.minY) { o.y = b.minY; o.vy = Math.abs(o.vy); }
      if (o.y >= b.maxY) { o.y = b.maxY; o.vy = -Math.abs(o.vy); }
    });
    updateObstacleViews();
  }

  /* ---------------- 选手沿当前路径行进（每帧按重算路径跟随） ---------------- */
  function advancePlayer(dt) {
    const plan = PathPlanner.planPath(player, goal, currentObstacles(), PLAYER_R);
    if (!plan.reachable || plan.edges.length === 0) return plan;
    let remain = PLAYER_SPEED * dt;
    let pos = { ...player };
    for (const e of plan.edges) {
      const segLen = PathPlanner.dist(pos, e.b);
      if (segLen <= remain) {
        remain -= segLen;
        pos = { ...e.b };
      } else {
        const k = remain / segLen;
        pos = { x: pos.x + (e.b.x - pos.x) * k, y: pos.y + (e.b.y - pos.y) * k };
        remain = 0;
        break;
      }
    }
    player = pos;
    playerObj.set({ left: player.x - PLAYER_R, top: player.y - PLAYER_R });
    if (PathPlanner.dist(player, goal) < 1.5) {
      playing = false;
      document.getElementById('btn-play').textContent = '▶ 开始行进';
    }
    return plan;
  }

  /* ---------------- 主循环 ---------------- */
  function frame(ts) {
    if (lastFrame === null) lastFrame = ts;
    const dt = Math.min(0.05, (ts - lastFrame) / 1000);
    lastFrame = ts;
    if (!obsPaused) {
      simTime += dt;
      advanceObstacles(dt);
    }
    const plan = playing ? advancePlayer(dt) : null;
    refresh(plan);
    requestAnimationFrame(frame);
  }

  /* ---------------- 控件 ---------------- */
  // 预设对照需要可复现的参照系：点击预设时把障碍复位到初始位置与速度
  function resetObstacles() {
    obstacles.forEach((o, i) => {
      o.x = OBSTACLE_CFG[i].x0;
      o.y = OBSTACLE_CFG[i].y0;
      o.vx = OBSTACLE_CFG[i].vx;
      o.vy = OBSTACLE_CFG[i].vy;
    });
    updateObstacleViews();
  }

  function tweenGoal(target) {
    const from = { ...goal };
    const t0 = performance.now();
    const dur = 600;
    function step(now) {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      goal = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e };
      goalObj.set({ left: goal.x - 9, top: goal.y - 9 });
      refresh();
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  document.getElementById('btn-behind').onclick = () => { freezeAndGo(GOAL_BEHIND); };
  document.getElementById('btn-side').onclick = () => { freezeAndGo(GOAL_SIDE); };

  // 预置对照：暂停并复位障碍，使两个布局在同一确定参照系下可比；
  // 需要观察动态平移/路径收直时，点「恢复障碍」即可
  function freezeAndGo(target) {
    obsPaused = true;
    document.getElementById('btn-pause-obs').textContent = '▶ 恢复障碍';
    resetObstacles();
    tweenGoal(target);
  }

  document.getElementById('btn-play').onclick = function () {
    if (PathPlanner.dist(player, goal) < 1.5) {
      player = { ...START };
      playerObj.set({ left: player.x - PLAYER_R, top: player.y - PLAYER_R });
    }
    playing = !playing;
    this.textContent = playing ? '⏸ 暂停行进' : '▶ 开始行进';
  };
  document.getElementById('btn-reset').onclick = () => {
    playing = false;
    player = { ...START };
    playerObj.set({ left: player.x - PLAYER_R, top: player.y - PLAYER_R });
    document.getElementById('btn-play').textContent = '▶ 开始行进';
    refresh();
  };
  document.getElementById('btn-pause-obs').onclick = function () {
    obsPaused = !obsPaused;
    this.textContent = obsPaused ? '▶ 恢复障碍' : '⏸ 暂停障碍';
    refresh();
  };
  document.getElementById('btn-reset-world').onclick = () => {
    playing = false;
    obsPaused = false;
    simTime = 0;
    obstacles.forEach((o, i) => {
      o.x = OBSTACLE_CFG[i].x0;
      o.y = OBSTACLE_CFG[i].y0;
      o.vx = OBSTACLE_CFG[i].vx;
      o.vy = OBSTACLE_CFG[i].vy;
    });
    player = { ...START };
    goal = { ...GOAL_BEHIND };
    playerObj.set({ left: player.x - PLAYER_R, top: player.y - PLAYER_R });
    goalObj.set({ left: goal.x - 9, top: goal.y - 9 });
    document.getElementById('btn-play').textContent = '▶ 开始行进';
    document.getElementById('btn-pause-obs').textContent = '⏸ 暂停障碍';
    updateObstacleViews();
    refresh();
  };

  /* ---------------- 启动 ---------------- */
  buildGrid();
  updateObstacleViews();
  refresh();
  requestAnimationFrame(frame);
})();
