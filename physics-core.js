// 门桥(浮桥)受力与浮态 —— 物理内核(纯函数,Node 与浏览器共用)
// 坐标系:x 沿桥轴向右(岸→岸),挠度 w 向下为正;单位 SI(m, N, kg)
'use strict';

const G = 9.81;
const RHO = 1000; // 水密度 kg/m³
const CD = 1.2;   // 矩形浮箱水流阻力系数

const PARAMS = {
  L: 42,                 // 桥面板总长 / 河宽 m
  nNodes: 85,            // 有限元节点(间距 0.5m)
  EI: 2.0e9,             // 桥面板等效抗弯刚度 N·m²
  deckW: 3.4,            // 桥面板宽 m
  deckH: 0.5,            // 桥面板梁高 m
  deckWeight: 2500,      // 桥面板均布自重 N/m
  // 5 节矩形浮箱:两端节较小(近岸浅滩),中间 3 节标准节
  // Tmax 为设计吃水限值(甲板底/干舷耗尽),非浮箱几何高度
  floats: [
    { x: 3.5,  len: 3.0, B: 3.0, Tmax: 0.45, m: Math.round(0.22 * 3 * 3 * 0.55 * 1000) },
    { x: 12.0, len: 5.0, B: 3.4, Tmax: 0.58, m: Math.round(0.22 * 5 * 3.4 * 0.7 * 1000) },
    { x: 21.0, len: 5.0, B: 3.4, Tmax: 0.58, m: Math.round(0.22 * 5 * 3.4 * 0.7 * 1000) },
    { x: 30.0, len: 5.0, B: 3.4, Tmax: 0.58, m: Math.round(0.22 * 5 * 3.4 * 0.7 * 1000) },
    { x: 38.5, len: 3.0, B: 3.0, Tmax: 0.45, m: Math.round(0.22 * 3 * 3 * 0.55 * 1000) },
  ],
  P: 650000,             // 车辆重力(简化为集中载荷)N(约 66t 重车)
  vehicleSideArea: 2.0,  // 车辆迎水侧面积 m²(低截面工程车辆)
  vehicleSideZ: 0.9,     // 车辆迎水面合力点距水面高度 m
  deckSideZ: 0.6,        // 桥面板迎水面合力点距水面高度 m
};

// ---------- 高斯消元(部分选主元) ----------
function solve(A, b) {
  const n = b.length;
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(A[i][k]) > Math.abs(A[p][k])) p = i;
    if (p !== k) { [A[k], A[p]] = [A[p], A[k]]; [b[k], b[p]] = [b[p], b[k]]; }
    const piv = A[k][k];
    for (let i = k + 1; i < n; i++) {
      const f = A[i][k] / piv;
      if (f === 0) continue;
      for (let j = k; j < n; j++) A[i][j] -= f * A[k][j];
      b[i] -= f * b[k];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j];
    x[i] = s / A[i][i];
  }
  return x;
}

