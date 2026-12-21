// M7 presentation (render/present.mjs): presenting between steps never changes the game, the twin's
// next step is the real next step, the mouse preview is the game's own steering, presented frames keep
// the structure of the current step and move evenly, and the cadence keeps pictures even and never
// fewer than the original 20 Hz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game, emptyInput, HeroPlaying } from '../src/core/game.mjs';
import { DEPTH, FIELDSTART } from '../src/core/grid.mjs';
import { stateHash } from '../src/shell/suspend.mjs';
import { MainMenu } from '../src/shell/mainmenu.mjs';
import { studyStep } from '../src/render/fx/redux-study.mjs';
import { ProductionDisplay } from '../src/render/production.mjs';
import { InputState, MOUSE_MODES } from '../src/app/input.mjs';
import { visualDefaults } from '../src/shell/records.mjs';
import { Presenter, Cadence, PresentStats, MIN_RATE, cloneGame, speculate, previewRawpos, shipLines, stepRecord, pairRecords, blend, pictureSignature, PRESENT_MODES, presentMode } from '../src/render/present.mjs';
import { data } from './helpers.mjs';
import { recordingContext } from './render-helpers.mjs';

const TICK_MS = 1000 / 60.15, STEP_MS = 3 * TICK_MS;
// A scripted player: mouse turns, fire, now and then a key turn and a zap: clears levels, dies, flies.
const scripted = (t) => ({ ...emptyInput(), mx: Math.round(Math.sin(t / 7) * 9), right: t % 97 < 6, fire: t % 3 !== 1, zap: t % 400 === 150 });
const mouseOnly = (t) => ({ ...emptyInput(), mx: Math.round(Math.sin(t / 5) * 23), my: Math.round(Math.cos(t / 9) * 17), wheel: t % 41 === 0 ? 8 : 0, fire: t % 2 === 0 });
const finite = (l) => l.every((v) => Number.isFinite(v));

test('M7: presenting never changes the game: every presentation, every fraction, through intro, play, deaths, fly-throughs and the end', () => {
  for (const level of [1, 6, 9, 17, 33]) {
    const live = new Game(data, { seed: 11, startLevel: level }), plain = new Game(data, { seed: 11, startLevel: level });
    const presenters = PRESENT_MODES.map((mode) => Object.assign(new Presenter(), { mode }));
    const phases = new Set();
    for (let t = 0; t < 2600 && live.phase !== 'over'; t++) {
      const input = scripted(t), trace = studyStep({ game: live, step: () => live.step(input) });
      plain.step(input);
      phases.add(live.phase);
      const before = JSON.stringify(live.snapshot()), dlBefore = JSON.stringify(live.dl);
      for (const p of presenters) {
        p.stepped(live, trace);
        if (p.mode === 'smooth') p.speculate(scripted(t + 1));
        for (const alpha of [0, 0.25, 0.5, 0.75, 0.999]) {
          const f = p.frame(live, alpha, p.mode === 'smooth' ? previewRawpos(live, scripted(t + 1)) : null);
          if (p.mode === 'step') { assert.equal(f, null); continue; }
          assert.ok(f && finite(f.game.dl.lines) && finite(f.game.dl.spots) && finite(f.game.staticScene().lines), `level ${level} step ${t} ${p.mode} ${alpha}: finite coordinates`);
        }
      }
      assert.equal(JSON.stringify(live.snapshot()), before, `level ${level} step ${t}: the game is untouched`);
      assert.equal(JSON.stringify(live.dl), dlBefore, `level ${level} step ${t}: its display list too`);
      assert.equal(stateHash(live), stateHash(plain), `level ${level} step ${t}: same state as a game nobody presents`);
    }
    if (level === 1) for (const ph of ['intro', 'play', 'fly']) assert.ok(phases.has(ph), 'level 1 run saw ' + ph);
  }
});

test('M7: the twin is independent of the game and its step is exactly the real next step', () => {
  for (const level of [1, 4, 9, 22, 33]) {
    const g = new Game(data, { seed: 5, startLevel: level });
    const phases = new Set();
    for (let t = 0; t < 1800 && g.phase !== 'over'; t++) {
      const input = scripted(t), twin = cloneGame(g);
      assert.notEqual(twin.hero, g.hero); assert.notEqual(twin.flippers, g.flippers); assert.notEqual(twin.rng, g.rng); assert.notEqual(twin.level, g.level);
      assert.equal(twin.data, g.data, 'the level data is shared read-only');
      const before = stateHash(g), next = speculate(g, input);
      assert.equal(stateHash(g), before, 'speculating does not step the game');
      g.step(input);
      phases.add(g.phase);
      assert.equal(stateHash(next.game), stateHash(g), `level ${level} step ${t} (${g.phase}): the twin's step is the real one`);
      assert.deepEqual(next.dl, g.dl, `level ${level} step ${t}: and draws the same`);
    }
    assert.ok(phases.has('play') && phases.has('intro'));
  }
  // A demo's twin replays the same recording.
  const demo = new Game(data, { playback: data.demos[129] });
  for (let t = 0; t < 600 && demo.phase !== 'over'; t++) { const n = speculate(demo, emptyInput()); demo.step(); assert.equal(stateHash(n.game), stateHash(demo)); }
});

