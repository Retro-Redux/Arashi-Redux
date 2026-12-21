// SPDX-License-Identifier: GPL-2.0-only
// Menu and start-up sounds (M6C, owner brief 2026-12-20): short arcade-style feedback for the vector
// menus, a lightning crack when REDUX first appears on the main menu, and one sound, picked at random,
// when the first playfield of a game rides in. Not in the original game, which has no such menus.
//
// Pure: what each sound is, how loud, and when one may play. The Web Audio side is engine.mjs (cue());
// the page decides which action deserves which sound (src/app/main.mjs). Nothing here reads or changes
// the game: its steps, random numbers and replays are the same with these sounds on, off or missing.
//
// Sounds:
//   move     the selection moves to another row (or slot, or High Scores scrolls)
//   change   a value changes (left / right, a click on a value's arrows, volume keys, the renderer key)
//   confirm  a row's action is chosen (Enter, A, a click)
//   back     Back, Cancel, Escape, B
//   denied   a disabled row is tried (the menu then says why), or a reserved key is refused
//   crack    lightning as REDUX first appears: the opening of the game's own Blast (the original's title
//            lightning, from whichever sound set is chosen), shortened and faded
//   entrance one of ENTRANCE_POOL, as the first field of a game rides in
// Every sound but the crack is newly authored here from the recipes below (synth.mjs layers), at the
// original's playback rate and 7-bit grain so they sit with either sound set.
import { SYNTH_RATE, renderLayers } from './synth.mjs';
import { FIELDSTART } from '../core/grid.mjs';

export const UI_RECIPES = {
  // A thin high tick.
  move: { seconds: 0.045, layers: [
    { wave: 'square', from: 1320, to: 1180, duty: 0.25, env: [[0, 0], [0.002, 1], [0.012, 0.6], [0.045, 0]] },
  ] },
  // Two quick steps up: a value clicked over.
  change: { seconds: 0.07, layers: [
    { wave: 'square', from: 990, to: 990, duty: 0.3, end: 0.03, env: [[0, 0], [0.002, 0.9], [0.03, 0.2]] },
    { wave: 'square', from: 1480, to: 1480, duty: 0.3, start: 0.03, env: [[0, 0], [0.002, 1], [0.04, 0]] },
  ] },
  // A rising three-note arpeggio.
  confirm: { seconds: 0.17, layers: [
    { wave: 'square', from: 784, to: 784, end: 0.05, env: [[0, 0], [0.003, 0.9], [0.05, 0.5]] },
    { wave: 'square', from: 1175, to: 1175, start: 0.045, end: 0.095, env: [[0, 0], [0.003, 0.9], [0.05, 0.5]] },
    { wave: 'square', from: 1568, to: 1568, start: 0.09, env: [[0, 0], [0.003, 1], [0.03, 0.6], [0.08, 0]] },
  ] },
  // A falling chirp.
  back: { seconds: 0.12, layers: [
    { wave: 'square', from: 1175, to: 523, duty: 0.4, env: [[0, 0], [0.003, 1], [0.06, 0.6], [0.12, 0]] },
  ] },
  // Two low buzzes.
  denied: { seconds: 0.17, layers: [
    { wave: 'square', from: 196, to: 185, duty: 0.5, end: 0.065, env: [[0, 0], [0.003, 1], [0.065, 0]] },
    { wave: 'saw', from: 207, to: 196, end: 0.065, gain: 0.4, env: [[0, 0.8], [0.065, 0]] },
    { wave: 'square', from: 185, to: 175, duty: 0.5, start: 0.09, env: [[0, 0], [0.003, 1], [0.08, 0]] },
    { wave: 'saw', from: 196, to: 185, start: 0.09, gain: 0.4, env: [[0, 0.8], [0.08, 0]] },
  ] },
  // The entrance pool: four single-shot stingers, one chosen at random per game.
  'entrance-rise': { seconds: 0.62, layers: [     // a filtered sweep rising out of the dark
    { wave: 'saw', from: 110, to: 880, lowpass: [400, 4200], gain: 1.4, env: [[0, 0], [0.35, 0.8], [0.45, 1], [0.62, 0]] },
    { wave: 'square', from: 220, to: 1760, duty: 0.2, gain: 0.45, env: [[0, 0], [0.4, 0.5], [0.62, 0]] },
  ] },
  'entrance-warp': { seconds: 0.58, layers: [     // a warbling dive with a breath of noise
    { wave: 'square', from: 1760, to: 196, duty: 0.35, vibrato: [24, 0.06], env: [[0, 0], [0.01, 0.9], [0.3, 0.6], [0.58, 0]] },
    { wave: 'noise', from: 3500, to: 600, gain: 0.35, lowpass: [3000, 500], env: [[0, 0.6], [0.25, 0.3], [0.58, 0]] },
  ] },
  'entrance-stab': { seconds: 0.55, layers: [     // a bright chord that bends down into place
    { wave: 'square', from: 466, to: 440, duty: 0.5, gain: 0.45, env: [[0, 0], [0.004, 1], [0.12, 0.6], [0.55, 0]] },
    { wave: 'square', from: 698, to: 659, duty: 0.3, gain: 0.4, env: [[0, 0], [0.004, 1], [0.12, 0.55], [0.55, 0]] },
    { wave: 'square', from: 932, to: 880, duty: 0.25, gain: 0.35, env: [[0, 0], [0.004, 1], [0.12, 0.5], [0.5, 0]] },
  ] },
  'entrance-arp': { seconds: 0.5, layers: [       // a fast climbing arpeggio
    ...[440, 554, 659, 880, 1109, 1319, 1760].map((f, i) => ({ wave: 'square', from: f, to: f, duty: 0.3, start: i * 0.055, end: i * 0.055 + (i === 6 ? 0.17 : 0.06),
      env: i === 6 ? [[0, 0], [0.003, 1], [0.17, 0]] : [[0, 0], [0.003, 0.85], [0.06, 0.3]] })),
  ] },
};
export const ENTRANCE_POOL = ['entrance-rise', 'entrance-warp', 'entrance-stab', 'entrance-arp'];
export const MENU_CUES = ['move', 'change', 'confirm', 'back', 'denied'];
export const STARTUP_CUES = ['crack', 'entrance'];

