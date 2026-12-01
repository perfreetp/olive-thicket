/* 水果分选滚道 —— 启动与主循环 */
(function () {
  'use strict';
  var CFG = window.SORT_CONFIG;
  var Sim = window.SortSim;
  var SortView = window.SortView;
  var SortUI = window.SortUI;

  var wrap = document.getElementById('stage-wrap');
  var state = Sim.createState();
  Sim.reset(state);

  var selectedId = -1;

  var view = SortView.create(wrap, state, {
    onSelect: function (id) {
      selectedId = id;
      view.setSelected(id);
    }
  });

  var ui = SortUI.create(state, {
    onReset: function () {
      Sim.reset(state);
      view.clearFruits();
      selectedId = -1;
      view.setSelected(-1);
    },
    onAdd: function () {
      Sim.spawnNext(state);
    },
    onTogglePause: function () { /* 按钮状态由 UI 自身处理 */ }
  });

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (state.running) Sim.step(state, dt);
    view.sync(state, dt);
    ui.sync(state, selectedId);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // 暴露少量调试句柄，便于控制台/自动化检查
  window.SortLine = { state: state, view: view, ui: ui, CFG: CFG, Sim: Sim };
})();
