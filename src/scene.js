// =============================================================
// PixiJS v8 + pixi-viewport 场景：平面绘制、动态分区/床位/动线、交互
// 逻辑坐标单位为米（plan.js）；矢量层放在 scale=U(10) 的 planRoot 中，
// 文字层使用像素世界坐标并按 DPR 高分辨率栅格，保证缩放前文字清晰。
// =============================================================
import { Application, Container, Graphics, Text, Sprite, Texture } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import {
  plan,
  PLAN_SIZE,
  ROOMS,
  CORRIDOR_GEOM,
  FIXTURES,
  NURSE_PARTITIONS,
  NURSE_ROOM_LABELS,
  LEVEL_BY_RANK,
  ZONE_STYLE,
  pointInRect,
} from './plan.js';

const U = 10; // 1 米 = 10 个 Pixi 世界像素
const PLAN_GRAPH_EDGE = plan.graph.edgeGeom;
const FONT_STACK = '"Microsoft YaHei","PingFang SC","Hiragino Sans GB","Noto Sans CJK SC",system-ui,-apple-system,sans-serif';
const DOT_SPEED = { care: 5.5, clean: 8.5, dirty: 6.5, mixed: 9 };
const TEXT_RES = Math.min(window.devicePixelRatio || 1, 2);

function makeDotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(24, 24, 2, 24, 24, 24);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 48, 48);
  return Texture.from(c);
}

export class Scene {
  constructor(mount, callbacks = {}) {
    this.mount = mount;
    this.onPick = callbacks.onPick || (() => {});
    this.onHover = callbacks.onHover || (() => {});
    this.motions = [];
    this.isoRings = [];
    this.pulseT = 0;
    this._ro = null;
    this.ready = this._init();
  }

  async _init() {
    const w0 = this.mount.clientWidth || 900;
    const h0 = this.mount.clientHeight || 640;

    this.app = new Application();
    await this.app.init({
      resizeTo: this.mount,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      backgroundAlpha: 0,
      preference: 'webgl',
    });
    this.mount.appendChild(this.app.canvas);
    this.app.canvas.style.display = 'block';
    this.app.canvas.style.touchAction = 'none';

    this.viewport = new Viewport({
      screenWidth: w0,
      screenHeight: h0,
      worldWidth: PLAN_SIZE.w * U,
      worldHeight: PLAN_SIZE.h * U,
      events: this.app.renderer.events,
      passiveWheel: false,
    });
    this.viewport
      .drag()
      .pinch()
      .wheel()
      .decelerate()
      .clampZoom({ minScale: 0.2, maxScale: 10 });
    this.app.stage.addChild(this.viewport);

    // world：视口内容的像素坐标空间；planRoot 把米坐标放大 U 倍
    this.world = new Container();
    this.viewport.addChild(this.world);
    this.planRoot = new Container();
    this.planRoot.scale.set(U);
    this.world.addChild(this.planRoot);

    this.floorG = new Graphics();
    this.zoneG = new Graphics();
    this.heatG = new Graphics();
    this.routeG = new Graphics();
    this.fixtureG = new Graphics();
    this.wallG = new Graphics();
    this.bedG = new Graphics();
    this.pulseG = new Graphics();
    this.selG = new Graphics();
    this.dotLayer = new Container();
    this.planRoot.addChild(
      this.floorG, this.zoneG, this.heatG, this.routeG, this.fixtureG,
      this.wallG, this.bedG, this.pulseG, this.selG, this.dotLayer,
    );
    // 文字层在像素空间（不随 U 缩放），坐标/字号自行 ×U
    this.labelLayer = new Container();
    this.world.addChild(this.labelLayer);

    this.dotTex = makeDotTexture();
    this._buildStatic();

    // 交互：viewport 的 clicked 已按拖拽阈值区分点击/平移
    this.viewport.on('clicked', (e) => {
      const room = this._pick(e.world.x / U, e.world.y / U);
      this.onPick(room ? room.id : null);
    });
    this.viewport.on('pointermove', (e) => {
      const p = this.viewport.toWorld(e.global);
      const room = this._pick(p.x / U, p.y / U);
      this.app.canvas.style.cursor = room ? 'pointer' : 'grab';
      const ne = e.nativeEvent;
      this.onHover(room ? room.id : null, ne ? ne.clientX : 0, ne ? ne.clientY : 0);
    });
    this.viewport.on('drag-start', () => {
      this.app.canvas.style.cursor = 'grabbing';
      this.onHover?.(null, 0, 0);
    });
    this.viewport.on('drag-end', () => {
      this.app.canvas.style.cursor = 'grab';
    });

    this.app.ticker.add((tk) => this._frame(Math.min(tk.deltaMS / 1000, 0.05)));

    this._ro = new ResizeObserver(() => {
      const w = this.mount.clientWidth;
      const h = this.mount.clientHeight;
      if (w > 0 && h > 0) this.viewport.resize(w, h, PLAN_SIZE.w * U, PLAN_SIZE.h * U);
    });
    this._ro.observe(this.mount);

    this.fit();
    this._ready = true;
  }

