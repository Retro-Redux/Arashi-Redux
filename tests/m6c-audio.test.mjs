// SPDX-License-Identifier: GPL-2.0-only
// M6C: menu and start-up sounds (src/audio/uicues.mjs, AudioEngine.cue). Short, quieter than the game's
// own sounds, once per action (never a held key's repeats, paced while gliding), following mute and the
// volumes, dropped (never kept for later) when sound is not running, on their own voices so they never
// take a gameplay channel; the crack on the step REDUX first appears, the entrance sound on the step the
// first field rides in; the game is the same with or without them. The page side: tests/browser-smoke.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { Game, emptyInput } from '../src/core/game.mjs';
import { FIELDSTART, FIELDADVANCE } from '../src/core/grid.mjs';
import { MainMenu, REDUX_DELAY_STEPS } from '../src/shell/mainmenu.mjs';
import { TitleBrand } from '../src/shell/brand.mjs';
import { stateHash } from '../src/shell/suspend.mjs';
import { AudioEngine } from '../src/audio/engine.mjs';
import { SYNTH_RATE, renderSound } from '../src/audio/synth.mjs';
import { originalSounds } from '../src/audio/originals.mjs';
import { SOUND_IDS, UNREACHED, parseCall } from '../src/audio/sounds.mjs';
import {
  UI_RECIPES, UI_LEVELS, ENTRANCE_POOL, MENU_CUES, STARTUP_CUES, CRACK_SECONDS, GLIDE_GAP, SAME_GAP,
  renderCue, crackFrom, pickEntrance, UiCuePolicy, fieldRidingIn,
} from '../src/audio/uicues.mjs';

globalThis.atob ??= (b) => Buffer.from(b, 'base64').toString('latin1');
const originals = originalSounds(JSON.parse(readFileSync(new URL('../src/data/arashi-sounds.json', import.meta.url), 'utf8')));
const SETS = { original: originals, authored: renderSound };
const GAME_IDS = SOUND_IDS.filter((id) => !UNREACHED.includes(id));
const GAME_VOICE = 0.5;                                         // engine.mjs VOICE_LEVEL

// Loudness: the loudest 25 ms (RMS) of a sound.
function loudness(d) {
  const w = Math.round(0.025 * SYNTH_RATE);
  let best = 0;
  for (let i = 0; i + w <= d.length; i += w >> 1) { let s = 0; for (let j = i; j < i + w; j++) s += d[j] * d[j]; best = Math.max(best, Math.sqrt(s / w)); }
  return best;
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]; };

// ---- the sounds ------------------------------------------------------------------------------------
test('M6C sounds: menu sounds are short, start-up sounds single shots; deterministic, 7-bit, in range', () => {
  assert.deepEqual(MENU_CUES, ['move', 'change', 'confirm', 'back', 'denied']);
  assert.deepEqual(STARTUP_CUES, ['crack', 'entrance']);
  assert.deepEqual(Object.keys(UI_LEVELS).sort(), [...MENU_CUES, ...STARTUP_CUES].sort());
  assert.equal(ENTRANCE_POOL.length, 4);
  for (const name of [...MENU_CUES, ...ENTRANCE_POOL]) {
    const a = renderCue(name), b = renderCue(name), secs = a.length / SYNTH_RATE;
    assert.deepEqual(a, b, name + ' renders the same every time');
    if (MENU_CUES.includes(name)) assert.ok(secs >= 0.03 && secs <= 0.2, name + ' is short (' + secs.toFixed(3) + ' s)');
    else assert.ok(secs >= 0.4 && secs <= 0.8, name + ' is a single shot under a second (' + secs.toFixed(3) + ' s)');
    for (const v of a) { assert.ok(v >= -1 && v <= 1); assert.equal(Math.round(v * 64), v * 64, name + ': 7-bit steps like the Sound Kit data'); }
    assert.ok(loudness(a) > 0.3, name + ' is not silent');
    assert.ok(Math.abs(a[a.length - 1]) < 0.05, name + ' ends quietly (no click)');
  }
  assert.equal(renderCue('nothing'), null);
  assert.equal(Object.keys(UI_RECIPES).length, MENU_CUES.length + ENTRANCE_POOL.length, 'every recipe is used');
});

