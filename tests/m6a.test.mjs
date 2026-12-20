// SPDX-License-Identifier: GPL-2.0-only
// M6A design lab (issue #22): the reactive vector prototypes only watch the game. These tests run
// them on every lab sequence and check that they never change the game, are deterministic, stay
// within their caps, reset cleanly, honour reduced motion and reduced flashing, always draw every
// display-list line in its own colour at full strength, and stay out of the game's build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { recordingContext, hashLog } from './render-helpers.mjs';
import { M6A_SEQUENCES, m6aMarkers } from '../src/lab/m6a-scenes.mjs';
import { M6aSession, m6aSettings, m6aPanels } from '../src/lab/m6a.mjs';
import { VectorFieldRenderer, FX_TREATMENTS, FX_FLASH_CAPS } from '../src/render/fx/vectorfield.mjs';
import { FxObserver, FX_TICKS_PER_STEP, fxLocate } from '../src/render/fx/fxcore.mjs';
import { css } from '../src/render/scene.mjs';

const TREATMENTS = Object.keys(FX_TREATMENTS);
const SEQS = Object.keys(M6A_SEQUENCES);

// A deep read-only view of the game: any write anywhere inside it throws. One proxy per object, so
// identity (which the observer relies on) is kept.
function readOnly(root) {
  const cache = new WeakMap();
  const wrap = (o) => {
    if (o === null || (typeof o !== 'object' && typeof o !== 'function')) return o;
    if (cache.has(o)) return cache.get(o);
    const p = new Proxy(o, {
      get(t, k, r) { const v = Reflect.get(t, k, t); return typeof v === 'function' && k !== 'constructor' ? v.bind(r) : wrap(v); },
      set(t, k) { throw Error(`write to ${String(k)}`); },
      defineProperty(t, k) { throw Error(`define ${String(k)}`); },
      deleteProperty(t, k) { throw Error(`delete ${String(k)}`); },
    });
    cache.set(o, p);
    return p;
  };
  return wrap(root);
}

// Drive a sequence with renderers watching; returns the driver.
function run(name, renderers, { view = null, render = true, steps = M6A_SEQUENCES[name].steps, ctx = null } = {}) {
  const drv = M6A_SEQUENCES[name].make(data), seen = view ? view(drv.game) : drv.game;
  for (const r of renderers) r.step(seen);
  for (let i = 0; i < steps; i++) {
    drv.step();
    for (const r of renderers) {
      r.step(seen);
      for (let k = 0; k < FX_TICKS_PER_STEP; k++) r.tick();
      if (render) r.render(ctx || recordingContext(640, 480), seen, { sub: 0.5 });
    }
  }
  return drv;
}

test('M6A: the prototypes never write to the game (deep read-only proxy), every sequence, every treatment and mode', () => {
  for (const name of SEQS) {
    const renderers = [];
    for (const t of TREATMENTS) for (const [motion, flash] of [[false, 'off'], [true, 'strict'], [false, 'gentle']]) {
      const r = new VectorFieldRenderer({ treatment: t });
      r.configure({ reducedMotion: motion, flashMode: flash, intensity: 1.5 });
      renderers.push(r);
    }
    // One proxy for the whole run, so object identity is stable for the observer.
    let proxy = null;
    assert.doesNotThrow(() => run(name, renderers, { view: (g) => (proxy ||= readOnly(g)), steps: 120 }), name);
  }
});

test('M6A: the simulation fingerprint is identical with the effects on and off', () => {
  for (const name of SEQS) {
    const plain = run(name, [], { render: false });
    const watched = run(name, TREATMENTS.map((t) => new VectorFieldRenderer({ treatment: t })));
    assert.equal(JSON.stringify(watched.game.snapshot()), JSON.stringify(plain.game.snapshot()), name + ': snapshot');
    assert.equal(JSON.stringify(watched.game.dl), JSON.stringify(plain.game.dl), name + ': display list');
    assert.equal(watched.game.rng.seed, plain.game.rng.seed, name + ': game random generator');
  }
});

test('M6A: effects are deterministic, and seeking gives exactly the picture of playing to that point', () => {
  const s = m6aSettings('?seq=l8-zap&view=abc');
  const a = new M6aSession(data, s, null), b = new M6aSession(data, s, null);
  const target = 72 * FX_TICKS_PER_STEP + 1;
  while (a.ticks < target) a.tick();
  b.seek(72, 1);
  a.panels.forEach((p, i) => {
    const la = recordingContext(1280, 960), lb = recordingContext(1280, 960);
    p.render(la, a.game, 0.25);
    b.panels[i].render(lb, b.game, 0.25);
    assert.ok(la.log.length > 50, p.look);
    assert.equal(hashLog(la.log), hashLog(lb.log), `${p.look}: seek equals play`);
  });
});