  // ---------------- 文字（像素空间） ----------------
  _addLabel(text, mx, my, opts = {}) {
    const { size = 1.8, color = '#334155', weight = '700', alpha = 1, halo = true } = opts;
    const px = size * U;
    const t = new Text({
      text,
      resolution: TEXT_RES,
      style: {
        fontFamily: FONT_STACK,
        fontSize: px,
        fill: color,
        fontWeight: weight,
        align: 'center',
        lineHeight: px * 1.2,
        ...(halo ? { stroke: { color: '#ffffff', width: Math.max(1.2, px * 0.16), join: 'round' } } : {}),
      },
    });
    t.anchor.set(0.5);
    t.position.set(mx * U, my * U);
    t.alpha = alpha;
    this.labelLayer.addChild(t);
    return t;
  }

  // ---------------- 静态平面（米坐标） ----------------
  _buildStatic() {
    const g = this.floorG;
    g.rect(-8, -8, PLAN_SIZE.w + 16, PLAN_SIZE.h + 16).fill({ color: '#dfe6f0' });
    g.rect(0, 0, PLAN_SIZE.w, PLAN_SIZE.h).fill({ color: '#f3f6fb' });

    g.rect(0, 0, 8, PLAN_SIZE.h).fill({ color: '#e9eef6' });
    g.rect(PLAN_SIZE.w - 8, 0, 8, PLAN_SIZE.h).fill({ color: '#e9eef6' });

    g.rect(0, CORRIDOR_GEOM.clean.band[0], PLAN_SIZE.w, CORRIDOR_GEOM.clean.band[1] - CORRIDOR_GEOM.clean.band[0])
      .fill({ color: CORRIDOR_GEOM.clean.color });
    g.rect(0, CORRIDOR_GEOM.dirty.band[0], PLAN_SIZE.w, CORRIDOR_GEOM.dirty.band[1] - CORRIDOR_GEOM.dirty.band[0])
      .fill({ color: CORRIDOR_GEOM.dirty.color });

    for (const r of ROOMS) {
      const [x0, y0, x1, y1] = r.rect;
      const fill = r.kind === 'ward' ? '#fdfefe' : r.kind === 'nurse' ? '#f8fafc' : '#f7efe3';
      g.rect(x0, y0, x1 - x0, y1 - y0).fill({ color: fill });
    }

    this._buildFixtures();
    this._buildWallsAndDoors();
    this._buildLabels();
  }

