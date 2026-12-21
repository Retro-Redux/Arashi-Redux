// SPDX-License-Identifier: GPL-2.0-only
// Browser shell: page wiring, the screen sequence, the fixed-step loop, pause rules, mouse capture
// storage and sound. Game rules live in src/core, the screens around the game in src/shell, sound in
// src/audio (which only hears the sound calls each step makes; it never affects the game).
//
// The sequence (M6B, owner direction): the vector main menu (logo, Start game, Mode, High Scores,
// Settings); the level select; a game; game over with the score tables and name entry; back to the
// main menu. Every menu is a vector menu drawn on the playfield in the selected Redux appearance's
// lettering (owner direction 2026-12-20: Arashi Redux is the game's identity), whatever renderer the
// gameplay uses: the main menu, the settings menus (src/app/settingsmenus.mjs), the pause menu,
// confirmations and status screens. There is no HTML options window.
import { Game, DEFAULT_OPTIONS } from '../core/game.mjs';
import { FRAME } from '../core/grid.mjs';
import { TitleSequence } from '../shell/title.mjs';
import { LevelSelect } from '../shell/levelselect.mjs';
import { GameOver } from '../shell/gameover.mjs';
import { ProductionDisplay, FrameBudget, REDUX_HISTORY_STEPS, appearanceName } from '../render/production.mjs';
import { TitleBrand } from '../shell/brand.mjs';
import { PauseMenu, vectorText } from '../shell/pausemenu.mjs';
import { MainMenu } from '../shell/mainmenu.mjs';
import { ScoreBoard, SCORES_VISIBLE } from '../shell/scoreboard.mjs';
import { viewport, screenFrame } from '../render/scene.mjs';
import { textLines } from '../render/segments.mjs';
import { visualDefaults, controlDefaults, DIRECTION_DEFAULTS } from '../shell/records.mjs';
import { recordGame, arcadeLimit, resetProgress, resetStats, checkpointArcade } from '../shell/progress.mjs';
import { ACTION_LABELS, presetBindings, assignKey, clearKey, keyLabel, unboundActions, actionForKey } from './bindings.mjs';
import { GamepadInput } from './gamepad.mjs';
import { keyRoute, padRoute, menuKeyAction } from './routing.mjs';
import { InputState, packInput, MOUSE_MODES } from './input.mjs';
import { Storage, MemoryStore, SUSPEND_KEY_PREFIX, SETTINGS_KEY, RECORDS_KEY, PROGRESS_KEY } from './storage.mjs';
import { SUSPEND_MODES, suspendBlock, makeRecord, checkRecord, describeRecord, fingerprint, stateHash, sealRecord } from '../shell/suspend.mjs';
import { slotLock, suspendToSlot, resumeFromSlot, discardFromSlot } from './suspendops.mjs';
import { buildSettingsMenus, KEY_ACTION_NAMES, menuKeyName } from './settingsmenus.mjs';
import { AudioEngine } from '../audio/engine.mjs';
import { originalSounds } from '../audio/originals.mjs';
import { renderSound } from '../audio/synth.mjs';
import { fieldRidingIn } from '../audio/uicues.mjs';
import { Presenter, Cadence, PresentStats, previewShip, pictureSignature, PRESENT_MODES, PRESENT_NAMES, presentMode } from '../render/present.mjs';

const TICK_MS = 1000 / 60.15;                    // one Macintosh tick
const MAX_STEPS_PER_FRAME = 8;                   // a longer stall is dropped, not replayed

