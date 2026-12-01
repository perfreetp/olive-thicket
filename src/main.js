// =============================================================
// 入口：状态 -> 派生模型 -> Pixi 场景 + 面板
// =============================================================
import { createScene } from './scene.js';
import { mountUI } from './ui.js';
import { computeDerived, DEFAULT_STATE } from './model.js';
import { plan } from './plan.js';

async function main() {
  const state = { ...DEFAULT_STATE };
  const mountEl = document.getElementById('pixi-mount');

  let ui = null;
  let scene = null;

  function refresh() {
    const derived = computeDerived(state);
    if (scene) scene.update(derived, state);
    if (ui) ui.render(derived, state);
    return derived;
  }

  function selectRoom(id, focus = false) {
    state.selectedId = id;
    refresh();
    if (id && focus && scene) {
      const w = plan.roomViewById.get(id);
      if (w && w.center) scene.focusAt(w.center.x, w.center.y);
    }
  }

  scene = await createScene(mountEl, {
    onPick: (id) => selectRoom(id),
    onHover: (id, x, y) => ui && ui.hover(id, x, y),
  });

  ui = mountUI({
    state,
    actions: {
      iso: (n) => { state.isoBeds = n; refresh(); },
      preset: (p) => { state.preset = p; refresh(); },
      split: (v) => { state.splitFlow = v; refresh(); },
      reset: () => {
        Object.assign(state, DEFAULT_STATE);
        refresh();
        scene.fit();
      },
      fit: () => scene.fit(),
      zoomIn: () => scene.zoomBy(1.25),
      zoomOut: () => scene.zoomBy(1 / 1.25),
      selectRoom: (id) => selectRoom(id, true),
    },
  });

  refresh();

  // 自动化验证 / 调试钩子
  window.__wardDemo = {
    state,
    refresh,
    select: (id) => selectRoom(id, false),
    focusSelect: (id) => selectRoom(id, true),
    setIso: (n) => { state.isoBeds = n; return refresh(); },
    setPreset: (p) => { state.preset = p; return refresh(); },
    setSplit: (v) => { state.splitFlow = v; return refresh(); },
    fit: () => scene.fit(),
    scene,
    plan,
    compute: () => computeDerived(state),
  };
  console.info('[ward-demo] ready', { beds: plan.beds.length, rooms: plan.rooms.length });
}

main().catch((err) => {
  console.error('[ward-demo] init failed', err);
  const mountEl = document.getElementById('pixi-mount');
  if (mountEl) {
    mountEl.innerHTML =
      '<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#b91c1c;font:15px/1.6 system-ui;padding:24px;text-align:center">场景初始化失败：' +
      (err && err.message ? err.message : String(err)) +
      '</div>';
  }
});