  _buildFixtures() {
    const fg = this.fixtureG;
    for (const f of FIXTURES) {
      const [x0, y0, x1, y1] = f.rect;
      const w = x1 - x0;
      const h = y1 - y0;
      let fill = '#dbe4f0';
      let stroke = '#64748b';
      if (f.type === 'lift-dirty' || f.type === 'exit-dirty') { fill = '#e7d3ba'; stroke = '#a16207'; }
      if (f.type === 'lobby') { fill = '#dcfce7'; stroke = '#4d9b72'; }
      if (f.type === 'counter') { fill = '#38bdf8'; stroke = '#0369a1'; }
      if (f.type === 'stairs') { fill = '#e2e8f0'; stroke = '#94a3b8'; }
      fg.roundRect(x0, y0, w, h, 0.35).fill({ color: fill, alpha: 0.95 }).stroke({ width: 0.22, color: stroke });
      if (f.type === 'stairs') {
        for (let y = y0 + 1.6; y < y1 - 0.6; y += 1.5) {
          fg.moveTo(x0 + 0.8, y).lineTo(x1 - 0.8, y).stroke({ width: 0.14, color: '#94a3b8', alpha: 0.9 });
        }
      }
      if (f.type === 'lift-clean' || f.type === 'lift-dirty') {
        const mx = (x0 + x1) / 2;
        fg.moveTo(mx, y0 + 0.8).lineTo(mx, y1 - 0.8).stroke({ width: 0.16, color: stroke, alpha: 0.8 });
        fg.moveTo(x0 + 0.9, (y0 + y1) / 2).lineTo(mx - 0.4, (y0 + y1) / 2).stroke({ width: 0.14, color: stroke, alpha: 0.8 });
        fg.moveTo(x1 - 0.9, (y0 + y1) / 2).lineTo(mx + 0.4, (y0 + y1) / 2).stroke({ width: 0.14, color: stroke, alpha: 0.8 });
      }
      if (f.type === 'counter') {
        fg.roundRect(x0 + 1.2, y0 + 0.5, w - 2.4, h - 1.0, 0.3).stroke({ width: 0.14, color: '#e0f2fe', alpha: 0.9 });
      }
    }
  }

  _buildWallsAndDoors() {
    const wg = this.wallG;
    for (const r of ROOMS) {
      const [x0, y0, x1, y1] = r.rect;
      wg.rect(x0, y0, x1 - x0, y1 - y0).stroke({ width: 0.34, color: '#3f4a5c', alpha: 0.95, join: 'miter' });
    }
    wg.rect(0, 0, PLAN_SIZE.w, PLAN_SIZE.h).stroke({ width: 0.9, color: '#1f2a3d', join: 'miter' });

    for (const p of NURSE_PARTITIONS) {
      wg.moveTo(p.x1, p.y1).lineTo(p.x2, p.y2).stroke({ width: 0.24, color: '#64748b', alpha: 0.9 });
    }

    for (const r of ROOMS) {
      const [rx0, ry0, rx1, ry1] = r.rect;
      for (const d of r.doors) {
        const wide = d.id === 'NU-c';
        const cutLen = wide ? 7.2 : 2.0;
        const horizWall = Math.abs(d.y - ry0) < 0.01 || Math.abs(d.y - ry1) < 0.01;
        const cutColor = d.corridor === 'C' ? CORRIDOR_GEOM.clean.color : CORRIDOR_GEOM.dirty.color;
        if (horizWall) {
          wg.moveTo(d.x - cutLen / 2, d.y).lineTo(d.x + cutLen / 2, d.y)
            .stroke({ width: 0.95, color: cutColor, cap: 'butt' });
        } else {
          wg.moveTo(d.x, d.y - cutLen / 2).lineTo(d.x, d.y + cutLen / 2)
            .stroke({ width: 0.95, color: cutColor, cap: 'butt' });
        }
        if (wide) continue;

        const interiorBelow = Math.abs(d.y - ry0) < 0.01;
        const hingeX = d.x - 0.85;
        const hingeY = d.y;
        const openAng = interiorBelow ? Math.PI / 3.2 : -Math.PI / 3.2;
        const leafLen = 1.7;
        const ex = hingeX + Math.cos(openAng) * leafLen;
        const ey = hingeY + Math.sin(openAng) * leafLen;
        wg.arc(hingeX, hingeY, leafLen, 0, openAng, openAng < 0).stroke({ width: 0.1, color: '#94a3b8', alpha: 0.9 });
        wg.moveTo(hingeX, hingeY).lineTo(ex, ey).stroke({ width: 0.16, color: '#5b6b82', alpha: 0.95, cap: 'round' });
      }
    }

    // 指北针
    wg.moveTo(132, 9.5).lineTo(132, 17).stroke({ width: 0.22, color: '#334155', cap: 'round' });
    wg.moveTo(132, 8.2).lineTo(130.9, 10.4).lineTo(133.1, 10.4).closePath().fill({ color: '#334155' });
    // 比例尺
    wg.moveTo(1.2, 67.6).lineTo(7.2, 67.6).stroke({ width: 0.25, color: '#334155' });
    wg.moveTo(1.2, 67.0).lineTo(1.2, 68.2).stroke({ width: 0.25, color: '#334155' });
    wg.moveTo(7.2, 67.0).lineTo(7.2, 68.2).stroke({ width: 0.25, color: '#334155' });
  }

