/* main.js — bootstrap Pixi app, fixed-timestep-ish loop, wire UI + FX. */
(function () {
  'use strict';
  const WTH = window.WTH;
  const wrap = document.getElementById('stage-wrap');

  const model = new WTH.Mechanics.DriveModel();

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const app = new PIXI.Application({
    width: Math.max(320, wrap.clientWidth),
    height: Math.max(240, wrap.clientHeight),
    resolution: dpr,
    autoDensity: true,
    antialias: true,
    backgroundColor: 0x0b141d,
  });
  app.view.style.display = 'block';
  app.view.style.width = '100%';
  app.view.style.height = '100%';
  wrap.appendChild(app.view);

  const scene = WTH.createScene(app, model);
  WTH.UI.init(model, scene);

  function applySize() {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (w > 0 && h > 0) {
      app.renderer.resize(w, h);
      scene.resize(w, h);
    }
  }
  applySize();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(applySize).observe(wrap);
  }
  window.addEventListener('resize', applySize);

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    model.update(dt);
    const fx = model.drainFx();
    scene.handleFx(fx);
    WTH.UI.fx(fx);
    scene.update(dt);
    WTH.UI.update(model, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Small hook for automated smoke tests / debugging.
  window.__WTH = { model, scene, app };
})();
