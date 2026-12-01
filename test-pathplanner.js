/* Node 验证：pathplanner 的几何结论必须与手算/暴力采样一致 */
const PP = require('./pathplanner.js');

let pass = 0;
let fail = 0;
function assert(cond, msg) {
  if (cond) {
    pass++;
    // console.log('  ok  ' + msg);
  } else {
    fail++;
    console.log('FAIL  ' + msg);
  }
}
const approx = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/* ---------- 1. 无遮挡：直连，无绕行边 ---------- */
{
  const obs = [{ id: 0, x: 500, y: 500, hw: 60, hh: 60 }];
  const r = 10;
  const p = PP.planPath({ x: 100, y: 100 }, { x: 200, y: 100 }, obs, r);
  assert(p.reachable, '1 可达');
  assert(p.points.length === 2, '1 直连只有两个顶点');
  assert(approx(p.length, 100), '1 总长=100');
  assert(p.detourLength === 0, '1 绕行长度=0');
}

/* ---------- 2. 正后方：手算绕行拐点与长度 ----------
 * 膨胀矩形（含 r=10）：中心(300,200)，原 hw=50,hh=40 → 膨胀 hw=60,hh=50
 * 盒边界 x∈[240,360], y∈[150,250]
 * 起点(100,200)，目标(500,200)：直线被挡，最短路径从盒上侧两个角 (240,150)-(360,150) 过
 */
{
  const obs = [{ id: 0, x: 300, y: 200, hw: 50, hh: 40 }];
  const r = 10;
  const start = { x: 100, y: 200 };
  const goal = { x: 500, y: 200 };
  const p = PP.planPath(start, goal, obs, r);
  assert(p.points.length === 4, '2 路径有4个顶点 (起,角,角,终)');
  assert(approx(p.points[1].x, 240) && approx(p.points[1].y, 150), '2 第一拐点=(240,150)');
  assert(approx(p.points[2].x, 360) && approx(p.points[2].y, 150), '2 第二拐点=(360,150)');
  const expectLen =
    Math.hypot(240 - 100, 150 - 200) + 120 + Math.hypot(500 - 360, 200 - 150);
  assert(approx(p.length, expectLen), '2 总长与手算一致 ' + p.length.toFixed(3));
  // 绕行段 = 三条贴角边；直线 400
  assert(approx(p.straightLength, 400), '2 直线距离=400');
  assert(approx(p.detourLength, expectLen), '2 绕行段长度=全部贴角边之和');
  assert(p.length > p.straightLength, '2 绕行比直线长');
  // 上/下两条路对称，任选其一，长度相同
  const viaBottom =
    Math.hypot(240 - 100, 250 - 200) + 120 + Math.hypot(500 - 360, 200 - 250);
  assert(approx(expectLen, viaBottom), '2 上下对称路径等长');
}

/* ---------- 3. 侧方目标：绕行明显更短（目标在盒顶侧，直线穿盒，需绕一个角） ---------- */
{
  const obs = [{ id: 0, x: 300, y: 200, hw: 50, hh: 40 }];
  const r = 10;
  const start = { x: 100, y: 200 };
  const behind = PP.planPath(start, { x: 500, y: 200 }, obs, r);
  // 侧方目标 (300,140)：直线在 x>240 处进入膨胀盒内部，必须绕角 (240,150)
  const side = PP.planPath(start, { x: 300, y: 140 }, obs, r);
  assert(side.reachable, '3 侧方可达');
  assert(side.points.length === 3, '3 侧方路径 3 个顶点（起、角、目标）');
  assert(side.length < behind.length, '3 侧方总路程更短');
  // 侧方只绕一个角：起→角→目标，两条绕行边
  assert(side.edges.length === 2 && side.edges.every((e) => e.detour), '3 侧方两条边均为绕行边');
  const hand =
    Math.hypot(240 - 100, 150 - 200) + Math.hypot(300 - 240, 140 - 150);
  assert(approx(side.length, hand, 1e-6), '3 侧方长度手算一致 ' + side.length.toFixed(3));
  console.log(
    '   正后方总长=' + behind.length.toFixed(2) +
    ' 侧方总长=' + side.length.toFixed(2) +
    ' 缩短=' + (behind.length - side.length).toFixed(2)
  );
}

