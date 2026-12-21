// SPDX-License-Identifier: GPL-2.0-only
// M6B: production Redux integration. The three approved appearances are locked; switching the renderer
// (live, at any moment) never changes the game; Classic is the exact existing picture; the Redux
// renderer never falls back to Classic during transitions; a resumed run's presentation matches an
// uninterrupted one; the toggle key routing and the corrected steering defaults.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Game, emptyInput } from '../src/core/game.mjs';
import { TitleSequence } from '../src/shell/title.mjs';
import { LevelSelect } from '../src/shell/levelselect.mjs';
import { GameOver } from '../src/shell/gameover.mjs';
import { Display } from '../src/render/display.mjs';
import { ProductionDisplay, REDUX_PRESETS, REDUX_APPEARANCES, REDUX_BACKDROPS, DECOR_LITE, FrameBudget, REDUX_HISTORY_STEPS } from '../src/render/production.mjs';
import { STUDY_DEFAULTS, STUDY_LOOKS, studyStep, studyPlayerModel } from '../src/render/fx/redux-study.mjs';
import { STUDY_BACKGROUNDS } from '../src/render/fx/redux-backgrounds.mjs';
import { keyRoute, padRoute } from '../src/app/routing.mjs';
import { presetBindings, assignKey, actionForKey, unboundActions, ACTIONS } from '../src/app/bindings.mjs';
import { InputState, MOUSE_MODES, packInput } from '../src/app/input.mjs';
import { defaultSettings, visualDefaults, ORIGINAL_PRESET } from '../src/shell/records.mjs';
import { rebuilder } from '../src/shell/suspend.mjs';
import { data } from './helpers.mjs';
import { recordingContext } from './render-helpers.mjs';

const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const state = (g) => hash([g.snapshot(), g.dl, g.sounds, g.events, g.phase, g.frameCounter]);
// A scripted player: turns, fires, zaps once; enough to clear levels, die and fly through.
const scripted = (t) => ({ ...emptyInput(), right: t % 23 < 9, left: t % 23 > 17, fire: t % 3 !== 1, zap: t % 400 === 150 });
const settingsFor = (renderer, appearance = 'A', extra = {}) => ({ ...defaultSettings(), renderer, appearance, ...extra });

test('M6B: the three approved appearances are the study\'s exact Intense values, locked; no D, no Atmospheric horizon', () => {
  assert.deepEqual(REDUX_APPEARANCES, [['A', 'Spectral'], ['B', 'Glass'], ['C', 'Rails']]);
  assert.deepEqual(Object.keys(REDUX_PRESETS), ['A', 'B', 'C']);
  assert.deepEqual(Object.keys(STUDY_LOOKS), ['A', 'B', 'C'], 'the study offers the same three');
  for (const k of ['A', 'B', 'C']) {
    assert.ok(Object.isFrozen(REDUX_PRESETS[k]));
    assert.deepEqual(REDUX_PRESETS[k], STUDY_DEFAULTS, k + ': the study starting values at the approved head');
    assert.deepEqual(['energy', 'lines', 'surfaces', 'halo'].map((n) => REDUX_PRESETS[k][n]), [95, 125, 135, 50], k + ': the Intense button');
    const p = REDUX_PRESETS[k];
    assert.deepEqual([p.enemyDesign, p.deathDesign, p.shot, p.debris, p.trails, p.shellDesign, p.surfaceMode, p.activity], ['redux', 'shards', 'streak', 'spray', 'subtle', 'material', 'reactive', 70],
      'redesigned enemies, particle destruction, tapered fire, short muted trail, matched menus, reactive surfaces');
    for (const s of ['lane', 'object', 'details', 'motion', 'depthWeight', 'rimAlerts', 'enemyAnim', 'hitFeedback', 'evolve']) assert.equal(p[s], true, k + ': surface switch ' + s);
  }
  // The approved values as literally recorded for the owner (M6 review): a change to either side fails.
  assert.equal(hash(REDUX_PRESETS.A), hash({ energy: 95, lines: 125, surfaces: 135, halo: 50, activity: 70, palette: 'spectrum', surfaceMode: 'reactive', lane: true, object: true, details: true, motion: true,
    depthWeight: true, rimAlerts: true, enemyAnim: true, hitFeedback: true, evolve: true, shot: 'streak', debris: 'spray', trails: 'subtle', enemyDesign: 'redux', enemyStyle: 'class', enemyAccent: 70,
    particleDepth: 'screen', particleSpeed: 100, particleLife: 100, particleSize: 100, particleSpin: 100, playerDesign: 'wing', projectileDesign: 'dart', spikeDesign: 'needle', zapDesign: 'cascade', deathDesign: 'shards', shellDesign: 'material',
    background: 'black', backgroundStrength: 45, backgroundMotion: 35, backgroundDetail: 65, transitionStars: 'streaks', starStreak: 65, hud: 'original', scoreFeedback: 'off', reduced: false }));
  assert.deepEqual(REDUX_BACKDROPS, STUDY_BACKGROUNDS, 'the backdrops the study keeps');
  assert.ok(!REDUX_BACKDROPS.some(([k]) => k === 'depth' || k === 'horizon'));
  assert.deepEqual(DECOR_LITE, { halo: 0, backgroundMotion: 0, trails: 'off' }, 'the fallback drops decoration only');
});