// Voice levels (the gameplay voices play at 0.5: engine.mjs VOICE_LEVEL). Each is checked to stay
// quieter than the game's own sounds (tests/m6c-audio.test.mjs).
export const UI_LEVELS = { move: 0.12, change: 0.13, confirm: 0.13, back: 0.12, denied: 0.14, crack: 0.16, entrance: 0.14 };

// The crack: the first CRACK_SECONDS of the Blast, fading out over its last CRACK_FADE seconds.
export const CRACK_SECONDS = 0.7, CRACK_FADE = 0.25;

// name: a recipe in UI_RECIPES. Returns samples -1..1 at SYNTH_RATE (7-bit steps), or null.
export function renderCue(name, rate = SYNTH_RATE) {
  const r = UI_RECIPES[name];
  return r ? renderLayers('ui:' + name, r.layers, Math.round(r.seconds * rate), rate) : null;
}

// blast: the Blast of the chosen sound set (samples at SYNTH_RATE), or null.
export function crackFrom(blast, rate = SYNTH_RATE) {
  if (!blast || !blast.length) return null;
  const n = Math.min(blast.length, Math.round(CRACK_SECONDS * rate)), fade = Math.round(CRACK_FADE * rate), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = blast[i] * Math.min(1, (n - i) / fade);
  return out;
}

// One entrance sound, never the same as the previous one. random: () -> [0, 1).
export function pickEntrance(random, last = null) {
  const pool = ENTRANCE_POOL.filter((n) => n !== last);
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

// When a menu sound may play: once per meaningful action, never for a held key's repeats, and at
// most one every GLIDE_GAP seconds while the mouse glides over rows or the wheel spins (every key press
// and click is heard, however fast). now: seconds.
// via: 'key', 'repeat' (a held key's auto-repeat), 'hover', 'wheel', 'click', 'pad', 'auto' (start-up).
// Returns null (play) or why not.
export const SAME_GAP = 0.05, GLIDE_GAP = 0.12;
export class UiCuePolicy {
  constructor() { this.last = {}; this.lastAny = -Infinity; }
  decide(name, now, via) {
    if (via === 'repeat') return 'held key';
    if ((via === 'hover' || via === 'wheel') && now - this.lastAny < GLIDE_GAP) return 'gliding';
    // A key press or a click is always its own action; a gamepad poll may report one action twice.
    if (via !== 'key' && via !== 'click' && now - (this.last[name] ?? -Infinity) < SAME_GAP) return 'same action';
    this.last[name] = now;
    this.lastAny = now;
    return null;
  }
}

// The step a game's first field starts to ride in (Game.stepIntro, MakeSpots: the starfield is done and
// the field has moved its first FIELDADVANCE closer). Read-only.
export function fieldRidingIn(game) {
  return !!game && game.phase === 'intro' && game.introStage === 0 && game.introPlan.length === 0 && game.fieldDistance < FIELDSTART;
}