test('M7: the mouse preview is the game\'s own steering, in every mouse mode, with the wheel; none with a key, in a demo or out of play', () => {
  let previews = 0;
  for (const [name, mode] of Object.entries(MOUSE_MODES)) for (const sensitivity of [4, 8, 16]) {
    const g = new Game(data, { seed: 21, startLevel: name === 'directional' ? 7 : 3, options: { ...mode, sensitivity } });
    for (let t = 0; t < 900 && g.phase !== 'over'; t++) {
      const input = mouseOnly(t), raw = previewRawpos(g, input), was = g.phase === 'play' && g.hero.state === HeroPlaying;
      g.step(input);
      if (raw === null) { assert.ok(!was, `${name} step ${t}: a preview whenever the ship is steered`); continue; }
      previews++;
      assert.equal(raw, g.hero.rawpos, `${name} x${sensitivity} step ${t}: preview = the game's next position`);
    }
  }
  assert.ok(previews > 5000, 'previews checked: ' + previews);
  const g = new Game(data, { seed: 21, startLevel: 3 });
  while (g.phase !== 'play') g.step();
  assert.equal(previewRawpos(g, { ...emptyInput(), mx: 10, right: true }), null, 'a held key: no preview');
  assert.equal(previewRawpos(g, { ...emptyInput(), mx: 10, left: true }), null);
  assert.notEqual(previewRawpos(g, { ...emptyInput(), mx: 10 }), null);
  const intro = new Game(data, { seed: 21, startLevel: 3 });
  assert.equal(previewRawpos(intro, { ...emptyInput(), mx: 10 }), null, 'not before play');
  assert.equal(previewRawpos(new Game(data, { playback: data.demos[128] }), { ...emptyInput(), mx: 10 }), null, 'not in a demo');
  // The previewed ship is drawn with the game's own outline and rim lines.
  for (let t = 0; t < 40; t++) g.step(mouseOnly(t));
  const tr = studyStep({ game: g, step: () => g.step(emptyInput()) }), pa = tr.actors.find((a) => a.kind === 'Player');
  const ship = shipLines(g, g.hero.rawpos, pa.lines[4]);
  assert.deepEqual(ship.outline, g.dl.lines.slice(pa.start, pa.end), 'outline at the game\'s own position = what the game drew');
  assert.deepEqual(ship.rim, g.dl.lines.slice(pa.end, pa.end + 10), 'rim lines too');
});

test('M7: InputState.peek gives what take would, and takes nothing', () => {
  const s = new InputState();
  s.mouseMove(12.6, -3.2); s.wheelNotches(1.5); s.keyDown('Space'); s.mouseDown(0); s.keyDown('KeyE');
  const peeked = s.peek(), again = s.peek(), taken = s.take();
  assert.deepEqual(peeked, again); assert.deepEqual(peeked, taken);
  assert.equal(s.take().mx, 0, 'take still takes');
});

test('M7: presented frames keep the current step\'s structure; smooth runs from this step to the real next one, interp from the previous one', () => {
  const g = new Game(data, { seed: 3, startLevel: 2 });
  let prev = null, checked = 0;
  for (let t = 0; t < 900 && g.phase !== 'over'; t++) {
    const tr = studyStep({ game: g, step: () => g.step(scripted(t)) }), cur = stepRecord(g, tr);
    const next = speculate(g, scripted(t + 1));
    const pn = pairRecords(cur, next, { dir: 1 });
    const at0 = blend(cur, next, pn, 0), at1 = blend(cur, next, pn, 1);
    assert.deepEqual(at0.dl.lines, cur.dl.lines, 'smooth at 0: exactly this step');
    assert.equal(at1.dl.lines.length, cur.dl.lines.length, 'same number of lines');
    for (let i = 0; i < cur.dl.lines.length; i += 5) {
      assert.equal(at1.dl.lines[i + 4], cur.dl.lines[i + 4], 'colours never change between steps');
      const j = pn.lines[i / 5];
      if (j >= 0) { assert.deepEqual(at1.dl.lines.slice(i, i + 4), next.dl.lines.slice(j * 5, j * 5 + 4), 'a paired line ends exactly where the next step draws it'); checked++; }
      else assert.deepEqual(at1.dl.lines.slice(i, i + 4), cur.dl.lines.slice(i, i + 4), 'an unpaired line stays exactly where this step drew it');
    }
    assert.deepEqual(at1.dl.pixels, cur.dl.pixels, 'explosion pixels never move');
    const pl = tr.actors.find((a) => a.kind === 'Player');
    if (pl) assert.deepEqual(at1.dl.lines.slice(pl.start, pl.end), cur.dl.lines.slice(pl.start, pl.end), 'smooth never slides the ship (it is where the game or the mouse puts it)');
    if (prev) {
      const pp = pairRecords(cur, prev, { dir: -1, player: true }), back = blend(cur, prev, pp, 1);
      for (let i = 0; i < pp.lines.length; i++) if (pp.lines[i] >= 0) assert.deepEqual(back.dl.lines.slice(i * 5, i * 5 + 4), prev.dl.lines.slice(pp.lines[i] * 5, pp.lines[i] * 5 + 4));
    }
    prev = cur;
  }
  assert.ok(checked > 5000, 'paired lines checked: ' + checked);
});

