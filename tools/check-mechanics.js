/* Node check for js/mechanics.js — run: node tools/check-mechanics.js */
const M = require('../js/mechanics.js');
const { CFG, GEO, DriveModel, thetaFromPhase, P_REL, TAU, mod } = M;

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('FAIL:', msg); } else console.log('ok  :', msg); };

// 1. Gear centre distances match tooth geometry
const d12 = Math.hypot(GEO.O2.x - GEO.O1.x, GEO.O2.y - GEO.O1.y);
const d23 = Math.hypot(GEO.O3.x - GEO.O2.x, GEO.O3.y - GEO.O2.y);
ok(Math.abs(d12 - 180) < 1e-6, `mesh1 centre distance ${d12.toFixed(3)} == 180`);
ok(Math.abs(d23 - 192) < 1e-6, `mesh2 centre distance ${d23.toFixed(3)} == 192`);

// 2. Pitch points are tangent points of both pitch circles
const p1a = Math.hypot(GEO.MESH_1.x - GEO.O1.x, GEO.MESH_1.y - GEO.O1.y);
const p1b = Math.hypot(GEO.MESH_1.x - GEO.O2.x, GEO.MESH_1.y - GEO.O2.y);
ok(Math.abs(p1a - GEO.RADII.G1) < 1e-6 && Math.abs(p1b - GEO.RADII.G2) < 1e-6,
   `mesh1 pitch point radii ${p1a.toFixed(2)}/${p1b.toFixed(2)}`);
const p2a = Math.hypot(GEO.MESH_2.x - GEO.O2.x, GEO.MESH_2.y - GEO.O2.y);
const p2b = Math.hypot(GEO.MESH_2.x - GEO.O3.x, GEO.MESH_2.y - GEO.O3.y);
ok(Math.abs(p2a - GEO.RADII.G3) < 1e-6 && Math.abs(p2b - GEO.RADII.G4) < 1e-6,
   `mesh2 pitch point radii ${p2a.toFixed(2)}/${p2b.toFixed(2)}`);

// 3. Cam/follower closure at theta=0
const A0 = M.rollerCenterAt(0);
ok(Math.abs(A0.x - GEO.O3.x) < 1e-9 && Math.abs(A0.y - GEO.A0.y) < 1e-9,
   `roller base centre ${A0.x.toFixed(1)},${A0.y.toFixed(1)} matches A0`);
ok(Math.abs(M.camSurfaceRadiusAtTheta(0) - CFG.CAM_BASE_R) < 1e-9, 'cam radius at theta=0 == base circle');
const rMax = M.camSurfaceRadiusAtTheta(CFG.THETA_MAX);
ok(rMax > CFG.CAM_BASE_R + 25, `cam lobe lift ${(rMax - CFG.CAM_BASE_R).toFixed(1)}px at apex`);

// 4. Ratio
ok(Math.abs(GEO.REDUCTION - 6) < 1e-9, `total reduction ${GEO.REDUCTION} == 6`);

// 5. Simulate at several wheel speeds: every strike lands, impact time after
//    release is (nearly) speed-independent, and landing phase stays in the
//    base-dwell window before the next rise.
function simulate(rpmTarget, seconds) {
  const m = new DriveModel();
  m.targetRpm = rpmTarget; m.rpm = rpmTarget; // skip ramp smoothing
  m.auto = false;
  const dt = 1 / 120;
  const releases = [];
  let lastState = m.state;
  let releaseClock = null;
  const landPhases = [];
  let impacts = 0;
  for (let i = 0; i < seconds / dt; i++) {
    m.update(dt);
    if (m.state === 'fall' && lastState === 'driven') releaseClock = m.clock;
    if (m.strikes > impacts) {
      impacts = m.strikes;
      landPhases.push(m.phase);
      releases.push(m.clock - releaseClock);
    }
    lastState = m.state;
  }
  return { m, releases: releases.slice(1), landPhases: landPhases.slice(1), impacts };
}

for (const rpm of [12, 42, 96, 120]) {
  const s = simulate(rpm, 120);
  ok(s.impacts >= 3, `rpm=${rpm}: ${s.impacts} strikes in 120s (cam rpm ${(rpm/6).toFixed(2)})`);
  const delays = s.releases;
  const dMean = delays.reduce((a,b)=>a+b,0)/delays.length;
  const dSpread = Math.max(...delays.map(d=>Math.abs(d-dMean)));
  ok(dSpread < 0.02, `rpm=${rpm}: fall duration ${dMean.toFixed(3)}s stable (spread ${dSpread.toFixed(3)})`);
  // landing phase must be in base region: phase > P_REL and < P_RISE0 (next cycle)
  const bad = s.landPhases.filter(p => !(p > P_REL + 0.02 || p < CFG.P_RISE0 - 0.02));
  ok(bad.length === 0, `rpm=${rpm}: all landing phases in base dwell (e.g. ${s.landPhases[0]?.toFixed(2)})`);
  const info = s.m.impactInfo;
  console.log(`     rpm=${rpm}: last peak ${s.m.peakKN.toFixed(1)} kN, vTip ${info.vTip.toFixed(2)} m/s, E ${info.energyJ.toFixed(0)} J, power ${s.m.avgPowerW.toFixed(0)} W`);
  ok(s.m.peakKN > 10 && s.m.peakKN < 30, `rpm=${rpm}: impact peak ${s.m.peakKN.toFixed(1)} kN plausible`);
}

// 6. Frequency scales with speed; peak force essentially invariant
const a = simulate(12, 120), b = simulate(96, 120);
ok(b.impacts > a.impacts * 5, `strike frequency scales: 12rpm->${a.impacts} hits/120s, 96rpm->${b.impacts}`);
ok(Math.abs(a.m.peakKN - b.m.peakKN) < 1.0, `impact peak speed-invariant: ${a.m.peakKN.toFixed(2)} vs ${b.m.peakKN.toFixed(2)} kN`);

// 7. Auto ramp raises cam rpm over time
const m2 = new DriveModel(); m2.auto = true;
for (let i = 0; i < 30 / (1/60); i++) m2.update(1/60);
ok(m2.rpm > 60, `auto ramp after 30s wheel rpm ${m2.rpm.toFixed(1)}`);

console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
