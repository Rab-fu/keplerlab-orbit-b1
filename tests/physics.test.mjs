import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeAngularMomentumZ,
  computeHohmannTransfer,
  computeLagrangePoints,
  computeOsculatingElements,
  computeSystemEnergy,
  createInitialBodies,
  G_AU,
  initKeplerOrbit,
  SimulationEngine,
  stepBodies,
  YR_TO_DAYS
} from '../03_reference_app/src/physics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('Q1: Two-body 1 AU Earth orbit satisfies Kepler third law T^2/a^3 == 1.0', () => {
  const init = initKeplerOrbit({ a: 1.0, e: 0.01671, theta: 0, mu: G_AU });
  const el = computeOsculatingElements(init.x, init.y, init.vx, init.vy, G_AU);
  assert.ok(Math.abs(el.a - 1.0) < 1e-12, `Expected a=1.0, got ${el.a}`);
  assert.ok(Math.abs(el.e - 0.01671) < 1e-12, `Expected e=0.01671, got ${el.e}`);
  assert.ok(Math.abs(el.keplerRatio - 1.0) < 1e-4, `Expected T^2/a^3 ~= 1.0, got ${el.keplerRatio}`);

  // Numerically integrate 1 full year with Yoshida 4th and verify return to perihelion
  const bodies = [
    { id: 'sun', mass: 1.0, x: 0, y: 0, vx: 0, vy: 0, isStar: true, fixed: true },
    { id: 'earth', mass: 0, ...init }
  ];
  const dt = 1 / 365.25;
  for (let i = 0; i < 365; i += 1) {
    stepBodies('yoshida4', bodies, dt, G_AU, { sunOnly: true });
  }
  stepBodies('yoshida4', bodies, 0.25 * dt, G_AU, { sunOnly: true });
  const distErr = Math.hypot(bodies[1].x - init.x, bodies[1].y - init.y);
  assert.ok(distErr < 1e-5, `Earth did not close 1-year orbit cleanly: err=${distErr} AU`);
});

test('Q2: Yoshida 4th symplectic 10-year 6-body energy drift < 1e-7', () => {
  const bodies = createInitialBodies();
  const E0 = computeSystemEnergy(bodies, G_AU).total;
  const L0 = computeAngularMomentumZ(bodies);
  const dt = 1 / YR_TO_DAYS;
  const steps = Math.round(10 * YR_TO_DAYS);
  for (let i = 0; i < steps; i += 1) {
    stepBodies('yoshida4', bodies, dt, G_AU);
  }
  const E1 = computeSystemEnergy(bodies, G_AU).total;
  const L1 = computeAngularMomentumZ(bodies);
  const relE = Math.abs((E1 - E0) / E0);
  const relL = Math.abs((L1 - L0) / L0);
  console.log(`[Q2] Yoshida4 10yr (dt=1d, 6-body): |dE/E0|=${relE.toExponential(3)} |dL/L0|=${relL.toExponential(3)}`);
  assert.ok(relE < 1e-7, `Yoshida4 energy drift too high: ${relE}`);
  assert.ok(relL < 1e-11, `Yoshida4 angular momentum drift too high: ${relL}`);
});

test('Q3: Velocity Verlet 10-year 6-body energy bounded < 5e-5 and |dL/L0| < 1e-11', () => {
  const bodies = createInitialBodies();
  const E0 = computeSystemEnergy(bodies, G_AU).total;
  const L0 = computeAngularMomentumZ(bodies);
  const dt = 1 / YR_TO_DAYS;
  const steps = Math.round(10 * YR_TO_DAYS);
  for (let i = 0; i < steps; i += 1) {
    stepBodies('verlet', bodies, dt, G_AU);
  }
  const E1 = computeSystemEnergy(bodies, G_AU).total;
  const L1 = computeAngularMomentumZ(bodies);
  const relE = Math.abs((E1 - E0) / E0);
  const relL = Math.abs((L1 - L0) / L0);
  console.log(`[Q3] Verlet 10yr (dt=1d, 6-body): |dE/E0|=${relE.toExponential(3)} |dL/L0|=${relL.toExponential(3)}`);
  assert.ok(relE < 5e-5, `Verlet energy drift too high: ${relE}`);
  assert.ok(relL < 1e-11, `Verlet angular momentum drift too high: ${relL}`);
});