  _buildLabels() {
    this._addLabel('清洁走廊 · 医护主廊', 104, 27.1, { size: 2.0, color: '#71809a', weight: '800' });
    this._addLabel('污物通道 · 污廊', 52, 63.9, { size: 2.0, color: '#9a6b3f', weight: '800' });

    for (const r of ROOMS) {
      const [x0, y0, x1, y1] = r.rect;
      const cx = (x0 + x1) / 2;
      if (r.kind === 'ward') {
        const northSide = r.wing === '北翼';
        this._addLabel(r.name, cx, northSide ? y0 + 1.7 : y0 + 1.9, { size: 1.95, color: '#2b3a52', weight: '800' });
        this._addLabel(`${r.beds} 床`, cx, northSide ? y1 - 1.9 : y1 - 1.7, { size: 1.35, color: '#8a97ab', weight: '600' });
      } else if (r.kind === 'service') {
        this._addLabel(r.name, cx, (y0 + y1) / 2 + 0.1, { size: 1.55, color: '#8a6a45', weight: '700' });
      }
    }
    for (const l of NURSE_ROOM_LABELS) {
      this._addLabel(l.text, l.x, l.y, { size: l.big ? 2.5 : 1.7, color: l.big ? '#0369a1' : '#52607a', weight: l.big ? '900' : '600' });
    }
    for (const f of FIXTURES) {
      if (f.type === 'counter') continue;
      const size = f.name.length > 4 ? 1.35 : 1.6;
      this._addLabel(f.name, f.at[0], f.at[1] + (f.type === 'lift-dirty' ? 1.9 : 0), {
        size, color: f.type === 'lift-dirty' || f.type === 'exit-dirty' ? '#7c4a12' : '#475569', weight: '700',
      });
    }
    this._addLabel('N', 132, 6.6, { size: 1.9, color: '#334155', weight: '900', halo: false });
    this._addLabel('8 m', 4.2, 65.9, { size: 1.25, color: '#5b6b82', weight: '700' });
  }

  // ---------------- 动态更新 ----------------
  update(derived, state) {
    this._derived = derived;
    this._state = state;
    this._drawZones(derived);
    this._drawHeat(derived);
    this._drawRoutes(derived, state);
    this._drawBeds(derived);
    this._drawSelection(derived, state);
    this._rebuildDots(derived, state);
  }

  _drawZones(derived) {
    const g = this.zoneG;
    g.clear();
    for (const w of derived.wardViews) {
      const z = ZONE_STYLE[w.zone];
      const [x0, y0, x1, y1] = w.rect;
      g.rect(x0, y0, x1 - x0, y1 - y0).fill({ color: z.fill, alpha: z.fillAlpha });
      if (w.zone === 'isolation') {
        g.rect(x0 - 0.15, y0 - 0.15, x1 - x0 + 0.3, y1 - y0 + 0.3)
          .stroke({ width: 1.1, color: z.stroke, alpha: 0.28 });
        g.rect(x0, y0, x1 - x0, y1 - y0).stroke({ width: 0.5, color: z.stroke, alpha: 0.95 });
      } else if (w.zone === 'buffer') {
        g.rect(x0, y0, x1 - x0, y1 - y0).stroke({ width: 0.3, color: z.stroke, alpha: 0.85 });
      } else {
        g.rect(x0, y0, x1 - x0, y1 - y0).stroke({ width: 0.16, color: z.stroke, alpha: 0.45 });
      }
    }
    if (derived.zoneById.get('NURSE') === 'buffer') {
      const r = ROOMS.find((x) => x.id === 'NURSE').rect;
      g.rect(r[0], r[1], r[2] - r[0], r[3] - r[1])
        .fill({ color: ZONE_STYLE.buffer.fill, alpha: ZONE_STYLE.buffer.fillAlpha })
        .stroke({ width: 0.3, color: ZONE_STYLE.buffer.stroke, alpha: 0.8 });
    }
  }

