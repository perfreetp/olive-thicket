// =============================================================
// 病区平面模型（纯逻辑，不依赖 Pixi）
// 坐标单位：米。房间简化为矩形；走廊/门洞构成带权连通图，
// 房间是挂在门洞上的“叶子”，跨走廊路径不得穿越其他病房。
// 所有“到污物通道的距离 / 排名 / 转运路径 / 邻接”均在图上实算。
// =============================================================

export const PLAN_SIZE = { w: 136, h: 69 };

// 护理级别（rank 越大护理强度越高）
export const LEVELS = [
  { rank: 0, id: 'l3', name: '三级护理', short: '三级', color: '#2f9e6e', text: '#ffffff' },
  { rank: 1, id: 'l2', name: '二级护理', short: '二级', color: '#e0a82e', text: '#3a2a00' },
  { rank: 2, id: 'l1', name: '一级护理', short: '一级', color: '#ef6c00', text: '#ffffff' },
  { rank: 3, id: 'sp', name: '特级护理', short: '特级', color: '#c1121f', text: '#ffffff' },
];
export const LEVEL_BY_RANK = Object.fromEntries(LEVELS.map((l) => [l.rank, l]));

// 动态分区配色
export const ZONE_STYLE = {
  isolation: { id: 'isolation', name: '隔离区', color: '#d92d20', fill: 0xd92d20, fillAlpha: 0.16, stroke: 0xb42318 },
  buffer: { id: 'buffer', name: '缓冲警戒区', color: '#d97706', fill: 0xd97706, fillAlpha: 0.10, stroke: 0xb45309 },
  clean: { id: 'clean', name: '清洁区', color: '#159a63', fill: 0x159a63, fillAlpha: 0.07, stroke: 0x0f7a4d },
};

// 动线族配色（UI 图例与场景共用）
export const ROUTE_FAMILIES = {
  care: { id: 'care', name: '护理动线', desc: '床位 → 护士站', color: '#4f46e5' },
  clean: { id: 'clean', name: '洁净转运动线', desc: '清洁走廊 → 西端洁净电梯', color: '#0284c7' },
  dirty: { id: 'dirty', name: '污移动线', desc: '污物通道 → 东端污物电梯', color: '#b45309' },
  mixed: { id: 'mixed', name: '混流转运动线', desc: '全部汇入清洁走廊 → 西端电梯', color: '#db2777' },
};

// 门定义：(x,y) 为墙体洞口，(qx,qy) 为走廊中心线上的图节点
function door(id, x, y, qx, qy, corridor, label) {
  return { id, x, y, qx, qy, corridor, label };
}