test('Q4: Forward Euler diverges drastically vs Yoshida 4th (5yr, dt=2d)', () => {
  const bEuler = createInitialBodies();
  const bYosh = createInitialBodies();
  const E0 = computeSystemEnergy(bEuler, G_AU).total;
  const dt = 2 / YR_TO_DAYS;
  const steps = Math.round((5 * YR_TO_DAYS) / 2);
  for (let i = 0; i < steps; i += 1) {
    stepBodies('euler', bEuler, dt, G_AU);
    stepBodies('yoshida4', bYosh, dt, G_AU);
  }
  const dEuler = Math.abs((computeSystemEnergy(bEuler, G_AU).total - E0) / E0);
  const dYosh = Math.abs((computeSystemEnergy(bYosh, G_AU).total - E0) / E0);
  const ratio = dEuler / Math.max(dYosh, 1e-16);
  console.log(`[Q4] Euler 5yr |dE/E0|=${dEuler.toExponential(3)} vs Yoshida4=${dYosh.toExponential(3)} (ratio=${ratio.toExponential(2)}x)`);
  assert.ok(dEuler > 1e-2, `Expected Euler to diverge >1e-2, got ${dEuler}`);
  assert.ok(ratio > 1e5, `Expected Euler to be >1e5x worse than Yoshida4, got ${ratio}`);
});

test('Q5: Hohmann transfer analytical values match 02_inputs/transfer_missions.json', () => {
  const missions = JSON.parse(fs.readFileSync(path.join(ROOT, '02_inputs/transfer_missions.json'), 'utf8')).missions;
  for (const m of missions) {
    const ref = m.reference_circular;
    const calc = computeHohmannTransfer(ref.r1_au, ref.r2_au, G_AU);
    console.log(
      `[Q5] ${m.id}: dv1=${calc.dv1KmS.toFixed(3)} dv2=${calc.dv2KmS.toFixed(3)} sum=${calc.dvTotalKmS.toFixed(3)} km/s T=${calc.transferTimeDays.toFixed(1)} d phi=${calc.phaseAngleDeg.toFixed(1)} deg`
    );
    assert.ok(Math.abs(calc.dvTotalKmS - ref.expected_dv_total_km_s) < 0.05, `${m.id} dvTotal mismatch`);
    assert.ok(Math.abs(calc.transferTimeDays - ref.expected_transfer_days) < 1.0, `${m.id} transferTime mismatch`);
    assert.ok(Math.abs(calc.phaseAngleDeg - ref.expected_phase_angle_deg) < 1.0, `${m.id} phaseAngle mismatch`);
  }
});

test('Q6: Simulated Earth->Mars Hohmann probe achieves corridor flyby < 0.25 AU (no Δv2 capture claimed)', () => {
  const eng = new SimulationEngine({ integratorId: 'yoshida4', dtYr: 0.5 / YR_TO_DAYS, perturbJupiter: true });
  const preview = eng.previewHohmannMission('earth-mars');
  const m = eng.launchHohmannMission('earth-mars');
  assert.ok(preview && m, 'Failed to preview/launch mission');
  // Panel preview MUST equal launched plan identically
  assert.equal(preview.plan.transferTimeDays, m.plan.transferTimeDays, 'Preview transfer time != launched plan!');
  assert.equal(preview.plan.dv1KmS, m.plan.dv1KmS, 'Preview dv1 != launched plan!');
  assert.equal(m.deltaV2Applied, false, 'Single-burn transfer must record deltaV2Applied=false');

  // Advance 280 simulated days (substep = 0.5d -> 560 steps)
  for (let i = 0; i < 560; i += 1) {
    eng.advance(1);
  }
  console.log(
    `[Q6] Earth->Mars ballistic flyby: status=${eng.activeMission.status} minDist=${eng.activeMission.minTargetDistAU.toFixed(4)} AU (≈${Math.round(eng.activeMission.minTargetDistAU * 14959.787)}万km) at t=${(eng.activeMission.closestApproachYr * YR_TO_DAYS).toFixed(1)} d`
  );
  assert.equal(eng.activeMission.status, 'corridor_flyby', 'Expected honest corridor_flyby status (not fake capture)');
  assert.ok(
    eng.activeMission.minTargetDistAU < 0.25,
    `Expected closest approach < 0.25 AU, got ${eng.activeMission.minTargetDistAU}`
  );
});

