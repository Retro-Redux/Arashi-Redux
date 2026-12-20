import test from 'node:test';
import assert from 'node:assert/strict';
import { render as frozenRender } from './fixtures/classic-canvas-m3b.mjs';
import { render } from '../src/render/canvas.mjs';
import { ProductionDisplay } from '../src/render/production.mjs';
import { Display } from '../src/render/display.mjs';
import { ReduxRenderer } from '../src/render/redux.mjs';
import { FlashLimiter, largestJump } from '../src/render/flash.mjs';
import { backgroundPainter } from '../src/render/backgrounds.mjs';
import { screenPalette } from '../src/render/scene.mjs';
import { TitleBrand, brandSegments, TITLE_TREATMENTS } from '../src/shell/brand.mjs';
import { TitleSequence } from '../src/shell/title.mjs';
import { Game } from '../src/core/game.mjs';
import { SCENES, stepScene } from '../src/lab/scenes.mjs';
import { labSettings, panelSettings, makePanel, advance } from '../src/lab/lab.mjs';
import { visualDefaults, ORIGINAL_PRESET } from '../src/shell/records.mjs';
import { data, input } from './helpers.mjs';
import { recordingContext } from './render-helpers.mjs';

const lines = (log) => log.filter((c) => c[0] === 'moveTo' || c[0] === 'lineTo').map((c) => c.slice(1).join(','));
const fakeCanvas = (w, h) => { const ctx = recordingContext(w, h); return { width: w, height: h, getContext: () => ctx, ctx }; };

test('display: the default settings draw exactly the original Classic picture', () => {
  for (const name of ['level-8', 'title-lightning', 'game-over']) {
    const a = recordingContext(), b = recordingContext();
    new Display().draw(a, SCENES[name].make(data));
    frozenRender(b, SCENES[name].make(data));
    assert.deepEqual(a.log, b.log, name);
  }
  const d = new Display();
  d.configure({ look: 'classic', background: 'black', reduceFlashing: 'auto', titleTreatment: 'classic' });
  const a = recordingContext(), b = recordingContext();
  d.draw(a, SCENES['level-40'].make(data), { overlay: [] });
  frozenRender(b, SCENES['level-40'].make(data));
  assert.deepEqual(a.log, b.log, 'an empty overlay and auto flashing (no system preference) change nothing');
});

test('Redux draws the same lines from the same display lists, in the same order', () => {
  for (const name of ['level-1', 'level-17', 'level-40', 'title-logo']) {
    const a = recordingContext(), b = recordingContext(), screen = SCENES[name].make(data);
    render(a, screen);
    new ReduxRenderer().render(b, screen, { palette: screenPalette(screen), glow: 0, particles: 0, thickness: 100 });
    assert.deepEqual(lines(b.log), lines(a.log), name);
    const c = recordingContext();
    new ReduxRenderer().render(c, screen, { palette: screenPalette(screen), glow: 100, particles: 50, thickness: 200 });
    const glowLines = lines(c.log), plain = lines(a.log);
    assert.equal(glowLines.length, plain.length * 3, name + ': each line drawn as two halos and a core, nothing new');
  }
});

test('renderers never change a screen: state and snapshot are the same after any drawing', () => {
  const g = SCENES['level-40'].make(data), before = JSON.stringify(g.snapshot()), colors = JSON.stringify(g.colors);
  const d = new Display({ createCanvas: fakeCanvas });
  for (const look of ['classic', 'redux']) for (const background of ['black', 'subtle', 'dynamic']) for (const reduceFlashing of ['on', 'off']) {
    d.configure({ look, background, reduceFlashing, glow: 100, trails: 60, particles: 100 });
    d.draw(recordingContext(), g, { overlay: [10, 10, 50, 50, 1] });
  }
  assert.equal(JSON.stringify(g.snapshot()), before);
  assert.equal(JSON.stringify(g.colors), colors);
  const plain = new Game(data, { seed: 140, startLevel: 40 }), drawn = new Game(data, { seed: 140, startLevel: 40 });
  d.configure({ look: 'redux', background: 'dynamic', reduceFlashing: 'on', trails: 40 });
  for (let i = 0; i < 300; i++) { plain.step(); drawn.step(); d.draw(recordingContext(), drawn); }
  assert.equal(JSON.stringify(drawn.snapshot()), JSON.stringify(plain.snapshot()), 'a game drawn every step plays exactly like one never drawn');
});