test('M6B: the display options follow the settings: backdrop, reduced motion, flash reduction, decorative fallback', () => {
  const d = new ProductionDisplay();
  d.configure(settingsFor('redux', 'B', { reduxBackground: 'nebula' }));
  assert.deepEqual([d.renderer, d.appearance, d.reduxBackground], ['redux', 'B', 'nebula']);
  let o = d.reduxOptions();
  assert.deepEqual([o.background, o.reduced, o.halo, o.trails], ['nebula', false, 50, 'subtle']);
  d.prefersReducedMotion = true;
  assert.equal(d.reduxOptions().reduced, true, 'reduced motion: no decorative motion, trails or added flashes');
  d.prefersReducedMotion = false;
  d.configure(settingsFor('redux', 'B', { reduceFlashing: 'strict' }));
  assert.equal(d.reduxOptions().reduced, true, 'flash reduction also stops the added effects');
  d.lite = true;
  o = d.reduxOptions();
  assert.deepEqual([o.halo, o.backgroundMotion, o.trails, o.particleLife, o.enemyDesign], [0, 0, 'off', 100, 'redux']);
  d.configure(settingsFor('classic', 'Q', { reduxBackground: 'depth' }));
  assert.deepEqual([d.renderer, d.appearance, d.reduxBackground], ['classic', 'A', 'black'], 'unknown values fall back');
});

test('M6B: game states are identical with any renderer and with live switches every few steps, through deaths and level changes', () => {
  const plain = new Game(data, { seed: 108, startLevel: 1 }), shown = new Game(data, { seed: 108, startLevel: 1 });
  const d = new ProductionDisplay(), order = ['classic', 'A', 'B', 'C', 'classic', 'C', 'B'];
  const phases = new Set(), levels = new Set();
  let switches = 0;
  for (let t = 0; t < 2600 && plain.phase !== 'over'; t++) {
    if (t % 7 === 0) { const w = order[(t / 7) % order.length]; d.configure(settingsFor(w === 'classic' ? 'classic' : 'redux', w === 'classic' ? 'A' : w, { reduxBackground: ['black', 'stars', 'nebula', 'aurora'][t % 4] })); switches++; }
    const input = scripted(t);
    plain.step({ ...input });
    const r = d.track(shown, () => shown.step({ ...input }));
    assert.equal(r, undefined);
    if (t % 3 === 0) d.draw(recordingContext(320, 240), shown, { advanced: true });
    assert.equal(state(shown), state(plain), 'step ' + t);
    phases.add(plain.phase); levels.add(plain.level.lvNumber);
  }
  assert.ok(switches > 300);
  for (const p of ['intro', 'play', 'fly']) assert.ok(phases.has(p), 'covered phase ' + p);
  assert.ok(levels.size >= 2, 'crossed a level change');
});

test('M6B: title demos and the screens around the game keep their states; Redux draws them in the appearance', () => {
  const a = new TitleSequence(data, { rngSeed: 42 }), b = new TitleSequence(data, { rngSeed: 42 }), d = new ProductionDisplay();
  d.configure(settingsFor('redux', 'C'));
  let demoFrames = 0;
  for (let t = 0; t < 2400; t++) {
    a.step({});
    d.track(b, () => b.step({}));
    if (b.demo) demoFrames++;
    if (t % 5 === 0) { d.configure(settingsFor(t % 10 ? 'redux' : 'classic', 'ABC'[t % 3])); d.draw(recordingContext(320, 240), b, { advanced: true }); }
    assert.equal(hash([a.stepCount, a.demo ? a.demo.snapshot() : null, a.demo ? a.demo.dl : null]), hash([b.stepCount, b.demo ? b.demo.snapshot() : null, b.demo ? b.demo.dl : null]), 'title step ' + t);
  }
  assert.ok(demoFrames > 100, 'a demo ran');
});

test('M6B: a Redux appearance never falls back to Classic: title, demo, level select, every game phase, game over', () => {
  const d = new ProductionDisplay(), calls = [];
  const classic = Display.prototype.draw;
  Display.prototype.draw = function (...args) { calls.push(this.renderer); return classic.apply(this, args); };
  try {
    for (const k of ['A', 'B', 'C']) {
      d.configure(settingsFor('redux', k));
      const screens = [new TitleSequence(data, { rngSeed: 3 }), new LevelSelect(data, { restart: 0, highestLastLevel: 9, saved: data.savedGames.arcade, memory: { thelevel: 0 } }),
        new GameOver(data, { score: 12345, restart: 0, table: data.scoreTables.arcade, rngSeed: 4 })];
      for (const s of screens) for (let t = 0; t < 60; t++) { d.track(s, () => s.step({})); d.draw(recordingContext(160, 120), s, { advanced: true }); }
      const g = new Game(data, { seed: 108, startLevel: 1 }), phases = new Set();
      for (let t = 0; t < 1600 && g.phase !== 'over'; t++) { d.track(g, () => g.step(scripted(t))); d.draw(recordingContext(160, 120), g, { advanced: true }); phases.add(g.phase); }
      assert.ok(phases.has('fly') && phases.has('intro'), 'transitions drawn');
    }
    assert.deepEqual(calls, [], 'the Classic renderer was never asked to draw while a Redux appearance was shown');
    d.configure(settingsFor('classic'));
    d.draw(recordingContext(160, 120), new Game(data, { seed: 1 }));
    assert.deepEqual(calls, ['classic'], 'Classic draws through the existing Display');
  } finally { Display.prototype.draw = classic; }
});