test('M7: pairing follows the objects: shots outwards in their lane, the entrance field line for line, stars along their rays', () => {
  const g = new Game(data, { seed: 9, startLevel: 1 });
  let fieldPairs = 0, starPairs = 0, shotPairs = 0;
  for (let t = 0; t < 500 && g.phase !== 'over'; t++) {
    const tr = studyStep({ game: g, step: () => g.step({ ...emptyInput(), fire: true }) }), cur = stepRecord(g, tr);
    const next = speculate(g, { ...emptyInput(), fire: true }), p = pairRecords(cur, next, { dir: 1 });
    tr.actors.forEach((a, i) => {
      if (a.kind !== 'Shot' || p.actors[i] < 0) return;
      const b = next.trace.actors[p.actors[i]];
      assert.equal(b.args[0], a.args[0], 'same lane'); assert.ok(b.args[1] >= a.args[1], 'further out'); shotPairs++;
    });
    if (tr.fields.length && next.trace.fields.length && tr.fields.at(-1).method === next.trace.fields.at(-1).method) { assert.ok(p.field); fieldPairs++; }
    for (const s of tr.starfields) for (let j = s.start; j < s.end; j += 3) {
      const k = p.spots[j / 3];
      if (k < 0) continue;
      const r0 = Math.hypot(cur.dl.spots[j] - s.center[0], cur.dl.spots[j + 1] - s.center[1]), r1 = Math.hypot(next.dl.spots[k * 3] - s.center[0], next.dl.spots[k * 3 + 1] - s.center[1]);
      assert.ok(r1 >= r0 - 0.75, 'a star only moves outwards'); starPairs++;
    }
  }
  assert.ok(fieldPairs > 20 && starPairs > 200 && shotPairs > 100, `fields ${fieldPairs}, stars ${starPairs}, shots ${shotPairs}`);
});

// The page's loop, as main.mjs runs it: the same fixed-step accumulator; a draw on every due frame.
function runLoop({ hz, seconds, mode, jitter = 0, cost = () => 0.5, level = 1 }) {
  const g = new Game(data, { seed: 4, startLevel: level }), p = Object.assign(new Presenter(), { mode }), cad = new Cadence();
  let acc = 0, last = null, now = 0, lastFrame = null, steps = 0, adv = false;
  const frames = [];
  for (let k = 0; now < seconds * 1000; k++) {
    now = k * (1000 / hz) + (jitter ? Math.sin(k * 12.9898) * jitter : 0);
    const dt = lastFrame === null ? 0 : now - lastFrame; lastFrame = now;
    if (last === null) last = now;
    acc += now - last; last = now;
    let n = 0;
    while (acc >= STEP_MS && n < 8) { acc -= STEP_MS; n++; const tr = studyStep({ game: g, step: () => g.step(emptyInput()) }); p.stepped(g, tr); }
    steps += n;
    if (n && mode === 'smooth') p.speculate(emptyInput());
    const alpha = Math.min(0.999, acc / STEP_MS);
    // What each frame shows is read when it is drawn (a view reads through to the live game).
    const shot = (v) => ({ now, alpha, step: g.frameCounter, phase: g.phase, fieldDistance: g.fieldDistance, lines: v.dl.lines.slice() });
    if (mode === 'step') { if (n) frames.push(shot(g)); continue; }
    if (n) adv = true;
    const due = cad.tick(dt);
    if (cad.stepLocked ? adv : due) { const f = p.frame(g, alpha, null); frames.push(shot(f ? f.game : g)); adv = false; cad.drew(cost(now)); }
  }
  return { g, steps, frames, cad };
}

