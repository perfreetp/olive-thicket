/* 水果分选滚道 —— 纯仿真核心（不依赖 Pixi/DOM，可在 Node 下做冒烟测试） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config.js'));
  } else {
    root.SortSim = factory(root.SORT_CONFIG);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CFG) {
  'use strict';

  var SPEED = CFG.SPEED;

  function speedBaseFromSlider(v) {
    var s = Math.max(0, Math.min(100, v | 0));
    return SPEED.minBase + (s / 100) * (SPEED.maxBase - SPEED.minBase);
  }

  function createState() {
    return {
      cfg: CFG,
      fruits: [],
      nextId: 1,
      counts: [0, 0, 0],      // 三个料口的实时计数
      running: true,
      time: 0,
      speedSlider: SPEED.sliderDefault,
      speedBase: speedBaseFromSlider(SPEED.sliderDefault),
      spawnTimer: CFG.PHYS.spawnInitialDelay,
      autoSpawned: 0,
      spawnCycle: 0,
      lastDrop: { port: -1, t: -99 }
    };
  }

  function makeFruit(state, tierKey, x) {
    var t = CFG.TIERS[tierKey];
    var f = {
      id: state.nextId++,
      tier: tierKey,
      d: t.d,                 // 画面横径（碰撞判定尺寸）
      r: t.d / 2,
      mm: t.mm,
      weight: t.weight,
      x: x,
      y: CFG.TRACK.surfaceY - t.d / 2,  // 贴在滚轮顶面上
      x0: x,
      v: 0,                  // 当前沿滚道方向速度 px/s
      rot: Math.random() * Math.PI * 2,
      state: 'roll',         // roll | drop | settle | landed
      port: -1,
      slotIndex: -1,
      tx: 0, ty: 0,          // 料箱内落点（由果径 + 间隙/料口位置算出）
      fromX: 0, fromY: 0,
      t: 0, dur: 0, row: 0,
      vx: 0, vy: 0,
      sx: 1, sy: 1, landT: 0
    };
    state.fruits.push(f);
    return f;
  }

  /* 预置三档混流布局 */
  function reset(state) {
    state.fruits.length = 0;
    state.nextId = 1;
    state.counts = [0, 0, 0];
    state.time = 0;
    state.spawnTimer = CFG.PHYS.spawnInitialDelay;
    state.autoSpawned = 0;
    state.spawnCycle = 0;
    state.lastDrop = { port: -1, t: -99 };
    for (var i = 0; i < CFG.PRESET.length; i++) {
      var p = CFG.PRESET[i];
      makeFruit(state, p.t, p.x);
    }
    return state;
  }

  /* 按 S→M→L 循环补果，保证混流比例 */
  function spawnNext(state) {
    var tk = CFG.TIER_ORDER[state.spawnCycle % CFG.TIER_ORDER.length];
    state.spawnCycle++;
    return makeFruit(state, tk, CFG.TRACK.enterX);
  }

  function spawnFruit(state, tierKey, x) {
    return makeFruit(state, tierKey || CFG.TIER_ORDER[state.spawnCycle % 3],
      (x === undefined ? CFG.TRACK.enterX : x));
  }

  function setSpeedSlider(state, v) {
    state.speedSlider = Math.max(0, Math.min(100, v | 0));
    state.speedBase = speedBaseFromSlider(state.speedSlider);
  }

  /*
   * 落点计算：料箱中心与落口间隙中心 G 对齐；
   * 槽位节距由果径 d 决定（d + 6 横向，d + 4 纵向叠层），
   * 因此落点 x/y 同时由「果径」和「间隙（料口）位置」决定。
   */
  function slotPosition(portId, tierKey, index) {
    var p = CFG.PORTS[portId];
    var d = CFG.TIERS[tierKey].d;
    var innerW = p.bin.halfW * 2 - 16;
    var pitchX = d + 2; // 箱内槽位节距：相切排列
    var cols = Math.max(1, Math.floor(innerW / pitchX));
    var col = index % cols;
    var row = Math.floor(index / cols);
    var x = p.gx - (cols - 1) * pitchX / 2 + col * pitchX;
    var pitchY = d + 4;
    var y = p.bin.floor - d / 2 - row * pitchY;
    return { x: x, y: y, col: col, row: row, cols: cols };
  }

  function beginDrop(state, f, portId) {
    var p = CFG.PORTS[portId];
    f.state = 'drop';
    f.port = portId;
    f.slotIndex = state.counts[portId];
    state.counts[portId]++;
    var s = slotPosition(portId, f.tier, f.slotIndex);
    f.tx = s.x; f.ty = s.y; f.row = s.row;
    f.t = 0;
    f.vx = f.v;
    f.vy = 0;
    f.fromX = f.x; f.fromY = f.y;
    f.sx = 1; f.sy = 1;
    state.lastDrop = { port: portId, t: state.time };
  }

  function updateFalling(state, f, dt) {
    var p = f.port >= 0 ? CFG.PORTS[f.port] : null;
    if (f.state === 'drop') {
      f.t += dt;
      f.vy += CFG.PHYS.gravity * dt;
      f.y += f.vy * dt;
      f.x += f.vx * dt;
      f.vx *= Math.exp(-1.6 * dt);
      // 溜槽/漏斗导向：水平位置向间隙中心收拢
      if (p) f.x += (p.gx - f.x) * Math.min(1, 2.4 * dt);
      f.rot += (f.vx / f.r) * dt * 0.8;
      var mouthY = p ? p.bin.top - 6 : 546;
      if (f.y >= mouthY || f.t >= 0.5) {
        f.state = 'settle';
        f.t = 0;
        f.dur = 0.42 + Math.min(0.22, f.row * 0.05);
        f.fromX = f.x; f.fromY = f.y;
      }
    } else if (f.state === 'settle') {
      f.t += dt;
      var k = Math.min(1, f.t / f.dur);
      var e = 1 - Math.pow(1 - k, 3); // easeOutCubic
      f.x = f.fromX + (f.tx - f.fromX) * e;
      f.y = f.fromY + (f.ty - f.fromY) * e - Math.sin(k * Math.PI) * 16; // 入箱小抛物线
      f.rot += 6 * dt;
      if (k >= 1) {
        f.state = 'landed';
        f.x = f.tx; f.y = f.ty;
        f.sx = 1.22; f.sy = 0.78; // 落地挤压
        f.landT = 0;
      }
    } else if (f.state === 'landed') {
      f.landT += dt;
      var q = Math.min(1, 9 * dt);
      f.sx += (1 - f.sx) * q;
      f.sy += (1 - f.sy) * q;
    }
  }

  function step(state, dt) {
    dt = Math.min(dt, 0.05); // 切后台回来不炸
    state.time += dt;

    // 自动补果（达到上限后停止，保证一次运行能看清全部分级）
    if (state.autoSpawned < CFG.PHYS.autoSpawnMax) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        state.spawnTimer = CFG.PHYS.spawnInterval;
        spawnNext(state);
        state.autoSpawned++;
      }
    }

    // 滚道上的果子按 x 排序（1D 滚道，顺序不可穿越）
    var roll = [];
    for (var i = 0; i < state.fruits.length; i++) {
      if (state.fruits[i].state === 'roll') roll.push(state.fruits[i]);
    }
    roll.sort(function (a, b) { return a.x - b.x; });

    // 1) 差速目标速度跟随 + 积分；横径大目标速度高
    var kFollow = 1 - Math.exp(-dt / CFG.PHYS.followTau);
    for (i = 0; i < roll.length; i++) {
      var f = roll[i];
      f.x0 = f.x;
      var tv = state.speedBase * CFG.TIER_SPEED_MUL[f.tier];
      f.v += (tv - f.v) * kFollow;
      f.x += f.v * dt;
      f.rot += (f.v / f.r) * dt; // 滚动自转
    }

    // 2) 碰撞：按横径（半径和）判定；重叠则沿滚道方向互相让位，
    //    位移按单果重反比分配（重果让得少），速度做非弹性约束避免继续挤压
    for (var pass = 0; pass < CFG.PHYS.relaxPasses; pass++) {
      for (i = 0; i < roll.length - 1; i++) {
        var a = roll[i], b = roll[i + 1];
        var minD = a.r + b.r + CFG.PHYS.sepPad;
        var dx = b.x - a.x;
        if (dx < minD) {
          var overlap = minD - dx;
          var ma = a.weight, mb = b.weight;
          var wA = mb / (ma + mb); // a（左果）向左让
          var wB = ma / (ma + mb); // b（右果）向右让
          a.x -= overlap * wA;
          b.x += overlap * wB;
          if (a.v - b.v > 0) {
            var cv = (ma * a.v + mb * b.v) / (ma + mb);
            a.v = cv; b.v = cv;
          }
        }
      }
    }

    // 3) 果子中心越过自己档位对应的间隙中心 -> 落入料口
    for (i = 0; i < roll.length; i++) {
      f = roll[i];
      var pid = CFG.PORT_BY_TIER[f.tier];
      var p = CFG.PORTS[pid];
      if (f.x0 < p.gx && f.x >= p.gx) beginDrop(state, f, pid);
    }

    // 4) 落果 / 入箱动画推进
    for (i = 0; i < state.fruits.length; i++) updateFalling(state, state.fruits[i], dt);
  }

  /* 供 UI 使用：果子当前位置描述 */
  function locationText(state, f) {
    if (f.state === 'roll') {
      var pid = CFG.PORT_BY_TIER[f.tier];
      return '滚道上 · 驶向' + CFG.PORTS[pid].name;
    }
    var p = CFG.PORTS[f.port];
    if (f.state === 'drop') return '正在落入 ' + p.name + '…';
    if (f.state === 'settle') return p.name + ' · 入箱中';
    return p.name + '（' + p.short + '）';
  }

  return {
    createState: createState,
    reset: reset,
    step: step,
    spawnNext: spawnNext,
    spawnFruit: spawnFruit,
    setSpeedSlider: setSpeedSlider,
    speedBaseFromSlider: speedBaseFromSlider,
    slotPosition: slotPosition,
    locationText: locationText
  };
});