// -------- 弹性支承连续梁(欧拉梁竖向弯曲有限元,两端简支) --------
function beamSolve(p, xv) {
  const N = p.nNodes, h = p.L / (N - 1);
  const ndof = 2 * N;
  const K = Array.from({ length: ndof }, () => new Array(ndof).fill(0));
  const F = new Array(ndof).fill(0);

  const c = p.EI / (h * h * h);
  const ke = [
    [12 * c, 6 * h * c, -12 * c, 6 * h * c],
    [6 * h * c, 4 * h * h * c, -6 * h * c, 2 * h * h * c],
    [-12 * c, -6 * h * c, 12 * c, -6 * h * c],
    [6 * h * c, 2 * h * h * c, -6 * h * c, 4 * h * h * c],
  ];
  const q = p.deckWeight;
  for (let e = 0; e < N - 1; e++) {
    const dof = [2 * e, 2 * e + 1, 2 * (e + 1), 2 * (e + 1) + 1];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) K[dof[i]][dof[j]] += ke[i][j];
    F[dof[0]] += q * h / 2; F[dof[1]] += q * h / 12;
    F[dof[2]] += q * h / 2; F[dof[3]] -= q * h / 12;
  }

  // 浮箱:水线面弹簧 Kz = ρg·(len·B),挂载到最近节点
  const nodeOf = p.floats.map((f) => Math.round(f.x / h));
  const Kz = p.floats.map((f) => RHO * G * f.len * f.B);
  const draft0 = p.floats.map((f, i) => f.m * G / Kz[i]);
  p.floats.forEach((f, i) => { K[2 * nodeOf[i]][2 * nodeOf[i]] += Kz[i]; });

  // 车辆集中力 → 相邻两节点线性分配
  if (xv != null && xv >= 0 && xv <= p.L) {
    const xi = Math.min(N - 2, Math.floor(xv / h));
    const a = (xv - xi * h) / h;
    F[2 * xi] += p.P * (1 - a);
    F[2 * (xi + 1)] += p.P * a;
  }

  // 简支边界:w0 = wN = 0,直接消去两个竖向自由度
  const cons = new Set([0, 2 * (N - 1)]);
  const free = [];
  for (let d = 0; d < ndof; d++) if (!cons.has(d)) free.push(d);
  const n = free.length;
  const Kr = Array.from({ length: n }, (_, i) => free.map((d) => K[free[i]][d]));
  const Fr = free.map((d) => F[d]);
  const ur = solve(Kr, Fr);
  const u = new Array(ndof).fill(0);
  free.forEach((d, i) => { u[d] = ur[i]; });

  const w = [], th = [];
  for (let i = 0; i < N; i++) { w.push(u[2 * i]); th.push(u[2 * i + 1]); }

  // 桥台反力:约束自由度上的不平衡力 R = F - K·u
  const endR = [0, 0].map((_, k) => {
    const d = k === 0 ? 0 : 2 * (N - 1);
    let s = F[d];
    for (let j = 0; j < ndof; j++) s -= K[d][j] * u[j];
    return s;
  });

  // 浮箱平衡吃水
  const floats = p.floats.map((f, i) => {
    const R = Kz[i] * w[nodeOf[i]];
    return { x: f.x, len: f.len, B: f.B, Tmax: f.Tmax, m: f.m,
             node: nodeOf[i], Kz: Kz[i], draft0: draft0[i], R, draft: draft0[i] + R / Kz[i] };
  });

  // 弯矩曲线:下垂(下缘受拉)为正,由曲率恢复。w 向下为正,故 M = -EI·w″
  // 标准关系 EI·w″=M 以 w 向上为正;这里 w 反向,需取负号
  const Mnode = new Array(N).fill(0);
  for (let i = 1; i < N - 1; i++) {
    Mnode[i] = -p.EI * (w[i - 1] - 2 * w[i] + w[i + 1]) / (h * h);
  }
  Mnode[0] = 0; Mnode[N - 1] = 0; // 简支端弯矩为 0
  const Mmid = new Array(N - 1).fill(0).map((_, e) => (Mnode[e] + Mnode[e + 1]) / 2);
  const xMid = Mmid.map((_, e) => (e + 0.5) * h);

  const xs = Array.from({ length: N }, (_, i) => i * h);
  return { xs, w, th, Mnode, Mmid, xMid, floats, endR, h };
}

