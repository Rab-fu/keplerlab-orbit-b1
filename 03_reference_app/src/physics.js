/**
 * KeplerLab — Pure N-Body Orbital Mechanics & Astrodynamics Kernel
 * Units: AU (length), Julian Year (time = 365.25 d), Solar Mass M_sun (mass)
 * Gravitational constant: G = 4 * pi^2 AU^3 / (yr^2 * M_sun)
 *
 * License: MIT
 */

export const G_AU = 4 * Math.PI * Math.PI;
export const AU_TO_KM = 149_597_870.7;
export const YR_TO_DAYS = 365.25;
export const AU_YR_TO_KM_S = AU_TO_KM / (YR_TO_DAYS * 86400);

// Yoshida 4th-order symplectic integrator weights (exact constants)
const CBRT2 = Math.cbrt(2);
const YOSHIDA_W1 = 1 / (2 - CBRT2);
const YOSHIDA_W0 = -CBRT2 * YOSHIDA_W1;
const YOSHIDA_C = [
  YOSHIDA_W1 / 2,
  (YOSHIDA_W0 + YOSHIDA_W1) / 2,
  (YOSHIDA_W0 + YOSHIDA_W1) / 2,
  YOSHIDA_W1 / 2
];
const YOSHIDA_D = [YOSHIDA_W1, YOSHIDA_W0, YOSHIDA_W1, 0];

/**
 * Compute Newtonian gravitational acceleration on each body.
 * Test particles (mass === 0) feel gravity from massive bodies without perturbing them.
 */
export function computeAccelerations(bodies, G = G_AU, opts = {}) {
  const n = bodies.length;
  const ax = new Float64Array(n);
  const ay = new Float64Array(n);
  const sunOnly = Boolean(opts.sunOnly);
  const perturbJupiter = opts.perturbJupiter !== false;

  for (let i = 0; i < n; i += 1) {
    const bi = bodies[i];
    if (bi.fixed) continue;
    let sumX = 0;
    let sumY = 0;
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const bj = bodies[j];
      if (bj.mass <= 0) continue;
      if (sunOnly && !bj.isStar) continue;
      if (!perturbJupiter && bj.id === 'jupiter' && bi.isSpacecraft) continue;

      const dx = bj.x - bi.x;
      const dy = bj.y - bi.y;
      // Avoid point-mass slingshot singularity at r=0 when launching a spacecraft
      // from a planet's heliocentric position (Earth Hill/SOI ~0.01 AU).
      const soft2 = bi.isSpacecraft && !bj.isStar ? 0.015 * 0.015 : 1e-18;
      const r2 = dx * dx + dy * dy + soft2;
      const invR = 1 / Math.sqrt(r2);
      const factor = G * bj.mass * invR * invR * invR;
      sumX += factor * dx;
      sumY += factor * dy;
    }
    ax[i] = sumX;
    ay[i] = sumY;
  }
  return { ax, ay };
}

export function cloneBodies(bodies) {
  return bodies.map((b) => ({ ...b }));
}

export function stepEuler(bodies, dt, G = G_AU, opts = {}) {
  const { ax, ay } = computeAccelerations(bodies, G, opts);
  for (let i = 0; i < bodies.length; i += 1) {
    const b = bodies[i];
    if (b.fixed) continue;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vx += ax[i] * dt;
    b.vy += ay[i] * dt;
  }
}

export function stepVelocityVerlet(bodies, dt, G = G_AU, opts = {}) {
  const n = bodies.length;
  const a0 = computeAccelerations(bodies, G, opts);
  const halfDt2 = 0.5 * dt * dt;
  for (let i = 0; i < n; i += 1) {
    const b = bodies[i];
    if (b.fixed) continue;
    b.x += b.vx * dt + a0.ax[i] * halfDt2;
    b.y += b.vy * dt + a0.ay[i] * halfDt2;
  }
  const a1 = computeAccelerations(bodies, G, opts);
  const halfDt = 0.5 * dt;
  for (let i = 0; i < n; i += 1) {
    const b = bodies[i];
    if (b.fixed) continue;
    b.vx += (a0.ax[i] + a1.ax[i]) * halfDt;
    b.vy += (a0.ay[i] + a1.ay[i]) * halfDt;
  }
}