// soundPack: the original sound effects (arashi-sounds.json), or null to have only the authored ones.
export function startApp(data, win = window, soundPack = null) {
  const doc = win.document, $ = (id) => doc.getElementById(id);
  const canvas = $('screen'), ctx = canvas.getContext('2d');
  const note = $('note'), info = $('info'), toast = $('renderer-toast'), menuLive = $('menu-live');
  const credits = $('credits'), creditsOpen = $('credits-open');
  const params = new URLSearchParams(win.location.search);
  // Review starts (?level=N, ?seed=N) skip the menus and level select and never touch the tables.
  const review = params.has('level') || params.has('seed') ? { level: Math.max(1, Math.trunc(Number(params.get('level')) || 1)), seed: params.has('seed') ? Number(params.get('seed')) : null } : null;

  let store;
  let persistent = true;                          // false: nothing outlives the page (no localStorage)
  try { store = win.localStorage; store.getItem('arashi-redux.probe'); } catch { store = new MemoryStore(); persistent = false; }
  const storage = new Storage(store, data);
  const settings = storage.loadSettings();
  const records = storage.loadRecords();
  let progress = storage.loadProgress();
  let progressStored = true;                       // the last progress write succeeded
  const input = new InputState();
  const gamepad = new GamepadInput(settings.pad);
  let run = null;                                  // the game in progress: how it started, for restart and statistics
  const originals = soundPack ? originalSounds(soundPack) : null;
  const soundsFor = (name) => (name === 'original' && originals ? originals : renderSound);
  let audio;
  try { audio = new AudioEngine({ settings, sounds: soundsFor(settings.soundSet) }); } catch { audio = new AudioEngine({ createContext: null, settings }); }
  const motionQuery = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let systemReducedMotion = !!(motionQuery && motionQuery.matches);
  const createCanvas = (w, h) => { const c = doc.createElement('canvas'); c.width = w; c.height = h; return c; };
  // M6B: Classic or a Redux appearance; it watches every game step either way (render/production.mjs).
  const display = new ProductionDisplay({ createCanvas, prefersReducedMotion: systemReducedMotion });
  const frameBudget = new FrameBudget();
  let budgetLast = null;
  // M7: how the picture is presented between steps (render/present.mjs). The step timing is untouched.
  const presenter = new Presenter(), cadence = new Cadence(), pstats = new PresentStats();
  presenter.mode = presentMode(params.get('present'));
  let lastFrameAt = null, advancedPending = false, statsBox = null, statsShownAt = 0;
  // The Arashi Redux mark under the logo (title treatment B, owner choice 2026-12-15): always, since the
  // menus are the game's identity (the other treatments were retired with the options window).
  const brand = new TitleBrand('outline');
  let audioClock = 0;                               // game time in seconds: the steps' ticks, never the wall clock
  let crackFor = null, entranceFor = null;          // M6C: the main menu still owed its crack, the game its entrance sound
  // M6C start prompt (owner 2026-12-20): browsers allow sound only after a click or a key, so when the
  // page opens with sound locked (and sound would be heard at all) it shows CLICK OR PRESS ANY KEY and
  // holds the main menu still behind it. The first click or key starts the sound and then the menu, so
  // the logo sweep, REDUX and its crack always play together. Only on opening; review starts have their
  // own Start notice.
  let gate = false;
  const GATE_TEXT = 'CLICK OR PRESS ANY KEY';
  const options = { ...DEFAULT_OPTIONS };
  const selectMemory = { thelevel: 0 };            // STLevelSelect.c keeps it in a static variable
  let sessionHighest = 9;                           // GameLoop.c highestLastLevel: the original, session-only rule
  let screen = null, paused = false, pausedBy = null, dragging = false, captureFailed = false, resumeTimer = null, capturing = null;
  let replay = null, acc = 0, last = null, pending = { start: false, quit: false, click: false, keys: [], scroll: 0 };
  const modeName = () => (settings.restart ? 'practice' : 'arcade');
  const modeLabel = (m) => (m === 'practice' ? 'Practice' : 'Arcade');
  const inGame = () => screen instanceof Game || screen instanceof GameOver;

  // ---- vector menus: one stack over the screen ------------------------------------------------------
  // stack: [{ menu (a PauseMenu), back() (Escape, B, Back) }]. The main menu's own rows are not on it: they
  // are the main menu screen's (mainMenu). A paused game has its pause menu at the bottom of the stack.
  let stack = [];
  let pendingNote = '';                            // a status message for the next menu shown
  const top = () => stack[stack.length - 1] || null;
  function activeMenu() {
    if (gate) return null;
    if (top()) return top().menu;
    if (screen instanceof MainMenu && !screen.demo && screen.view === 'menu') return mainMenu;
    return null;
  }
  const scoresUp = () => !top() && screen instanceof MainMenu && !screen.demo && screen.view === 'scores';
  function say(text) { const m = activeMenu(); if (m) { m.message = text; menuLive.textContent = text; draw(); } else pendingNote = text; }
  function announce(m, prefix = '') { menuLive.textContent = prefix + m.announce(); }
  function push(menu, back = null, message = '') {
    if (menu.refresh) menu.refresh();               // rows first, so the first row is the one chosen
    menu.open(message || pendingNote); pendingNote = '';
    stack.push({ menu, back });
    canvas.style.cursor = 'default';
    if (screen instanceof MainMenu) { screen.showSettings(); brand.step(null); }
    announce(menu);
    draw();
  }
  function pop(message = '') {
    stack.pop();
    const m = activeMenu();
    if (!top() && screen instanceof MainMenu) { screen.showMenu(); refreshMainRows(); }
    if (m) { if (m.refresh) m.refresh(); m.message = message; announce(m, message ? message + '. ' : ''); }
    if (!activeMenu() && !scoresUp()) canvas.style.cursor = '';
    draw();
  }
  function clearMenus() { stack = []; capturing = null; canvas.style.cursor = ''; menuLive.textContent = ''; }
  // Escape / B / Back on whatever menu is up.
  // Returns true if something closed or went back (for its sound).
  function goBack() {
    if (capturing) { cancelCapture(); return false; }   // cancelCapture makes its own sound
    const t = top();
    if (t) { if (t.back) t.back(); else pop(); return top() !== t; }
    return false;
  }

  // ---- storage notices ----------------------------------------------------------------------------
  // A browser that keeps nothing for this page, stored data set aside because it could not be read, and
  // settings that could not be stored are said on the menus (Settings, and the main menu once).
  const unreadable = storage.problems.filter((p) => / unreadable, kept as /.test(p)).map((p) => p.split(':')[0]);
  const storageNotes = {
    unavailable: persistent ? '' : 'This browser is not keeping data for this page (storage is blocked or unavailable): settings, scores, progress and saved games last only until it closes.',
    unreadable: unreadable.length ? `Stored data could not be read, so defaults are used for: ${unreadable.map((k) => ({ [SETTINGS_KEY]: 'settings', [RECORDS_KEY]: 'scores and saved games', [PROGRESS_KEY]: 'progress' })[k] || k).join(', ')}. The unreadable text is kept aside.` : '',
    settings: '',
  };
  const storageNote = () => [storageNotes.unavailable, storageNotes.unreadable, storageNotes.settings].filter(Boolean).join(' ');
  function saveSettings() {
    const ok = storage.saveSettings(settings);
    const was = storageNotes.settings;
    storageNotes.settings = ok ? '' : 'Settings could not be stored in this browser (it may be full); they apply until the page closes.';
    if (storageNotes.settings && !was) say(storageNotes.settings);
    return ok;
  }
  const freshSeed = () => (Math.floor(win.performance.now() * 1000 + Date.now()) % 2147483646) + 1;

  // ---- settings -------------------------------------------------------------------------------
  // Every change, from any menu, comes here: the game options, sound, controls and display follow the
  // settings record, and it is stored.
  function applySettings() {
    Object.assign(options, MOUSE_MODES[settings.mouseMode] || MOUSE_MODES['right-clockwise']);
    options.sensitivity = settings.sensitivity;
    options.showFuseScores = settings.showFuseScores;
    audio.apply(settings);
    audio.useSounds(soundsFor(settings.soundSet));
    applyControls();
    applyDisplay();
    if (!settings.hudInfo) info.textContent = '';
    // Autofire switched on at any point marks the run in progress as assisted.
    if (settings.autofire !== 'off' && run && !run.ended) { run.assisted = true; if (replay) replay.assists = { ...replay.assists, autofire: settings.autofire }; }
    if (screen instanceof Game) {
      const o = screen.options;
      if (o.absMove !== options.absMove || o.rotationType !== options.rotationType || o.sensitivity !== options.sensitivity) {
        Object.assign(o, { absMove: options.absMove, rotationType: options.rotationType, sensitivity: options.sensitivity });
        if (replay) replay.optionChanges.push({ step: replay.steps.length, options: { ...o } });
      }
    }
    if (screen instanceof MainMenu) { screen.restart = settings.restart; screen.scoreTable = records.scores[modeName()]; refreshMainRows(); }
    saveSettings();
    describe();
  }
  const markChosen = (k) => { if (!settings.explicit.includes(k)) settings.explicit.push(k); };

  // ---- controls (M4A): bindings, mouse buttons, wheel, autofire, gamepad ---------------------------
  let controlsWarning = '';
  function applyControls() {
    input.configure({ keys: settings.keys, mouse: settings.mouseButtons, reverseKeys: settings.reverseKeys, reverseWheel: settings.reverseWheel, autofire: settings.autofire });
    gamepad.configure(settings.pad);
    const stranded = unboundActions(settings.keys, settings.mouseButtons, settings.pad);
    controlsWarning = stranded.length ? 'Not bound: ' + stranded.map((a) => KEY_ACTION_NAMES[a]).join(', ') : '';
  }
  // Key capture on the Keys menu: Enter on a slot, then the key (Escape cancels, Backspace clears).
  function startCapture(action, slot) {
    if (suspendBusy) return;
    capturing = { action, slot };
    const m = menus.keys;
    m.capture = { index: m.index, slot };
    m.message = `Press the key for ${KEY_ACTION_NAMES[action]} - Esc cancels, Backspace clears`;
    menuLive.textContent = `Press the key for ${ACTION_LABELS[action]}, key ${slot + 1}. Escape cancels, Backspace clears.`;
    draw();
  }
  function cancelCapture() { if (!capturing) return; capturing = null; menus.keys.capture = null; say('Not changed'); uiCue('back', 'click'); }
  function captureKey(e) {
    const { action, slot } = capturing;
    capturing = null; menus.keys.capture = null;
    let msg, cue = 'change';
    if (e.code === 'Escape') { msg = 'Not changed'; cue = 'back'; }
    else if (e.code === 'Backspace' || e.code === 'Delete') { settings.keys = clearKey(settings.keys, action, slot); settings.controlPreset = 'custom'; msg = `${KEY_ACTION_NAMES[action]} key ${slot + 1} cleared`; }
    else {
      const r = assignKey(settings.keys, action, e.code, slot);
      if (r.refused) { msg = vectorText(r.refused.replace(/ is reserved$/, '')) + ' is reserved - not changed'; cue = 'denied'; }
      else {
        settings.keys = r.keys;
        settings.controlPreset = 'custom';
        msg = `${KEY_ACTION_NAMES[action]} - ${menuKeyName(e.code)}` + (r.moved ? ` (taken from ${KEY_ACTION_NAMES[r.moved.from]})` : '');
      }
    }
    applySettings();
    menuLive.textContent = msg + '. ' + menus.keys.describe();
    menus.keys.message = msg;
    uiCue(cue, e.repeat ? 'repeat' : 'key');
    draw();
  }
  function applyControlPreset(name) {
    if (suspendBusy || name === 'custom') return;
    const b = presetBindings(name);
    settings.controlPreset = name;
    settings.keys = b.keys;
    settings.mouseButtons = b.mouse;
    applySettings();
    say(`Keys and mouse buttons set to the ${name} set`);
  }
  function restoreControls() {
    if (suspendBusy) return;
    const d = controlDefaults();
    Object.assign(settings, { controlPreset: d.controlPreset, keys: d.keys, mouseButtons: d.mouseButtons, wheel: d.wheel, reverseWheel: d.reverseWheel, pad: d.pad, autofire: d.autofire, ...DIRECTION_DEFAULTS, sensitivity: 4 });
    applySettings();
    say('Default controls restored');
  }

  // ---- display (M3C, M6B): renderer, Redux appearance and backdrop, Classic background, motion,
  // reduced flashing, decorative fallback --------------------------------------------------------------
  function applyDisplay() {
    const was = display.renderer;
    display.prefersReducedMotion = systemReducedMotion || settings.reduceMotion === 'on';
    display.configure(settings);
    if (settings.decorFallback !== 'auto') display.lite = false;
    else if (frameBudget.engaged) display.lite = true;
    if (was !== display.renderer) resize();
  }
  const rendererName = () => (settings.renderer === 'redux' ? `Redux · ${appearanceName(settings.appearance)}` : 'Classic');
  // The toggle key (M6B): Classic <-> the chosen Redux appearance, at once, mid-step state untouched.
  // A shell action: not recorded, not an input, no pause, no reset.
  function toggleRenderer() {
    settings.renderer = settings.renderer === 'redux' ? 'classic' : 'redux';
    markChosen('renderer');
    applyDisplay();
    saveSettings();
    showToast(rendererName());
    draw();
  }
  // A short note in the corner of the playfield, in the menus' lettering; it takes no input and never
  // covers the field's centre. Screen readers hear it from a status line.
  let toastText = '', toastTimer = null;
  function showToast(message) {
    toastText = message; toast.textContent = message;
    if (toastTimer) win.clearTimeout(toastTimer);
    toastTimer = win.setTimeout(() => { toastText = ''; toast.textContent = ''; toastTimer = null; draw(); }, 1600);
  }
  function originalLook() {
    if (suspendBusy) return;
    Object.assign(settings, { renderer: 'classic', background: 'black' });
    markChosen('renderer'); markChosen('background');
    applySettings();
    say('Original look - Classic gameplay on black');
  }
  function displayDefaults() {
    if (suspendBusy) return;
    Object.assign(settings, visualDefaults());
    settings.explicit = [];
    applySettings();
    say('Display settings back to their defaults');
  }

  // ---- progress and statistics (M4A) ----------------------------------------------------------------
  function statsLines() {
    const st = progress.stats, mins = Math.round(st.steps / 20.05 / 60);
    return [
      settings.progression === 'session' ? `Arcade starts this session up to level ${Math.max(9, sessionHighest)} (original rule).`
        : `Arcade - highest level completed ${progress.arcadeHighest ?? 'none yet'}, starts up to level ${arcadeLimit(progress, sessionHighest, 'saved')}.`,
      `Games played - ${st.games.arcade} Arcade, ${st.games.practice} Practice.`,
      `Levels cleared ${st.levelsCleared}. Highest level reached ${st.highestLevel.arcade} Arcade, ${st.highestLevel.practice} Practice.`,
      `About ${mins} min played${st.assistedGames ? `, ${st.assistedGames} games with autofire` : ''}.`,
      'Review starts and demos are never counted.',
    ];
  }
  // A game has ended (game over, End game or Restart): progress and statistics, never for review starts.
  function endRun(game) {
    if (!run || run.ended) return;
    run.ended = true;
    if (review) return;
    if (game.highestLastLevel !== null) sessionHighest = game.highestLastLevel;
    const g = { restart: run.restart, startLevel: run.startLevel, lastLevel: game.level.lvNumber, completed: game.highestLastLevel, steps: run.steps, assisted: run.assisted };
    if (!updateProgress((p) => recordGame(p, g))) say('Progress could not be stored in this browser; it is kept until the page closes.');
  }
  // Every change goes onto the record as stored now (storage.mjs updateProgress).
  function updateProgress(change) {
    ({ progress, stored: progressStored } = storage.updateProgress(change, progress, progressStored));
    return progressStored;
  }
  // A new level has begun in an Arcade game (not a review start): the level before it counts as
  // completed at once, so a reload or a closed tab before game over keeps it. Statistics still wait
  // for the end of the game. Saved games count as any Arcade game does, and Save Game is unchanged.
  function checkpointLevel(game) {
    if (review || !run || run.ended || run.restart || game.playback) return;
    // The session-only rule (the original's) still changes only when a game ends, as in GameLoop.c.
    const completed = game.level.lvNumber - 1;
    if (!updateProgress((p) => checkpointArcade(p, completed))) pendingNote = 'Progress could not be stored in this browser; it is kept until the page closes.';
  }
  // A confirmation, in the menus' lettering: Cancel is chosen first; Escape cancels.
  function confirm(question, yes, action) {
    if (suspendBusy) return;
    const m = new PauseMenu([
      { id: 'no', label: 'CANCEL', act: () => pop('Cancelled - nothing was changed') },
      { id: 'yes', label: yes, act: () => { pop(); action(); } },
    ], { title: 'CONFIRM', top: 190, labelX: 250, body: [question] });
    m.hint = 'ARROWS OR MOUSE - ENTER CHOOSES - ESC CANCELS';
    m.name = 'confirm';
    push(m, () => pop('Cancelled - nothing was changed'));
  }

  // ---- suspended runs (M4B) ---------------------------------------------------------------------------
  // Suspend run (pause menu) stores the whole run (src/shell/suspend.mjs) and goes back to the main menu;
  // Resume suspended run (main menu, or Settings > Game > Suspended runs) rebuilds it, checks it, takes it
  // out of storage and shows it paused; Discard removes it. Separate from Save game. Every slot change
  // goes through one lock and acts only on the record the player was shown (suspendops.mjs). While a
  // check or a restore runs, a status screen is up and every input is ignored: nothing can change the
  // paused run, the settings or the slots meanwhile.
  let suspendBusy = false, dataHashValue = null, busyText = '';
  const dataHash = () => (dataHashValue ??= fingerprint(JSON.stringify(data)));
  const newRunId = () => 'r' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 2176782336).toString(36);
  const tick = () => new Promise((r) => win.setTimeout(r, 0));
  const slotLockFn = slotLock(win.navigator);
  function suspendReason() { return suspendBlock({ game: screen instanceof Game ? screen : null, run, replay, review, persistent }); }
  const busyMenu = new PauseMenu([], { title: 'PLEASE WAIT', top: 220, body: () => [busyText] });
  busyMenu.name = 'busy';
  function setBusy(b, what = '') {
    if (b === suspendBusy) return;
    suspendBusy = b;
    if (b) { if (capturing) cancelCapture(); busyText = what; push(busyMenu, () => {}); }
    else if (top() && top().menu === busyMenu) pop();
  }
  function busyProgress(text) { busyText = text; menuLive.textContent = text; draw(); }
  // The stored runs, as the settings list shows them.
  function suspendedList() {
    const out = [];
    for (const m of SUSPEND_MODES) {
      const got = storage.loadSuspended(m);
      if (got.text === null || got.text === undefined) continue;
      const chk = got.unreadable ? { problem: 'The suspended run is unreadable.' } : checkRecord(got.value, m, dataHash());
      out.push({ mode: m, label: modeLabel(m).toUpperCase(), text: got.text, resumable: !!chk.record && !review, problem: chk.problem || '',
        summary: chk.record ? describeRecord(chk.record) : `${modeLabel(m)} - ${chk.problem}` });
    }
    return out;
  }
  function requestSuspend() {
    if (suspendBusy || !paused || !(screen instanceof Game)) return;
    const why = suspendReason();
    if (why) { say(why); return; }
    const m = run.restart ? 'practice' : 'arcade', old = storage.loadSuspended(m);
    if (old.unavailable) { say('Storage could not be read; nothing was stored. The game is still paused.'); return; }
    const same = old.value && old.value.id === run.id;           // this run, suspended before: replaced without asking
    if (old.text !== null && !same) {
      const chk = old.unreadable ? null : checkRecord(old.value, m, dataHash());
      const what = chk && chk.record ? describeRecord(chk.record) : 'one that cannot be resumed';
      confirm(`Replace the suspended ${modeLabel(m)} run (${what})? It cannot be brought back.`, 'YES, REPLACE', () => doSuspend(m, old.text));
    } else doSuspend(m, old.text);
  }
  // Leave the game for the main menu without ending the run (no statistics, no score).
  function leaveRun(message) {
    if (doc.pointerLockElement === canvas) doc.exitPointerLock();
    run = null; replay = null; paused = false; pausedBy = null;
    input.clear(); gamepad.clear(); acc = 0; last = null; dragging = false;
    info.textContent = '';
    clearMenus();
    toMainMenu();
    mainMenu.message = message;
    menuLive.textContent = message + '. ' + mainMenu.describe();
    describe(); draw();
  }
  async function doSuspend(m, expectText) {
    if (suspendBusy || !paused || !(screen instanceof Game) || suspendReason()) return;
    setBusy(true, 'Checking the run...');
    const record = makeRecord({ id: run.id, game: screen, run, replay, dataHash: dataHash(), now: new Date().toISOString() });
    let r;
    try {
      r = await suspendToSlot({ storage, lock: slotLockFn, data, dataHash: dataHash(), mode: m, record, expectText, tick,
        progress: (f) => busyProgress(`Checking the run... ${Math.floor(100 * f)} pct`) });
    } catch (e) { r = { state: 'unverified', problem: String(e && e.message || e) }; }
    setBusy(false);
    const still = 'The game is still paused.';
    if (r.state === 'stored') { leaveRun(`Run suspended - ${describeRecord(record)}`); return; }
    if (r.state === 'uncertain') {
      // The slot may now hold this run. Keeping it playable here could make two copies, so it closes.
      leaveRun('Suspend not confirmed by this browser, so the run was closed (it can never be played twice). If it was kept, it is under Settings, Game, Suspended runs');
      return;
    }
    say(r.state === 'refused' ? `The run could not be suspended - this browser refused to store it (it may be full). The stored runs are unchanged. ${still}`
      : r.state === 'rolled-back' ? `The run could not be suspended - the browser did not confirm the write, so it was undone. The stored runs are unchanged. ${still}`
        : r.state === 'changed' ? `Another tab changed the suspended ${modeLabel(m)} run since you chose; nothing was stored. ${still}`
          : r.state === 'unavailable' ? `Storage could not be read; nothing was stored. ${still}`
            : `The run could not be suspended - ${r.problem}. Nothing was stored. ${still}`);
  }
  async function resumeSuspended(m, shown) {
    if (suspendBusy || !(screen instanceof MainMenu) || review) return;
    setBusy(true, 'Restoring the run...');
    let r;
    try {
      r = await resumeFromSlot({ storage, lock: slotLockFn, data, dataHash: dataHash(), mode: m, presentedText: shown, tick,
        watch: { watch: (game, stepIt) => display.track(game, stepIt), watchSteps: REDUX_HISTORY_STEPS },
        progress: (f) => busyProgress(`Restoring the run... ${Math.floor(100 * f)} pct`) });
    } catch (e) { r = { state: 'invalid', problem: `It could not be restored (${String(e && e.message || e)}).` }; }
    setBusy(false);
    if (r.state === 'resumed') { enterRestored(r); return; }
    const L = modeLabel(m);
    refreshMainRows();
    say(r.state === 'none' ? `There is no suspended ${L} run any more (it may have been resumed or discarded in another tab).`
      : r.state === 'changed' ? `The suspended ${L} run changed since it was shown (another tab?); nothing was resumed.`
        : r.state === 'invalid' ? `${r.problem} It was kept; discard it to clear it.`
          : r.state === 'mismatch' ? 'The suspended run could not be restored exactly (it is damaged, or was made by a different build). It was kept.'
            : r.state === 'kept' ? 'The suspended run could not be taken out of storage, so it was not resumed (a run is resumed only once). It is still stored.'
              : r.state === 'uncertain' ? 'This browser did not confirm whether the run was taken out of storage, so it was not resumed (so that it can never be played twice).'
                : 'Storage could not be read; nothing was resumed.');
    if (top() && top().menu.refresh) { top().menu.refresh(); draw(); }
  }
  async function discardSuspended(m, shown) {
    if (suspendBusy || review) return;
    setBusy(true, 'Discarding...');
    let r;
    try { r = await discardFromSlot({ storage, lock: slotLockFn, mode: m, presentedText: shown }); } catch { r = { state: 'uncertain' }; }
    setBusy(false);
    const L = modeLabel(m);
    if (top() && top().menu.refresh) top().menu.refresh();
    refreshMainRows();
    say(r.state === 'removed' ? `Suspended ${L} run discarded.`
      : r.state === 'none' ? `There is no suspended ${L} run any more (another tab resumed or discarded it).`
        : r.state === 'changed' ? `The suspended ${L} run changed since it was shown; nothing was discarded.`
          : r.state === 'kept' ? 'It could not be removed; it is still stored.'
            : r.state === 'uncertain' ? 'This browser did not confirm whether it was discarded. The list shows what it now holds.'
              : 'Storage could not be read; nothing was discarded.');
  }
  // The rebuilt game, paused, with nothing held and no time owed; Resume continues it.
  function enterRestored({ record, steps, game }) {
    const restart = record.start.restart;
    if (settings.restart !== restart) { settings.restart = restart; saveSettings(); }
    clearMenus();
    if (screen instanceof MainMenu) brand.step(null);
    screen = game;
    entranceFor = null;                               // a run carried on, not a new game: no entrance sound
    replay = { seed: record.start.seed, startLevel: record.start.startLevel, saved: record.start.saved, restart, options: { ...record.start.options },
      optionChanges: record.optionChanges.map((c) => ({ step: c.step, options: { ...c.options } })), steps, assists: { ...record.assists }, scoreTable: record.start.scoreTable, resumedFrom: record.id };
    run = { id: record.id, startLevel: record.run.startLevel, level: record.run.level, saved: record.run.saved, restart, steps: steps.length, assisted: record.run.assisted, ended: false, resumed: true };
    // From here the player's current mouse settings apply, recorded like any change made during a game.
    const o = game.options;
    if (o.absMove !== options.absMove || o.rotationType !== options.rotationType || o.sensitivity !== options.sensitivity) {
      Object.assign(o, { absMove: options.absMove, rotationType: options.rotationType, sensitivity: options.sensitivity });
      replay.optionChanges.push({ step: steps.length, options: { ...o } });
    }
    if (settings.autofire !== 'off') { run.assisted = true; replay.assists = { ...replay.assists, autofire: settings.autofire }; }
    input.clear(); gamepad.clear(); acc = 0; last = null; dragging = false;
    paused = true; pausedBy = 'restore';
    audio.suspend();
    openPauseMenu(`Restored - ${describeRecord(record)}. It is no longer stored (suspend it again to keep it). Nothing moves until Resume`);
    describe(); draw();
  }

  // ---- the settings menus (owner direction 2026-12-20): from the main menu --------------------------
  const menus = buildSettingsMenus({
    settings, apply: applySettings, open: (name) => push(menus[name]), back: () => pop(), confirm, say, startCapture,
    applyPreset: applyControlPreset, restoreControls, originalLook, displayDefaults,
    controlsNote: () => controlsWarning, padStatus: () => padStatusText, audioState: () => audioStateText(), storageNote,
    hasOriginals: !!originals, review: !!review, suspended: suspendedList, resumeSuspended, discardSuspended, statsLines,
    resetProgress: () => { sessionHighest = 9; say(updateProgress(resetProgress) ? 'Arcade progress reset - starts up to level 9 again' : 'Progress reset for now, but could not be stored'); },
    resetStats: () => { say(updateProgress(resetStats) ? 'Statistics reset' : 'Statistics reset for now, but could not be stored'); },
  });
  function openSettings() {
    if (!(screen instanceof MainMenu) || suspendBusy) return;
    if (screen.demo) screen.stopDemo();
    push(menus.settings);
  }

  // ---- the pause menu (M6B, owner direction): a short vector menu on the playfield --------------------
  const VOLUME_STEPS = [0, 13, 25, 38, 50, 63, 75, 88, 100];   // the original -/+ keys' eight steps (SKVolume 0..8)
  const nearestVolume = () => VOLUME_STEPS.reduce((a, b) => (Math.abs(b - settings.masterVolume) < Math.abs(a - settings.masterVolume) ? b : a));
  const pauseMenu = new PauseMenu([
    { id: 'resume', label: 'RESUME', act: () => resume() },
    { id: 'look', label: 'LOOK', values: [['classic', 'CLASSIC'], ['A', 'SPECTRAL'], ['B', 'GLASS'], ['C', 'RAILS']],
      get: () => (settings.renderer === 'redux' ? settings.appearance : 'classic'),
      set: (v) => { if (v === 'classic') settings.renderer = 'classic'; else { settings.renderer = 'redux'; settings.appearance = v; markChosen('appearance'); } markChosen('renderer'); applySettings(); } },
    // The backdrop is the Redux picture's: choosing one shows it (as the options window did).
    { id: 'backdrop', label: 'REDUX BACKGROUND', values: [['black', 'BLACK'], ['stars', 'STARFIELD'], ['nebula', 'NEBULA'], ['aurora', 'AURORA']],
      get: () => settings.reduxBackground, set: (v) => { settings.reduxBackground = v; settings.renderer = 'redux'; markChosen('reduxBackground'); markChosen('renderer'); applySettings(); } },
    { id: 'volume', label: 'VOLUME', values: VOLUME_STEPS.map((v) => [v, String(v)]), get: nearestVolume, set: (v) => { settings.masterVolume = v; applySettings(); } },
    { id: 'save', label: 'SAVE GAME', disabled: () => (review ? 'Review starts are not recorded' : screen instanceof Game && screen.phase !== 'play' ? 'Save game works only during play' : ''),
      act: () => saveGame() },
    { id: 'suspend', label: 'SUSPEND RUN', disabled: () => suspendReason() || '', act: () => requestSuspend() },
    // Restart and End game end the run, so they ask first (PMO): Cancel is selected, and Escape or B
    // cancel with the run untouched and still paused.
    { id: 'restart', label: 'RESTART', act: () => confirm('Restart? This run ends without entering its score.', 'YES, RESTART', () => restartGame()) },
    { id: 'end', label: 'END GAME', act: () => confirm('End this game? Its score is entered as for a game over.', 'YES, END GAME', () => endGame()) },
  ]);
  pauseMenu.hint = 'ARROWS OR MOUSE - ENTER CHOOSES - ESC RESUMES';
  pauseMenu.name = 'pause';
  // The title, level select and name entry pause to a shorter menu.
  const shortPause = new PauseMenu([{ id: 'resume', label: 'RESUME', act: () => resume() }], { top: 200, labelX: 250 });
  shortPause.hint = 'ENTER OR ESC RESUMES';
  shortPause.name = 'pause-short';
  function openPauseMenu(message) {
    const m = screen instanceof Game ? pauseMenu : shortPause;
    if (m === shortPause) shortPause.setRows([{ id: 'resume', label: 'RESUME', act: () => resume() },
      ...(screen instanceof LevelSelect ? [{ id: 'main', label: 'MAIN MENU', act: () => { clearMenus(); paused = false; pausedBy = null; audio.resume(); toMainMenu(); draw(); } }] : [])]);
    stack = [];
    hoverArmed = false; hoverFrom = null;
    push(m, () => resume(), message);
    menuLive.textContent = 'Paused. ' + (message ? message + '. ' : '') + m.describe() + '. Arrow keys choose, Enter selects, Escape resumes.';
  }
  function saveGame() {
    if (!(screen instanceof Game) || screen.phase !== 'play' || review) return;
    records.saved[modeName()] = screen.saveRecord();
    say(storage.saveRecords(records) ? `Game saved (${modeLabel(modeName())}) - level ${screen.level.lvNumber}, score ${screen.hero.score}` : 'The game could not be saved in this browser');
  }
  // Quick restart: the run ends (progress and statistics count it, as for End game) but its score is
  // not entered in the table; a new game starts the same way (same level, or the saved game again).
  function restartGame() {
    if (!(screen instanceof Game) || !run) return;
    const again = { level: run.level, saved: run.saved };
    screen.quit();
    endRun(screen);
    toGame(again.level, again.saved);
    resume();
  }
  function endGame() {
    if (!(screen instanceof Game)) return;
    clearMenus();
    screen.quit();                                // GameLoop.c: Q, Escape or Return ends the game
    paused = false;
    input.clear();
    acc = 0; last = null;
    stepScreen();
    draw();
  }

  // ---- menu input: keys, mouse, gamepad, for every vector menu ---------------------------------------
  const keyEvent = (e) => ({ code: e.code, key: e.key, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat });
  // Run a change on the menu that is up; redraw and say the selected row. fn may return the name of
  // the menu sound the action deserves (uicues.mjs), played once; via: how the action came.
  function menuDo(fn, via = 'key') {
    const m = activeMenu();
    if (!m) return;
    if (screen instanceof MainMenu) screen.wake();
    const before = m.index;
    const cue = fn(m);
    const now = activeMenu();
    if (now === m) menuLive.textContent = (m.message && m.index === before ? m.message + '. ' : '') + m.describe();
    if (cue) uiCue(cue, via);
    draw();
  }
  // The sound for each kind of menu action (M6C): a move only if the selection moved; a value change
  // only if the value changed (a key row's slot moving counts as a move); a disabled row says no.
  const moveBy = (dir) => (m) => { const i = m.index; m.move(dir); return m.index !== i ? 'move' : null; };
  const changeCue = (row, changed) => (changed ? (row && row.slots ? 'move' : 'change') : row && row.disabled && row.disabled() ? 'denied' : null);
  const activateCue = (row, done) => (done ? (!row.act ? 'change' : row.id === 'back' || row.id === 'no' ? 'back' : 'confirm') : row && row.disabled && row.disabled() ? 'denied' : null);
  const changeBy = (dir) => (m) => { const row = m.row; return changeCue(row, m.change(dir)); };
  const activateRow = (m) => { const row = m.row; return activateCue(row, m.activate()); };
  function menuKey(e) {
    const r = menuKeyAction(keyEvent(e), actionForKey(settings.keys, e.code), { resumePending: !!resumeTimer });
    if (r.action === 'browser') return;
    unlockAudio();
    if (r.prevent) e.preventDefault();
    const stayed = stayPaused();                    // any key on a menu stops an auto-resume countdown
    const via = e.repeat ? 'repeat' : 'key';
    switch (r.action) {
      case 'stay': if (stayed) menuDo(() => 'back'); break;
      case 'back': if (goBack()) uiCue('back', via); break;
      case 'up': menuDo(moveBy(-1), via); break;
      case 'down': menuDo(moveBy(1), via); break;
      case 'left': menuDo(changeBy(-1), via); break;
      case 'right': menuDo(changeBy(1), via); break;
      case 'choose': menuDo(activateRow, via); break;
      case 'toggle': menuDo(() => { toggleRenderer(); return 'change'; }, via); break;
      case 'volume': menuDo(() => (volumeKey(r.dir) ? 'change' : null), via); break;
      default:
        // On the Keys menu, Backspace or Delete clears the chosen key at once.
        if (top() && top().menu === menus.keys && (e.code === 'Backspace' || e.code === 'Delete') && !e.repeat) {
          e.preventDefault();
          const row = menus.keys.row;
          if (row && row.id.startsWith('key-')) { capturing = { action: row.id.slice(4), slot: menus.keys.slot }; captureKey(e); }
        } else if (screen instanceof MainMenu) screen.wake();
        break;
    }
  }

  // A point on the canvas in the game frame's coordinates.
  function framePoint(e) {
    const r = canvas.getBoundingClientRect(), f = screen ? screenFrame(screen) : FRAME, v = viewport(canvas.width, canvas.height, f);
    const px = (e.clientX - r.left) * canvas.width / r.width, py = (e.clientY - r.top) * canvas.height / r.height;
    return { x: (px - v.ox) / v.scale + f.left, y: (py - v.oy) / v.scale + f.top };
  }
  // Hovering selects only once the mouse really moves over the menu after the mouse capture is released
  // (Escape): some browsers then report the pointer where it lies, which must not move the selection.
  let hoverArmed = true, hoverFrom = null;
  function menuHover(e) {
    if (!hoverArmed) {
      if (!hoverFrom) { hoverFrom = [e.clientX, e.clientY]; return; }
      if (Math.hypot(e.clientX - hoverFrom[0], e.clientY - hoverFrom[1]) < 4) return;
      hoverArmed = true;
    }
    if (capturing) return;
    const m = activeMenu(), p = framePoint(e), h = m && m.hit(p.x, p.y);
    if (screen instanceof MainMenu) screen.wake();
    if (h && (h.index !== m.index || (h.part.startsWith('slot') && Number(h.part[4]) !== m.slot))) { stayPaused(); menuDo((mm) => { mm.select(h.index); if (h.part.startsWith('slot')) mm.slot = Number(h.part[4]); return 'move'; }, 'hover'); }
  }
  function menuClick(e) {
    if (capturing) { cancelCapture(); return; }
    const m = activeMenu(), p = framePoint(e), h = m && m.hit(p.x, p.y);
    if (!h) { if (screen instanceof MainMenu) screen.wake(); return; }
    unlockAudio();
    stayPaused();
    menuDo((mm) => {
      mm.select(h.index);
      const row = mm.row;
      if (h.part === 'left') return changeCue(row, mm.change(-1));
      if (h.part === 'right') return changeCue(row, mm.change(1));
      if (h.part.startsWith('slot')) mm.slot = Number(h.part[4]);
      return activateCue(row, mm.activate());
    }, 'click');
  }
  // Gamepad on a menu: D-pad or stick moves, A chooses, B goes back, Start resumes a pause (and chooses
  // on the main menu).
  function menuPad(p) {
    stayPaused();                                   // any press on a menu stops an auto-resume countdown
    if (capturing) { if (p.back) cancelCapture(); return; }
    if (p.up) menuDo(moveBy(-1), 'pad'); if (p.down) menuDo(moveBy(1), 'pad');
    if (p.left) menuDo(changeBy(-1), 'pad'); if (p.right) menuDo(changeBy(1), 'pad');
    if (p.accept || p.fire) menuDo(activateRow, 'pad');
    else if (p.back) { if (goBack()) uiCue('back', 'pad'); }
    else if (p.pause) { if (paused) { resume(); uiCue('back', 'pad'); } else if (activeMenu() === mainMenu) menuDo(activateRow, 'pad'); }
  }

  // Gamepad: read every animation frame, whatever the screen.
  let padStatusText = 'No gamepad found. Press a button on it to wake it.';
  function pollPad() {
    const nav = win.navigator;
    if (!nav || !nav.getGamepads) return;
    let pads;
    try { pads = nav.getGamepads(); } catch { return; }
    const r = gamepad.read(pads);
    if (r.event === 'connected') { padStatusText = `Gamepad - ${gamepad.id}${gamepad.standard ? '' : ' (not the standard layout - buttons may differ)'}.`; if (top() && top().menu === menus.gamepad) draw(); }
    // Lost, or another controller took over: pause as for a disconnect; the new one's held buttons and
    // stick are ignored until released (gamepad.mjs).
    if (r.event === 'disconnected' || r.event === 'replaced') {
      const why = r.event === 'disconnected' ? 'The gamepad was disconnected.' : `The gamepad changed (now ${gamepad.id}).`;
      padStatusText = why;
      if (screen && !paused && !top()) pause(why, 'pad');
    }
    // Not focused (another window, a hidden tab): the pad does nothing, and whatever is held now
    // must be let go before it counts again.
    const focused = pageActive();
    if (!focused) gamepad.clear();
    const p = r.pressed, any = Object.values(p).some(Boolean);
    if (gate) { if (focused && any) passGate(); input.setPad({}); return; }
    if (screen instanceof MainMenu && screen.demo && !top()) { if (focused && any) mainWake(); input.setPad({}); return; }
    if (scoresUp()) {
      if (focused && any) {
        if (p.up) scoresDo(() => scoreBoard.scroll(-1), -1, 'pad'); if (p.down) scoresDo(() => scoreBoard.scroll(1), 1, 'pad');
        if (p.left) scoresDo(() => switchTable(-1), 0, 'pad'); if (p.right) scoresDo(() => switchTable(1), 0, 'pad');
        if (p.back) closeScores('pad'); else screen.wake();
      }
      input.setPad({});
      return;
    }
    if (activeMenu()) {
      if (focused && !suspendBusy && any) menuPad(p);
      input.setPad({});
      return;
    }
    const h = r.held, running = focused && screen instanceof Game && !paused;
    input.setPad(running ? { left: h.left, right: h.right, fire: h.fire } : {});
    // The level select moves the way the press points, whatever the gameplay steering direction (M6 review).
    for (const a of padRoute(p, { screen: screenKind(), paused, panel: false, focused, reverseKeys: false })) {
      if (a.action === 'pause') pause('Gamepad pause pressed.', 'user');
      else if (a.action === 'start') pending.start = true;
      else if (a.action === 'quit') pending.quit = true;
      else if (a.action === 'scroll') pending.scroll += a.dir;
      else if (a.action === 'ring') input.mouseMove(a.dx, 0);
      else if (a.action === 'click') pending.click = true;
      else if (a.action === 'key') pending.keys.push(a.key);
    }
    if (running) {
      if (p.zap) input.padZap();
      if (p.fire) input.padFirePress();
    }
  }
  const screenKind = () => (screen instanceof Game ? 'game' : screen instanceof GameOver ? 'gameover' : screen instanceof LevelSelect ? 'select' : screen instanceof TitleSequence ? 'title' : 'none');

  // ---- the main menu (M6B, owner direction): rows under the logo -----------------------------------
  let mainConsumed = false;
  const mainMenu = new PauseMenu([], { title: null, top: 336, labelX: 200, valueX: 330 });
  mainMenu.hint = 'ARROWS OR MOUSE - ENTER CHOOSES';
  mainMenu.name = 'main';
  // A suspended run for the current mode that can be resumed (checked as the settings list does).
  let mainRowsText = null;                         // the suspended-run text the rows were built from
  function resumable() {
    const m = modeName(), got = storage.loadSuspended(m);
    mainRowsText = got.text ?? null;
    if (review || got.text === null || got.text === undefined || got.unreadable) return null;
    return checkRecord(got.value, m, dataHash()).record ? { mode: m, text: got.text } : null;
  }
  function refreshMainRows() {
    const rows = [
      { id: 'start', label: 'START GAME', act: () => { unlockAudio(); audio.resume(); capture(); toSelect(); draw(); } },
      { id: 'mode', label: 'MODE', values: [[0, 'ARCADE'], [1, 'PRACTICE']], get: () => settings.restart, set: (v) => { settings.restart = v; applySettings(); } },
    ];
    const r = resumable();
    if (r) rows.push({ id: 'resume', label: 'RESUME SUSPENDED RUN', act: () => resumeSuspended(r.mode, r.text) });
    rows.push({ id: 'scores', label: 'HIGH SCORES', act: () => openScores() });
    rows.push({ id: 'settings', label: 'SETTINGS', act: () => openSettings() });
    mainMenu.setRows(rows);
  }
  function mainWake() { if (!(screen instanceof MainMenu)) return; if (screen.demo) { screen.stopDemo(); draw(); } screen.wake(); }
  // High Scores (PMO review): up / down (W / S, wheel, D-pad) scroll, Page Up / Down, Home / End jump;
  // left / right (A / D, the header's arrows) switch Arcade / Practice; Escape, Q or gamepad B go back.
  let scoreBoard = null;
  function openScores() {
    scoreBoard = new ScoreBoard(records.scores, modeName());
    screen.showScores();
    brand.step(null);                              // the mark belongs to the menu view
    canvas.style.cursor = 'default';
    menuLive.textContent = scoreBoard.describe() + ' Escape goes back.';
    draw();
  }
  function closeScores(via = 'key') {
    if (!(screen instanceof MainMenu)) return;
    uiCue('back', via);
    screen.showMenu();
    menuLive.textContent = 'Main menu. ' + mainMenu.describe();
    draw();
  }
  // step: -1 / 1 for a scroll by one (announce the entry that came into view), else the whole page.
  // fn returns true if the list moved (a move sound), 'change' for the other table or a setting.
  function scoresDo(fn, step = 0, via = 'key') {
    screen.wake();
    const moved = fn();
    if (!scoresUp()) return;
    if (moved) uiCue(moved === 'change' ? 'change' : 'move', via);
    if (!step) menuLive.textContent = scoreBoard.describe();
    else if (moved) menuLive.textContent = scoreBoard.describeStep(step);
    else menuLive.textContent = step < 0 ? 'Top of the table. ' + scoreBoard.describeStep(-1) : 'End of the table. ' + scoreBoard.describeStep(1);
    draw();
  }
  const switchTable = (dir) => { scoreBoard.switchTable(dir); return 'change'; };
  function scoresKey(e) {
    const r = menuKeyAction(keyEvent(e), actionForKey(settings.keys, e.code));
    if (r.action === 'browser') return;
    unlockAudio();
    let a = r.action;
    const via = e.repeat ? 'repeat' : 'key';
    if (a === 'other') {
      const jumps = { PageDown: SCORES_VISIBLE - 1, PageUp: 1 - SCORES_VISIBLE, End: 99, Home: -99 };
      if (e.code === 'KeyQ') a = e.repeat ? 'ignore' : 'back';
      else if (Object.hasOwn(jumps, e.code)) { e.preventDefault(); scoresDo(() => scoreBoard.scroll(jumps[e.code]), 0, via); return; }
    }
    if (r.prevent || a === 'back') e.preventDefault();
    switch (a) {
      case 'up': scoresDo(() => scoreBoard.scroll(-1), -1, via); break;
      case 'down': scoresDo(() => scoreBoard.scroll(1), 1, via); break;
      case 'left': scoresDo(() => switchTable(-1), 0, via); break;
      case 'right': scoresDo(() => switchTable(1), 0, via); break;
      case 'back': closeScores(); break;
      case 'toggle': scoresDo(() => { toggleRenderer(); return 'change'; }, 0, via); break;
      case 'volume': scoresDo(() => (volumeKey(r.dir) ? 'change' : false), 0, via); break;
      default: screen.wake(); break;
    }
  }

  // ---- sound ----------------------------------------------------------------------------------
  function audioStateText() {
    const s = audio.state;
    return s === 'unavailable' ? 'No sound in this browser (Web Audio missing).'
      : s === 'failed' ? 'Sound could not be started in this browser.'
        : s === 'locked' ? 'Sound starts with the first click or key.'
          : settings.muted ? 'Sound muted.' : `Sound on (volume ${settings.masterVolume}).`;
  }
  function unlockAudio() { audio.unlock(); }
  // Original -/+ keys: the volume in eight steps (SKVolume 0..8), here the master volume.
  function volumeKey(dir) {
    const v = settings.masterVolume;
    settings.masterVolume = dir < 0 ? [...VOLUME_STEPS].reverse().find((x) => x < v) ?? 0 : VOLUME_STEPS.find((x) => x > v) ?? 100;
    applySettings();
    return settings.masterVolume !== v;
  }
  // The start prompt's click or key (or a gamepad button, which may not start the sound): sound starts,
  // then the menu runs from its first step. The input does nothing else.
  function passGate() {
    if (!gate) return;
    gate = false;
    unlockAudio();
    acc = 0; last = null;
    canvas.focus();
    menuLive.textContent = 'Main menu. ' + mainMenu.describe();
    describe(); draw();
  }
  // A menu or start-up sound (M6C, audio/uicues.mjs). Nothing plays for a hidden page; the engine
  // drops whatever cannot play now (sound not started, suspended in the background, muted).
  function uiCue(name, via = 'key', startup = false, note = null) {
    if (doc.hidden) { audio.uiTrace.push({ t: null, cue: name, via, result: 'skipped (page hidden)' }); return false; }
    return audio.cue(name, { via, startup, note });
  }

  // ---- drawing --------------------------------------------------------------------------------
  function resize() {
    // Redux draws more per line, so it caps the backing store: at most 2x the CSS size and about
    // 8 million pixels. Classic keeps the full device resolution, as before. The menus are always Redux.
    const redux = display.reduxShown || !(screen instanceof Game), r = canvas.getBoundingClientRect();
    let dpr = win.devicePixelRatio || 1;
    if (redux) dpr = Math.min(dpr, 2, Math.sqrt(8.3e6 / Math.max(1, r.width * r.height)));
    const w = Math.max(320, Math.round(r.width * dpr)), h = Math.max(240, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    draw();
  }
  // Screens drawn as menus, in the selected Redux appearance whatever the gameplay renderer: the main menu
  // (not its demos, which are gameplay), the level select and the game over / name entry.
  const menuScreen = (sc) => (sc instanceof MainMenu ? !sc.demo : sc instanceof LevelSelect || sc instanceof GameOver);
  // The whole picture: the screen, the title mark, the menu that is up and the toast. look ('classic' or
  // 'A' / 'B' / 'C'): draw the screen as that renderer (evidence), else as its kind wants it.
  // M7: the fraction of the current step that has passed (0 just after a step, towards 1 when the next
  // is due); 0 whenever the screen is not running, so a pause shows the game exactly as it is.
  function presentAlpha(now) {
    if (!screen || !running() || last === null) return 0;
    return Math.min(0.999, Math.max(0, (acc + (now - last)) / (screen.stepTicks() * TICK_MS)));
  }
  // The record the next real step would get if nothing else happened first (the twin's step; the mouse
  // preview). Only a real step takes input.
  function nextRecord() {
    const r = input.peek();
    if (!settings.wheel) r.wheel = 0;
    return r;
  }
  // The shell backdrop moves on its own (a Redux backdrop with motion): worth a frame between steps.
  const backdropMoves = () => display.reduxBackground !== 'black' && !display.reduxOptions().reduced && display.reduxOptions().backgroundMotion > 0;
  // The screen as presented now, for display.draw (null: draw it as it is).
  function presentedView(now) {
    if (presenter.mode === 'step' || !screen || !running()) return null;   // paused or under a menu: the game as it is
    const alpha = presentAlpha(now), game = ProductionDisplay.gameOf(screen);
    if (!game) {
      if (!alpha || !backdropMoves()) return null;
      const v = Object.create(screen), k = presenter.mode === 'interp' ? alpha - 1 : alpha;
      if (typeof screen.stepCount === 'number') v.stepCount = screen.stepCount + k;
      return { screen: v, game: null, trace: null, offset: k };
    }
    const mouse = presenter.mode === 'smooth' && game === screen && running() && !top() ? previewShip(game, nextRecord()) : null;
    const f = presenter.frame(game, alpha, mouse);
    if (!f) return null;
    let v = f.game;
    if (game !== screen) { v = Object.create(screen); v.demo = f.game; if (typeof screen.stepCount === 'number') v.stepCount = screen.stepCount + f.offset; }
    return { screen: v, game: f.game, trace: f.trace, offset: f.offset, ship: f.ship };
  }
  // The ship as drawn (its outline in the presented display list), for the mouse-to-ship latency.
  function shipSignature(g) {
    const pa = presenter.live(screen) && presenter.cur.trace ? presenter.cur.trace.actors.find((a) => a.kind === 'Player') : null;
    if (!pa) return g.hero.rawpos;
    let h = 0;
    for (let i = pa.start; i < pa.end; i++) h += g.dl.lines[i] * ((i % 7) + 1);
    return h;
  }
  function drawOn(c, { advanced = false, look = null, menus: withMenus = true, now = win.performance.now() } = {}) {
    const appearance = look && look !== 'classic' ? look : settings.appearance;
    if (gate) {                                    // the start prompt alone, dead centre, on the menu's backdrop
      display.draw(c, screen, { overlay: null, advanced, as: 'redux', appearance });
      const list = [], scale = 4;
      textLines(GATE_TEXT, 320 - (GATE_TEXT.length * (scale * 3 + 3)) / 2, 248, scale, list, 636);
      display.drawPauseMenu(c, screen, { title: list }, { dim: false, as: 'redux', appearance });
      return;
    }
    if (screen) {
      const as = look ? (look === 'classic' ? 'classic' : 'redux') : menuScreen(screen) ? 'redux' : undefined;
      const view = look ? null : presentedView(now);
      display.draw(c, screen, { overlay: screen instanceof TitleSequence || (screen instanceof MainMenu && !screen.demo && screen.view === 'menu') ? brand.lines : null, advanced, as, appearance: look ? appearance : as === 'redux' ? settings.appearance : undefined, view });
      if (!look && screen instanceof Game) pstats.ship(screen, shipSignature(view ? view.game : screen), now);
      if (!look && pstats.sampling) pstats.lastSig = pictureSignature(view ? view.screen : screen);
    } else { c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#000'; c.fillRect(0, 0, c.canvas.width, c.canvas.height); }
    if (!withMenus) return;
    const m = activeMenu();
    if (scoresUp()) display.drawPauseMenu(c, screen, scoreBoard.lines(), { dim: false, as: 'redux', appearance });
    else if (m) display.drawPauseMenu(c, screen, m.lines(), { dim: !!screen && !(screen instanceof MainMenu), as: 'redux', appearance });
    if (toastText) {
      const text = vectorText(toastText), list = [];
      textLines(text, Math.max(4, 632 - text.length * 9), 22, 2, list, 636);
      display.drawPauseMenu(c, screen, { message: list }, { dim: false, as: 'redux', appearance });
    }
  }
  function draw(advanced = false) { drawOn(ctx, { advanced }); }

  function resume() {
    if (suspendBusy) return;                       // a suspend or a restore is being checked
    if (resumeTimer) { win.clearTimeout(resumeTimer); resumeTimer = null; }
    clearMenus();
    paused = false; pausedBy = null; input.clear(); gamepad.clear(); acc = 0; last = null;
    unlockAudio(); audio.resume(); canvas.focus(); capture(); describe(); draw();
  }
  // Optional auto-resume: only after a pause caused by the window or tab, one second after it is back,
  // and only if nothing else has happened meanwhile; held input is cleared as for a manual resume.
  // It only ever closes the pause menu itself: never a confirmation, a status screen or a key being
  // changed. Anything done on a menu during the second (stayPaused) stops it for good.
  const AUTO_RESUME_NOTE = 'Resuming in one second - Esc stays paused';
  const onlyPauseMenu = () => stack.length === 1 && (stack[0].menu === pauseMenu || stack[0].menu === shortPause) && !suspendBusy && !capturing;
  function maybeAutoResume() {
    if (!settings.autoResume || !paused || pausedBy !== 'focus' || resumeTimer || doc.hidden || !onlyPauseMenu()) return;
    top().menu.message = AUTO_RESUME_NOTE; menuLive.textContent = 'Resuming in one second. Escape stays paused.'; draw();
    resumeTimer = win.setTimeout(() => {
      resumeTimer = null;
      if (!paused || pausedBy !== 'focus') return;
      if (!onlyPauseMenu()) { stayPaused(true); return; }   // something is open over the pause menu: stay
      if (!doc.hidden && doc.hasFocus()) resume();          // (focus gone again: the next return tries again)
    }, 1000);
  }
  // The player is using a menu (or Escape during the countdown): the pause is theirs now, so nothing
  // resumes by itself until the next focus loss; the pause menu says so in place of the countdown note.
  // True if a countdown was stopped.
  function stayPaused(force = false) {
    if (!resumeTimer && !force) { if (paused && pausedBy === 'focus') pausedBy = 'user'; return false; }
    if (resumeTimer) { win.clearTimeout(resumeTimer); resumeTimer = null; }
    if (paused && pausedBy === 'focus') pausedBy = 'user';
    const base = stack[0] && stack[0].menu;
    if (base && base.message === AUTO_RESUME_NOTE) { base.message = 'Staying paused'; if (base === activeMenu()) menuLive.textContent = 'Staying paused.'; draw(); }
    return true;
  }

  function describe() {
    const prefix = review ? `Review start (level ${review.level}${review.seed !== null ? ', seed ' + review.seed : ''}): not recorded. ` : '';
    const m = settings.restart ? 'Practice' : 'Arcade';
    if (screen instanceof Game) {
      note.textContent = prefix + `${m} · level ${screen.level.lvNumber}` + (screen.level.doomsday === 1 ? ' · doomsday level' : '');
    } else if (screen instanceof LevelSelect) note.textContent = `${m} · choose a starting level: move the mouse, wheel or arrow keys; click or any key starts; Q or Return goes back`;
    else if (screen instanceof TitleSequence) note.textContent = `${m} · click or press a key to choose a starting level`;
    else if (screen instanceof MainMenu && gate) note.textContent = 'Click or press any key to begin (it starts the sound)';
    else if (screen instanceof MainMenu) note.textContent = `${m} · main menu: arrow keys, mouse or gamepad choose; Enter, a click or A selects; Escape goes back`;
    else if (screen instanceof GameOver) note.textContent = `${m} · game over`;
    else note.textContent = prefix;
  }

  function capture() {
    if (captureFailed || !canvas.requestPointerLock) return;
    try {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { captureFailed = true; });
    } catch { captureFailed = true; }
  }

  // ---- screens --------------------------------------------------------------------------------
  // The main menu (M6B, owner direction): where the game opens, and where a game, the level select's
  // back and a suspended run return to.
  function toMainMenu() {
    if (doc.pointerLockElement === canvas) { doc.exitPointerLock(); hoverArmed = false; hoverFrom = null; }   // the menu's rows want the pointer
    screen = new MainMenu(data, { rngSeed: freshSeed(), restart: settings.restart, scoreTable: records.scores[modeName()] });
    brand.step(null);
    mainMenu.index = 0; refreshMainRows();
    mainMenu.message = pendingNote; pendingNote = '';
    canvas.style.cursor = 'default';
    resize();
    describe();
  }
  function toSelect() {
    screen = new LevelSelect(data, { restart: settings.restart, highestLastLevel: arcadeLimit(progress, sessionHighest, settings.progression), saved: records.saved[modeName()], memory: selectMemory });
    canvas.style.cursor = '';
    describe();
  }
  function toGame(level, saved) {
    const seed = review && review.seed !== null ? review.seed : freshSeed();
    screen = new Game(data, { seed, startLevel: level, options: { ...options }, restart: settings.restart, scoreTable: records.scores[modeName()], savedGame: saved ? records.saved[modeName()] : null });
    replay = { seed, startLevel: level, saved: saved ? { ...records.saved[modeName()] } : null, restart: settings.restart, options: { ...screen.options }, optionChanges: [], steps: [], assists: { autofire: settings.autofire },
      scoreTable: records.scores[modeName()].map((e) => ({ ...e })) };   // the table this game was given (it shows the score to beat)
    run = { id: newRunId(), startLevel: saved ? records.saved[modeName()].lvnum : level, level, saved, restart: settings.restart, steps: 0, assisted: settings.autofire !== 'off', ended: false };
    entranceFor = screen;
    canvas.style.cursor = '';
    resize();
    describe();
  }
  function toGameOver(game) {
    endRun(game);
    screen = new GameOver(data, { score: game.hero.score, restart: settings.restart, table: records.scores[modeName()], rngSeed: freshSeed() });
    resize();
    describe();
  }
  function gameOverDone(go) {
    if (go.rank < 51) {
      records.scores[modeName()] = go.table;
      if (!storage.saveRecords(records)) pendingNote = 'Scores could not be stored in this browser.';
    }
    toMainMenu();
  }

  // A review start (?level, ?seed): a notice with Start (pointer capture and sound need the click), and
  // the same after its game is over. No menus, tables or progress.
  function reviewNotice(title, text, label) {
    screen = null;
    clearMenus();
    const m = new PauseMenu([{ id: 'start', label, act: () => begin() }], { title, top: 200, labelX: 250, body: [text] });
    m.hint = 'ENTER OR CLICK';
    m.name = 'review';
    push(m, () => {});
  }
  function begin() {
    unlockAudio();
    audio.resume();
    clearMenus();
    paused = false;
    input.clear();
    acc = 0; last = null;
    canvas.focus();
    capture();
    toGame(review.level, false);
    describe(); draw();
  }

  // by: 'user' (P, Escape, a button), 'focus' (window or tab), 'pad' (gamepad lost), 'capture'.
  function pause(reason, by = 'user') {
    if (paused || top() || !screen) return;
    if (screen instanceof MainMenu) return;          // the main menu has nothing to pause (a demo just goes on)
    paused = true;
    pausedBy = by;
    input.clear();
    gamepad.clear();
    acc = 0; last = null;
    dragging = false;
    if (doc.pointerLockElement === canvas) doc.exitPointerLock();
    audio.suspend();                               // stop now; nothing is kept to play later
    openPauseMenu(by === 'user' ? '' : reason.replace(/\.$/, ''));
    draw();
  }

  // One step of whichever screen is up. Inputs that only mean "a press happened" are consumed here.
  function stepScreen() {
    const stepped = screen, ticks = screen.stepTicks(), watched = ProductionDisplay.gameOf(stepped), frameBefore = watched ? watched.frameCounter : null;
    // M7: what this step drew and which object drew it, for the frames presented until the next one
    // (recorded only; the game never reads it).
    const { result, ids, grid } = watched ? presenter.identity.step(watched, () => display.track(stepped, stepOne)) : { result: display.track(stepped, stepOne), ids: null, grid: null };
    if (watched && watched.frameCounter !== frameBefore) presenter.stepped(watched, display.studyTrace, ids, grid);
    if (stepped instanceof TitleSequence) brand.step(stepped.demo ? null : stepped);
    else if (stepped instanceof MainMenu) stepped.stepMark(brand);
    // After the step; the game never sees this. The level select's own sound (the original plays PhazerIn,
    // the shot, as a level is chosen) is not played (owner ruling 2026-12-21): the game's entrance starts
    // in silence until the M6C entrance sound. The level select still makes the call (shell unchanged).
    audio.handle(stepped instanceof LevelSelect ? [] : stepped.sounds, audioClock);
    audioClock += ticks / 60.15;
    // M6C: the lightning crack on the step REDUX first draws on this main menu (once: not again when
    // the mark returns after the settings, High Scores or a demo), and one entrance sound on the step
    // the game's first field starts to ride in. Due now or never.
    if (stepped instanceof MainMenu && crackFor !== stepped && brand.lines.length) {
      crackFor = stepped;
      uiCue('crack', 'auto', true, { sinceSwept: stepped.sinceSwept, sweptAt: stepped.justSwept, step: stepped.stepCount });
    }
    if (stepped === entranceFor) {
      if (fieldRidingIn(stepped)) { entranceFor = null; uiCue('entrance', 'auto', true, { level: stepped.level.lvNumber, fieldDistance: stepped.fieldDistance, frame: stepped.frameCounter }); }
      else if (stepped.phase !== 'intro') entranceFor = null;
    }
    return result;
  }
  function stepOne() {
    const presses = pending;
    pending = { start: false, quit: false, click: false, keys: [], scroll: 0 };
    if (screen instanceof Game) {
      const record = input.take(), level = screen.level.lvNumber;
      if (!settings.wheel) record.wheel = 0;
      if (run) run.steps++;
      replay.steps.push(packInput(record));
      screen.step(record);
      if (screen.level.lvNumber !== level) describe();
      if (screen.level.lvNumber > level && screen.phase !== 'over') checkpointLevel(screen);
      if (screen.phase === 'over') {
        if (doc.pointerLockElement === canvas) doc.exitPointerLock();
        if (review) {
          paused = false;
          reviewNotice('REVIEW GAME OVER', `Score ${screen.hero.score}, level ${screen.level.lvNumber}. Review starts are not recorded.`, 'PLAY AGAIN');
          return 'stop';
        }
        toGameOver(screen);
      }
      return null;
    }
    const raw = input.take();
    if (screen instanceof MainMenu) {               // its rows act at once (menu input)
      screen.step({ counting: pageActive() });      // no idle count, so no demo, while unfocused (PMO review)
      // Besides the storage event, check the slot once a second: some browsers do not deliver the event
      // between tabs reliably. The Resume row is rebuilt only when the stored text has changed.
      if (screen instanceof MainMenu && screen.stepCount % 20 === 0) {
        const got = storage.loadSuspended(modeName());
        if ((got.text ?? null) !== mainRowsText) { refreshMainRows(); if (top() && top().menu === menus.suspended) menus.suspended.refresh(); draw(); }
      }
      return null;
    }
    if (screen instanceof TitleSequence) {
      const r = screen.step({ start: presses.start || presses.click, quit: presses.quit });
      if (r === 'start') toSelect();
      else if (r === 'quit') toMainMenu();
      return null;
    }
    if (screen instanceof LevelSelect) {
      const scroll = presses.scroll + Math.sign(raw.wheel);
      const r = screen.step({ mx: raw.mx, scroll, choose: presses.click || presses.start, cancel: presses.quit });
      if (r === 'cancel') toMainMenu();
      else if (r && r.level) toGame(r.level, r.saved);
      return null;
    }
    if (screen instanceof GameOver) {
      const key = presses.keys.find((k) => k.length === 1);
      const r = screen.step({
        any: presses.click || presses.start || presses.keys.length > 0, mx: raw.mx + raw.wheel * 20 / 8, click: presses.click,
        key, enter: presses.keys.includes('Enter'), backspace: presses.keys.includes('Backspace'),
      });
      if (r === 'done') gameOverDone(screen);
    }
    return null;
  }

  let infoShown = '';
  function showInfo() {
    if (!settings.hudInfo || !(screen instanceof Game)) { if (infoShown) { info.textContent = ''; infoShown = ''; } return; }
    const L = screen.level, z = L.plSuperZaps, t = `Enemies left: ${Math.max(0, L.totalCount)} · Superzapper: ${z > 0 ? 'ready' : z === 0 ? 'weak zap left' : 'used'}`;
    if (t !== infoShown) { info.textContent = t; infoShown = t; }
  }

  // The main menu keeps running under its settings menus (no logo, no demo countdown); anything else
  // stops while a menu is up.
  const running = () => !!screen && !paused && !gate && (!top() || screen instanceof MainMenu);
  // The step timing below is unchanged by M7: the same accumulator, the same steps at the same moments.
  // What M7 adds is only when the picture is drawn: in 'step', on the frames that took a step (as
  // before); in 'smooth' and 'interp', on every display frame the cadence allows while something moves.
  function frame(now) {
    pollPad();
    const dt = lastFrameAt === null ? 0 : now - lastFrameAt;
    lastFrameAt = now;
    let steps = 0, drawn = false, cost = 0;
    if (running()) {
      if (last === null) last = now;
      acc += now - last;
      last = now;
      while (running() && acc >= screen.stepTicks() * TICK_MS && steps < MAX_STEPS_PER_FRAME) {
        acc -= screen.stepTicks() * TICK_MS;
        steps++;
        if (stepScreen() === 'stop') break;
      }
      if (steps >= MAX_STEPS_PER_FRAME) acc = 0;
      if (presenter.mode === 'step') {
        if (steps) { const t0 = win.performance.now(); draw(true); cost = win.performance.now() - t0; drawn = true; showInfo(); }
      } else {
        if (steps) { advancedPending = true; if (presenter.mode === 'smooth' && running()) presenter.speculate(nextRecord()); }
        const due = cadence.tick(dt), moving = !!ProductionDisplay.gameOf(screen) || backdropMoves();
        if (cadence.stepLocked ? advancedPending : due && (moving || advancedPending)) {
          const t0 = win.performance.now();
          drawOn(ctx, { advanced: advancedPending, now });
          cost = win.performance.now() - t0; drawn = true; advancedPending = false;
          cadence.drew(cost);
        }
        if (steps) showInfo();
      }
      // Decorative fallback: the frame interval while a Redux appearance runs (never the game's speed).
      if (screen instanceof Game && display.reduxShown && settings.decorFallback === 'auto' && budgetLast !== null && frameBudget.feed(now - budgetLast)) {
        display.lite = true; showToast('Redux decorations lightened for speed');
      }
      budgetLast = now;
    } else { budgetLast = null; frameBudget.reset(); }
    pstats.frame(now, drawn, cost, steps, drawn && pstats.sampling ? pstats.lastSig : null);
    if (statsBox && now - statsShownAt > 250) { statsShownAt = now; showStats(); }
    win.requestAnimationFrame(frame);
  }

  // M7 comparison tool: F9 cycles the presentation (20 Hz original, Smooth, Interpolated), F10 shows
  // the frame pacing and input latency measured on this page. Neither is stored or bound to anything.
  function cyclePresent() {
    const mode = PRESENT_MODES[(PRESENT_MODES.indexOf(presenter.mode) + 1) % PRESENT_MODES.length];
    setPresent(mode);
    showToast('Presentation: ' + PRESENT_NAMES[mode]);
  }
  function setPresent(mode) {
    presenter.mode = presentMode(mode);
    presenter.next = null; presenter.pairNext = null; presenter.pairPrev = null;
    if (presenter.mode === 'smooth' && running()) presenter.speculate(nextRecord());
    cadence.reset(); pstats.clear(); advancedPending = false;
    draw();
  }
  function toggleStats() {
    if (statsBox) { statsBox.remove(); statsBox = null; return; }
    statsBox = doc.createElement('div');
    statsBox.id = 'present-stats';
    statsBox.setAttribute('aria-hidden', 'true');
    Object.assign(statsBox.style, { position: 'fixed', left: '8px', top: '8px', zIndex: 20, pointerEvents: 'none', font: '12px/1.4 ui-monospace, Menlo, monospace', color: '#9fe', background: 'rgba(0,0,0,0.72)', padding: '6px 8px', whiteSpace: 'pre', borderRadius: '4px' });
    doc.body.appendChild(statsBox);
    showStats();
  }
  function showStats() {
    const s = pstats.summary(), f = (v, d = 1) => (v === null || v === undefined ? '-' : v.toFixed(d));
    statsBox.textContent = `${PRESENT_NAMES[presenter.mode]}  (F9 switches, F10 hides)\n`
      + `display ${f(1000 / cadence.refreshMs, 0)} Hz, drawing ${cadence.stepLocked ? 'once a game step (too slow for more)' : cadence.divisor === 1 ? 'every frame' : 'every ' + cadence.divisor + ' frames'}\n`
      + `pictures ${f(s.fps)}/s, game steps ${f(s.stepsPerSecond, 2)}/s\n`
      + `gap between pictures ${f(s.gapMean)} ms (sd ${f(s.gapSd)}, p95 ${f(s.gapP95)}, max ${f(s.gapMax)})\n`
      + `draw cost p50 ${f(s.costP50)} ms, p95 ${f(s.costP95)} ms\n`
      + `mouse to ship p50 ${f(s.latencyP50)} ms, p95 ${f(s.latencyP95)} ms (${s.latencyN} moves)`;
  }

  // ---- controls -------------------------------------------------------------------------------
  // Another tab stored, replaced or removed a suspended run: the main menu's Resume row and the settings
  // list follow (PMO review). Resuming still acts only on the exact record shown, under the lock.
  win.addEventListener('storage', (e) => {
    if (e.key !== null && !String(e.key).startsWith(SUSPEND_KEY_PREFIX)) return;
    if (suspendBusy) return;
    if (top() && top().menu === menus.suspended) menus.suspended.refresh();
    if (screen instanceof MainMenu) refreshMainRows();
    draw();
  });
  if (motionQuery && motionQuery.addEventListener) motionQuery.addEventListener('change', (e) => { systemReducedMotion = e.matches; applyDisplay(); draw(); });

  canvas.addEventListener('mousedown', (e) => {
    if (credits.open) return;
    if (gate) { e.preventDefault(); mainConsumed = true; passGate(); return; }
    if (suspendBusy) { e.preventDefault(); return; }
    if (scoresUp()) {
      e.preventDefault(); unlockAudio(); mainConsumed = true;
      const p = framePoint(e), side = e.button === 0 && scoreBoard.hit(p.x, p.y);
      if (side) scoresDo(() => switchTable(side === 'left' ? -1 : 1), 0, 'click'); else screen.wake();
      return;
    }
    if (screen instanceof MainMenu && screen.demo && !top()) { e.preventDefault(); unlockAudio(); mainConsumed = true; mainWake(); return; }
    if (activeMenu()) { e.preventDefault(); mainConsumed = true; if (e.button === 0) menuClick(e); else if (screen instanceof MainMenu) screen.wake(); return; }
    if (paused || !screen) return;
    e.preventDefault();
    unlockAudio();
    canvas.focus();
    if (settings.mouseButtons[e.button] === 'pause') { pause('Mouse pause button pressed.', 'user'); return; }
    if (e.button === 0 && doc.pointerLockElement !== canvas) { dragging = true; capture(); }
    if (screen instanceof Game) input.mouseDown(e.button);
  });
  win.addEventListener('mouseup', (e) => {
    if (e.button === 0) dragging = false;
    input.mouseUp(e.button);                       // always: a button let go on another screen is up
    if (mainConsumed) { mainConsumed = false; return; }   // a menu took this click on mousedown
    if (!(screen instanceof Game) && screen && !paused && !top() && e.button === 0) pending.click = true;   // mouseUp starts, chooses, picks
  });
  doc.addEventListener('mousemove', (e) => {
    if (activeMenu() || scoresUp() || (screen instanceof MainMenu)) {
      if (e.target === canvas && activeMenu() && !suspendBusy) menuHover(e);
      else if (screen instanceof MainMenu) screen.wake();
      return;
    }
    if (paused || !screen) return;
    if (doc.pointerLockElement === canvas || dragging) {
      input.mouseMove(e.movementX, e.movementY);
      if (screen instanceof Game && (e.movementX || e.movementY)) pstats.input(e.timeStamp);
    }
  });
  canvas.addEventListener('wheel', (e) => {
    if (scoresUp()) { e.preventDefault(); if (e.deltaY) scoresDo(() => scoreBoard.scroll(Math.sign(e.deltaY)), Math.sign(e.deltaY), 'wheel'); return; }
    if (screen instanceof MainMenu && screen.demo && !top()) { e.preventDefault(); mainWake(); return; }
    if (activeMenu()) { e.preventDefault(); if (e.deltaY && !suspendBusy && !capturing) { stayPaused(); menuDo(moveBy(Math.sign(e.deltaY)), 'wheel'); } return; }
    if (paused || !screen) return;
    e.preventDefault();
    if (!settings.wheel && screen instanceof Game) return;
    input.wheelNotches(e.deltaMode === 1 ? e.deltaY / 3 : e.deltaY / 100);
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('auxclick', (e) => e.preventDefault());

  // The order of the rules is in routing.mjs keyRoute (and menuKeyAction): browser shortcuts first, always.
  win.addEventListener('keydown', (e) => {
    if (credits.open) return;                       // the credits window takes its own keys (Escape closes it)
    // A page control below the playfield (the credits button) has the keyboard focus: its keys are its own.
    if (e.target && e.target !== canvas && e.target.closest && e.target.closest('footer')) return;
    if (e.key === 'Meta') input.releaseKeys();      // macOS: no key-up arrives for keys let go while Cmd is down
    // M7 comparison tool: F9 and F10 are reserved keys (never bound), so they never reach a game action.
    if ((e.code === 'F9' || e.code === 'F10') && !(e.ctrlKey || e.altKey || e.metaKey) && !capturing) {
      e.preventDefault(); if (!e.repeat) { if (e.code === 'F9') cyclePresent(); else toggleStats(); } return;
    }
    if (gate) {                                     // any key but browser shortcuts, modifiers and Tab
      if (e.ctrlKey || e.altKey || e.metaKey || ['Meta', 'Control', 'Alt', 'Shift', 'Tab', 'CapsLock'].includes(e.key)) return;
      e.preventDefault(); if (!e.repeat) passGate(); return;
    }
    if (capturing) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault(); e.stopPropagation(); captureKey(e); return;
    }
    if (suspendBusy) { if (!(e.ctrlKey || e.altKey || e.metaKey)) e.preventDefault(); return; }   // a status screen: nothing changes
    if (screen instanceof MainMenu && screen.demo && !top()) {
      if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt' || e.ctrlKey || e.altKey || e.metaKey) return;
      unlockAudio(); e.preventDefault(); if (!e.repeat) mainWake(); return;
    }
    if (scoresUp()) { scoresKey(e); return; }
    if (activeMenu()) {
      if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt') return;   // they cannot be bound
      menuKey(e); return;
    }
    const active = !!screen && !paused && !top();
    const bound = actionForKey(settings.keys, e.code);
    const r = keyRoute({ code: e.code, key: e.key, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat, inField: false },
      { capturing: false, resumePending: !!resumeTimer, screen: screenKind(), active, bound, reverseKeys: false });
    if (r.prevent) e.preventDefault();
    if (r.route === 'browser' || r.route === 'ignore') return;
    if (r.route === 'stay-paused') { stayPaused(); return; }
    if (r.route === 'volume') { volumeKey(r.dir); return; }
    if (r.route === 'pause') { pause(e.code === 'Escape' ? 'Escape pressed.' : keyLabel(e.code) + ' pressed.', 'user'); return; }
    if (r.route === 'toggle-renderer') { toggleRenderer(); return; }
    unlockAudio();
    if (r.route === 'game') { if (!e.repeat) input.keyDown(e.code); }
    else if (r.route === 'type') pending.keys.push(e.key);
    else if (r.route === 'quit') pending.quit = true;
    else if (r.route === 'scroll') pending.scroll += r.dir;
    else if (r.route === 'start') pending.start = true;
  });
  win.addEventListener('keyup', (e) => input.keyUp(e.code));
  const pageActive = () => !doc.hidden && (typeof doc.hasFocus !== 'function' || doc.hasFocus());
  // The main menu in the background: no demo, no sound; the idle count starts again on return.
  function menuToBackground() { if (screen.demo) { screen.stopDemo(); draw(); } screen.wake(); audio.suspend(); }
  function menuToForeground() { if (screen instanceof MainMenu && !paused) { screen.wake(); audio.resume(); } }
  win.addEventListener('focus', menuToForeground);
  win.addEventListener('blur', () => {
    if (screen instanceof MainMenu) { menuToBackground(); return; }   // nothing to lose on the menu
    if (screen) pause('The window lost focus.', 'focus');
  });
  win.addEventListener('focus', () => maybeAutoResume());
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden && screen instanceof MainMenu) menuToBackground();
    else if (doc.hidden && screen) pause('The tab was hidden.', 'focus');
    else if (!doc.hidden) { maybeAutoResume(); menuToForeground(); }
  });
  win.addEventListener('gamepadconnected', () => pollPad());
  win.addEventListener('gamepaddisconnected', () => pollPad());
  doc.addEventListener('pointerlockchange', () => {
    if (doc.pointerLockElement !== canvas) { hoverArmed = false; hoverFrom = null; }
    if (doc.pointerLockElement !== canvas && screen && !paused && !top() && !(screen instanceof MainMenu) && !captureFailed && !dragging) pause('Mouse capture was released.', 'capture');
  });
  doc.addEventListener('pointerlockerror', () => { captureFailed = true; });
  win.addEventListener('resize', resize);
  // Credits and licences: the notices the licences ask for, in a plain window from the page footer.
  creditsOpen.addEventListener('click', () => { if (screen instanceof Game && !paused) pause('Credits opened.', 'user'); if (credits.showModal) credits.showModal(); else credits.setAttribute('open', ''); });
  credits.addEventListener('close', () => canvas.focus());

  // Handle for browser checks and for saving a replay from the console.
  const menuInfo = (m) => (m ? { name: m.name || null, title: m.title, row: m.row ? m.row.id : null, rows: m.rows.map((r) => r.id), value: m.valueOf(m.row), message: m.message, body: m.bodyLines, slot: m.slot, capture: !!m.capture, help: m.helpOf(m.row), first: m.first } : null);
  win.__arashi = {
    get screen() { return screen; },
    get game() { return screen instanceof Game ? screen : null; },
    get mode() { return !screen ? 'notice' : paused ? 'paused' : screen instanceof Game ? (screen.phase === 'over' ? 'over' : 'running') : screen.constructor.name; },
    get replay() { return replay; },
    get captureFailed() { return captureFailed; },
    get highestLastLevel() { return arcadeLimit(progress, sessionHighest, settings.progression); },
    get sessionHighest() { return sessionHighest; },
    get progress() { return progress; },
    get run() { return run; },
    get pausedBy() { return pausedBy; },
    get gate() { return gate; },
    get resumePending() { return !!resumeTimer; },
    get suspendBusy() { return suspendBusy; },
    stateHash: () => (screen instanceof Game ? stateHash(screen) : null),
    sealSuspendRecord: sealRecord,                 // browser checks: re-seal a deliberately changed record
    gamepad,
    get audioClock() { return audioClock; },
    get brand() { return brand; },
    records, settings, review, input, pause, audio, display, storageProblems: storage.problems, toggleRenderer, frameBudget, openSettings,
    // M7: the presentation, its measurements, and the step state they are measured against.
    present: {
      get mode() { return presenter.mode; }, set: setPresent, cycle: cyclePresent, toggleStats,
      stats: () => pstats.summary(), clear: () => pstats.clear(), sample: (on = true) => { pstats.sampling = on; }, get divisor() { return cadence.stepLocked ? 'step' : cadence.divisor; }, get refreshMs() { return cadence.refreshMs; },
      alpha: () => presentAlpha(win.performance.now()), view: () => { const v = presentedView(win.performance.now()); return v ? { offset: v.offset, ship: v.ship ?? null, lines: v.game ? Array.from(v.game.dl.lines) : null } : null; },
      get live() { return screen instanceof Game ? presenter.live(screen) : null; }, get speculated() { return !!presenter.next; },
    },
    get storageNote() { return storageNote(); },
    // Evidence (tools/m6b-capture.mjs): the current screen drawn into another canvas as a given look.
    drawTo: (canvas, look, menus = true) => { drawOn(canvas.getContext('2d'), { look, menus }); },
    get mainMenu() { return screen instanceof MainMenu ? { resumeId: (() => { try { return mainRowsText && mainMenu.rows.some((r) => r.id === 'resume') ? JSON.parse(mainRowsText).id : null; } catch { return null; } })(), demo: !!screen.demo, view: screen.view, table: scoreBoard && scoreBoard.table, first: scoreBoard && scoreBoard.first, row: mainMenu.row.id, rows: mainMenu.rows.map((r) => r.id), value: mainMenu.valueOf(mainMenu.row), message: mainMenu.message, idle: screen.idle, redux: !!screen.brandSource, sinceLogo: screen.sinceLogo, sinceSwept: screen.sinceSwept } : null; },
    // The pause menu (open: a paused screen with it at the bottom of the stack).
    get menu() { const m = stack[0] && (stack[0].menu === pauseMenu || stack[0].menu === shortPause) ? stack[0].menu : pauseMenu; return { open: paused && !!stack[0] && stack[0].menu === m, row: m.row.id, message: m.message, rows: m.rows.map((r) => r.id), value: m.valueOf(m.row) }; },
    // Every menu: the stack (bottom first) and the one that takes input.
    get menus() { return { stack: stack.map((x) => x.menu.name || x.menu.title), active: menuInfo(activeMenu()), capturing: capturing ? { ...capturing } : null, scores: scoresUp() }; },
    // Browser checks: where a row of the menu that is up is on the page (part: 'row', 'left', 'right',
    // 'slot0', 'slot1'), in CSS pixels, or null when it is not shown.
    menuPoint: (id, part = 'row') => {
      const m = activeMenu();
      if (!m) return null;
      const i = m.rows.findIndex((r) => r.id === id), L = m.layout().rows.find((r) => r.index === i);
      if (!L) return null;
      const fx = part === 'left' ? (L.left[0] + L.left[1]) / 2 : part === 'right' ? (L.right[0] + L.right[1]) / 2 : part.startsWith('slot') ? (L.slots[Number(part[4])][0] + L.slots[Number(part[4])][1]) / 2 : m.labelX + 24;
      const r = canvas.getBoundingClientRect(), f = screen ? screenFrame(screen) : FRAME, v = viewport(canvas.width, canvas.height, f);
      return { x: r.left + ((fx - f.left) * v.scale + v.ox) * r.width / canvas.width, y: r.top + (((L.y0 + L.y1) / 2 - f.top) * v.scale + v.oy) * r.height / canvas.height };
    },
  };

  applySettings();
  resize();
  // The game opens on the main menu (M6B, owner direction); a review start shows its notice.
  if (review) reviewNotice('REVIEW START', `Level ${review.level}${review.seed !== null ? ', seed ' + review.seed : ''}. Goes straight into the game; scores and progress are not recorded.`, 'START');
  else {
    gate = audio.state === 'locked' && !settings.muted && settings.masterVolume > 0 && settings.sfxVolume > 0;
    toMainMenu();
    // Storage problems are said once on the main menu, in full under Settings.
    const short = storageNotes.unavailable ? 'This browser is not keeping data for this page - settings, scores and saved games last only until it closes. See Settings.'
      : storageNotes.unreadable ? 'Stored data could not be read, so defaults are used. See Settings.' : storageNotes.settings ? 'Settings could not be stored. See Settings.' : '';
    if (short) { mainMenu.message = short; pendingNote = ''; }
    menuLive.textContent = gate ? 'Arashi Redux. Click or press any key to begin.' : (short ? short + ' ' : '') + 'Main menu. ' + mainMenu.describe();
    draw();
  }
  describe();
  win.requestAnimationFrame(frame);
}