test('M7: at 60, 120, 144 and 240 Hz the game still takes 20.05 steps a second, and smooth shows a new, evenly advanced picture on every frame', () => {
  for (const hz of [60, 75, 120, 144, 165, 240]) for (const jitter of [0, 0.8]) {
    const step = runLoop({ hz, seconds: 6, mode: 'step', jitter }), smooth = runLoop({ hz, seconds: 6, mode: 'smooth', jitter });
    assert.ok(Math.abs(step.steps - 6 * 60.15 / 3) <= 1.5 && Math.abs(smooth.steps - step.steps) <= 1, `${hz} Hz: ${step.steps} and ${smooth.steps} steps in 6 s`);
    assert.equal(stateHash(step.g), stateHash(smooth.g), `${hz} Hz: the same game in both`);
    assert.ok(Math.abs(step.frames.length / 6 - 20.05) < 0.5, `${hz} Hz step: one picture a step`);
    assert.ok(smooth.frames.length / 6 > 0.97 * hz, `${hz} Hz smooth: a picture every display frame (${smooth.frames.length / 6})`);
    // The entrance: the field rides in at a constant FIELDADVANCE a step. Follow one far corner of it.
    // The movement of a frame: how far all the field's lines moved since the previous frame. The ride's
    // own speed changes from step to step (whole-pixel geometry, perspective); within a step the
    // presented field must move in proportion to the time passed (linear, no held or doubled frames).
    const ride = smooth.frames.filter((f) => f.phase === 'intro' && f.lines.length && f.fieldDistance < FIELDSTART - 8 && f.fieldDistance > 16);
    let held = 0, frames = 0, worst = 0;
    const rate = new Map();
    for (let i = 1; i < ride.length; i++) {
      const a = ride[i - 1], b = ride[i];
      if (a.lines.length !== b.lines.length) continue;
      let m = 0;
      for (let k = 0; k < a.lines.length; k++) if (k % 5 !== 4) m += Math.abs(b.lines[k] - a.lines[k]);
      frames++; if (m === 0) held++;
      if (a.step !== b.step) continue;                                   // a step between them
      const r = m / (b.alpha - a.alpha);
      if (!rate.has(b.step)) rate.set(b.step, r);
      else worst = Math.max(worst, Math.abs(r - rate.get(b.step)) / rate.get(b.step));
    }
    assert.ok(frames > 20 && held === 0, `${hz} Hz smooth: the riding field moves on every frame (${held} of ${frames} frames held)`);
    assert.ok(worst < 0.01, `${hz} Hz smooth: within a step the field moves in proportion to the time passed (worst ${worst.toFixed(4)})`);
  }
});

test('M7: the cadence draws every frame when it can, every second one evenly when it cannot, and never fewer pictures than step', () => {
  const at = (hz, cost) => runLoop({ hz, seconds: 8, mode: 'smooth', cost: () => cost, level: 3 });
  let r = at(60, 1); assert.equal(r.cad.divisor, 1); assert.ok(!r.cad.stepLocked);
  r = at(60, 13); assert.equal(r.cad.divisor, 2, 'a 13 ms draw at 60 Hz: every second frame'); assert.ok(r.frames.length / 8 > MIN_RATE);
  r = at(144, 5.5); assert.equal(r.cad.divisor, 2, 'a 5.5 ms draw at 144 Hz: 72 pictures a second');
  r = at(240, 5.5); assert.ok(r.cad.divisor >= 2 && !r.cad.stepLocked);
  r = at(60, 30); assert.ok(r.cad.stepLocked, 'too slow even for every second frame: one picture a step, as in step');
  assert.ok(Math.abs(r.frames.length / 8 - 20.05) < 1.5, 'step-locked: one picture a step (' + (r.frames.length / 8) + '/s)');
  // Recovery: a costly stretch, then cheap again.
  r = runLoop({ hz: 60, seconds: 20, mode: 'smooth', cost: (t) => (t < 4000 ? 30 : 1), level: 3 });
  assert.equal(r.cad.divisor, 1); assert.ok(!r.cad.stepLocked, 'back to every frame once drawing is cheap again');
  // Late frames (the browser skipping display frames) slow the cadence when drawing is a real share of
  // the frame time; when drawing is cheap they are the browser busy elsewhere and change nothing.
  const c = new Cadence();
  for (let k = 0; k < 400; k++) { const due = c.tick(k % 3 === 0 ? 33.4 : 16.7); if (due) c.drew(7); }
  assert.ok(c.divisor > 1 || c.stepLocked, 'frames keep arriving late with a 7 ms draw: fewer, even pictures');
  const busy = new Cadence();
  for (let k = 0; k < 400; k++) { const due = busy.tick(k % 3 === 0 ? 33.4 : 16.7); if (due) busy.drew(1); }
  assert.ok(busy.divisor === 1 && !busy.stepLocked, 'late frames with a 1 ms draw: the browser is busy elsewhere, every frame still drawn');
});