// 房间：rect = [x0,y0,x1,y1]（墙中心线）
export const ROOMS = [
  // ---------- 北翼病房（清洁走廊北侧，仅清洁门） ----------
  { id: 'N1', name: '1号病房', kind: 'ward', wing: '北翼', rect: [8, 1, 28, 25], beds: 6,
    doors: [door('N1-c', 18, 25, 18, 28, 'C', '1号病房·清洁门')] },
  { id: 'N2', name: '2号病房', kind: 'ward', wing: '北翼', rect: [28, 1, 48, 25], beds: 6,
    doors: [door('N2-c', 38, 25, 38, 28, 'C', '2号病房·清洁门')] },
  { id: 'N3', name: '3号病房', kind: 'ward', wing: '北翼', rect: [48, 1, 68, 25], beds: 4,
    doors: [door('N3-c', 58, 25, 58, 28, 'C', '3号病房·清洁门')] },
  { id: 'N4', name: '4号病房', kind: 'ward', wing: '北翼', rect: [68, 1, 88, 25], beds: 6,
    doors: [door('N4-c', 78, 25, 78, 28, 'C', '4号病房·清洁门')] },
  { id: 'N5', name: '5号病房', kind: 'ward', wing: '北翼', rect: [88, 1, 108, 25], beds: 6,
    doors: [door('N5-c', 98, 25, 98, 28, 'C', '5号病房·清洁门')] },
  { id: 'N6', name: '6号病房', kind: 'ward', wing: '北翼', rect: [108, 1, 128, 25], beds: 4,
    doors: [door('N6-c', 118, 25, 118, 28, 'C', '6号病房·清洁门')] },

  // ---------- 南翼病房（夹在清洁走廊与污物通道之间，双门） ----------
  { id: 'S1', name: '7号病房', kind: 'ward', wing: '南翼西', rect: [8, 31, 26, 59], beds: 6,
    doors: [
      door('S1-c', 17, 31, 17, 28, 'C', '7号病房·清洁门'),
      door('S1-d', 17, 59, 17, 62, 'D', '7号病房·污物门'),
    ] },
  { id: 'S2', name: '8号病房', kind: 'ward', wing: '南翼西', rect: [26, 31, 44, 59], beds: 8,
    doors: [
      door('S2-c', 35, 31, 35, 28, 'C', '8号病房·清洁门'),
      door('S2-d', 35, 59, 35, 62, 'D', '8号病房·污物门'),
    ] },
  { id: 'NURSE', name: '护士站·医护核心', kind: 'nurse', wing: '中央', rect: [44, 31, 84, 59], beds: 0, anchor: [64, 45],
    doors: [
      door('NU-c', 64, 31, 64, 28, 'C', '护士站·敞口吧台'),
      door('NU-d', 64, 59, 64, 62, 'D', '医护核心·服务门'),
    ] },
  { id: 'S3', name: '9号病房', kind: 'ward', wing: '南翼东', rect: [84, 31, 104, 59], beds: 8,
    doors: [
      door('S3-c', 94, 31, 94, 28, 'C', '9号病房·清洁门'),
      door('S3-d', 94, 59, 94, 62, 'D', '9号病房·污物门'),
    ] },
  { id: 'S4', name: '10号病房', kind: 'ward', wing: '南翼东', rect: [104, 31, 128, 59], beds: 6,
    doors: [
      door('S4-c', 116, 31, 116, 28, 'C', '10号病房·清洁门'),
      door('S4-d', 116, 59, 116, 62, 'D', '10号病房·污物门'),
    ] },

  // ---------- 污物通道南侧辅助用房 ----------
  { id: 'SR1', name: '污物间', kind: 'service', rect: [8, 65, 30, 69], beds: 0,
    doors: [door('SR1-d', 19, 65, 19, 62, 'D', '污物间·门')] },
  { id: 'SR2', name: '污洗间', kind: 'service', rect: [30, 65, 52, 69], beds: 0,
    doors: [door('SR2-d', 41, 65, 41, 62, 'D', '污洗间·门')] },
  { id: 'SR3', name: '保洁库房', kind: 'service', rect: [52, 65, 80, 69], beds: 0,
    doors: [door('SR3-d', 66, 65, 66, 62, 'D', '保洁库房·门')] },
  { id: 'SR4', name: '消毒供应', kind: 'service', rect: [80, 65, 104, 69], beds: 0,
    doors: [door('SR4-d', 92, 65, 92, 62, 'D', '消毒供应·门')] },
  { id: 'SR5', name: '医疗废物暂存', kind: 'service', rect: [104, 65, 128, 69], beds: 0,
    doors: [door('SR5-d', 116, 65, 116, 62, 'D', '医废暂存·门')] },
];

export const WARDS = ROOMS.filter((r) => r.kind === 'ward');

// 走廊与交通核的几何（渲染用）
export const CORRIDOR_GEOM = {
  clean: { id: 'C', name: '清洁走廊', y: 28, x0: 4, x1: 132, band: [25, 31], color: '#e7ecf3', edge: '#b6c2d2' },
  dirty: { id: 'D', name: '污物通道', y: 62, x0: 4, x1: 132, band: [59, 65], color: '#ecdcc9', edge: '#c9a984' },
  westCore: { id: 'W', name: '西端交通核', rect: [0, 0, 8, 69], connectorX: 4, cy0: 28, cy1: 62 },
  eastCore: { id: 'E', name: '东端交通核', rect: [128, 0, 136, 69], connectorX: 132, cy0: 28, cy1: 62 },
};

// 固定设施（渲染用）
export const FIXTURES = [
  { type: 'lift-clean', name: '洁净电梯', rect: [1.0, 27.2, 7.0, 32.6], at: [4, 29.9] },
  { type: 'stairs', name: '楼梯', rect: [1.0, 36.5, 7.0, 50.5], at: [4, 43.5] },
  { type: 'lobby', name: '住院入口', rect: [1.0, 6.0, 7.0, 17.0], at: [4, 11.5] },
  { type: 'lift-dirty', name: '污物电梯', rect: [129.0, 59.6, 135.0, 64.6], at: [132, 62.1] },
  { type: 'stairs', name: '楼梯', rect: [129.0, 36.5, 135.0, 50.5], at: [132, 43.5] },
  { type: 'exit-dirty', name: '污物出口', rect: [129.0, 66.0, 135.0, 68.6], at: [132, 67.3] },
  { type: 'counter', name: '护士吧台', rect: [52, 34.4, 76, 36.6], at: [64, 35.5] },
];

