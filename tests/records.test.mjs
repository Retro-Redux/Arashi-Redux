import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultRecords, checkRecords, checkSettings, defaultSettings, controlDefaults } from '../src/shell/records.mjs';
import { Storage, MemoryStore, SETTINGS_KEY, PREVIOUS_SETTINGS_KEYS, LEGACY_SETTINGS_KEY, RECORDS_KEY } from '../src/app/storage.mjs';
const [V6_KEY, V5_KEY, V4_KEY, V3_KEY, V2_KEY] = PREVIOUS_SETTINGS_KEYS;
import { data } from './helpers.mjs';

test('defaults are the shipped tables and saved games', () => {
  const d = defaultRecords(data);
  assert.equal(d.scores.arcade.length, 51);
  assert.deepEqual(d.scores.arcade[1], { score: 30000, name: '------' });
  assert.deepEqual(d.saved.practice, data.savedGames.practice);
});

test('records: valid ones pass; each bad part falls back on its own and is reported', () => {
  const good = defaultRecords(data);
  assert.deepEqual(checkRecords(good, data), { records: good, problems: [] });
  const bad = JSON.parse(JSON.stringify(good));
  bad.scores.arcade[3].score = -5;
  bad.saved.practice.restart = 0;
  const r = checkRecords(bad, data);
  assert.deepEqual(r.records.scores.arcade, good.scores.arcade);
  assert.deepEqual(r.records.scores.practice, good.scores.practice);
  assert.deepEqual(r.records.saved.practice, data.savedGames.practice);
  assert.deepEqual(r.problems, ['scores.arcade: invalid, defaults used', 'saved.practice: invalid, default used']);
  for (const junk of [null, undefined, 42, 'x', { version: 99 }, { version: 1, scores: [] }]) {
    const c = checkRecords(junk, data);
    assert.deepEqual(c.records.scores, good.scores, JSON.stringify(junk));
  }
  const short = JSON.parse(JSON.stringify(good));
  short.scores.arcade[4].name = 'AB';
  assert.equal(checkRecords(short, data).records.scores.arcade[4].name, 'AB    ', 'short names are padded');
});

const AUDIO_DEFAULTS = { masterVolume: 70, sfxVolume: 100, muted: false, loudSounds: true, audioMixing: 'classic', soundSet: 'original' };
const VISUAL_DEFAULTS = { renderer: 'classic', appearance: 'A', reduxBackground: 'black', background: 'dynamic', reduceMotion: 'auto', reduceFlashing: 'auto', decorFallback: 'auto', titleTreatment: 'outline', explicit: [] };
const CONTROLS = controlDefaults();
// Settings v7 (M6B) corrects the old steering default once: keys and gamepad follow the screen, and
// the mouse's original "right turns clockwise" becomes "left turns clockwise". Other mouse modes stay.
const DIRS = { mouseMode: 'left-clockwise', reverseKeys: true };

