// SPDX-License-Identifier: GPL-2.0-only
// M6B vector settings menus (owner direction 2026-12-20): the HTML options window is replaced by
// categorized vector menus (Display, Controls, Audio, Game, Accessibility, Back). These checks need no
// browser: every player-facing setting is reachable and changes the settings record through the page,
// nothing development-only or retired is offered, and every menu fits the 640 x 480 frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSettingsMenus, SETTINGS_CATEGORIES, menuKeyName, MOUSE_MODE_CHOICES } from '../src/app/settingsmenus.mjs';
import { PauseMenu, vectorText, wrapText, HELP_Y, HINT_Y } from '../src/shell/pausemenu.mjs';
import { defaultSettings, checkSettings, SETTINGS_VERSION } from '../src/shell/records.mjs';
import { ACTIONS, PAD_ACTIONS } from '../src/app/bindings.mjs';
import { CHARACTERS_14 } from '../src/render/segments.mjs';

function harness(over = {}) {
  const settings = defaultSettings();
  const log = { applied: 0, opened: [], confirms: [], said: [], captures: [], presets: [], acts: [] };
  const api = {
    settings, apply: () => { log.applied++; }, open: (n) => log.opened.push(n), back: () => log.acts.push('back'),
    confirm: (q, yes, action) => log.confirms.push({ q, yes, action }), say: (t) => log.said.push(t),
    startCapture: (a, slot) => log.captures.push([a, slot]), applyPreset: (n) => log.presets.push(n),
    restoreControls: () => log.acts.push('restoreControls'), originalLook: () => log.acts.push('originalLook'), displayDefaults: () => log.acts.push('displayDefaults'),
    controlsNote: () => '', padStatus: () => 'No gamepad found.', audioState: () => 'Sound on.', storageNote: () => '',
    hasOriginals: true, review: false, suspended: () => [], resumeSuspended: (m, t) => log.acts.push(['resume', m, t]), discardSuspended: (m, t) => log.acts.push(['discard', m, t]),
    statsLines: () => ['Games played - 0 Arcade, 0 Practice.'], resetProgress: () => log.acts.push('resetProgress'), resetStats: () => log.acts.push('resetStats'),
    ...over,
  };
  return { settings, api, log, menus: buildSettingsMenus(api) };
}
const ids = (m) => m.rows.map((r) => r.id);

test('settings: the five categories and Back, in the owner\'s order, each opening its menu', () => {
  const { menus, log } = harness();
  assert.deepEqual(SETTINGS_CATEGORIES.map(([, l]) => l), ['DISPLAY', 'CONTROLS', 'AUDIO', 'GAME', 'ACCESSIBILITY']);
  assert.deepEqual(menus.settings.rows.map((r) => r.label), ['DISPLAY', 'CONTROLS', 'AUDIO', 'GAME', 'ACCESSIBILITY', 'BACK']);
  for (let i = 0; i < 5; i++) { menus.settings.index = i; menus.settings.activate(); }
  assert.deepEqual(log.opened, ['display', 'controls', 'audio', 'game', 'accessibility']);
  for (const name of ['display', 'controls', 'audio', 'game', 'accessibility', 'keys', 'mouse', 'gamepad', 'suspended', 'stats']) {
    assert.ok(menus[name], name + ' exists');
    assert.equal(menus[name].rows.at(-1).id, 'back', name + ' ends with Back');
  }
});