export function stepYoshida4(bodies, dt, G = G_AU, opts = {}) {
  const n = bodies.length;
  for (let s = 0; s < 4; s += 1) {
    const cDt = YOSHIDA_C[s] * dt;
    for (let i = 0; i < n; i += 1) {
      const b = bodies[i];
      if (b.fixed) continue;
      b.x += b.vx * cDt;
      b.y += b.vy * cDt;
    }
    const dDt = YOSHIDA_D[s] * dt;
    if (dDt !== 0) {
      const { ax, ay } = computeAccelerations(bodies, G, opts);
      for (let i = 0; i < n; i += 1) {
        const b = bodies[i];
        if (b.fixed) continue;
        b.vx += ax[i] * dDt;
        b.vy += ay[i] * dDt;
      }
    }
  }
}

export function stepRK4(bodies, dt, G = G_AU, opts = {}) {
  const n = bodies.length;
  const orig = cloneBodies(bodies);

  const k1v = computeAccelerations(orig, G, opts);
  const k1x = orig.map((b) => (b.fixed ? 0 : b.vx));
  const k1y = orig.map((b) => (b.fixed ? 0 : b.vy));

  const s2 = orig.map((b, i) =>
    b.fixed
      ? { ...b }
      : {
          ...b,
          x: b.x + 0.5 * dt * k1x[i],
          y: b.y + 0.5 * dt * k1y[i],
          vx: b.vx + 0.5 * dt * k1v.ax[i],
          vy: b.vy + 0.5 * dt * k1v.ay[i]
        }
  );
  const k2v = computeAccelerations(s2, G, opts);
  const k2x = s2.map((b) => (b.fixed ? 0 : b.vx));
  const k2y = s2.map((b) => (b.fixed ? 0 : b.vy));

  const s3 = orig.map((b, i) =>
    b.fixed
      ? { ...b }
      : {
          ...b,
          x: b.x + 0.5 * dt * k2x[i],
          y: b.y + 0.5 * dt * k2y[i],
          vx: b.vx + 0.5 * dt * k2v.ax[i],
          vy: b.vy + 0.5 * dt * k2v.ay[i]
        }
  );
  const k3v = computeAccelerations(s3, G, opts);
  const k3x = s3.map((b) => (b.fixed ? 0 : b.vx));
  const k3y = s3.map((b) => (b.fixed ? 0 : b.vy));

  const s4 = orig.map((b, i) =>
    b.fixed
      ? { ...b }
      : {
          ...b,
          x: b.x + dt * k3x[i],
          y: b.y + dt * k3y[i],
          vx: b.vx + dt * k3v.ax[i],
          vy: b.vy + dt * k3v.ay[i]
        }
  );
  const k4v = computeAccelerations(s4, G, opts);
  const k4x = s4.map((b) => (b.fixed ? 0 : b.vx));
  const k4y = s4.map((b) => (b.fixed ? 0 : b.vy));

  const dt6 = dt / 6;
  for (let i = 0; i < n; i += 1) {
    const b = bodies[i];
    if (b.fixed) continue;
    b.x = orig[i].x + dt6 * (k1x[i] + 2 * k2x[i] + 2 * k3x[i] + k4x[i]);
    b.y = orig[i].y + dt6 * (k1y[i] + 2 * k2y[i] + 2 * k3y[i] + k4y[i]);
    b.vx = orig[i].vx + dt6 * (k1v.ax[i] + 2 * k2v.ax[i] + 2 * k3v.ax[i] + k4v.ax[i]);
    b.vy = orig[i].vy + dt6 * (k1v.ay[i] + 2 * k2v.ay[i] + 2 * k3v.ay[i] + k4v.ay[i]);
  }
}

export const INTEGRATORS = {
  yoshida4: { id: 'yoshida4', label: 'Yoshida 4th (辛积分)', step: stepYoshida4, symplectic: true },
  verlet: { id: 'verlet', label: 'Velocity Verlet (辛积分)', step: stepVelocityVerlet, symplectic: true },
  rk4: { id: 'rk4', label: 'RK4 (四阶龙格-库塔)', step: stepRK4, symplectic: false },
  euler: { id: 'euler', label: 'Forward Euler (对比·发散)', step: stepEuler, symplectic: false }
};

export function stepBodies(integratorId, bodies, dt, G = G_AU, opts = {}) {
  const impl = INTEGRATORS[integratorId] || INTEGRATORS.yoshida4;
  impl.step(bodies, dt, G, opts);
}