test('M7: drawing a presented frame leaves the Redux history exactly as it was, in Classic and in every appearance', () => {
  const g = new Game(data, { seed: 7, startLevel: 5 }), d = new ProductionDisplay(), p = Object.assign(new Presenter(), { mode: 'smooth' });
  for (const renderer of ['redux', 'classic']) {
    d.configure({ ...visualDefaults(), renderer, appearance: 'B' });
    for (let t = 0; t < 400 && g.phase !== 'over'; t++) {
      const before = g.frameCounter;
      d.track(g, () => g.step(scripted(t)));
      if (g.frameCounter !== before) p.stepped(g, d.studyTrace);
      p.speculate(scripted(t + 1));
      if (t % 7) continue;
      const r = d.studyRenderer, hist = JSON.stringify([r.particles, r.recent, r.zapAge, r.trail.length]);
      for (const alpha of [0.2, 0.7]) {
        const f = p.frame(g, alpha, null), ctx = recordingContext(320, 240);
        d.draw(ctx, g, { advanced: alpha === 0.2, view: { screen: f.game, ...f } });
        assert.ok(ctx.log.length > 20);
      }
      assert.equal(JSON.stringify([r.particles, r.recent, r.zapAge, r.trail.length]), hist, `${renderer} step ${t}: history untouched`);
    }
  }
  // A main menu with a demo is presented through its demo.
  const menu = new MainMenu(data, { rngSeed: 3 });
  menu.startDemo();
  for (let t = 0; t < 80; t++) { const before = menu.demo.frameCounter; d.track(menu, () => menu.step()); if (menu.demo && menu.demo.frameCounter !== before) p.stepped(menu.demo, d.studyTrace); }
  p.speculate(emptyInput());
  const f = p.frame(menu.demo, 0.5, null), v = Object.create(menu);
  v.demo = f.game;
  assert.equal(pictureSignature(v) === pictureSignature(menu), false, 'the demo moves between steps');
  d.configure({ ...visualDefaults(), renderer: 'redux' });
  d.draw(recordingContext(320, 240), menu, { view: { screen: v, ...f } });
});

test('M7: measurements: distinct pictures, even gaps, and mouse-to-ship latency from the first change of the drawn ship', () => {
  const s = new PresentStats(), g = {};
  for (let k = 0; k < 120; k++) s.frame(k * 16.7, true, 1, k % 3 === 0 ? 1 : 0, k);
  let sum = s.summary();
  assert.ok(Math.abs(sum.fps - 60) < 1 && Math.abs(sum.distinctPerSecond - 60) < 1 && sum.gapSd < 0.01 && Math.abs(sum.stepsPerSecond - 20) < 0.5);
  s.clear();
  for (let k = 0; k < 120; k++) s.frame(k * 16.7, true, 1, 0, Math.floor(k / 3));
  sum = s.summary();
  assert.ok(Math.abs(sum.distinctPerSecond - 20) < 1, 'held frames are not new pictures: ' + sum.distinctPerSecond);
  s.ship(g, 1, 0); s.input(10); s.ship(g, 1, 16); s.ship(g, 2, 33);
  assert.deepEqual(s.latency, [23]);
});

test('M7: the page: F9 cycles the presentation and F10 the measurements (reserved keys, never bound); ?present= picks one; step draws only when the game steps', () => {
  const main = readFileSync(new URL('../src/app/main.mjs', import.meta.url), 'utf8');
  const bindings = readFileSync(new URL('../src/app/bindings.mjs', import.meta.url), 'utf8');
  assert.ok(/RESERVED_KEYS = \[[^\]]*'F9', 'F10'/.test(bindings), 'F9 and F10 can never be bound to a game action');
  assert.ok(main.includes("(e.code === 'F9' || e.code === 'F10')") && main.includes('cyclePresent()') && main.includes('toggleStats()'));
  assert.ok(main.includes("presenter.mode = presentMode(params.get('present'))"));
  assert.ok(main.includes("if (presenter.mode === 'step') {\n        if (steps) { const t0 = win.performance.now(); draw(true);"), 'step: the original draw, once on a frame that took steps');
  assert.equal(presentMode('step'), 'step'); assert.equal(presentMode('interp'), 'interp'); assert.equal(presentMode('nonsense'), 'smooth'); assert.equal(presentMode(null), 'smooth');
  // Only the presentation is new: the accumulator and its constants are the ones before M7.
  assert.ok(main.includes('const TICK_MS = 1000 / 60.15;') && main.includes('const MAX_STEPS_PER_FRAME = 8;'));
  assert.ok(main.includes('while (running() && acc >= screen.stepTicks() * TICK_MS && steps < MAX_STEPS_PER_FRAME) {\n        acc -= screen.stepTicks() * TICK_MS;'));
  assert.ok(DEPTH > 0);
});

// ---- M7 follow-up (PMO 2026-12-21): enemies stopping the ship, and pairing by object ----------------
import { FlipMask, PlasMask, FuseMask, PulsMask, SpikeMask, HeroDropping } from '../src/core/game.mjs';
import { Identity, previewShip, actorKey } from '../src/render/present.mjs';
import { clearRoster, placeFlipper, ACTIVE as FLIPPER_ACTIVE } from './helpers.mjs';

// A step watched by an Identity, as the page watches its real steps; returns its record.
function watchedStep(g, identity, input) {
  let trace = null;
  const { ids, grid } = identity.step(g, () => { trace = studyStep({ game: g, step: () => g.step(input) }); });
  return stepRecord(g, trace, ids, grid);
}
function inPlay(level, seed = 21) {
  const g = new Game(data, { seed, startLevel: level });
  while (g.phase !== 'play') g.step();
  return g;
}