// 护士站内部房间分隔（渲染用，不进图）
export const NURSE_PARTITIONS = [
  { x1: 44, y1: 43, x2: 84, y2: 43 },
  { x1: 58, y1: 43, x2: 58, y2: 59 },
  { x1: 70, y1: 43, x2: 70, y2: 59 },
];
export const NURSE_ROOM_LABELS = [
  { text: '治疗室', x: 51, y: 51.5 },
  { text: '处置室', x: 64, y: 51.5 },
  { text: '医生办公室', x: 77, y: 51.5 },
  { text: '护士站', x: 64, y: 40.0, big: true },
];

// ---------- 几何工具 ----------
export function rectCenter(r) {
  return { x: (r.rect[0] + r.rect[2]) / 2, y: (r.rect[1] + r.rect[3]) / 2 };
}
export function pointInRect(x, y, rect, pad = 0) {
  return x >= rect[0] - pad && x <= rect[2] + pad && y >= rect[1] - pad && y <= rect[3] + pad;
}
export function distPointRect(x, y, rect) {
  const dx = Math.max(rect[0] - x, 0, x - rect[2]);
  const dy = Math.max(rect[1] - y, 0, y - rect[3]);
  return Math.hypot(dx, dy);
}
export function distRectRect(a, b) {
  const dx = Math.max(a[0] - b[2], b[0] - a[2], 0);
  const dy = Math.max(a[1] - b[3], b[1] - a[3], 0);
  return Math.hypot(dx, dy);
}
export function hash01(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489917);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// 床位生成：每间病房 2 列，床体长轴沿 y（约 1.15m × 2.2m）
export function generateBeds(room) {
  if (!room.beds) return [];
  const [x0, y0, x1, y1] = room.rect;
  const n = room.beds;
  const cols = 2;
  const rows = Math.ceil(n / cols);
  const cx = (x0 + x1) / 2;
  const dx = Math.min(3.3, (x1 - x0) * 0.17);
  const top = y0 + 3.6;
  const bottom = y1 - 3.6;
  const beds = [];
  for (let i = 0; i < n; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    beds.push({
      id: `${room.id}-B${i + 1}`,
      wardId: room.id,
      x: cx + (col === 0 ? -dx : dx),
      y: rows === 1 ? (y0 + y1) / 2 : top + ((bottom - top) * row) / (rows - 1),
      w: 1.15,
      h: 2.2,
    });
  }
  return beds;
}

// ---------- 走廊-门洞图 ----------
export function edgeKey(a, b) {
  return [a, b].sort().join('~');
}

const LAYER_NAMES = {
  roomC: '房间内至清洁门',
  roomD: '房间内至污物门',
  doorC: '清洁门洞',
  doorD: '污物门洞',
  spineC: '清洁走廊',
  spineD: '污物通道',
  connW: '西端交通核竖向通道',
  connE: '东端交通核竖向通道',
};