test('M6B: switching to Redux in the middle of a fly-through finds the travel layers already watched (no Classic frame, no reset)', () => {
  const d = new ProductionDisplay(), g = new Game(data, { seed: 108, startLevel: 1 });
  d.configure(settingsFor('classic'));
  let t = 0;
  for (; t < 4000 && g.phase !== 'fly'; t++) d.track(g, () => g.step(scripted(t)));
  assert.equal(g.phase, 'fly');
  for (let i = 0; i < 8; i++, t++) d.track(g, () => g.step(scripted(t)));
  assert.ok(d.studyTrace.fields.length > 0, 'the fly-through field was watched while Classic was shown');
  const renderer = d.studyRenderer;
  d.configure(settingsFor('redux', 'B'));
  const log = recordingContext(320, 240);
  d.draw(log, g, { advanced: true });
  assert.equal(d.studyRenderer, renderer, 'the same renderer state continues');
  assert.ok(log.log.length > 100);
});

test('M6B: Classic draws exactly what the existing Display draws, every frame, while the Redux history is watched', () => {
  const g = new Game(data, { seed: 7, startLevel: 3 }), prod = new ProductionDisplay(), plain = new Display();
  for (const s of [{ ...visualDefaults() }, { ...visualDefaults(), ...ORIGINAL_PRESET, reduceFlashing: 'off' }, { ...visualDefaults(), background: 'subtle', reduceFlashing: 'strict' }]) {
    prod.configure(s); plain.configure({ ...s, look: 'classic' });
    for (let t = 0; t < 300; t++) {
      prod.track(g, () => g.step(scripted(t)));
      if (t % 10) continue;
      const a = recordingContext(), b = recordingContext();
      prod.draw(a, g, { advanced: true }); plain.draw(b, g, { advanced: true });
      assert.deepEqual(a.log, b.log, 'frame ' + t);
    }
  }
});

test('M6B: a resumed run is drawn as if it had never been suspended (the rebuild watches its last steps)', () => {
  const start = { seed: 108, startLevel: 1, options: {}, restart: 0, scoreTable: null, saved: null };
  const live = new Game(data, { seed: 108, startLevel: 1 }), d1 = new ProductionDisplay(), steps = [];
  for (const d of [d1]) d.configure(settingsFor('redux', 'A', { reduxBackground: 'stars' }));
  // Stop where debris, a trail and a recent impact are all on screen (level 2, about step 625).
  for (let t = 0; t < 2000; t++) {
    const i = scripted(t); steps.push(packInput(i)); d1.track(live, () => live.step(i));
    const r = d1.studyRenderer;
    if (t > 500 && r.particles.length > 20 && r.trail.length > 1 && r.recent.length > 0) break;
  }
  assert.ok(d1.studyRenderer.particles.length > 20 && d1.studyRenderer.trail.length > 1, 'a moment with presentation-only history');
  const d2 = new ProductionDisplay();
  d2.configure(settingsFor('redux', 'A', { reduxBackground: 'stars' }));
  const rb = rebuilder(data, { start, optionChanges: [] }, steps, { watch: (g, stepIt) => d2.track(g, stepIt), watchSteps: REDUX_HISTORY_STEPS });
  rb.step();
  assert.equal(state(rb.game), state(live), 'the rebuilt run is the same run');
  for (const k of ['A', 'B', 'C']) {
    d1.configure(settingsFor('redux', k)); d2.configure(settingsFor('redux', k));
    const a = recordingContext(), b = recordingContext();
    d1.draw(a, live, { advanced: false }); d2.draw(b, rb.game, { advanced: false });
    assert.deepEqual(b.log, a.log, k + ': same picture after resume');
  }
  const without = rebuilder(data, { start, optionChanges: [] }, steps);
  without.step();
  assert.equal(state(without.game), state(live), 'watching changes nothing in the rebuild');
  // Without the watched history (the M6 review's known limitation) the first frame differs.
  const d3 = new ProductionDisplay(), c = recordingContext(), e = recordingContext();
  d3.configure(settingsFor('redux', 'A')); d1.configure(settingsFor('redux', 'A'));
  d3.draw(c, without.game, { advanced: false }); d1.draw(e, live, { advanced: false });
  assert.notDeepEqual(c.log, e.log, 'the unwatched rebuild would show a different first frame');
});

