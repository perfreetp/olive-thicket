// =============================================================
// HTML 面板：控件绑定 + 动态数据渲染（不直接碰 Pixi）
// =============================================================
import { plan, LEVELS, ZONE_STYLE, ROUTE_FAMILIES } from './plan.js';
import { PRESETS, NEAR_RADIUS } from './model.js';

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function mountUI({ state, actions }) {
  const slider = $('iso-slider');
  const isoValue = $('iso-value');
  const isoExpansion = $('iso-expansion');
  const rankList = $('rank-list');
  const presetGrid = $('preset-grid');
  const levelRows = $('level-rows');
  const statIsoBeds = $('stat-iso-beds');
  const statNear = $('stat-near');
  const statIsoWards = $('stat-iso-wards');
  const splitToggle = $('split-toggle');
  const splitDesc = $('split-desc');
  const routeLegend = $('route-legend');
  const compareTable = $('compare-table');
  const zoneLegend = $('zone-legend');
  const infoCard = $('info-card');
  const tooltip = $('tooltip');
  const modePill = $('mode-pill');
  const stageCard = $('stage-card');

  // ---------- 静态图例 ----------
  zoneLegend.innerHTML = `
    <div class="zl-item"><span class="zl-swatch" style="background:${ZONE_STYLE.isolation.color}"></span>${ZONE_STYLE.isolation.name}（滑块划定）</div>
    <div class="zl-item"><span class="zl-swatch" style="background:${ZONE_STYLE.buffer.color}"></span>${ZONE_STYLE.buffer.name}（邻近调级）</div>
    <div class="zl-item"><span class="zl-swatch" style="background:${ZONE_STYLE.clean.color}"></span>${ZONE_STYLE.clean.name}</div>
    <div class="zl-item"><span class="zl-swatch bed-ring"></span>隔离床位脉冲环</div>
    <div class="zl-item"><span class="zl-swatch path-swatch"></span>选中病房→污物通道路径</div>
  `;

  routeLegend.innerHTML = Object.values(ROUTE_FAMILIES)
    .map(
      (f) => `
    <li class="rl-item" data-family="${f.id}">
      <span class="rl-line" style="--c:${f.color}"></span>
      <span class="rl-text"><b>${f.name}</b><small>${f.desc}</small></span>
    </li>`,
    )
    .join('');

  // ---------- 配比卡片 ----------
  function presetCard(p) {
    const segOrder = ['sp', 'l1', 'l2', 'l3'];
    const colorOf = { sp: LEVELS[3].color, l1: LEVELS[2].color, l2: LEVELS[1].color, l3: LEVELS[0].color };
    const bar = segOrder
      .map((k) => `<i style="width:${(p.ratios[k] * 100).toFixed(0)}%;background:${colorOf[k]}" title="${k}"></i>`)
      .join('');
    return `
      <button class="preset ${state.preset === p.id ? 'active' : ''}" data-preset="${p.id}" type="button">
        <span class="preset-name">${p.name}</span>
        <span class="pbar">${bar}</span>
        <span class="preset-desc">${p.desc}</span>
      </button>`;
  }
  presetGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset]');
    if (btn) actions.preset(btn.dataset.preset);
  });

  // ---------- 控件事件 ----------
  slider.addEventListener('input', () => actions.iso(Number(slider.value)));
  splitToggle.addEventListener('change', () => actions.split(splitToggle.checked));
  $('btn-reset').addEventListener('click', () => actions.reset());
  $('btn-fit').addEventListener('click', () => actions.fit());
  $('btn-zoom-in').addEventListener('click', () => actions.zoomIn());
  $('btn-zoom-out').addEventListener('click', () => actions.zoomOut());
  rankList.addEventListener('click', (e) => {
    const row = e.target.closest('[data-room]');
    if (row) actions.selectRoom(row.dataset.room);
  });
  infoCard.addEventListener('click', (e) => {
    if (e.target.closest('[data-close-info]')) actions.selectRoom(null);
  });
  compareTable.addEventListener('click', (e) => {
    const col = e.target.closest('[data-preset-col]');
    if (col) actions.preset(col.dataset.presetCol);
  });

  // ---------- 悬停提示 ----------
  function hover(roomId, clientX, clientY) {
    if (!roomId) {
      tooltip.hidden = true;
      return;
    }
    const r = plan.roomViewById.get(roomId);
    if (!r) {
      tooltip.hidden = true;
      return;
    }
    const meta =
      r.kind === 'ward'
        ? `${r.bedCount} 床 · 距污物通道 ${r.distDirty.toFixed(0)} m`
        : r.kind === 'nurse'
          ? '护理动线终点'
          : '污物侧辅助用房';
    tooltip.innerHTML = `<b>${esc(r.name)}</b><small>${meta} · 点击查看</small>`;
    tooltip.hidden = false;
    const card = stageCard.getBoundingClientRect();
    let x = clientX - card.left + 16;
    let y = clientY - card.top + 16;
    const tw = tooltip.offsetWidth || 180;
    const th = tooltip.offsetHeight || 40;
    if (x + tw > card.width - 10) x = clientX - card.left - tw - 12;
    if (y + th > card.height - 10) y = clientY - card.top - th - 12;
    tooltip.style.left = `${Math.max(8, x)}px`;
    tooltip.style.top = `${Math.max(8, y)}px`;
  }

  // ---------- 详情卡 ----------
  function renderInfo(d) {
    const id = state.selectedId;
    if (!id) {
      infoCard.classList.add('is-empty');
      infoCard.innerHTML = `
        <div class="ic-empty">
          <div class="ic-empty-ico">⌖</div>
          <div>
            <p><b>点击平面图中的任一病房</b></p>
            <p class="muted">查看至污物通道的路径长度、所在分区与护理级别构成；也可点击右侧“隔离扩张序列”定位。</p>
          </div>
        </div>`;
      return;
    }
    infoCard.classList.remove('is-empty');
    const w = d.wardViewById.get(id) || plan.roomViewById.get(id);
    if (!w) return;
    const zoneId = d.zoneById.get(id);
    const zone = ZONE_STYLE[zoneId] || { name: '辅助用房', color: '#8a6d3b' };
    const kindTag = w.kind === 'ward' ? '病房' : w.kind === 'nurse' ? '医护核心' : '辅助用房';
    const rankIdx = d.order.findIndex((x) => x.id === id);

    let body = '';
    if (w.kind === 'ward') {
      const maxCount = Math.max(1, w.bedCount);
      const levelRowsHtml = LEVELS.slice()
        .reverse()
        .map((lv) => {
          const c = w.counts ? w.counts[lv.rank] : w.beds?.filter((b) => b.rank === lv.rank).length || 0;
          return `
            <div class="ic-lv">
              <span class="dot" style="background:${lv.color}"></span>
              <span class="ic-lv-name">${lv.name}</span>
              <span class="ic-lv-bar"><i style="width:${(c / maxCount) * 100}%;background:${lv.color}"></i></span>
              <b>${c}</b>
            </div>`;
        })
        .join('');
      const special = w.beds ? w.beds.filter((b) => b.iso && b.rank === 3).length : 0;
      const note = w.zone === 'isolation'
        ? `<div class="ic-note iso">该病房已划入<b>隔离区</b>：${w.isoBeds} 张床按隔离护理（不低于一级${special ? `，其中 ${special} 张上调特级` : ''}），床体带脉冲环。</div>`
        : w.zone === 'buffer'
          ? `<div class="ic-note buf">邻近隔离区：${w.nearBeds} 张邻近床位护理级别上调一级（琥珀细环）。</div>`
          : `<div class="ic-note">当前未受隔离扩张波及，床位维持配比基础级别。</div>`;

      const routeLines = d.routes
        .filter((r) => r.wardId === id)
        .map((r) => `<li><span style="--c:${d.familyMeta[r.family].color}" class="rl-dot"></span>${d.familyMeta[r.family].name} <b>${r.length.toFixed(0)} m</b></li>`)
        .join('');

      body = `
        <div class="ic-metrics">
          <div class="ic-metric main">
            <span class="ic-m-label">至污物通道最短路径</span>
            <span class="ic-m-value">${w.distDirty.toFixed(1)}<em>m</em></span>
          </div>
          <div class="ic-metric">
            <span class="ic-m-label">距离排名</span>
            <span class="ic-m-value small">第 ${rankIdx + 1} / ${d.order.length}</span>
          </div>
          <div class="ic-metric">
            <span class="ic-m-label">床位数</span>
            <span class="ic-m-value small">${w.bedCount}</span>
          </div>
        </div>
        <div class="ic-path"><span class="ic-path-tag">实算路径</span>${esc(w.dirtyText)}</div>
        <div class="ic-levels">${levelRowsHtml}</div>
        ${note}
        <ul class="ic-routes">${routeLines}</ul>`;
    } else if (w.kind === 'nurse') {
      body = `
        <div class="ic-metrics">
          <div class="ic-metric main">
            <span class="ic-m-label">护士站至污物通道</span>
            <span class="ic-m-value">${w.distDirty.toFixed(1)}<em>m</em></span>
          </div>
        </div>
        <div class="ic-path"><span class="ic-path-tag">实算路径</span>${esc(w.dirtyText)}</div>
        <div class="ic-note">护士站是全部病房<b>护理动线</b>的终点（清洁走廊 x=64 敞口吧台），内设治疗室、处置室与医生办公室；其服务门连通污物通道。</div>`;
    } else {
      body = `
        <div class="ic-metrics">
          <div class="ic-metric main">
            <span class="ic-m-label">至污物通道</span>
            <span class="ic-m-value">${w.distDirty.toFixed(1)}<em>m</em></span>
          </div>
        </div>
        <div class="ic-path"><span class="ic-path-tag">实算路径</span>${esc(w.dirtyText)}</div>
        <div class="ic-note">${esc(w.name)}为污物通道南侧辅助用房，承担污物 / 污洗 / 暂存功能，是污移动线的节点。</div>`;
    }

    infoCard.innerHTML = `
      <div class="ic-head">
        <div class="ic-title">
          <h3>${esc(w.name)}</h3>
          <span class="ic-kind">${kindTag} · ${esc(w.wing || '')}</span>
        </div>
        <span class="ic-zone-badge" style="--zc:${zone.color}">${zone.name}</span>
        <button class="ic-close" data-close-info type="button" aria-label="关闭">×</button>
      </div>
      ${body}`;
  }

  // ---------- 主渲染 ----------
  function render(d) {
    // 控件同步
    slider.value = String(state.isoBeds);
    slider.style.setProperty('--fill', `${(state.isoBeds / 60) * 100}%`);
    isoValue.textContent = `${state.isoBeds} 床`;
    splitToggle.checked = state.splitFlow;
    modePill.classList.toggle('on', state.splitFlow);
    modePill.innerHTML = `<i></i>洁污分流 ${state.splitFlow ? '开' : '关'}`;

    // 配比卡（重建以同步 active）
    presetGrid.innerHTML = Object.values(PRESETS).map(presetCard).join('');

    // 扩张说明
    isoExpansion.innerHTML =
      `按各病房到污物通道的最短路径距离排序、累计床位覆盖目标：当前划入 <b>${d.totals.isoWards}</b> 个病房、<b>${d.totals.isoBeds}</b> 床` +
      (d.totals.isoBeds < state.isoBeds ? `（覆盖目标 ${state.isoBeds} 床，入选病房合计略多）` : `（目标 ${state.isoBeds} 床）`) +
      `；缓冲 ${d.totals.zoneWards.buffer} 间、清洁 ${d.totals.zoneWards.clean} 间。邻近判定半径 ${NEAR_RADIUS} m。`;

    // 扩张序列
    rankList.innerHTML = d.order
      .map((w, i) => {
        const v = d.wardViewById.get(w.id);
        const z = ZONE_STYLE[v.zone];
        return `
        <button class="rank-row ${v.zone} ${state.selectedId === w.id ? 'selected' : ''}" data-room="${w.id}" type="button">
          <span class="rank-no">${i + 1}</span>
          <span class="rank-main">
            <b>${esc(w.name)}</b>
            <small>${esc(w.wing)} · ${w.bedCount}床 · 距污 ${w.distDirty.toFixed(0)}m</small>
          </span>
          <span class="rank-zone" style="--zc:${z.color}">${z.name}</span>
        </button>`;
      })
      .join('');

    // 护理级别分布（当前配比 + 调整后）
    const total = d.totals.beds;
    levelRows.innerHTML = LEVELS.slice()
      .reverse()
      .map((lv) => {
        const c = d.totals.counts[lv.rank];
        return `
        <div class="lv-row">
          <span class="dot" style="background:${lv.color}"></span>
          <span class="lv-name">${lv.name}</span>
          <span class="lv-track"><i style="width:${(c / total) * 100}%;background:${lv.color}"></i></span>
          <b>${c}</b><em>${((c / total) * 100).toFixed(0)}%</em>
        </div>`;
      })
      .join('');

    statIsoBeds.textContent = d.totals.isoBeds;
    statNear.textContent = d.totals.nearBeds;
    statIsoWards.textContent = d.totals.isoWards;

    // 分流说明 + 图例高亮
    splitDesc.textContent = state.splitFlow
      ? '分流开启：洁净/患者转运走清洁走廊 → 西端洁净电梯；污物与隔离转运走污物通道 → 东端污物电梯，北翼病房经两端交通核转换。'
      : '分流关闭（洁污混流）：所有转运统一汇入清洁走廊 → 西端电梯，污物通道不承担转运，清洁走廊动线负载显著升高。';
    routeLegend.querySelectorAll('.rl-item').forEach((li) => {
      const fam = li.dataset.family;
      const active = state.splitFlow ? fam === 'care' || fam === 'clean' || fam === 'dirty' : fam === 'care' || fam === 'mixed';
      li.classList.toggle('dim', !active);
    });

    // A/B 对比表
    const cmpRow = (rank) => {
      const lv = LEVELS[rank];
      const a = d.compare.A.counts[rank];
      const b = d.compare.B.counts[rank];
      return `
        <tr>
          <td><span class="dot" style="background:${lv.color}"></span>${lv.name}</td>
          <td><span class="cmp-num">${a}</span><span class="cmp-mini"><i style="width:${(a / total) * 100}%;background:${lv.color}"></i></span></td>
          <td><span class="cmp-num">${b}</span><span class="cmp-mini"><i style="width:${(b / total) * 100}%;background:${lv.color}"></i></span></td>
        </tr>`;
    };
    compareTable.innerHTML = `
      <table class="cmp-table">
        <thead><tr>
          <th>护理级别</th>
          <th><button type="button" class="cmp-col ${state.preset === 'A' ? 'active' : ''}" data-preset-col="A">A 常规</button></th>
          <th><button type="button" class="cmp-col ${state.preset === 'B' ? 'active' : ''}" data-preset-col="B">B 重症</button></th>
        </tr></thead>
        <tbody>${[3, 2, 1, 0].map(cmpRow).join('')}</tbody>
        <tfoot><tr>
          <td>动线权重合计</td>
          <td><b>${d.compare.A.weight}</b></td>
          <td><b>${d.compare.B.weight}</b></td>
        </tr></tfoot>
      </table>`;

    renderInfo(d);
  }

  return { render, hover };
}
