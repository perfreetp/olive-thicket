/* ============================================================
 * 地铁站厅人群接触演示 —— Pixi 渲染 + 交互 + 数据面板
 * 依赖：PIXI 7.x（vendor/pixi.min.js）、StationSim（js/sim.js）
 * ============================================================ */
(function () {
  'use strict';
  const S = window.StationSim;
  const PIXI = window.PIXI;
  const $ = id => document.getElementById(id);
  const sim = S.createSim();
  const C = sim.constants;
  const N = C.N;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  let running = true, speedMul = 1, showPaths = true, showHeat = true;
  let pairSelection = null;   // {i,j} 或 null（自动跟随最热）
  let selectedAgentId = 0;
  let simAcc = 0, uiAcc = 0, heatTimer = 0, pathTimer = 0;

  /* ================= Pixi 场景 ================= */
  let app, world;
  let floorG, zoneG, heatG, staticG, pathG, linkG;
  let labelLayer, obstacleLayer, agentLayer;
  const host = $('canvasHost');

  function mkText(text, x, y, size, fill, stroke, sw, weight) {
    const t = new PIXI.Text(text, {
      fontFamily: '"Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif',
      fontSize: size, fontWeight: weight || '700', fill: fill,
      stroke: stroke == null ? 0xffffff : stroke, strokeThickness: sw == null ? 3 : sw,
      align: 'center'
    });
    t.anchor.set(0.5, 0.5); t.position.set(x, y);
    labelLayer.addChild(t);
    return t;
  }

  function drawFloor() {
    const g = floorG; g.clear();
    g.beginFill(0xdfe5f0, 1); g.drawRoundedRect(40, 40, 1200, 740, 10); g.endFill();
    g.lineStyle(1, 0xc7d0e0, 0.55);
    for (let x = 80; x < 1240; x += 40) { g.moveTo(x, 40); g.lineTo(x, 780); }
    for (let y = 80; y < 780; y += 40) { g.moveTo(40, y); g.lineTo(1240, y); }
    g.lineStyle(0);
  }

  function drawZoneTints() {
    const g = zoneG; g.clear();
    for (const z of sim.ZONES) {
      g.beginFill(z.color, 0.075); g.drawRect(z.x, z.y, z.w, z.h); g.endFill();
      g.lineStyle(1.5, z.color, 0.5); g.drawRect(z.x, z.y, z.w, z.h); g.lineStyle(0);
    }
  }

  function drawRailing(g, o) {
    g.beginFill(0x64748b, 0.28); g.drawRect(o.x, o.y, o.w, o.h); g.endFill();
    g.lineStyle(2, 0x64748b, 0.9); g.drawRect(o.x, o.y, o.w, o.h); g.lineStyle(0);
    g.lineStyle(2.5, 0x475569, 1);
    g.moveTo(o.x, o.y + 8); g.lineTo(o.x + o.w, o.y + 8);
    g.moveTo(o.x, o.y + o.h - 8); g.lineTo(o.x + o.w, o.y + o.h - 8);
    g.lineStyle(0);
    g.beginFill(0x475569, 1);
    for (let x = o.x + 8; x < o.x + o.w; x += 18) g.drawRect(x - 2, o.y + 2, 4, o.h - 4);
    g.endFill();
  }

  function drawMachine(g, m) {
    const x = m.cx - 20, y = 671;
    g.beginFill(0x334155, 1); g.drawRoundedRect(x, y, 40, 58, 6); g.endFill();
    g.beginFill(0x475569, 1); g.drawRoundedRect(x + 3, y + 3, 34, 52, 5); g.endFill();
    g.beginFill(0x7dd3fc, 1); g.drawRoundedRect(x + 7, y + 8, 26, 15, 3); g.endFill();
    g.beginFill(0x0ea5e9, 0.85); g.drawRect(x + 9, y + 11, 14, 3);
    g.beginFill(0x0f172a, 1); g.drawRoundedRect(x + 9, y + 28, 22, 6, 2); g.endFill();
    g.beginFill(0x22c55e, 1); g.drawCircle(m.cx, y + 44, 3.2); g.endFill();
  }

  function drawStaticScene() {
    const g = staticG; g.clear();
    const segs = [
      [24, 24, 1066, 16], [1200, 24, 56, 16], [24, 780, 1232, 16],
      [24, 24, 16, 576], [24, 700, 16, 96], [1240, 24, 16, 772]
    ];
    for (const [x, y, w, h] of segs) {
      g.beginFill(0x334155, 1); g.drawRect(x, y, w, h); g.endFill();
      g.beginFill(0x475569, 0.9); g.drawRect(x, y, w, 3); g.endFill();
    }
    // 出口 / 进站 门槛光带
    g.beginFill(0x22c55e, 0.9); g.drawRect(1090, 38, 110, 5); g.endFill();
    g.beginFill(0x22d3ee, 0.9); g.drawRect(38, 600, 5, 100); g.endFill();
    // 出口标牌
    g.beginFill(0x16a34a, 1); g.drawRoundedRect(1092, 3, 106, 27, 7); g.endFill();
    // 进站标牌
    g.beginFill(0x0e7490, 1); g.drawRoundedRect(52, 584, 124, 26, 7); g.endFill();
    // 固定栏杆
    drawRailing(g, sim.obstacles.find(o => o.id === 'railL'));
    drawRailing(g, sim.obstacles.find(o => o.id === 'railR'));
    // 售票机
    for (const m of sim.machines) drawMachine(g, m);
    // 楼梯体 + 踏步
    g.beginFill(0xc3cddf, 1); g.drawRoundedRect(430, 64, 280, 166, 8); g.endFill();
    g.lineStyle(2, 0x94a3b8, 0.9);
    for (let y = 80; y < 224; y += 13) { g.moveTo(440, y); g.lineTo(700, y); }
    g.lineStyle(3, 0x64748b, 1); g.drawRoundedRect(430, 64, 280, 166, 8); g.lineStyle(0);
    // 楼梯口漏斗栏
    for (const id of ['stairRailL', 'stairRailR']) {
      const r = sim.obstacles.find(o => o.id === id);
      g.beginFill(0x64748b, 1); g.drawRoundedRect(r.x, r.y, r.w, r.h, 6); g.endFill();
      g.beginFill(0x94a3b8, 1); g.drawRoundedRect(r.x + 3, r.y + 4, r.w - 6, r.h - 8, 4); g.endFill();
    }
    // 场景文字
    mkText('出口 EXIT', 1145, 17, 14, 0xffffff, 0x14532d, 3);
    mkText('进站口 ENTRANCE', 114, 597, 12.5, 0xffffff, 0x164e63, 3);
    mkText('售票机 TICKETS', 284, 660, 12, 0x9d174d, 0xffffff, 3);
    mkText('闸机 GATES', 600, 421, 13, 0x5b21b6, 0xffffff, 3);
    mkText('楼梯 STAIRS', 570, 96, 17, 0x1e3a8a, 0xe2e8f0, 4);
    mkText('楼梯口', 580, 262, 12, 0x9a3412, 0xffffff, 3);
  }

  function drawGateView(g) {
    g.beginFill(0xe2e8f0, 0.85);
    g.drawRoundedRect(-20, -5, 10, 10, 2); g.drawRoundedRect(10, -5, 10, 10, 2); g.endFill();
    g.beginFill(0x1e293b, 1); g.drawRoundedRect(-11, -28, 22, 56, 6); g.endFill();
    g.beginFill(0x475569, 1); g.drawRoundedRect(-8, -24, 16, 48, 4); g.endFill();
    g.beginFill(0x94a3b8, 1); g.drawRoundedRect(-7, -22, 14, 10, 3); g.endFill();
    g.beginFill(0x22c55e, 1); g.drawCircle(0, -14, 3.4); g.endFill();
    g.beginFill(0xdcfce7, 1); g.drawCircle(-0.8, -14.8, 1.1); g.endFill();
    g.lineStyle(1.5, 0xcbd5e1, 0.9);
    g.moveTo(-6, 6); g.lineTo(6, 6); g.moveTo(-6, 12); g.lineTo(6, 12); g.lineStyle(0);
  }
  function drawPillarView(g) {
    g.beginFill(0x0f172a, 0.18); g.drawCircle(2, 4, 16); g.endFill();
    g.beginFill(0x94a3b8, 1); g.drawCircle(0, 0, 16); g.endFill();
    g.lineStyle(2, 0x64748b, 1); g.drawCircle(0, 0, 16); g.lineStyle(0);
    g.beginFill(0xcbd5e1, 1); g.drawCircle(-3, -4, 9); g.endFill();
    g.beginFill(0xe2e8f0, 0.9); g.drawCircle(-5, -6, 4); g.endFill();
  }

  function buildObstacleViews() {
    for (const o of sim.gates) {
      const c = new PIXI.Container(); const g = new PIXI.Graphics(); drawGateView(g); c.addChild(g);
      c.position.set(o.hx, o.hy); o.view = c; obstacleLayer.addChild(c);
    }
    for (const o of sim.pillars) {
      const c = new PIXI.Container(); const g = new PIXI.Graphics(); drawPillarView(g); c.addChild(g);
      c.position.set(o.x, o.y); o.view = c; obstacleLayer.addChild(c);
    }
  }

  function createAgentView(a) {
    const v = new PIXI.Container();
    const hotRing = new PIXI.Graphics(); hotRing.lineStyle(2, 0xfbbf24, 0.9); hotRing.drawCircle(0, 0, C.R + 8); hotRing.lineStyle(0); hotRing.visible = false;
    const ring = new PIXI.Graphics(); ring.lineStyle(2.5, 0xffffff, 0.95); ring.drawCircle(0, 0, C.R + 4); ring.lineStyle(0); ring.visible = false;
    const body = new PIXI.Container();
    const g = new PIXI.Graphics();
    g.beginFill(0x0f172a, 0.22); g.drawCircle(1.5, 2.5, C.R); g.endFill();
    g.beginFill(a.hex, 1); g.drawCircle(0, 0, C.R); g.endFill();
    g.lineStyle(1.6, 0xffffff, 0.95); g.drawCircle(0, 0, C.R); g.lineStyle(0);
    g.beginFill(0xffffff, 0.9);
    g.moveTo(C.R - 1, -3.2); g.lineTo(C.R + 5, 0); g.lineTo(C.R - 1, 3.2); g.closePath(); g.endFill();
    body.addChild(g);
    const label = new PIXI.Text(a.name, {
      fontFamily: '"Segoe UI",Arial,sans-serif', fontSize: 10, fontWeight: '800',
      fill: 0x0f172a, stroke: 0xffffff, strokeThickness: 3
    });
    label.anchor.set(0.5, 0.5); label.position.set(0, -C.R - 9);
    v.addChild(hotRing, ring, body, label);
    agentLayer.addChild(v);
    a.view = v; a.ring = ring; a.hotRing = hotRing; a.body = body; a.label = label;
  }
  function buildAgentViews() {
    agentLayer.removeChildren().forEach(c => c.destroy({ children: true }));
    for (const a of sim.agents) createAgentView(a);
  }

  function layoutStage() {
    const cw = host.clientWidth || 900, ch = host.clientHeight || 640;
    app.renderer.resize(cw, ch);
    const s = Math.min(cw / C.W, ch / C.H);
    world.scale.set(s);
    world.position.set((cw - C.W * s) / 2, (ch - C.H * s) / 2);
  }

  function heatRGB(k) {
    const stops = [[71, 85, 105], [251, 191, 36], [249, 115, 22], [239, 68, 68], [127, 29, 29]];
    const x = clamp(k, 0, 1) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
    return [Math.round(stops[i][0] + (stops[i + 1][0] - stops[i][0]) * f),
            Math.round(stops[i][1] + (stops[i + 1][1] - stops[i][1]) * f),
            Math.round(stops[i][2] + (stops[i + 1][2] - stops[i][2]) * f)];
  }

  function drawHeat() {
    const g = heatG; g.clear();
    if (!showHeat) return;
    const sp = C.SP;
    for (let gy = 0; gy < C.SGH; gy++) for (let gx = 0; gx < C.SGW; gx++) {
      const v = sim.spatialHeat[gy * C.SGW + gx];
      if (v <= 0.05) continue;
      const k = 1 - Math.exp(-v / 18);
      const [r, gg, b] = heatRGB(k);
      g.beginFill((r << 16) | (gg << 8) | b, 0.10 + 0.55 * k);
      g.drawRect(gx * sp + 1, gy * sp + 1, sp - 2, sp - 2);
      g.endFill();
    }
  }

  function drawPaths() {
    const g = pathG; g.clear();
    if (!showPaths) return;
    for (const a of sim.agents) {
      if (a.state !== 'move' || !a.path || a.pathIdx >= a.path.length) continue;
      g.lineStyle(2, a.hex, 0.32);
      g.moveTo(a.x, a.y);
      for (let i = a.pathIdx; i < a.path.length; i++) g.lineTo(a.path[i].x, a.path[i].y);
      g.lineStyle(0);
      const last = a.path[a.path.length - 1];
      g.beginFill(a.hex, 0.55); g.drawCircle(last.x, last.y, 3); g.endFill();
    }
  }

  function drawLinks() {
    const g = linkG; g.clear();
    const sp = C.SP;
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      const a = sim.agents[i], b = sim.agents[j];
      if (!a || !b) continue;
      if (Math.floor(a.x / sp) === Math.floor(b.x / sp) && Math.floor(a.y / sp) === Math.floor(b.y / sp)) {
        g.lineStyle(1.6, 0xfb923c, 0.42);
        g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineStyle(0);
      }
    }
  }

  function syncViews(now) {
    const ap = pairSelection || sim.hottestPair();
    for (const a of sim.agents) {
      if (!a.view) continue;
      a.view.position.set(a.x, a.y);
      a.body.rotation = a.heading;
      if (a.appear > 0) a.view.alpha = clamp(1 - a.appear / 0.6, 0, 1);
      else if (a.state === 'leaving') a.view.alpha = clamp(a.leaveT / 0.4, 0, 1);
      else a.view.alpha = 1;
      a.ring.visible = selectedAgentId === a.id;
      const inPair = a.id === ap.i || a.id === ap.j;
      a.hotRing.visible = inPair && selectedAgentId !== a.id;
      if (a.hotRing.visible) a.hotRing.alpha = 0.5 + 0.35 * Math.sin(now / 280 + a.id * 1.7);
    }
  }

  /* ---------------- 指针：拖拽 / 点选 ---------------- */
  function hitDrag(x, y) {
    for (let i = sim.dragObjs.length - 1; i >= 0; i--) {
      const o = sim.dragObjs[i];
      if (o.shape === 'rect') {
        if (x >= o.x - 7 && x <= o.x + o.w + 7 && y >= o.y - 7 && y <= o.y + o.h + 7) return o;
      } else if (Math.hypot(x - o.x, y - o.y) <= o.r + 8) return o;
    }
    return null;
  }
  function hitAgent(x, y) {
    for (let i = sim.agents.length - 1; i >= 0; i--) {
      const a = sim.agents[i];
      if (Math.hypot(x - a.x, y - a.y) <= C.R + 8) return i;
    }
    return -1;
  }

  function attachPointer(cv) {
    let drag = null, down = null;
    const toWorld = e => {
      const r = cv.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      return { x: (px - world.position.x) / world.scale.x, y: (py - world.position.y) / world.scale.y };
    };
    cv.addEventListener('pointerdown', e => {
      const p = toWorld(e);
      const o = hitDrag(p.x, p.y);
      down = { x: e.clientX, y: e.clientY, agent: hitAgent(p.x, p.y) };
      if (o) {
        const cx = o.shape === 'rect' ? o.x + o.w / 2 : o.x;
        const cy = o.shape === 'rect' ? o.y + o.h / 2 : o.y;
        drag = { o, gx: p.x - cx, gy: p.y - cy, lastGrid: 0 };
        try { cv.setPointerCapture(e.pointerId); } catch (_) {}
        cv.style.cursor = 'grabbing';
        obstacleLayer.addChild(o.view);
        e.preventDefault();
      }
    });
    cv.addEventListener('pointermove', e => {
      const p = toWorld(e);
      if (drag) {
        const o = drag.o;
        sim.moveDraggable(o, p.x - drag.gx, p.y - drag.gy);
        const now = performance.now();
        if (now - drag.lastGrid > 55) { drag.lastGrid = now; sim.onLayoutChanged(); drawPaths(); }
      } else {
        const o = hitDrag(p.x, p.y);
        cv.style.cursor = o ? 'grab' : (hitAgent(p.x, p.y) >= 0 ? 'pointer' : 'default');
      }
    });
    const end = e => {
      if (drag) {
        sim.onLayoutChanged(); drawPaths();
        drag = null; cv.style.cursor = 'default';
        try { cv.releasePointerCapture(e.pointerId); } catch (_) {}
      } else if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && down.agent >= 0) {
        selectAgent(down.agent);
      }
      down = null;
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
  }

  /* ================= 面板：矩阵 / 曲线 / HUD ================= */
  const matrixGrid = $('matrixGrid');
  const cellEls = [];
  const rankRefs = {}, dwellRefs = {};

  function buildMatrix() {
    matrixGrid.innerHTML = '';
    matrixGrid.style.gridTemplateColumns = `26px repeat(${N}, minmax(0,1fr))`;
    const corner = document.createElement('div'); corner.className = 'mx-corner';
    matrixGrid.appendChild(corner);
    for (let j = 0; j < N; j++) {
      const h = document.createElement('button');
      h.type = 'button'; h.className = 'mx-hdr'; h.textContent = S.NAMES[j].slice(1); h.title = S.NAMES[j] + ' 点击查看档案';
      h.addEventListener('click', () => selectAgent(j));
      matrixGrid.appendChild(h);
    }
    for (let i = 0; i < N; i++) {
      const rh = document.createElement('button');
      rh.type = 'button'; rh.className = 'mx-hdr'; rh.textContent = S.NAMES[i].slice(1);
      rh.title = S.NAMES[i] + ' 点击查看停留档案';
      rh.addEventListener('click', () => selectAgent(i));
      matrixGrid.appendChild(rh);
      const row = [];
      for (let j = 0; j < N; j++) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'mx-cell';
        b.dataset.i = String(i); b.dataset.j = String(j);
        b.setAttribute('aria-label', `${S.NAMES[i]} 与 ${S.NAMES[j]} 接触矩阵`);
        if (i === j) {
          b.classList.add('mx-diag');
          b.style.background = S.PALETTE[i]; b.style.opacity = '0.32';
          b.title = S.NAMES[i] + '（本人，点击查看档案）';
          b.addEventListener('click', () => selectAgent(i));
        } else {
          b.addEventListener('click', () => {
            pairSelection = { i, j };
            $('followHot').classList.remove('hidden');
            updateHUD(); drawCurve();
          });
        }
        matrixGrid.appendChild(b); row.push(b);
      }
      cellEls.push(row);
    }
  }

  function buildBars() {
    const rankEl = $('zoneRank');
    for (const z of sim.ZONES) {
      const row = document.createElement('div'); row.className = 'zr-row';
      row.innerHTML = `<span class="zr-name">${z.name}</span><span class="zr-track"><span class="zr-fill" style="background:${z.css}"></span></span><span class="zr-val">0s</span>`;
      rankEl.appendChild(row);
      rankRefs[z.id] = { fill: row.querySelector('.zr-fill'), val: row.querySelector('.zr-val') };
    }
    const dwellEl = $('zoneDwell');
    for (const z of sim.ZONES) {
      const row = document.createElement('div'); row.className = 'ad-row';
      row.innerHTML = `<span>${z.name}</span><span class="ad-track"><i style="background:${z.css}"></i></span><em>0s</em>`;
      dwellEl.appendChild(row);
      dwellRefs[z.id] = { bar: row.querySelector('i'), val: row.querySelector('em') };
    }
    const sel = $('agentSelect');
    S.NAMES.forEach((nm, i) => {
      const o = document.createElement('option'); o.value = String(i); o.textContent = nm + ' 乘客';
      sel.appendChild(o);
    });
    sel.addEventListener('change', () => selectAgent(parseInt(sel.value, 10)));
  }

  function pairStyle(v) {
    if (v <= 0.01) return 'rgba(148,163,184,0.10)';
    const k = 1 - Math.exp(-v / 26);
    const [r, g, b] = heatRGB(k);
    return `rgba(${r},${g},${b},${(0.32 + 0.68 * k).toFixed(3)})`;
  }

  function activePair() { return pairSelection || sim.hottestPair(); }

  function selectAgent(id) {
    selectedAgentId = id;
    const sel = $('agentSelect');
    if (sel) sel.value = String(id);
    updateAgentDetail();
  }

  function clockText(t) {
    const hh = 8 + Math.floor(t / 3600), mm = Math.floor(t / 60) % 60, ss = Math.floor(t) % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }

  function updateHUD() {
    const t = sim.simTime;
    const ck = clockText(t);
    $('clock').textContent = ck; $('clock2').textContent = ck;

    const hot = sim.hottestPair();
    $('hotPair').textContent = `${S.NAMES[hot.i]} × ${S.NAMES[hot.j]}`;
    $('hotValue').textContent = hot.v.toFixed(1);
    const together = sim.sameCell(hot.i, hot.j);
    const now = $('hotNow');
    now.classList.toggle('live', together && hot.v > 0.05);
    now.innerHTML = (together && hot.v > 0.05)
      ? '<span class="dot-live"></span>此刻正在同一小格接触'
      : '<span class="dot-idle"></span>当前未同格（累计仍在）';

    let qc = 0; sim.allQueues.forEach(q => (qc += q.order.length));
    $('queueCount').textContent = qc;
    $('agentCount').textContent = N;

    // 矩阵着色 / 高亮
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const b = cellEls[i][j];
      if (i === j) continue;
      const v = sim.CM[i * N + j];
      b.style.background = pairStyle(v);
      b.title = `${S.NAMES[i]} × ${S.NAMES[j]} · 同一小格累计共处 ${v.toFixed(1)} 秒（点击查看曲线）`;
      b.classList.toggle('is-hot', i === hot.i && j === hot.j);
      b.classList.toggle('is-sel', !!pairSelection &&
        ((pairSelection.i === i && pairSelection.j === j) || (pairSelection.i === j && pairSelection.j === i)));
    }

    // 区域接触榜
    const ranked = sim.ZONES.map(z => ({ z, v: sim.zoneContact[z.id] })).sort((a, b) => b.v - a.v);
    const maxC = Math.max(1, ...ranked.map(r => r.v));
    for (const r of ranked) {
      rankRefs[r.z.id].fill.style.width = (r.v / maxC * 100).toFixed(1) + '%';
      rankRefs[r.z.id].val.textContent = r.v.toFixed(0) + 's';
    }
    $('hotZoneName').textContent = ranked[0].z.name;
    $('hotZoneValue').textContent = ranked[0].v.toFixed(1) + ' s';

    // 区域停留总量
    const maxD = Math.max(1, ...sim.ZONES.map(z => sim.zoneDwell[z.id]));
    for (const z of sim.ZONES) {
      dwellRefs[z.id].bar.style.width = (sim.zoneDwell[z.id] / maxD * 100).toFixed(1) + '%';
      dwellRefs[z.id].val.textContent = sim.zoneDwell[z.id].toFixed(0) + 's';
    }

    updateAgentDetail();

    const ap = activePair();
    $('curveTitle').textContent = `${S.NAMES[ap.i]} × ${S.NAMES[ap.j]} 暴露时长曲线`;
    $('curveCurrent').textContent = `当前累计 ${sim.CM[ap.i * N + ap.j].toFixed(1)} s`;
  }

  function updateAgentDetail() {
    const box = $('agentDetail');
    const a = sim.agents[selectedAgentId];
    if (!a) { box.innerHTML = '<div class="ad-empty">点击画面中的圆点查看乘客停留档案</div>'; return; }
    const statusMap = { move: '行走中', queue: '排队等候', serving: '服务 / 通过中', dwell: '短暂停留', leaving: '离开中' };
    const zNow = sim.zoneAt(a.x, a.y).name;
    const rows = sim.ZONES.map(z => ({ z, v: a.zoneTime[z.id] || 0 }))
      .filter(r => r.v > 0.05).sort((x, y) => y.v - x.v).slice(0, 5);
    const maxV = Math.max(1, ...rows.map(r => r.v));
    box.innerHTML =
      `<div class="ad-head"><span class="ad-dot" style="background:${a.color}"></span><b>${a.name}</b>` +
      `<span class="ad-status">${statusMap[a.state] || a.state} · 当前区域：${zNow}</span></div>` +
      rows.map(r => `<div class="ad-row"><span>${r.z.name}</span>` +
        `<span class="ad-track"><i style="width:${(r.v / maxV * 100).toFixed(1)}%;background:${r.z.css}"></i></span>` +
        `<em>${r.v.toFixed(1)}s</em></div>`).join('') +
      (rows.length ? '' : '<div class="ad-empty">尚未记录到区域停留</div>');
  }

  /* ---------------- 暴露时长曲线（Canvas 2D） ---------------- */
  function niceCeil(v) {
    if (v <= 10) return Math.ceil(v);
    const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
    return step * p;
  }
  function drawCurve() {
    const cv = $('curveCanvas');
    const ctx = cv.getContext('2d');
    if (!ctx || !cv.clientWidth) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = cv.clientWidth, ch = 176;
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
      cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const p = activePair();
    const key = p.i * N + p.j;
    const L = 38, Rt = 12, T = 14, B = 26, pw = cw - L - Rt, ph = ch - T - B;
    const tEnd = Math.max(sim.simTime, 10);
    const tStart = Math.max(0, tEnd - 1800);
    const pts = sim.history.filter(h => h.t >= tStart);
    let yMax = 6;
    for (const h of pts) yMax = Math.max(yMax, h.v[key]);
    yMax = niceCeil(yMax * 1.15);
    const X = t => L + (t - tStart) / (tEnd - tStart) * pw;
    const Y = v => T + ph - (v / yMax) * ph;

    ctx.font = '10px "Segoe UI",sans-serif';
    ctx.textBaseline = 'middle';
    for (let g = 0; g <= 4; g++) {
      const v = yMax * g / 4, y = Y(v);
      ctx.strokeStyle = 'rgba(148,163,184,0.14)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke();
      ctx.fillStyle = '#7c8db0'; ctx.textAlign = 'right';
      ctx.fillText(String(Math.round(v * 10) / 10), L - 6, y);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#7c8db0';
    for (let g = 0; g <= 4; g++) {
      const t = tStart + (tEnd - tStart) * g / 4;
      ctx.fillText(clockText(t).slice(3), X(t), T + ph + 7);
    }

    const hasValue = pts.some(h => h.v[key] > 0.01);
    // 接触时段刻度（每秒增量 > 0）
    if (pts.length > 1) {
      ctx.fillStyle = 'rgba(249,115,22,0.85)';
      for (let k = 1; k < pts.length; k++) {
        if (pts[k].v[key] - pts[k - 1].v[key] > 0.01) {
          const x = X(pts[k].t);
          ctx.fillRect(x - 1, T + ph - 4, 2.5, 4);
        }
      }
    }
    if (pts.length >= 1 && hasValue) {
      ctx.beginPath();
      pts.forEach((h, k) => { const x = X(h.t), y = Y(h.v[key]); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      const grad = ctx.createLinearGradient(0, T, 0, T + ph);
      grad.addColorStop(0, 'rgba(56,189,248,0.35)'); grad.addColorStop(1, 'rgba(56,189,248,0)');
      ctx.lineTo(X(pts[pts.length - 1].t), T + ph); ctx.lineTo(X(pts[0].t), T + ph); ctx.closePath();
      ctx.fillStyle = grad; ctx.fill();

      ctx.beginPath();
      pts.forEach((h, k) => { const x = X(h.t), y = Y(h.v[key]); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();

      const last = pts[pts.length - 1], lx = X(last.t), ly = Y(last.v[key]);
      ctx.beginPath(); ctx.arc(lx, ly, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#e0f2fe'; ctx.fill();
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.stroke();
    } else {
      ctx.fillStyle = '#64748f'; ctx.font = '12px "Segoe UI","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('这两人尚未在同一小格共处，曲线将随接触累积上升', L + pw / 2, T + ph / 2);
    }
  }

  /* ================= 控件 ================= */
  function wireControls() {
    $('btnPause').addEventListener('click', () => {
      running = !running;
      const b = $('btnPause');
      b.textContent = running ? '⏸ 暂停' : '▶ 继续';
      b.classList.toggle('paused', !running);
    });
    $('btnSpeed').addEventListener('click', () => {
      speedMul = speedMul === 1 ? 2 : speedMul === 2 ? 0.5 : 1;
      $('btnSpeed').textContent = `速度 ${speedMul}×`;
    });
    $('btnPaths').addEventListener('click', e => {
      showPaths = !showPaths;
      e.currentTarget.classList.toggle('pressed', showPaths);
      e.currentTarget.setAttribute('aria-pressed', String(showPaths));
      if (!showPaths) pathG.clear(); else drawPaths();
    });
    $('btnHeat').addEventListener('click', e => {
      showHeat = !showHeat;
      e.currentTarget.classList.toggle('pressed', showHeat);
      e.currentTarget.setAttribute('aria-pressed', String(showHeat));
      if (!showHeat) heatG.clear(); else drawHeat();
    });
    $('btnReset').addEventListener('click', resetDemo);
    $('followHot').addEventListener('click', () => {
      pairSelection = null;
      $('followHot').classList.add('hidden');
      updateHUD(); drawCurve();
    });
    window.addEventListener('keydown', e => {
      const tag = e.target && e.target.tagName;
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'BUTTON') return;
      if (e.code === 'Space') { e.preventDefault(); $('btnPause').click(); }
      if (e.key === 'r' || e.key === 'R') resetDemo();
    });
  }

  function resetDemo() {
    sim.reset();
    buildAgentViews();
    pairSelection = null;
    $('followHot').classList.add('hidden');
    updateHUD(); drawCurve(); drawHeat(); drawPaths();
  }

  /* ================= 启动 ================= */
  function initStage() {
    app = new PIXI.Application({
      width: host.clientWidth || 900, height: host.clientHeight || 640,
      backgroundAlpha: 0, antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true
    });
    host.appendChild(app.view);
    app.view.style.touchAction = 'none';
    world = new PIXI.Container();
    app.stage.addChild(world);
    floorG = new PIXI.Graphics(); zoneG = new PIXI.Graphics(); heatG = new PIXI.Graphics();
    staticG = new PIXI.Graphics(); pathG = new PIXI.Graphics(); linkG = new PIXI.Graphics();
    labelLayer = new PIXI.Container(); obstacleLayer = new PIXI.Container(); agentLayer = new PIXI.Container();
    world.addChild(floorG, zoneG, heatG, staticG, pathG, linkG, labelLayer, obstacleLayer, agentLayer);
    drawFloor(); drawZoneTints(); drawStaticScene(); buildObstacleViews();
    layoutStage();
    if (window.ResizeObserver) new ResizeObserver(layoutStage).observe(host);
    window.addEventListener('resize', layoutStage);
    attachPointer(app.view);

    app.ticker.add(() => {
      const dt = Math.min(app.ticker.deltaMS / 1000, 0.05);
      if (running) {
        simAcc += dt * speedMul;
        let n = 0;
        while (simAcc >= C.STEP && n < 6) { sim.step(C.STEP); simAcc -= C.STEP; n++; }
        if (n === 6) simAcc = 0;
      }
      syncViews(performance.now());
      heatTimer += dt; if (heatTimer > 0.2) { heatTimer = 0; drawHeat(); }
      pathTimer += dt; if (pathTimer > 0.12) { pathTimer = 0; drawPaths(); }
      drawLinks();
      uiAcc += dt;
      if (uiAcc > 0.2) { uiAcc = 0; updateHUD(); drawCurve(); }
    });
  }

  buildMatrix();
  buildBars();
  initStage();
  buildAgentViews();
  wireControls();
  selectAgent(0);
  updateHUD();
  drawCurve();

  // 调试 / 自动化钩子
  window.__DEMO__ = { sim, resetDemo, updateHUD, drawCurve, selectAgent,
    get running() { return running; }, setRunning(v) { running = v; },
    render: () => app.renderer.render(app.stage),
    refresh: () => { syncViews(performance.now()); drawHeat(); drawPaths(); drawLinks(); updateHUD(); drawCurve(); }
  };
})();
