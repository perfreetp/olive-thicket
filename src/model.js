// =============================================================
// 推演状态 -> 派生数据：隔离区划定、护理级别调整、分区、动线与负载、A/B 对比
// =============================================================
import {
  plan,
  hash01,
  distPointRect,
  distRectRect,
  shortestPath,
  edgeKey,
  ROUTE_FAMILIES,
} from './plan.js';

export const PRESETS = {
  A: {
    id: 'A',
    name: '常规配比',
    fullName: '常规护理级别配比',
    desc: '二、三级护理为主，适合普通病区',
    ratios: { sp: 0.06, l1: 0.22, l2: 0.42, l3: 0.30 },
  },
  B: {
    id: 'B',
    name: '重症强化',
    fullName: '重症强化护理配比',
    desc: '提高特级 / 一级护理占比',
    ratios: { sp: 0.18, l1: 0.38, l2: 0.28, l3: 0.16 },
  },
};

export const DEFAULT_STATE = {
  isoBeds: 10, // 隔离床数量滑块目标值（0..60）
  preset: 'A', // 护理级别配比
  splitFlow: true, // 洁污分流开关
  selectedId: null,
};

// 邻近床位判定半径（米，到隔离病房矩形的距离）
export const NEAR_RADIUS = 10.5;
// 缓冲分区判定：病房矩形到隔离病房矩形的间距
const BUFFER_RECT_GAP = 8;
// 隔离病房内约 35% 床位上调为特级
const ISO_SPECIAL_RATIO = 0.35;

function baseRankForBed(bedId, presetId) {
  const r = hash01(bedId);
  const R = PRESETS[presetId].ratios;
  if (r < R.sp) return 3;
  if (r < R.sp + R.l1) return 2;
  if (r < R.sp + R.l1 + R.l2) return 1;
  return 0;
}

function rankCounts(ranks) {
  const c = [0, 0, 0, 0];
  for (const r of ranks) c[r]++;
  return c;
}

const FILTER_C = (l) => l === 'doorC' || l === 'spineC';
const FILTER_D_DIRECT = (l) => l === 'doorD' || l === 'spineD';
const FILTER_D_VIA_ENDS = (l) => ['doorC', 'spineC', 'connW', 'connE', 'spineD'].includes(l);

function polylineLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return len;
}

