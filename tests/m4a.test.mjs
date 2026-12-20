import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRESETS, presetBindings, assignKey, clearKey, unboundActions, validKeys, validPad, actionForKey, RESERVED_KEYS, keyLabel, DEFAULT_PAD } from '../src/app/bindings.mjs';
import { InputState } from '../src/app/input.mjs';
import { GamepadInput } from '../src/app/gamepad.mjs';
import { defaultProgress, checkProgress, recordGame, arcadeLimit, resetProgress, resetStats } from '../src/shell/progress.mjs';
import { createStable } from '../src/shell/levelselect.mjs';
import { Storage, MemoryStore, PROGRESS_KEY, RECORDS_KEY } from '../src/app/storage.mjs';
import { Game } from '../src/core/game.mjs';
import { data, playing, input } from './helpers.mjs';

// ---- bindings ------------------------------------------------------------------------------------
test('the original preset is the shipped KEYS 128: Z right, Shift left, comma fire, Space zap', { skip: !process.env.ARASHI_UPSTREAM && 'set ARASHI_UPSTREAM to run' }, async () => {
  const { readResources, PROVENANCE } = await import('../tools/extract-game-data.mjs');
  const keys = readResources(readFileSync(process.env.ARASHI_UPSTREAM + '/' + PROVENANCE.path)).get('KEYS 128');
  const bits = [0, 2, 4, 6].map((i) => (keys[i] << 8) | keys[i + 1]);
  // BitTst numbers bits from the high bit of each byte; the KeyMap holds key code k in bit k & 7 of byte k >> 3.
  const macCodes = bits.map((b) => (b & ~7) | (7 - (b & 7)));
  assert.deepEqual(macCodes, [6, 56, 43, 49]);                // Mac virtual key codes: Z, Shift, comma, Space
  const k = PRESETS.original.keys;
  assert.deepEqual([k.right[0], k.left[0], k.fire[0], k.zap[0]], ['KeyZ', 'ShiftLeft', 'Comma', 'Space']);
});

test('bindings: presets, one action per key, reserved keys refused, clearing, stranded actions', () => {
  const modern = presetBindings('modern');
  assert.deepEqual(modern.keys, { right: ['ArrowRight', 'KeyD'], left: ['ArrowLeft', 'KeyA'], fire: ['Space'], zap: ['KeyE'], pause: ['KeyP'], toggleRenderer: ['KeyR'] });
  assert.deepEqual(modern.mouse, { 0: 'fire', 1: 'pause', 2: 'zap' });
  assert.ok(validKeys(modern.keys) && validKeys(presetBindings('original').keys));
  let r = assignKey(modern.keys, 'fire', 'KeyE');
  assert.deepEqual([r.keys.fire, r.keys.zap, r.moved], [['KeyE', 'Space'], [], { from: 'zap' }], 'taking a key moves it');
  assert.deepEqual(unboundActions(r.keys, { 0: 'fire', 1: 'pause', 2: 'none' }), ['zap'], 'zap left without key or button is reported');
  assert.deepEqual(unboundActions(r.keys, modern.mouse), [], 'the right button still zaps');
  r = assignKey(modern.keys, 'right', 'KeyL', 1);
  assert.deepEqual(r.keys.right, ['ArrowRight', 'KeyL'], 'slot 2 replaced, at most two keys');
  for (const code of ['Escape', 'Tab', 'Minus', 'Equal', 'F5', 'MetaLeft']) assert.ok(assignKey(modern.keys, 'fire', code).refused, code);
  assert.deepEqual(clearKey(modern.keys, 'right', 0).right, ['KeyD']);
  assert.equal(validKeys({ ...modern.keys, fire: ['KeyD'] }), false, 'a key bound twice is invalid');
  assert.equal(validKeys({ ...modern.keys, fire: ['Escape'] }), false);
  assert.equal(actionForKey(modern.keys, 'KeyP'), 'pause');
  assert.ok(RESERVED_KEYS.includes('Escape'));
  assert.deepEqual(['KeyZ', 'ShiftLeft', 'Comma', 'Space', 'ArrowLeft'].map(keyLabel), ['Z', 'Left Shift', ',', 'Space', '←']);
  assert.ok(validPad(DEFAULT_PAD));
  assert.equal(validPad({ ...DEFAULT_PAD, buttons: { fire: 0, zap: 0, pause: 9 } }), false, 'two pad actions on one button');
});