  _drawHeat(derived) {
    const g = this.heatG;
    g.clear();
    for (const fam of ['care', 'clean', 'dirty', 'mixed']) {
      const map = derived.loads[fam];
      if (!map || map.size === 0) continue;
      const color = derived.familyMeta[fam].color;
      for (const [key, load] of map) {
        const e = PLAN_GRAPH_EDGE.get(key);
        if (!e) continue;
        // 只在走廊中心线段上画流量热力，门洞短边不画，避免节点色斑
        if (e.layer === 'doorC' || e.layer === 'doorD') continue;
        const width = Math.min(2.6, 0.4 + load * 0.035);
        const alpha = Math.min(0.22, 0.06 + load * 0.0016);
        g.moveTo(e.a.x, e.a.y).lineTo(e.b.x, e.b.y)
          .stroke({ width, color, alpha, cap: 'butt' });
      }
    }
  }

  _drawRoutes(derived, state) {
    const g = this.routeG;
    g.clear();
    const sel = state.selectedId;
    for (const r of derived.routes) {
      const meta = derived.familyMeta[r.family];
      const emphasized = sel && r.wardId === sel;
      const dimmed = sel && r.wardId !== sel;
      const alpha = emphasized ? 1 : dimmed ? 0.2 : 0.6;
      const width = emphasized ? 0.4 : 0.22;
      const trace = () => {
        g.moveTo(r.points[0].x, r.points[0].y);
        for (let i = 1; i < r.points.length; i++) g.lineTo(r.points[i].x, r.points[i].y);
      };
      trace();
      g.stroke({ width: width + 0.2, color: '#ffffff', alpha: alpha * 0.45, cap: 'round', join: 'round' });
      trace();
      g.stroke({ width, color: meta.color, alpha, cap: 'round', join: 'round' });
    }
  }

  _drawBeds(derived) {
    const g = this.bedG;
    g.clear();
    this.isoRings = [];
    let ringIdx = 0;
    for (const b of derived.beds) {
      const lv = LEVEL_BY_RANK[b.rank];
      const x = b.x - b.w / 2;
      const y = b.y - b.h / 2;
      g.roundRect(x + 0.07, y + 0.12, b.w, b.h, 0.3).fill({ color: '#0f172a', alpha: 0.16 });
      g.roundRect(x, y, b.w, b.h, 0.3).fill({ color: lv.color, alpha: 0.96 });
      g.roundRect(x, y, b.w, b.h, 0.3).stroke({
        width: 0.12, color: b.iso ? '#ffffff' : '#1f2937', alpha: b.iso ? 0.95 : 0.35,
      });
      g.roundRect(x + 0.14, y + 0.16, b.w - 0.28, 0.52, 0.18).fill({ color: '#ffffff', alpha: 0.6 });
      if (b.near && !b.iso) {
        g.roundRect(x - 0.22, y - 0.22, b.w + 0.44, b.h + 0.44, 0.42)
          .stroke({ width: 0.16, color: '#f59e0b', alpha: 0.95 });
      }
      if (b.iso) this.isoRings.push({ b, idx: ringIdx++ });
    }
  }

  _drawSelection(derived, state) {
    const g = this.selG;
    g.clear();
    this.pulseG.clear();
    if (!state.selectedId) return;
    const w = derived.wardViewById.get(state.selectedId) || plan.roomViewById.get(state.selectedId);
    if (!w) return;
    const [x0, y0, x1, y1] = w.rect;
    g.rect(x0 - 0.35, y0 - 0.35, x1 - x0 + 0.7, y1 - y0 + 0.7).stroke({ width: 1.5, color: '#facc15', alpha: 0.35 });
    g.rect(x0 - 0.1, y0 - 0.1, x1 - x0 + 0.2, y1 - y0 + 0.2).stroke({ width: 0.6, color: '#facc15', alpha: 0.95 });

    const pts = w.dirtyPoints;
    if (pts && pts.length > 1) {
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.stroke({ width: 1.0, color: '#ffffff', alpha: 0.65, cap: 'round', join: 'round' });
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.stroke({ width: 0.46, color: '#dc2626', alpha: 0.98, cap: 'round', join: 'round' });
      const end = pts[pts.length - 1];
      g.circle(end.x, end.y, 0.95).fill({ color: '#dc2626' }).stroke({ width: 0.28, color: '#ffffff' });
      g.circle(pts[0].x, pts[0].y, 0.55).fill({ color: '#ffffff' }).stroke({ width: 0.25, color: '#dc2626' });
    }
  }