test('M6B: the toggle key: rebindable, R by default, never a game input, not during name entry or key capture, browser shortcuts first', () => {
  const keys = presetBindings('modern').keys;
  assert.deepEqual(keys.toggleRenderer, ['KeyR']);
  assert.deepEqual(presetBindings('original').keys.toggleRenderer, ['KeyR']);
  assert.ok(ACTIONS.includes('toggleRenderer'));
  const ev = (code, more = {}) => ({ code, key: code.slice(3).toLowerCase(), ctrl: false, alt: false, meta: false, repeat: false, inField: false, ...more });
  const ctx = (screen, more = {}) => ({ capturing: false, resumePending: false, screen, active: true, bound: actionForKey(keys, 'KeyR'), reverseKeys: false, ...more });
  for (const screen of ['game', 'title', 'select']) assert.deepEqual(keyRoute(ev('KeyR'), ctx(screen)), { route: 'toggle-renderer', prevent: true }, screen);
  assert.equal(keyRoute(ev('KeyR'), ctx('gameover')).route, 'type', 'name entry: R is a letter');
  assert.equal(keyRoute(ev('KeyR'), ctx('game', { capturing: true })).route, 'capture', 'rebinding takes the key');
  assert.equal(keyRoute(ev('KeyR'), ctx('game', { active: false })).route, 'ignore', 'not while the settings are up');
  assert.equal(keyRoute(ev('KeyR', { meta: true }), ctx('game')).route, 'browser', 'Cmd+R reloads, as always');
  assert.equal(keyRoute(ev('KeyR', { ctrl: true }), ctx('game')).route, 'browser');
  assert.deepEqual(keyRoute(ev('KeyR', { repeat: true }), ctx('game')), { route: 'ignore', prevent: true }, 'holding R switches once');
  assert.equal(keyRoute(ev('Escape'), ctx('game', { bound: null })).route, 'pause', 'Escape still pauses');
  // Conflicts follow the existing rule: one action per key, taken away from the other action.
  const moved = assignKey(keys, 'fire', 'KeyR', 1);
  assert.deepEqual([moved.keys.fire, moved.keys.toggleRenderer, moved.moved], [['Space', 'KeyR'], [], { from: 'toggleRenderer' }]);
  assert.equal(keyRoute(ev('KeyR'), ctx('game', { bound: actionForKey(moved.keys, 'KeyR') })).route, 'game', 'rebound to fire: a game key');
  const toT = assignKey(keys, 'toggleRenderer', 'KeyT');
  assert.deepEqual(toT.keys.toggleRenderer, ['KeyT', 'KeyR']);
  assert.deepEqual(unboundActions({ ...keys, toggleRenderer: [] }, { 0: 'fire', 1: 'pause', 2: 'zap' }), [], 'an unbound toggle is not a stranded control');
  assert.equal(assignKey(keys, 'toggleRenderer', 'Escape').refused, 'Escape is reserved');
  // The input state never sees it: R held does nothing to a step.
  const input = new InputState(keys);
  input.keyDown('KeyR');
  assert.deepEqual(input.take(), emptyInput());
});

test('M6B: corrected steering defaults move the projected ship the way the control points; the level select too', () => {
  const s = defaultSettings();
  assert.deepEqual([s.mouseMode, s.reverseKeys], ['left-clockwise', true]);
  for (const action of ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'mouse-left', 'mouse-right', 'pad-left', 'pad-right']) {
    const g = new Game(data, { seed: 108, startLevel: 1, options: { ...MOUSE_MODES[s.mouseMode] } });
    let trace;
    for (let j = 0; j < 300; j++) { trace = studyStep({ game: g, step: () => g.step(emptyInput()) }); if (g.phase === 'play' && trace.actors.some((a) => a.kind === 'Player')) break; }
    const center = () => studyPlayerModel(trace.actors.find((a) => a.kind === 'Player'), 'wing').center[0];
    const x0 = center(), input = new InputState(s.keys);
    input.configure({ keys: s.keys, mouse: s.mouseButtons, reverseKeys: s.reverseKeys });
    const left = ['ArrowLeft', 'KeyA', 'mouse-left', 'pad-left'].includes(action);
    for (let j = 0; j < 3; j++) {
      if (action.startsWith('mouse')) input.mouseMove(left ? -8 : 8, 0);
      else if (action.startsWith('pad')) input.setPad({ left, right: !left });
      else input.keyDown(action);
      trace = studyStep({ game: g, step: () => g.step(input.take()) });
    }
    assert.ok(left ? center() < x0 : center() > x0, action + ' should move ' + (left ? 'left' : 'right') + ' on screen');
  }
  // The shell passes reverseKeys false to the level select: Right always raises the level.
  const ctx = { capturing: false, resumePending: false, screen: 'select', active: true, reverseKeys: false };
  assert.deepEqual(keyRoute({ code: 'ArrowRight', key: 'ArrowRight' }, { ...ctx, bound: 'right' }), { route: 'scroll', dir: 1, prevent: true });
  assert.deepEqual(padRoute({ right: true }, { screen: 'select', paused: false, panel: false, focused: true, reverseKeys: false }), [{ action: 'scroll', dir: 1 }]);
});

test('M6B: the decorative fallback engages only on a sustained slow frame rate, once, and ignores stalls', () => {
  const b = new FrameBudget({ limitMs: 24, frames: 10 });
  for (let i = 0; i < 50; i++) assert.equal(b.feed(16.7), false);
  for (let i = 0; i < 9; i++) assert.equal(b.feed(400), false, 'a stall (another tab, a breakpoint) is not slowness');
  for (let i = 0; i < 9; i++) b.feed(30);
  b.reset();
  for (let i = 0; i < 9; i++) assert.equal(b.feed(30), false);
  assert.equal(b.feed(30), true, 'ten slow frames in a row');
  assert.equal(b.engaged, true);
  assert.equal(b.feed(30), false, 'engages once');
});