/**
 * Total mechanical energy of all massive bodies (solar masses * AU^2 / yr^2).
 */
export function computeSystemEnergy(bodies, G = G_AU) {
  let kinetic = 0;
  let potential = 0;
  for (let i = 0; i < bodies.length; i += 1) {
    const bi = bodies[i];
    if (bi.mass <= 0) continue;
    kinetic += 0.5 * bi.mass * (bi.vx * bi.vx + bi.vy * bi.vy);
    for (let j = i + 1; j < bodies.length; j += 1) {
      const bj = bodies[j];
      if (bj.mass <= 0) continue;
      const dx = bj.x - bi.x;
      const dy = bj.y - bi.y;
      const r = Math.sqrt(dx * dx + dy * dy + 1e-18);
      potential -= (G * bi.mass * bj.mass) / r;
    }
  }
  return { kinetic, potential, total: kinetic + potential };
}

/**
 * Total z-component angular momentum of massive bodies (M_sun * AU^2 / yr).
 */
export function computeAngularMomentumZ(bodies) {
  let Lz = 0;
  for (const b of bodies) {
    if (b.mass <= 0) continue;
    Lz += b.mass * (b.x * b.vy - b.y * b.vx);
  }
  return Lz;
}

/**
 * Shift all massive bodies to the center-of-mass (barycentric) frame so total linear momentum is zero.
 */
export function recenterToBarycenter(bodies) {
  let totalMass = 0;
  let cx = 0;
  let cy = 0;
  let vx = 0;
  let vy = 0;
  for (const b of bodies) {
    if (b.mass <= 0) continue;
    totalMass += b.mass;
    cx += b.mass * b.x;
    cy += b.mass * b.y;
    vx += b.mass * b.vx;
    vy += b.mass * b.vy;
  }
  if (totalMass <= 0) return bodies;
  cx /= totalMass;
  cy /= totalMass;
  vx /= totalMass;
  vy /= totalMass;
  for (const b of bodies) {
    b.x -= cx;
    b.y -= cy;
    b.vx -= vx;
    b.vy -= vy;
  }
  return bodies;
}

/**
 * Initialize a planet at perihelion (true anomaly nu = theta) in the 2D ecliptic plane.
 * Uses exact vis-viva equation: v_p = sqrt(mu * (1 + e) / (a * (1 - e)))
 */
export function initKeplerOrbit({ a, e = 0, theta = 0, mu = G_AU }) {
  const rp = a * (1 - e);
  const vp = Math.sqrt((mu * (1 + e)) / (a * (1 - e)));
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return {
    x: rp * c,
    y: rp * s,
    vx: -vp * s,
    vy: vp * c
  };
}

/**
 * Convert instantaneous state vector (relative to central star) into osculating Keplerian elements.
 */
export function computeOsculatingElements(relX, relY, relVx, relVy, mu = G_AU) {
  const r = Math.hypot(relX, relY);
  const v2 = relVx * relVx + relVy * relVy;
  const h = relX * relVy - relY * relVx;
  const energy = 0.5 * v2 - mu / r;

  // Eccentricity vector in 2D: e_vec = (v x h)/mu - r_hat
  // Since h = (0, 0, h_z), v x h = (vy*h, -vx*h)
  const ex = (relVy * h) / mu - relX / r;
  const ey = (-relVx * h) / mu - relY / r;
  const e = Math.hypot(ex, ey);

  const a = Math.abs(energy) > 1e-12 ? -mu / (2 * energy) : Infinity;
  const isBound = energy < 0 && Number.isFinite(a);
  const rp = isBound ? a * (1 - e) : (h * h) / (mu * (1 + e));
  const ra = isBound ? a * (1 + e) : Infinity;
  const periodYr = isBound ? Math.sqrt((4 * Math.PI * Math.PI * a * a * a) / mu) : Infinity;
  const keplerRatio = isBound ? (periodYr * periodYr) / (a * a * a) : null;

  return { r, v: Math.sqrt(v2), h, energy, e, a, rp, ra, periodYr, keplerRatio, isBound };
}

/**
 * Compute analytical Hohmann transfer between coplanar circular orbits r1 and r2.
 */