test('M6C sounds: the crack is the chosen set\'s Blast, cut to 0.7 s and faded out', () => {
  for (const [set, sounds] of Object.entries(SETS)) {
    const blast = sounds('Blast'), c = crackFrom(blast);
    assert.equal(c.length, Math.round(CRACK_SECONDS * SYNTH_RATE), set + ': 0.7 s');
    for (let i = 0; i < 1000; i++) assert.equal(c[i], blast[i], set + ': the opening is the Blast itself');
    assert.ok(Math.abs(c[c.length - 1]) < 0.01 && loudness(c.slice(-200)) < loudness(c) / 5, set + ': fades out');
  }
  assert.equal(crackFrom(null), null);
});

test('M6C sounds: every one is quieter than the game\'s own sounds, with either sound set', () => {
  for (const [set, sounds] of Object.entries(SETS)) {
    const game = GAME_IDS.map((id) => loudness(sounds(id)) * GAME_VOICE), typical = median(game), shot = loudness(sounds('PhazerIn')) * GAME_VOICE;
    for (const name of [...MENU_CUES, ...ENTRANCE_POOL]) {
      const l = loudness(renderCue(name)) * UI_LEVELS[name.startsWith('entrance') ? 'entrance' : name];
      assert.ok(l < 0.6 * typical, `${set}: ${name} (${l.toFixed(3)}) under 0.6 x the typical game sound (${typical.toFixed(3)})`);
      if (MENU_CUES.includes(name)) assert.ok(l < shot, `${set}: ${name} (${l.toFixed(3)}) under a shot (${shot.toFixed(3)})`);
    }
    const crack = loudness(crackFrom(sounds('Blast'))) * UI_LEVELS.crack;
    assert.ok(crack < 0.6 * typical, `${set}: crack (${crack.toFixed(3)}) under 0.6 x typical (${typical.toFixed(3)})`);
    for (const v of Object.values(UI_LEVELS)) assert.ok(v < GAME_VOICE / 3, 'every menu voice level is under a third of a game voice');
  }
});

test('M6C sounds: the entrance sound is picked at random from four, never the same twice running', () => {
  const seen = new Set();
  let last = null;
  for (let i = 0; i < 200; i++) {
    const r = ((i * 7919) % 1000) / 1000, pick = pickEntrance(() => r, last);
    assert.ok(ENTRANCE_POOL.includes(pick));
    assert.notEqual(pick, last, 'no repeat');
    seen.add(pick); last = pick;
  }
  assert.equal(seen.size, 4, 'all four come up');
  assert.ok(ENTRANCE_POOL.includes(pickEntrance(() => 0.999999, null)) && ENTRANCE_POOL.includes(pickEntrance(() => 0, 'entrance-rise')));
});

