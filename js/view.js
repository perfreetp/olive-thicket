/* 水果分选滚道 —— PixiJS 渲染层：场景搭建、果子视图同步、点选、特效 */
(function (root) {
  'use strict';
  var CFG = root.SORT_CONFIG;
  var PIXI = root.PIXI;
  var W = CFG.W, H = CFG.H, TR = CFG.TRACK;
  var FONT = '"Microsoft YaHei","PingFang SC","Segoe UI",system-ui,sans-serif';

  /* ---------- 程序化果子贴图（径向渐变 + 果柄 + 叶 + 高光） ---------- */
  var fruitTextures = {};
  function getFruitTexture(tierKey) {
    if (fruitTextures[tierKey]) return fruitTextures[tierKey];
    var t = CFG.TIERS[tierKey];
    var S = 256, c = document.createElement('canvas');
    c.width = c.height = S;
    var ctx = c.getContext('2d');
    var cx = 128, cy = 130, R = 112;

    var g = ctx.createRadialGradient(cx - 44, cy - 50, 14, cx, cy, R + 12);
    g.addColorStop(0, t.fruit.light);
    g.addColorStop(0.42, t.fruit.base);
    g.addColorStop(1, t.fruit.dark);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    // 底部环境阴影
    var g2 = ctx.createRadialGradient(cx, cy + R * 0.55, 10, cx, cy + R * 0.55, R);
    g2.addColorStop(0, 'rgba(0,0,0,0.22)');
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    // 高光
    var hg = ctx.createRadialGradient(cx - 46, cy - 54, 4, cx - 46, cy - 54, 56);
    hg.addColorStop(0, 'rgba(255,255,255,0.85)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.ellipse(cx - 44, cy - 52, 46, 32, -0.5, 0, Math.PI * 2); ctx.fill();

    // 橙果表皮细点
    if (tierKey === 'M') {
      ctx.fillStyle = 'rgba(120,60,0,0.18)';
      var seed = 7;
      for (var i = 0; i < 46; i++) {
        seed = (seed * 16807) % 2147483647;
        var a = (seed % 360) * Math.PI / 180;
        var rr = 20 + (seed % 80);
        var px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr * 0.92;
        if ((px - cx) * (px - cx) + (py - cy) * (py - cy) < (R - 6) * (R - 6)) {
          ctx.beginPath(); ctx.arc(px, py, 1.6, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // 果柄
    ctx.strokeStyle = t.fruit.stem;
    ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 2, cy - R + 12);
    ctx.quadraticCurveTo(cx + 8, cy - R - 4, cx + 20, cy - R - 14);
    ctx.stroke();

    // 叶子
    ctx.fillStyle = t.fruit.leaf;
    ctx.beginPath(); ctx.ellipse(cx + 42, cy - R - 12, 27, 12, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx + 22, cy - R - 6); ctx.lineTo(cx + 62, cy - R - 18); ctx.stroke();

    // 描边
    ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy, R - 1, 0, Math.PI * 2); ctx.stroke();

    fruitTextures[tierKey] = PIXI.Texture.from(c);
    return fruitTextures[tierKey];
  }

  /* ---------- 背景 ---------- */
  function makeBackground() {
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var ctx = c.getContext('2d');
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1a2c4e');
    g.addColorStop(0.55, '#101d36');
    g.addColorStop(1, '#0a1326');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(130,170,255,0.055)';
    ctx.lineWidth = 1;
    for (var x = 0; x <= W; x += 40) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
    for (var y = 0; y <= H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }

    var glow = ctx.createRadialGradient(640, 430, 60, 640, 430, 620);
    glow.addColorStop(0, 'rgba(91,157,255,0.13)');
    glow.addColorStop(1, 'rgba(91,157,255,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

    var vig = ctx.createRadialGradient(W / 2, H / 2, 380, W / 2, H / 2, 900);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, W, H);
    return PIXI.Texture.from(c);
  }

  function createView(wrap, state, hooks) {
    hooks = hooks || {};
    var selectedId = -1;
    var destroyed = false;

    var app = new PIXI.Application({
      width: W, height: H,
      antialias: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      autoDensity: true,
      backgroundAlpha: 0
    });
    var canvas = app.view;
    canvas.style.display = 'block';
    wrap.appendChild(canvas);

    var world = new PIXI.Container();
    app.stage.addChild(world);

    // 点击空白取消选中
    var catcher = new PIXI.Container();
    catcher.interactive = true;
    catcher.hitArea = new PIXI.Rectangle(0, 0, W, H);
    catcher.on('pointerdown', function () { if (hooks.onSelect) hooks.onSelect(-1); });
    world.addChild(catcher);

    var bg = new PIXI.Sprite(makeBackground());
    bg.width = W; bg.height = H;
    world.addChild(bg);

    var staticLayer = new PIXI.Container();
    world.addChild(staticLayer);
    var fruitLayer = new PIXI.Container();
    world.addChild(fruitLayer);
    var fxLayer = new PIXI.Container();
    world.addChild(fxLayer);

    /* ===== 滚道梁段（按落口断开） ===== */
    var beamX0 = 56, beamX1 = 1224, beamY = TR.beamTop, beamH = TR.beamBottom - TR.beamTop;
    var openings = CFG.PORTS.map(function (p) {
      return { a: p.gx - p.slotW / 2 - 4, b: p.gx + p.slotW / 2 + 4 };
    }).sort(function (u, v) { return u.a - v.a; });
    var segs = [];
    var cur = beamX0;
    openings.forEach(function (o) {
      if (o.a > cur + 8) segs.push([cur, o.a]);
      cur = Math.max(cur, o.b);
    });
    if (cur < beamX1 - 8) segs.push([cur, beamX1]);

    var beamG = new PIXI.Graphics();
    segs.forEach(function (s) {
      var x0 = s[0], x1 = s[1], w = x1 - x0;
      beamG.beginFill(0x2a3855, 1).drawRoundedRect(x0, beamY, w, beamH, 7).endFill();
      beamG.beginFill(0x55688f, 0.95).drawRoundedRect(x0, beamY, w, 6, 3).endFill();
      beamG.beginFill(0x16203a, 0.9).drawRect(x0, beamY + beamH - 7, w, 7);
      // 螺栓
      for (var bx = x0 + 18; bx < x1 - 10; bx += 46) {
        beamG.beginFill(0x8aa0c8, 0.9).drawCircle(bx, beamY + beamH / 2 + 2, 2.4).endFill();
        beamG.beginFill(0x22304d, 1).drawCircle(bx, beamY + beamH / 2 + 2, 1).endFill();
      }
    });
    staticLayer.addChild(beamG);

    // 落口黑洞
    var pitG = new PIXI.Graphics();
    CFG.PORTS.forEach(function (p) {
      var hw = p.slotW / 2 + 4;
      pitG.beginFill(0x040812, 1).drawRoundedRect(p.gx - hw, TR.beamTop - 6, hw * 2, 66, 6).endFill();
    });
    staticLayer.addChild(pitG);

    /* ===== 滚轮 ===== */
    var rollers = [];
    var rollerLayer = new PIXI.Container();
    staticLayer.addChild(rollerLayer);
    for (var rx = TR.rollerX0; rx <= TR.rollerX1; rx += TR.rollerStep) {
      var skip = CFG.PORTS.some(function (p) {
        return rx > p.gx - p.slotW / 2 - 12 && rx < p.gx + p.slotW / 2 + 12;
      });
      if (skip) continue;
      var rg = new PIXI.Graphics();
      rg.beginFill(0x394a6e, 1).drawCircle(0, 0, TR.rollerR).endFill();
      rg.beginFill(0x6d82ad, 1).drawCircle(-2, -2, 10.5).endFill();
      rg.beginFill(0xa9bce6, 0.55).drawCircle(-4.5, -5, 3.6).endFill();
      rg.beginFill(0x22304d, 1).drawRect(-1.6, -12.5, 3.2, 8).endFill(); // 转动标记
      rg.beginFill(0x2c3c5e, 1).drawCircle(0, 0, 3.2).endFill();
      var rc = new PIXI.Container();
      rc.addChild(rg);
      rc.position.set(rx, TR.rollerY);
      rollerLayer.addChild(rc);
      rollers.push(rc);
    }

    /* ===== 梁上方向箭头（分段行军） ===== */
    var chevrons = [];
    var chevLayer = new PIXI.Container();
    staticLayer.addChild(chevLayer);
    segs.forEach(function (s, si) {
      var x0 = s[0] + 16, x1 = s[1] - 16, span = x1 - x0;
      if (span < 70) return;
      var n = Math.max(1, Math.floor(span / 84));
      for (var i = 0; i < n; i++) {
        var cg = new PIXI.Graphics();
        cg.lineStyle(3, 0x86b4ff, 0.5).moveTo(-6, -7).lineTo(4, 0).lineTo(-6, 7);
        var cc = new PIXI.Container();
        cc.addChild(cg);
        cc.y = beamY + beamH / 2 + 1;
        chevLayer.addChild(cc);
        chevrons.push({ obj: cc, x0: x0, span: span, phase: i * 84 + si * 23 });
      }
    });
    var march = 0;

    /* ===== 三个落口：边板 / 溜槽 / 料箱 / 标牌 / 计数徽章 ===== */
    var portViews = [];
    CFG.PORTS.forEach(function (p) {
      var tier = CFG.TIERS[p.tier];
      var acc = tier.accentNum;
      var pg = new PIXI.Graphics();
      var gx = p.gx, sw = p.slotW, b = p.bin;

      // 间隙两侧边板
      pg.beginFill(0x46587a, 1)
        .drawRoundedRect(gx - sw / 2 - 7, 412, 9, 78, 3).endFill();
      pg.beginFill(0x46587a, 1)
        .drawRoundedRect(gx + sw / 2 - 2, 412, 9, 78, 3).endFill();
      pg.beginFill(acc, 0.9).drawRect(gx - sw / 2 - 7, 412, 3, 78);
      pg.beginFill(acc, 0.9).drawRect(gx + sw / 2 + 4, 412, 3, 78);

      // 溜槽漏斗壁（多边形板 + 内侧亮色边线）
      pg.beginFill(0x33436a, 1)
        .drawPolygon([
          gx - sw / 2 - 8, 468, gx - sw / 2 + 5, 468,
          gx - 70, b.top + 4, gx - 86, b.top + 4
        ]).endFill();
      pg.beginFill(0x33436a, 1)
        .drawPolygon([
          gx + sw / 2 + 8, 468, gx + sw / 2 - 5, 468,
          gx + 70, b.top + 4, gx + 86, b.top + 4
        ]).endFill();
      pg.lineStyle(3, acc, 0.85)
        .moveTo(gx - sw / 2 + 2, 470).lineTo(gx - 72, b.top + 2);
      pg.lineStyle(3, acc, 0.85)
        .moveTo(gx + sw / 2 - 2, 470).lineTo(gx + 72, b.top + 2);

      // 料箱主体
      pg.beginFill(0x0d1830, 0.94)
        .drawRoundedRect(gx - b.halfW, b.top, b.halfW * 2, b.floor - b.top, 12).endFill();
      pg.beginFill(0x081122, 0.95)
        .drawRoundedRect(gx - b.halfW + 10, b.top + 10, b.halfW * 2 - 20, b.floor - b.top - 18, 8).endFill();
      // 箱框 / 左右色条 / 底梁 / 顶沿
      pg.lineStyle(2, 0x2c3f63, 1).drawRoundedRect(gx - b.halfW, b.top, b.halfW * 2, b.floor - b.top, 12);
      pg.beginFill(acc, 0.85).drawRoundedRect(gx - b.halfW - 3, b.top + 6, 6, b.floor - b.top - 12, 3).endFill();
      pg.beginFill(acc, 0.85).drawRoundedRect(gx + b.halfW - 3, b.top + 6, 6, b.floor - b.top - 12, 3).endFill();
      pg.beginFill(0x46587a, 1).drawRoundedRect(gx - b.halfW - 5, b.top - 7, b.halfW * 2 + 10, 13, 6).endFill();
      pg.beginFill(acc, 0.9).drawRoundedRect(gx - b.halfW - 5, b.top - 7, b.halfW * 2 + 10, 4, 2).endFill();
      pg.beginFill(0x2a3855, 1).drawRoundedRect(gx - b.halfW, b.floor - 7, b.halfW * 2, 12, 5).endFill();

      // 底部铭牌
      pg.beginFill(0x16233f, 1).drawRoundedRect(gx - b.halfW, b.labelY - 17, b.halfW * 2, 34, 9).endFill();
      pg.lineStyle(1.5, acc, 0.55).drawRoundedRect(gx - b.halfW, b.labelY - 17, b.halfW * 2, 34, 9);
      staticLayer.addChild(pg);

      var nameText = new PIXI.Text(p.name + ' · ' + tier.name + ' φ' + tier.mm,
        { fontFamily: FONT, fontSize: 15, fontWeight: '700', fill: 0xeaf1ff });
      nameText.anchor.set(0.5);
      nameText.position.set(gx, b.labelY + 1);
      staticLayer.addChild(nameText);

      // 上方档位标牌
      var chip = new PIXI.Graphics();
      chip.beginFill(0x0d1830, 0.88).drawRoundedRect(gx - 82, 278, 164, 36, 18).endFill();
      chip.lineStyle(1.5, acc, 0.75).drawRoundedRect(gx - 82, 278, 164, 36, 18);
      chip.beginFill(acc, 0.95).drawPolygon([gx - 7, 318, gx + 7, 318, gx, 328]);
      staticLayer.addChild(chip);
      var chipText = new PIXI.Text(p.caption,
        { fontFamily: FONT, fontSize: 14.5, fontWeight: '700', fill: 0xdfe9ff });
      chipText.anchor.set(0.5);
      chipText.position.set(gx, 296);
      staticLayer.addChild(chipText);

      // 右上角实时计数徽章
      var badge = new PIXI.Container();
      badge.position.set(gx + b.halfW - 6, b.top - 16);
      var bg2 = new PIXI.Graphics();
      bg2.beginFill(0x0e1a30, 1).drawCircle(0, 0, 21).endFill();
      bg2.lineStyle(3, acc, 1).drawCircle(0, 0, 21);
      badge.addChild(bg2);
      var countText = new PIXI.Text('0',
        { fontFamily: FONT, fontSize: 21, fontWeight: '800', fill: 0xffffff });
      countText.anchor.set(0.5);
      countText.position.set(0, 1);
      badge.addChild(countText);
      fxLayer.addChild(badge);

      portViews.push({ p: p, countText: countText, badge: badge, pop: 0, lastCount: 0 });
    });

    /* ===== 果子视图 ===== */
    var views = {};
    function createFruitView(f) {
      var root = new PIXI.Container();
      var shadow = new PIXI.Graphics();
      shadow.beginFill(0x000000, 0.3).drawEllipse(0, f.r + 3, f.r * 0.95, f.r * 0.3).endFill();
      var spin = new PIXI.Container();
      var spr = new PIXI.Sprite(getFruitTexture(f.tier));
      spr.scale.set(f.d / 224); // 贴图果体半径 112 -> 显示半径 f.r
      spin.addChild(spr);
      var ring = new PIXI.Graphics();
      ring.lineStyle(3.5, 0xffd54a, 1).drawCircle(0, 0, f.r + 8);
      ring.lineStyle(1.5, 0xfff3c4, 0.9).drawCircle(0, 0, f.r + 12);
      ring.visible = false;
      root.addChild(shadow);
      root.addChild(spin);
      root.addChild(ring);
      root.hitArea = new PIXI.Circle(0, 0, Math.max(22, f.r + 9));
      root.interactive = true;
      root.buttonMode = true;
      root.cursor = 'pointer';
      root.on('pointerdown', function (ev) {
        ev.stopPropagation();
        if (hooks.onSelect) hooks.onSelect(f.id);
      });
      fruitLayer.addChild(root);
      return { id: f.id, root: root, spin: spin, ring: ring, shadow: shadow };
    }

    /* ===== 落口脉冲环 ===== */
    var pulses = [];
    function spawnPulse(portId) {
      var p = CFG.PORTS[portId];
      var g = new PIXI.Graphics();
      g.lineStyle(4, CFG.TIERS[p.tier].accentNum, 0.95).drawCircle(0, 0, 12);
      g.position.set(p.gx, 452);
      fxLayer.addChild(g);
      pulses.push({ g: g, t: 0, dur: 0.65 });
    }

    /* ===== 响应式适配：固定逻辑舞台等比缩放到容器 ===== */
    function fit() {
      var rect = wrap.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      var s = Math.min(rect.width / W, rect.height / H);
      canvas.style.width = Math.round(W * s) + 'px';
      canvas.style.height = Math.round(H * s) + 'px';
    }
    var ro = new ResizeObserver(fit);
    ro.observe(wrap);
    window.addEventListener('resize', fit);
    fit();

    /* ===== 每帧同步 ===== */
    var clock = 0;
    function sync(state, dt) {
      if (destroyed) return;
      clock += dt;
      var running = state.running;

      // 滚轮与箭头
      if (running) march += state.speedBase * dt;
      var ang = (march / TR.rollerR);
      for (var i = 0; i < rollers.length; i++) rollers[i].rotation = ang;
      for (i = 0; i < chevrons.length; i++) {
        var c = chevrons[i];
        c.obj.position.x = c.x0 + ((c.phase + march * 0.9) % c.span);
      }

      // 料口计数 / 徽章弹跳 / 脉冲
      for (i = 0; i < portViews.length; i++) {
        var pv = portViews[i];
        var cnt = state.counts[i];
        if (cnt !== pv.lastCount) {
          if (cnt > pv.lastCount) { pv.pop = 1; spawnPulse(i); }
          pv.lastCount = cnt;
          pv.countText.text = String(cnt);
        }
        pv.pop = Math.max(0, pv.pop - dt * 2.6);
        var ps = 1 + 0.28 * pv.pop * pv.pop;
        pv.badge.scale.set(ps);
      }

      // 果子视图对账
      var seen = {};
      for (i = 0; i < state.fruits.length; i++) {
        var f = state.fruits[i];
        seen[f.id] = true;
        var v = views[f.id];
        if (!v) { v = createFruitView(f); views[f.id] = v; }
        v.root.position.set(f.x, f.y);
        v.spin.rotation = f.rot;
        v.spin.scale.set(f.sx, f.sy);
        v.shadow.visible = (f.state === 'roll' || f.state === 'landed');
        var sel = (f.id === selectedId);
        v.ring.visible = sel;
        if (sel) {
          var rp = 1 + 0.05 * Math.sin(clock * 7);
          v.ring.scale.set(rp);
          v.ring.alpha = 0.8 + 0.2 * Math.sin(clock * 7);
        }
      }
      // 清理已不存在的视图（重置时也会整体 clear）
      Object.keys(views).forEach(function (id) {
        if (!seen[id]) {
          fruitLayer.removeChild(views[id].root);
          views[id].root.destroy({ children: true });
          delete views[id];
        }
      });

      // 脉冲环动画
      for (i = pulses.length - 1; i >= 0; i--) {
        var pu = pulses[i];
        pu.t += dt;
        var k = pu.t / pu.dur;
        if (k >= 1) {
          fxLayer.removeChild(pu.g);
          pu.g.destroy();
          pulses.splice(i, 1);
        } else {
          pu.g.scale.set(1 + k * 3.4);
          pu.g.alpha = 0.95 * (1 - k);
        }
      }
    }

    function setSelected(id) { selectedId = id || -1; }

    function clearFruits() {
      Object.keys(views).forEach(function (id) {
        fruitLayer.removeChild(views[id].root);
        views[id].root.destroy({ children: true });
      });
      views = {};
      selectedId = -1;
      for (var i = 0; i < portViews.length; i++) {
        portViews[i].lastCount = 0;
        portViews[i].countText.text = '0';
        portViews[i].pop = 0;
        portViews[i].badge.scale.set(1);
      }
      pulses.forEach(function (pu) { fxLayer.removeChild(pu.g); pu.g.destroy(); });
      pulses = [];
    }

    function destroy() {
      destroyed = true;
      ro.disconnect();
      window.removeEventListener('resize', fit);
      app.destroy(true, { children: true });
    }

    return { sync: sync, setSelected: setSelected, clearFruits: clearFruits, destroy: destroy, app: app };
  }

  root.SortView = { create: createView };
})(typeof window !== 'undefined' ? window : globalThis);