  _rebuildDots(derived, state) {
    const old = this.dotLayer.removeChildren();
    for (const s of old) s.destroy();
    this.motions = [];
    for (const r of derived.routes) {
      const meta = derived.familyMeta[r.family];
      const count = r.weight >= 20 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const sprite = new Sprite(this.dotTex);
        sprite.anchor.set(0.5);
        sprite.width = 1.15;
        sprite.height = 1.15;
        sprite.tint = meta.color;
        this.dotLayer.addChild(sprite);
        const cum = [0];
        for (let i = 1; i < r.points.length; i++) {
          cum.push(cum[i - 1] + Math.hypot(r.points[i].x - r.points[i - 1].x, r.points[i].y - r.points[i - 1].y));
        }
        const total = cum[cum.length - 1] || 1;
        this.motions.push({
          sprite, pts: r.points, cum, total,
          d: (total * ((k / count) + (Number(String(r.wardId).replace(/\D/g, '')) || 0) * 0.07)) % total,
          speed: DOT_SPEED[r.family] || 7,
          dim: state.selectedId && r.wardId !== state.selectedId,
        });
      }
    }
  }

  _frame(dt) {
    this.pulseT += dt;
    const pg = this.pulseG;
    pg.clear();
    for (const { b, idx } of this.isoRings) {
      const ph = this.pulseT * 2.6 + idx * 0.65;
      const wave = (Math.sin(ph) + 1) / 2;
      const expand = 0.26 + wave * 0.22;
      const alpha = 0.45 + wave * 0.4;
      const x = b.x - b.w / 2 - expand;
      const y = b.y - b.h / 2 - expand;
      pg.roundRect(x, y, b.w + expand * 2, b.h + expand * 2, 0.5)
        .stroke({ width: 0.2, color: '#ff2d78', alpha });
    }
    for (const m of this.motions) {
      m.d = (m.d + m.speed * dt) % m.total;
      let i = 0;
      while (i < m.cum.length - 2 && m.cum[i + 1] < m.d) i++;
      const segLen = m.cum[i + 1] - m.cum[i] || 1;
      const t = Math.min(1, Math.max(0, (m.d - m.cum[i]) / segLen));
      const p0 = m.pts[i];
      const p1 = m.pts[i + 1];
      m.sprite.position.set(p0.x + (p1.x - p0.x) * t, p0.y + (p1.y - p0.y) * t);
      m.sprite.alpha = m.dim ? 0.35 : 1;
    }
  }

  _pick(x, y) {
    for (let i = ROOMS.length - 1; i >= 0; i--) {
      if (pointInRect(x, y, ROOMS[i].rect, 0.4)) return ROOMS[i];
    }
    return null;
  }

  // ---------------- 视口控制（参数为米） ----------------
  fit() {
    if (!this.viewport) return;
    this.viewport.fit(true);
    this.viewport.moveCenter((PLAN_SIZE.w * U) / 2, (PLAN_SIZE.h * U) / 2);
  }
  zoomBy(f) {
    if (!this.viewport) return;
    const s = this.viewport.scale.x;
    this.viewport.setZoom(Math.min(10, Math.max(0.2, s * f)), true);
  }
  focusAt(mx, my) {
    if (!this.viewport) return;
    const z = Math.max(this.viewport.scale.x, 1.6);
    this.viewport.setZoom(z, true);
    this.viewport.moveCenter(mx * U, my * U);
  }

  destroy() {
    this._ro?.disconnect();
    this.app?.destroy({ removeView: true }, { children: true });
  }
}

export async function createScene(mount, callbacks) {
  const scene = new Scene(mount, callbacks);
  await scene.ready;
  return scene;
}