export function computeHohmannTransfer(r1, r2, mu = G_AU) {
  const aT = 0.5 * (r1 + r2);
  const v1 = Math.sqrt(mu / r1);
  const v2 = Math.sqrt(mu / r2);
  const vDep = Math.sqrt(mu * (2 / r1 - 1 / aT));
  const vArr = Math.sqrt(mu * (2 / r2 - 1 / aT));
  const dv1 = vDep - v1; // positive for outward transfer, negative for inward
  const dv2 = v2 - vArr;
  const dvTotal = Math.abs(dv1) + Math.abs(dv2);
  const transferTimeYr = Math.PI * Math.sqrt((aT * aT * aT) / mu);
  const n2 = Math.sqrt(mu / (r2 * r2 * r2));
  let phaseAngleRad = Math.PI - n2 * transferTimeYr;
  // Normalize into (-pi, pi]
  while (phaseAngleRad > Math.PI) phaseAngleRad -= 2 * Math.PI;
  while (phaseAngleRad <= -Math.PI) phaseAngleRad += 2 * Math.PI;

  return {
    r1,
    r2,
    aT,
    eccentricity: Math.abs(r2 - r1) / (r1 + r2),
    v1,
    v2,
    vDep,
    vArr,
    dv1,
    dv2,
    dv1KmS: dv1 * AU_YR_TO_KM_S,
    dv2KmS: dv2 * AU_YR_TO_KM_S,
    dvTotal,
    dvTotalKmS: dvTotal * AU_YR_TO_KM_S,
    transferTimeYr,
    transferTimeDays: transferTimeYr * YR_TO_DAYS,
    phaseAngleRad,
    phaseAngleDeg: (phaseAngleRad * 180) / Math.PI
  };
}

/**
 * Solve exact collinear Lagrange points L1, L2, L3 via Newton-Raphson on the
 * circular restricted three-body problem (CR3BP) dimensionless rotating frame
 * plus exact equilateral points L4, L5.
 */
export function computeLagrangePoints(m1, m2, separation = 1.0) {
  const mu = m2 / (m1 + m2);
  const oneMinusMu = 1 - mu;

  function solve1D(f, df, x0) {
    let x = x0;
    for (let i = 0; i < 60; i += 1) {
      const fx = f(x);
      const dfx = df(x);
      if (Math.abs(dfx) < 1e-16) break;
      const dx = fx / dfx;
      x -= dx;
      if (Math.abs(dx) < 1e-13) break;
    }
    return x;
  }

  // dOmega/dx = x - (1-mu)*(x+mu)/|x+mu|^3 - mu*(x-1+mu)/|x-1+mu|^3 = 0
  function dOmegaDx(x) {
    const r1 = x + mu;
    const r2 = x - oneMinusMu;
    return x - (oneMinusMu * r1) / Math.abs(r1) ** 3 - (mu * r2) / Math.abs(r2) ** 3;
  }
  function d2OmegaDx2(x) {
    const r1 = Math.abs(x + mu);
    const r2 = Math.abs(x - oneMinusMu);
    return 1 + (2 * oneMinusMu) / r1 ** 3 + (2 * mu) / r2 ** 3;
  }

  const hill = Math.cbrt(mu / 3);
  const xL1 = solve1D(dOmegaDx, d2OmegaDx2, oneMinusMu - hill);
  const xL2 = solve1D(dOmegaDx, d2OmegaDx2, oneMinusMu + hill);
  const xL3 = solve1D(dOmegaDx, d2OmegaDx2, -1 - (5 * mu) / 12);
  const xL45 = 0.5 - mu;
  const yL4 = Math.sqrt(3) / 2;

  return {
    mu,
    L1: { id: 'L1', x: xL1 * separation, y: 0, dimensionlessX: xL1, residual: Math.abs(dOmegaDx(xL1)) },
    L2: { id: 'L2', x: xL2 * separation, y: 0, dimensionlessX: xL2, residual: Math.abs(dOmegaDx(xL2)) },
    L3: { id: 'L3', x: xL3 * separation, y: 0, dimensionlessX: xL3, residual: Math.abs(dOmegaDx(xL3)) },
    L4: { id: 'L4', x: xL45 * separation, y: yL4 * separation, dimensionlessX: xL45, residual: 0 },
    L5: { id: 'L5', x: xL45 * separation, y: -yL4 * separation, dimensionlessX: xL45, residual: 0 }
  };
}