test('M6A: particle, pulse and front counts stay within the caps, also halved in low-effects mode', () => {
  for (const low of [false, true]) {
    for (const t of TREATMENTS) {
      const r = new VectorFieldRenderer({ treatment: t });
      r.configure({ intensity: 1.5, lowFx: low });
      let peak = { particles: 0, pulses: 0, fronts: 0, glows: 0 };
      for (const name of ['l40-dense', 'd131-zap-dense', 'l8-zap', 'd135-plasma']) {
        r.reset();
        const drv = M6A_SEQUENCES[name].make(data);
        r.step(drv.game);
        for (let i = 0; i < M6A_SEQUENCES[name].steps; i++) {
          drv.step(); r.step(drv.game);
          for (let k = 0; k < 3; k++) { r.tick(); for (const key of Object.keys(peak)) peak[key] = Math.max(peak[key], r[key].length); }
        }
      }
      const caps = r.caps;
      for (const key of Object.keys(peak)) assert.ok(peak[key] <= caps[key], `${t}${low ? ' low' : ''}: ${key} ${peak[key]} <= ${caps[key]}`);
      assert.ok(peak.particles > 20, `${t}: effects actually fire (${peak.particles})`);
      if (low) assert.ok(caps.particles <= FX_TREATMENTS[t].caps.particles / 2 + 1);
    }
  }
});

test('M6A: a new game, a restart or a treatment change leaves no stale effects', () => {
  for (const t of TREATMENTS) {
    const r = new VectorFieldRenderer({ treatment: t });
    run('l40-dense', [r], { render: false, steps: 120 });
    assert.ok(r.particles.length + r.pulses.length + r.fronts.length > 0, t + ': effects alive before');
    // A restored suspended run is a new game object: the first look at it starts clean.
    const other = M6A_SEQUENCES['l8-zap'].make(data);
    const events = r.step(other.game);
    assert.deepEqual(events.map((e) => e.type), ['reset']);
    assert.equal(r.particles.length + r.pulses.length + r.fronts.length + r.glows.length + r.lattice.length, 0, t + ': nothing carried over');
    run('l40-dense', [r], { render: false, steps: 60 });
    r.configure({ treatment: t === 'A' ? 'B' : 'A' });
    assert.equal(r.particles.length + r.pulses.length + r.fronts.length, 0, t + ': treatment change clears');
  }
});

test('M6A: every display-list line, spike and spot is drawn in its own palette colour at full strength', () => {
  for (const t of TREATMENTS) {
    const r = new VectorFieldRenderer({ treatment: t });
    const drv = run('l40-dense', [r], { render: false, steps: 110 });
    const g = drv.game, ctx = recordingContext(1280, 960);
    r.render(ctx, g, { sub: 0.5 });
    // Replay the log, tracking state, and collect segments drawn crisp (source-over, alpha 1).
    let alpha = 1, comp = 'source-over', style = null, path = [];
    const crisp = new Set();
    for (const op of ctx.log) {
      if (op[0] === 'set') { if (op[1] === 'globalAlpha') alpha = op[2]; if (op[1] === 'globalCompositeOperation') comp = op[2]; if (op[1] === 'strokeStyle' || op[1] === 'fillStyle') style = op[2]; }
      else if (op[0] === 'beginPath') path = [];
      else if (op[0] === 'moveTo' || op[0] === 'lineTo') path.push([op[0], op[1], op[2]]);
      else if (op[0] === 'stroke' && alpha === 1 && comp === 'source-over') {
        for (let i = 1; i < path.length; i++) if (path[i][0] === 'lineTo') crisp.add([style, path[i - 1][1], path[i - 1][2], path[i][1], path[i][2]].join());
      } else if (op[0] === 'fillRect' && alpha === 1 && comp === 'source-over') crisp.add(['rect', style, op[1], op[2]].join());
    }
    const colors = g.colors.map(css);
    for (let i = 0; i < g.dl.lines.length; i += 5) {
      const [x1, y1, x2, y2, c] = g.dl.lines.slice(i, i + 5);
      if (c === 8) continue;
      assert.ok(crisp.has([colors[c], x1, y1, x2, y2].join()), `${t}: display-list line ${i / 5} in ${colors[c]}`);
    }
    for (let i = 0; i < g.dl.spots.length; i += 3) assert.ok(crisp.has(['rect', colors[g.dl.spots[i + 2]], g.dl.spots[i] - 1.5, g.dl.spots[i + 1] - 0.5].join()), `${t}: spot ${i / 3}`);
    const spikes = g.staticScene().lines.filter((_, i, a) => i % 5 === 4 && a[i] === 7).length;
    assert.ok(spikes > 0, 'level 40 has spikes up');
  }
});