// -------- 系统级横倾(刚性桥面把各浮箱连成整体,绕桥轴 x 转动) --------
// 竖向吃水由各浮箱独立浮力弹簧决定;横倾时全桥水线面共同提供复原力矩。
// 矩形浮箱稳心要素:KB=d/2,BM=B²/(12d),KG 取浮箱重心 H/2(H=Tmax+干舷)
function heelAnalysis(floats, p, v, xv) {
  // 1) 各浮箱的水动力与稳心要素(共同横倾角 phi)
  const raw = floats.map((f) => {
    const d = f.draft;
    const H = f.Tmax + 0.45;
    const KB = d / 2, BM = (f.B * f.B) / (12 * d), KG = H / 2;
    const GM = KB + BM - KG;
    const Delta = RHO * G * f.len * f.B * d;           // 排水量重力 N
    // 迎水面水流冲击力 F = ½ρCd A v² —— 平方关系
    const Fp = 0.5 * RHO * CD * (f.B * d) * v * v;                 // 浮箱浸水部分
    const Fdeck = 0.5 * RHO * CD * (f.B * p.deckH) * v * v;        // 桥面板
    let Fveh = 0;
    if (xv != null && Math.abs(xv - f.x) <= (f.len + 6) / 2) {     // 车在该节附近
      Fveh = 0.5 * RHO * CD * p.vehicleSideArea * v * v;
    }
    const Mo = Fp * (d / 2) + Fdeck * p.deckSideZ + Fveh * p.vehicleSideZ; // 倾覆力矩
    return { ...f, GM, Delta, Fp, Fdeck, Fveh, Ftot: Fp + Fdeck + Fveh, Mo };
  });

  const MR0 = raw.reduce((s, t) => s + t.Delta * t.GM, 0);   // 单位角复原力矩 N/rad
  const MO = raw.reduce((s, t) => s + t.Mo, 0);              // 总倾覆力矩 N·m
  const phi = MO > 0 ? MO / MR0 : 0;                         // 小角度系统横倾角 rad

  // 2) 各浮箱:下游边缘没入甲板底的临界角、边缘吃水
  //    注:横倾是全桥刚体行为,单节的 Mo 仅为该节分摊的水动力,
  //    抗倾覆安全系数统一用系统级 K_sys,不做无物理意义的分节相除。
  const per = raw.map((t) => {
    const freeboard = Math.max(0, t.Tmax - t.draft);
    const phiLim = Math.max(1e-4, Math.atan2(freeboard, t.B / 2)); // 干舷耗尽→临界角→0
    const phiShow = Math.min(phi, phiLim);
    const dDn = t.draft + (t.B / 2) * Math.sin(phiShow);     // 下游边缘吃水
    const dUp = t.draft - (t.B / 2) * Math.sin(phiShow);     // 上游边缘吃水
    return { ...t, phi, phiLim, dDn, dUp, capsized: phi >= phiLim };
  });

  // 3) 系统抗倾覆安全系数 = 总临界复原力矩 / 总倾覆力矩
  const MrLimSum = per.reduce((s, t) => s + t.Delta * t.GM * Math.sin(t.phiLim), 0);
  const K_sys = MO > 0 ? MrLimSum / MO : Infinity;
  // 把系统级结果挂到每一节(全桥共同横倾,最小安全节由分节系数体现)
  return per.map((t) => ({ ...t, K_sys, phiSys: phi, MO_total: MO, MR0 }));
}

function fullState(p, xv, v) {
  const beam = beamSolve(p, xv);
  const heel = heelAnalysis(beam.floats, p, v, xv);
  let Mmax = -Infinity, MmaxX = 0, dmax = 0, dmaxIdx = 0, dDnMax = 0, dDnIdx = 0;
  beam.Mnode.forEach((m, i) => { if (m > Mmax) { Mmax = m; MmaxX = beam.xs[i]; } });
  heel.forEach((f, i) => {
    if (f.draft > dmax) { dmax = f.draft; dmaxIdx = i; }
    if (f.dDn > dDnMax) { dDnMax = f.dDn; dDnIdx = i; }
  });
  const K_sys = heel.length ? heel[0].K_sys : Infinity;
  const phiSys = heel.length ? heel[0].phiSys : 0;
  const draftLimitHit = heel.findIndex((f) => f.draft >= f.Tmax - 1e-6);
  const edgeLimitHit = heel.findIndex((f) => f.capsized);           // 下游边缘没入
  const capsizeHit = (K_sys <= 1.0) ? (edgeLimitHit >= 0 ? edgeLimitHit : dDnIdx) : -1;
  return { beam, heel, Mmax, MmaxX, dmax, dmaxIdx, dDnMax, dDnIdx,
           Kmin: K_sys, KminIdx: dDnIdx, K_sys, phiSys,
           draftLimitHit, edgeLimitHit, capsizeHit };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PARAMS, G, RHO, CD, beamSolve, heelAnalysis, fullState, solve };
}