test('M7: the mouse preview stops the ship where an enemy stops it (held lane edges and lanes), exactly as the next step draws it', () => {
  // Naturally, across levels: every steered step, the previewed ship is the one the next step draws.
  let steered = 0, blocked = 0;
  for (const level of [5, 9, 13, 17, 22, 28, 33]) for (const seed of [3, 8, 13]) {
    const g = new Game(data, { seed, startLevel: level });
    for (let t = 0; t < 1500 && g.phase !== 'over'; t++) {
      const input = mouseOnly(t), pv = previewShip(g, input);
      let trace = null;
      if (pv) {
        trace = studyStep({ game: g, step: () => g.step(input) });
        steered++;
        if (pv.lane !== pv.raw >> 3) blocked++;
        assert.deepEqual([pv.raw, pv.lane], [g.hero.rawpos, g.hero.lane], `level ${level} seed ${seed} step ${t}: the preview is the game's next ship`);
        const pa = trace.actors.find((a) => a.kind === 'Player');
        if (pa && g.hero.dropdepth === 0) assert.deepEqual(shipLines(g, pv.raw, pa.lines[4], pv.lane).outline, g.dl.lines.slice(pa.start, pa.end), 'and is drawn as the game draws it');
      } else g.step(input);
    }
  }
  assert.ok(steered > 8000 && blocked > 5, `steered ${steered}, stopped by an enemy ${blocked}`);
  // Every kind of hold, both directions, on a closed and an open field: held between steps as the enemies
  // leave them, then the real step.
  let open = null;
  for (let level = 1; level <= 16 && !open; level++) { const g = inPlay(level); if (!g.grid.wraps) open = level; }
  assert.ok(open, 'an open field exists');
  let cases = 0;
  for (const level of [1, open]) for (const mask of [FlipMask, PlasMask, FuseMask, PulsMask, SpikeMask]) for (const mx of [-60, 60]) for (const where of ['edge', 'lane']) {
    const g = inPlay(level);
    clearRoster(g);
    g.level.totalCount = 99;                                                     // the level stays open
    for (let t = 0; t < 30; t++) g.step(emptyInput());
    const mid = g.grid.numsegs >> 1;                                             // the ship mid-field, room both ways
    Object.assign(g.hero, { rawpos: mid * 8 + 3, lane: mid, oldlane: mid });
    for (let i = 0; i < g.grid.numsegs + 1; i++) { g.hero.lanestat[i] = 0; g.hero.segmstat[i] = 0; }
    const input = { ...emptyInput(), mx }, free = previewShip(g, input);
    if (!free || free.lane === g.hero.lane) continue;                            // at the end of an open field
    const H = g.hero, n = g.grid.numsegs, step = (free.lane - H.lane + n) % n <= n / 2 ? 1 : -1;   // the way the ship would go
    const next = (H.oldlane + step + n) % n;
    if (where === 'edge') H.segmstat[step > 0 ? H.oldlane + 1 : H.oldlane] = mask; else H.lanestat[next] = mask;
    const pv = previewShip(g, input), lane0 = H.lane;
    const trace = studyStep({ game: g, step: () => g.step(input) });
    assert.ok(pv, 'a preview');
    assert.deepEqual([pv.raw, pv.lane], [g.hero.rawpos, g.hero.lane], `level ${level} mask ${mask} mx ${mx} ${where}: the ship stops where the game stops it`);
    assert.equal(pv.lane, where === 'edge' ? lane0 : next, 'held edge: it stays; held lane: it moves into it and is caught there');
    const pa = trace.actors.find((a) => a.kind === 'Player');
    if (pa) assert.deepEqual(shipLines(g, pv.raw, pa.lines[4], pv.lane).outline, g.dl.lines.slice(pa.start, pa.end));
    cases++;
  }
  assert.equal(cases, 40, 'held cases checked: every hold, both ways, closed and open field');
  // Caught in its own lane: no preview (the mouse cannot move it); the step decides.
  const g = inPlay(3);
  clearRoster(g);
  for (let t = 0; t < 30; t++) g.step(emptyInput());
  g.hero.lanestat[g.hero.oldlane] = FlipMask;
  const lane = g.hero.lane;
  assert.equal(previewShip(g, { ...emptyInput(), mx: 60 }), null, 'caught where it stands: no preview');
  g.step({ ...emptyInput(), mx: 60 });
  assert.equal(g.hero.lane, lane, 'and the game keeps it there');
});