test('Q7: Earth-Sun CR3BP Lagrange points L1-L3 residuals < 1e-10 and L4/L5 equilateral', () => {
  const mSun = 1.0;
  const mEarth = 3.0035e-6;
  const lp = computeLagrangePoints(mSun, mEarth, 1.0);
  for (const k of ['L1', 'L2', 'L3']) {
    console.log(`[Q7] ${k}: x=${lp[k].dimensionlessX.toFixed(8)} residual=${lp[k].residual.toExponential(2)}`);
    assert.ok(lp[k].residual < 1e-10, `${k} residual too high: ${lp[k].residual}`);
  }
  assert.ok(lp.L1.dimensionlessX > 0.98 && lp.L1.dimensionlessX < 1.0);
  assert.ok(lp.L2.dimensionlessX > 1.0 && lp.L2.dimensionlessX < 1.02);
  assert.ok(lp.L3.dimensionlessX < -0.99 && lp.L3.dimensionlessX > -1.01);

  const sunX = -lp.mu;
  const earthX = 1 - lp.mu;
  for (const k of ['L4', 'L5']) {
    const dSun = Math.hypot(lp[k].x - sunX, lp[k].y);
    const dEarth = Math.hypot(lp[k].x - earthX, lp[k].y);
    assert.ok(Math.abs(dSun - 1.0) < 1e-6, `${k} distance to Sun != 1`);
    assert.ok(Math.abs(dEarth - 1.0) < 1e-6, `${k} distance to Earth != 1`);
  }
});

test('Q8: Exact determinism, JSON/CSV body coordinates+velocities, and +10d duration accuracy', () => {
  const e1 = new SimulationEngine({ integratorId: 'yoshida4', dtYr: 1 / YR_TO_DAYS });
  const e2 = new SimulationEngine({ integratorId: 'yoshida4', dtYr: 1 / YR_TO_DAYS });
  e1.launchHohmannMission('earth-mars');
  e2.launchHohmannMission('earth-mars');
  for (let i = 0; i < 365; i += 1) {
    e1.advance(1);
    e2.advance(1);
  }
  assert.equal(e1.bodies[3].x, e2.bodies[3].x, 'Non-deterministic Earth x coordinate');
  assert.equal(e1.bodies[3].y, e2.bodies[3].y, 'Non-deterministic Earth y coordinate');

  // Verify JSON schema
  const json = JSON.parse(e1.exportTelemetryJSON());
  assert.equal(json.integrator, 'yoshida4');
  assert.equal(json.bodies.length, 7);
  assert.ok(json.telemetrySamples.length >= 10);

  // Verify CSV contains ALL body x/y/vx/vy columns (including spacecraft)
  const csvLines = e1.exportTelemetryCSV().split('\n');
  const cols = csvLines[0].split(',');
  for (const id of ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'spacecraft']) {
    for (const suf of ['x', 'y', 'vx', 'vy']) {
      assert.ok(cols.includes(`${id}_${suf}`), `Missing CSV column ${id}_${suf}`);
    }
  }
  assert.equal(csvLines.length - 1, json.telemetrySamples.length);
  const lastRow = csvLines[csvLines.length - 1].split(',');
  assert.equal(lastRow.length, cols.length, 'CSV row column count mismatch');
  assert.ok(Number.isFinite(Number(lastRow[cols.indexOf('earth_x')])));
  assert.ok(Number.isFinite(Number(lastRow[cols.indexOf('spacecraft_vy')])));

  // F2: advanceByDuration(+10 d) MUST be exact for dt = 1 d, 3 d, and 15 d
  for (const dtDays of [1, 3, 15]) {
    const e = new SimulationEngine({ integratorId: 'yoshida4', dtYr: dtDays / YR_TO_DAYS });
    e.advanceByDuration(10 / YR_TO_DAYS);
    const actualDays = e.timeYr * YR_TO_DAYS;
    console.log(`[F2] dt=${dtDays}d +10d => actual=${actualDays.toFixed(6)}d (steps=${e.stepCount})`);
    assert.ok(Math.abs(actualDays - 10.0) < 1e-9, `Expected exact 10.0d for dt=${dtDays}d, got ${actualDays}d`);
  }
});

