/*
 * app.js — 曲水流觞主程序（Two.js 渲染 + Frenet 坐标下的杯群仿真）
 *
 * 每只杯的状态用 (s, d) 描述：s 为沿中心线的弧长，d 为带符号横向偏移（左正右负）。
 * 纵向速度 v：自然速度场 vGeom(s) 经「跟车避让 + 石块制动」修正；
 * 横向偏移 d：朝石块留出的缝隙、或朝相邻杯的空档侧移，始终夹在有效岸线内。
 * 酒面倾斜角 α = atan(v²·κ / g*)（向心加速度 / 等效重力），方向取曲率符号。
 */
(function () {
  'use strict';

  const W = 1000, H = 640;
  const CUP_A = 13;          // 杯椭圆长半轴（沿航向，px）
  const CUP_B = 8;           // 杯椭圆短半轴（横向，px）
  const MAX_CUPS = 16;
  const G_EFF = 850;         // 等效重力（px/s²），用于倾斜角换算
  const TILT_MAX = 0.5;      // 倾斜角显示限幅（rad ≈ 29°）
  const LAT_K = 3.2;         // 横向侧移一阶增益
  const LAT_RETURN = 0.9;    // 开阔水面回中增益
  const LAT_SPEED_MAX = 75;  // 横向速度上限 px/s
  const ACC_MAX = 260;       // 纵向加速度上限 px/s²
  const LOOK_AHEAD = 95;     // 前视距离 px
  const RIPPLE_LIFE = 0.9;

  const two = new Two({ width: W, height: H, type: Two.Types.svg }).appendTo(document.getElementById('stage'));

  // ---------- 路径 ----------
  const path = QSSGeom.createPreset();

  // ---------- 确定性随机（场景布局稳定） ----------
  let seed = 20261202;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function randRange(a, b) { return a + (b - a) * rand(); }

  // ---------- 场景对象 ----------
  const stones = [];   // {s, lateral, r, shape...}
  const rushes = [];   // {group, blades, phase, amp}
  const cups = [];     // 仿真状态
  const cupViews = new Map();
  const ripples = [];

  // 找窄口弧长
  let sNeck = 0, hMin = Infinity;
  for (let i = 0; i < path.N; i++) {
    if (path.halfW[i] < hMin) { hMin = path.halfW[i]; sNeck = path.s[i]; }
  }

  // ---------- 背景：沙地 ----------
  const bg = two.makeRectangle(W / 2, H / 2, W, H);
  bg.noStroke();
  bg.fill = '#e8ddc4';

  // ---------- 水面多边形（中心线左右偏移 halfW） ----------
  function buildWaterPolygon() {
    const left = [], right = [];
    for (let i = 0; i < path.N; i++) {
      const f = path.frameAt(path.s[i]);
      left.push(new Two.Anchor(f.x + f.nx * f.halfW, f.y + f.ny * f.halfW));
      right.push(new Two.Anchor(f.x - f.nx * f.halfW, f.y - f.ny * f.halfW));
    }
    const anchors = left.concat(right.reverse());
    const poly = new Two.Path(anchors, true, false);
    poly.noStroke();
    poly.fill = '#7fb6c9';
    poly.opacity = 0.92;
    return poly;
  }
  const water = buildWaterPolygon();
  two.add(water);

  // 水面浅色描边（水岸线）
  function buildBankLine(side) {
    const anchors = [];
    for (let i = 0; i < path.N; i++) {
      const f = path.frameAt(path.s[i]);
      anchors.push(new Two.Anchor(
        f.x + f.nx * f.halfW * side,
        f.y + f.ny * f.halfW * side
      ));
    }
    const line = new Two.Path(anchors, false, false);
    line.noFill();
    line.stroke = '#5d8fa3';
    line.linewidth = 2.5;
    return line;
  }
  two.add(buildBankLine(1), buildBankLine(-1));

  // ---------- 水流虚线（指示流向，缓慢流动） ----------
  const flowAnchors = path.pts.map(p => new Two.Anchor(p.x, p.y));
  const flowLine = new Two.Path(flowAnchors, false, false);
  flowLine.noFill();
  flowLine.stroke = 'rgba(255,255,255,0.55)';
  flowLine.linewidth = 2;
  flowLine.dashes = [4, 14];
  two.add(flowLine);

  // 水面浮光条纹
  const streaks = [];
  for (let k = 0; k < 26; k++) {
    const s0 = rand() * path.L;
    const f0 = path.frameAt(s0);
    const d0 = randRange(-f0.halfW * 0.7, f0.halfW * 0.7);
    const len = randRange(18, 42);
    const line = two.makeLine(0, 0, len, 0);
    line.stroke = 'rgba(255,255,255,0.35)';
    line.linewidth = 1.4;
    line.cap = 'round';
    streaks.push({ s: s0, d: d0, len, speed: randRange(0.7, 1.3), view: line });
  }

  // ---------- 石块 ----------
  // 窄口双石：夹峙在最窄断面，突出水面形成单通道闸门
  function addStone(s, lateral, r, style) {
    const f = path.frameAt(s);
    const x = f.x + f.nx * lateral;
    const y = f.y + f.ny * lateral;
    const n = 9;
    const anchors = [];
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const rr = r * randRange(0.78, 1.18);
      anchors.push(new Two.Anchor(Math.cos(ang) * rr, Math.sin(ang) * rr));
    }
    const group = two.makeGroup();
    const shadow = new Two.Path(anchors.map(a => new Two.Anchor(a.x + 2, a.y + 3)), true, true);
    shadow.noStroke();
    shadow.fill = 'rgba(60,50,40,0.25)';
    const rock = new Two.Path(anchors, true, true);
    rock.noStroke();
    rock.fill = style && style.fill ? style.fill : '#8d8578';
    const rockHi = new Two.Path(anchors.slice(0, 4).map(a => new Two.Anchor(a.x * 0.55 - r * 0.15, a.y * 0.55 - r * 0.2)), true, true);
    rockHi.noStroke();
    rockHi.fill = style && style.hi ? style.hi : '#a8a092';
    if (style && style.stroke) {
      rock.noFill();
      rock.fill = style.fill;
      rock.stroke = style.stroke;
      rock.linewidth = 2;
    }
    group.add(shadow, rock, rockHi);
    group.translation.set(x, y);
    group.rotation = randRange(0, Math.PI * 2);
    stones.push({ s, lateral, r, group, gate: !!(style && style.gate) });
    return group;
  }

  // 窄口守门石：水面全宽 50（半宽 25）。
  // r=14、石心 lateral=±33（探岸 8px），石心净距 38 > 2r 视觉清晰分开；
  // 石缘在 ±19，杯心可通行区间 ±10（宽 20px）：单杯可过、双杯并排(需32)绝无可能 → 必然排队
  const GATE_R = 14;
  const gateLat = 33;
  addStone(sNeck, gateLat, GATE_R, { fill: '#6b5d4f', hi: '#8d7d6b', stroke: '#4a3f34', gate: true });
  addStone(sNeck, -gateLat, GATE_R, { fill: '#6b5d4f', hi: '#8d7d6b', stroke: '#4a3f34', gate: true });

  // 两岸散石（圆心在岸线外，石缘略微探入水中）
  let tries = 0;
  while (stones.length < 16 && tries < 200) {
    tries++;
    const s = randRange(40, path.L - 40);
    const f = path.frameAt(s);
    const side = rand() < 0.5 ? 1 : -1;
    const r = randRange(12, 24);
    const lateral = side * (f.halfW + r * randRange(0.15, 0.55));
    // 避开窄口附近（那里已有专用石）
    if (Math.abs(s - sNeck) < 130) continue;
    // 避免石头互相重叠
    let ok = true;
    for (const st of stones) {
      const fs = path.frameAt(st.s);
      const sx = fs.x + fs.nx * st.lateral, sy = fs.y + fs.ny * st.lateral;
      const cx = f.x + f.nx * lateral, cy = f.y + f.ny * lateral;
      if (Math.hypot(sx - cx, sy - cy) < r + st.r + 6) { ok = false; break; }
    }
    if (ok) addStone(s, lateral, r);
  }

  // ---------- 蒲草 ----------
  function addRush(s, side) {
    const f = path.frameAt(s);
    const baseLat = side * (f.halfW + randRange(4, 16));
    const bx = f.x + f.nx * baseLat;
    const by = f.y + f.ny * baseLat;
    const group = two.makeGroup();
    group.translation.set(bx, by);
    const blades = [];
    const nBlades = 6 + Math.floor(rand() * 4);
    for (let i = 0; i < nBlades; i++) {
      const h = randRange(26, 52);
      const lean = randRange(-7, 7);
      const blade = two.makePath(0, 0, lean * 0.4, -h * 0.55, lean, -h, false);
      blade.noFill();
      blade.stroke = rand() < 0.5 ? '#5d7d4a' : '#6f8f52';
      blade.linewidth = randRange(1.6, 2.6);
      blade.cap = 'round';
      group.add(blade);
      // 蒲棒
      if (rand() < 0.45) {
        const head = two.makeEllipse(lean, -h - 3, 2.4, 5.5);
        head.noStroke();
        head.fill = '#7a5c33';
        group.add(head);
      }
      blades.push({ blade, base: 0, amp: randRange(2, 5) });
    }
    rushes.push({
      group, blades,
      phase: randRange(0, Math.PI * 2),
      omega: randRange(0.9, 1.6)
    });
  }
  let rushCount = 0, rushTries = 0;
  while (rushCount < 24 && rushTries < 120) {
    rushTries++;
    const s = randRange(30, path.L - 30);
    if (Math.abs(s - sNeck) < 150) continue; // 窄口附近不生蒲草，保持闸门清晰
    addRush(s, rand() < 0.5 ? 1 : -1);
    rushCount++;
  }

  // ---------- 酒杯视图 ----------
  function makeCupView() {
    const g = two.makeGroup();
    // 杯体（俯视椭圆，漆器风格）
    const body = two.makeEllipse(0, 0, CUP_A, CUP_B);
    body.noStroke();
    body.fill = '#8c2f2b';
    const rim = two.makeEllipse(0, 0, CUP_A, CUP_B);
    rim.noFill();
    rim.stroke = '#3d1412';
    rim.linewidth = 2;
    // 酒面（内椭圆）
    const wine = two.makeEllipse(0, 0, CUP_A - 3.5, CUP_B - 2.5);
    wine.noStroke();
    wine.fill = '#e8a33d';
    // 酒面倾斜指示线：绕杯心旋转，alpha 为相对杯体的倾角
    const tiltLine = two.makeLine(-(CUP_A - 5), 0, CUP_A - 5, 0);
    tiltLine.stroke = '#7a4a12';
    tiltLine.linewidth = 1.6;
    // 高亮侧（模拟倾斜后酒面高低差）
    const tiltDot = two.makeCircle(CUP_A - 6, 0, 1.8);
    tiltDot.noStroke();
    tiltDot.fill = '#ffd98a';
    // 双耳
    const earL = two.makeEllipse(-CUP_A - 1.5, 0, 3, 4.5);
    earL.noFill(); earL.stroke = '#3d1412'; earL.linewidth = 1.6;
    const earR = two.makeEllipse(CUP_A + 1.5, 0, 3, 4.5);
    earR.noFill(); earR.stroke = '#3d1412'; earR.linewidth = 1.6;
    g.add(body, rim, wine, tiltLine, tiltDot, earL, earR);
    return { g, tiltLine, tiltDot, wine };
  }

  function spawnRipple(x, y) {
    const ring = two.makeCircle(x, y, 3);
    ring.noFill();
    ring.stroke = 'rgba(255,255,255,0.8)';
    ring.linewidth = 2;
    ripples.push({ ring, age: 0, x, y });
  }

  // ---------- 交互：点按水面放杯 ----------
  const stageEl = document.getElementById('stage');
  const hintEl = document.getElementById('hint');

  function clientToScene(evt) {
    const rect = stageEl.getBoundingClientRect();
    const cx = (evt.clientX - rect.left) * (W / rect.width);
    const cy = (evt.clientY - rect.top) * (H / rect.height);
    return { x: cx, y: cy };
  }

  stageEl.addEventListener('click', (evt) => {
    if (paused) return;
    const { x, y } = clientToScene(evt);
    const hit = path.nearest(x, y);
    // 必须点在水面内（留 6px 边距），且不在石头上
    if (hit.dist > hit.frame.halfW - 6) {
      flashHint('请点在水面上放杯');
      return;
    }
    for (const st of stones) {
      const fs = path.frameAt(st.s);
      const sx = fs.x + fs.nx * st.lateral;
      const sy = fs.y + fs.ny * st.lateral;
      if (Math.hypot(x - sx, y - sy) < st.r + 4) {
        flashHint('此处有石块，换个位置放杯');
        return;
      }
    }
    if (cups.length >= MAX_CUPS) {
      flashHint('杯中已满（最多 ' + MAX_CUPS + ' 只），等有杯流到下游再放');
      return;
    }
    // 与已有杯保持最小纵向间距
    for (const c of cups) {
      if (Math.abs(c.s - hit.s) < CUP_A * 2.4) {
        flashHint('离旁边的酒杯太近了');
        return;
      }
    }
    const view = makeCupView();
    cups.push({
      s: Math.max(8, hit.s),
      d: Math.max(-hit.frame.halfW + CUP_B + 2, Math.min(hit.frame.halfW - CUP_B - 2, hit.lateral)),
      v: hit.frame.v,
      tilt: 0,
      view
    });
    spawnRipple(hit.frame.x + hit.frame.nx * hit.lateral, hit.frame.y + hit.frame.ny * hit.lateral);
    hintEl.textContent = '酒杯已入水，沿曲水漂流中…';
  });

  let hintTimer = null;
  function flashHint(msg) {
    hintEl.textContent = msg;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hintEl.textContent = '点按水面放置酒杯 · 弯道减速、直道加速、窄口排队、绕石而行';
    }, 2200);
  }

  // ---------- 石块在 Frenet 坐标下对某杯的约束 ----------
  // 每块石在 (s,d) 平面近似为圆盘：纵向影响区 |ds| <= r+CUP_A，
  // 区内该侧的可通行硬边界 = 石心横向 ± (石半径+杯半宽)。
  // 前方影响区只产生「朝缝隙侧移」的目标与必要时的纵向制动。
  function stoneConstraints(cup) {
    let left = Infinity, right = -Infinity;
    let brake = null;
    const steer = []; // {edge, side, ds}
    for (const st of stones) {
      const ds = st.s - cup.s;
      const reach = st.r + CUP_A;
      if (Math.abs(ds) <= reach) {
        if (st.lateral > 0) left = Math.min(left, st.lateral - st.r - CUP_B - 1);
        else right = Math.max(right, st.lateral + st.r + CUP_B + 1);
      } else if (ds > 0 && ds <= LOOK_AHEAD + st.r) {
        const edge = st.lateral > 0
          ? st.lateral - st.r - CUP_B - 1   // 左石：通行区在 edge 右侧
          : st.lateral + st.r + CUP_B + 1;  // 右石：通行区在 edge 左侧
        steer.push({ edge, side: st.lateral > 0 ? -1 : 1, ds });
        // 杯当前处于该石的阻挡侧、且还没躲到通行侧 → 需要制动
        if (st.lateral > 0 && cup.d > edge) brake = brake || { dist: ds - st.r };
        if (st.lateral < 0 && cup.d < edge) brake = brake || { dist: ds - st.r };
      }
    }
    return { left, right, brake, steer };
  }

  // ---------- 主循环 ----------
  let paused = false;
  let lastT = 0;
  const hud = {
    speed: document.getElementById('hud-speed'),
    tilt: document.getElementById('hud-tilt'),
    count: document.getElementById('hud-count')
  };
  let hudTimer = 0;

  two.bind('update', (frameCount) => {
    const tNow = performance.now() / 1000;
    let dt = lastT ? tNow - lastT : 1 / 60;
    lastT = tNow;
    dt = Math.min(dt, 0.033);
    if (paused) { updateViews(tNow, dt); return; }

    // 按 s 降序（最靠前的杯先决策），稳定跟车
    cups.sort((a, b) => b.s - a.s);

    for (const cup of cups) {
      const fr = path.frameAt(cup.s);
      // 1) 自然速度（曲率决定）
      let vTarget = fr.v;

      // 2) 石块约束
      const sc = stoneConstraints(cup);
      let boundL = fr.halfW - CUP_B - 1;
      let boundR = -(fr.halfW - CUP_B - 1);
      if (isFinite(sc.left)) boundL = Math.min(boundL, sc.left);
      if (isFinite(sc.right)) boundR = Math.max(boundR, sc.right);

      // 前方石块：朝缝隙方向预置横向目标
      let dTarget = cup.d;
      for (const st0 of sc.steer) {
        if (st0.side < 0) dTarget = Math.min(dTarget, st0.edge - 2); // 左石 → 向右躲
        else dTarget = Math.max(dTarget, st0.edge + 2);              // 右石 → 向左躲
      }
      // 无石块需要绕行时，横向目标缓慢回中（开阔水面不贴边）
      if (sc.steer.length === 0) {
        dTarget = cup.d * (1 - LAT_RETURN * 0.25 * dt * 6);
      }

      if (sc.brake) {
        // 前方石头且仍在阻挡侧：制动，争取侧移时间
        const b = sc.brake;
        if (b.dist < 70) vTarget = Math.min(vTarget, Math.max(0, b.dist * 2.2));
      }

      // 3) 杯间避让（找前方最近的杯）
      let dodgeSide = 0; // -1 向左 +1 向右
      for (const other of cups) {
        if (other === cup) continue;
        const dLong = other.s - cup.s;
        if (dLong <= 0 || dLong > LOOK_AHEAD) continue;
        // 椭圆保守包络的纵向安全间距
        const needGap = CUP_A * 2 + 4;
        if (dLong < needGap) {
          vTarget = Math.min(vTarget, other.v * Math.max(0, dLong / needGap));
          // 侧移：选横向有空档的一侧
          const sep = cup.d - other.d; // >0 我在它左边
          if (Math.abs(sep) < CUP_B * 2 + 3) {
            const roomL = boundL - Math.max(cup.d, other.d);
            const roomR = Math.min(cup.d, other.d) - boundR;
            dodgeSide = roomL > roomR ? -1 : 1;
          }
        } else if (dLong < needGap + 26) {
          // 接近中的预减速
          const closeness = 1 - (dLong - needGap) / 26;
          vTarget = Math.min(vTarget, other.v + (fr.v - other.v) * (1 - closeness * 0.7));
          if (Math.abs(cup.d - other.d) < CUP_B * 2 + 3 && dodgeSide === 0) {
            const roomL = boundL - Math.max(cup.d, other.d);
            const roomR = Math.min(cup.d, other.d) - boundR;
            dodgeSide = roomL > roomR ? -1 : 1;
          }
        }
      }

      // 4) 横向目标偏移（杯间侧移叠加到石块绕行目标上）
      if (dodgeSide !== 0) {
        dTarget += dodgeSide * (CUP_B * 2 + 4);
      }
      dTarget = Math.max(boundR, Math.min(boundL, dTarget));

      // 5) 积分（纵向加速度限幅 + 横向一阶趋近，限速）
      const a = Math.max(-ACC_MAX, Math.min(ACC_MAX, (vTarget - cup.v) / Math.max(dt, 1e-4)));
      cup.v = Math.max(0, cup.v + a * dt);
      cup.s += cup.v * dt;
      let dDot = LAT_K * (dTarget - cup.d);
      dDot = Math.max(-LAT_SPEED_MAX, Math.min(LAT_SPEED_MAX, dDot));
      cup.d = Math.max(boundR, Math.min(boundL, cup.d + dDot * dt));

      // 6) 酒面倾斜角：向心加速度 a_n = v²·κ，α = atan(a_n / g*)
      const f2 = path.frameAt(cup.s);
      const aN = cup.v * cup.v * f2.kappa;
      const alphaTarget = Math.max(-TILT_MAX, Math.min(TILT_MAX, Math.atan(aN / G_EFF)));
      cup.tilt += (alphaTarget - cup.tilt) * Math.min(1, dt * 6);
    }

    // 流出终点的杯：淡出移除
    for (let i = cups.length - 1; i >= 0; i--) {
      const cup = cups[i];
      if (cup.s > path.L - 6) {
        cup.view.g.opacity -= dt * 2.2;
        if (cup.view.g.opacity <= 0) {
          two.remove(cup.view.g);
          cups.splice(i, 1);
        }
      }
    }

    updateViews(tNow, dt);
    updateHud(dt);
  });

  // ---------- 视图更新 ----------
  function updateViews(tNow, dt) {
    // 酒杯
    for (const cup of cups) {
      const f = path.frameAt(cup.s);
      const x = f.x + f.nx * cup.d;
      const y = f.y + f.ny * cup.d;
      cup.view.g.translation.set(x, y);
      cup.view.g.rotation = f.theta;
      // 倾斜线：杯体随航向旋转后，倾斜线再绕杯心转 alpha（符号跟随曲率）
      cup.view.tiltLine.rotation = cup.tilt;
      cup.view.tiltDot.rotation = cup.tilt;
      // 轻微的速度感缩放
      const bob = 1 + Math.sin(tNow * 4 + cup.s * 0.05) * 0.02;
      cup.view.g.scale = bob;
    }

    // 蒲草摇摆
    for (const r of rushes) {
      const sway = Math.sin(tNow * r.omega + r.phase);
      for (const b of r.blades) {
        b.blade.rotation = sway * 0.06 * b.amp;
      }
    }

    // 浮光条纹顺流漂移
    for (const st of streaks) {
      st.s += 60 * st.speed * dt;
      if (st.s > path.L) st.s -= path.L;
      const f = path.frameAt(st.s);
      const dMax = f.halfW * 0.75;
      st.d = Math.max(-dMax, Math.min(dMax, st.d));
      const x = f.x + f.nx * st.d, y = f.y + f.ny * st.d;
      st.view.translation.set(x, y);
      st.view.rotation = f.theta;
    }

    // 流向虚线流动（Two.js 的虚线偏移挂在 dashes.offset 上）
    flowLine.dashes.offset = (flowLine.dashes.offset || 0) - dt * 40;

    // 涟漪
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.age += dt;
      const u = rp.age / RIPPLE_LIFE;
      if (u >= 1) {
        two.remove(rp.ring);
        ripples.splice(i, 1);
        continue;
      }
      rp.ring.radius = 3 + u * 22;
      rp.ring.opacity = 0.8 * (1 - u);
    }
  }

  // ---------- HUD ----------
  function updateHud(dt) {
    hudTimer += dt;
    if (hudTimer < 0.12) return;
    hudTimer = 0;
    if (cups.length === 0) {
      // 无杯时显示当前水流场的平均自然速度
      let sum = 0, cnt = 0;
      for (let s = 0; s < path.L; s += 20) { sum += path.frameAt(s).v; cnt++; }
      hud.speed.textContent = (sum / cnt).toFixed(1);
      hud.tilt.textContent = '0.0';
      hud.count.textContent = '0';
      return;
    }
    const avgV = cups.reduce((a, c) => a + c.v, 0) / cups.length;
    const avgTiltDeg = cups.reduce((a, c) => a + Math.abs(c.tilt) * 180 / Math.PI, 0) / cups.length;
    hud.speed.textContent = avgV.toFixed(1);
    hud.tilt.textContent = avgTiltDeg.toFixed(1);
    hud.count.textContent = String(cups.length);
  }

  // ---------- 按钮 ----------
  document.getElementById('btn-pause').addEventListener('click', (e) => {
    paused = !paused;
    e.target.textContent = paused ? '继续' : '暂停';
  });
  document.getElementById('btn-clear').addEventListener('click', () => {
    for (const c of cups) two.remove(c.view.g);
    cups.length = 0;
    hintEl.textContent = '已清空酒杯，点按水面重新放置';
  });

  // 统一用 setInterval 驱动 two.update()（内部触发 update/render 事件）。
  // 不依赖 requestAnimationFrame，在后台标签页、headless 等受限环境也能稳定运行。
  two.pause();
  setInterval(() => two.update(), 1000 / 60);
})();