// ---- when a menu sound may play --------------------------------------------------------------------
test('M6C pacing: once per action, never for a held key\'s repeats, at most one per 0.12 s while gliding', () => {
  const p = new UiCuePolicy();
  assert.equal(p.decide('move', 0, 'key'), null, 'a press plays');
  assert.equal(p.decide('move', 0.2, 'repeat'), 'held key', 'auto-repeat is silent');
  assert.equal(p.decide('move', 0.3, 'repeat'), 'held key');
  assert.equal(p.decide('move', 0.31, 'key'), null, 'the next real press plays');
  assert.equal(p.decide('move', 0.31 + SAME_GAP / 2, 'pad'), 'same action', 'the same sound twice in one gamepad poll plays once');
  assert.equal(p.decide('move', 0.31 + SAME_GAP / 2, 'key'), null, 'but every key press is its own action, however fast');
  assert.equal(p.decide('move', 0.31 + SAME_GAP / 2, 'click'), null, 'and every click');
  assert.equal(p.decide('confirm', 0.33, 'key'), null, 'a different sound right after plays');
  // Gliding the mouse over the rows (or spinning the wheel): paced against any sound.
  assert.equal(p.decide('move', 0.33 + GLIDE_GAP / 2, 'hover'), 'gliding');
  assert.equal(p.decide('move', 0.33 + GLIDE_GAP + 0.001, 'hover'), null);
  let t = 1, played = 0;
  for (let i = 0; i < 30; i++, t += 0.02) if (p.decide('move', t, 'hover') === null) played++;   // 30 rows in 0.6 s
  assert.ok(played <= Math.ceil(0.6 / GLIDE_GAP) + 1 && played >= 3, 'a fast glide over 30 rows gives ' + played + ' ticks');
  played = 0;
  for (let i = 0; i < 20; i++, t += 0.01) if (p.decide('move', t, 'wheel') === null) played++;   // a wheel spin
  assert.ok(played <= 3, 'a wheel spin gives ' + played);
});

// ---- the engine --------------------------------------------------------------------------------------
class FakeParam { constructor() { this.value = 1; } setValueAtTime(v) { this.value = v; } }
class FakeNode { constructor(ctx) { this.ctx = ctx; this.gain = new FakeParam(); this.to = []; } connect(n) { this.to.push(n); return n; } disconnect() { this.to = []; } }
class FakeSource extends FakeNode { start() { this.started = true; this.ctx.started.push(this); } stop() { this.stopped = true; } }
class FakeContext {
  constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = new FakeNode(this); this.started = []; this.pending = []; }
  createGain() { return new FakeNode(this); }
  createBufferSource() { return new FakeSource(this); }
  createBuffer(channels, length, rate) { return { channels, length, rate, copyToChannel(d) { this.data = d; } }; }
  // Resolves only when the test says so (finish()), as a browser does a little later.
  resume() { return new Promise((r) => this.pending.push(() => { this.state = 'running'; r(); })); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}
async function running(e) { e.unlock(); for (const f of e.ctx.pending.splice(0)) f(); await Promise.resolve(); await Promise.resolve(); assert.equal(e.state, 'running'); }
function engine(settings = {}, sounds = renderSound) {
  let now = 0;
  const picks = [0.1, 0.6, 0.35, 0.9];
  let k = 0;
  const e = new AudioEngine({ createContext: () => new FakeContext(), settings, sounds, clock: () => now, random: () => picks[k++ % picks.length] });
  return { e, tick: (s = 1) => { now += s; } };
}
const last = (e) => e.uiTrace[e.uiTrace.length - 1].result;

test('M6C engine: before the first gesture nothing plays, and nothing missed plays later', async () => {
  const { e, tick } = engine();
  assert.equal(e.cue('move'), false);
  assert.equal(last(e), 'silent (locked)');
  assert.equal(e.cue('crack', { startup: true, via: 'auto' }), false);
  assert.equal(last(e), 'missed (locked)', 'REDUX before any gesture: the crack is missed');
  tick();
  e.unlock();                                             // the first key: the context is starting
  assert.equal(e.cue('entrance', { startup: true, via: 'auto' }), false);
  assert.match(last(e), /^missed/, 'a start-up sound is due now or never: still starting = missed');
  assert.equal(e.ctx.started.length, 0);
  assert.equal(e.cue('move'), true, 'a menu sound comes with its own gesture, so it may start the context');
  await running(e);
  assert.equal(e.ctx.started.length, 1, 'only that one: the missed crack and entrance never play late');
  tick();
  assert.equal(e.cue('crack', { startup: true, via: 'auto' }), true, 'with sound running the crack plays');
});