test('Q9: RK4 achieves 4th-order convergence and < 1e-6 energy drift (catches Euler swap)', () => {
  function runRk4(dtDays) {
    const bodies = createInitialBodies();
    const E0 = computeSystemEnergy(bodies, G_AU).total;
    const dt = dtDays / YR_TO_DAYS;
    const steps = Math.round((2 * YR_TO_DAYS) / dtDays);
    for (let i = 0; i < steps; i += 1) {
      stepBodies('rk4', bodies, dt, G_AU);
    }
    return {
      relE: Math.abs((computeSystemEnergy(bodies, G_AU).total - E0) / E0),
      mercuryX: bodies.find((b) => b.id === 'mercury').x
    };
  }
  const coarse = runRk4(2);
  const fine = runRk4(1);
  const ratio = coarse.relE / Math.max(fine.relE, 1e-16);
  const order = Math.log2(ratio);
  console.log(`[Q9] RK4 2yr: dt=2d |dE/E0|=${coarse.relE.toExponential(3)}, dt=1d |dE/E0|=${fine.relE.toExponential(3)}, order=${order.toFixed(2)}`);
  assert.ok(fine.relE < 1e-6, `RK4 energy drift too high (was RK4 swapped with Euler?): ${fine.relE}`);
  assert.ok(order > 3.2 && order < 5.2, `Expected RK4 convergence order ~4, got ${order.toFixed(2)}`);
});

test('Q10: Spacecraft is strictly zero-mass test particle (zero planetary back-reaction)', () => {
  const noProbe = new SimulationEngine({ integratorId: 'yoshida4', dtYr: 1 / YR_TO_DAYS });
  const withProbe = new SimulationEngine({ integratorId: 'yoshida4', dtYr: 1 / YR_TO_DAYS });
  withProbe.launchHohmannMission('earth-mars');
  const sc = withProbe.bodies.find((b) => b.isSpacecraft);
  assert.equal(sc.mass, 0, `Spacecraft mass must be 0, got ${sc.mass}`);

  for (let i = 0; i < 365; i += 1) {
    noProbe.advance(1);
    withProbe.advance(1);
  }
  // Every massive planet must be bit-for-bit identical with vs without the probe
  for (const p of noProbe.bodies) {
    const wp = withProbe.bodies.find((b) => b.id === p.id);
    assert.equal(wp.x, p.x, `Probe perturbed ${p.id}.x!`);
    assert.equal(wp.y, p.y, `Probe perturbed ${p.id}.y!`);
    assert.equal(wp.vx, p.vx, `Probe perturbed ${p.id}.vx!`);
    assert.equal(wp.vy, p.vy, `Probe perturbed ${p.id}.vy!`);
  }
});

test('Q11: Closest-approach distance is genuinely computed from live trajectory (anti-hardcode)', () => {
  // Nominal launch: independently recompute min distance from coordinates
  const eng = new SimulationEngine({ integratorId: 'yoshida4', dtYr: 0.5 / YR_TO_DAYS });
  eng.launchHohmannMission('earth-mars');
  let indepMin = Infinity;
  for (let i = 0; i < 560; i += 1) {
    eng.advance(1);
    const sc = eng.bodies.find((b) => b.isSpacecraft);
    const mars = eng.bodies.find((b) => b.id === 'mars');
    indepMin = Math.min(indepMin, Math.hypot(sc.x - mars.x, sc.y - mars.y));
  }
  assert.ok(
    Math.abs(eng.activeMission.minTargetDistAU - indepMin) < 1e-12,
    `activeMission.minTargetDistAU (${eng.activeMission.minTargetDistAU}) != actual min trajectory distance (${indepMin})`
  );

  // Sensitivity check: launching with 0.5x departure speed MUST miss Mars badly (> 0.4 AU)
  const bad = new SimulationEngine({ integratorId: 'yoshida4', dtYr: 0.5 / YR_TO_DAYS });
  bad.launchHohmannMission('earth-mars', { speedScale: 0.5 });
  for (let i = 0; i < 560; i += 1) {
    bad.advance(1);
  }
  console.log(`[Q11] Nominal minDist=${indepMin.toFixed(4)} AU vs 0.5x-burn miss=${bad.activeMission.minTargetDistAU.toFixed(4)} AU`);
  assert.ok(bad.activeMission.minTargetDistAU > 0.4, `Expected bad burn to miss Mars (>0.4 AU), got ${bad.activeMission.minTargetDistAU}`);
  assert.equal(bad.activeMission.status, 'window_missed');
});

test('Input consistency: solar_system_params.json matches engine DEFAULT_PLANETS', () => {
  const fileData = JSON.parse(fs.readFileSync(path.join(ROOT, '02_inputs/solar_system_params.json'), 'utf8'));
  const bodies = createInitialBodies();
  assert.equal(bodies.length, fileData.bodies.length);
  for (let i = 0; i < bodies.length; i += 1) {
    assert.equal(bodies[i].id, fileData.bodies[i].id);
    assert.equal(bodies[i].mass, fileData.bodies[i].mass);
  }
});