test('input with the original preset: Z clockwise, Shift counter-clockwise, comma fire, Space zap once per press', () => {
  const s = new InputState();
  s.configure({ keys: presetBindings('original').keys });
  s.keyDown('KeyZ');
  assert.deepEqual([s.take().right, s.take().left], [true, false]);
  s.keyUp('KeyZ'); s.keyDown('ShiftRight'); s.keyDown('Comma');
  let t = s.take();
  assert.deepEqual([t.right, t.left, t.fire], [false, true, true]);
  assert.equal(s.keyDown('Space'), 'zap');
  assert.equal(s.take().zap, true);
  s.keyDown('Space');                                       // held: no second zap
  assert.equal(s.take().zap, false);
  assert.equal(s.keyDown('KeyP'), 'pause');
  s.configure({ mouse: { 0: 'zap', 1: 'none', 2: 'fire' } });
  assert.equal(s.mouseDown(0), 'zap');
  assert.equal(s.mouseDown(2), 'fire');
  t = s.take();
  assert.deepEqual([t.zap, t.button, t.buttonDown], [true, true, true]);
  s.mouseUp(2);
  assert.equal(s.take().button, false);
});

test('autofire: off by default; "always" and "toggle" give exactly what holding fire gives, never more', () => {
  const s = new InputState();
  assert.equal(s.autofire, 'off');
  assert.equal(s.take().fire, false);
  s.configure({ autofire: 'always' });
  assert.equal(s.take().fire, true);
  s.configure({ autofire: 'toggle' });
  assert.equal(s.take().fire, false);
  s.keyDown('Space'); s.keyUp('Space');
  assert.equal(s.take().fire, true, 'one press starts it');
  assert.equal(s.take().fire, true);
  s.keyDown('Space'); s.keyUp('Space');
  assert.equal(s.take().fire, false, 'the next stops it');
  s.keyDown('Space'); s.keyUp('Space'); s.clear();
  assert.equal(s.take().fire, false, 'a pause stops it');
  // Holding fire versus autofire: the same game, step for step.
  const held = playing(), auto = playing();
  const a = new InputState(), h = new InputState();
  a.configure({ autofire: 'always' });
  h.keyDown('Space');
  for (let i = 0; i < 400; i++) {
    const ia = a.take(), ih = h.take();
    held.step({ ...ih, right: i % 30 < 10 }); auto.step({ ...ia, right: i % 30 < 10 });
  }
  assert.equal(JSON.stringify(auto.snapshot()), JSON.stringify(held.snapshot()));
  assert.ok(held.hero.score > 0, 'shots were fired and scored');
});

test('reversal: keys and gamepad directions together, the wheel on its own', () => {
  const s = new InputState();
  s.configure({ reverseKeys: true });
  s.setPad({ right: true });
  assert.deepEqual([s.take().left, s.take().right], [true, false]);
  s.setPad({});
  s.configure({ reverseKeys: false, reverseWheel: true });
  s.wheelNotches(1);
  assert.equal(s.take().wheel, -8);
});

// ---- gamepad ---------------------------------------------------------------------------------------
const btn = (on) => ({ pressed: on, value: on ? 1 : 0 });
function pad({ axes = [0, 0], down = [], index = 0, mapping = 'standard', id = 'Test pad' } = {}) {
  return { index, id, mapping, connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => btn(down.includes(i))) };
}