/* ---------- 4. 障碍移开后路径收直 ---------- */
{
  const r = 10;
  const start = { x: 100, y: 200 };
  const goal = { x: 500, y: 200 };
  const blocked = PP.planPath(start, goal, [{ id: 0, x: 300, y: 200, hw: 50, hh: 40 }], r);
  const clear = PP.planPath(start, goal, [{ id: 0, x: 300, y: 420, hw: 50, hh: 40 }], r);
  assert(blocked.points.length === 4 && clear.points.length === 2, '4 移开后顶点 4→2');
  assert(approx(clear.length, 400) && clear.detourLength === 0, '4 路径收直，绕行=0');
}

/* ---------- 5. segmentRectInterval：贴边不算挡、穿内部算挡 ---------- */
{
  const box = { x: 240, y: 150, x2: 360, y2: 250 };
  assert(PP.segmentBlocked({ x: 100, y: 150 }, { x: 500, y: 150 }, box) === false, '5 贴顶边不挡');
  assert(PP.segmentBlocked({ x: 100, y: 200 }, { x: 500, y: 200 }, box) === true, '5 穿中心挡');
  const iv = PP.segmentRectInterval({ x: 100, y: 200 }, { x: 500, y: 200 }, box);
  assert(approx(iv[0], 140 / 400) && approx(iv[1], 260 / 400), '5 穿入参数区间手算一致');
  assert(PP.segmentBlocked({ x: 240, y: 150 }, { x: 360, y: 150 }, box) === false, '5 角点连线不挡');
}

/* ---------- 6. 被挡时长：解析区间 vs 暴力数值采样 ----------
 * 障碍竖直乒乓：中心 x=300 不动，y 在 [140,300] 间，初速 -30 px/s（先向上）
 * 原 hw=50,hh=40，r=10 → 膨胀半宽 60、半高 50
 * 选手 (100,200)→(500,200)，速度 100 px/s，直线耗时 4s
 * 手算：选手 x=100+100t 进入膨胀 x 带 [240,360] ⇔ t∈[1.4,2.6]；
 *   腿1 (t≤2) 障碍 y=200-30t：|200-y|=30t≤50 ⇔ t≤1.667 → 受挡 [1.4,1.667]；
 *   t=2 障碍在 y=140 触底反弹；腿2 y=80+30t，|200-y|=|120-30t|≤50
 *   ⇔ t∈[2.333,5.667]，与 x 带交 → [2.333,2.6]。两段合计 0.5333s。
 */
{
  const r = 10;
  const speed = 100;
  const horizon = 30;
  const start = { x: 100, y: 200 };
  const goal = { x: 500, y: 200 };
  const state = {
    id: 0,
    hw: 50,
    hh: 40,
    x0: 300,
    y0: 200,
    vx: 0,
    vy: -30,
    bounds: { minX: 300, maxX: 300, minY: 140, maxY: 300 },
  };
  const res = PP.blockedDuration(start, goal, [state], r, horizon, speed);

  // 暴力采样：1e6 个时刻，点在膨胀盒内即受挡
  const T = 400 / speed;
  const N = 1000000;
  let blockedSamples = 0;
  let firstSample = null;
  // 模拟障碍位置（乒乓）：从 y0=200 以 30px/s 到下界 140 需 2s，再反弹
  function obsPos(t) {
    const span = 300 - 140;
    const period = (2 * span) / 30;
    const phase = t % period;
    const toWall = (200 - 140) / 30; // 2s 到达下界
    const y = phase <= toWall
      ? 200 - 30 * phase
      : 140 + 30 * (phase - toWall);
    return { x: 300, y };
  }
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * T;
    const px = start.x + speed * t;
    const o = obsPos(t);
    const inside = Math.abs(px - o.x) <= 60 + 1e-9 && Math.abs(200 - o.y) <= 50 + 1e-9;
    if (inside) {
      blockedSamples++;
      if (firstSample === null) firstSample = t;
    }
  }
  const bruteTotal = (blockedSamples / N) * T;
  console.log(
    '   解析被挡=' + res.total.toFixed(4) + 's 暴力=' + bruteTotal.toFixed(4) +
    's 首次受挡 解析=' + (res.firstBlock || 0).toFixed(4) + ' 采样=' + (firstSample || 0).toFixed(4)
  );
  assert(Math.abs(res.total - bruteTotal) < 0.01, '6 被挡总时长与采样一致');
  assert(res.firstBlock !== null && Math.abs(res.firstBlock - firstSample) < 0.01, '6 首次受挡时刻一致');
  assert(res.intervals.length === 2, '6 共两段受挡区间（含反弹后的二次受挡）');
  assert(approx(res.intervals[0][0], 1.4, 1e-6), '6 首区间起点=1.4');
  assert(approx(res.intervals[0][1], 5 / 3, 1e-6), '6 首区间终点=1.667');
  assert(approx(res.intervals[1][0], 7 / 3, 1e-6), '6 次区间起点=2.333');
  assert(approx(res.intervals[1][1], 2.6, 1e-6), '6 次区间终点=2.6');
  assert(approx(res.total, 8 / 15, 1e-6), '6 总时长=0.5333s');
}

