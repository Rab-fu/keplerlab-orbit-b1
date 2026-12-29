#!/usr/bin/env node
/**
 * Destructive mutation test suite for KeplerLab (Order #13712).
 * Injects 7 distinct physics / integrity bugs into isolated temp copies of the engine
 * and verifies that `tests/physics.test.mjs` KILLS 7/7 mutants!
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const MUTANTS = [
  {
    name: 'M1_rk4_swapped_with_euler',
    target: 'rk4: { id: \'rk4\', label: \'RK4 (四阶龙格-库塔)\', step: stepRK4, symplectic: false }',
    replacement: 'rk4: { id: \'rk4\', label: \'RK4 (四阶龙格-库塔)\', step: stepEuler, symplectic: false }'
  },
  {
    name: 'M2_nonzero_spacecraft_mass',
    target: 'mass: 0, // test particle: zero back-reaction on planets',
    replacement: 'mass: 0.05, // MUTANT: non-zero spacecraft mass perturbing planets'
  },
  {
    name: 'M3_hardcoded_min_target_distance',
    target: 'const d = Math.hypot(sc.x - tgt.x, sc.y - tgt.y);',
    replacement: 'const d = 0.05; // MUTANT: hardcoded fake flyby distance'
  },
  {
    name: 'M4_yoshida4_swapped_with_euler',
    target: 'yoshida4: { id: \'yoshida4\', label: \'Yoshida 4th (辛积分)\', step: stepYoshida4, symplectic: true }',
    replacement: 'yoshida4: { id: \'yoshida4\', label: \'Yoshida 4th (辛积分)\', step: stepEuler, symplectic: true }'
  },
  {
    name: 'M5_hohmann_broken_semi_major_axis',
    target: 'const aT = 0.5 * (r1 + r2);',
    replacement: 'const aT = 0.65 * (r1 + r2); // MUTANT: broken Hohmann formula'
  },
  {
    name: 'M6_lagrange_L1_hardcoded',
    target: 'const xL1 = solve1D(dOmegaDx, d2OmegaDx2, oneMinusMu - hill);',
    replacement: 'const xL1 = 0.5; // MUTANT: hardcoded L1'
  },
  {
    name: 'M7_advanceByDuration_rounding_bug',
    target: 'if (remainder > 1e-12) {',
    replacement: 'if (false && remainder > 1e-12) { // MUTANT: drops remainder step'
  }
];

let killed = 0;
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'kepler-mut-'));
try {
  for (const m of MUTANTS) {
    const dir = path.join(tmpBase, m.name);
    fs.cpSync(ROOT, dir, { recursive: true });
    const physPath = path.join(dir, '03_reference_app', 'src', 'physics.js');
    const src = fs.readFileSync(physPath, 'utf8');
    if (!src.includes(m.target)) {
      throw new Error(`Mutant target string not found for ${m.name}`);
    }
    fs.writeFileSync(physPath, src.replace(m.target, m.replacement), 'utf8');

    let failed = false;
    let firstErr = '';
    try {
      execFileSync(process.execPath, ['--test', path.join(dir, 'tests', 'physics.test.mjs')], {
        cwd: dir,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      failed = true;
      const out = (err.stdout || '').toString();
      const match = out.match(/not ok \d+ - (.+)/);
      firstErr = match ? match[1] : 'test failed';
    }

    if (failed) {
      killed += 1;
      console.log(`[KILLED] ${m.name} :: caught by "${firstErr}"`);
    } else {
      console.log(`[SURVIVED] ${m.name} :: TESTS MISSED THIS MUTANT!`);
    }
  }
} finally {
  fs.rmSync(tmpBase, { recursive: true, force: true });
}

console.log(`\nMUTATION SUMMARY: ${killed}/${MUTANTS.length} KILLED`);
if (killed !== MUTANTS.length) {
  process.exit(1);
}