test('M6B pause menu: rows, wrapping, value changes, disabled reasons, actions, hit areas, and it fits the frame', async () => {
  const { PauseMenu } = await import('../src/shell/pausemenu.mjs');
  const st = { look: 'classic', muted: false, acted: 0 };
  const menu = new PauseMenu([
    { id: 'resume', label: 'RESUME', act: () => st.acted++ },
    { id: 'look', label: 'LOOK', values: [['classic', 'CLASSIC'], ['A', 'SPECTRAL'], ['B', 'GLASS'], ['C', 'RAILS']], get: () => st.look, set: (v) => { st.look = v; } },
    { id: 'sound', label: 'SOUND', values: [[false, 'ON'], [true, 'MUTED']], get: () => st.muted, set: (v) => { st.muted = v; } },
    { id: 'save', label: 'SAVE GAME', disabled: () => 'Save game works only during play', act: () => st.acted++ },
    { id: 'settings', label: 'ALL SETTINGS', act: () => st.acted++ },
  ]);
  menu.hint = 'ARROWS OR MOUSE - ENTER CHOOSES - ESC RESUMES';
  menu.open('The window lost focus');
  assert.equal(menu.row.id, 'resume');
  assert.equal(menu.move(-1).id, 'settings', 'up from the top wraps');
  assert.equal(menu.move(1).id, 'resume');
  menu.move(1);
  assert.ok(menu.change(-1)); assert.equal(st.look, 'C', 'left from Classic wraps to Rails');
  menu.change(1); menu.change(1); assert.equal(st.look, 'A');
  assert.equal(menu.describe(), 'LOOK: SPECTRAL');
  assert.ok(menu.activate()); assert.equal(st.look, 'B', 'Enter on a value row steps it');
  menu.move(1); menu.activate(); assert.equal(st.muted, true);
  menu.move(1);
  assert.equal(menu.activate(), false); assert.equal(st.acted, 0, 'a disabled row does nothing');
  assert.equal(menu.message, 'Save game works only during play', 'and says why');
  assert.match(menu.describe(), /not available/);
  menu.move(1); menu.activate(); assert.equal(st.acted, 1);
  // Layout: everything inside the 640 x 480 frame, rows hit where they are drawn.
  const byRole = menu.lines();
  for (const [role, l] of Object.entries(byRole)) for (let i = 0; i < l.length; i += 2) {
    assert.ok(l[i] >= 0 && l[i] <= 640 && l[i + 1] >= 0 && l[i + 1] <= 480, role + ' line inside the frame');
  }
  assert.ok(byRole.title.length && byRole.selected.length && byRole.disabled.length && byRole.hint.length && byRole.arrow.length);
  const { rows } = menu.layout();
  rows.forEach((r, i) => { assert.deepEqual(menu.hit(200, (r.y0 + r.y1) / 2), { index: i, part: 'row' }); });
  assert.equal(menu.hit((rows[1].right[0] + rows[1].right[1]) / 2, (rows[1].y0 + rows[1].y1) / 2).part, 'right');
  assert.equal(menu.hit((rows[1].left[0] + rows[1].left[1]) / 2, (rows[1].y0 + rows[1].y1) / 2).part, 'left');
  assert.equal(menu.hit(200, 20), null);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].y0 >= rows[i - 1].y1 - 1, 'rows do not overlap');
});

test('M6B pause menu drawing: over the paused frame in Classic or the appearance, the game untouched', async () => {
  const { PauseMenu } = await import('../src/shell/pausemenu.mjs');
  const menu = new PauseMenu([{ id: 'resume', label: 'RESUME', act() {} }, { id: 'look', label: 'LOOK', values: [['classic', 'CLASSIC']], get: () => 'classic', set() {} }]);
  const g = new Game(data, { seed: 108, startLevel: 8 }), d = new ProductionDisplay();
  for (let t = 0; t < 200; t++) d.track(g, () => g.step(scripted(t)));
  const before = state(g);
  for (const [renderer, k] of [['classic', 'A'], ['redux', 'A'], ['redux', 'B'], ['redux', 'C']]) {
    d.configure(settingsFor(renderer, k));
    const c = recordingContext(1280, 960);
    d.draw(c, g, { advanced: false });
    const n = c.log.length;
    d.drawPauseMenu(c, g, menu.lines());
    const added = c.log.slice(n);
    assert.ok(added.some((x) => x[0] === 'fillRect') && added.filter((x) => x[0] === 'stroke').length >= 4, renderer + k + ': dims the field and strokes the lettering');
    const strokes = added.filter((x) => x[0] === 'set' && x[1] === 'strokeStyle').map((x) => x[2]);
    if (renderer === 'classic') assert.ok(!strokes.some((x) => /0\.160\)/.test(x)), 'Classic: plain hard lines, no halo');
    else assert.ok(strokes.some((x) => /0\.160\)/.test(x)), k + ': the appearance\'s halo');
  }
  d.prefersReducedMotion = true;
  const c = recordingContext();
  d.drawPauseMenu(c, g, menu.lines());
  assert.ok(!c.log.some((x) => x[0] === 'set' && x[1] === 'strokeStyle' && /0\.160\)/.test(x[2])), 'reduced motion: no halo');
  assert.equal(state(g), before, 'drawing the menu changes nothing in the game');
});