test('gamepad: stick past the dead zone or D-pad moves; fire, zap, pause; press edges', () => {
  const g = new GamepadInput();
  let r = g.read([pad()]);
  assert.equal(r.event, 'connected');
  r = g.read([pad({ axes: [0.2, 0] })]);
  assert.equal(r.held.right, false, 'inside the dead zone');
  r = g.read([pad({ axes: [0.5, 0] })]);
  assert.equal(r.held.right, true);
  r = g.read([pad({ down: [14] })]);
  assert.deepEqual([r.held.left, r.held.right], [true, false], 'D-pad left');
  r = g.read([pad({ down: [0] })]);
  assert.deepEqual([r.held.fire, r.pressed.fire, r.pressed.accept], [true, true, true]);
  r = g.read([pad({ down: [0] })]);
  assert.deepEqual([r.held.fire, r.pressed.fire], [true, false], 'held, not pressed again');
  r = g.read([pad({ down: [2, 9] })]);
  assert.deepEqual([r.pressed.zap, r.pressed.pause], [true, true]);
  g.configure({ ...DEFAULT_PAD, deadZone: 0.6, buttons: { fire: 7, zap: 6, pause: 8 } });
  r = g.read([pad({ axes: [0.5, 0], down: [7] })]);
  assert.deepEqual([r.held.right, r.held.fire], [false, true], 'dead zone and buttons rebound');
});

test('gamepad: anything held at a pause or connection is ignored until released; disconnects are reported', () => {
  const g = new GamepadInput();
  let r = g.read([pad({ down: [0] })]);
  assert.equal(r.held.fire, false, 'the button that woke the pad does not fire');
  r = g.read([pad()]);
  r = g.read([pad({ down: [0], axes: [-1, 0] })]);
  assert.deepEqual([r.held.fire, r.held.left], [true, true]);
  g.clear();
  r = g.read([pad({ down: [0], axes: [-1, 0] })]);
  assert.deepEqual([r.held.fire, r.held.left], [false, false], 'stale after a pause');
  r = g.read([pad()]);
  r = g.read([pad({ down: [0] })]);
  assert.equal(r.pressed.fire, true, 'a fresh press works');
  r = g.read([null, null]);
  assert.deepEqual([r.event, r.connected, r.held.fire], ['disconnected', false, false]);
  const odd = new GamepadInput();
  odd.read([pad({ mapping: '', index: 0, id: 'Odd' }), pad({ index: 1, id: 'Std' })]);
  assert.equal(odd.id, 'Std', 'the standard-mapping pad is preferred');
  const off = new GamepadInput({ ...DEFAULT_PAD, enabled: false });
  assert.equal(off.read([pad({ down: [0] })]).connected, false, 'disabled: ignored');
});

// ---- progress ----------------------------------------------------------------------------------------
const game = (over) => ({ restart: 0, startLevel: 1, lastLevel: 12, completed: 11, steps: 4000, assisted: false, ...over });

test('progress: Arcade games raise the highest completed level; Practice, demos and review starts never do', () => {
  let p = defaultProgress();
  assert.equal(p.arcadeHighest, null, 'nothing unlocked to begin with');
  assert.equal(arcadeLimit(p, 9, 'saved'), 9);
  p = recordGame(p, game());
  assert.equal(p.arcadeHighest, 11);
  p = recordGame(p, game({ lastLevel: 4, completed: 3 }));
  assert.equal(p.arcadeHighest, 11, 'a worse game does not lower it (highest, not last)');
  assert.equal(recordGame(p, game({ restart: 1, lastLevel: 41, completed: 40 })).arcadeHighest, 11, 'Practice does not unlock Arcade starts');
  assert.equal(recordGame(p, game({ lastLevel: 41, completed: 40 }), 'review'), p, 'review starts change nothing');
  assert.equal(recordGame(p, game({ lastLevel: 41, completed: 40 }), 'demo'), p);
  assert.equal(arcadeLimit(p, 3, 'saved'), 11);
  assert.equal(arcadeLimit(p, 3, 'session'), 3, 'the original session rule ignores saved progress');
  const s = recordGame(defaultProgress(), game({ startLevel: 9, lastLevel: 12, completed: 11, assisted: true }));
  assert.deepEqual(s.stats, { games: { arcade: 1, practice: 0 }, levelsCleared: 3, highestLevel: { arcade: 12, practice: 0 }, steps: 4000, assistedGames: 1 });
  assert.equal(resetProgress(p).arcadeHighest, null);
  assert.equal(resetProgress(p).stats.games.arcade, p.stats.games.arcade, 'resetting progress keeps statistics');
  assert.equal(resetStats(p).arcadeHighest, 11, 'resetting statistics keeps progress');
});

