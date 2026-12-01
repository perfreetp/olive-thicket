/* 水果分选滚道 —— 侧栏 UI：图例 / 计数 / 速度滑块 / 按钮 / 果子档案 */
(function (root) {
  'use strict';
  var CFG = root.SORT_CONFIG;
  var Sim = root.SortSim;

  function $(id) { return document.getElementById(id); }

  function createUI(state, handlers) {
    handlers = handlers || {};

    /* 三档图例 */
    $('tier-list').innerHTML = CFG.TIER_ORDER.map(function (k) {
      var t = CFG.TIERS[k];
      var mul = CFG.TIER_SPEED_MUL[k];
      return '<li class="tier-item">'
        + '<span class="tier-dot" style="background:radial-gradient(circle at 32% 28%,'
        + t.fruit.light + ' 0%,' + t.fruit.base + ' 55%,' + t.fruit.dark + ' 100%)"></span>'
        + '<div class="tier-main"><div class="tier-name">' + t.name + ' · 横径 φ' + t.mm + ' mm</div>'
        + '<div class="tier-meta">画面直径 ' + t.d + ' px · 单果重 ≈ ' + t.weight + ' g</div></div>'
        + '<div class="tier-speed">滚速系数<b>×' + mul.toFixed(2) + '</b></div></li>';
    }).join('');

    /* 料口计数行 */
    $('count-list').innerHTML = CFG.PORTS.map(function (p, i) {
      var t = CFG.TIERS[p.tier];
      return '<div class="count-row" id="count-row-' + i + '" style="--accent:' + t.accent + '">'
        + '<span class="count-chip"></span>'
        + '<div class="count-name"><b>' + p.name + ' · ' + t.name + '</b>'
        + '<span>分级间隙 ' + p.slotW + ' px · 对应 φ' + t.mm + ' mm</span></div>'
        + '<span class="count-num" id="count-num-' + i + '">0</span></div>';
    }).join('');

    /* 速度滑块 */
    var speed = $('speed');
    var speedVal = $('speed-val');
    var speedTag = $('speed-tag');
    speed.value = String(state.speedSlider);

    function readout() {
      speedVal.textContent = String(Math.round(state.speedBase));
      if (state.speedBase < 70) {
        speedTag.textContent = '低速';
        speedTag.className = 'tag-low';
      } else if (state.speedBase < 160) {
        speedTag.textContent = '中速';
        speedTag.className = 'tag-mid';
      } else {
        speedTag.textContent = '高速';
        speedTag.className = 'tag-high';
      }
    }
    speed.addEventListener('input', function () {
      Sim.setSpeedSlider(state, Number(speed.value));
      readout();
      if (handlers.onSpeed) handlers.onSpeed(state.speedSlider);
    });
    readout();

    /* 暂停 / 重置 / 加果 */
    var btnPause = $('btn-pause');
    var btnReset = $('btn-reset');
    var btnAdd = $('btn-add');

    function syncPause() {
      btnPause.textContent = state.running ? '暂停' : '继续';
      btnPause.classList.toggle('paused-state', !state.running);
      $('status-pill').classList.toggle('paused', !state.running);
      $('status-text').textContent = state.running ? '运行中' : '已暂停';
    }
    btnPause.addEventListener('click', function () {
      state.running = !state.running;
      syncPause();
      if (handlers.onTogglePause) handlers.onTogglePause(state.running);
    });
    btnReset.addEventListener('click', function () {
      if (handlers.onReset) handlers.onReset();
    });
    btnAdd.addEventListener('click', function () {
      if (handlers.onAdd) handlers.onAdd();
    });
    syncPause();

    var lastCounts = [0, 0, 0];
    var flashTimers = [null, null, null];
    var lastSelected = -1;

    function findFruit(id) {
      for (var i = 0; i < state.fruits.length; i++) {
        if (state.fruits[i].id === id) return state.fruits[i];
      }
      return null;
    }

    function stateText(f) {
      if (f.state === 'roll') return '沿滚道滚动中';
      if (f.state === 'drop') return '正越过间隙下落';
      if (f.state === 'settle') return '溜槽入箱中';
      return '已就位于料箱';
    }

    function sync(stateRef, selectedId) {
      // 计数（HTML 侧实时更新 + 行闪烁）
      var total = 0;
      for (var i = 0; i < 3; i++) {
        var n = stateRef.counts[i];
        total += n;
        var numEl = $('count-num-' + i);
        if (numEl && numEl.textContent !== String(n)) numEl.textContent = String(n);
        var row = $('count-row-' + i);
        if (n > lastCounts[i] && row) {
          row.classList.add('flash');
          if (flashTimers[i]) clearTimeout(flashTimers[i]);
          flashTimers[i] = setTimeout((function (r) {
            return function () { r.classList.remove('flash'); };
          })(row), 380);
        }
        lastCounts[i] = n;
      }
      $('count-total').textContent = String(total);

      // 果子档案
      var empty = $('inspect-empty');
      var detail = $('inspect-detail');
      var f = selectedId > 0 ? findFruit(selectedId) : null;
      var justSelected = (selectedId !== lastSelected);
      if (justSelected) lastSelected = selectedId;
      if (!f) {
        empty.hidden = false;
        detail.hidden = true;
        return;
      }
      empty.hidden = true;
      detail.hidden = false;
      var t = CFG.TIERS[f.tier];
      var badge = $('in-badge');
      badge.style.background = 'radial-gradient(circle at 32% 28%,'
        + t.fruit.light + ' 0%,' + t.fruit.base + ' 55%,' + t.fruit.dark + ' 100%)';
      badge.style.borderColor = t.accent + 'aa';
      $('in-id').textContent = '果子 #' + f.id;
      $('in-tier').textContent = t.name + '档 · 横径 φ' + f.mm + ' mm';
      $('in-mm').textContent = f.mm + ' mm';
      $('in-px').textContent = f.d + ' px';
      $('in-weight').textContent = '≈ ' + f.weight + ' g';
      $('in-state').textContent = stateText(f);
      var portEl = $('in-port');
      portEl.textContent = Sim.locationText(stateRef, f);
      portEl.style.color = f.port >= 0 ? CFG.PORTS[f.port] && CFG.TIERS[CFG.PORTS[f.port].tier].accent : '#cdd9f5';

      // 首次选中（或切换果子）后，把侧栏滚动到底部，让整张档案卡完整可见
      if (justSelected) {
        try {
          var side = document.querySelector('.side');
          if (side) side.scrollTop = side.scrollHeight;
        } catch (e) {}
      }
    }

    return { sync: sync, syncPause: syncPause, readout: readout };
  }

  root.SortUI = { create: createUI };
})(typeof window !== 'undefined' ? window : globalThis);
