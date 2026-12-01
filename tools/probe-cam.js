(() => {
  const B = window.BABYLON, M = window.__MOMEI__;
  if (!M) return 'NO_HOOK';
  const scene = M.scene, cam = M.camera;
  const cw = canvas0(), ch = canvas1();
  function canvas0(){ return document.getElementById('renderCanvas').clientWidth; }
  function canvas1(){ return document.getElementById('renderCanvas').clientHeight; }
  const anchor = new B.Vector3(-0.235, 0.35, 0.5);
  const vp = cam.viewport.toGlobal(cw, ch);
  const pScene = B.Vector3.Project(anchor, B.Matrix.Identity(), scene.getTransformMatrix(), vp);
  const pCam = B.Vector3.Project(anchor, B.Matrix.Identity(), cam.getTransformationMatrix(), vp);
  const mats = scene.materials.map(m => ({
    name: m.name,
    dc: m.diffuseColor ? m.diffuseColor.toString() : null,
    alpha: m.alpha,
    dl: m.disableLighting,
    tm: m.transparencyMode,
    tex: !!m.diffuseTexture,
    texAlpha: m.diffuseTexture ? m.diffuseTexture.hasAlpha : null,
    useAlpha: m.useAlphaFromDiffuseTexture
  }));
  return JSON.stringify({
    canvas: [cw, ch],
    ortho: [cam.orthoLeft, cam.orthoRight, cam.orthoTop, cam.orthoBottom],
    camPos: [cam.position.x, cam.position.y, cam.position.z],
    camTarget: cam.getTarget ? [cam.getTarget().x, cam.getTarget().y, cam.getTarget().z] : null,
    mode: cam.mode,
    projViaScene: [+pScene.x.toFixed(1), +pScene.y.toFixed(1)],
    projViaCam: [+pCam.x.toFixed(1), +pCam.y.toFixed(1)],
    transformM: Array.from(scene.getTransformMatrix().m).map(n => +n.toFixed(3)),
    mats: mats
  }, null, 1);
})()