test('M6A: reduced flashing caps every effect, strict draws no radial glow; reduced motion has no ribbons or travel', () => {
  for (const t of TREATMENTS) for (const mode of ['gentle', 'strict']) {
    const r = new VectorFieldRenderer({ treatment: t });
    r.configure({ flashMode: mode, intensity: 1.5 });
    const ctx = recordingContext(640, 480);
    run('d130-capture', [r], { ctx });
    run('l8-zap', [r], { ctx });
    // The strength of every additive draw (stroke or fill while compositing with 'lighter').
    let comp = 'source-over', alpha = 1, maxLighter = 0;
    for (const op of ctx.log) {
      if (op[0] === 'set' && op[1] === 'globalCompositeOperation') comp = op[2];
      if (op[0] === 'set' && op[1] === 'globalAlpha') alpha = op[2];
      if (['stroke', 'fill', 'fillRect'].includes(op[0]) && comp === 'lighter') maxLighter = Math.max(maxLighter, alpha);
    }
    assert.ok(maxLighter <= FX_FLASH_CAPS[mode] + 1e-9, `${t} ${mode}: additive alpha ${maxLighter} <= ${FX_FLASH_CAPS[mode]}`);
    if (mode === 'strict') assert.ok(!ctx.log.some((op) => op[0] === 'createRadialGradient'), `${t}: no radial glow in strict`);
  }
  for (const t of TREATMENTS) {
    const r = new VectorFieldRenderer({ treatment: t });
    r.configure({ reducedMotion: true });
    const ctx = recordingContext(640, 480);
    run('l8-zap', [r], { ctx });
    assert.ok(!ctx.log.some((op) => op[0] === 'createLinearGradient'), `${t}: no ribbons with reduced motion`);
    assert.ok(r.pulses.every((p) => !p.v) && r.fronts.every((f) => !f.vd && !f.vr), `${t}: nothing travels`);
    assert.equal(r.trails.length, 0);
  }
});

test('M6A: the observer finds every moment the lab needs in real play, and locates explosions on the field', () => {
  const found = new Set();
  for (const name of SEQS) for (const m of m6aMarkers(data, name)) found.add(m.type);
  for (const type of ['quiet', 'fire', 'kill', 'dense', 'zap', 'capture', 'death', 'launch', 'warp', 'arrive']) assert.ok(found.has(type), type);
  const drv = M6A_SEQUENCES['l8-zap'].make(data), g = drv.game.grid;
  for (const [lane, d] of [[0, 0], [5, 40], [10, 119]]) assert.deepEqual(fxLocate(g, g.xc[lane][d], g.yc[lane][d]).lane, lane);
  const obs = new FxObserver();
  assert.deepEqual(obs.observe(drv.game).map((e) => e.type), ['reset']);
  assert.deepEqual(obs.observe(drv.game), [], 'no step taken: nothing new');
});

test('M6A: lab settings and views', () => {
  assert.deepEqual(m6aPanels(m6aSettings('')).map((p) => p.look), ['A']);
  assert.deepEqual(m6aPanels(m6aSettings('?view=all')).map((p) => p.look), ['classic', 'redux', 'A', 'B', 'C', 'CA']);
  assert.deepEqual(m6aPanels(m6aSettings('?view=pair&left=original&right=CA')).map((p) => p.look), ['original', 'CA']);
  const modes = m6aPanels(m6aSettings('?view=modes&left=C'));
  assert.deepEqual(modes.map((p) => [p.look, p.motion, p.flash]), [['C', 'normal', 'off'], ['C', 'reduce', 'strict']]);
  const s = m6aSettings('?seq=nope&t=99999&int=900&size=3&flash=x');
  assert.equal(s.seq, 'd129-transition');
  assert.equal(s.t, M6A_SEQUENCES['d129-transition'].steps);
  assert.equal(s.int, 150);
  assert.equal(s.size, 1280);
  assert.equal(s.flash, 'off');
});

test('M6A: the M3C lab does not contain the prototype; the M6A lab does; the game (since M6B) has only the approved renderer', () => {
  const game = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const lab = readFileSync(new URL('../dist/visual-lab.html', import.meta.url), 'utf8');
  const m6a = readFileSync(new URL('../dist/m6a-lab.html', import.meta.url), 'utf8');
  for (const name of ['VectorFieldRenderer', 'FxObserver', 'M6A_SEQUENCES']) {
    assert.ok(!lab.includes(name), 'M3C lab: no ' + name);
    assert.ok(m6a.includes(name), 'M6A lab: ' + name);
  }
  // M6B integrates the M6 study renderer (built on the M6A vector field), with its settings locked
  // (src/render/production.mjs). The labs' replay sequences and development controls stay out.
  assert.ok(game.includes('class ReduxStudyRenderer extends VectorFieldRenderer'));
  for (const name of ['M6A_SEQUENCES', 'STUDY_SECTIONS', 'parseStudyPack', 'ReduxStudySession', 'ReduxCandidateDisplay', 'startM6aLab']) assert.ok(!game.includes(name), 'game: no ' + name);
});