test('settings: versions 1 to 6 migrate to 7 (display defaults, control defaults, corrected steering; old reverse box sets the wheel); unknown values fall back', () => {
  const v1 = { mouseMode: 'left-clockwise', sensitivity: 7, reverseKeys: true };
  const m = checkSettings(v1);
  assert.equal(m.migrated, true);
  assert.deepEqual(m.settings, { version: 7, mouseMode: 'left-clockwise', sensitivity: 7, reverseKeys: true, restart: 0, showFuseScores: true, ...AUDIO_DEFAULTS, ...VISUAL_DEFAULTS, ...CONTROLS, reverseWheel: true });
  const v2 = { version: 2, mouseMode: 'directional', sensitivity: 4, reverseKeys: false, restart: 1, showFuseScores: false };
  const m2 = checkSettings(v2);
  assert.deepEqual(m2.settings, { ...v2, version: 7, reverseKeys: true, ...AUDIO_DEFAULTS, ...VISUAL_DEFAULTS, ...CONTROLS }, 'directional mouse kept; keys follow the screen');
  assert.deepEqual(m2.problems, []);
  const v3 = { version: 3, mouseMode: 'up-clockwise', sensitivity: 2, reverseKeys: false, restart: 1, showFuseScores: false, masterVolume: 35, sfxVolume: 0, muted: true, loudSounds: false, audioMixing: 'layered', soundSet: 'authored' };
  assert.deepEqual(checkSettings(v3).settings, { ...v3, version: 7, reverseKeys: true, ...VISUAL_DEFAULTS, ...CONTROLS }, 'sound settings kept, display and control defaults added');
  const v5 = { ...v3, version: 5, look: 'classic', background: 'black', glow: 40, thickness: 125, particles: 40, trails: 0, reduceFlashing: 'auto', titleTreatment: 'outline', explicit: ['background'], reverseKeys: true };
  assert.deepEqual(checkSettings(v5).settings, { ...v3, version: 7, reverseKeys: true, ...VISUAL_DEFAULTS, background: 'black', explicit: ['background'], ...CONTROLS, reverseWheel: true }, 'v5: display choices kept, controls added');
  // v6 (M4A/M5): the toggle key is added on R; the original rotary default is corrected; a chosen M3C
  // Redux look becomes the Redux renderer; its sliders go.
  const v6 = { ...defaultSettings(), version: 6, mouseMode: 'right-clockwise', reverseKeys: false, look: 'redux', glow: 90, thickness: 200, explicit: ['look', 'glow', 'thickness', 'titleTreatment'], titleTreatment: 'classic' };
  v6.keys = { ...CONTROLS.keys }; delete v6.keys.toggleRenderer;
  for (const k of ['renderer', 'appearance', 'reduxBackground', 'reduceMotion', 'decorFallback']) delete v6[k];
  const m6 = checkSettings(v6);
  assert.equal(m6.migrated, true);
  assert.deepEqual(m6.problems, []);
  assert.deepEqual([m6.settings.mouseMode, m6.settings.reverseKeys, m6.settings.keys.toggleRenderer], ['left-clockwise', true, ['KeyR']]);
  assert.deepEqual([m6.settings.renderer, m6.settings.appearance, m6.settings.titleTreatment, m6.settings.explicit], ['redux', 'A', 'classic', ['titleTreatment', 'renderer']]);
  assert.equal(m6.settings.controlPreset, 'modern', 'the preset still matches');
  for (const k of ['look', 'glow', 'thickness', 'particles', 'trails']) assert.ok(!(k in m6.settings), k + ' retired');
  const custom = { ...v6, controlPreset: 'custom', mouseMode: 'directional', keys: { ...v6.keys, fire: ['KeyR'] } };
  const c6 = checkSettings(custom).settings;
  assert.deepEqual([c6.keys.fire, c6.keys.toggleRenderer, c6.mouseMode], [['KeyR'], [], 'directional'], 'R already used: the toggle is left unbound, never taken');
  const bad = checkSettings({ version: 7, mouseMode: 'sideways', sensitivity: 5, restart: 3, showFuseScores: 'yes', masterVolume: 101, sfxVolume: 2.5, muted: 'no', loudSounds: 1, audioMixing: 'stereo', soundSet: 'mp3',
    renderer: 'neon', appearance: 'D', reduxBackground: 'depth', background: 'stars', reduceMotion: 'maybe', reduceFlashing: 'sometimes', decorFallback: 'never', titleTreatment: 'comic',
    explicit: ['renderer', 'appearance', 'reduxBackground', 'background', 'reduceMotion', 'reduceFlashing', 'decorFallback', 'titleTreatment', 'nonsense', 'look', 'renderer'],
    controlPreset: 'qwerty', keys: { right: ['Escape'], left: [], fire: [], zap: [], pause: [], toggleRenderer: [] }, mouseButtons: { 0: 'jump', 1: 'fire', 2: 'zap' },
    pad: { enabled: true, deadZone: 2, buttons: { fire: 0, zap: 0, pause: 9 } }, wheel: 'yes', reverseWheel: 0, autoResume: null, hudInfo: 1, autofire: 'turbo', progression: 'forever' });
  assert.deepEqual(bad.settings, defaultSettings());
  assert.equal(bad.problems.length, 28);
  assert.deepEqual(checkSettings({ version: 9 }).settings, defaultSettings());
  assert.deepEqual(defaultSettings(), { version: 7, ...DIRS, sensitivity: 4, restart: 0, showFuseScores: true, ...AUDIO_DEFAULTS, ...VISUAL_DEFAULTS, ...CONTROLS });
  assert.deepEqual([CONTROLS.controlPreset, CONTROLS.autofire, CONTROLS.progression, CONTROLS.autoResume, CONTROLS.hudInfo, CONTROLS.wheel], ['modern', 'off', 'saved', false, false, true]);
  assert.deepEqual(checkSettings(defaultSettings()), { settings: defaultSettings(), problems: [], migrated: false }, 'v7 loads as stored');
});