test('M6C engine: own voices and levels; no gameplay channel, count or trace is touched', async () => {
  const { e, tick } = engine();
  await running(e);
  e.handle([parseCall('Bonk', 'A1')], 0);
  const gameSrc = e.sources.A, played = e.played, trace = e.trace.length;
  tick(); e.cue('move');
  tick(); e.cue('crack', { startup: true, via: 'auto' });
  assert.equal(e.sources.A, gameSrc, 'the gameplay sound on A goes on');
  assert.ok(!gameSrc.stopped);
  assert.ok(e.sources.ui && e.sources.stinger, 'menu sounds on "ui", start-up sounds on "stinger"');
  assert.equal(e.played, played, 'played counts game sounds only');
  assert.equal(e.uiPlayed, 2);
  assert.equal(e.trace.length, trace, 'the Sound Kit trace has game calls only');
  assert.deepEqual(e.kit.channels.B, { id: null, priority: 0, end: 0 }, 'no channel taken');
  const level = e.sources.ui.to[0];
  assert.equal(level.gain.value, UI_LEVELS.move);
  assert.equal(level.to[0], e.effects, 'through the effects volume and the master volume');
  assert.equal(e.sources.stinger.to[0].gain.value, UI_LEVELS.crack);
  // A new menu sound cuts the last menu sound, never the start-up sound.
  const first = e.sources.ui, stinger = e.sources.stinger;
  tick(); e.cue('confirm');
  assert.ok(first.stopped && !stinger.stopped && e.sources.ui !== first);
});

test('M6C engine: mute, volume 0, effects volume 0 and the background silence them', async () => {
  for (const s of [{ muted: true }, { masterVolume: 0 }, { sfxVolume: 0 }]) {
    const { e, tick } = engine(s);
    await running(e);
    for (const name of [...MENU_CUES, ...STARTUP_CUES]) { tick(); assert.equal(e.cue(name, { startup: STARTUP_CUES.includes(name) }), false); assert.equal(last(e), 'muted', JSON.stringify(s) + ' ' + name); }
    assert.equal(e.ctx.started.length, 0);
  }
  const { e, tick } = engine();
  await running(e);
  e.suspend();                                            // pause, lost focus, hidden tab
  tick(); assert.equal(e.cue('crack', { startup: true, via: 'auto' }), false); assert.equal(last(e), 'missed (suspended)');
  tick(); assert.equal(e.cue('move', { via: 'hover' }), false); assert.equal(last(e), 'silent (suspended)', 'a hover in the background does not wake the sound');
  e.resume();
  await running(e);
  tick(); assert.equal(e.cue('move'), true);
  assert.equal(e.ctx.started.length, 1, 'nothing kept from the background');
  // Settings follow at once.
  e.apply({ ...e.settings, muted: true });
  tick(); assert.equal(e.cue('change'), false);
});

test('M6C engine: the crack follows the sound set; the entrance sound is one of four, picked at random', async () => {
  const { e, tick } = engine({}, renderSound);
  await running(e);
  tick(); e.cue('crack', { startup: true });
  const authored = e.uiBuffers.get('crack');
  assert.equal(authored.data[100], renderSound('Blast')[100]);
  tick(); e.cue('move');
  e.useSounds(originals);
  assert.equal(e.buffers.size, 0, 'game sounds reload');
  assert.ok(e.uiBuffers.has('move') && !e.uiBuffers.has('crack'), 'the menu sounds stay, the crack is remade');
  tick(); e.cue('crack', { startup: true });
  assert.equal(e.uiBuffers.get('crack').data[100], originals('Blast')[100]);
  const picks = [];
  for (let i = 0; i < 4; i++) { tick(); e.cue('entrance', { startup: true, via: 'auto' }); picks.push(last(e).replace('played ', '')); }
  for (const p of picks) assert.ok(ENTRANCE_POOL.includes(p), p);
  for (let i = 1; i < picks.length; i++) assert.notEqual(picks[i], picks[i - 1]);
  assert.equal(e.cue('nonsense'), false);
});