test('M7: every enemy, shot and plasma bolt is known by its own object; objects pair only with themselves, whatever their shape does', () => {
  let actors = 0, paired = 0, resized = 0;
  for (const level of [1, 6, 9, 17, 22, 33]) {
    const g = new Game(data, { seed: 3, startLevel: level }), plain = new Game(data, { seed: 3, startLevel: level }), identity = new Identity();
    for (let t = 0; t < 1400 && g.phase !== 'over'; t++) {
      const cur = watchedStep(g, identity, scripted(t));
      plain.step(scripted(t));
      assert.equal(stateHash(g), stateHash(plain), `level ${level} step ${t}: watching which object draws what changes nothing`);
      const next = speculate(g, scripted(t + 1), identity);
      if (!next) break;
      const p = pairRecords(cur, next, { dir: 1 });
      const nextIds = new Map(next.trace.actors.map((b, j) => [next.ids.get(actorKey(b)), j]));
      const seen = new Set();
      cur.trace.actors.forEach((a, i) => {
        if (a.kind === 'Player') return;
        actors++;
        const id = cur.ids.get(actorKey(a));
        assert.ok(id !== undefined, `level ${level} step ${t}: every ${a.kind} is known`);
        assert.ok(!seen.has(id), 'by its own identity'); seen.add(id);
        const j = p.actors[i];
        if (j >= 0) { paired++; assert.equal(next.ids.get(actorKey(next.trace.actors[j])), id, 'paired only with itself'); }
        else if (nextIds.has(id) && next.trace.actors[nextIds.get(id)].kind === a.kind) {
          const b = next.trace.actors[nextIds.get(id)], c0 = [0, 0], c1 = [0, 0];
          assert.fail(`level ${level} step ${t}: ${id} is in both steps but not paired (${a.end - a.start}/${b.end - b.start} lines, ${a.spotEnd - a.spot}/${b.spotEnd - b.spot} spots) ${c0}${c1}`);
        }
        if (p.shift.has(i)) {
          resized++;
          // Moved as a whole: every point of its shape moves by the same amount, half way at u = 0.5.
          const b = blend(cur, next, p, 0.5), m = p.shift.get(i);
          for (let k = a.spot; k < a.spotEnd; k += 3) assert.ok(Math.abs(b.dl.spots[k] - cur.dl.spots[k] - m.dx / 2) < 1e-9 && Math.abs(b.dl.spots[k + 1] - cur.dl.spots[k + 1] - m.dy / 2) < 1e-9);
        }
      });
    }
  }
  assert.ok(actors > 40000 && paired > 0.9 * actors && resized > 100, `actors ${actors}, paired ${paired}, moved as a whole ${resized}`);
});

test('M7: a slot reused for a new enemy is a new object: it never slides from the enemy that died there', () => {
  const g = inPlay(3), identity = new Identity();
  clearRoster(g);
  placeFlipper(g, { vertex: 4, depth: 40, slot: 0 });
  const flipperOf = (rec) => rec.trace.actors.find((a) => a.kind === 'Flipper');
  let rec = watchedStep(g, identity, emptyInput());
  const oldId = rec.ids.get(actorKey(flipperOf(rec)));
  assert.ok(oldId.startsWith('Flipper0.'));
  rec = watchedStep(g, identity, emptyInput());
  assert.equal(rec.ids.get(actorKey(flipperOf(rec))), oldId, 'the same flipper a step later: the same object');
  const lastOld = rec;
  // It dies, and slot 0 is taken by a new flipper (it arrives as a star, then rides the field).
  g.flippers[0].state = 1; g.activeFlippers--;
  g.createNewFlipper();
  assert.equal(g.flippers.indexOf(g.flippers.find((f) => f.state !== 1)), 0, 'slot 0 is reused');
  let first = null;
  for (let t = 0; t < 400 && !first; t++) { const r = watchedStep(g, identity, emptyInput()); if (flipperOf(r)) first = r; }
  assert.ok(first, 'the new flipper is drawn');
  const newId = first.ids.get(actorKey(flipperOf(first)));
  assert.ok(newId.startsWith('Flipper0.') && newId !== oldId, `a new object in the same slot (${oldId} → ${newId})`);
  assert.equal(pairRecords(first, lastOld, { dir: -1 }).actors[first.trace.actors.indexOf(flipperOf(first))], -1, 'never paired with the one that died');
});

test('M7: enemies destroyed by the next step stay exactly where they are until it is taken (a superzap: nothing slides)', () => {
  const g = new Game(data, { seed: 3, startLevel: 6 }), identity = new Identity();
  let t = 0, cur = null;
  for (; t < 3000; t++) {
    cur = watchedStep(g, identity, { ...emptyInput(), mx: Math.round(Math.sin(t / 9) * 6) });
    if (g.phase === 'play' && g.level.plSuperZaps > 0 && cur.trace.actors.filter((a) => a.kind === 'Flipper' || a.kind === 'Tanker').length >= 3) break;
  }
  const zap = speculate(g, { ...emptyInput(), zap: true }, identity), p = pairRecords(cur, zap, { dir: 1 }), b = blend(cur, zap, p, 0.8);
  let enemies = 0;
  cur.trace.actors.forEach((a, i) => {
    if (a.kind !== 'Flipper' && a.kind !== 'Tanker') return;
    enemies++;
    const id = cur.ids.get(actorKey(a)), survives = zap.trace.actors.some((x) => zap.ids.get(actorKey(x)) === id);
    if (!survives) {
      assert.equal(p.actors[i], -1, id + ' is destroyed: no partner');
      assert.deepEqual(b.dl.lines.slice(a.start, a.end), cur.dl.lines.slice(a.start, a.end), id + ' stays exactly where it is drawn');
    }
  });
  assert.ok(enemies >= 3, 'enemies on the field: ' + enemies);
});