function buildGraph() {
  const nodes = new Map(); // id -> {id,x,y,kind,corridor?,label?}
  const adj = new Map(); // id -> Map(otherId -> {w,layer,key})
  const edgeGeom = new Map(); // key -> {a:{x,y},b:{x,y},layer,key}
  const qIds = { C: [], D: [] };

  const addNode = (id, x, y, extra = {}) => {
    if (!nodes.has(id)) nodes.set(id, { id, x, y, ...extra });
    return id;
  };
  const addEdge = (a, b, layer) => {
    const na = nodes.get(a);
    const nb = nodes.get(b);
    const w = Math.hypot(na.x - nb.x, na.y - nb.y);
    const key = edgeKey(a, b);
    if (!adj.has(a)) adj.set(a, new Map());
    if (!adj.has(b)) adj.set(b, new Map());
    const exist = adj.get(a).get(b);
    if (!exist || exist.w > w) {
      adj.get(a).set(b, { w, layer, key });
      adj.get(b).set(a, { w, layer, key });
      edgeGeom.set(key, { a: { x: na.x, y: na.y }, b: { x: nb.x, y: nb.y }, layer, key });
    }
  };

  // 走廊端点（两端交通核内）
  addNode('QCW', CORRIDOR_GEOM.westCore.connectorX, CORRIDOR_GEOM.clean.y,
    { kind: 'q', corridor: 'C', label: '西端交通核' });
  addNode('QCE', CORRIDOR_GEOM.eastCore.connectorX, CORRIDOR_GEOM.clean.y,
    { kind: 'q', corridor: 'C', label: '东端交通核' });
  addNode('QDW', CORRIDOR_GEOM.westCore.connectorX, CORRIDOR_GEOM.dirty.y,
    { kind: 'q', corridor: 'D', label: '污物通道·西端' });
  addNode('QDE', CORRIDOR_GEOM.eastCore.connectorX, CORRIDOR_GEOM.dirty.y,
    { kind: 'q', corridor: 'D', label: '东端污物交通核（污物电梯）' });
  qIds.C.push('QCW', 'QCE');
  qIds.D.push('QDW', 'QDE');

  // 门洞节点 P 与走廊中心线投影节点 Q（P-Q 为门洞到走廊中线的短边）
  for (const room of ROOMS) {
    for (const d of room.doors) {
      const pId = `P_${d.id}`;
      const qId = `Q_${d.corridor}_${d.qx}_${d.qy}`;
      addNode(pId, d.x, d.y, { kind: 'door', label: d.label, roomId: room.id });
      addNode(qId, d.qx, d.qy, {
        kind: 'q', corridor: d.corridor,
        label: d.corridor === 'C' ? '清洁走廊' : '污物通道',
      });
      if (!qIds[d.corridor].includes(qId)) qIds[d.corridor].push(qId);
      addEdge(pId, qId, d.corridor === 'C' ? 'doorC' : 'doorD');
    }
  }

  // 走廊中心线链式连接（按 x 排序）
  for (const corr of ['C', 'D']) {
    const ids = qIds[corr].slice().sort((a, b) => nodes.get(a).x - nodes.get(b).x);
    qIds[corr] = ids;
    const layer = corr === 'C' ? 'spineC' : 'spineD';
    for (let i = 0; i < ids.length - 1; i++) addEdge(ids[i], ids[i + 1], layer);
  }

  // 两端交通核的竖向连通（清洁走廊 ↔ 污物通道）
  addEdge('QCW', 'QDW', 'connW');
  addEdge('QCE', 'QDE', 'connE');

  return { nodes, adj, edgeGeom, qIds };
}

// Dijkstra（支持多源与边层过滤）。图很小，用线性取最小。
export function dijkstra(graph, sources, allowLayer = null) {
  const dist = new Map();
  const prev = new Map();
  const queue = [];
  for (const s of sources) {
    if (!dist.has(s)) {
      dist.set(s, 0);
      queue.push(s);
    }
  }
  const done = new Set();
  while (queue.length) {
    let bi = 0;
    for (let i = 1; i < queue.length; i++) {
      if ((dist.get(queue[i]) ?? Infinity) < (dist.get(queue[bi]) ?? Infinity)) bi = i;
    }
    const u = queue.splice(bi, 1)[0];
    if (done.has(u)) continue;
    done.add(u);
    for (const [v, e] of graph.adj.get(u) || []) {
      if (allowLayer && !allowLayer(e.layer)) continue;
      const nd = dist.get(u) + e.w;
      if (nd < (dist.get(v) ?? Infinity)) {
        dist.set(v, nd);
        prev.set(v, { from: u, layer: e.layer });
        if (!queue.includes(v)) queue.push(v);
      }
    }
  }
  return { dist, prev };
}

// 沿 prev 从 start 向源点回溯，返回 [start, ..., source] 顺序
export function traceToSource(prev, start) {
  const ids = [];
  let cur = start;
  let guard = 0;
  while (cur && guard++ < 300) {
    ids.push(cur);
    const p = prev.get(cur);
    if (!p) break;
    cur = p.from;
  }
  return ids;
}

// 两点间最短路径（start -> target），可按边层过滤
export function shortestPath(graph, start, target, allowLayer = null) {
  const { dist, prev } = dijkstra(graph, [start], allowLayer);
  if (!dist.has(target)) return null;
  const ids = traceToSource(prev, target).reverse();
  return { ids, length: dist.get(target) };
}