test('M6B main menu: logo sweep, REDUX half a second after ARASHI first appears (overlapping), demo after 10 idle seconds, any input ends it', async () => {
  const { MainMenu, MENU_IDLE_STEPS, REDUX_DELAY_STEPS, LOGO_LIFT } = await import('../src/shell/mainmenu.mjs');
  const { TitleBrand } = await import('../src/shell/brand.mjs');
  assert.deepEqual([MENU_IDLE_STEPS, REDUX_DELAY_STEPS], [200, 10], '10 s and 0.5 s at 20.05 steps a second');
  const m = new MainMenu(data, { rngSeed: 5 }), brand = new TitleBrand('outline');
  let t = 0, logoAt = null, sweptAt = null, markAt = null;
  for (; t < 400 && markAt === null; t++) {
    m.step(); brand.step(m.brandSource);
    if (m.dl.lines.length && logoAt === null) logoAt = t;
    if (m.swept && sweptAt === null) sweptAt = t;
    if (brand.lines.length && markAt === null) markAt = t;
    for (let i = 1; i < m.dl.lines.length; i += 5) assert.ok(m.dl.lines[i] < 480 - LOGO_LIFT + 10, 'the logo is lifted above the rows');
  }
  assert.equal(m.events[0] === undefined || m.events[0] === 'Blast', true);
  assert.equal(logoAt, 0, 'ARASHI starts to sweep in on the first step');
  assert.ok(sweptAt > 50, 'the original sweep runs as before (' + sweptAt + ' steps)');
  // Owner ruling 2026-12-21 (correcting 2026-12-20): REDUX visibly begins 0.5 s after ARASHI has finished
  // sweeping in; it never draws while ARASHI is still writing out.
  assert.equal(markAt - sweptAt, REDUX_DELAY_STEPS, 'REDUX begins exactly 10 steps (0.5 s) after ARASHI is complete (' + (markAt - sweptAt) + ' steps)');
  assert.ok(markAt > sweptAt, 'no overlap: REDUX only after the sweep');
  let lines = 0; for (let i = 0; i < 30; i++) { m.step(); brand.step(m.brandSource); lines = brand.lines.length; }
  assert.ok(lines > 40 && m.dl.lines.length > 100, 'logo and mark stay up');
  // Idle: the demo starts after 10 s without input; input before that restarts the count.
  m.wake();
  for (let i = 0; i < MENU_IDLE_STEPS - 1; i++) m.step();
  assert.equal(m.demo, null, 'not before 10 s');
  m.wake(); m.step();
  assert.equal(m.demo, null, 'input restarts the count');
  let waited = 1;
  while (!m.demo && waited < 2 * MENU_IDLE_STEPS) { m.step(); waited++; }
  assert.ok(m.demo instanceof Game && waited === MENU_IDLE_STEPS, 'a demo after exactly 10 idle seconds (' + waited + ' steps)');
  assert.ok([128, 129, 130, 131].includes(m.demoId), 'one of the four title demos');
  assert.equal(m.brandSource, null, 'no mark over the demo');
  // The demo replays exactly as the recording does on its own.
  const ref = new Game(data, { playback: data.demos[m.demoId], restart: 0, scoreTable: data.scoreTables.arcade });
  for (let i = 0; i < 300 && m.demo; i++) { m.step(); ref.step(); assert.equal(state(m.demo), state(ref), 'demo step ' + i); }
  m.stopDemo();
  assert.equal(m.demo, null); assert.equal(m.idle, 0);
  m.step();
  assert.ok(m.dl.lines.length > 100 && m.brandSource === null, 'back: the logo at once, REDUX again half a second later');
  for (let i = 0; i < REDUX_DELAY_STEPS; i++) m.step();
  assert.ok(m.brandSource);
});

test('M6B main menu rows sit under the logo and mark, inside the frame', async () => {
  const { PauseMenu } = await import('../src/shell/pausemenu.mjs');
  const { LOGO_LIFT } = await import('../src/shell/mainmenu.mjs');
  const menu = new PauseMenu([{ id: 'start', label: 'START GAME', act() {} }, { id: 'mode', label: 'MODE', values: [[0, 'ARCADE'], [1, 'PRACTICE']], get: () => 0, set() {} },
    { id: 'resume', label: 'RESUME SUSPENDED RUN', act() {} }, { id: 'settings', label: 'SETTINGS', act() {} }], { title: null, top: 336, labelX: 200, valueX: 330 });
  menu.hint = 'ARROWS OR MOUSE - ENTER CHOOSES';
  const ys = Object.values(menu.lines()).flatMap((l) => l.filter((_, i) => i % 2 === 1)), xs = Object.values(menu.lines()).flatMap((l) => l.filter((_, i) => i % 2 === 0));
  assert.ok(Math.min(...ys) > 381 - LOGO_LIFT + 10, 'below the lifted REDUX mark (its lowest point is 381 before the lift)');
  assert.ok(Math.max(...ys) <= 480 && Math.min(...xs) >= 0 && Math.max(...xs) <= 640);
  assert.ok(!menu.layout().texts.some((t) => t.role === 'title'), 'no title over the logo');
});

// ---- PMO review of 05cef73 ----

