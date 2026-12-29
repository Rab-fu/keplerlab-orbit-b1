/**
 * KeplerLab Application Controller — connects SimulationEngine, OrbitRenderer,
 * interactive controls, Hohmann mission planning, camera pan/zoom, and telemetry export.
 *
 * License: MIT
 */
import {
  AU_YR_TO_KM_S,
  computeHohmannTransfer,
  G_AU,
  INTEGRATORS,
  SimulationEngine,
  TRANSFER_MISSIONS,
  YR_TO_DAYS
} from './physics.js';
import { OrbitRenderer } from './renderer.js';

const $ = (id) => document.getElementById(id);

const engine = new SimulationEngine({
  integratorId: 'yoshida4',
  ghostIntegratorId: null,
  dtYr: 1 / YR_TO_DAYS,
  perturbJupiter: true
});

const renderer = new OrbitRenderer($('orbit-canvas'), $('drift-canvas'));

const state = {
  playing: true,
  speedSubsteps: 3,
  selectedBodyId: 'earth',
  missionId: 'earth-mars',
  showTrails: true,
  showLagrange: true,
  showVelocity: false,
  showForce: false,
  showTransferGuide: true,
  dragging: false,
  dragMoved: false,
  dragStartX: 0,
  dragStartY: 0,
  camStartX: 0,
  camStartY: 0
};