test('progress feeds the original level list: the script\'s Arcade starts, at least up to 9, the original drop-last rule', () => {
  const p = recordGame(defaultProgress(), game({ lastLevel: 22, completed: 21 }));
  const list = createStable(data, 0, arcadeLimit(p, 9, 'saved'), data.savedGames.arcade).map((e) => e.levelnumber);
  assert.deepEqual(list.slice(1), [1, 3, 5, 7, 9, 11, 13, 15, 17, 20], 'the level script makes 20 an Arcade start; 22 is past the limit and dropped');
  const none = createStable(data, 0, arcadeLimit(defaultProgress(), 9, 'saved'), data.savedGames.arcade).map((e) => e.levelnumber);
  assert.deepEqual(none.slice(1), [1, 3, 5, 7, 9]);
});

test('progress storage: its own key, validated, corrupt text kept aside, a refusing store is survived', () => {
  const store = new MemoryStore(), s = new Storage(store, data);
  const recordsBefore = JSON.stringify(s.loadRecords());
  store.setItem(RECORDS_KEY, recordsBefore);
  const p = recordGame(defaultProgress(), game());
  assert.ok(s.saveProgress(p));
  assert.deepEqual(new Storage(store, data).loadProgress(), p);
  assert.equal(store.getItem(RECORDS_KEY), recordsBefore, 'score tables and saved games untouched');
  assert.equal(PROGRESS_KEY, 'arashi-redux.progress.v1');
  store.setItem(PROGRESS_KEY, '{oops');
  const t = new Storage(store, data);
  assert.deepEqual(t.loadProgress(), defaultProgress(), 'corrupt: start from nothing, never invent progress');
  assert.equal(store.getItem(PROGRESS_KEY + '.corrupt'), '{oops');
  assert.deepEqual(checkProgress({ version: 1, arcadeHighest: -3, stats: null }).progress.arcadeHighest, null);
  assert.equal(checkProgress({ version: 1, arcadeHighest: 2.5, stats: {} }).problems.length > 0, true);
  const refusing = new Storage({ getItem: () => null, setItem: () => { throw Error('quota'); }, removeItem: () => {} }, data);
  assert.equal(refusing.saveProgress(p), false);
  assert.deepEqual(refusing.loadProgress(), defaultProgress());
});

test('determinism: the input pipeline never touches the game; replays from packed input still match', () => {
  const g1 = new Game(data, { seed: 5 }), g2 = new Game(data, { seed: 5 });
  const s = new InputState(), pad1 = new GamepadInput();
  s.configure({ keys: presetBindings('original').keys, autofire: 'toggle' });
  for (let i = 0; i < 300; i++) {
    if (i % 40 === 0) s.keyDown('KeyZ'); if (i % 40 === 20) s.keyUp('KeyZ');
    if (i === 50) { s.keyDown('Comma'); s.keyUp('Comma'); }
    const r = pad1.read([pad({ axes: [i % 60 < 30 ? 0.8 : 0, 0] })]);
    s.setPad({ left: r.held.left, right: r.held.right, fire: r.held.fire });
    const rec = s.take();
    g1.step(rec); g2.step({ ...input(), ...rec });
  }
  assert.equal(JSON.stringify(g1.snapshot()), JSON.stringify(g2.snapshot()));
});