test('PMO finding 1: a held Escape or pause key acts once; each pause, resume and stay-paused needs a fresh press', async () => {
  const { menuKeyAction } = await import('../src/app/routing.mjs');
  const ctx = { capturing: false, resumePending: false, screen: 'game', active: true, bound: null, reverseKeys: false };
  const esc = (repeat) => ({ code: 'Escape', key: 'Escape', repeat });
  assert.deepEqual(keyRoute(esc(false), ctx), { route: 'pause', prevent: true });
  assert.deepEqual(keyRoute(esc(true), ctx), { route: 'ignore', prevent: true }, 'a repeat does not pause again');
  assert.deepEqual(keyRoute({ code: 'KeyP', key: 'p', repeat: true }, { ...ctx, bound: 'pause' }), { route: 'ignore', prevent: true }, 'nor the pause key');
  assert.deepEqual(keyRoute(esc(true), { ...ctx, active: false, resumePending: true }), { route: 'ignore', prevent: true }, 'a repeat does not count as "stay paused"');
  assert.equal(keyRoute(esc(false), { ...ctx, active: false, resumePending: true }).route, 'stay-paused');
  // On the vector menus: Escape (back / resume), pause, choose and toggle need a fresh press; arrows repeat.
  assert.equal(menuKeyAction(esc(false), null).action, 'back');
  assert.equal(menuKeyAction(esc(true), null).action, 'ignore', 'held Escape does not resume');
  assert.equal(menuKeyAction({ code: 'KeyP', key: 'p', repeat: true }, 'pause').action, 'ignore');
  assert.equal(menuKeyAction({ code: 'KeyP', key: 'p', repeat: false }, 'pause').action, 'back');
  assert.equal(menuKeyAction(esc(false), null, { resumePending: true }).action, 'stay');
  assert.equal(menuKeyAction(esc(true), null, { resumePending: true }).action, 'ignore');
  assert.equal(menuKeyAction({ code: 'Enter', key: 'Enter', repeat: true }, null).action, 'ignore');
  assert.equal(menuKeyAction({ code: 'ArrowDown', key: 'ArrowDown', repeat: true }, null).action, 'down', 'holding an arrow keeps moving');
  assert.equal(menuKeyAction({ code: 'KeyR', key: 'r', repeat: true }, 'toggleRenderer').action, 'ignore');
});

test('PMO finding 2: the renderer toggle works the same in play and in the menus; arrows, Enter and Escape always work a menu', async () => {
  const { menuKeyAction, MENU_PRIMARY_KEYS } = await import('../src/app/routing.mjs');
  assert.deepEqual(MENU_PRIMARY_KEYS, ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'NumpadEnter', 'Escape']);
  const k = (code, key = code) => ({ code, key, repeat: false });
  // Default R, and a custom binding on a secondary menu key: the toggle wins everywhere.
  assert.equal(menuKeyAction(k('KeyR', 'r'), 'toggleRenderer').action, 'toggle');
  assert.equal(menuKeyAction(k('KeyW', 'w'), 'toggleRenderer').action, 'toggle', 'W bound to the toggle switches in the menus too');
  assert.equal(menuKeyAction(k('KeyW', 'w'), null).action, 'up', 'unbound W still moves');
  assert.equal(menuKeyAction(k('Space', ' '), 'toggleRenderer').action, 'toggle');
  const game = { capturing: false, resumePending: false, screen: 'game', active: true, reverseKeys: false };
  assert.equal(keyRoute(k('KeyW', 'w'), { ...game, bound: 'toggleRenderer' }).route, 'toggle-renderer');
  // A binding on a primary menu key: in play it toggles; in every menu the key keeps its menu meaning.
  for (const code of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']) {
    assert.equal(keyRoute(k(code), { ...game, bound: 'toggleRenderer' }).route, 'toggle-renderer', code + ' toggles in play');
    assert.notEqual(menuKeyAction(k(code), 'toggleRenderer').action, 'toggle', code + ' still works the vector menus');
    assert.notEqual(menuKeyAction(k(code), 'pause').action, 'back', code + ' bound to pause does not leave the menu');
  }
  const select = { ...game, screen: 'select' };
  assert.deepEqual(keyRoute(k('ArrowRight'), { ...select, bound: 'toggleRenderer' }), { route: 'scroll', dir: 1, prevent: true }, 'level select: the arrow still scrolls');
  assert.equal(keyRoute(k('Enter'), { ...select, bound: 'toggleRenderer' }).route, 'quit', 'level select: Enter still goes back');
  assert.equal(keyRoute(k('KeyW', 'w'), { ...select, bound: 'toggleRenderer' }).route, 'toggle-renderer', 'level select: a non-menu key toggles');
  assert.equal(menuKeyAction(k('Escape'), 'toggleRenderer').action, 'back');
});

test('High Scores: Arcade and Practice, all 50 ranks, scrolling clamps, switching, read-only, inside the frame', async () => {
  const { ScoreBoard, SCORES_VISIBLE } = await import('../src/shell/scoreboard.mjs');
  const tables = JSON.parse(JSON.stringify(data.scoreTables));
  tables.arcade[1] = { score: 123456, name: 'RBC   ' }; tables.practice[50] = { score: 777, name: 'LAST  ' };
  const before = JSON.stringify(tables);
  const b = new ScoreBoard(tables, 'arcade');
  assert.deepEqual([b.ranks, b.first, b.last, SCORES_VISIBLE], [50, 1, 13, 13]);
  const words = (bd) => bd.layout().texts.map((t) => t.text);
  assert.ok(words(b).includes('123456') && words(b).includes('RBC') && words(b).includes('1') && words(b).includes('ARCADE'));
  assert.equal(b.scroll(-1), false, 'not above rank 1');
  b.scroll(100);
  assert.deepEqual([b.first, b.last], [38, 50], 'down to rank 50, no further');
  assert.equal(b.scroll(1), false);
  b.switchTable(1);
  assert.deepEqual([b.table, b.first], ['practice', 1], 'the other table, from its top');
  b.scroll(99);
  assert.ok(words(b).includes('777') && words(b).includes('LAST') && words(b).includes('50'), 'rank 50 shown');
  b.switchTable(-1);
  assert.equal(b.table, 'arcade');
  // A screen reader hears every entry shown on opening, switching or jumping, and the new entry on a step.
  const page = b.describe();
  assert.match(page, /^High scores, Arcade: ranks 1 to 13 of 50\. 1: 123456, RBC; 2: 30000, no name; .*; 13: 20000, no name\.$/);
  assert.equal(page.split('; ').length, 13, 'all thirteen entries');
  b.scroll(1);
  assert.equal(b.describeStep(1), '14: 20000, no name. Ranks 2 to 14 of 50.');
  assert.equal(b.describeStep(-1), '2: 30000, no name. Ranks 2 to 14 of 50.');
  b.scroll(-1);
  for (const [role, l] of Object.entries(b.lines())) for (let i = 0; i < l.length; i += 2) assert.ok(l[i] >= 0 && l[i] <= 640 && l[i + 1] >= 0 && l[i + 1] <= 480, role + ' inside the frame');
  const h = b.layout().header, mid = (h.y0 + h.y1) / 2;
  assert.equal(b.hit((h.left[0] + h.left[1]) / 2, mid), 'left');
  assert.equal(b.hit((h.right[0] + h.right[1]) / 2, mid), 'right');
  assert.equal(b.hit(320, 300), null);
  assert.equal(JSON.stringify(tables), before, 'viewing never changes a table');
  assert.equal(new ScoreBoard(tables, 'practice').table, 'practice', 'opens on the given mode');
});