test('Redux and backgrounds are deterministic: the same step always gives the same canvas calls', () => {
  const run = () => { const d = new Display(); d.configure({ look: 'redux', background: 'dynamic', glow: 70, particles: 60 }); const c = recordingContext(); d.draw(c, SCENES['level-17'].make(data)); return c.log; };
  assert.deepEqual(run(), run());
});

test('backgrounds: black adds nothing; subtle is still; dynamic follows the step counter, and stands still with reduced motion', () => {
  assert.equal(backgroundPainter('black'), null);
  const g = SCENES['level-8'].make(data), draw = (kind, opts, frameCounter) => {
    const c = recordingContext(), v = { scale: 2, ox: 0, oy: 0, w: 640, h: 480 };
    const saved = g.frameCounter; g.frameCounter = frameCounter;
    backgroundPainter(kind, opts)(c, v, g);
    g.frameCounter = saved;
    return c.log;
  };
  assert.deepEqual(draw('subtle', {}, 10), draw('subtle', {}, 90));
  assert.notDeepEqual(draw('dynamic', {}, 10), draw('dynamic', {}, 90));
  assert.deepEqual(draw('dynamic', { reduceMotion: true }, 10), draw('dynamic', { reduceMotion: true }, 90));
  // Dim: every background colour stays at or below about 12 % of white once its alpha is applied.
  for (const kind of ['subtle', 'dynamic']) {
    for (const c of draw(kind, {}, 40)) {
      const m = typeof c[2] === 'string' && /rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(c[2]) || (c[0] === 'stop' && /rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(c[3]));
      if (!m) continue;
      const light = (Math.max(+m[1], +m[2], +m[3]) / 255) * +m[4];
      assert.ok(light <= 0.12, `${kind}: ${m[0]} is ${light.toFixed(3)}`);
    }
  }
});

test('reduced flashing: gentle moves colours at most 18 % per step (background a quarter); strict 6 % and never lights the background', () => {
  for (const name of ['superzap', 'title-lightning', 'extra-ship']) {
    const raw = makePanel(data, labSettings('?scene=' + name + '&view=flash'), 'flash', 0, null);
    assert.ok(raw.jump > 0.3, `${name} flashes without it: ${raw.jump}`);
    for (const [mode, step, cap] of [['on', 0.181, 0.25], ['strict', 0.061, 0]]) {
      const p = makePanel(data, labSettings('?scene=' + name + '&view=flash&flash=' + mode), 'flash', 1, null);
      assert.equal(p.display.flashMode, mode === 'on' ? 'gentle' : 'strict');
      assert.ok(p.jump <= step, `${name} ${mode}: ${p.jump}`);
      assert.ok(Math.max(...p.display.flash.shown[9]) <= cap * 65535 + 1, `${name} ${mode}: background capped`);
    }
  }
  const pal = (field, bg) => [...Array(8).fill([1000, 2000, 3000]), field, bg];
  const f = new FlashLimiter(), screen = {}, a = pal([0, 0, 0], [65535, 65535, 65535]), b = pal([65535, 65535, 65535], [0, 0, 0]);
  const first = f.apply(a, screen);
  const paused = f.apply(b, screen, false);
  assert.deepEqual(paused, first, 'a redraw while paused does not move the colours on');
  assert.ok(largestJump(paused, f.apply(b, screen, true)) <= 0.181);
  const c = pal([0, 0, 0], [0, 0, 0]);
  c[3] = [65535, 0, 0];
  assert.deepEqual(f.apply(c, screen, true)[3], [65535, 0, 0], 'enemy, shot and spike colours are never held back');
  const auto = new Display({ prefersReducedMotion: true });
  auto.configure({ reduceFlashing: 'auto' });
  assert.equal(auto.flashMode, 'strict', 'auto: no full-screen flashes when the system asks for reduced motion');
  auto.configure({ reduceFlashing: 'off' });
  assert.equal(auto.reducingFlashes, false);
  const normal = new Display();
  normal.configure({ reduceFlashing: 'auto' });
  assert.equal(normal.flashMode, 'off', 'auto without the system preference: as the original');
});