export function computeDerived(state) {
  const G = plan.graph;

  // ---- 1) 病房按“到污物通道”距离排序，累计床位划定隔离区 ----
  const order = [...plan.wards].sort(
    (a, b) => a.distDirty - b.distDirty || a.distDirtyLift - b.distDirtyLift || a.id.localeCompare(b.id),
  );
  const isoIds = new Set();
  const expansion = [];
  let accBeds = 0;
  for (const w of order) {
    if (accBeds >= state.isoBeds) break;
    isoIds.add(w.id);
    accBeds += w.bedCount;
    expansion.push({
      id: w.id,
      name: w.name,
      beds: w.bedCount,
      cumulative: accBeds,
      distDirty: w.distDirty,
    });
  }
  const isoRects = plan.wards.filter((w) => isoIds.has(w.id)).map((w) => w.rect);

  // ---- 2) 床位护理级别：配比基底 + 隔离/邻近联动调整 ----
  const beds = plan.beds.map((b) => {
    const baseRank = baseRankForBed(b.id, state.preset);
    const iso = isoIds.has(b.wardId);
    let near = false;
    if (!iso) near = isoRects.some((r) => distPointRect(b.x, b.y, r) <= NEAR_RADIUS);
    let rank = baseRank;
    if (iso) {
      // 隔离床：不低于一级；其中一部分按隔离强度上调特级
      rank = Math.max(baseRank, 2);
      if (hash01(`${b.id}#iso`) < ISO_SPECIAL_RATIO) rank = 3;
    } else if (near) {
      // 邻近床位：护理级别上调一级
      rank = Math.min(3, baseRank + 1);
    }
    return { ...b, baseRank, rank, iso, near };
  });
  const bedsByWard = new Map();
  for (const b of beds) {
    if (!bedsByWard.has(b.wardId)) bedsByWard.set(b.wardId, []);
    bedsByWard.get(b.wardId).push(b);
  }

  // ---- 3) 病房视图：分区 / 级别构成 / 动线权重 ----
  const wardViews = plan.wards.map((w) => {
    const wb = bedsByWard.get(w.id) || [];
    const counts = [0, 0, 0, 0];
    let isoBeds = 0;
    let nearBeds = 0;
    let flowWeight = 0;
    for (const b of wb) {
      counts[b.rank]++;
      if (b.iso) isoBeds++;
      if (b.near) nearBeds++;
      flowWeight += 1 + b.rank; // 护理级别越高，动线频次权重越大
    }
    const iso = isoIds.has(w.id);
    const rectNearIso = !iso && isoRects.some((r) => distRectRect(w.rect, r) <= BUFFER_RECT_GAP);
    const zone = iso ? 'isolation' : nearBeds > 0 || rectNearIso ? 'buffer' : 'clean';
    return { ...w, beds: wb, counts, isoBeds, nearBeds, flowWeight, zone };
  });
  const wardViewById = new Map(wardViews.map((w) => [w.id, w]));

  // 非病房房间的分区（护士站 / 辅助用房）
  const zoneById = new Map(wardViews.map((w) => [w.id, w.zone]));
  for (const r of plan.roomViews) {
    if (zoneById.has(r.id)) continue;
    if (r.kind === 'nurse') {
      zoneById.set(r.id, isoRects.some((rect) => distRectRect(r.rect, rect) <= BUFFER_RECT_GAP) ? 'buffer' : 'clean');
    } else {
      zoneById.set(r.id, 'service');
    }
  }

  // ---- 4) 转运/护理路线与走廊段负载（洁污分流开关改变通道选择） ----
  const routes = [];
  const loads = { care: new Map(), clean: new Map(), dirty: new Map(), mixed: new Map() };

  const addRoute = (family, w, path, weight) => {
    if (!path) return;
    const points = [{ x: w.center.x, y: w.center.y }, ...path.ids.map((id) => ({ x: G.nodes.get(id).x, y: G.nodes.get(id).y }))];
    routes.push({
      key: `${family}-${w.id}`,
      family,
      wardId: w.id,
      points,
      length: polylineLength(points),
      weight,
    });
    for (let i = 0; i < path.ids.length - 1; i++) {
      const k = edgeKey(path.ids[i], path.ids[i + 1]);
      loads[family].set(k, (loads[family].get(k) || 0) + weight);
    }
  };

  for (const w of wardViews) {
    const weight = w.flowWeight;
    // 护理动线：所有床位 -> 护士站（始终走清洁走廊）
    addRoute('care', w, shortestPath(G, w.cleanDoorP, plan.endpoints.nurse, FILTER_C), weight);

    if (state.splitFlow) {
      // 洁污分流开：洁净转运走清洁走廊 -> 西端洁净电梯
      addRoute('clean', w, shortestPath(G, w.cleanDoorP, plan.endpoints.cleanLift, FILTER_C), weight);
      // 污移动线：南翼/护士核心走各自污物门直接上污物通道；北翼经清洁门后由最近端交通核转入污物通道 -> 东端污物电梯
      if (w.dirtyDoorP) {
        addRoute('dirty', w, shortestPath(G, w.dirtyDoorP, plan.endpoints.dirtyLift, FILTER_D_DIRECT), weight);
      } else {
        addRoute('dirty', w, shortestPath(G, w.cleanDoorP, plan.endpoints.dirtyLift, FILTER_D_VIA_ENDS), weight);
      }
    } else {
      // 洁污分流关（混流）：所有转运需求并入清洁走廊 -> 西端电梯，污物通道不承担转运
      addRoute('mixed', w, shortestPath(G, w.cleanDoorP, plan.endpoints.cleanLift, FILTER_C), weight);
    }
  }

  // ---- 5) 双配比同滑块对比（分区几何相同，仅级别重排/权重不同） ----
  const compare = {};
  for (const pk of ['A', 'B']) {
    const ranks = plan.beds.map((b) => {
      const base = baseRankForBed(b.id, pk);
      const iso = isoIds.has(b.wardId);
      let near = false;
      if (!iso) near = isoRects.some((r) => distPointRect(b.x, b.y, r) <= NEAR_RADIUS);
      let rank = base;
      if (iso) {
        rank = Math.max(base, 2);
        if (hash01(`${b.id}#iso`) < ISO_SPECIAL_RATIO) rank = 3;
      } else if (near) {
        rank = Math.min(3, base + 1);
      }
      return rank;
    });
    const counts = rankCounts(ranks);
    compare[pk] = { counts, weight: ranks.reduce((s, r) => s + 1 + r, 0) };
  }

  const totals = {
    beds: beds.length,
    isoWards: isoIds.size,
    isoBeds: beds.filter((b) => b.iso).length,
    nearBeds: beds.filter((b) => b.near).length,
    counts: rankCounts(beds.map((b) => b.rank)),
    baseCounts: rankCounts(beds.map((b) => b.baseRank)),
    zoneWards: {
      isolation: wardViews.filter((w) => w.zone === 'isolation').length,
      buffer: wardViews.filter((w) => w.zone === 'buffer').length,
      clean: wardViews.filter((w) => w.zone === 'clean').length,
    },
    routeLoadTotal: Object.values(loads).reduce((s, m) => s + [...m.values()].reduce((a, b) => a + b, 0), 0),
  };

  return {
    state,
    preset: PRESETS[state.preset],
    order,
    expansion,
    isoIds,
    isoBedsTarget: state.isoBeds,
    beds,
    wardViews,
    wardViewById,
    zoneById,
    routes,
    loads,
    compare,
    totals,
    familyMeta: ROUTE_FAMILIES,
  };
}