// ---- when the start-up sounds are due ---------------------------------------------------------------
test('M6C entrance: due on the step the first field starts to ride in; reading it changes nothing', () => {
  for (const startLevel of [1, 7, 33]) {
    const a = new Game(data, { seed: 99, startLevel }), b = new Game(data, { seed: 99, startLevel });
    let due = null, prevDistance = a.fieldDistance, firstField = null;
    for (let i = 0; i < 400; i++) {
      a.step(emptyInput()); b.step(emptyInput());
      if (firstField === null && a.fieldDistance !== prevDistance) firstField = i;
      prevDistance = a.fieldDistance;
      if (due === null && fieldRidingIn(a)) due = i;
      assert.equal(stateHash(a), stateHash(b), 'watching the game changes nothing');
      if (a.phase === 'play') break;
    }
    assert.ok(due > 40, `level ${startLevel}: after the starfield (${due} steps)`);
    assert.equal(due, firstField, `level ${startLevel}: on the very step the field first moves in`);
    assert.equal(a.phase, 'play');
    assert.equal(fieldRidingIn(a), false, 'not during play');
  }
  // On the step it is due, the field has moved exactly one advance in from where it starts.
  const g = new Game(data, { seed: 3 });
  while (!fieldRidingIn(g)) g.step(emptyInput());
  assert.equal(g.fieldDistance, FIELDSTART - FIELDADVANCE);
  assert.equal(fieldRidingIn(null), false);
});

test('M6C crack: the main menu no longer plays the Blast as the logo sweeps in; REDUX\'s first step is where the crack goes', () => {
  const m = new MainMenu(data, { rngSeed: 5 }), brand = new TitleBrand('outline');
  let first = null;
  const sounds = [];
  for (let t = 0; t < 150; t++) {
    m.step(); brand.step(m.brandSource);
    sounds.push(...m.sounds.map((c) => c.id));
    if (first === null && brand.lines.length) first = { step: m.stepCount, sinceSwept: m.sinceSwept, sweptAt: m.justSwept };
  }
  assert.deepEqual(sounds, [], 'no game sound on the menu while it sweeps in (the crack is the page\'s)');
  assert.ok(first.sweptAt > 50, 'the sweep runs as before (' + first.sweptAt + ' steps)');
  assert.equal(first.step, first.sweptAt + REDUX_DELAY_STEPS, 'REDUX first draws on step ' + first.step + ', half a second after ARASHI is complete (step ' + first.sweptAt + ')');
  assert.equal(first.sinceSwept, REDUX_DELAY_STEPS);
  // A demo still opens with the original's Blast.
  m.startDemo();
  assert.deepEqual(m.sounds.map((c) => c.id + ' ' + c.channel + c.priority), ['Blast A999', 'Blast B999']);
});

test('M6C page wiring: every menu sound has its action; start-up sounds are startup, due now or never', () => {
  const src = readFileSync(new URL('../src/app/main.mjs', import.meta.url), 'utf8');
  for (const name of MENU_CUES) assert.ok(new RegExp(`'${name}'`).test(src), 'main.mjs uses ' + name);
  assert.match(src, /uiCue\('crack', 'auto', true,/);
  assert.match(src, /uiCue\('entrance', 'auto', true,/);
  assert.match(src, /via = e\.repeat \? 'repeat' : 'key'/, 'held keys are marked as repeats');
  assert.match(src, /'hover'\)/, 'hovering is marked');
  assert.match(src, /'wheel'\)/, 'the wheel is marked');
  // The game never hears of them: no cue inside src/core or src/shell.
  for (const f of ['src/core/game.mjs', 'src/shell/mainmenu.mjs', 'src/shell/pausemenu.mjs']) assert.ok(!/uiCue|\.cue\(/.test(readFileSync(new URL('../' + f, import.meta.url), 'utf8')), f);
});