/**
 * Default synthetic/public-domain solar system dataset (coplanar J2000-derived semi-major axes & eccentricities).
 * Identical copy stored in 02_inputs/solar_system_params.json.
 */
export const DEFAULT_PLANETS = [
  {
    id: 'sun',
    name: '太阳 (Sun)',
    shortName: 'Sun',
    mass: 1.0,
    a: 0,
    e: 0,
    theta0: 0,
    color: '#F5B041',
    radiusPx: 14,
    isStar: true
  },
  {
    id: 'mercury',
    name: '水星 (Mercury)',
    shortName: 'Mercury',
    mass: 1.6601e-7,
    a: 0.387098,
    e: 0.20563,
    theta0: 0.45,
    color: '#B2B8C2',
    radiusPx: 3.5
  },
  {
    id: 'venus',
    name: '金星 (Venus)',
    shortName: 'Venus',
    mass: 2.4478e-6,
    a: 0.723332,
    e: 0.00677,
    theta0: 2.15,
    color: '#E6B87A',
    radiusPx: 5.5
  },
  {
    id: 'earth',
    name: '地球 (Earth)',
    shortName: 'Earth',
    mass: 3.0035e-6,
    a: 1.0,
    e: 0.01671,
    theta0: 0.0,
    color: '#4DA3FF',
    radiusPx: 6.0
  },
  {
    id: 'mars',
    name: '火星 (Mars)',
    shortName: 'Mars',
    mass: 3.2272e-7,
    a: 1.523679,
    e: 0.0934,
    theta0: 0.774, // close to Earth->Mars Hohmann phase window (~44.3 deg)
    color: '#DF6C4F',
    radiusPx: 4.8
  },
  {
    id: 'jupiter',
    name: '木星 (Jupiter)',
    shortName: 'Jupiter',
    mass: 9.5479e-4,
    a: 5.2044,
    e: 0.0489,
    theta0: 1.12,
    color: '#D7A87C',
    radiusPx: 10.0
  }
];

export const TRANSFER_MISSIONS = [
  { id: 'earth-mars', label: '地球 → 火星 (Hohmann)', from: 'earth', to: 'mars' },
  { id: 'earth-venus', label: '地球 → 金星 (内向转移)', from: 'earth', to: 'venus' },
  { id: 'earth-jupiter', label: '地球 → 木星 (深空转移)', from: 'earth', to: 'jupiter' },
  { id: 'mars-earth', label: '火星 → 地球 (返回窗口)', from: 'mars', to: 'earth' }
];

export function createInitialBodies(presets = DEFAULT_PLANETS) {
  const bodies = presets.map((p) => {
    if (p.isStar) {
      return { ...p, x: 0, y: 0, vx: 0, vy: 0, isSpacecraft: false };
    }
    const init = initKeplerOrbit({ a: p.a, e: p.e, theta: p.theta0, mu: G_AU });
    return { ...p, ...init, isSpacecraft: false };
  });
  return recenterToBarycenter(bodies);
}

/**
 * High-level simulation engine managing primary integrator, optional ghost comparison
 * integrator, Hohmann transfer spacecraft, trails, conservation telemetry, and exports.
 */
export class SimulationEngine {
  constructor(config = {}) {
    this.integratorId = config.integratorId || 'yoshida4';
    this.ghostIntegratorId = config.ghostIntegratorId || null;
    this.dtYr = config.dtYr ?? 1 / 365.25; // 1 day per substep by default
    this.perturbJupiter = config.perturbJupiter !== false;
    this.sunOnly = Boolean(config.sunOnly);
    this.trailLimit = config.trailLimit ?? 420;
    this.historyLimit = config.historyLimit ?? 360;
    this.reset(config);
  }