test('settings: display choices the player made are kept; everything else follows the current defaults', () => {
  // M3C review candidate (v4) saved every value: only values differing from its defaults count as chosen.
  const v4 = { version: 4, mouseMode: 'right-clockwise', sensitivity: 4, reverseKeys: false, restart: 0, showFuseScores: true, ...AUDIO_DEFAULTS,
    look: 'redux', background: 'black', glow: 50, thickness: 200, particles: 40, trails: 0, reduceFlashing: 'on', titleTreatment: 'classic' };
  const m = checkSettings(v4).settings;
  assert.deepEqual(m.explicit, ['reduceFlashing', 'renderer'], 'chosen: the Redux look (now the renderer) and reduced flashing; the line slider is retired');
  assert.deepEqual([m.renderer, m.reduceFlashing], ['redux', 'on'], 'chosen values kept');
  assert.deepEqual([m.background, m.titleTreatment], ['dynamic', 'outline'], 'values equal to the old defaults take the new defaults');
  // v7: a stored value that was not chosen is replaced by the current default.
  const v7 = { ...defaultSettings(), background: 'black', titleTreatment: 'classic', appearance: 'C', explicit: ['background', 'titleTreatment'] };
  const k = checkSettings(v7).settings;
  assert.deepEqual([k.background, k.titleTreatment, k.appearance], ['black', 'classic', 'A']);
  assert.deepEqual(k.explicit, ['background', 'titleTreatment']);
  assert.deepEqual(checkSettings(k).settings, k, 'stable once loaded');
  const chosen = { ...defaultSettings(), renderer: 'redux', appearance: 'B', reduxBackground: 'nebula', reduceMotion: 'on', decorFallback: 'off', explicit: ['renderer', 'appearance', 'reduxBackground', 'reduceMotion', 'decorFallback'] };
  assert.deepEqual(checkSettings(chosen).settings, chosen, 'every M6B display choice is kept');
});

test('storage: round trip, legacy key migrated and removed, corrupt text kept aside', () => {
  const store = new MemoryStore(), s = new Storage(store, data);
  store.setItem(LEGACY_SETTINGS_KEY, JSON.stringify({ mouseMode: 'directional', sensitivity: 3, reverseKeys: false }));
  const settings = s.loadSettings();
  assert.equal(settings.mouseMode, 'directional');
  assert.equal(store.getItem(LEGACY_SETTINGS_KEY), null);
  assert.equal(JSON.parse(store.getItem(SETTINGS_KEY)).version, 7);
  const rec = s.loadRecords();
  rec.scores.arcade[1] = { score: 99999, name: 'ABCDE ' };
  assert.ok(s.saveRecords(rec));
  assert.deepEqual(new Storage(store, data).loadRecords().scores.arcade[1], { score: 99999, name: 'ABCDE ' });
  store.setItem(RECORDS_KEY, '{not json');
  const t = new Storage(store, data), again = t.loadRecords();
  assert.deepEqual(again, defaultRecords(data));
  assert.equal(store.getItem(RECORDS_KEY + '.corrupt'), '{not json');
  assert.ok(t.problems.some((p) => /unreadable/.test(p)));
});

