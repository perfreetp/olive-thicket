/* charts.js — 读数卡片里的两块 Canvas 2D 图：
 *  1) 当前方位的地形折线剖面（含天线高度、遮蔽角视线、最高点）
 *  2) 扇区内逐度遮蔽角曲线（含俯仰窗口上下限）
 * 纯展示，数据全部来自 Coverage 几何核心。 */
(function (root) {
  'use strict';

  function prep(canvas, cssH) {
    var dpr = Math.max(1, window.devicePixelRatio || 1);
    var w = canvas.clientWidth || 360;
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(cssH * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, cssH);
    return { ctx: ctx, w: w, h: cssH };
  }

  function niceStep(max, target) {
    var raw = max / target;
    var pow = Math.pow(10, Math.floor(Math.log10(raw)));
    var n = raw / pow;
    var step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
    return step * pow;
  }

  function drawProfile(canvas, ant, center) {
    if (!canvas || !center) return;
    var H = 150;
    var g = prep(canvas, H), ctx = g.ctx, w = g.w, h = g.h;
    var ml = 44, mr = 14, mt = 14, mb = 24;
    var pw = w - ml - mr, ph = h - mt - mb;
    var xMax = ant.range;
    var yTop = ant.h + 6;
    center.charts.forEach(function (c) {
      c.polyline.forEach(function (p) { if (p.z > yTop) yTop = p.z; });
    });
    yTop = Math.ceil(yTop / 5) * 5;
    var X = function (t) { return ml + Math.max(0, Math.min(xMax, t)) / xMax * pw; };
    var Y = function (z) { return mt + ph - Math.max(0, Math.min(yTop, z)) / yTop * ph; };

    // 网格
    ctx.font = '10px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    var yStep = niceStep(yTop, 4);
    ctx.strokeStyle = 'rgba(148,170,210,0.16)';
    ctx.fillStyle = '#8fa3c4';
    ctx.lineWidth = 1;
    for (var z = 0; z <= yTop + 0.1; z += yStep) {
      var yy = Y(z);
      ctx.beginPath(); ctx.moveTo(ml, yy); ctx.lineTo(w - mr, yy); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(z.toFixed(0) + 'm', ml - 6, yy);
    }
    var xStep = niceStep(xMax, 5);
    ctx.textAlign = 'center';
    for (var t = 0; t <= xMax + 0.1; t += xStep) {
      var xx = X(t);
      ctx.strokeStyle = 'rgba(148,170,210,0.10)';
      ctx.beginPath(); ctx.moveTo(xx, mt); ctx.lineTo(xx, mt + ph); ctx.stroke();
      ctx.fillStyle = '#7d92b5'; ctx.fillText(t.toFixed(0), xx, h - 10);
    }
    // 地面线
    ctx.strokeStyle = 'rgba(230,238,250,0.5)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(ml, Y(0)); ctx.lineTo(w - mr, Y(0)); ctx.stroke();

    // 各障碍物剖面折线 + 填充
    center.charts.forEach(function (c) {
      var poly = c.polyline;
      if (!poly.length) return;
      ctx.beginPath();
      ctx.moveTo(X(poly[0].t), Y(poly[0].z));
      for (var i = 1; i < poly.length; i++) ctx.lineTo(X(poly[i].t), Y(poly[i].z));
      ctx.lineTo(X(poly[poly.length - 1].t), Y(0));
      ctx.lineTo(X(poly[0].t), Y(0));
      ctx.closePath();
      ctx.fillStyle = c.obs.color + '33';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(X(poly[0].t), Y(poly[0].z));
      for (var j = 1; j < poly.length; j++) ctx.lineTo(X(poly[j].t), Y(poly[j].z));
      ctx.strokeStyle = c.obs.stroke || c.obs.color;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    });

    // 天线相位中心
    var ax = X(0), ay = Y(ant.h);
    ctx.fillStyle = '#60a5fa';
    ctx.strokeStyle = '#eaf2ff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ax, ay, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#93c5fd'; ctx.textAlign = 'left'; ctx.font = '10px "Segoe UI","Microsoft YaHei",sans-serif';
    ctx.fillText('天线 h=' + ant.h + 'm', ax + 7, ay - 8);

    // 遮蔽角视线 + 最高点
    if (center.crest) {
      var c = center.crest;
      var cx = X(c.t), cy = Y(c.z);
      ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 1.8; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(cx, cy); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ef4444'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // 角度弧（按画布真实方向）
      var ang = Math.atan2(cy - ay, cx - ax);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(ax, ay, 22, 0, ang < 0 ? ang : 0, ang < 0 ? 0 : ang); ctx.stroke();
      ctx.fillStyle = '#fcd34d'; ctx.textAlign = 'left';
      var midA = ang / 2;
      ctx.fillText('m=' + center.maskDeg.toFixed(1) + '°', ax + Math.cos(midA) * 30 - 6, ay + Math.sin(midA) * 30);
      ctx.fillStyle = '#fecaca'; ctx.textAlign = 'right';
      ctx.fillText(c.obsId + ' 最高点 ' + c.z.toFixed(0) + 'm@' + c.t.toFixed(0) + 'm', w - mr - 2, cy - 8);
    } else {
      ctx.fillStyle = '#86efac'; ctx.textAlign = 'right';
      ctx.fillText('该方位射线无地物遮挡', w - mr - 2, mt + 10);
    }
  }

  function drawMask(canvas, ant, rays) {
    if (!canvas || !rays) return;
    var H = 150;
    var g = prep(canvas, H), ctx = g.ctx, w = g.w, h = g.h;
    var ml = 40, mr = 12, mt = 10, mb = 20;
    var pw = w - ml - mr, ph = h - mt - mb;
    var vals = [];
    rays.forEach(function (r) { if (r.mask != null && isFinite(r.mask)) vals.push(r.mask); });
    vals.push(ant.elMin, ant.elMax, 0);
    var lo = Math.min.apply(null, vals) - 3;
    var hi = Math.max.apply(null, vals) + 3;
    if (hi - lo < 12) { var mid = (hi + lo) / 2; lo = mid - 6; hi = mid + 6; }
    var X = function (i) { return ml + (rays.length <= 1 ? 0 : i / (rays.length - 1) * pw); };
    var Y = function (v) { return mt + ph - (v - lo) / (hi - lo) * ph; };

    ctx.font = '10px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    var step = niceStep(hi - lo, 3);
    ctx.strokeStyle = 'rgba(148,170,210,0.14)'; ctx.fillStyle = '#8fa3c4';
    for (var v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      var yy = Y(v);
      ctx.beginPath(); ctx.moveTo(ml, yy); ctx.lineTo(w - mr, yy); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(v.toFixed(0) + '°', ml - 5, yy);
    }
    // 俯仰窗口线
    [{ v: ant.elMin, c: '#60a5fa', t: '下限' }, { v: ant.elMax, c: '#f87171', t: '上限' }].forEach(function (o) {
      if (o.v < lo || o.v > hi) return;
      ctx.strokeStyle = o.c; ctx.lineWidth = 1.3; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(ml, Y(o.v)); ctx.lineTo(w - mr, Y(o.v)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = o.c; ctx.textAlign = 'left';
      ctx.fillText('俯仰' + o.t + ' ' + o.v + '°', ml + 4, Y(o.v) - 7);
    });

    // 遮蔽角曲线（null 断开）
    ctx.strokeStyle = ant.color; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    ctx.beginPath();
    var drawing = false;
    rays.forEach(function (r, i) {
      if (r.mask == null || !isFinite(r.mask)) { drawing = false; return; }
      var x = X(i), y = Y(r.mask);
      if (!drawing) { ctx.moveTo(x, y); drawing = true; } else ctx.lineTo(x, y);
    });
    ctx.stroke();
    // 逐度点（仅在射线数少时画点，避免过密）
    if (rays.length <= 100) {
      rays.forEach(function (r, i) {
        if (r.mask == null || !isFinite(r.mask)) return;
        ctx.fillStyle = ant.color;
        ctx.beginPath(); ctx.arc(X(i), Y(r.mask), 1.6, 0, Math.PI * 2); ctx.fill();
      });
    }
    // 法线（扇区中心）标记
    var ci = Math.floor(rays.length / 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(X(ci), mt); ctx.lineTo(X(ci), mt + ph); ctx.stroke();
    ctx.setLineDash([]);
    var cm = rays[ci] && rays[ci].mask;
    if (cm != null && isFinite(cm)) {
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = ant.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X(ci), Y(cm), 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // x 轴方位标签
    ctx.fillStyle = '#7d92b5'; ctx.textAlign = 'center';
    var hf = ant.azWidth / 2;
    ctx.fillText(C_norm(ant.az - hf) + '°', ml, h - 9);
    ctx.fillText('法线 ' + ant.az.toFixed(0) + '°', ml + pw / 2, h - 9);
    ctx.fillText(C_norm(ant.az + hf) + '°', w - mr, h - 9);
  }

  function C_norm(a) { var x = a % 360; if (x < 0) x += 360; return x.toFixed(0); }

  root.Charts = { drawProfile: drawProfile, drawMask: drawMask };
})(typeof self !== 'undefined' ? self : this);
