/*
 * scene.js — PixiJS 7 renderer for the water trip hammer.
 * Builds the painted diorama (water, wheel, gear train, cam, lever,
 * mortar) and drives every transform from WTH.Mechanics.DriveModel.
 */
(function (root) {
  'use strict';
  const WTH = root.WTH = root.WTH || {};
  const M = WTH.Mechanics;
  const PIXI = root.PIXI;
  const { CFG, GEO, TAU } = M;
  const FONT = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';

  const COL = {
    woodDark: 0x3a2817, wood: 0x7c5634, woodLight: 0x9a6f42, woodMid: 0x6b4a2b,
    steel: 0x9fb0c0, steelDark: 0x2b3340, brass: 0xc89b4a, brassEdge: 0x6e511f,
    faceSteel: 0xb9c6d4, webDark: 0x232c38,
    camWood: 0x7a5230, camEdge: 0x2e1f12,
    stone: 0x828891, stoneLight: 0x9aa0a9, stoneDark: 0x4c525b,
    water: 0x2f7fa6, waterLight: 0x9fd8ef, foam: 0xd6f2ff,
    dust: 0xc7b493,
  };

  WTH.createScene = function (app, model) {
    const world = new PIXI.Container();
    app.stage.addChild(world);

    const fit = { x: 0, y: 0, s: 1 };
    function resize(cw, ch) {
      const s = Math.min(cw / CFG.WORLD_W, ch / CFG.WORLD_H);
      fit.s = s;
      fit.x = (cw - CFG.WORLD_W * s) / 2;
      fit.y = (ch - CFG.WORLD_H * s) / 2;
    }
    resize(app.renderer.width / app.renderer.resolution,
           app.renderer.height / app.renderer.resolution);

    let showPitch = true;
    let showLabels = true;
    const labels = [];
    const rings = [];
    const flashes = [];
    const dust = [];
    let shake = 0;
    let time = 0;

    // ----------------------------------------------------------- helpers
    function gradTexture(stops) {
      const cv = document.createElement('canvas');
      cv.width = 8; cv.height = 256;
      const ctx = cv.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, 0, 256);
      stops.forEach(([o, c]) => g.addColorStop(o, c));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 8, 256);
      return PIXI.Texture.from(cv);
    }
    function textTag(str, x, y, size = 17, color = 0xf2e9d2) {
      const t = new PIXI.Text(str, {
        fontFamily: FONT, fontSize: size, fontWeight: '700',
        fill: color, stroke: 0x0d1620, strokeThickness: 4, lineJoin: 'round',
      });
      t.anchor.set(0.5);
      t.position.set(x, y);
      world.addChild(t);
      labels.push(t);
      return t;
    }

    // ------------------------------------------------------ backdrop paint
    const sky = new PIXI.Sprite(gradTexture([
      [0, '#101d2e'], [0.45, '#1d3547'], [0.75, '#2c4d5e'], [1, '#3a5f6b'],
    ]));
    sky.width = CFG.WORLD_W; sky.height = CFG.WORLD_H;
    world.addChild(sky);

    const bg = new PIXI.Graphics();
    // distant hills
    bg.beginFill(0x18303d, 1);
    bg.moveTo(0, 640);
    bg.quadraticCurveTo(180, 520, 380, 600);
    bg.quadraticCurveTo(560, 668, 760, 590);
    bg.quadraticCurveTo(980, 505, 1280, 610);
    bg.lineTo(1280, 860); bg.lineTo(0, 860); bg.closePath();
    bg.endFill();
    bg.beginFill(0x20404f, 1);
    bg.moveTo(0, 700);
    bg.quadraticCurveTo(240, 620, 470, 690);
    bg.quadraticCurveTo(700, 752, 940, 680);
    bg.quadraticCurveTo(1120, 632, 1280, 690);
    bg.lineTo(1280, 860); bg.lineTo(0, 860); bg.closePath();
    bg.endFill();
    // ground / stone yard
    bg.beginFill(0x2e2820, 1);
    bg.drawRect(0, CFG.GROUND_Y, CFG.WORLD_W, CFG.WORLD_H - CFG.GROUND_Y);
    bg.endFill();
    bg.lineStyle(3, 0x4a4034, 1);
    bg.moveTo(0, CFG.GROUND_Y); bg.lineTo(CFG.WORLD_W, CFG.GROUND_Y);
    // stone slab seams
    bg.lineStyle(1.5, 0x221d17, 0.9);
    for (let x = 0; x < CFG.WORLD_W; x += 96) {
      bg.moveTo(x + ((x / 96) % 2) * 40, CFG.GROUND_Y + 4);
      bg.lineTo(x + ((x / 96) % 2) * 40, CFG.WORLD_H);
    }
    for (let y = CFG.GROUND_Y + 26; y < CFG.WORLD_H; y += 30) {
      bg.moveTo(0, y); bg.lineTo(CFG.WORLD_W, y);
    }
    bg.finishPoly();
    world.addChild(bg);

    // bamboo clump on the far right (depth filler)
    const nature = new PIXI.Graphics();
    nature.lineStyle(5, 0x1e4a40, 0.95);
    [[1232, 300, -14], [1252, 360, 10], [1214, 260, 8], [1268, 280, -8]].forEach(([bx, bh, lean]) => {
      nature.moveTo(bx, CFG.GROUND_Y);
      nature.lineTo(bx + lean, CFG.GROUND_Y - bh);
    });
    nature.finishPoly();
    nature.beginFill(0x24564a, 0.95);
    [[1218, 520, 26, 10], [1246, 470, 30, 11], [1262, 540, 24, 9], [1230, 430, 22, 9], [1272, 500, 26, 10]].forEach(([x, y, rx, ry]) => {
      nature.drawEllipse(x, y, rx, ry);
    });
    nature.endFill();
    world.addChild(nature);

    // tailrace channel (under the wheel, flow exits left)
    const channel = new PIXI.Graphics();
    channel.beginFill(0x1c2730, 1);
    channel.drawRoundedRect(96, 742, 430, 62, 10); channel.endFill();
    const tailWater = new PIXI.Graphics();
    tailWater.beginFill(0x276a8c, 0.92);
    tailWater.drawRoundedRect(104, 748, 414, 44, 8); tailWater.endFill();
    world.addChild(channel, tailWater);
    const tailStreaks = new PIXI.Graphics();
    world.addChild(tailStreaks);

    // ------------------------------------------------------------ flume
    const FLUME = [
      { x: 20, y: 238 }, { x: 120, y: 292 }, { x: 208, y: 352 }, { x: 252, y: 404 },
    ];
    const flumeBed = new PIXI.Graphics();
    flumeBed.lineStyle(30, COL.woodMid, 1, 0.5);
    flumeBed.moveTo(FLUME[0].x, FLUME[0].y);
    for (let i = 1; i < FLUME.length; i++) flumeBed.lineTo(FLUME[i].x, FLUME[i].y);
    flumeBed.finishPoly();
    flumeBed.lineStyle(30, COL.woodDark, 0.55, 0.5);
    flumeBed.moveTo(FLUME[0].x, FLUME[0].y + 2);
    for (let i = 1; i < FLUME.length; i++) flumeBed.lineTo(FLUME[i].x, FLUME[i].y + 2);
    flumeBed.finishPoly();
    const flumeWater = new PIXI.Graphics();
    flumeWater.lineStyle(13, COL.water, 0.95, 0.5);
    flumeWater.moveTo(FLUME[0].x, FLUME[0].y - 2);
    for (let i = 1; i < FLUME.length; i++) flumeWater.lineTo(FLUME[i].x, FLUME[i].y - 2);
    flumeWater.finishPoly();
    // flume trestle supports
    const trestle = new PIXI.Graphics();
    trestle.lineStyle(15, COL.woodDark, 1, 0.5);
    trestle.moveTo(120, 300); trestle.lineTo(104, CFG.GROUND_Y);
    trestle.moveTo(205, 360); trestle.lineTo(214, CFG.GROUND_Y);
    trestle.finishPoly();
    trestle.lineStyle(10, COL.wood, 1, 0.5);
    trestle.moveTo(96, 700); trestle.lineTo(222, 700);
    trestle.finishPoly();
    world.addChild(flumeBed, flumeWater, trestle);

    // ------------------------------------------------- static shaft supports
    const supports = new PIXI.Graphics();
    function post(x1, y1, x2, y2, w, color) {
      supports.lineStyle(w, color, 1, 0.5);
      supports.moveTo(x1, y1); supports.lineTo(x2, y2); supports.finishPoly();
    }
    // water-wheel trestle at O1
    post(GEO.O1.x, GEO.O1.y + 6, GEO.O1.x - 40, CFG.GROUND_Y, 17, COL.woodDark);
    post(GEO.O1.x, GEO.O1.y + 6, GEO.O1.x + 40, CFG.GROUND_Y, 17, COL.woodDark);
    post(GEO.O1.x - 30, 700, GEO.O1.x + 30, 700, 11, COL.woodMid);
    // intermediate shaft pedestal O2
    post(GEO.O2.x, GEO.O2.y + 10, GEO.O2.x, CFG.GROUND_Y, 19, COL.woodDark);
    post(GEO.O2.x - 26, CFG.GROUND_Y, GEO.O2.x + 26, CFG.GROUND_Y, 15, 0x5d636d);
    // cam shaft pedestal C=O3
    post(GEO.O3.x, GEO.O3.y + 10, GEO.O3.x, CFG.GROUND_Y, 22, COL.woodDark);
    post(GEO.O3.x - 30, CFG.GROUND_Y, GEO.O3.x + 30, CFG.GROUND_Y, 16, 0x5d636d);
    world.addChild(supports);

    // ------------------------------------------------------------- gears
    function makeGear(z, rp, palette) {
      const root = new PIXI.Container();
      const g = new PIXI.Graphics();
      const ro = rp + CFG.MODULE, rr = rp - 1.25 * CFG.MODULE;
      const p = TAU / z, ht = 0.20 * p, hr = 0.30 * p;
      const pts = [];
      const polar = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
      for (let k = 0; k < z; k++) {
        const a = k * p;
        pts.push(...polar(rr, a - hr), ...polar(ro, a - ht),
                ...polar(ro, a + ht), ...polar(rr, a + hr));
        const aNext = (k + 1) * p - hr;
        pts.push(...polar(rr, (a + hr + aNext) / 2));
      }
      g.beginFill(palette.face, 1);
      g.drawPolygon(pts);
      g.endFill();
      g.lineStyle(2.5, palette.edge, 1);
      g.drawPolygon(pts);
      // open-web look: dark inner field + spokes + hub
      const innerR = Math.max(10, rr - 15);
      g.beginFill(palette.web, 1); g.drawCircle(0, 0, innerR); g.endFill();
      const spokeN = z >= 30 ? 6 : 4;
      const hubR = z >= 30 ? 21 : 15;
      g.lineStyle(z >= 30 ? 13 : 9, palette.face, 1, 0.5);
      for (let i = 0; i < spokeN; i++) {
        const a = (i / spokeN) * TAU;
        g.moveTo(Math.cos(a) * hubR, Math.sin(a) * hubR);
        g.lineTo(Math.cos(a) * (innerR + 2), Math.sin(a) * (innerR + 2));
      }
      g.finishPoly();
      g.beginFill(palette.face, 1); g.drawCircle(0, 0, hubR); g.endFill();
      g.lineStyle(2.5, palette.edge, 1); g.drawCircle(0, 0, hubR);
      g.beginFill(COL.steelDark, 1); g.drawCircle(0, 0, hubR * 0.34); g.endFill();
      g.beginFill(0xdfe8f2, 0.9); g.drawCircle(hubR * 0.55, -hubR * 0.18, 2.6); g.endFill();
      root.addChild(g);
      const pitch = new PIXI.Graphics();
      pitch.lineStyle(1.4, 0xffe6a0, 0.5); pitch.drawCircle(0, 0, rp);
      root.addChild(pitch);
      root.pitch = pitch;
      return root;
    }

    const gearLayer = new PIXI.Container();
    world.addChild(gearLayer);
    const gearDefs = [
      { key: 'G1', at: GEO.O1, z: CFG.Z_WHEEL_PINION, rp: GEO.RADII.G1, pal: { face: COL.faceSteel, edge: COL.steelDark, web: 0x2a3442 }, shaft: 'wheel', bake: GEO.BAKE.G1 },
      { key: 'G2', at: GEO.O2, z: CFG.Z_INTER_GEAR, rp: GEO.RADII.G2, pal: { face: COL.brass, edge: COL.brassEdge, web: 0x3a2c14 }, shaft: 'inter', bake: GEO.BAKE.G2 },
      { key: 'G3', at: GEO.O2, z: CFG.Z_INTER_PINION, rp: GEO.RADII.G3, pal: { face: COL.faceSteel, edge: COL.steelDark, web: 0x2a3442 }, shaft: 'inter', bake: GEO.BAKE.G3 },
      { key: 'G4', at: GEO.O3, z: CFG.Z_CAM_GEAR, rp: GEO.RADII.G4, pal: { face: COL.brass, edge: COL.brassEdge, web: 0x3a2c14 }, shaft: 'cam', bake: GEO.BAKE.G4 },
    ];
    const gears = {};
    for (const d of gearDefs) {
      const g = makeGear(d.z, d.rp, d.pal);
      g.position.set(d.at.x, d.at.y);
      g.pitch.visible = showPitch;
      gearLayer.addChild(g);
      gears[d.key] = { obj: g, ...d };
    }
    // mesh contact markers
    const meshDots = [];
    for (const pt of [GEO.MESH_1, GEO.MESH_2]) {
      const dot = new PIXI.Graphics();
      dot.beginFill(0xffd76a, 1); dot.drawCircle(0, 0, 5); dot.endFill();
      dot.lineStyle(2, 0x7a5b12, 1); dot.drawCircle(0, 0, 5);
      dot.position.set(pt.x, pt.y);
      gearLayer.addChild(dot);
      meshDots.push(dot);
    }

    // --------------------------------------------------------- water wheel
    const wheel = new PIXI.Container();
    wheel.position.set(GEO.O1.x, GEO.O1.y);
    world.addChild(wheel);
    const wg = new PIXI.Graphics();
    wg.lineStyle(15, COL.woodMid, 1, 0.5); wg.drawCircle(0, 0, CFG.WHEEL_R - 4); wg.finishPoly();
    wg.lineStyle(5, COL.woodDark, 1, 0.5); wg.drawCircle(0, 0, CFG.WHEEL_R + 2); wg.finishPoly();
    wg.lineStyle(7, COL.wood, 1, 0.5); wg.drawCircle(0, 0, CFG.WHEEL_R - 18); wg.finishPoly();
    wg.lineStyle(9, COL.woodLight, 1, 0.5);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      wg.moveTo(Math.cos(a) * 22, Math.sin(a) * 22);
      wg.lineTo(Math.cos(a) * (CFG.WHEEL_R - 20), Math.sin(a) * (CFG.WHEEL_R - 20));
    }
    wg.finishPoly();
    wheel.addChild(wg);
    // paddles
    for (let i = 0; i < CFG.WHEEL_PADDLES; i++) {
      const a = (i / CFG.WHEEL_PADDLES) * TAU;
      const pad = new PIXI.Container();
      pad.position.set(Math.cos(a) * 140, Math.sin(a) * 140);
      pad.rotation = a;
      const pg = new PIXI.Graphics();
      pg.beginFill(COL.woodLight, 1);
      pg.drawRoundedRect(-16, -8, 32, 16, 3); pg.endFill();
      pg.lineStyle(2, COL.woodDark, 1); pg.drawRoundedRect(-16, -8, 32, 16, 3);
      pg.lineStyle(1.5, COL.woodDark, 0.7);
      pg.moveTo(-12, 0); pg.lineTo(12, 0); pg.finishPoly();
      pad.addChild(pg);
      wheel.addChild(pad);
    }
    const whub = new PIXI.Graphics();
    whub.beginFill(COL.woodDark, 1); whub.drawCircle(0, 0, 25); whub.endFill();
    whub.lineStyle(3, 0x1f140a, 1); whub.drawCircle(0, 0, 25);
    whub.beginFill(COL.steel, 1); whub.drawCircle(0, 0, 10); whub.endFill();
    whub.lineStyle(2, COL.steelDark, 1); whub.drawCircle(0, 0, 10);
    wheel.addChild(whub);
    // water clinging to a few paddles
    const wheelWater = new PIXI.Graphics();
    wheelWater.beginFill(COL.foam, 0.85);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      wheelWater.drawCircle(Math.cos(a) * 150, Math.sin(a) * 150, 3.2);
    }
    wheelWater.endFill();
    wheel.addChild(wheelWater);

    // ------------------------------------------------------------ cam
    const camGroup = new PIXI.Container();
    camGroup.position.set(GEO.O3.x, GEO.O3.y);
    world.addChild(camGroup);
    const camG = new PIXI.Graphics();
    const N = 720;
    const camPts = [];
    for (let i = 0; i <= N; i++) {
      const alpha = (i / N) * TAU;
      const p = M.mod(M.CFG.P_INIT - Math.PI / 2 - alpha, TAU);
      const r = M.camRadiusAtPhase(p);
      camPts.push(Math.cos(alpha) * r, Math.sin(alpha) * r);
    }
    camG.beginFill(COL.camWood, 1);
    camG.drawPolygon(camPts); camG.endFill();
    camG.lineStyle(3.5, COL.camEdge, 1);
    camG.drawPolygon(camPts);
    // base circle reference + release edge highlight
    camG.lineStyle(1.2, 0xe8c98a, 0.4); camG.drawCircle(0, 0, CFG.CAM_BASE_R);
    const alphaRel = M.bodyAlphaForPhase(M.P_REL);
    const rOut = M.camRadiusAtPhase(M.P_REL - 1e-4);
    camG.lineStyle(3, 0xff6b4a, 0.95);
    camG.moveTo(Math.cos(alphaRel) * CFG.CAM_BASE_R, Math.sin(alphaRel) * CFG.CAM_BASE_R);
    camG.lineTo(Math.cos(alphaRel) * rOut, Math.sin(alphaRel) * rOut);
    camG.finishPoly();
    // hub / keyway
    camG.beginFill(COL.woodDark, 1); camG.drawCircle(0, 0, 22); camG.endFill();
    camG.lineStyle(3, COL.camEdge, 1); camG.drawCircle(0, 0, 22);
    camG.beginFill(COL.steel, 1); camG.drawCircle(0, 0, 9); camG.endFill();
    camG.beginFill(COL.steelDark, 1); camG.drawRect(-3, -20, 6, 12); camG.endFill();
    camGroup.addChild(camG);

    // ------------------------------------------------------------ mortar
    const mortar = new PIXI.Container();
    mortar.position.set(GEO.MORTAR.x, 0);
    world.addChild(mortar);
    const mg = new PIXI.Graphics();
    mg.beginFill(0x000000, 0.3); mg.drawEllipse(0, CFG.GROUND_Y + 2, 96, 13); mg.endFill();
    mg.beginFill(COL.stone, 1);
    mg.moveTo(-96, 650);
    mg.quadraticCurveTo(-94, 724, -58, 798);
    mg.lineTo(58, 798);
    mg.quadraticCurveTo(94, 724, 96, 650);
    mg.closePath(); mg.endFill();
    mg.lineStyle(3, COL.stoneDark, 1);
    mg.moveTo(-96, 650); mg.quadraticCurveTo(-94, 724, -58, 798);
    mg.lineTo(58, 798); mg.quadraticCurveTo(94, 724, 96, 650); mg.finishPoly();
    mg.beginFill(0x6b717b, 1); mg.drawRoundedRect(-72, 788, 144, 16, 6); mg.endFill();
    mg.beginFill(COL.stoneLight, 1); mg.drawEllipse(0, 650, 98, 24); mg.endFill();
    mg.lineStyle(3, COL.stoneDark, 1); mg.drawEllipse(0, 650, 98, 24);
    mg.beginFill(0x33383f, 1); mg.drawEllipse(0, 657, 74, 22); mg.endFill();
    mg.beginFill(0x20242a, 1); mg.drawEllipse(0, 668, 42, 9); mg.endFill();
    // grain in the bowl
    mg.beginFill(0xd8c98a, 0.9);
    [[-18, 664], [6, 666], [20, 662], [-4, 670], [12, 671], [-26, 668]].forEach(([x, y]) => mg.drawCircle(x, y, 2.6));
    mg.endFill();
    // stone texture cracks
    mg.lineStyle(1.6, COL.stoneDark, 0.8);
    mg.moveTo(-40, 700); mg.lineTo(-20, 742); mg.lineTo(-30, 770);
    mg.moveTo(44, 690); mg.lineTo(30, 730); mg.lineTo(46, 772);
    mg.finishPoly();
    mortar.addChild(mg);

    // ------------------------------------------- right-yard props
    const props = new PIXI.Graphics();
    // fence
    props.lineStyle(7, COL.woodDark, 1, 0.5);
    for (let x = 968; x <= 1270; x += 56) { props.moveTo(x, 800); props.lineTo(x, 742); }
    props.finishPoly();
    props.lineStyle(6, COL.woodMid, 1, 0.5);
    props.moveTo(960, 762); props.lineTo(1276, 762);
    props.moveTo(960, 786); props.lineTo(1276, 786);
    props.finishPoly();
    // signpost + board
    props.lineStyle(10, COL.woodDark, 1, 0.5);
    props.moveTo(1120, 802); props.lineTo(1120, 596);
    props.finishPoly();
    props.beginFill(COL.woodMid, 1);
    props.drawRoundedRect(1052, 556, 136, 58, 10); props.endFill();
    props.lineStyle(3, COL.woodDark, 1);
    props.drawRoundedRect(1052, 556, 136, 58, 10);
    // grain basket
    props.beginFill(0xb08d57, 1);
    props.drawRoundedRect(966, 748, 78, 52, 12); props.endFill();
    props.lineStyle(3, 0x6e5226, 1);
    props.drawRoundedRect(966, 748, 78, 52, 12);
    props.beginFill(0xe8d9a8, 1); props.drawEllipse(1005, 750, 34, 10); props.endFill();
    props.lineStyle(2, 0x6e5226, 0.8);
    for (let y = 762; y < 796; y += 11) { props.moveTo(972, y); props.lineTo(1038, y); }
    props.finishPoly();
    // grain sacks
    props.beginFill(0xc2a06a, 1);
    props.drawRoundedRect(1060, 752, 64, 50, 20); props.endFill();
    props.lineStyle(3, 0x7a5c2e, 1);
    props.drawRoundedRect(1060, 752, 64, 50, 20);
    props.beginFill(0x8a6a38, 1); props.drawRoundedRect(1080, 742, 24, 14, 6); props.endFill();
    props.beginFill(0xb3925f, 1);
    props.drawRoundedRect(1130, 760, 58, 42, 18); props.endFill();
    props.lineStyle(3, 0x7a5c2e, 1);
    props.drawRoundedRect(1130, 760, 58, 42, 18);
    props.beginFill(0x8a6a38, 1); props.drawRoundedRect(1146, 752, 22, 12, 5); props.endFill();
    world.addChild(props);
    textTag('水碓', 1120, 586, 26, 0xffe9b0);

    // ------------------------------------------- pivot frame + hammer lever
    const frame = new PIXI.Graphics();
    frame.lineStyle(18, COL.woodDark, 1, 0.5);
    frame.moveTo(GEO.PIVOT.x, GEO.PIVOT.y);
    frame.lineTo(GEO.PIVOT.x - 38, CFG.GROUND_Y);
    frame.moveTo(GEO.PIVOT.x, GEO.PIVOT.y);
    frame.lineTo(GEO.PIVOT.x + 38, CFG.GROUND_Y);
    frame.finishPoly();
    frame.lineStyle(12, COL.woodMid, 1, 0.5);
    frame.moveTo(GEO.PIVOT.x - 27, 706); frame.lineTo(GEO.PIVOT.x + 27, 706);
    frame.finishPoly();
    frame.beginFill(0x5d636d, 1);
    frame.drawRoundedRect(GEO.PIVOT.x - 60, CFG.GROUND_Y - 4, 44, 16, 5);
    frame.drawRoundedRect(GEO.PIVOT.x + 16, CFG.GROUND_Y - 4, 44, 16, 5);
    frame.endFill();
    frame.beginFill(COL.woodDark, 1);
    frame.drawRoundedRect(GEO.PIVOT.x - 26, GEO.PIVOT.y - 22, 52, 44, 9);
    frame.endFill();
    frame.lineStyle(3, 0x1f140a, 1);
    frame.drawRoundedRect(GEO.PIVOT.x - 26, GEO.PIVOT.y - 22, 52, 44, 9);
    world.addChild(frame);

    const lever = new PIXI.Container();
    lever.position.set(GEO.PIVOT.x, GEO.PIVOT.y);
    world.addChild(lever);
    const lg = new PIXI.Graphics();
    // timber beam (local +x toward the head)
    lg.beginFill(COL.wood, 1);
    lg.drawRoundedRect(-64, -11, 372, 22, 9); lg.endFill();
    lg.lineStyle(2.5, COL.woodDark, 1);
    lg.drawRoundedRect(-64, -11, 372, 22, 9);
    lg.lineStyle(1.6, COL.woodDark, 0.55);
    lg.moveTo(-50, -3); lg.lineTo(296, -3); lg.moveTo(-50, 5); lg.lineTo(296, 5);
    lg.finishPoly();
    // iron bands
    lg.beginFill(COL.steelDark, 1);
    lg.drawRect(100, -12, 10, 24); lg.drawRect(268, -12, 12, 24);
    lg.endFill();
    // shank + stone hammer head (tip at local y = HEAD_TIP_Y)
    lg.beginFill(COL.woodDark, 1);
    lg.drawRoundedRect(CFG.LEVER_HEAD_L - 9, 8, 18, 86, 4); lg.endFill();
    const hg = new PIXI.Graphics();
    hg.beginFill(COL.stone, 1);
    hg.drawRoundedRect(CFG.LEVER_HEAD_L - 32, 74, 64, 76, 12); hg.endFill();
    hg.lineStyle(3, COL.stoneDark, 1);
    hg.drawRoundedRect(CFG.LEVER_HEAD_L - 32, 74, 64, 76, 12);
    hg.beginFill(COL.steelDark, 1);
    hg.drawRect(CFG.LEVER_HEAD_L - 34, 92, 68, 9);
    hg.drawRect(CFG.LEVER_HEAD_L - 34, 128, 68, 9);
    hg.endFill();
    hg.lineStyle(1.5, COL.stoneDark, 0.7);
    hg.moveTo(CFG.LEVER_HEAD_L - 18, 84); hg.lineTo(CFG.LEVER_HEAD_L - 8, 110);
    hg.moveTo(CFG.LEVER_HEAD_L + 14, 118); hg.lineTo(CFG.LEVER_HEAD_L + 22, 140);
    hg.finishPoly();
    lever.addChild(lg, hg);
    // follower roller hanging under the beam at the contact point A
    const rollerHolder = new PIXI.Container();
    rollerHolder.position.set(CFG.LEVER_CONTACT_A, CFG.LEVER_CONTACT_Y);
    lever.addChild(rollerHolder);
    const rollerSpin = new PIXI.Container();
    rollerHolder.addChild(rollerSpin);
    const rg = new PIXI.Graphics();
    rg.beginFill(COL.steel, 1); rg.drawCircle(0, 0, CFG.ROLLER_R); rg.endFill();
    rg.lineStyle(2.5, COL.steelDark, 1); rg.drawCircle(0, 0, CFG.ROLLER_R);
    rg.lineStyle(2, COL.steelDark, 0.9);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      rg.moveTo(0, 0); rg.lineTo(Math.cos(a) * 11, Math.sin(a) * 11);
    }
    rg.finishPoly();
    rg.beginFill(COL.steelDark, 1); rg.drawCircle(0, 0, 4.5); rg.endFill();
    rollerSpin.addChild(rg);
    // pivot pin on top of beam
    const pin = new PIXI.Graphics();
    pin.beginFill(COL.steel, 1); pin.drawCircle(0, 0, 13); pin.endFill();
    pin.lineStyle(3, COL.steelDark, 1); pin.drawCircle(0, 0, 13);
    pin.beginFill(COL.steelDark, 1); pin.drawCircle(0, 0, 5); pin.endFill();
    lever.addChild(pin);

    // ------------------------------------------------------------- labels
    textTag('水轮 · 20T', GEO.O1.x - 96, GEO.O1.y - 168, 18);
    textTag('中间轴 G2 40T / G3 16T', GEO.O2.x + 6, GEO.O2.y - 150, 16);
    textTag('凸轮轴 G4 48T', GEO.O3.x + 96, GEO.O3.y - 158, 16);
    textTag('碓杆', GEO.PIVOT.x + 300, GEO.PIVOT.y - 40, 18);
    textTag('石臼', GEO.MORTAR.x + 96, 742, 18);
    textTag('水槽', 118, 214, 16, 0xbfe9ff);

    // --------------------------------------------------- water particles
    const waterG = new PIXI.Graphics();
    const fxG = new PIXI.Container();
    const dustG = new PIXI.Graphics();
    world.addChild(waterG, fxG, dustG);

    const PATH = FLUME;
    const pathLen = [];
    let pathTotal = 0;
    for (let i = 0; i < PATH.length - 1; i++) {
      const L = Math.hypot(PATH[i + 1].x - PATH[i].x, PATH[i + 1].y - PATH[i].y);
      pathLen.push(L); pathTotal += L;
    }
    function pathAt(d) {
      d = ((d % pathTotal) + pathTotal) % pathTotal;
      for (let i = 0; i < pathLen.length; i++) {
        if (d <= pathLen[i]) {
          const u = d / pathLen[i];
          return { x: PATH[i].x + (PATH[i + 1].x - PATH[i].x) * u,
                   y: PATH[i].y + (PATH[i + 1].y - PATH[i].y) * u };
        }
        d -= pathLen[i];
      }
      return { ...PATH[PATH.length - 1] };
    }
    const wp = [];
    for (let i = 0; i < 26; i++) wp.push({ kind: 'flume', d: Math.random() * pathTotal, sp: 120 + Math.random() * 90 });
    for (let i = 0; i < 10; i++) wp.push({ kind: 'arc', x: 252, y: 404, vx: 0, vy: 0, cd: Math.random() });
    for (let i = 0; i < 30; i++) wp.push({ kind: 'splash', life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, s: 2 });
    for (let i = 0; i < 36; i++) wp.push({ kind: 'tail', x: 108 + Math.random() * 400, y: 754 + Math.random() * 34, len: 8 + Math.random() * 16, sp: 50 + Math.random() * 90 });
    for (let i = 0; i < 12; i++) wp.push({ kind: 'drip', x: GEO.O1.x - 70 + Math.random() * 140, y: 700 + Math.random() * 30, vy: 40 + Math.random() * 80 });

    function spawnSplash(x, y, n, power) {
      let spawned = 0;
      for (const p of wp) {
        if (p.kind !== 'splash' || p.life > 0) continue;
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
        const v = (60 + Math.random() * 150) * power;
        p.x = x; p.y = y;
        p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
        p.max = 0.45 + Math.random() * 0.45; p.life = p.max;
        p.s = 1.8 + Math.random() * 2.4;
        if (++spawned >= n) break;
      }
    }

    // ------------------------------------------------------------ FX API
    function handleFx(events) {
      for (const e of events) {
        if (e.type !== 'impact') continue;
        shake = Math.min(14, 5 + 7 * e.strength);
        const ring = new PIXI.Graphics();
        ring.position.set(e.x, e.y);
        fxG.addChild(ring);
        rings.push({ g: ring, t: 0, dur: 0.55, peak: e.peakKN });
        const flash = new PIXI.Graphics();
        flash.position.set(e.x, e.y);
        fxG.addChild(flash);
        flashes.push({ g: flash, t: 0, dur: 0.18 });
        for (let i = 0; i < 26; i++) {
          const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6;
          const v = 60 + Math.random() * 230 * e.strength;
          dust.push({
            x: e.x + (Math.random() - 0.5) * 40, y: e.y - 6,
            vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
            life: 0.7 + Math.random() * 0.6, max: 1.3, s: 3 + Math.random() * 6,
            c: Math.random() < 0.5 ? COL.dust : 0x9a8f7c,
          });
        }
      }
    }

    function reset() {
      rings.forEach((r) => fxG.removeChild(r.g)); rings.length = 0;
      flashes.forEach((f) => fxG.removeChild(f.g)); flashes.length = 0;
      dust.length = 0; shake = 0;
    }

    // ------------------------------------------------------------- update
    const th2 = () => -model.wheelAngle * (CFG.Z_WHEEL_PINION / CFG.Z_INTER_GEAR);

    function update(dt) {
      time += dt;
      const flow = 0.35 + 0.9 * Math.min(1.6, model.rpm / 45);

      // mechanism transforms — every angle comes from the shared model
      wheel.rotation = model.wheelAngle;
      gears.G1.obj.rotation = model.wheelAngle + gears.G1.bake;
      const a2 = th2();
      gears.G2.obj.rotation = a2 + gears.G2.bake;
      gears.G3.obj.rotation = a2 + gears.G3.bake;
      gears.G4.obj.rotation = model.camAngle + gears.G4.bake;
      camGroup.rotation = model.camAngle;
      lever.rotation = -model.theta;
      rollerSpin.rotation = model.rollerSpin;
      meshDots.forEach((d, i) => {
        const k = 1 + 0.25 * Math.sin(time * 6 + i * 2);
        d.scale.set(k);
      });

      // ---- water particles ----
      waterG.clear();
      for (const p of wp) {
        if (p.kind === 'flume') {
          p.d += p.sp * flow * dt;
          const a = pathAt(p.d), b = pathAt(p.d - 6);
          waterG.lineStyle(3.4, COL.waterLight, 0.85);
          waterG.moveTo(b.x, b.y - 2); waterG.lineTo(a.x, a.y - 2);
          waterG.finishPoly();
        } else if (p.kind === 'arc') {
          p.cd -= dt * flow;
          if (p.cd <= 0) {
            p.x = 252; p.y = 404;
            p.vx = 26 + Math.random() * 46; p.vy = 30 + Math.random() * 90;
            p.cd = 0.12 + Math.random() * 0.2;
          }
          p.vy += 950 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.y >= 448 && p.x > 232 && p.x < 292) {
            spawnSplash(p.x, 450, 3, flow);
            p.cd = 0.2; p.x = 252; p.y = 404;
          }
          waterG.beginFill(COL.foam, 0.9);
          waterG.drawCircle(p.x, p.y, 2.6); waterG.endFill();
        } else if (p.kind === 'splash') {
          if (p.life > 0) {
            p.life -= dt;
            p.vy += 1500 * dt;
            p.x += p.vx * dt; p.y += p.vy * dt;
            const al = Math.max(0, p.life / p.max);
            waterG.beginFill(COL.foam, 0.8 * al);
            waterG.drawCircle(p.x, p.y, p.s * (0.5 + al * 0.5));
            waterG.endFill();
          }
        } else if (p.kind === 'tail') {
          p.x -= p.sp * flow * dt;
          if (p.x < 106) { p.x = 516; p.y = 754 + Math.random() * 34; }
          waterG.lineStyle(2.2, COL.waterLight, 0.5);
          waterG.moveTo(p.x, p.y); waterG.lineTo(p.x + p.len, p.y);
          waterG.finishPoly();
        } else if (p.kind === 'drip') {
          p.y += p.vy * flow * dt;
          if (p.y > 748) { p.y = 700 + Math.random() * 30; p.x = GEO.O1.x - 70 + Math.random() * 140; }
          waterG.beginFill(COL.waterLight, 0.7);
          waterG.drawCircle(p.x, p.y, 2.2); waterG.endFill();
        }
      }
      // moving surface glints on the tailrace
      tailStreaks.clear();
      tailStreaks.lineStyle(2, 0xbfe9ff, 0.35);
      for (let i = 0; i < 10; i++) {
        const y = 756 + i * 4;
        const off = ((time * (40 + i * 6) * flow) % 120);
        for (let x = 110 - off; x < 520; x += 120) {
          tailStreaks.moveTo(x, y); tailStreaks.lineTo(x + 26, y);
        }
      }
      tailStreaks.finishPoly();

      // ---- impact rings / flashes / dust ----
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]; r.t += dt;
        const u = r.t / r.dur;
        if (u >= 1) { fxG.removeChild(r.g); rings.splice(i, 1); continue; }
        r.g.clear();
        const rad = 12 + 86 * (1 - Math.pow(1 - u, 2));
        r.g.lineStyle(5 * (1 - u) + 1, 0xffe6b0, 0.85 * (1 - u));
        r.g.drawCircle(0, 0, rad);
        r.g.lineStyle(2, 0xff8a5a, 0.6 * (1 - u));
        r.g.drawCircle(0, 0, rad * 0.62);
      }
      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i]; f.t += dt;
        const u = f.t / f.dur;
        if (u >= 1) { fxG.removeChild(f.g); flashes.splice(i, 1); continue; }
        f.g.clear();
        f.g.beginFill(0xfff2c8, 0.5 * (1 - u));
        f.g.drawCircle(0, 0, 26 * (1 + u * 1.6)); f.g.endFill();
      }
      dustG.clear();
      for (let i = dust.length - 1; i >= 0; i--) {
        const d = dust[i];
        d.life -= dt;
        if (d.life <= 0) { dust.splice(i, 1); continue; }
        d.vy += 520 * dt;
        d.x += d.vx * dt; d.y += d.vy * dt;
        d.vx *= (1 - 1.6 * dt);
        const al = Math.min(1, d.life / 0.5);
        dustG.beginFill(d.c, 0.75 * al);
        dustG.drawCircle(d.x, d.y, d.s * (0.6 + al * 0.6));
        dustG.endFill();
      }

      // ---- screen shake + letterbox fit ----
      shake *= Math.exp(-dt * 7);
      const ox = (Math.random() - 0.5) * shake;
      const oy = (Math.random() - 0.5) * shake;
      world.position.set(fit.x + ox, fit.y + oy);
      world.scale.set(fit.s);
    }

    return {
      update, resize, reset, handleFx,
      setPitchVisible(v) { showPitch = v; Object.values(gears).forEach((g) => (g.pitch.visible = v)); },
      setLabelsVisible(v) { showLabels = v; labels.forEach((t) => (t.visible = v)); },
    };
  };
})(typeof self !== 'undefined' ? self : globalThis);