  reset(overrides = {}) {
    if (overrides.integratorId) this.integratorId = overrides.integratorId;
    if ('ghostIntegratorId' in overrides) this.ghostIntegratorId = overrides.ghostIntegratorId;
    if (overrides.dtYr !== undefined) this.dtYr = overrides.dtYr;
    if (overrides.perturbJupiter !== undefined) this.perturbJupiter = overrides.perturbJupiter;
    if (overrides.sunOnly !== undefined) this.sunOnly = overrides.sunOnly;

    this.timeYr = 0;
    this.stepCount = 0;
    this.bodies = createInitialBodies(DEFAULT_PLANETS);
    this.ghostBodies = this.ghostIntegratorId ? cloneBodies(this.bodies) : null;
    this.trails = new Map();
    this.ghostTrails = new Map();
    for (const b of this.bodies) {
      if (!b.isStar) {
        this.trails.set(b.id, [{ x: b.x, y: b.y }]);
      }
    }
    if (this.ghostBodies) {
      for (const b of this.ghostBodies) {
        if (!b.isStar) this.ghostTrails.set(b.id, [{ x: b.x, y: b.y }]);
      }
    }

    this.energy0 = computeSystemEnergy(this.bodies, G_AU).total;
    this.L0 = computeAngularMomentumZ(this.bodies);
    this.ghostEnergy0 = this.ghostBodies ? computeSystemEnergy(this.ghostBodies, G_AU).total : null;
    this.telemetry = [];
    this.activeMission = null;
    this.recordTelemetry();
  }

  setGhostIntegrator(id) {
    this.ghostIntegratorId = id || null;
    if (!this.ghostIntegratorId) {
      this.ghostBodies = null;
      this.ghostTrails = new Map();
      this.ghostEnergy0 = null;
      return;
    }
    this.ghostBodies = cloneBodies(this.bodies.filter((b) => !b.isSpacecraft));
    this.ghostTrails = new Map();
    for (const b of this.ghostBodies) {
      if (!b.isStar) this.ghostTrails.set(b.id, [{ x: b.x, y: b.y }]);
    }
    this.ghostEnergy0 = computeSystemEnergy(this.ghostBodies, G_AU).total;
  }

  /**
   * Shared Hohmann mission plan helper used by BOTH UI preview and actual launch,
   * guaranteeing displayed Δv, transfer time, and phase angle match the injected burn.
   */
  previewHohmannMission(missionId = 'earth-mars') {
    const mission = TRANSFER_MISSIONS.find((m) => m.id === missionId) || TRANSFER_MISSIONS[0];
    const fromBody = this.bodies.find((b) => b.id === mission.from);
    const toBody = this.bodies.find((b) => b.id === mission.to);
    const sun = this.bodies.find((b) => b.isStar);
    if (!fromBody || !toBody || !sun) return null;

    const r1 = Math.hypot(fromBody.x - sun.x, fromBody.y - sun.y);
    const r2 = toBody.a || Math.hypot(toBody.x - sun.x, toBody.y - sun.y);
    const plan = computeHohmannTransfer(r1, r2, G_AU);
    return { mission, fromBody, toBody, sun, r1, r2, plan };
  }

  /**
   * Launch a real simulated spacecraft using exact analytical Hohmann Δv1 burn
   * along the departure planet's instantaneous tangential velocity direction.
   */
  launchHohmannMission(missionId = 'earth-mars', opts = {}) {
    const preview = this.previewHohmannMission(missionId);
    if (!preview) return null;
    const { mission, fromBody, sun, r1, plan } = preview;

    // Remove previous spacecraft
    this.bodies = this.bodies.filter((b) => !b.isSpacecraft);
    this.trails.delete('spacecraft');

    const rx = fromBody.x - sun.x;
    const ry = fromBody.y - sun.y;
    const ux = -ry / r1; // prograde unit tangent (CCW)
    const uy = rx / r1;
    const speedScale = opts.speedScale ?? 1.0;

    const sc = {
      id: 'spacecraft',
      name: `转移探测器 (${mission.from}→${mission.to})`,
      shortName: 'Probe',
      mass: 0, // test particle: zero back-reaction on planets
      x: fromBody.x,
      y: fromBody.y,
      vx: sun.vx + ux * plan.vDep * speedScale,
      vy: sun.vy + uy * plan.vDep * speedScale,
      color: '#5CE1E6',
      radiusPx: 4.5,
      isSpacecraft: true,
      launchTimeYr: this.timeYr
    };
    this.bodies.push(sc);
    this.trails.set('spacecraft', [{ x: sc.x, y: sc.y }]);

    this.activeMission = {
      ...mission,
      plan,
      launchTimeYr: this.timeYr,
      arrivalTimeYr: this.timeYr + plan.transferTimeYr,
      minTargetDistAU: Infinity,
      closestApproachYr: null,
      deltaV2Applied: false,
      status: 'en_route'
    };
    return this.activeMission;
  }