function fmtExp(v) {
  if (!Number.isFinite(v)) return '—';
  return v.toExponential(2);
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function updateHohmannPanel() {
  const preview = engine.previewHohmannMission(state.missionId);
  if (!preview) return;
  const { plan } = preview;

  $('m-dv1').textContent = `${plan.dv1KmS >= 0 ? '+' : ''}${plan.dv1KmS.toFixed(2)} km/s`;
  $('m-dv2').textContent = `${plan.dv2KmS >= 0 ? '+' : ''}${plan.dv2KmS.toFixed(2)} km/s`;
  $('m-dv-total').textContent = `${plan.dvTotalKmS.toFixed(2)} km/s`;
  $('m-ttrans').textContent = `${plan.transferTimeDays.toFixed(1)} d`;
  $('m-phase').textContent = `${plan.phaseAngleDeg.toFixed(1)}°`;
}

function updateMissionStatus() {
  const el = $('mission-status');
  const m = engine.activeMission;
  if (!m) {
    el.className = 'status-line';
    el.textContent = '面板数值与发射瞬间轨道一致；点击按 Δv₁ 注入单次转移（不含 Δv₂ 制动）。';
    return;
  }
  const remainDays = Math.max(0, (m.arrivalTimeYr - engine.timeYr) * YR_TO_DAYS);
  const minDist = Number.isFinite(m.minTargetDistAU)
    ? `${m.minTargetDistAU.toFixed(3)} AU (≈${Math.round(m.minTargetDistAU * 14959.787)} 万 km)`
    : '—';
  if (m.status === 'corridor_flyby') {
    el.className = 'status-line active';
    el.textContent = `进入近掠走廊（未执行 Δv₂ 制动，非真实捕获）：最近 ${minDist}。`;
  } else if (m.status === 'window_missed') {
    el.className = 'status-line warn';
    el.textContent = `偏离转移走廊（未进入 0.25 AU 教学近掠区）：最近 ${minDist}。`;
  } else {
    el.className = 'status-line active';
    el.textContent = `探测器飞行中（${m.from}→${m.to}），剩余 ${remainDays.toFixed(1)} 天，当前最近 ${minDist}。`;
  }
}

function updateInspectorReadouts() {
  const latest = engine.telemetry[engine.telemetry.length - 1] || {};
  $('header-energy-drift').textContent = fmtExp(latest.relEnergyDrift ?? 0);
  $('foot-angmom-drift').textContent = fmtExp(latest.relAngMomDrift ?? 0);
  $('epoch-yr').textContent = engine.timeYr.toFixed(3);
  $('epoch-days').textContent = (engine.timeYr * YR_TO_DAYS).toFixed(1);
  $('epoch-steps').textContent = String(engine.stepCount);

  $('hud-integrator').textContent = (INTEGRATORS[engine.integratorId]?.label || engine.integratorId).split('（')[0];
  $('hud-dt').textContent = `${(engine.dtYr * YR_TO_DAYS).toFixed(2)} d`;

  const ghostChip = $('hud-ghost-chip');
  if (engine.ghostIntegratorId) {
    ghostChip.hidden = false;
    $('hud-ghost-name').textContent = engine.ghostIntegratorId.toUpperCase();
    $('foot-ghost-drift').textContent = `对比: ${fmtExp(latest.ghostRelEnergyDrift ?? 0)}`;
  } else {
    ghostChip.hidden = true;
    $('foot-ghost-drift').textContent = '';
  }

  // Scale bar readout (AU spanned by 100px)
  const scaleAU = 100 / renderer.pxPerAU;
  $('hud-scale').textContent = `比例尺 ${scaleAU.toFixed(scaleAU < 0.5 ? 2 : 1)} AU`;

  // Selected body osculating elements
  const snap = engine.getBodySnapshot(state.selectedBodyId) || engine.getBodySnapshot('earth');
  if (snap) {
    $('selected-body-name').textContent = snap.shortName;
    if (snap.elements) {
      $('b-r').textContent = `${snap.elements.r.toFixed(4)} AU`;
      $('b-v').textContent = `${(snap.elements.v * AU_YR_TO_KM_S).toFixed(2)} km/s`;
      $('b-a').textContent = Number.isFinite(snap.elements.a) ? `${snap.elements.a.toFixed(4)} AU` : '∞';
      $('b-e').textContent = snap.elements.e.toFixed(4);
      $('b-T').textContent = Number.isFinite(snap.elements.periodYr) ? `${snap.elements.periodYr.toFixed(3)} yr` : '∞';
      $('b-k3').textContent =
        snap.elements.keplerRatio !== null && Number.isFinite(snap.elements.keplerRatio)
          ? snap.elements.keplerRatio.toFixed(4)
          : '—';
    } else {
      $('b-r').textContent = '0.0000 AU';
      $('b-v').textContent = `${(snap.v * AU_YR_TO_KM_S).toFixed(3)} km/s`;
      $('b-a').textContent = '—';
      $('b-e').textContent = '—';
      $('b-T').textContent = '—';
      $('b-k3').textContent = '—';
    }
  }

  updateMissionStatus();
}

function renderFrame() {
  const mission = TRANSFER_MISSIONS.find((m) => m.id === state.missionId) || TRANSFER_MISSIONS[0];
  renderer.draw(engine, {
    selectedBodyId: state.selectedBodyId,
    showTrails: state.showTrails,
    showLagrange: state.showLagrange,
    showVelocity: state.showVelocity,
    showForce: state.showForce,
    showTransferGuide: state.showTransferGuide,
    mission
  });
  renderer.drawDriftChart(engine.telemetry);
  if (!engine.activeMission) {
    updateHohmannPanel();
  }
  updateInspectorReadouts();
}

function setActiveViewPreset(presetId) {
  document.querySelectorAll('.preset-btn').forEach((btn) => btn.classList.remove('active'));
  if (presetId === 'inner') {
    renderer.centerX = 0;
    renderer.centerY = 0;
    renderer.pxPerAU = 175;
    $('btn-view-inner').classList.add('active');
  } else if (presetId === 'transfer') {
    renderer.centerX = 0.25;
    renderer.centerY = 0.1;
    renderer.pxPerAU = 165;
    $('btn-view-transfer').classList.add('active');
  } else if (presetId === 'system') {
    renderer.centerX = 0;
    renderer.centerY = 0;
    renderer.pxPerAU = 56;
    $('btn-view-system').classList.add('active');
  }
}

function bindEvents() {
  window.addEventListener('resize', () => {
    renderer.resize();
    renderFrame();
  });

  $('btn-play').addEventListener('click', () => {
    state.playing = !state.playing;
    $('btn-play').textContent = state.playing ? '暂停' : '运行';
  });

  $('btn-step').addEventListener('click', () => {
    engine.advanceByDuration(10 / YR_TO_DAYS);
    renderFrame();
  });

  $('btn-reset').addEventListener('click', () => {
    engine.reset();
    updateHohmannPanel();
    renderFrame();
  });

  document.querySelectorAll('.speed-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.speedSubsteps = Number(btn.dataset.speed) || 3;
    });
  });

  $('select-integrator').addEventListener('change', (e) => {
    engine.reset({ integratorId: e.target.value });
    renderFrame();
  });

  $('select-ghost').addEventListener('change', (e) => {
    engine.setGhostIntegrator(e.target.value || null);
    renderFrame();
  });

  $('range-dt').addEventListener('input', (e) => {
    const days = Number(e.target.value);
    engine.dtYr = days / YR_TO_DAYS;
    $('label-dt').textContent = `${days.toFixed(2)} 天`;
    renderFrame();
  });

  $('chk-jupiter').addEventListener('change', (e) => {
    engine.perturbJupiter = e.target.checked;
  });

  $('chk-sun-only').addEventListener('change', (e) => {
    engine.sunOnly = e.target.checked;
  });

  $('select-mission').addEventListener('change', (e) => {
    state.missionId = e.target.value;
    updateHohmannPanel();
    renderFrame();
  });

  $('btn-launch-mission').addEventListener('click', () => {
    engine.launchHohmannMission(state.missionId);
    state.selectedBodyId = 'spacecraft';
    if (state.missionId === 'earth-jupiter') {
      setActiveViewPreset('system');
    } else {
      setActiveViewPreset('transfer');
    }
    renderFrame();
  });

  $('btn-clear-mission').addEventListener('click', () => {
    engine.clearMission();
    if (state.selectedBodyId === 'spacecraft') state.selectedBodyId = 'earth';
    renderFrame();
  });

  $('chk-trails').addEventListener('change', (e) => { state.showTrails = e.target.checked; renderFrame(); });
  $('chk-lagrange').addEventListener('change', (e) => { state.showLagrange = e.target.checked; renderFrame(); });
  $('chk-vel').addEventListener('change', (e) => { state.showVelocity = e.target.checked; renderFrame(); });
  $('chk-force').addEventListener('change', (e) => { state.showForce = e.target.checked; renderFrame(); });
  $('chk-transfer-guide').addEventListener('change', (e) => { state.showTransferGuide = e.target.checked; renderFrame(); });

  $('btn-view-inner').addEventListener('click', () => { setActiveViewPreset('inner'); renderFrame(); });
  $('btn-view-transfer').addEventListener('click', () => { setActiveViewPreset('transfer'); renderFrame(); });
  $('btn-view-system').addEventListener('click', () => { setActiveViewPreset('system'); renderFrame(); });

  $('btn-zoom-in').addEventListener('click', () => {
    renderer.pxPerAU = Math.min(600, renderer.pxPerAU * 1.25);
    renderFrame();
  });
  $('btn-zoom-out').addEventListener('click', () => {
    renderer.pxPerAU = Math.max(24, renderer.pxPerAU / 1.25);
    renderFrame();
  });
  $('btn-zoom-reset').addEventListener('click', () => {
    setActiveViewPreset('inner');
    renderFrame();
  });

  $('btn-toggle-sidebar').addEventListener('click', () => {
    const ws = document.querySelector('.workspace');
    const collapsed = ws.classList.toggle('sidebar-collapsed');
    $('btn-toggle-sidebar').textContent = collapsed ? '展开面板' : '收起面板';
    $('btn-toggle-sidebar').setAttribute('aria-expanded', String(!collapsed));
    requestAnimationFrame(() => {
      renderer.resize();
      renderFrame();
    });
  });

  $('btn-export-json').addEventListener('click', () => {
    downloadFile(`keplerlab-telemetry-${Date.now()}.json`, engine.exportTelemetryJSON(), 'application/json');
  });

  $('btn-export-csv').addEventListener('click', () => {
    downloadFile(`keplerlab-telemetry-${Date.now()}.csv`, engine.exportTelemetryCSV(), 'text/csv');
  });

  // Canvas pointer interactions (drag pan + click body select + wheel zoom)
  const canvas = $('orbit-canvas');
  canvas.addEventListener('pointerdown', (e) => {
    state.dragging = true;
    state.dragMoved = false;
    state.dragStartX = e.clientX;
    state.dragStartY = e.clientY;
    state.camStartX = renderer.centerX;
    state.camStartY = renderer.centerY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!state.dragging) return;
    const dx = e.clientX - state.dragStartX;
    const dy = e.clientY - state.dragStartY;
    if (Math.hypot(dx, dy) > 4) state.dragMoved = true;
    renderer.centerX = state.camStartX - dx / renderer.pxPerAU;
    renderer.centerY = state.camStartY + dy / renderer.pxPerAU;
    renderFrame();
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!state.dragging) return;
    state.dragging = false;
    if (!state.dragMoved) {
      const rect = canvas.getBoundingClientRect();
      const hit = renderer.hitTestBody(engine, e.clientX - rect.left, e.clientY - rect.top);
      if (hit) {
        state.selectedBodyId = hit;
        renderFrame();
      }
    }
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      renderer.pxPerAU = Math.min(650, Math.max(22, renderer.pxPerAU * factor));
      renderFrame();
    },
    { passive: false }
  );
}

// Expose read-only inspection hook for automated Playwright verification
window.__KEPLERLAB_DEBUG__ = {
  getState: () => ({
    timeYr: engine.timeYr,
    stepCount: engine.stepCount,
    integratorId: engine.integratorId,
    ghostIntegratorId: engine.ghostIntegratorId,
    latest: engine.telemetry[engine.telemetry.length - 1] || null,
    activeMission: engine.activeMission,
    bodyCount: engine.bodies.length,
    selectedBodyId: state.selectedBodyId,
    earthSnapshot: engine.getBodySnapshot('earth'),
    lagrangeCount: engine.getEarthSunLagrangePoints()?.points?.length || 0
  }),
  exportJSON: () => JSON.parse(engine.exportTelemetryJSON()),
  exportCSV: () => engine.exportTelemetryCSV(),
  previewMission: (id) => engine.previewHohmannMission(id)?.plan || null
};

function loop() {
  if (state.playing) {
    engine.advance(state.speedSubsteps);
    renderFrame();
  }
  requestAnimationFrame(loop);
}

renderer.resize();
bindEvents();
updateHohmannPanel();
renderFrame();
requestAnimationFrame(loop);