test('settings: every player-facing setting of the old options window is reachable; development-only and retired choices are not', () => {
  const { menus } = harness();
  const all = Object.values(menus).flatMap((m) => m.rows.map((r) => r.id));
  // Each setting key → the row that changes it.
  const reach = {
    appearance: 'appearance', reduxBackground: 'reduxBackground', background: 'background', decorFallback: 'decorFallback',
    controlPreset: 'preset', reverseKeys: 'steering', autofire: 'autofire', mouseMode: 'mouseMode', sensitivity: 'sensitivity', wheel: 'wheel', reverseWheel: 'reverseWheel',
    'mouseButtons.0': 'button0', 'mouseButtons.1': 'button1', 'mouseButtons.2': 'button2', 'pad.enabled': 'padEnabled', 'pad.deadZone': 'deadZone',
    'pad.fire': 'pad-fire', 'pad.zap': 'pad-zap', 'pad.pause': 'pad-pause', masterVolume: 'masterVolume', sfxVolume: 'sfxVolume', muted: 'muted', loudSounds: 'loudSounds',
    soundSet: 'soundSet', audioMixing: 'audioMixing', restart: 'restart', showFuseScores: 'fuse', progression: 'progression',
    reduceMotion: 'reduceMotion', reduceFlashing: 'reduceFlashing', hudInfo: 'hudInfo', autoResume: 'autoResume',
  };
  for (const [k, id] of Object.entries(reach)) assert.ok(all.includes(id), k + ' has a row (' + id + ')');
  for (const a of ACTIONS) assert.ok(all.includes('key-' + a), 'key binding for ' + a);
  // The gameplay renderer is not a Settings row (PMO): the rebindable toggle key and the pause menu's
  // Look choose it, and Original look / Restore defaults still set it.
  assert.ok(!all.includes('renderer') && !/GAMEPLAY/.test(menus.display.rows.map((r) => r.label).join(' ')), 'no gameplay Classic/Redux selector in Settings');
  assert.ok(all.includes('key-toggleRenderer'), 'the renderer toggle key can still be changed');
  for (const id of ['suspended', 'stats', 'resetProgress', 'resetStats', 'original', 'defaults', 'restore']) assert.ok(all.includes(id), id);
  const labels = Object.values(menus).flatMap((m) => m.rows.map((r) => r.label)).join(' ');
  assert.ok(!/TITLE|SOUND CHECK|TREATMENT|GLOW|PARTICLE|TRAIL|LAB|DEBUG/.test(labels), 'no title treatments, sound check or developer controls: ' + labels);
});

test('settings: every value row walks all its values through the page, both ways, and the record stays valid', () => {
  const { menus, settings, log } = harness();
  for (const [name, m] of Object.entries(menus)) {
    m.rows.forEach((row, i) => {
      if (!row.values || row.id === 'preset') return;
      m.index = i;
      const n = row.values.length, seen = new Set();
      for (let k = 0; k < n; k++) { const before = log.applied; assert.ok(m.change(1), `${name}.${row.id} changes`); assert.ok(log.applied > before, `${name}.${row.id} applies`); seen.add(JSON.stringify(row.get())); }
      assert.equal(seen.size, n, `${name}.${row.id}: right reaches all ${n} values (${[...seen]})`);
      for (let k = 0; k < n; k++) m.change(-1);
      assert.ok(m.describe().startsWith(row.label), 'described for screen readers');
    });
  }
  const { settings: checked, problems } = checkSettings(JSON.parse(JSON.stringify(settings)));
  assert.deepEqual(problems, [], 'every value the menus can set is a valid stored setting');
  assert.equal(checked.pad.buttons.fire !== checked.pad.buttons.zap && checked.pad.buttons.zap !== checked.pad.buttons.pause && checked.pad.buttons.fire !== checked.pad.buttons.pause, true);
  assert.equal(SETTINGS_VERSION, 7, 'save compatibility: the settings record format is unchanged (v7)');
});