test('hazards stay drawn and visible in every flash mode: same lines, and colours no dimmer than the original allows', () => {
  // Relative luminance contrast against the drawn background, for every colour this step's moving
  // vectors (enemies, shots, spikes, explosions) use, at every step of four play sequences.
  const lum = (c) => c.map((v) => { const x = v / 65535; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  let worst = Infinity;
  for (const [level, seed, zapAt] of [[1, 101, 60], [8, 108, 80], [17, 117, 40], [40, 140, 70]]) {
    const games = ['off', 'on', 'strict'].map(() => new Game(data, { seed, startLevel: level }));
    const displays = ['off', 'on', 'strict'].map((m) => { const d = new Display(); d.configure({ reduceFlashing: m }); return d; });
    for (let i = 0; i < 260; i++) {
      const inp = { ...input({ right: i % 50 < 20, button: i % 3 === 0 }), zap: i === zapAt };
      const logs = games.map((g, k) => { g.step(inp); const c = recordingContext(640, 480); displays[k].draw(c, g); return lines(c.log); });
      assert.deepEqual(logs[1], logs[0]); assert.deepEqual(logs[2], logs[0]);
      const used = new Set();
      const dl = games[0].dl;
      for (let j = 4; j < dl.lines.length; j += 5) used.add(dl.lines[j]);
      for (const m of [1, 2]) {
        const shown = displays[m].flash.shown, original = screenPalette(games[0]);
        for (const c of used) {
          if (c > 8) continue;
          const now = contrast(shown[c], shown[9]), orig = contrast(original[c], original[9]);
          const ratio = now / Math.min(orig, 3);
          worst = Math.min(worst, ratio);
          assert.ok(now >= Math.min(orig, 3) * 0.75, `level ${level} step ${i} mode ${m} colour ${c}: contrast ${now.toFixed(2)} vs original ${orig.toFixed(2)}`);
        }
      }
    }
  }
  assert.ok(worst > 0.75, 'worst ' + worst);
});

test('the Original look preset draws exactly the M3B picture, title included; the approved defaults differ only by choice', () => {
  // M6B: the game's display (ProductionDisplay) with the Original look is the same exact picture.
  for (const original of [new Display(), new ProductionDisplay()]) {
    original.configure({ ...visualDefaults(), ...ORIGINAL_PRESET, reduceFlashing: 'off' });
    for (const name of ['level-8', 'title-logo', 'title-lightning', 'level-select']) {
      const a = recordingContext(), b = recordingContext(), screen = SCENES[name].make(data), brand = new TitleBrand(ORIGINAL_PRESET.titleTreatment);
      for (let i = 0; i < 20; i++) { stepScene(screen); brand.step(screen instanceof TitleSequence && !screen.demo ? screen : null); }
      original.draw(a, screen, { overlay: brand.lines });
      frozenRender(b, screen);
      assert.deepEqual(a.log, b.log, original.constructor.name + ' ' + name);
    }
  }
  assert.deepEqual(visualDefaults(), { renderer: 'classic', appearance: 'A', reduxBackground: 'black', background: 'dynamic', reduceMotion: 'auto', reduceFlashing: 'auto', decorFallback: 'auto', titleTreatment: 'outline' });
  const d = new ProductionDisplay();
  d.configure(visualDefaults());
  const t = SCENES['title-logo'].make(data), brand = new TitleBrand(visualDefaults().titleTreatment);
  for (let i = 0; i < 18; i++) { t.step(); brand.step(t); }
  const c = recordingContext(), plain = recordingContext();
  d.draw(c, t, { overlay: brand.lines });
  frozenRender(plain, t);
  assert.ok(brand.lines.length > 40, 'title B shown with the Classic renderer by default');
  assert.deepEqual(lines(c.log).slice(0, lines(plain.log).length), lines(plain.log), 'the original logo strokes first, unchanged');
  assert.ok(c.log.some((x) => x[0] === 'createRadialGradient'), 'the Dynamic background is painted');
});

test('trails: an after-image under the moving vectors, never over them; off with reduced motion or in Node', () => {
  const canvases = [];
  const d = new Display({ createCanvas: (w, h) => { const c = fakeCanvas(w, h); canvases.push(c); return c; } });
  d.configure({ look: 'redux', trails: 50, glow: 0, particles: 0 });
  const g = SCENES['level-17'].make(data), c = recordingContext();
  d.draw(c, g);
  assert.equal(canvases.length, 1);
  const i = c.log.findIndex((x) => x[0] === 'drawImage');
  const lastStroke = c.log.map((x) => x[0]).lastIndexOf('stroke');
  assert.ok(i > 0 && i < lastStroke, 'the trail layer is drawn before this step\'s vectors');
  assert.ok(canvases[0].ctx.log.some((x) => x[0] === 'set' && x[1] === 'globalCompositeOperation' && x[2] === 'destination-out'), 'it fades');
  const still = new Display({ createCanvas: fakeCanvas, prefersReducedMotion: true });
  still.configure({ look: 'redux', trails: 50 });
  const s = recordingContext();
  still.draw(s, g);
  assert.ok(!s.log.some((x) => x[0] === 'drawImage'), 'no trails with reduced motion');
});

test('title candidates: nothing for Classic; a mark under the logo once lit; the title itself is untouched', () => {
  const run = (kind) => {
    const t = new TitleSequence(data, { rngSeed: 7 }), b = new TitleBrand(kind), seen = [];
    for (let i = 0; i < 700; i++) { t.step(); b.step(t.demo ? null : t); seen.push(b.lines.length); }
    return { t, seen };
  };
  const plain = new TitleSequence(data, { rngSeed: 7 });
  for (let i = 0; i < 700; i++) plain.step();
  for (const kind of TITLE_TREATMENTS) {
    const { t, seen } = run(kind);
    assert.equal(t.rng.seed, plain.rng.seed, kind + ': the title\'s random numbers are untouched');
    assert.deepEqual([t.mainStage, t.specialEvent, t.stepCount], [plain.mainStage, plain.specialEvent, plain.stepCount], kind);
    if (kind === 'classic') assert.ok(seen.every((n) => n === 0));
    else {
      const first = seen.findIndex((n) => n > 0), last = seen.length - 1 - [...seen].reverse().findIndex((n) => n > 0);
      assert.ok(first > 30, kind + ': appears after the sweep has lit the logo, at step ' + first);
      assert.ok(last - first > 40 && last - first < 130, kind + ': stays while the logo is solid, then goes with it (' + (last - first) + ' steps)');
    }
  }
  assert.deepEqual(run('outline').seen, run('outline').seen, 'deterministic');
  const box = { left: 80, right: 560, top: 180, bottom: 300, width: 480, height: 120 };
  for (const kind of ['rule', 'outline', 'segment']) {
    const segs = brandSegments(kind, box);
    assert.ok(segs.length >= 14, kind);
    for (const s of segs) {
      assert.ok(Math.min(s.y, s.y2) > box.bottom, kind + ': below the logo');
      assert.ok(Math.max(s.y, s.y2) < 480 && Math.min(s.x, s.x2) >= 0 && Math.max(s.x, s.x2) <= 640, kind + ': on screen');
    }
  }
});

test('lab: settings from the address, the views, and reproducible panels', () => {
  const s = labSettings('?scene=level-40&look=classic&bg=dynamic&glow=80&view=looks&size=640&title=segment');
  assert.deepEqual([s.scene, s.look, s.bg, s.glow, s.view, s.size, s.title], ['level-40', 'classic', 'dynamic', 80, 'looks', 640, 'segment']);
  assert.equal(labSettings('?scene=nope&view=odd&size=7').scene, 'level-8');
  assert.equal(panelSettings(s, 'looks', 0).look, 'classic');
  assert.equal(panelSettings(s, 'flash', 1).reduceFlashing, 'strict', 'the reduced side defaults to no full-screen flashes');
  assert.equal(panelSettings(labSettings('?flash=on'), 'flash', 1).reduceFlashing, 'on');
  const a = makePanel(data, s, 'single', 0, null), b = makePanel(data, s, 'single', 0, null);
  for (let i = 0; i < 20; i++) { advance(a); advance(b); }
  assert.equal(JSON.stringify(a.scene.snapshot()), JSON.stringify(b.scene.snapshot()));
  for (const name of Object.keys(SCENES)) { const sc = SCENES[name].make(data); stepScene(sc); assert.ok(sc.dl, name); }
});
