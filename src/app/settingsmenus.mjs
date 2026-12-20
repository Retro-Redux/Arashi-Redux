// SPDX-License-Identifier: GPL-2.0-only
// The settings, as vector menus (M6B, owner direction 2026-12-20). They replace the HTML options window:
// Settings on the main menu opens Display, Controls, Audio, Game and Accessibility, each a short menu in
// the game's own lettering (shell/pausemenu.mjs), with sub-pages for keys, mouse, gamepad, suspended
// runs and statistics. Every player-facing setting of the window is here; the development-only ones
// (the sound check) and the retired title treatments are not.
//
// Pure apart from what the page passes in: the rows read and write the live settings record and call
// the page (api) to apply and store a change, to open another menu, to ask for a confirmation, or to
// wait for a key. api: { settings, apply(), open(name), back(), confirm(question, yes, action), say(text),
//   startCapture(action, slot), applyPreset(name), restoreControls(), originalLook(), displayDefaults(),
//   controlsNote() -> text, padStatus() -> text, audioState() -> text, storageNote() -> text,
//   hasOriginals, review, suspended() -> [{ mode, label, text, summary, resumable, problem }],
//   resumeSuspended(mode, text), discardSuspended(mode, text), statsLines() -> [text], resetProgress(),
//   resetStats() }.
import { PauseMenu, vectorText } from '../shell/pausemenu.mjs';
import { ACTIONS, MOUSE_ACTIONS, PAD_ACTIONS, PAD_BUTTON_NAMES, keyLabel } from './bindings.mjs';

export const SETTINGS_CATEGORIES = [['display', 'DISPLAY'], ['controls', 'CONTROLS'], ['audio', 'AUDIO'], ['game', 'GAME'], ['accessibility', 'ACCESSIBILITY']];
export const KEY_ACTION_NAMES = { right: 'STEER RIGHT', left: 'STEER LEFT', fire: 'FIRE', zap: 'SUPERZAPPER', pause: 'PAUSE', toggleRenderer: 'CLASSIC / REDUX' };
export const MOUSE_ACTION_NAMES = { fire: 'FIRE', zap: 'SUPERZAPPER', pause: 'PAUSE', none: 'NOTHING' };
export const VOLUME_VALUES = Array.from({ length: 21 }, (_, i) => i * 5);
export const DEAD_ZONES = Array.from({ length: 18 }, (_, i) => Math.round((i + 1) * 5) / 100);
export const MOUSE_MODE_CHOICES = [
  ['left-clockwise', 'ROTARY', 'MOVING RIGHT MOVES THE SHIP RIGHT ALONG THE BOTTOM (DEFAULT)'],
  ['right-clockwise', 'ROTARY ORIGINAL', 'MOVING RIGHT TURNS CLOCKWISE, AS IN THE ORIGINAL'],
  ['up-clockwise', 'ROTARY UP', 'MOVING UP TURNS CLOCKWISE'],
  ['down-clockwise', 'ROTARY DOWN', 'MOVING DOWN TURNS CLOCKWISE'],
  ['directional', 'DIRECTIONAL', 'THE SHIP FOLLOWS THE MOUSE AROUND THE RIM (EASIER)'],
];

// A key's name in the menus' lettering (the font has no arrows, quotes or colons).
export function menuKeyName(code) {
  if (!code) return '-';
  const names = { ArrowLeft: 'LEFT ARROW', ArrowRight: 'RIGHT ARROW', ArrowUp: 'UP ARROW', ArrowDown: 'DOWN ARROW', ShiftLeft: 'LEFT SHIFT', ShiftRight: 'RIGHT SHIFT',
    Comma: 'COMMA', Period: 'PERIOD', Slash: 'SLASH', Semicolon: 'SEMICOLON', Quote: 'QUOTE', Backquote: 'BACKQUOTE', Backslash: 'BACKSLASH', BracketLeft: '[', BracketRight: ']',
    Enter: 'RETURN', NumpadEnter: 'KEYPAD ENTER', Space: 'SPACE' };
  return names[code] || vectorText(keyLabel(code));
}