test('settings: display changes are remembered as chosen (explicit); presets and resets go through the page', () => {
  const { menus, settings, log } = harness();
  const d = menus.display;
  d.index = ids(d).indexOf('appearance'); d.change(1);
  assert.equal(settings.appearance, 'B');
  assert.equal(settings.renderer, 'classic', 'choosing an appearance in Settings does not switch the gameplay renderer (the menus show it)');
  assert.ok(settings.explicit.includes('appearance'));
  assert.deepEqual(ids(d), ['appearance', 'reduxBackground', 'background', 'decorFallback', 'original', 'defaults', 'back'], 'Display: no gameplay selector');
  assert.match(d.helpOf(d.rows[0]), /^MENUS ALWAYS USE IT\. R OR PAUSE MENU LOOK SWITCHES GAMEPLAY$/);
  settings.keys.toggleRenderer = [];
  assert.match(d.helpOf(d.rows[0]), /^MENUS ALWAYS USE IT\. PAUSE MENU LOOK SWITCHES GAMEPLAY$/, 'with no toggle key the help names only Look');
  settings.keys.toggleRenderer = ['KeyR'];
  d.index = ids(d).indexOf('original'); d.activate();
  d.index = ids(d).indexOf('defaults'); d.activate();
  const c = menus.controls;
  c.index = ids(c).indexOf('restore'); c.activate();
  assert.deepEqual(log.acts, ['originalLook', 'displayDefaults', 'restoreControls']);
  // Key set: Custom appears only while the keys are custom.
  c.index = ids(c).indexOf('preset');
  assert.deepEqual(c.row.values.map(([k]) => k), ['modern', 'original']);
  c.change(1); assert.deepEqual(log.presets, ['original']);
  settings.controlPreset = 'custom';
  assert.deepEqual(c.row.values.map(([k]) => k), ['modern', 'original', 'custom']);
  assert.equal(c.valueOf(c.row), 'CUSTOM');
});

test('settings: Keys menu: two slots per action, left / right choose, Enter waits for a key in that slot', () => {
  const { menus, settings, log } = harness();
  const k = menus.keys;
  assert.deepEqual(ids(k), [...ACTIONS.map((a) => 'key-' + a), 'back']);
  k.index = ids(k).indexOf('key-fire');
  assert.deepEqual(k.row.slots(), ['SPACE', '-']);
  k.activate(); assert.deepEqual(log.captures.at(-1), ['fire', 0]);
  assert.ok(k.change(1)); assert.equal(k.slot, 1);
  assert.equal(k.change(1), false, 'already on key 2');
  k.activate(); assert.deepEqual(log.captures.at(-1), ['fire', 1]);
  assert.match(k.describe(), /^FIRE: key 2, -\. Other key: SPACE/);
  k.capture = { index: k.index, slot: 1 };
  assert.ok(k.layout().texts.some((t) => t.text === 'PRESS A KEY' && t.role === 'message'), 'the slot shows it is waiting');
  k.capture = null;
  const { rows } = k.layout(), r = rows.find((x) => x.index === k.index);
  assert.deepEqual(k.hit((r.slots[1][0] + r.slots[1][1]) / 2, (r.y0 + r.y1) / 2), { index: k.index, part: 'slot1' });
  assert.deepEqual(k.hit((r.slots[0][0] + r.slots[0][1]) / 2, (r.y0 + r.y1) / 2), { index: k.index, part: 'slot0' });
  // Steering help follows the keyboard direction setting.
  k.index = ids(k).indexOf('key-right');
  assert.match(k.helpOf(k.row), /COUNTER-CLOCKWISE/); settings.reverseKeys = false; assert.match(k.helpOf(k.row), /^TURNS CLOCKWISE/);
  assert.equal(menuKeyName('ArrowLeft'), 'LEFT ARROW'); assert.equal(menuKeyName('KeyZ'), 'Z'); assert.equal(menuKeyName('Quote'), 'QUOTE'); assert.equal(menuKeyName(undefined), '-');
});

test('settings: gamepad buttons stay one per action: choosing a taken button swaps the two', () => {
  const { menus, settings, log } = harness();
  const g = menus.gamepad;
  g.index = ids(g).indexOf('pad-fire');
  assert.deepEqual(settings.pad.buttons, { fire: 0, zap: 2, pause: 9 });
  g.change(1); assert.deepEqual(settings.pad.buttons, { fire: 1, zap: 2, pause: 9 });
  g.change(1); assert.deepEqual(settings.pad.buttons, { fire: 2, zap: 1, pause: 9 }, 'X was the superzapper: it moves to B');
  assert.match(log.said.at(-1), /SUPERZAPPER moved to B \/ CIRCLE/);
  for (let i = 0; i < 30; i++) { g.change(1); assert.equal(new Set(PAD_ACTIONS.map((a) => settings.pad.buttons[a])).size, 3); }
  assert.deepEqual(g.bodyLines, ['NO GAMEPAD FOUND']);
});