  clearMission() {
    this.bodies = this.bodies.filter((b) => !b.isSpacecraft);
    this.trails.delete('spacecraft');
    this.activeMission = null;
  }

  _stepOnce(dtStep, opts) {
    stepBodies(this.integratorId, this.bodies, dtStep, G_AU, opts);
    if (this.ghostBodies && this.ghostIntegratorId) {
      stepBodies(this.ghostIntegratorId, this.ghostBodies, dtStep, G_AU, { sunOnly: this.sunOnly });
    }
    this.timeYr += dtStep;
    this.stepCount += 1;

    // Update closest-approach tracking for active Hohmann transfer
    if (this.activeMission) {
      const sc = this.bodies.find((b) => b.isSpacecraft);
      const tgt = this.bodies.find((b) => b.id === this.activeMission.to);
      if (sc && tgt) {
        const d = Math.hypot(sc.x - tgt.x, sc.y - tgt.y);
        if (d < this.activeMission.minTargetDistAU) {
          this.activeMission.minTargetDistAU = d;
          this.activeMission.closestApproachYr = this.timeYr;
        }
        if (this.timeYr >= this.activeMission.arrivalTimeYr) {
          // Single-burn ballistic transfer does NOT execute Δv2 capture braking.
          // Honest status: corridor_flyby (< 0.25 AU teaching corridor), NOT real capture.
          this.activeMission.status =
            this.activeMission.minTargetDistAU < 0.25 ? 'corridor_flyby' : 'window_missed';
        }
      }
    }
  }

  advance(substeps = 1) {
    const opts = { sunOnly: this.sunOnly, perturbJupiter: this.perturbJupiter };
    for (let s = 0; s < substeps; s += 1) {
      this._stepOnce(this.dtYr, opts);
      if (this.stepCount % 2 === 0 || substeps === 1) {
        this.recordTrails();
      }
    }
    this.recordTelemetry();
  }

  /**
   * Advance the simulation by an exact duration `targetDtYr` regardless of `this.dtYr`
   * (e.g. +10 days advances exactly 10.000 d whether dt is 0.25 d, 3 d, or 15 d).
   */
  advanceByDuration(targetDtYr) {
    if (!Number.isFinite(targetDtYr) || targetDtYr <= 0) return;
    const opts = { sunOnly: this.sunOnly, perturbJupiter: this.perturbJupiter };
    const fullSteps = Math.floor(targetDtYr / this.dtYr);
    const remainder = targetDtYr - fullSteps * this.dtYr;
    for (let s = 0; s < fullSteps; s += 1) {
      this._stepOnce(this.dtYr, opts);
      if (this.stepCount % 2 === 0 || fullSteps === 1) {
        this.recordTrails();
      }
    }
    if (remainder > 1e-12) {
      this._stepOnce(remainder, opts);
      this.recordTrails();
    }
    this.recordTelemetry();
  }

  recordTrails() {
    for (const b of this.bodies) {
      if (b.isStar) continue;
      let tr = this.trails.get(b.id);
      if (!tr) {
        tr = [];
        this.trails.set(b.id, tr);
      }
      tr.push({ x: b.x, y: b.y });
      if (tr.length > this.trailLimit) tr.shift();
    }
    if (this.ghostBodies) {
      for (const b of this.ghostBodies) {
        if (b.isStar) continue;
        let tr = this.ghostTrails.get(b.id);
        if (!tr) {
          tr = [];
          this.ghostTrails.set(b.id, tr);
        }
        tr.push({ x: b.x, y: b.y });
        if (tr.length > this.trailLimit) tr.shift();
      }
    }
  }

  recordTelemetry() {
    const E = computeSystemEnergy(this.bodies, G_AU).total;
    const L = computeAngularMomentumZ(this.bodies);
    const relE = Math.abs((E - this.energy0) / this.energy0);
    const relL = Math.abs((L - this.L0) / this.L0);
    let ghostRelE = null;
    if (this.ghostBodies && this.ghostEnergy0) {
      const Eg = computeSystemEnergy(this.ghostBodies, G_AU).total;
      ghostRelE = Math.abs((Eg - this.ghostEnergy0) / this.ghostEnergy0);
    }
    const bodyStates = {};
    for (const b of this.bodies) {
      bodyStates[b.id] = { x: b.x, y: b.y, vx: b.vx, vy: b.vy };
    }
    this.telemetry.push({
      tYr: this.timeYr,
      energy: E,
      relEnergyDrift: relE,
      relAngMomDrift: relL,
      ghostRelEnergyDrift: ghostRelE,
      bodyStates
    });
    if (this.telemetry.length > this.historyLimit) this.telemetry.shift();
  }