// 把一段走廊节点路径（P -> ... -> Q）按边层合并成可读分段
function describeCorridorGroups(graph, ids) {
  const groups = [];
  for (let i = 0; i < ids.length - 1; i++) {
    const a = ids[i];
    const b = ids[i + 1];
    const e = graph.edgeGeom.get(edgeKey(a, b));
    if (!e) continue;
    const name = LAYER_NAMES[e.layer] || e.layer;
    const len = Math.hypot(e.a.x - e.b.x, e.a.y - e.b.y);
    const last = groups[groups.length - 1];
    if (last && last.name === name) last.len += len;
    else groups.push({ name, len });
  }
  return groups;
}

// 构建完整平面模型（单例）
export function buildPlanModel() {
  const graph = buildGraph();
  const allBeds = ROOMS.flatMap(generateBeds);

  // 多源 Dijkstra：到污物通道网络（D 走廊全部中心节点）
  const dirty = dijkstra(graph, graph.qIds.D);
  // 到东端污物电梯主端点（同距排序的次级键）
  const lift = dijkstra(graph, ['QDE']);

  const roomViews = ROOMS.map((room) => {
    const anchor = room.anchor ? { x: room.anchor[0], y: room.anchor[1] } : rectCenter(room);

    // 每扇门分别计算“房间内距离 + 门洞到污物通道的走廊距离”，取最优门
    const accesses = room.doors.map((d) => {
      const pId = `P_${d.id}`;
      const interior = Math.hypot(anchor.x - d.x, anchor.y - d.y);
      const corrIds = traceToSource(dirty.prev, pId); // P -> 最近 D 源
      const corrLen = dirty.dist.get(pId) ?? Infinity;
      const groups = [{ name: `房间内至${d.label}`, len: interior }, ...describeCorridorGroups(graph, corrIds)];
      const points = [{ x: anchor.x, y: anchor.y }, ...corrIds.map((id) => ({ x: graph.nodes.get(id).x, y: graph.nodes.get(id).y }))];
      return {
        door: d,
        pId,
        qId: `Q_${d.corridor}_${d.qx}_${d.qy}`,
        interior,
        corrIds,
        total: interior + corrLen,
        points,
        groups,
        text: groups.map((g) => `${g.name} ${g.len.toFixed(1)}m`).join(' → '),
      };
    });
    const best = accesses.reduce((a, b) => (b.total < a.total ? b : a));

    // 到东端污物电梯的最短（按每扇门取最优）
    const distDirtyLift = Math.min(
      ...room.doors.map((d) => {
        const pId = `P_${d.id}`;
        const interior = Math.hypot(anchor.x - d.x, anchor.y - d.y);
        return interior + (lift.dist.get(pId) ?? Infinity);
      }),
    );

    const cleanDoor = room.doors.find((d) => d.corridor === 'C') || null;
    const dirtyDoor = room.doors.find((d) => d.corridor === 'D') || null;

    return {
      ...room,
      center: anchor,
      bedCount: room.beds,
      beds: allBeds.filter((b) => b.wardId === room.id),
      accesses,
      distDirty: best.total,
      dirtyPoints: best.points,
      dirtyText: best.text,
      dirtyGroups: best.groups,
      distDirtyLift,
      cleanDoor,
      dirtyDoor,
      cleanDoorP: cleanDoor ? `P_${cleanDoor.id}` : null,
      dirtyDoorP: dirtyDoor ? `P_${dirtyDoor.id}` : null,
    };
  });

  const wards = roomViews.filter((r) => r.kind === 'ward');
  const roomById = new Map(ROOMS.map((r) => [r.id, r]));
  const roomViewById = new Map(roomViews.map((r) => [r.id, r]));
  const wardById = new Map(wards.map((w) => [w.id, w]));

  return {
    size: PLAN_SIZE,
    rooms: ROOMS,
    roomViews,
    wards,
    roomById,
    roomViewById,
    wardById,
    beds: allBeds,
    graph,
    endpoints: {
      cleanLift: 'QCW',
      dirtyLift: 'QDE',
      nurse: 'Q_C_64_28',
    },
  };
}

export const plan = buildPlanModel();
export const TOTAL_BEDS = plan.beds.length; // 60