test('settings: Game: resets and discards ask first; suspended runs list Resume and Discard for each stored run', () => {
  const runs = [{ mode: 'arcade', label: 'ARCADE', text: '{"a":1}', summary: 'Arcade, level 5, score 1200, ships 2', resumable: true, problem: '' },
    { mode: 'practice', label: 'PRACTICE', text: 'x', summary: 'Practice - The suspended run is unreadable.', resumable: false, problem: 'The suspended run is unreadable.' }];
  const { menus, log } = harness({ suspended: () => runs });
  const g = menus.game;
  g.index = ids(g).indexOf('resetProgress'); g.activate();
  assert.equal(log.confirms.length, 1); assert.equal(log.confirms[0].yes, 'YES, RESET'); assert.deepEqual(log.acts, [], 'nothing reset before Yes');
  log.confirms[0].action(); assert.deepEqual(log.acts, ['resetProgress']);
  const st = menus.stats;
  assert.deepEqual(st.bodyLines, ['GAMES PLAYED - 0 ARCADE, 0 PRACTICE']);
  st.index = 0; st.activate(); log.confirms[1].action(); assert.deepEqual(log.acts, ['resetProgress', 'resetStats']);
  const s = menus.suspended;
  s.refresh();
  assert.deepEqual(ids(s), ['resume-arcade', 'discard-arcade', 'resume-practice', 'discard-practice', 'back']);
  s.index = 0; s.activate(); assert.deepEqual(log.acts.at(-1), ['resume', 'arcade', '{"a":1}'], 'Resume acts on the exact text shown');
  s.index = 2; assert.equal(s.activate(), false); assert.match(s.message, /unreadable/, 'an unreadable run cannot be resumed, and says why');
  s.index = 3; s.activate(); assert.match(log.confirms.at(-1).q, /Discard the suspended practice run/);
  log.confirms.at(-1).action(); assert.deepEqual(log.acts.at(-1), ['discard', 'practice', 'x']);
  assert.ok(s.bodyLines.some((l) => /ARCADE, LEVEL 5/.test(l)));
  const review = harness({ suspended: () => runs, review: true }).menus.suspended;
  review.refresh();
  for (const r of review.rows.slice(0, 4)) assert.ok(r.disabled(), 'review starts never resume or discard');
});

test('settings: without the original sounds the sound set row says why it cannot change', () => {
  const { menus, settings } = harness({ hasOriginals: false });
  const a = menus.audio;
  a.index = ids(a).indexOf('soundSet');
  const was = settings.soundSet;
  assert.equal(a.change(1), false); assert.equal(settings.soundSet, was); assert.match(a.message, /not in this build/);
});