  getBodySnapshot(bodyId) {
    const b = this.bodies.find((x) => x.id === bodyId);
    const sun = this.bodies.find((x) => x.isStar);
    if (!b || !sun) return null;
    if (b.isStar) {
      return { ...b, r: 0, v: Math.hypot(b.vx, b.vy), elements: null };
    }
    const elements = computeOsculatingElements(b.x - sun.x, b.y - sun.y, b.vx - sun.vx, b.vy - sun.vy, G_AU);
    return { ...b, r: elements.r, v: elements.v, elements };
  }

  getEarthSunLagrangePoints() {
    const sun = this.bodies.find((b) => b.isStar);
    const earth = this.bodies.find((b) => b.id === 'earth');
    if (!sun || !earth) return null;
    const dx = earth.x - sun.x;
    const dy = earth.y - sun.y;
    const sep = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const lp = computeLagrangePoints(sun.mass, earth.mass, sep);
    const mapPt = (pt) => ({
      id: pt.id,
      x: sun.x + (pt.dimensionlessX + lp.mu) * sep * cosA - pt.y * sinA,
      y: sun.y + (pt.dimensionlessX + lp.mu) * sep * sinA + pt.y * cosA,
      residual: pt.residual
    });
    return {
      mu: lp.mu,
      points: [mapPt(lp.L1), mapPt(lp.L2), mapPt(lp.L3), mapPt(lp.L4), mapPt(lp.L5)]
    };
  }

  exportTelemetryJSON() {
    const latest = this.telemetry[this.telemetry.length - 1] || {};
    return JSON.stringify(
      {
        generator: 'KeplerLab v1.1.0',
        integrator: this.integratorId,
        ghostIntegrator: this.ghostIntegratorId,
        dtDays: this.dtYr * YR_TO_DAYS,
        simTimeYears: this.timeYr,
        simTimeDays: this.timeYr * YR_TO_DAYS,
        stepCount: this.stepCount,
        perturbJupiter: this.perturbJupiter,
        latestDrift: {
          relEnergyDrift: latest.relEnergyDrift ?? 0,
          relAngMomDrift: latest.relAngMomDrift ?? 0,
          ghostRelEnergyDrift: latest.ghostRelEnergyDrift ?? null
        },
        activeMission: this.activeMission,
        bodies: this.bodies.map((b) => ({
          id: b.id,
          mass: b.mass,
          x: b.x,
          y: b.y,
          vx: b.vx,
          vy: b.vy
        })),
        telemetrySamples: this.telemetry
      },
      null,
      2
    );
  }

  exportTelemetryCSV() {
    const bodyIds = [...DEFAULT_PLANETS.map((p) => p.id), 'spacecraft'];
    const baseCols = ['t_yr', 't_days', 'energy', 'rel_energy_drift', 'rel_angmom_drift', 'ghost_rel_energy_drift'];
    const stateCols = bodyIds.flatMap((id) => [`${id}_x`, `${id}_y`, `${id}_vx`, `${id}_vy`]);
    const header = [...baseCols, ...stateCols].join(',');
    const rows = this.telemetry.map((s) => {
      const base = [
        s.tYr.toFixed(6),
        (s.tYr * YR_TO_DAYS).toFixed(2),
        s.energy.toExponential(6),
        s.relEnergyDrift.toExponential(6),
        s.relAngMomDrift.toExponential(6),
        s.ghostRelEnergyDrift === null ? '' : s.ghostRelEnergyDrift.toExponential(6)
      ];
      const states = bodyIds.flatMap((id) => {
        const b = s.bodyStates?.[id];
        if (!b) return ['', '', '', ''];
        return [b.x.toFixed(8), b.y.toFixed(8), b.vx.toFixed(8), b.vy.toFixed(8)];
      });
      return [...base, ...states].join(',');
    });
    return [header, ...rows].join('\n');
  }
}