test('High Scores view of the main menu: no logo, no mark, no demo countdown; back restores the menu', async () => {
  const { MainMenu, MENU_IDLE_STEPS } = await import('../src/shell/mainmenu.mjs');
  const m = new MainMenu(data, { rngSeed: 2 });
  for (let i = 0; i < 160; i++) m.step();
  assert.ok(m.swept && m.brandSource);
  m.showScores(); m.step();
  assert.deepEqual([m.view, m.dl.lines.length, m.brandSource], ['scores', 0, null]);
  for (let i = 0; i < MENU_IDLE_STEPS * 2; i++) m.step();
  assert.equal(m.demo, null, 'reading the tables never starts a demo');
  m.showMenu(); m.step();
  assert.ok(m.view === 'menu' && m.dl.lines.length > 100 && m.idle === 1);
});

test('main menu with every row (Resume suspended run present) stays readable under the logo', async () => {
  const { PauseMenu } = await import('../src/shell/pausemenu.mjs');
  const rows = ['START GAME', 'MODE', 'RESUME SUSPENDED RUN', 'HIGH SCORES', 'SETTINGS'].map((label, i) => (i === 1 ? { id: 'mode', label, values: [[0, 'PRACTICE']], get: () => 0, set() {} } : { id: label, label, act() {} }));
  const menu = new PauseMenu(rows, { title: null, top: 336, labelX: 200, valueX: 330 });
  menu.hint = 'ARROWS OR MOUSE - ENTER CHOOSES';
  const { texts, rows: boxes } = menu.layout();
  const hint = texts.find((t) => t.role === 'hint'), lastRow = Math.max(...texts.filter((t) => t.role !== 'hint').map((t) => t.y));
  assert.ok(lastRow <= 440 && hint.y - lastRow >= 24, 'a clear gap above the hint (' + lastRow + ', ' + hint.y + ')');
  assert.ok(boxes[0].y0 >= 381 - 90 + 10, 'below the lifted mark');
  for (const [, l] of Object.entries(menu.lines())) for (let i = 0; i < l.length; i += 2) assert.ok(l[i] <= 640 && l[i + 1] <= 480);
});

test('PMO finding 4: the main menu never counts towards a demo while the page is in the background', async () => {
  const { MainMenu, MENU_IDLE_STEPS } = await import('../src/shell/mainmenu.mjs');
  const m = new MainMenu(data, { rngSeed: 9 });
  for (let i = 0; i < 160; i++) m.step();
  m.idle = MENU_IDLE_STEPS - 1;
  for (let i = 0; i < MENU_IDLE_STEPS * 3; i++) { m.step({ counting: false }); assert.equal(m.idle, 0); }
  assert.equal(m.demo, null, 'no demo in the background, however long');
  let n = 0;
  while (!m.demo) { m.step(); n++; }
  assert.equal(n, MENU_IDLE_STEPS, 'back in the foreground: a full 10 s countdown from zero');
});

test('release cleanup: Pause or the toggle bound to an arrow or Enter never takes over the level select', () => {
  const k = (code) => ({ code, key: code, repeat: false });
  const select = { capturing: false, resumePending: false, screen: 'select', active: true, reverseKeys: false };
  for (const bound of ['pause', 'toggleRenderer']) {
    assert.deepEqual(keyRoute(k('ArrowRight'), { ...select, bound }), { route: 'scroll', dir: 1, prevent: true }, bound + ' on ArrowRight: the level select still scrolls');
    assert.deepEqual(keyRoute(k('ArrowLeft'), { ...select, bound }), { route: 'scroll', dir: -1, prevent: true });
    assert.equal(keyRoute(k('Enter'), { ...select, bound }).route, 'quit', bound + ' on Enter: still goes back');
    assert.equal(keyRoute(k('ArrowRight'), { ...select, screen: 'game', bound }).route, bound === 'pause' ? 'pause' : 'toggle-renderer', 'in play the bound arrow does its action');
  }
  assert.equal(keyRoute(k('KeyO'), { ...select, bound: 'pause' }).route, 'pause', 'a non-menu key bound to Pause pauses the level select');
  assert.equal(keyRoute(k('Escape'), { ...select, bound: null }).route, 'pause', 'Escape always pauses it');
});
