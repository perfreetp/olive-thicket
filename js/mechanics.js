/*
 * 水碓 (water-powered trip hammer) — kinematics & dynamics core.
 * Pure logic, no DOM / Pixi dependency so it can be unit-checked in Node.
 *
 * Convention: world coordinates are pixels with y DOWN (same as Pixi).
 * Angles are radians; positive rotation is CLOCKWISE on screen
 * (Pixi `rotation` semantics).
 *
 * Power train (all geometry computed from tooth counts + module):
 *   water wheel shaft O1 : G1 z=20 (pinion)  r = m*z/2 = 60
 *   intermediate shaft O2: G2 z=40 (gear)     r = 120   <- external mesh 1
 *                          G3 z=16 (pinion)    r = 48    (rigidly coaxial)
 *   cam shaft O3 = C     : G4 z=48 (gear)     r = 144   <- external mesh 2
 * Total reduction cam/wheel = (20/40)*(16/48) = 1/6.
 * Each external mesh reverses rotation direction; two meshes => cam turns
 * the same visual direction as the water wheel, at 1/6 the speed.
 */
(function (root, factory) {
  const API = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.WTH = root.WTH || {};
  if (root.WTH) root.WTH.Mechanics = API;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mod = (a, n) => ((a % n) + n) % n;
  const deg = (r) => (r * 180) / Math.PI;

  // ---------------------------------------------------------------- constants
  const CFG = {
    WORLD_W: 1280,
    WORLD_H: 860,
    GROUND_Y: 802,
    PX_PER_M: 220,            // scene scale for physical read-outs
    G: 9.81 * 220,            // gravity in px/s^2 (~2158)

    MODULE: 6,                // gear module (px per tooth pitch diameter unit)
    Z_WHEEL_PINION: 20,       // G1 on water-wheel shaft
    Z_INTER_GEAR: 40,         // G2 on intermediate shaft
    Z_INTER_PINION: 16,       // G3 on intermediate shaft
    Z_CAM_GEAR: 48,           // G4 on cam shaft

    WHEEL_R: 150,             // water wheel radius
    WHEEL_PADDLES: 16,

    // centre-to-centre directions of the two meshes (screen angle, rad)
    BETA_1: (-20 * Math.PI) / 180,   // O1 -> O2
    BETA_2: (35 * Math.PI) / 180,    // O2 -> O3 (cam centre C)
    CAM_CENTER: { x: 648, y: 628 },

    CAM_BASE_R: 88,           // cam base-circle radius (surface)
    ROLLER_R: 14,             // follower roller radius
    LEVER_CONTACT_A: 110,     // pivot -> roller axle distance along beam
    LEVER_CONTACT_Y: 12,      // roller axle offset below the beam axis
    LEVER_HEAD_L: 280,        // pivot -> hammer-head axis along beam
    HEAD_MC: { x: 280, y: 98 },      // hammer assembly mass centre (beam-local)
    HEAD_TIP_Y: 150,          // lowest striking point, beam-local y

    THETA_MAX: 0.30,          // max lever lift angle (~17.2 deg)
    P_RISE0: 0.55,            // cam phase where the rise flank starts
    RISE_A: 1.75,             // rise angular span (~100 deg, cycloidal)
    DWELL_A: 0.10,            // top dwell before release
    P_INIT: 0.10,             // initial cycle phase (just before first rise)

    M_HEAD: 95,               // kg, hammer head + shank
    M_BEAM: 25,               // kg, timber lever
    BEAM_L: 300,              // px, beam length used for its inertia

    CONTACT_DT: 0.022,        // stone-on-stone contact duration (s)
    DEFAULT_RPM: 42,
    RPM_MIN: 0,
    RPM_MAX: 120,
    AUTO_START: 12,
    AUTO_MAX: 96,
    AUTO_RATE: 2.0,           // rpm per second during auto ramp
    MANUAL_SLEW: 45,          // rpm/s smoothing for slider changes
  };

  // ------------------------------------------------------------- derived geo
  const pitchR = (z) => (CFG.MODULE * z) / 2;
  const R1 = pitchR(CFG.Z_WHEEL_PINION);  // 60
  const R2 = pitchR(CFG.Z_INTER_GEAR);    // 120
  const R3 = pitchR(CFG.Z_INTER_PINION);  // 48
  const R4 = pitchR(CFG.Z_CAM_GEAR);      // 144

  const dirOf = (a) => ({ x: Math.cos(a), y: Math.sin(a) });
  const D12 = CFG.MODULE * (CFG.Z_WHEEL_PINION + CFG.Z_INTER_GEAR) / 2; // 180
  const D23 = CFG.MODULE * (CFG.Z_INTER_PINION + CFG.Z_CAM_GEAR) / 2;   // 192

  // Build the chain backwards from the cam centre so the cam/follower close.
  const d23v = { x: D23 * Math.cos(CFG.BETA_2), y: D23 * Math.sin(CFG.BETA_2) };
  const O3 = { ...CFG.CAM_CENTER };                    // cam shaft == G4 centre
  const O2 = { x: O3.x - d23v.x, y: O3.y - d23v.y };
  const d12v = { x: D12 * Math.cos(CFG.BETA_1), y: D12 * Math.sin(CFG.BETA_1) };
  const O1 = { x: O2.x - d12v.x, y: O2.y - d12v.y };  // water wheel shaft

  // pitch (mesh) points — both centres' pitch circles are tangent here
  const MESH_1 = { x: O1.x + R1 * Math.cos(CFG.BETA_1), y: O1.y + R1 * Math.sin(CFG.BETA_1) };
  const MESH_2 = { x: O2.x + R3 * Math.cos(CFG.BETA_2), y: O2.y + R3 * Math.sin(CFG.BETA_2) };

  // Follower base position: roller centre directly above cam centre at
  // (CAM_BASE_R + ROLLER_R); the lever pivot sits A_DIST left and
  // CONTACT_Y above the roller axle (roller hangs under the beam).
  const A0 = { x: O3.x, y: O3.y - (CFG.CAM_BASE_R + CFG.ROLLER_R) };
  const PIVOT = { x: A0.x - CFG.LEVER_CONTACT_A,
                  y: A0.y - CFG.LEVER_CONTACT_Y };
  const MORTAR = { x: PIVOT.x + CFG.LEVER_HEAD_L, y: 706 };
  const IMPACT_Y = PIVOT.y + CFG.HEAD_TIP_Y;           // tip y at theta = 0

  // Tooth-phase bake so that at shaft angle 0 a tooth of the driver sits at
  // the mesh ray while the driven gear presents a gap. Rotation laws (below)
  // keep tooth-passing rates equal because z*|omega| matches at every mesh.
  const pitchAng = (z) => TAU / z;
  const bakeFor = (rayFromGearToMesh, z, isDriver) => {
    const p = pitchAng(z);
    if (isDriver) return mod(rayFromGearToMesh, p);           // tooth centre at ray
    return mod(rayFromGearToMesh - p / 2, p);                // gap centre at ray
  };
  const BAKE = {
    G1: bakeFor(CFG.BETA_1, CFG.Z_WHEEL_PINION, true),
    G2: bakeFor(CFG.BETA_1 + Math.PI, CFG.Z_INTER_GEAR, false),
    G3: bakeFor(CFG.BETA_2, CFG.Z_INTER_PINION, true),
    G4: bakeFor(CFG.BETA_2 + Math.PI, CFG.Z_CAM_GEAR, false),
  };

  // Kinematic ratios (sign = visual rotation direction in Pixi convention)
  const RATIO_CAM_PER_WHEEL = (CFG.Z_WHEEL_PINION * CFG.Z_INTER_PINION) /
                              (CFG.Z_INTER_GEAR * CFG.Z_CAM_GEAR); // +1/6
  const REDUCTION = 1 / RATIO_CAM_PER_WHEEL;                    // 6

  const GEO = {
    O1, O2, O3, MESH_1, MESH_2, PIVOT, A0, MORTAR, IMPACT_Y,
    RADII: { G1: R1, G2: R2, G3: R3, G4: R4 },
    OUTER: { G1: R1 + CFG.MODULE, G2: R2 + CFG.MODULE, G3: R3 + CFG.MODULE, G4: R4 + CFG.MODULE },
    ROOT: { G1: R1 - 1.25 * CFG.MODULE, G2: R2 - 1.25 * CFG.MODULE,
            G3: R3 - 1.25 * CFG.MODULE, G4: R4 - 1.25 * CFG.MODULE },
    BAKE, BETA_1: CFG.BETA_1, BETA_2: CFG.BETA_2,
    D12, D23, RATIO_CAM_PER_WHEEL, REDUCTION,
  };

  // ------------------------------------------------------- lever / cam math
  // Lever local beam coords (x along beam toward hammer head, y toward the
  // underside) -> world for lift angle theta (theta>0 = head rises).
  function leverPoint(theta, lx, ly) {
    const c = Math.cos(theta), s = Math.sin(theta);
    return { x: PIVOT.x + lx * c + ly * s,
             y: PIVOT.y - lx * s + ly * c };
  }
  const rollerCenterAt = (theta) =>
    leverPoint(theta, CFG.LEVER_CONTACT_A, CFG.LEVER_CONTACT_Y);
  const tipAt = (theta) => leverPoint(theta, CFG.LEVER_HEAD_L, CFG.HEAD_TIP_Y);

  // Radius the cam surface must have along the cam->roller ray so the roller
  // (radius ROLLER_R) touches the profile for the given lever angle. This is
  // the geometric link that makes the cam profile encode the lift curve.
  function camSurfaceRadiusAtTheta(theta) {
    const A = rollerCenterAt(theta);
    return Math.hypot(A.x - O3.x, A.y - O3.y) - CFG.ROLLER_R;
  }

  const P_RISE0 = CFG.P_RISE0;
  const P_RISE_END = CFG.P_RISE0 + CFG.RISE_A;
  const P_REL = P_RISE_END + CFG.DWELL_A;            // release phase

  // Cycloidal rise: zero velocity AND zero acceleration at both ends, so the
  // hammer reaches the apex at rest and is released with zero angular speed.
  function riseShape(u) {
    u = clamp(u, 0, 1);
    return u - Math.sin(TAU * u) / TAU;
  }
  // Commanded lever angle while the cam profile drives the follower.
  function thetaFromPhase(p) {
    p = mod(p, TAU);
    if (p >= CFG.P_RISE0 && p <= P_RISE_END) {
      return CFG.THETA_MAX * riseShape((p - CFG.P_RISE0) / CFG.RISE_A);
    }
    if (p > P_RISE_END && p <= P_REL) return CFG.THETA_MAX; // top dwell
    return 0;                                              // base circle
  }
  // Cam profile radius as a function of cycle phase (used to carve the cam).
  function camRadiusAtPhase(p) {
    return camSurfaceRadiusAtTheta(thetaFromPhase(p));
  }

  // Body-local polar angle of a schedule phase on the carved cam. The cam
  // group rotates by camAngle (= unwrapped shaft angle); the follower ray is
  // world-up (-PI/2). Profile was therefore sampled with this mapping.
  function bodyAlphaForPhase(p) {
    return mod(CFG.P_INIT - Math.PI / 2 - p, TAU);
  }

  // Physical inertia of lever+head about the pivot (kg*px^2).
  const I_HEAD = CFG.M_HEAD * (CFG.HEAD_MC.x ** 2 + CFG.HEAD_MC.y ** 2);
  const I_BEAM = (CFG.M_BEAM * CFG.BEAM_L ** 2) / 3;
  const INERTIA = I_HEAD + I_BEAM;
  const R_TIP = Math.hypot(CFG.LEVER_HEAD_L, CFG.HEAD_TIP_Y); // px per rad

  // Gravity angular acceleration of the lever at angle theta (rad/s^2).
  function pendulumAlpha(theta) {
    const c = Math.cos(theta), s = Math.sin(theta);
    const torque = -CFG.G * (
      CFG.M_HEAD * (CFG.HEAD_MC.x * c + CFG.HEAD_MC.y * s) +
      CFG.M_BEAM * (CFG.BEAM_L / 2) * c
    );
    return torque / INERTIA;
  }

  // ------------------------------------------------------------------ model
  class DriveModel {
    constructor() { this.reset(); }

    reset() {
      this.targetRpm = CFG.DEFAULT_RPM;
      this.rpm = 0;                 // smoothed actual water-wheel rpm
      this.auto = false;
      this.autoT = 0;
      this.running = true;

      this.clock = 0;               // sim seconds (only advances while running)
      this.wheelAngle = 0;          // accumulated theta_w (rad, + clockwise)
      this.camAngle = 0;            // accumulated cam-shaft theta_c = theta_w/6
      this.phase = mod(CFG.P_INIT, TAU);

      this.state = 'driven';        // 'driven' | 'fall' | 'rest'
      this.theta = 0;               // current lever angle
      this.fall = null;             // { omega, t }

      this.strikes = 0;
      this.peakKN = 0;
      this.forceLiveKN = 0;         // instantaneous contact pulse
      this.forceDisplayKN = 0;      // smoothed gauge read-out (decays)
      this.impactInfo = null;       // { vTip, peakKN, energyJ, t }
      this.forcePulse = null;       // { t, dur, peak }

      this.fx = [];                 // drained by the scene each frame
      this._nextRiseU = CFG.P_RISE0;           // unwrapped phase thresholds
      this._nextReleaseU = P_REL;
      this.rollerSpin = 0;
    }

    setSliderRpm(v) {
      this.targetRpm = clamp(Number(v) || 0, CFG.RPM_MIN, CFG.RPM_MAX);
      this.auto = false;           // manual control takes over
    }
    toggleAuto() {
      this.auto = !this.auto;
      if (this.auto) { this.autoT = 0; this.targetRpm = CFG.AUTO_START; }
      return this.auto;
    }
    toggleRunning() { this.running = !this.running; return this.running; }

    get camRpm() { return this.rpm * RATIO_CAM_PER_WHEEL; }
    get strikeRatePerMin() { return this.camRpm; } // one release per cam rev
    get avgPowerW() {
      if (!this.impactInfo) return 0;
      return (this.impactInfo.energyJ * this.strikeRatePerMin) / 60;
    }

    _startFall() {
      this.state = 'fall';
      // Cycloidal rise ends with zero slope => release from rest at apex.
      this.fall = { theta: CFG.THETA_MAX, omega: 0, t: 0 };
      this.theta = CFG.THETA_MAX;
    }

    _doImpact() {
      const f = this.fall;
      const omega = f.omega;                 // negative (head descending)
      const vTip = Math.abs(omega) * R_TIP / CFG.PX_PER_M;  // m/s
      const mEff = INERTIA / (R_TIP * R_TIP);                 // kg at tip
      const energyJ = 0.5 * mEff * vTip * vTip;
      const peakKN = (Math.PI / 2) * mEff * vTip / CFG.CONTACT_DT / 1000;
      this.strikes += 1;
      this.peakKN = Math.max(this.peakKN, peakKN);
      this.impactInfo = { vTip, peakKN, energyJ, t: this.clock };
      this.forcePulse = { t: 0, dur: CFG.CONTACT_DT, peak: peakKN };
      this.forceLiveKN = peakKN;
      this.forceDisplayKN = peakKN;
      this.fx.push({ type: 'impact', x: MORTAR.x, y: IMPACT_Y, peakKN,
                     strength: clamp(peakKN / 20, 0.4, 1.4), n: this.strikes });
      this.state = 'rest';
      this.theta = 0;
      this.fall = null;
    }

    update(dtRaw) {
      const dt = clamp(dtRaw, 0, 0.05);
      // force gauge decay always runs (even paused, the last pulse fades)
      if (this.forcePulse) {
        this.forcePulse.t += dt;
        const u = this.forcePulse.t / this.forcePulse.dur;
        if (u >= 1) {
          this.forceLiveKN = 0;
          this.forcePulse = null;
        } else {
          this.forceLiveKN = this.forcePulse.peak * Math.sin(Math.PI * u);
        }
      }
      this.forceDisplayKN += (this.forceLiveKN - this.forceDisplayKN) *
                              Math.min(1, dt * 18);
      if (!this.running) return;

      this.clock += dt;

      // ---- speed command: auto ramp or smooth slider slew ----
      if (this.auto) {
        this.autoT += dt;
        this.targetRpm = Math.min(CFG.AUTO_MAX, CFG.AUTO_START + CFG.AUTO_RATE * this.autoT);
      }
      const slew = this.auto ? CFG.AUTO_RATE * 6 : CFG.MANUAL_SLEW;
      this.rpm += clamp(this.targetRpm - this.rpm, -slew * dt, slew * dt);

      // ---- single source of truth: wheel angle -> every shaft angle ----
      const wOmega = (this.rpm * TAU) / 60;
      this.wheelAngle += wOmega * dt;
      this.camAngle = this.wheelAngle * RATIO_CAM_PER_WHEEL;
      const pu = this.camAngle + CFG.P_INIT;     // unwrapped cycle phase
      this.phase = mod(pu, TAU);

      // roller spin (visual only, rolling on cam)
      this.rollerSpin += (this.camRpm * TAU / 60) * (CFG.CAM_BASE_R / CFG.ROLLER_R) * dt;

      // ---- phase threshold events (robust to frame hits) ----
      let guard = 0;
      while (pu >= this._nextRiseU && guard++ < 8) {
        if (this.state === 'rest') this.state = 'driven';
        this._nextRiseU += TAU;
      }
      guard = 0;
      while (pu >= this._nextReleaseU && guard++ < 8) {
        if (this.state === 'driven') this._startFall();
        this._nextReleaseU += TAU;
      }

      // ---- hammer state machine ----
      if (this.state === 'driven') {
        this.theta = thetaFromPhase(this.phase);
      } else if (this.state === 'fall') {
        const f = this.fall;
        // sub-stepped semi-implicit Euler for a stable free fall
        const steps = 4, h = dt / steps;
        for (let i = 0; i < steps; i++) {
          f.omega += pendulumAlpha(f.theta) * h;
          f.theta += f.omega * h;
          f.t += h;
          if (f.theta <= 0) { f.theta = 0; break; }
        }
        this.theta = f.theta;
        if (f.theta <= 0) this._doImpact();
      } else { // 'rest': head seated in the mortar, follower on base circle
        this.theta = 0;
      }
    }

    drainFx() { const q = this.fx; this.fx = []; return q; }
  }

  return {
    CFG, GEO, TAU, clamp, mod, deg,
    pitchR, R1, R2, R3, R4, BAKE: BAKE,
    RATIO_CAM_PER_WHEEL, REDUCTION,
    P_RISE0, P_RISE_END, P_REL,
    riseShape, thetaFromPhase, camRadiusAtPhase, bodyAlphaForPhase,
    leverPoint, rollerCenterAt, tipAt, camSurfaceRadiusAtTheta,
    pendulumAlpha, INERTIA, R_TIP,
    DriveModel,
  };
});