test('M7: nothing pairs across a new level, and loose lines never pair across a change of phase', () => {
  const g = new Game(data, { seed: 5, startLevel: 1 }), identity = new Identity();
  let crossings = 0, phaseChanges = 0;
  for (let t = 0; t < 6000 && g.phase !== 'over' && crossings < 2; t++) {
    const cur = watchedStep(g, identity, scripted(t)), next = speculate(g, scripted(t + 1), identity);
    if (!next) break;
    const p = pairRecords(cur, next, { dir: 1, player: true });
    if (next.grid !== cur.grid) {                                                // drawn on different fields
      crossings++;
      assert.ok([...p.lines, ...p.spots, ...p.actors, ...p.statics].every((x) => x === -1), `step ${t}: a new field: nothing pairs`);
    } else if (next.phase !== cur.phase) {
      phaseChanges++;
      const owned = new Set();
      for (const a of cur.trace.actors) for (let i = a.start / 5; i < a.end / 5 + 2; i++) owned.add(i);
      for (const f of cur.trace.fields) for (let i = f.start / 5; i < f.end / 5; i++) owned.add(i);
      for (let i = 0; i < p.lines.length; i++) if (!owned.has(i)) assert.equal(p.lines[i], -1, `step ${t} ${cur.phase} → ${next.phase}: a loose line stays`);
    }
  }
  assert.ok(crossings >= 1 && phaseChanges >= 2, `new fields ${crossings}, phase changes ${phaseChanges}`);
});

test('M7: a ship falling down its lane moves smoothly; a ship being steered is never slid between lanes', () => {
  const g = inPlay(3), p = Object.assign(new Presenter(), { mode: 'smooth' });
  clearRoster(g);
  for (let t = 0; t < 30; t++) g.step(emptyInput());
  g.hero.lanestat[g.hero.oldlane] = FlipMask;                                   // a flipper takes the ship
  let falling = 0;
  for (let t = 0; t < 40 && g.phase === 'play'; t++) {
    const ids = p.identity.step(g, () => { const tr = studyStep({ game: g, step: () => g.step(emptyInput()) }); p.stepped(g, tr); }).ids;
    p.cur.ids = ids; p.speculate(emptyInput());
    const pa = p.cur.trace.actors.find((a) => a.kind === 'Player');
    if (!pa || !p.next) continue;
    const f0 = p.frame(g, 0, null), f1 = p.frame(g, 0.5, null);
    const moved = f1.game.dl.lines.slice(pa.start, pa.end).some((v, k) => v !== f0.game.dl.lines[pa.start + k]);
    if (g.hero.state === HeroDropping) { if (moved) falling++; }
    else assert.ok(!moved, 'a ship that is not falling is never moved between steps');
  }
  assert.ok(falling >= 3, 'frames of the fall moved smoothly: ' + falling);
});

test('M7 (owner playtest): Classic\'s static lines: the field is drawn whole on every presented frame; only spikes move, along their lane', () => {
  let whole = 0, grew = 0;
  for (const level of [1, 2, 3, 6, 9, 17, 28]) {
    const g = new Game(data, { seed: 13, startLevel: level }), p = Object.assign(new Presenter(), { mode: 'smooth' });
    for (let t = 0; t < 900 && g.phase !== 'over'; t++) {
      const tr = studyStep({ game: g, step: () => g.step(scripted(t)) });
      p.stepped(g, tr); p.speculate(scripted(t + 1));
      if (!p.next) continue;
      const cur = p.cur.statics, next = p.next.statics, f = p.frame(g, 0.5, null), drawn = f.game.staticScene().lines;
      assert.equal(drawn.length, cur.length, 'the current step\'s static lines, one for one');
      const nextLines = new Set(); for (let j = 0; j < next.length; j += 5) nextLines.add(next.slice(j, j + 5).join());
      for (let i = 0; i < cur.length; i += 5) {
        const line = cur.slice(i, i + 5), shown = drawn.slice(i, i + 5);
        if (nextLines.has(line.join())) { assert.deepEqual(shown, line, `level ${level} step ${t}: a line both steps draw stays exactly as it is`); whole++; continue; }
        // A spike growing or shrinking: its far end stays, its top moves along the lane line.
        assert.deepEqual(shown.slice(2), line.slice(2), `level ${level} step ${t}: a moving static line keeps its far end and colour`);
        const [x1, y1, x2, y2] = line, cross = (shown[0] - x2) * (y1 - y2) - (shown[1] - y2) * (x1 - x2);
        assert.ok(Math.abs(cross) <= Math.hypot(x1 - x2, y1 - y2) * 1.5, `level ${level} step ${t}: a spike's top moves along its own lane line`);
        if (shown[0] !== x1 || shown[1] !== y1) grew++;
      }
    }
  }
  assert.ok(whole > 100000, 'field and spare-ship lines checked: ' + whole);
  assert.ok(grew > 20, 'spikes moved smoothly between steps: ' + grew);
});