test('storage: v6, v5, v4, v3 and v2 settings carry over to v7, newest first, and stay for older builds', () => {
  assert.deepEqual([SETTINGS_KEY, ...PREVIOUS_SETTINGS_KEYS], ['arashi-redux.settings.v7', 'arashi-redux.settings.v6', 'arashi-redux.settings.v5', 'arashi-redux.settings.v4', 'arashi-redux.settings.v3', 'arashi-redux.settings.v2']);
  const store = new MemoryStore();
  const v2 = { version: 2, mouseMode: 'up-clockwise', sensitivity: 2, reverseKeys: true, restart: 1, showFuseScores: false };
  store.setItem(V2_KEY, JSON.stringify(v2));
  const settings = new Storage(store, data).loadSettings();
  assert.deepEqual(settings, { ...v2, version: 7, ...AUDIO_DEFAULTS, ...VISUAL_DEFAULTS, ...CONTROLS, reverseWheel: true });
  assert.deepEqual(JSON.parse(store.getItem(SETTINGS_KEY)), settings);
  assert.deepEqual(JSON.parse(store.getItem(V2_KEY)), v2, 'left untouched');
  const fresh = new MemoryStore();
  const v3 = { ...v2, version: 3, ...AUDIO_DEFAULTS, masterVolume: 20 };
  const v4 = { ...v3, version: 4, look: 'redux', background: 'black', glow: 50, thickness: 150, particles: 40, trails: 0, reduceFlashing: 'auto', titleTreatment: 'classic' };
  fresh.setItem(V4_KEY, JSON.stringify(v4));
  fresh.setItem(V3_KEY, JSON.stringify(v3));
  const loaded = new Storage(fresh, data).loadSettings();
  assert.deepEqual([loaded.masterVolume, loaded.renderer, loaded.background], [20, 'redux', 'dynamic'], 'the v4 record is used: its choice kept, its defaults renewed');
  assert.deepEqual(JSON.parse(fresh.getItem(V4_KEY)), v4, 'the candidate build keeps its own v4 record');
  assert.deepEqual(JSON.parse(fresh.getItem(V3_KEY)), v3, 'the preview build keeps its own v3 record');
  fresh.setItem(SETTINGS_KEY, '{broken');
  const s = new Storage(fresh, data);
  assert.equal(s.loadSettings().renderer, 'redux', 'unreadable v7: falls back to the v4 record');
  assert.equal(fresh.getItem(SETTINGS_KEY + '.corrupt'), '{broken');
  // The M5 build's own v6 record is read first and left in place for it.
  const m5 = new MemoryStore(), v6 = { ...v4, ...CONTROLS, version: 6, explicit: ['look'], sensitivity: 7 };
  delete v6.keys; v6.keys = { ...CONTROLS.keys }; delete v6.keys.toggleRenderer;
  m5.setItem(V6_KEY, JSON.stringify(v6)); m5.setItem(V5_KEY, JSON.stringify({ ...v4, version: 5, explicit: [], sensitivity: 3 }));
  const from6 = new Storage(m5, data).loadSettings();
  assert.deepEqual([from6.sensitivity, from6.renderer, from6.keys.toggleRenderer], [7, 'redux', ['KeyR']]);
  assert.deepEqual(JSON.parse(m5.getItem(V6_KEY)), v6, 'the M5 build keeps its own v6 record');
});

test('storage: a store that refuses writes does not break anything', () => {
  const store = { getItem: () => null, setItem: () => { throw Error('quota'); }, removeItem: () => {} };
  const s = new Storage(store, data);
  assert.deepEqual(s.loadSettings(), defaultSettings());
  assert.equal(s.saveRecords(s.loadRecords()), false);
});