/* ---------- 7. 横向运动障碍同样用采样核对 ---------- */
{
  const r = 10;
  const speed = 120;
  const horizon = 30;
  const start = { x: 80, y: 300 };
  const goal = { x: 720, y: 300 };
  const state = {
    id: 0, hw: 45, hh: 35, x0: 400, y0: 300, vx: -60, vy: 0,
    bounds: { minX: 260, maxX: 540, minY: 300, maxY: 300 },
  };
  const res = PP.blockedDuration(start, goal, [state], r, horizon, speed);
  const T = PP.dist(start, goal) / speed;
  const N = 1000000;
  let cnt = 0;
  function obsX(t) {
    const span = 540 - 260;
    const period = (2 * span) / 60;
    const ph = t % period;
    return ph <= span / 60 ? 400 - 60 * ph : 260 + 60 * (ph - span / 60);
  }
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * T;
    const px = start.x + speed * t;
    const ox = obsX(t);
    if (Math.abs(px - ox) <= 55 + 1e-9 && Math.abs(300 - 300) <= 45 + 1e-9) cnt++;
  }
  const brute = (cnt / N) * T;
  console.log('   横向 解析=' + res.total.toFixed(4) + 's 暴力=' + brute.toFixed(4) + 's');
  assert(Math.abs(res.total - brute) < 0.01, '7 横向运动被挡时长一致');
}

/* ---------- 8. 双障碍：路径与被挡区间都不能漏 ---------- */
{
  const r = 10;
  const obs = [
    { id: 0, x: 320, y: 200, hw: 50, hh: 40 },
    { id: 1, x: 560, y: 420, hw: 50, hh: 40 },
  ];
  const p = PP.planPath({ x: 100, y: 200 }, { x: 760, y: 460 }, obs, r);
  assert(p.reachable, '8 双障碍可达');
  assert(p.edges.every((e) => !e.blockedBy), '8 规划路径不穿任何实际矩形');
  const states = obs.map((o, i) => ({
    id: i, hw: o.hw, hh: o.hh, x0: o.x, y0: o.y,
    vx: i === 0 ? 30 : -25, vy: i === 0 ? 0 : 20,
    bounds: i === 0
      ? { minX: 260, maxX: 420, minY: 200, maxY: 200 }
      : { minX: 560, maxX: 560, minY: 340, maxY: 480 },
  }));
  const res = PP.blockedDuration({ x: 100, y: 200 }, { x: 760, y: 460 }, states, r, 30, 100);
  assert(res.total >= 0 && res.intervals.every(([a, b]) => b > a), '8 区间合法');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
