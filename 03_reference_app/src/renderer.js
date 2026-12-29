/**
 * KeplerLab Canvas 2D Observatory Renderer & Conservation Sparkline Plotter.
 * Uses deterministic starfield generation, HiDPI scaling, smooth vector overlays,
 * Hohmann transfer guide ellipse, CR3BP Lagrange markers, and ghost integrator overlay.
 *
 * License: MIT
 */
import { computeAccelerations, computeHohmannTransfer, G_AU } from './physics.js';

function createSeededRng(seed = 13712) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export class OrbitRenderer {
  constructor(orbitCanvas, driftCanvas) {
    this.canvas = orbitCanvas;
    this.ctx = orbitCanvas.getContext('2d');
    this.driftCanvas = driftCanvas;
    this.driftCtx = driftCanvas.getContext('2d');

    this.width = 960;
    this.height = 680;
    this.dpr = 1;

    // Camera state in AU coordinates
    this.centerX = 0;
    this.centerY = 0;
    this.pxPerAU = 175;

    // Deterministic subtle background starfield
    const rng = createSeededRng(13712);
    this.stars = Array.from({ length: 180 }, () => ({
      x: rng(),
      y: rng(),
      r: 0.45 + rng() * 1.15,
      a: 0.16 + rng() * 0.45
    }));
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.width = rect.width;
      this.height = rect.height;
      this.canvas.width = Math.round(rect.width * this.dpr);
      this.canvas.height = Math.round(rect.height * this.dpr);
    }
    const dRect = this.driftCanvas.getBoundingClientRect();
    if (dRect.width > 0 && dRect.height > 0) {
      this.driftCanvas.width = Math.round(dRect.width * this.dpr);
      this.driftCanvas.height = Math.round(dRect.height * this.dpr);
    }
  }

  worldToScreen(wx, wy) {
    return {
      x: this.width * 0.5 + (wx - this.centerX) * this.pxPerAU,
      y: this.height * 0.5 - (wy - this.centerY) * this.pxPerAU
    };
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.width * 0.5) / this.pxPerAU + this.centerX,
      y: -(sy - this.height * 0.5) / this.pxPerAU + this.centerY
    };
  }

  hitTestBody(engine, sx, sy) {
    let best = null;
    let bestDist = 18;
    for (const b of engine.bodies) {
      const p = this.worldToScreen(b.x, b.y);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < Math.max(b.radiusPx + 8, bestDist) && d < bestDist) {
        bestDist = d;
        best = b.id;
      }
    }
    return best;
  }

  draw(engine, options = {}) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Clear deep-space backdrop
    ctx.clearRect(0, 0, this.width, this.height);
    for (const s of this.stars) {
      ctx.fillStyle = `rgba(218, 229, 248, ${s.a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * this.width, s.y * this.height, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Concentric AU polar reticle rings centered on Sun
    const sun = engine.bodies.find((b) => b.isStar);
    if (sun) {
      const sp = this.worldToScreen(sun.x, sun.y);
      const rings = this.pxPerAU < 85 ? [1, 2, 3, 4, 5, 6] : [0.5, 1.0, 1.5, 2.0];
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (const rAU of rings) {
        const rr = rAU * this.pxPerAU;
        if (rr < 18 || rr > Math.max(this.width, this.height) * 1.4) continue;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, rr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(148, 163, 184, 0.34)';
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillText(`${rAU.toFixed(rAU < 1 ? 1 : 1)} AU`, sp.x + rr + 4, sp.y - 3);
      }
      ctx.restore();
    }

    // 3. Analytical Hohmann Transfer Guide Ellipse
    if (options.showTransferGuide && sun && options.mission) {
      const fromB = engine.bodies.find((b) => b.id === options.mission.from);
      const toB = engine.bodies.find((b) => b.id === options.mission.to);
      if (fromB && toB) {
        const r1 = fromB.a || Math.hypot(fromB.x - sun.x, fromB.y - sun.y);
        const r2 = toB.a || Math.hypot(toB.x - sun.x, toB.y - sun.y);
        const plan = computeHohmannTransfer(r1, r2, G_AU);
        const aT = plan.aT;
        const cT = aT - Math.min(r1, r2);
        const bT = Math.sqrt(Math.max(aT * aT - cT * cT, 0));
        const depAngle = engine.activeMission
          ? Math.atan2(
              (engine.trails.get('spacecraft')?.[0]?.y ?? fromB.y) - sun.y,
              (engine.trails.get('spacecraft')?.[0]?.x ?? fromB.x) - sun.x
            )
          : Math.atan2(fromB.y - sun.y, fromB.x - sun.x);
        const centerOffset = r2 > r1 ? -cT : cT;

        ctx.save();
        const sunScr = this.worldToScreen(sun.x, sun.y);
        ctx.translate(sunScr.x, sunScr.y);
        ctx.rotate(-depAngle);
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = 'rgba(92, 225, 230, 0.36)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(centerOffset * this.pxPerAU, 0, aT * this.pxPerAU, bT * this.pxPerAU, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 4. Ghost comparison trails (dashed coral)
    if (engine.ghostBodies && options.showTrails) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.4;
      for (const b of engine.ghostBodies) {
        if (b.isStar) continue;
        const tr = engine.ghostTrails.get(b.id);
        if (!tr || tr.length < 2) continue;
        ctx.strokeStyle = 'rgba(232, 107, 82, 0.65)';
        ctx.beginPath();
        const p0 = this.worldToScreen(tr[0].x, tr[0].y);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < tr.length; i += 1) {
          const p = this.worldToScreen(tr[i].x, tr[i].y);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Primary orbit trails
    if (options.showTrails) {
      for (const b of engine.bodies) {
        if (b.isStar) continue;
        const tr = engine.trails.get(b.id);
        if (!tr || tr.length < 2) continue;
        ctx.save();
        ctx.strokeStyle = b.isSpacecraft ? 'rgba(92, 225, 230, 0.92)' : `${b.color}88`;
        ctx.lineWidth = b.isSpacecraft ? 2.0 : 1.35;
        ctx.beginPath();
        const p0 = this.worldToScreen(tr[0].x, tr[0].y);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < tr.length; i += 1) {
          const p = this.worldToScreen(tr[i].x, tr[i].y);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 6. Earth-Sun CR3BP Lagrange Points L1-L5
    if (options.showLagrange) {
      const lp = engine.getEarthSunLagrangePoints();
      const earthB = engine.bodies.find((b) => b.id === 'earth');
      if (lp && sun && earthB) {
        const sunP = this.worldToScreen(sun.x, sun.y);
        const earP = this.worldToScreen(earthB.x, earthB.y);
        const dxSE = earP.x - sunP.x;
        const dySE = earP.y - sunP.y;
        const lenSE = Math.hypot(dxSE, dySE) || 1;
        const ux = dxSE / lenSE;
        const uy = dySE / lenSE;

        ctx.save();
        for (const pt of lp.points) {
          const p = this.worldToScreen(pt.x, pt.y);
          if (p.x < -30 || p.x > this.width + 30 || p.y < -30 || p.y > this.height + 30) continue;
          ctx.strokeStyle = 'rgba(245, 176, 65, 0.8)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(p.x - 3.5, p.y);
          ctx.lineTo(p.x + 3.5, p.y);
          ctx.moveTo(p.x, p.y - 3.5);
          ctx.lineTo(p.x, p.y + 3.5);
          ctx.stroke();

          ctx.fillStyle = 'rgba(245, 176, 65, 0.9)';
          ctx.font = '10px ui-monospace, monospace';
          if (pt.id === 'L1') {
            const lx = earP.x - ux * 24 - 7;
            const ly = earP.y - uy * 24 + 3;
            ctx.fillText('L1', lx, ly);
          } else if (pt.id === 'L2') {
            const lx = earP.x + ux * 20 - 6;
            const ly = earP.y + uy * 20 + 3;
            ctx.fillText('L2', lx, ly);
          } else {
            ctx.fillText(pt.id, p.x + 6, p.y - 5);
          }
        }
        ctx.restore();
      }
    }

    // 7. Optional velocity & gravitational force vectors
    const accs = options.showForce
      ? computeAccelerations(engine.bodies, G_AU, {
          sunOnly: engine.sunOnly,
          perturbJupiter: engine.perturbJupiter
        })
      : null;

    if (options.showVelocity || options.showForce) {
      for (let i = 0; i < engine.bodies.length; i += 1) {
        const b = engine.bodies[i];
        if (b.isStar) continue;
        const p = this.worldToScreen(b.x, b.y);
        if (options.showVelocity) {
          this.drawArrow(ctx, p.x, p.y, b.vx * 4.5, -b.vy * 4.5, '#5ce1e6');
        }
        if (options.showForce && accs) {
          const mag = Math.hypot(accs.ax[i], accs.ay[i]);
          if (mag > 1e-6) {
            const len = Math.min(48, Math.max(12, Math.log10(1 + mag) * 20));
            this.drawArrow(ctx, p.x, p.y, (accs.ax[i] / mag) * len, (-accs.ay[i] / mag) * len, '#f5b041');
          }
        }
      }
    }

    // 8. Ghost bodies (small hollow markers)
    if (engine.ghostBodies) {
      for (const b of engine.ghostBodies) {
        if (b.isStar) continue;
        const p = this.worldToScreen(b.x, b.y);
        ctx.save();
        ctx.strokeStyle = '#e86b52';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, b.radiusPx + 1.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 9. Primary bodies + labels + selected highlight ring
    for (const b of engine.bodies) {
      const p = this.worldToScreen(b.x, b.y);
      if (b.isStar) {
        const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 44);
        glow.addColorStop(0, 'rgba(245, 176, 65, 0.72)');
        glow.addColorStop(0.35, 'rgba(245, 176, 65, 0.18)');
        glow.addColorStop(1, 'rgba(245, 176, 65, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 44, 0, Math.PI * 2);
        ctx.fill();
      }

      if (b.id === options.selectedBodyId) {
        ctx.save();
        ctx.strokeStyle = 'rgba(238, 242, 248, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, b.radiusPx + 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (b.isSpacecraft) {
        ctx.save();
        const heading = Math.atan2(-b.vy, b.vx);
        ctx.translate(p.x, p.y);
        ctx.rotate(heading);
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.moveTo(7, 0);
        ctx.lineTo(-5, -4);
        ctx.lineTo(-3, 0);
        ctx.lineTo(-5, 4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, b.radiusPx, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = b.id === options.selectedBodyId ? '#ffffff' : 'rgba(226, 232, 240, 0.86)';
      ctx.font = b.id === options.selectedBodyId ? '600 11px sans-serif' : '10.5px sans-serif';
      const labelOffsetY = b.isSpacecraft ? 14 : b.id === 'mars' ? -8 : 3;
      const labelOffsetX = b.isSpacecraft ? 8 : b.radiusPx + 6;
      ctx.fillText(b.shortName, p.x + labelOffsetX, p.y + labelOffsetY);
    }

    ctx.restore();
  }

  drawArrow(ctx, x, y, dx, dy, color) {
    const len = Math.hypot(dx, dy);
    if (len < 2) return;
    const angle = Math.atan2(dy, dx);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + dx, y + dy);
    ctx.lineTo(x + dx - 5 * Math.cos(angle - 0.5), y + dy - 5 * Math.sin(angle - 0.5));
    ctx.lineTo(x + dx - 5 * Math.cos(angle + 0.5), y + dy - 5 * Math.sin(angle + 0.5));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawDriftChart(telemetry) {
    const ctx = this.driftCtx;
    const w = this.driftCanvas.width / this.dpr;
    const h = this.driftCanvas.height / this.dpr;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, w, h);

    // Log10 range: 1e-13 (bottom) to 1e0 (top)
    const minLog = -13;
    const maxLog = 0;
    const mapY = (val) => {
      const clamped = Math.max(val, 1e-13);
      const lg = Math.min(maxLog, Math.max(minLog, Math.log10(clamped)));
      return h - 8 - ((lg - minLog) / (maxLog - minLog)) * (h - 16);
    };

    // Subtle horizontal reference grid (-10, -6, -3)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.48)';
    ctx.font = '9px ui-monospace, monospace';
    for (const exp of [-10, -6, -3]) {
      const y = mapY(10 ** exp);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.fillText(`1e${exp}`, 4, y - 2);
    }

    if (telemetry.length < 2) {
      ctx.restore();
      return;
    }

    const drawSeries = (getter, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < telemetry.length; i += 1) {
        const v = getter(telemetry[i]);
        if (v === null || v === undefined || !Number.isFinite(v)) continue;
        const x = (i / Math.max(1, telemetry.length - 1)) * (w - 8) + 4;
        const y = mapY(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      if (started) ctx.stroke();
    };

    drawSeries((s) => s.relAngMomDrift, '#3b9eff');
    drawSeries((s) => s.relEnergyDrift, '#5ce1e6');
    drawSeries((s) => s.ghostRelEnergyDrift, '#e86b52');
    ctx.restore();
  }
}