test('vector menus: every menu, at its fullest, fits the 640 x 480 frame, rows clear of the help and hint lines', () => {
  const runs = [0, 1].map((i) => ({ mode: i ? 'practice' : 'arcade', label: i ? 'PRACTICE' : 'ARCADE', text: 't', summary: 'Practice, level 95, score 9999999, ships 8, suspended 2026-12-20 21.39', resumable: true }));
  const { menus } = harness({ suspended: () => runs, controlsNote: () => 'Not bound - FIRE, SUPERZAPPER', storageNote: () => 'This browser is not keeping data for this page (storage is blocked or unavailable): settings, scores, progress and saved games last only until it closes.',
    statsLines: () => ['Arcade - highest level completed 95, starts up to level 97.', 'Games played - 9999 Arcade, 9999 Practice.', 'Levels cleared 99999. Highest level reached 99 Arcade, 99 Practice.', 'About 9999 min played, 999 games with autofire.', 'Review starts and demos are never counted.'],
    padStatus: () => 'Gamepad - Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13) (not the standard layout - buttons may differ).' });
  menus.suspended.refresh();
  for (const [name, m] of Object.entries(menus)) {
    for (let i = 0; i < m.rows.length; i++) {
      m.index = i; m.message = 'A status message long enough to wrap onto a second line of the small lettering at the foot of the menu';
      const { texts, rows } = m.layout();
      for (const [role, l] of Object.entries(m.lines())) for (let j = 0; j < l.length; j += 2) assert.ok(l[j] >= 0 && l[j] <= 640 && l[j + 1] >= 0 && l[j + 1] <= 480, `${name}: ${role} inside the frame`);
      const lastRow = Math.max(...rows.map((r) => r.y1));
      const foot = texts.filter((t) => t.role === 'help' || t.role === 'hint' || t.role === 'message').map((t) => t.y - 12);
      assert.ok(foot.every((y) => y >= lastRow - 2), `${name}: help, hint and message lines sit below the rows (${lastRow}, ${foot})`);
      const right = m.rows.some((r) => r.slots) ? m.slotX[0] - 24 : m.rows.some((r) => r.values) ? m.valueX : 636;
      for (const t of texts) if (t.x === m.labelX && t.role !== 'arrow') assert.ok(t.x + t.text.length * 12 <= right + 2, `${name}: label "${t.text}" clear of the values (${t.x + t.text.length * 12} > ${right})`);
      const body = texts.filter((t) => t.role === 'body'), title = texts.find((t) => t.role === 'title');
      if (body.length && rows.length) assert.ok(Math.max(...body.map((t) => t.y)) < rows[0].y0 + 8, `${name}: body above the rows`);
      if (title) assert.ok(title.y > 16, `${name}: title inside the frame`);
    }
  }
});

test('vector menus: a long menu scrolls; marks show more rows; the selection stays in view and hits where it is drawn', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ id: 'r' + i, label: 'ROW ' + i, act() {} }));
  const m = new PauseMenu(rows, { title: 'LONG', top: 100, visible: 8 });
  assert.deepEqual(m.shown, [0, 8]);
  for (let i = 0; i < 12; i++) m.move(1);
  assert.deepEqual([m.index, m.shown], [12, [5, 13]], 'the window follows the selection');
  const lay = m.layout();
  assert.equal(lay.rows.length, 8);
  assert.ok(lay.texts.some((t) => t.text === '^') && lay.texts.some((t) => t.text === 'V'), 'marks above and below');
  const r = lay.rows.find((x) => x.index === 7);
  assert.deepEqual(m.hit(200, (r.y0 + r.y1) / 2), { index: 7, part: 'row' });
  m.move(-13); assert.deepEqual([m.index, m.shown], [19, [12, 20]], 'up from the top wraps to the last row, in view');
  m.setRows(rows.slice(0, 4)); assert.deepEqual([m.index, m.shown], [0, [0, 4]], 'fewer rows: no scrolling');
  const empty = new PauseMenu([], { title: 'PLEASE WAIT', body: ['Checking the run... 40 pct'] });
  assert.equal(empty.move(1), null); assert.equal(empty.activate(), false); assert.equal(empty.change(1), false);
  assert.equal(empty.announce(), 'PLEASE WAIT. CHECKING THE RUN... 40 PCT');
});

test('vector lettering: menus only use characters the 14-segment font draws', () => {
  const drawable = new Set([...Object.keys(CHARACTERS_14), ' ']);
  for (const s of ['Arcade, level 5, score 1200: suspended 2026-12-20 21:39', 'Sound on (volume 70%).', 'Don\'t – “quoted” … ok!', 'Redux · Spectral', 'ARROWS ← → ↑ ↓']) {
    for (const ch of vectorText(s)) assert.ok(drawable.has(ch), JSON.stringify(ch) + ' from ' + s);
  }
  assert.equal(vectorText('21:39'), '21.39');
  assert.deepEqual(wrapText('one two three four five', 9), ['ONE TWO', 'THREE', 'FOUR FIVE']);
  assert.ok(HELP_Y < HINT_Y && HINT_Y <= 472);
  for (const [, t] of MOUSE_MODE_CHOICES) assert.ok(t.length <= 20);
});