const ON_OFF = [[true, 'ON'], [false, 'OFF']];
const OFF_ON = [[false, 'OFF'], [true, 'ON']];
const nearest = (list, v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const place = (title, extra = {}) => ({ title, top: 100, labelX: 70, valueX: 340, visible: 12, ...extra });
const NAV_HINT = 'ARROWS OR MOUSE - ENTER CHOOSES - ESC BACK';

export function buildSettingsMenus(api) {
  const s = api.settings;
  const back = { id: 'back', label: 'BACK', act: () => api.back() };
  // A row that sets settings[key] (a display key is remembered as chosen, settings.explicit).
  const pick = (id, label, key, values, extra = {}) => ({
    id, label, values, get: () => s[key], set: (v) => { s[key] = v; if (extra.visual && !s.explicit.includes(key)) s.explicit.push(key); api.apply(); }, ...extra,
  });
  const menus = {};
  const make = (name, rows, opts, hint = NAV_HINT) => { const m = new PauseMenu(rows, opts); m.hint = hint; m.name = name; menus[name] = m; return m; };

  make('settings', [...SETTINGS_CATEGORIES.map(([id, label]) => ({ id, label, act: () => api.open(id) })), back],
    { title: 'SETTINGS', top: 150, labelX: 236, valueX: 400, body: () => [api.storageNote()].filter(Boolean) });

  make('display', [
    pick('renderer', 'GAMEPLAY', 'renderer', [['classic', 'CLASSIC'], ['redux', 'REDUX']], { visual: true,
      help: () => (s.renderer === 'classic' ? 'THE ORIGINAL PICTURE. ' : 'THE SELECTED REDUX APPEARANCE. ')
        + (s.keys.toggleRenderer.length ? menuKeyName(s.keys.toggleRenderer[0]) + ' SWITCHES AT ANY TIME' : 'NO KEY IS SET TO SWITCH (CONTROLS, CHANGE KEYS)') }),
    pick('appearance', 'REDUX APPEARANCE', 'appearance', [['A', 'SPECTRAL'], ['B', 'GLASS'], ['C', 'RAILS']], { visual: true, help: 'THE MENUS ALWAYS USE IT, AND GAMEPLAY WHEN SET TO REDUX' }),
    pick('reduxBackground', 'REDUX BACKGROUND', 'reduxBackground', [['black', 'BLACK'], ['stars', 'STARFIELD'], ['nebula', 'NEBULA'], ['aurora', 'AURORA']], { visual: true }),
    pick('background', 'CLASSIC BACKGROUND', 'background', [['dynamic', 'DYNAMIC'], ['subtle', 'SUBTLE'], ['black', 'BLACK']], { visual: true,
      help: () => ({ dynamic: 'LEVEL COLOUR AND RIM ECHOES (DEFAULT)', subtle: 'A QUIETER LEVEL COLOUR', black: 'BLACK, AS IN THE ORIGINAL' })[s.background] }),
    pick('decorFallback', 'LIGHTEN IF SLOW', 'decorFallback', [['auto', 'ON'], ['off', 'OFF']], { visual: true, help: 'LIGHTEN REDUX DECORATIONS IF THE FRAME RATE DROPS' }),
    { id: 'original', label: 'ORIGINAL LOOK', act: () => api.originalLook(), help: 'CLASSIC GAMEPLAY ON BLACK, AS IN ARASHI 1.1.1' },
    { id: 'defaults', label: 'RESTORE DEFAULTS', act: () => api.displayDefaults(), help: 'EVERY DISPLAY SETTING BACK TO ITS DEFAULT' },
    back,
  ], place('DISPLAY'));

  // Key set: Custom is only offered while the keys are custom (it is reached by changing a key).
  const presetRow = {
    id: 'preset', label: 'KEY SET',
    get values() { return s.controlPreset === 'custom' ? [['modern', 'MODERN'], ['original', 'ORIGINAL'], ['custom', 'CUSTOM']] : [['modern', 'MODERN'], ['original', 'ORIGINAL']]; },
    get: () => s.controlPreset, set: (v) => { if (v !== 'custom') api.applyPreset(v); },
    help: () => ({ modern: 'ARROWS OR A D, SPACE FIRE, E ZAP, P PAUSE (DEFAULT)', original: 'Z RIGHT, SHIFT LEFT, COMMA FIRE, SPACE ZAP', custom: 'YOUR OWN KEYS' })[s.controlPreset],
  };
  make('controls', [
    presetRow,
    { id: 'keys', label: 'CHANGE KEYS', act: () => api.open('keys') },
    pick('steering', 'STEER KEYS', 'reverseKeys', [[true, 'SCREEN'], [false, 'ORIGINAL']],
      { help: () => (s.reverseKeys ? 'RIGHT MOVES RIGHT ALONG THE BOTTOM (DEFAULT)' : 'RIGHT TURNS CLOCKWISE, AS IN THE ORIGINAL') }),
    { id: 'mouse', label: 'MOUSE', act: () => api.open('mouse') },
    { id: 'gamepad', label: 'GAMEPAD', act: () => api.open('gamepad') },
    pick('autofire', 'AUTOFIRE', 'autofire', [['off', 'OFF'], ['toggle', 'TOGGLE'], ['always', 'ALWAYS']],
      { help: () => ({ off: 'HOLD FIRE TO REPEAT, AS IN THE ORIGINAL (DEFAULT)', toggle: 'A FIRE PRESS STARTS OR STOPS FIRING. RUNS ARE MARKED ASSISTED', always: 'FIRE WHENEVER POSSIBLE. RUNS ARE MARKED ASSISTED' })[s.autofire] }),
    { id: 'restore', label: 'RESTORE DEFAULTS', act: () => api.restoreControls(), help: 'KEYS, MOUSE, GAMEPAD, STEERING AND AUTOFIRE' },
    back,
  ], place('CONTROLS'));

  const keyHelp = (a) => (a === 'right' ? `TURNS ${s.reverseKeys ? 'COUNTER-CLOCKWISE' : 'CLOCKWISE'}` : a === 'left' ? `TURNS ${s.reverseKeys ? 'CLOCKWISE' : 'COUNTER-CLOCKWISE'}`
    : a === 'pause' ? 'ESC ALWAYS PAUSES TOO' : a === 'toggleRenderer' ? 'SWITCHES CLASSIC AND REDUX AT ANY TIME' : '');
  make('keys', [
    ...ACTIONS.map((a) => ({ id: 'key-' + a, label: KEY_ACTION_NAMES[a], slots: () => [0, 1].map((i) => menuKeyName(s.keys[a][i])), act: (slot) => api.startCapture(a, slot), help: () => keyHelp(a) })),
    back,
  ], place('KEYS', { labelX: 58, top: 120, body: () => [api.controlsNote()].filter(Boolean) }), 'LEFT RIGHT KEY 1 OR 2 - ENTER CHANGES - ESC BACK');

  make('mouse', [
    pick('mouseMode', 'MOUSE MOVES', 'mouseMode', MOUSE_MODE_CHOICES.map(([k, t]) => [k, t]), { help: () => (MOUSE_MODE_CHOICES.find(([k]) => k === s.mouseMode) || [])[2] }),
    pick('sensitivity', 'SENSITIVITY', 'sensitivity', [[2, 'VERY LOW'], [3, 'LOW'], [4, 'MEDIUM'], [7, 'HIGH']], { help: 'MEDIUM IS THE ORIGINAL DEFAULT' }),
    pick('wheel', 'WHEEL', 'wheel', ON_OFF, { help: 'THE WHEEL MOVES THE SHIP' }),
    pick('reverseWheel', 'REVERSE WHEEL', 'reverseWheel', OFF_ON),
    ...[['0', 'LEFT BUTTON'], ['1', 'MIDDLE BUTTON'], ['2', 'RIGHT BUTTON']].map(([b, label]) => ({
      id: 'button' + b, label, values: MOUSE_ACTIONS.map((a) => [a, MOUSE_ACTION_NAMES[a]]),
      get: () => s.mouseButtons[b], set: (v) => { s.mouseButtons[b] = v; api.apply(); },
    })),
    back,
  ], place('MOUSE'));

  // Gamepad buttons: each action has its own button; choosing one another action has swaps the two.
  const padButton = (a, label) => ({
    id: 'pad-' + a, label, values: Object.entries(PAD_BUTTON_NAMES).map(([i, n]) => [Number(i), vectorText(n)]),
    get: () => s.pad.buttons[a],
    set: (v) => {
      const other = PAD_ACTIONS.find((x) => x !== a && s.pad.buttons[x] === v), old = s.pad.buttons[a];
      s.pad.buttons = { ...s.pad.buttons, [a]: v, ...(other ? { [other]: old } : {}) };
      api.apply();
      if (other) api.say(`${KEY_ACTION_NAMES[other]} moved to ${vectorText(PAD_BUTTON_NAMES[old])}`);
    },
  });
  make('gamepad', [
    { id: 'padEnabled', label: 'USE GAMEPAD', values: ON_OFF, get: () => s.pad.enabled, set: (v) => { s.pad = { ...s.pad, enabled: v }; api.apply(); } },
    { id: 'deadZone', label: 'DEAD ZONE', values: DEAD_ZONES.map((v) => [v, v.toFixed(2)]), get: () => nearest(DEAD_ZONES, s.pad.deadZone), set: (v) => { s.pad = { ...s.pad, deadZone: v }; api.apply(); },
      help: 'HOW FAR THE STICK MOVES BEFORE IT COUNTS' },
    padButton('fire', 'FIRE BUTTON'), padButton('zap', 'SUPERZAPPER BUTTON'), padButton('pause', 'PAUSE BUTTON'),
    back,
  ], place('GAMEPAD', { top: 120, body: () => [api.padStatus()] }));

  const volume = (id, label, key) => ({ id, label, values: VOLUME_VALUES.map((v) => [v, String(v)]), get: () => nearest(VOLUME_VALUES, s[key]), show: () => String(s[key]),
    set: (v) => { s[key] = v; api.apply(); } });
  make('audio', [
    volume('masterVolume', 'VOLUME', 'masterVolume'),
    volume('sfxVolume', 'EFFECTS VOLUME', 'sfxVolume'),
    pick('muted', 'SOUND', 'muted', [[false, 'ON'], [true, 'MUTED']]),
    pick('loudSounds', 'LOUD SOUNDS', 'loudSounds', ON_OFF, { help: 'ON IS THE ORIGINAL DEFAULT' }),
    pick('soundSet', 'SOUNDS', 'soundSet', [['original', 'ORIGINAL'], ['authored', 'NEW EFFECTS']], {
      disabled: () => (api.hasOriginals ? '' : 'The original sounds are not in this build'),
      help: () => (s.soundSet === 'original' ? 'THE ORIGINAL ARASHI SOUNDS (DEFAULT)' : 'NEW EFFECTS MADE FOR ARASHI REDUX') }),
    pick('audioMixing', 'MIXING', 'audioMixing', [['classic', 'CLASSIC'], ['layered', 'LAYERED']],
      { help: () => (s.audioMixing === 'classic' ? 'TWO CHANNELS WITH THE ORIGINAL PRIORITIES' : 'EVERY SOUND PLAYS (NOT ORIGINAL)') }),
    back,
  ], place('AUDIO', { top: 120, body: () => [api.audioState()] }));

  make('game', [
    pick('restart', 'MODE', 'restart', [[0, 'ARCADE'], [1, 'PRACTICE']],
      { help: () => (s.restart ? 'START ON ANY ODD LEVEL, COUNTERS SHOWN, OWN SCORE TABLE' : 'THE ORIGINAL GAME (DEFAULT)') }),
    pick('fuse', 'FUSEBALL SCORES', 'showFuseScores', [[true, 'SHOW'], [false, 'HIDE']]),
    pick('progression', 'ARCADE PROGRESS', 'progression', [['saved', 'REMEMBER'], ['session', 'SESSION ONLY']],
      { help: () => (s.progression === 'saved' ? 'START UP TO THE HIGHEST LEVEL COMPLETED (DEFAULT)' : 'ORIGINAL RULE - LAST GAME ONLY, FORGOTTEN ON CLOSING') }),
    { id: 'suspended', label: 'SUSPENDED RUNS', act: () => api.open('suspended') },
    { id: 'stats', label: 'STATISTICS', act: () => api.open('stats') },
    { id: 'resetProgress', label: 'RESET ARCADE PROGRESS', help: 'SCORES, SAVED GAMES AND STATISTICS STAY',
      act: () => api.confirm('Forget the Arcade progress (highest level completed)? Scores, saved games and statistics stay.', 'YES, RESET', () => api.resetProgress()) },
    back,
  ], place('GAME'));

  make('stats', [
    { id: 'resetStats', label: 'RESET STATISTICS', act: () => api.confirm('Reset the statistics? Progress, scores and saved games stay.', 'YES, RESET', () => api.resetStats()) },
    back,
  ], place('STATISTICS', { top: 110, labelX: 200, body: () => api.statsLines() }));

  // Suspended runs: one Resume and one Discard per stored run, each acting on the exact text shown.
  const suspended = make('suspended', [back], place('SUSPENDED RUNS', { top: 110, body: () => {
    const list = api.suspended();
    return [...(list.length ? list.map((r) => r.summary) : ['NONE']), 'SUSPEND RUN (PAUSE MENU) KEEPS THE WHOLE GAME, ONE PER MODE, TO CONTINUE ONCE. SAVE GAME KEEPS ONLY LEVEL, SCORE AND SHIPS.'];
  } }));
  suspended.refresh = () => {
    const rows = [];
    for (const r of api.suspended()) {
      rows.push({ id: 'resume-' + r.mode, label: `RESUME ${r.label} RUN`, help: r.summary,
        disabled: () => (api.review ? 'Review starts never resume a counted run' : r.resumable ? '' : r.problem || 'It cannot be resumed'),
        act: () => api.resumeSuspended(r.mode, r.text) });
      rows.push({ id: 'discard-' + r.mode, label: `DISCARD ${r.label} RUN`, help: r.summary,
        disabled: () => (api.review ? 'Review starts never change a counted run' : ''),
        act: () => api.confirm(`Discard the suspended ${r.label.toLowerCase()} run? It cannot be brought back.`, 'YES, DISCARD', () => api.discardSuspended(r.mode, r.text)) });
    }
    suspended.setRows([...rows, back]);
  };

  make('accessibility', [
    pick('reduceMotion', 'REDUCE MOTION', 'reduceMotion', [['auto', 'AUTO'], ['on', 'ON']], { visual: true,
      help: () => (s.reduceMotion === 'auto' ? 'AS THE SYSTEM ASKS (DEFAULT)' : 'NO DECORATIVE MOTION, TRAILS OR ADDED FLASHES') }),
    pick('reduceFlashing', 'REDUCE FLASHING', 'reduceFlashing', [['auto', 'AUTO'], ['strict', 'NO FLASHES'], ['on', 'GENTLE'], ['off', 'OFF']], { visual: true,
      help: () => ({ auto: 'NO FULL-SCREEN FLASHES WHEN REDUCED MOTION IS ON', strict: 'NO FULL-SCREEN FLASHES. NEVER HIDES ANYTHING', on: 'FLASHES FADE IN AND OUT', off: 'FLASHES AS IN THE ORIGINAL' })[s.reduceFlashing]
        + '. NOT A GUARANTEE FOR PHOTOSENSITIVE PLAYERS' }),
    pick('hudInfo', 'INFO LINE', 'hudInfo', OFF_ON, { help: 'ENEMIES LEFT AND SUPERZAPPER STATE BELOW THE SCREEN' }),
    pick('autoResume', 'AUTO RESUME', 'autoResume', OFF_ON, { help: 'RESUME ONE SECOND AFTER THE WINDOW COMES BACK. A PAUSE BY HAND STILL NEEDS RESUME' }),
    pick('autofireA', 'AUTOFIRE', 'autofire', [['off', 'OFF'], ['toggle', 'TOGGLE'], ['always', 'ALWAYS']], { help: 'ALSO UNDER CONTROLS. RUNS WITH AUTOFIRE ARE MARKED ASSISTED' }),
    back,
  ], place('ACCESSIBILITY'));

  return menus;
}
