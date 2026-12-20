// SPDX-License-Identifier: GPL-2.0-only
// Browser shell: page wiring, the screen sequence, the fixed-step loop, pause rules, mouse capture
// storage and sound. Game rules live in src/core, the screens around the game in src/shell, sound in
// src/audio (which only hears the sound calls each step makes; it never affects the game).
//
// The sequence follows the original (Flashmain.c main, PlayGame, DoCompleteGame): the options
// panel (the original's start-up dialog), then the title loop; any key or click goes to the level
// select; a game; game over with the score tables; back to the title loop.
import { Game, DEFAULT_OPTIONS, emptyInput } from '../core/game.mjs';
import { TitleSequence } from '../shell/title.mjs';
import { LevelSelect } from '../shell/levelselect.mjs';
import { GameOver } from '../shell/gameover.mjs';
import { ProductionDisplay, FrameBudget, REDUX_HISTORY_STEPS, appearanceName } from '../render/production.mjs';
import { TitleBrand } from '../shell/brand.mjs';
import { PauseMenu } from '../shell/pausemenu.mjs';
import { MainMenu } from '../shell/mainmenu.mjs';
import { ScoreBoard, SCORES_VISIBLE } from '../shell/scoreboard.mjs';
import { viewport, screenFrame } from '../render/scene.mjs';
import { visualDefaults, ORIGINAL_PRESET, VISUAL_KEYS, controlDefaults, DIRECTION_DEFAULTS, APPEARANCE_NAMES, REDUX_BACKGROUND_NAMES } from '../shell/records.mjs';
import { recordGame, arcadeLimit, resetProgress, resetStats, checkpointArcade } from '../shell/progress.mjs';
import { ACTIONS, ACTION_LABELS, MOUSE_ACTIONS, PAD_ACTIONS, PAD_BUTTON_NAMES, presetBindings, assignKey, clearKey, keyLabel, unboundActions, actionForKey } from './bindings.mjs';
import { GamepadInput } from './gamepad.mjs';
import { keyRoute, padRoute, menuKeyAction } from './routing.mjs';
import { InputState, packInput, MOUSE_MODES } from './input.mjs';
import { Storage, MemoryStore, SUSPEND_KEY_PREFIX, SETTINGS_KEY, RECORDS_KEY, PROGRESS_KEY } from './storage.mjs';
import { SUSPEND_MODES, suspendBlock, makeRecord, checkRecord, describeRecord, fingerprint, stateHash, sealRecord } from '../shell/suspend.mjs';
import { slotLock, suspendToSlot, resumeFromSlot, discardFromSlot } from './suspendops.mjs';
import { AudioEngine } from '../audio/engine.mjs';
import { SOUND_IDS, UNREACHED } from '../audio/sounds.mjs';
import { originalSounds } from '../audio/originals.mjs';
import { renderSound } from '../audio/synth.mjs';

const TICK_MS = 1000 / 60.15;                    // one Macintosh tick
const MAX_STEPS_PER_FRAME = 8;                   // a longer stall is dropped, not replayed

// soundPack: the original sound effects (arashi-sounds.json), or null to have only the authored ones.
export function startApp(data, win = window, soundPack = null) {
  const doc = win.document, $ = (id) => doc.getElementById(id);
  const canvas = $('screen'), ctx = canvas.getContext('2d');
  const overlay = $('overlay'), heading = $('panel-heading'), text = $('panel-text'), primary = $('primary');
  const note = $('note'), modeSelect = $('mouse-mode'), sensSelect = $('sensitivity'), reverseKeys = $('reverse-keys');
  const gameModeSelect = $('game-mode'), fuseScores = $('fuse-scores'), saveButton = $('save-game'), endButton = $('end-game');
  const shellOptions = $('shell-options'), status = $('status'), restartButton = $('restart-game'), info = $('info');
  const suspendButton = $('suspend-run'), suspendReasonText = $('suspend-reason'), suspendList = $('suspend-list');
  const progressionSelect = $('progression'), presetSelect = $('control-preset'), wheelBox = $('wheel'), reverseWheelBox = $('reverse-wheel'), autofireSelect = $('autofire');
  const padEnabled = $('pad-enabled'), padDeadZone = $('pad-dead-zone'), padStatus = $('pad-status'), controlsStatus = $('controls-status');
  const hudInfoBox = $('hud-info'), autoResumeBox = $('auto-resume'), progressText = $('progress-text');
  const masterVolume = $('master-volume'), sfxVolume = $('sfx-volume'), muted = $('muted'), loudSounds = $('loud-sounds');
  const appearanceSelect = $('appearance'), reduxBackgroundSelect = $('redux-background'), backgroundSelect = $('background'), reduceMotionSelect = $('reduce-motion');
  const decorFallbackBox = $('decor-fallback'), reduceFlashSelect = $('reduce-flashing'), titleSelect = $('title-treatment');
  const previewCanvas = $('display-preview'), rendererState = $('renderer-state'), toast = $('renderer-toast'), menuLive = $('menu-live');
  const soundSet = $('sound-set'), audioMixing = $('audio-mixing'), soundCheck = $('sound-check'), soundPlay = $('sound-play'), audioState = $('audio-state');
  const storageNote = $('storage-note');
  const params = new URLSearchParams(win.location.search);
  // Review starts (?level=N, ?seed=N) skip the title and level select and never touch the tables.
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
  let budgetLast = null, toastTimer = null, preview = null;
  let brand = new TitleBrand('classic');
  let audioClock = 0;                               // game time in seconds: the steps' ticks, never the wall clock
  const options = { ...DEFAULT_OPTIONS };
  const selectMemory = { thelevel: 0 };            // STLevelSelect.c keeps it in a static variable
  let sessionHighest = 9;                           // GameLoop.c highestLastLevel: the original, session-only rule
  let screen = null, mode = 'panel', paused = false, pausedBy = null, dragging = false, captureFailed = false, resumeTimer = null, capturing = null;
  let replay = null, acc = 0, last = null, pending = { start: false, quit: false, click: false, keys: [], scroll: 0 };
  const modeName = () => (settings.restart ? 'practice' : 'arcade');
  // Storage notices (M5): a browser that keeps nothing for this page, stored data set aside because it
  // could not be read, and settings that could not be stored are said in the options window instead
  // of being lost silently. The line stays until the cause is gone.
  const unreadable = storage.problems.filter((p) => / unreadable, kept as /.test(p)).map((p) => p.split(':')[0]);
  const storageNotes = {
    unavailable: persistent ? '' : 'This browser is not keeping data for this page (storage is blocked or unavailable): settings, scores, progress and saved games last only until it closes.',
    unreadable: unreadable.length ? `Stored data could not be read, so defaults are used for: ${unreadable.map((k) => ({ [SETTINGS_KEY]: 'settings', [RECORDS_KEY]: 'scores and saved games', [PROGRESS_KEY]: 'progress' })[k] || k).join(', ')}. The unreadable text is kept aside (key ending ".corrupt").` : '',
    settings: '',
  };
  function showStorageNote() {
    const t = [storageNotes.unavailable, storageNotes.unreadable, storageNotes.settings].filter(Boolean).join(' ');
    storageNote.textContent = t;
    storageNote.hidden = !t;
  }
  function saveSettings() {
    const ok = storage.saveSettings(settings);
    storageNotes.settings = ok ? '' : 'Settings could not be stored in this browser (it may be full); they apply until the page closes.';
    showStorageNote();
    return ok;
  }
  const freshSeed = () => (Math.floor(win.performance.now() * 1000 + Date.now()) % 2147483646) + 1;

  // ---- settings -------------------------------------------------------------------------------
  function settingsToForm() {
    modeSelect.value = settings.mouseMode;
    sensSelect.value = String(settings.sensitivity);
    reverseKeys.checked = settings.reverseKeys;
    gameModeSelect.value = String(settings.restart);
    fuseScores.checked = settings.showFuseScores;
    masterVolume.value = String(settings.masterVolume);
    sfxVolume.value = String(settings.sfxVolume);
    muted.checked = settings.muted;
    loudSounds.checked = settings.loudSounds;
    audioMixing.value = settings.audioMixing;
    appearanceSelect.value = settings.appearance;
    reduxBackgroundSelect.value = settings.reduxBackground;
    backgroundSelect.value = settings.background;
    reduceMotionSelect.value = settings.reduceMotion;
    decorFallbackBox.checked = settings.decorFallback === 'auto';
    reduceFlashSelect.value = settings.reduceFlashing;
    titleSelect.value = settings.titleTreatment;
    progressionSelect.value = settings.progression;
    presetSelect.value = settings.controlPreset;
    wheelBox.checked = settings.wheel;
    reverseWheelBox.checked = settings.reverseWheel;
    autofireSelect.value = settings.autofire;
    padEnabled.checked = settings.pad.enabled;
    padDeadZone.value = String(settings.pad.deadZone);
    for (const a of PAD_ACTIONS) $('pad-' + a).value = String(settings.pad.buttons[a]);
    for (const b of [0, 1, 2]) $('mouse-' + b).value = settings.mouseButtons[b];
    hudInfoBox.checked = settings.hudInfo;
    autoResumeBox.checked = settings.autoResume;
    showKeys();
    soundSet.value = originals ? settings.soundSet : 'authored';
    soundSet.querySelector('option[value=original]').disabled = !originals;
  }
  function readOptions() {
    // A suspend check or a restore is running: the paused run and the settings must not change.
    if (suspendBusy) { settingsToForm(); return; }
    settings.mouseMode = modeSelect.value;
    settings.sensitivity = Number(sensSelect.value);
    settings.reverseKeys = reverseKeys.checked;
    if (!inGame()) {
      settings.restart = Number(gameModeSelect.value) ? 1 : 0;
      settings.showFuseScores = fuseScores.checked;
      settings.progression = progressionSelect.value === 'session' ? 'session' : 'saved';
    }
    readControls();
    Object.assign(options, MOUSE_MODES[settings.mouseMode] || MOUSE_MODES['right-clockwise']);
    options.sensitivity = settings.sensitivity;
    options.showFuseScores = settings.showFuseScores;
    settings.masterVolume = Math.max(0, Math.min(100, Math.round(Number(masterVolume.value)) || 0));
    settings.sfxVolume = Math.max(0, Math.min(100, Math.round(Number(sfxVolume.value)) || 0));
    settings.muted = muted.checked;
    settings.loudSounds = loudSounds.checked;
    settings.audioMixing = audioMixing.value === 'layered' ? 'layered' : 'classic';
    if (originals) settings.soundSet = soundSet.value === 'authored' ? 'authored' : 'original';
    audio.apply(settings);
    audio.useSounds(soundsFor(settings.soundSet));
    readDisplay();
    showAudioState();
    if (screen instanceof Game) {
      Object.assign(screen.options, { absMove: options.absMove, rotationType: options.rotationType, sensitivity: options.sensitivity });
      if (replay) replay.optionChanges.push({ step: replay.steps.length, options: { ...screen.options } });
    }
    saveSettings();
  }
  const inGame = () => screen instanceof Game || screen instanceof GameOver;

  // ---- controls (M4A): bindings, mouse buttons, wheel, autofire, gamepad ---------------------------
  function readControls() {
    settings.wheel = wheelBox.checked;
    settings.reverseWheel = reverseWheelBox.checked;
    settings.autofire = ['toggle', 'always'].includes(autofireSelect.value) ? autofireSelect.value : 'off';
    for (const b of [0, 1, 2]) settings.mouseButtons[b] = MOUSE_ACTIONS.includes($('mouse-' + b).value) ? $('mouse-' + b).value : 'none';
    const buttons = Object.fromEntries(PAD_ACTIONS.map((a) => [a, Number($('pad-' + a).value)]));
    if (new Set(Object.values(buttons)).size === PAD_ACTIONS.length) settings.pad.buttons = buttons;
    else { controlsStatus.textContent = 'Each gamepad action needs its own button; the change was not made.'; for (const a of PAD_ACTIONS) $('pad-' + a).value = String(settings.pad.buttons[a]); }
    settings.pad.enabled = padEnabled.checked;
    settings.pad.deadZone = Math.max(0.05, Math.min(0.9, Math.round(Number(padDeadZone.value) * 100) / 100 || 0.3));
    settings.hudInfo = hudInfoBox.checked;
    settings.autoResume = autoResumeBox.checked;
    if (!settings.hudInfo) info.textContent = '';
    // Autofire switched on at any point marks the run in progress as assisted.
    if (settings.autofire !== 'off' && run && !run.ended) { run.assisted = true; if (replay) replay.assists = { ...replay.assists, autofire: settings.autofire }; }
    applyControls();
  }
  function applyControls() {
    input.configure({ keys: settings.keys, mouse: settings.mouseButtons, reverseKeys: settings.reverseKeys, reverseWheel: settings.reverseWheel, autofire: settings.autofire });
    gamepad.configure(settings.pad);
    const stranded = unboundActions(settings.keys, settings.mouseButtons, settings.pad);
    if (stranded.length) controlsStatus.textContent = 'Not bound: ' + stranded.map((a) => ACTION_LABELS[a]).join(', ') + '.';
    showRendererState();                           // it names the toggle key
  }
  // The key table: two keys per action, each with a Change button (press a key; Escape cancels).
  function showKeys() {
    const body = $('key-table').tBodies[0];
    body.textContent = '';
    for (const a of ACTIONS) {
      const tr = doc.createElement('tr'), th = doc.createElement('th');
      th.scope = 'row';
      // Steering rows say which way they turn with the current keyboard direction setting.
      const turn = (cw) => (cw ? 'clockwise' : 'counter-clockwise');
      th.textContent = a === 'right' ? `Steer right (turns ${turn(!settings.reverseKeys)})` : a === 'left' ? `Steer left (turns ${turn(settings.reverseKeys)})`
        : ACTION_LABELS[a] + (a === 'pause' ? ' (Escape always pauses)' : '');
      tr.appendChild(th);
      for (const slot of [0, 1]) {
        const td = doc.createElement('td'), b = doc.createElement('button');
        b.type = 'button';
        const code = settings.keys[a][slot];
        b.textContent = capturing && capturing.action === a && capturing.slot === slot ? 'Press a key…' : code ? keyLabel(code) : '(none)';
        b.setAttribute('aria-label', `${ACTION_LABELS[a]}, key ${slot + 1}: ${code ? keyLabel(code) : 'none'}. Change`);
        b.dataset.action = a; b.dataset.slot = String(slot);
        b.addEventListener('click', () => { if (suspendBusy) return; capturing = { action: a, slot }; controlsStatus.textContent = `Press the key for ${ACTION_LABELS[a]} (Escape cancels, Backspace clears).`; showKeys(); body.querySelector(`button[data-action="${a}"][data-slot="${slot}"]`).focus(); });
        td.appendChild(b);
        tr.appendChild(td);
      }
      body.appendChild(tr);
    }
  }
  function captureKey(e) {
    const { action, slot } = capturing;
    capturing = null;
    if (e.code === 'Escape') controlsStatus.textContent = 'Not changed.';
    else if (e.code === 'Backspace' || e.code === 'Delete') { settings.keys = clearKey(settings.keys, action, slot); settings.controlPreset = 'custom'; controlsStatus.textContent = `${ACTION_LABELS[action]}: key ${slot + 1} cleared.`; }
    else {
      const r = assignKey(settings.keys, action, e.code, slot);
      if (r.refused) controlsStatus.textContent = r.refused + '; not changed.';
      else {
        settings.keys = r.keys;
        settings.controlPreset = 'custom';
        controlsStatus.textContent = `${ACTION_LABELS[action]}: ${keyLabel(e.code)}` + (r.moved ? ` (taken from ${ACTION_LABELS[r.moved.from]})` : '') + '.';
      }
    }
    presetSelect.value = settings.controlPreset;
    applyControls();
    showKeys();
    saveSettings();
    const again = $('key-table').querySelector(`button[data-action="${action}"][data-slot="${slot}"]`);
    if (again) again.focus();
  }
  function applyControlPreset(name) {
    if (suspendBusy) { settingsToForm(); return; }
    if (name === 'custom') return;
    const b = presetBindings(name);
    settings.controlPreset = name;
    settings.keys = b.keys;
    settings.mouseButtons = b.mouse;
    settingsToForm();
    readOptions();
  }
  function restoreControls() {
    if (suspendBusy) return;
    const d = controlDefaults();
    Object.assign(settings, { controlPreset: d.controlPreset, keys: d.keys, mouseButtons: d.mouseButtons, wheel: d.wheel, reverseWheel: d.reverseWheel, pad: d.pad, autofire: d.autofire, ...DIRECTION_DEFAULTS, sensitivity: 4 });
    settingsToForm();
    readOptions();
    controlsStatus.textContent = 'Default controls restored.';
  }

  // Gamepad: read every animation frame, whatever the screen.
  function pollPad() {
    const nav = win.navigator;
    if (!nav || !nav.getGamepads) return;
    let pads;
    try { pads = nav.getGamepads(); } catch { return; }
    const r = gamepad.read(pads);
    if (r.event === 'connected') padStatus.textContent = `Gamepad: ${gamepad.id}${gamepad.standard ? '' : ' (not the standard layout: buttons may differ)'}.`;
    // Lost, or another controller took over: pause as for a disconnect; the new one's held buttons and
    // stick are ignored until released (gamepad.mjs).
    if (r.event === 'disconnected' || r.event === 'replaced') {
      const why = r.event === 'disconnected' ? 'The gamepad was disconnected.' : `The gamepad changed (now ${gamepad.id}).`;
      padStatus.textContent = why;
      if (screen && !paused && overlay.hidden) pause(why, 'pad');
    }
    // Not focused (another window, a hidden tab): the pad does nothing, and whatever is held now
    // must be let go before it counts again.
    const focused = !doc.hidden && (typeof doc.hasFocus !== 'function' || doc.hasFocus());
    if (!focused) gamepad.clear();
    if (screen instanceof MainMenu && !paused && overlay.hidden) {   // the main menu: as the pause menu; any press ends a demo
      const p = r.pressed;
      if (focused && !suspendBusy && Object.values(p).some(Boolean)) {
        if (screen.demo) mainWake();
        else if (screen.view === 'scores') {
          if (p.up) scoresDo(() => scoreBoard.scroll(-1), -1); if (p.down) scoresDo(() => scoreBoard.scroll(1), 1);
          if (p.left) scoresDo(() => scoreBoard.switchTable(-1)); if (p.right) scoresDo(() => scoreBoard.switchTable(1));
          if (p.back) closeScores(); else screen.wake();
        } else {
          if (p.up) mainDo(() => mainMenu.move(-1)); if (p.down) mainDo(() => mainMenu.move(1));
          if (p.left) mainDo(() => mainMenu.change(-1)); if (p.right) mainDo(() => mainMenu.change(1));
          if (p.accept || p.fire || p.pause) mainDo(() => mainMenu.activate());
          else mainWake();
        }
      }
      input.setPad({});
      return;
    }
    if (menuOpen) {                                // the pause menu: D-pad / stick, A chooses, B or Start resumes
      const p = r.pressed;
      if (focused && !suspendBusy) {
        if (p.up) menuDo(() => menu.move(-1)); if (p.down) menuDo(() => menu.move(1));
        if (p.left) menuDo(() => menu.change(-1)); if (p.right) menuDo(() => menu.change(1));
        if (p.accept || p.fire) menuDo(() => menu.activate());
        else if (p.back || p.pause) resume();
      }
      input.setPad({});
      return;
    }
    const h = r.held;
    input.setPad(focused && screen instanceof Game && !paused && overlay.hidden ? { left: h.left, right: h.right, fire: h.fire } : {});
    // The level select moves the way the press points, whatever the gameplay steering direction (M6 review).
    for (const a of padRoute(r.pressed, { screen: screenKind(), paused, panel: !overlay.hidden, focused, reverseKeys: false })) {
      if (a.action === 'resume-or-start') primary.click();
      else if (a.action === 'pause') pause('Gamepad pause pressed.', 'user');
      else if (a.action === 'start') pending.start = true;
      else if (a.action === 'quit') pending.quit = true;
      else if (a.action === 'scroll') pending.scroll += a.dir;
      else if (a.action === 'ring') input.mouseMove(a.dx, 0);
      else if (a.action === 'click') pending.click = true;
      else if (a.action === 'key') pending.keys.push(a.key);
    }
    if (focused && screen instanceof Game && !paused && overlay.hidden) {
      if (r.pressed.zap) input.padZap();
      if (r.pressed.fire) input.padFirePress();
    }
  }
  const screenKind = () => (screen instanceof Game ? 'game' : screen instanceof GameOver ? 'gameover' : screen instanceof LevelSelect ? 'select' : screen instanceof TitleSequence ? 'title' : 'none');

  // ---- progress and statistics (M4A) ----------------------------------------------------------------
  function showProgress() {
    const st = progress.stats, mins = Math.round(st.steps / 20.05 / 60);
    progressText.textContent = (settings.progression === 'session'
      ? `Arcade starts this session: up to level ${Math.max(9, sessionHighest)} (original rule).`
      : `Arcade progress: highest level completed ${progress.arcadeHighest ?? 'none yet'}; starts up to level ${arcadeLimit(progress, sessionHighest, 'saved')}.`) +
      ` Games played: ${st.games.arcade} Arcade, ${st.games.practice} Practice; levels cleared ${st.levelsCleared}; highest level reached ${st.highestLevel.arcade} (Arcade), ${st.highestLevel.practice} (Practice); about ${mins} min played` +
      (st.assistedGames ? `; ${st.assistedGames} with autofire` : '') + '. Review starts and title demos are never counted.';
  }
  // A game has ended (game over, End game or Restart): progress and statistics, never for review starts.
  function endRun(game) {
    if (!run || run.ended) return;
    run.ended = true;
    if (review) return;
    if (game.highestLastLevel !== null) sessionHighest = game.highestLastLevel;
    const g = { restart: run.restart, startLevel: run.startLevel, lastLevel: game.level.lvNumber, completed: game.highestLastLevel, steps: run.steps, assisted: run.assisted };
    if (!updateProgress((p) => recordGame(p, g))) status.textContent = 'Progress could not be stored in this browser; it is kept until the page closes.';
    showProgress();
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
    if (!updateProgress((p) => checkpointArcade(p, completed))) status.textContent = 'Progress could not be stored in this browser; it is kept until the page closes.';
  }
  let confirmAction = null;
  function askConfirm(textValue, action, yesLabel = 'Yes, reset') {
    if (suspendBusy) return;
    confirmAction = action;
    $('confirm-text').textContent = textValue;
    $('confirm-yes').textContent = yesLabel;
    $('confirm-row').hidden = false;
    $('confirm-no').focus();
  }
  function closeConfirm() { confirmAction = null; $('confirm-row').hidden = true; }

  // ---- suspended runs (M4B) ---------------------------------------------------------------------------
  // Suspend run (pause menu) stores the whole run (src/shell/suspend.mjs) and goes back to the options;
  // Resume suspended run (options, Game) rebuilds it, checks it, takes it out of storage and shows it
  // paused; Discard removes it. Separate from Save game. Every slot change goes through one lock and
  // acts only on the record the player was shown (suspendops.mjs). While a check or a restore runs, the
  // panel is frozen (inert): nothing can change the paused run, the settings or the slots meanwhile.
  let suspendBusy = false, dataHashValue = null;
  const dataHash = () => (dataHashValue ??= fingerprint(JSON.stringify(data)));
  const newRunId = () => 'r' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 2176782336).toString(36);
  const modeLabel = (m) => (m === 'practice' ? 'Practice' : 'Arcade');
  const tick = () => new Promise((r) => win.setTimeout(r, 0));
  const slotLockFn = slotLock(win.navigator);
  function suspendReason() { return suspendBlock({ game: screen instanceof Game ? screen : null, run, replay, review, persistent }); }
  function showSuspendButton() {
    const gamePause = paused && screen instanceof Game, why = gamePause ? suspendReason() : null;
    suspendButton.hidden = !gamePause;
    suspendButton.disabled = !!why || suspendBusy;
    suspendReasonText.textContent = why ? 'Suspend run is not available: ' + why : '';
  }
  // Modal while busy: everything in the panel but the status line is inert (no clicks, keys or focus),
  // a key capture in progress is cancelled, and the keyboard handler and readOptions ignore input.
  const busyParts = () => [$('panel-columns'), primary.parentElement, $('confirm-row')];
  function setBusy(b, what = '') {
    suspendBusy = b;
    if (b) {
      closeConfirm();
      if (capturing) { capturing = null; showKeys(); controlsStatus.textContent = 'Not changed.'; }
      if (doc.activeElement && doc.activeElement !== doc.body) doc.activeElement.blur();
      status.textContent = what;
    }
    for (const el of busyParts()) el.inert = b;
    overlay.setAttribute('aria-busy', b ? 'true' : 'false');
    for (const el of [primary, saveButton, endButton, restartButton, suspendButton, ...suspendList.querySelectorAll('button')]) el.disabled = b;
    if (!b) {
      if (paused && screen instanceof Game) saveButton.disabled = !(screen.phase === 'play' && !review);
      showSuspendButton();
    }
  }
  const focusOn = (el) => { if (el && !el.disabled && el.isConnected) el.focus(); else primary.focus(); };
  // The list in the options: one line per mode with a stored run, with Resume and Discard; each acts on
  // the exact text shown here.
  function showSuspended() {
    suspendList.textContent = '';
    for (const m of SUSPEND_MODES) {
      const got = storage.loadSuspended(m);
      if (got.text === null || got.text === undefined) continue;
      const chk = got.unreadable ? { problem: 'The suspended run is unreadable.' } : checkRecord(got.value, m, dataHash());
      const li = doc.createElement('li'), span = doc.createElement('span');
      span.textContent = chk.record ? describeRecord(chk.record) : `${modeLabel(m)}: ${chk.problem}`;
      li.appendChild(span);
      const resumeB = doc.createElement('button'), discardB = doc.createElement('button');
      resumeB.type = discardB.type = 'button';
      resumeB.id = 'resume-' + m; discardB.id = 'discard-' + m;
      resumeB.textContent = 'Resume suspended run';
      resumeB.setAttribute('aria-label', `Resume the suspended ${modeLabel(m)} run`);
      resumeB.disabled = !chk.record || !!review || suspendBusy;
      discardB.textContent = 'Discard…';
      discardB.setAttribute('aria-label', `Discard the suspended ${modeLabel(m)} run`);
      discardB.disabled = !!review || suspendBusy;       // review links never change real slots
      if (review) resumeB.title = discardB.title = 'Review starts never resume or change a counted run.';
      const shown = got.text;
      resumeB.addEventListener('click', () => resumeSuspended(m, shown));
      discardB.addEventListener('click', () => askConfirm(`Discard the suspended ${modeLabel(m)} run? It cannot be brought back.`, () => discardSuspended(m, shown), 'Yes, discard'));
      li.append(resumeB, discardB);
      suspendList.appendChild(li);
    }
    if (!suspendList.children.length) { const li = doc.createElement('li'); li.textContent = 'None.'; suspendList.appendChild(li); }
  }
  function requestSuspend() {
    if (suspendBusy || !paused || !(screen instanceof Game)) return;
    const why = suspendReason();
    if (why) { status.textContent = why; return; }
    const m = run.restart ? 'practice' : 'arcade', old = storage.loadSuspended(m);
    if (old.unavailable) { status.textContent = 'Storage could not be read; nothing was stored. The game is still paused.'; return; }
    const same = old.value && old.value.id === run.id;           // this run, suspended before: replaced without asking
    if (old.text !== null && !same) {
      const chk = old.unreadable ? null : checkRecord(old.value, m, dataHash());
      const what = chk && chk.record ? describeRecord(chk.record) : 'one that cannot be resumed';
      askConfirm(`Replace the suspended ${modeLabel(m)} run (${what})? It cannot be brought back.`, () => doSuspend(m, old.text), 'Yes, replace');
    } else doSuspend(m, old.text);
  }
  // Leave the game for the options without ending the run (no statistics, no score).
  function leaveRun(title, body, note) {
    if (doc.pointerLockElement === canvas) doc.exitPointerLock();
    run = null; replay = null; screen = null; paused = false; pausedBy = null; mode = 'panel';
    input.clear(); gamepad.clear(); acc = 0; last = null; dragging = false;
    info.textContent = '';
    showPanel(title, body, 'Start');
    status.textContent = note;
    showSuspended(); describe(); draw();
  }
  async function doSuspend(m, expectText) {
    if (suspendBusy || !paused || !(screen instanceof Game) || suspendReason()) return;
    setBusy(true, 'Checking the run…');
    const record = makeRecord({ id: run.id, game: screen, run, replay, dataHash: dataHash(), now: new Date().toISOString() });
    let r;
    try {
      r = await suspendToSlot({ storage, lock: slotLockFn, data, dataHash: dataHash(), mode: m, record, expectText, tick,
        progress: (f) => { status.textContent = `Checking the run… ${Math.floor(100 * f)}%`; } });
    } catch (e) { r = { state: 'unverified', problem: String(e && e.message || e) }; }
    setBusy(false);
    const still = 'The game is still paused.';
    if (r.state === 'stored') { leaveRun('Arashi Redux', `Run suspended: ${describeRecord(record)}. Continue it later with "Resume suspended run" under Game.`, 'Run suspended and stored.'); return; }
    if (r.state === 'uncertain') {
      // The slot may now hold this run. Keeping it playable here could make two copies, so it closes.
      leaveRun('Arashi Redux', 'This browser did not confirm whether the run was stored. So that one run can never be played twice, it was closed here. If the browser kept it, it is listed under Suspended runs.', 'Suspend not confirmed: the run was closed.');
      return;
    }
    status.textContent = r.state === 'refused' ? `The run could not be suspended: this browser refused to store it (it may be full). The stored runs are unchanged. ${still}`
      : r.state === 'rolled-back' ? `The run could not be suspended: the browser did not confirm the write, so it was undone. The stored runs are unchanged. ${still}`
        : r.state === 'changed' ? `Another tab changed the suspended ${modeLabel(m)} run since you chose; nothing was stored. ${still}`
          : r.state === 'unavailable' ? `Storage could not be read; nothing was stored. ${still}`
            : `The run could not be suspended: ${r.problem}. Nothing was stored. ${still}`;
    focusOn(suspendButton);
  }
  async function resumeSuspended(m, shown) {
    if (suspendBusy || screen || review) return;
    setBusy(true, 'Restoring the run…');
    let r;
    try {
      r = await resumeFromSlot({ storage, lock: slotLockFn, data, dataHash: dataHash(), mode: m, presentedText: shown, tick,
        watch: { watch: (game, stepIt) => display.track(game, stepIt), watchSteps: REDUX_HISTORY_STEPS },
        progress: (f) => { status.textContent = `Restoring the run… ${Math.floor(100 * f)}%`; } });
    } catch (e) { r = { state: 'invalid', problem: `It could not be restored (${String(e && e.message || e)}).` }; }
    setBusy(false);
    if (r.state === 'resumed') { enterRestored(r); return; }
    const L = modeLabel(m);
    status.textContent = r.state === 'none' ? `There is no suspended ${L} run any more (it may have been resumed or discarded in another tab).`
      : r.state === 'changed' ? `The suspended ${L} run changed since this list was shown (another tab?); nothing was resumed. The list is updated.`
        : r.state === 'invalid' ? `${r.problem} It was kept; discard it to clear it.`
          : r.state === 'mismatch' ? 'The suspended run could not be restored exactly (it is damaged, or was made by a different build). It was kept.'
            : r.state === 'kept' ? 'The suspended run could not be taken out of storage, so it was not resumed (a run is resumed only once). It is still stored.'
              : r.state === 'uncertain' ? 'This browser did not confirm whether the run was taken out of storage, so it was not resumed (so that it can never be played twice). If it is still stored, it is listed below.'
                : 'Storage could not be read; nothing was resumed.';
    showSuspended();
    focusOn($('resume-' + m));
  }
  async function discardSuspended(m, shown) {
    if (suspendBusy || review) return;
    setBusy(true, 'Discarding…');
    let r;
    try { r = await discardFromSlot({ storage, lock: slotLockFn, mode: m, presentedText: shown }); } catch { r = { state: 'uncertain' }; }
    setBusy(false);
    const L = modeLabel(m);
    status.textContent = r.state === 'removed' ? `Suspended ${L} run discarded.`
      : r.state === 'none' ? `There is no suspended ${L} run any more (another tab resumed or discarded it).`
        : r.state === 'changed' ? `The suspended ${L} run changed since this list was shown; nothing was discarded. The list is updated.`
          : r.state === 'kept' ? 'It could not be removed; it is still stored.'
            : r.state === 'uncertain' ? 'This browser did not confirm whether it was discarded. The list shows what it now holds.'
              : 'Storage could not be read; nothing was discarded.';
    showSuspended();
    focusOn($('discard-' + m));
  }
  // The rebuilt game, paused, with nothing held and no time owed; Resume continues it.
  function enterRestored({ record, steps, game }) {
    const restart = record.start.restart;
    if (settings.restart !== restart) { settings.restart = restart; gameModeSelect.value = String(restart); saveSettings(); }
    screen = game; mode = 'run';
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
    showOverlay(false);
    openMenu('Suspended run restored - nothing moves until Resume');
    status.textContent = `Suspended run restored: ${describeRecord(record)}. It is no longer stored (suspend it again to keep it).`;
    describe(); draw(); showSuspended();
  }

  // ---- display (M3C, M6B): renderer, Redux appearance and backdrop, Classic background, motion,
  // reduced flashing, decorative fallback, title branding --------------------------------------------
  // A display setting the player changes is remembered as chosen (settings.explicit); the others keep
  // following the defaults. Choosing a Redux appearance or backdrop shows it (the renderer becomes
  // Redux); the toggle key switches back to Classic, and "Original look" chooses Classic.
  function readDisplay() {
    const before = Object.fromEntries(VISUAL_KEYS.map((k) => [k, settings[k]]));
    settings.appearance = APPEARANCE_NAMES.includes(appearanceSelect.value) ? appearanceSelect.value : 'A';
    settings.reduxBackground = REDUX_BACKGROUND_NAMES.includes(reduxBackgroundSelect.value) ? reduxBackgroundSelect.value : 'black';
    if (settings.appearance !== before.appearance || settings.reduxBackground !== before.reduxBackground) settings.renderer = 'redux';
    settings.background = ['subtle', 'dynamic'].includes(backgroundSelect.value) ? backgroundSelect.value : 'black';
    settings.reduceMotion = reduceMotionSelect.value === 'on' ? 'on' : 'auto';
    settings.reduceFlashing = ['on', 'off', 'strict'].includes(reduceFlashSelect.value) ? reduceFlashSelect.value : 'auto';
    settings.decorFallback = decorFallbackBox.checked ? 'auto' : 'off';
    settings.titleTreatment = ['rule', 'outline', 'segment'].includes(titleSelect.value) ? titleSelect.value : 'classic';
    for (const k of VISUAL_KEYS) if (settings[k] !== before[k] && !settings.explicit.includes(k)) settings.explicit.push(k);
    applyDisplay();
  }
  // Settings to the display; the canvas size follows the renderer (Redux caps the backing store).
  function applyDisplay() {
    const was = display.renderer;
    display.prefersReducedMotion = systemReducedMotion || settings.reduceMotion === 'on';
    display.configure(settings);
    if (settings.decorFallback !== 'auto') display.lite = false;
    else if (frameBudget.engaged) display.lite = true;
    if (brand.kind !== settings.titleTreatment) brand = new TitleBrand(settings.titleTreatment);
    showRendererState();
    if (was !== display.renderer) resize();
    drawPreview();
  }
  const toggleKeyName = () => (settings.keys.toggleRenderer.length ? settings.keys.toggleRenderer.map(keyLabel).join(' or ') : null);
  const rendererName = () => (settings.renderer === 'redux' ? `Redux · ${appearanceName(settings.appearance)}` : 'Classic');
  function showRendererState() {
    const k = toggleKeyName();
    rendererState.textContent = `Showing: ${rendererName()}. ` + (k ? `${k} switches between Classic and the Redux appearance at any time in play.` : 'No key is set for Toggle Classic / Redux (Controls).')
      + (display.lite && display.reduxShown ? ' Redux decorations are lightened to keep the frame rate up.' : '');
  }
  // The toggle key (M6B): Classic <-> the chosen Redux appearance, at once, mid-step state untouched.
  // A shell action: not recorded, not an input, no pause, no reset.
  function toggleRenderer() {
    settings.renderer = settings.renderer === 'redux' ? 'classic' : 'redux';
    if (!settings.explicit.includes('renderer')) settings.explicit.push('renderer');
    applyDisplay();
    saveSettings();
    draw();
    showToast(rendererName());
  }
  // A short note over the corner of the playfield; it takes no input and never covers the field's centre.
  function showToast(message) {
    toast.textContent = message;
    toast.hidden = false;
    if (toastTimer) win.clearTimeout(toastTimer);
    toastTimer = win.setTimeout(() => { toast.hidden = true; toastTimer = null; }, 1600);
  }
  // The settings preview: the selected Redux appearance, on the screen behind the window when there is
  // one, else on a sample (level 8, a few seconds in, firing) that is only ever drawn here.
  function drawPreview() {
    if (!previewCanvas || overlay.hidden) return;
    const r = previewCanvas.getBoundingClientRect(), dpr = Math.min(2, win.devicePixelRatio || 1);
    if (r.width > 0) { const w = Math.round(r.width * dpr), h = Math.round(r.width * 0.75 * dpr); if (previewCanvas.width !== w || previewCanvas.height !== h) { previewCanvas.width = w; previewCanvas.height = h; } }
    const pctx = previewCanvas.getContext('2d');
    if (!pctx) return;
    if (screen) { display.draw(pctx, screen, { as: 'redux', overlay: screen instanceof TitleSequence || screen instanceof MainMenu ? brand.lines : null, advanced: false }); return; }
    if (!preview) {
      const d = new ProductionDisplay({ createCanvas }), g = new Game(data, { seed: 108, startLevel: 8 });
      for (let i = 0, play = 0; i < 400 && play < 36; i++) { d.track(g, () => g.step({ ...emptyInput(), fire: i % 3 !== 1, right: i % 40 < 12 })); if (g.phase === 'play') play++; }
      preview = { display: d, game: g };
    }
    preview.display.prefersReducedMotion = display.prefersReducedMotion;
    preview.display.configure({ ...settings, renderer: 'redux' });
    preview.display.draw(pctx, preview.game, { advanced: false });
  }

  // Presets: the exact original presentation (chosen, so later default changes leave it alone), or
  // back to the current defaults for every display setting.
  function applyPreset(values, chosen) {
    if (suspendBusy) return;
    Object.assign(settings, values);
    settings.explicit = chosen;
    settingsToForm();
    readOptions();
    draw();
  }

  // ---- the pause menu (M6B, owner direction): a short vector menu on the playfield --------------------
  // Run actions, look and backdrop, volume and mute, steering; everything else is under All settings.
  // Every change goes through the same form controls and readOptions as the options window, so both
  // stay in step and a sensitivity change is recorded in the replay as before.
  let menuOpen = false;
  const VOLUME_STEPS = [0, 13, 25, 38, 50, 63, 75, 88, 100];   // the original -/+ keys' eight steps (SKVolume 0..8)
  const markChosen = (k) => { if (!settings.explicit.includes(k)) settings.explicit.push(k); };
  const formChange = (el, value) => { if (el.type === 'checkbox') el.checked = value; else el.value = String(value); readOptions(); };
  const nearestVolume = () => VOLUME_STEPS.reduce((a, b) => (Math.abs(b - settings.masterVolume) < Math.abs(a - settings.masterVolume) ? b : a));
  const menu = new PauseMenu([
    { id: 'resume', label: 'RESUME', act: () => resume() },
    { id: 'look', label: 'LOOK', values: [['classic', 'CLASSIC'], ['A', 'SPECTRAL'], ['B', 'GLASS'], ['C', 'RAILS']],
      get: () => (settings.renderer === 'redux' ? settings.appearance : 'classic'),
      set: (v) => { if (v === 'classic') settings.renderer = 'classic'; else { settings.renderer = 'redux'; appearanceSelect.value = v; } markChosen('renderer'); readOptions(); } },
    { id: 'backdrop', label: 'REDUX BACKDROP', values: [['black', 'BLACK'], ['stars', 'STARFIELD'], ['nebula', 'NEBULA'], ['aurora', 'AURORA']],
      get: () => settings.reduxBackground, set: (v) => formChange(reduxBackgroundSelect, v) },
    { id: 'volume', label: 'VOLUME', values: VOLUME_STEPS.map((v) => [v, String(v)]), get: nearestVolume, set: (v) => formChange(masterVolume, v) },
    { id: 'sound', label: 'SOUND', values: [[false, 'ON'], [true, 'MUTED']], get: () => settings.muted, set: (v) => formChange(muted, v) },
    { id: 'sensitivity', label: 'SENSITIVITY', values: [[2, 'VERY LOW'], [3, 'LOW'], [4, 'MEDIUM'], [7, 'HIGH']], get: () => settings.sensitivity, set: (v) => formChange(sensSelect, v) },
    { id: 'steering', label: 'STEER KEYS', values: [[true, 'SCREEN'], [false, 'ORIGINAL']], get: () => settings.reverseKeys, set: (v) => { formChange(reverseKeys, v); showKeys(); } },
    { id: 'save', label: 'SAVE GAME', disabled: () => (review ? 'Review starts are not recorded' : screen instanceof Game && screen.phase !== 'play' ? 'Save game works only during play' : ''),
      act: () => { saveButton.click(); menu.message = status.textContent.replace(/[()]/g, ''); } },
    { id: 'suspend', label: 'SUSPEND RUN', disabled: () => suspendReason() || '', act: () => { openSettings(); requestSuspend(); } },
    { id: 'restart', label: 'RESTART', act: () => restartButton.click() },
    { id: 'end', label: 'END GAME', act: () => endButton.click() },
    { id: 'settings', label: 'ALL SETTINGS', act: () => openSettings() },
  ]);
  menu.hint = 'ARROWS OR MOUSE - ENTER CHOOSES - ESC RESUMES';
  function openMenu(message) {
    menuOpen = true; menu.open(message); canvas.style.cursor = 'default'; hoverArmed = false; hoverFrom = null;
    menuLive.textContent = 'Paused. ' + (message ? message + '. ' : '') + menu.describe() + '. Arrow keys choose, Enter selects, Escape resumes.';
  }
  function closeMenu() { if (!menuOpen) return; menuOpen = false; canvas.style.cursor = ''; menuLive.textContent = ''; }
  // Run a menu change; redraw and say the selected row if the menu is still up.
  function menuDo(fn) {
    const before = menu.index;
    fn();
    if (!menuOpen) return;
    menuLive.textContent = (menu.message && menu.index === before ? menu.message + '. ' : '') + menu.describe();
    draw();
  }
  // The full options window, over the paused game; Escape there comes back to the menu.
  function openSettings() {
    if (screen instanceof MainMenu) { openOptions(''); return; }
    closeMenu();
    showPanel('Paused', 'All settings. Resume continues the game; Escape goes back to the pause menu.', 'Resume');
    draw();
  }
  // Keys on the pause menu: the shared menu rules (routing.mjs menuKeyAction): Escape and the pause key
  // resume on a fresh press, arrows / Enter always work the menu, the toggle key switches the look.
  const keyEvent = (e) => ({ code: e.code, key: e.key, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat });
  function menuKey(e) {
    const r = menuKeyAction(keyEvent(e), actionForKey(settings.keys, e.code), { resumePending: !!resumeTimer });
    if (r.prevent) e.preventDefault();
    switch (r.action) {
      case 'stay': win.clearTimeout(resumeTimer); resumeTimer = null; pausedBy = 'user'; menuDo(() => { menu.message = 'Staying paused'; }); break;
      case 'back': resume(); break;
      case 'up': menuDo(() => menu.move(-1)); break;
      case 'down': menuDo(() => menu.move(1)); break;
      case 'left': menuDo(() => menu.change(-1)); break;
      case 'right': menuDo(() => menu.change(1)); break;
      case 'choose': menuDo(() => menu.activate()); break;
      case 'toggle': menuDo(() => toggleRenderer()); break;
      case 'volume': menuDo(() => volumeKey(r.dir)); break;
      default: break;
    }
  }

  // A point on the canvas in the game frame's coordinates.
  function framePoint(e) {
    const r = canvas.getBoundingClientRect(), f = screenFrame(screen), v = viewport(canvas.width, canvas.height, f);
    const px = (e.clientX - r.left) * canvas.width / r.width, py = (e.clientY - r.top) * canvas.height / r.height;
    return { x: (px - v.ox) / v.scale + f.left, y: (py - v.oy) / v.scale + f.top };
  }
  // Hovering selects only once the mouse really moves over the open menu: releasing the mouse capture
  // (Escape) makes some browsers report the pointer where it lies, which must not move the selection.
  let hoverArmed = false, hoverFrom = null;
  function menuHover(e) {
    if (!hoverArmed) {
      if (!hoverFrom) { hoverFrom = [e.clientX, e.clientY]; return; }
      if (Math.hypot(e.clientX - hoverFrom[0], e.clientY - hoverFrom[1]) < 4) return;
      hoverArmed = true;
    }
    const p = framePoint(e), h = menu.hit(p.x, p.y);
    if (h && h.index !== menu.index) menuDo(() => menu.select(h.index));
  }
  function menuClick(e) {
    const p = framePoint(e), h = menu.hit(p.x, p.y);
    if (!h) return;
    unlockAudio();
    menuDo(() => { menu.select(h.index); if (h.part === 'left') menu.change(-1); else if (h.part === 'right') menu.change(1); else menu.activate(); });
  }

  // ---- the main menu (M6B, owner direction): rows under the logo -----------------------------------
  let mainConsumed = false;
  const mainMenu = new PauseMenu([], { title: null, top: 336, labelX: 200, valueX: 330 });
  mainMenu.hint = 'ARROWS OR MOUSE - ENTER CHOOSES';
  // A suspended run for the current mode that can be resumed (checked as the options window does).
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
      { id: 'mode', label: 'MODE', values: [[0, 'ARCADE'], [1, 'PRACTICE']], get: () => settings.restart,
        set: (v) => { formChange(gameModeSelect, v); if (screen instanceof MainMenu) { screen.restart = settings.restart; screen.scoreTable = records.scores[modeName()]; } describe(); refreshMainRows(); } },
    ];
    const r = resumable();
    if (r) rows.push({ id: 'resume', label: 'RESUME SUSPENDED RUN', act: () => { openOptions('Restoring the suspended run…'); resumeSuspended(r.mode, r.text); } });
    rows.push({ id: 'scores', label: 'HIGH SCORES', act: () => openScores() });
    rows.push({ id: 'settings', label: 'SETTINGS', act: () => openOptions('') });
    mainMenu.setRows(rows);
  }
  // The options window from the main menu: its main button goes back to the menu.
  function openOptions(note) {
    if (screen instanceof MainMenu) brand.step(null);
    screen = null; mode = 'panel';
    showPanel('Settings', 'Main menu goes back. Your choices are kept as you make them.', 'Main menu');
    if (note) status.textContent = note;
    showSuspended(); describe(); draw();
  }
  function mainWake() { if (!(screen instanceof MainMenu)) return; if (screen.demo) { screen.stopDemo(); draw(); } screen.wake(); }
  function mainDo(fn) {
    if (!(screen instanceof MainMenu)) return;
    if (screen.demo) { mainWake(); return; }       // the first press only ends the demo
    screen.wake();
    fn();
    if (screen instanceof MainMenu) { if (screen.view === 'menu') menuLive.textContent = mainMenu.describe(); draw(); }
  }
  function mainKey(e) {
    // Ctrl, Alt and Cmd alone do nothing here (they cannot be bound); Shift can be, so it goes on.
    if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt') return;
    const r = menuKeyAction(keyEvent(e), actionForKey(settings.keys, e.code));
    if (r.action === 'browser') return;                      // browser shortcuts first
    unlockAudio();
    if (screen.demo) { if (r.prevent || !e.repeat) e.preventDefault(); if (!e.repeat) mainWake(); return; }
    if (screen.view === 'scores') { scoresKey(e, r); return; }
    if (r.prevent) e.preventDefault();
    switch (r.action) {
      case 'up': mainDo(() => mainMenu.move(-1)); break;
      case 'down': mainDo(() => mainMenu.move(1)); break;
      case 'left': mainDo(() => mainMenu.change(-1)); break;
      case 'right': mainDo(() => mainMenu.change(1)); break;
      case 'choose': mainDo(() => mainMenu.activate()); break;
      case 'toggle': mainDo(() => toggleRenderer()); break;
      case 'volume': mainDo(() => volumeKey(r.dir)); break;
      default: screen.wake(); break;                         // Escape here has nothing to go back to
    }
  }
  // High Scores (PMO review): up / down (W / S, wheel, D-pad) scroll, Page Up / Down, Home / End jump;
  // left / right (A / D, the header's arrows) switch Arcade / Practice; Escape, Q or gamepad B go back.
  let scoreBoard = null;
  function openScores() {
    scoreBoard = new ScoreBoard(records.scores, modeName());
    screen.showScores();
    brand.step(null);                              // the mark belongs to the menu view
    menuLive.textContent = scoreBoard.describe() + ' Escape goes back.';
    draw();
  }
  function closeScores() {
    if (!(screen instanceof MainMenu)) return;
    screen.showMenu();
    menuLive.textContent = 'Main menu. ' + mainMenu.describe();
    draw();
  }
  // step: -1 / 1 for a scroll by one (announce the entry that came into view), else the whole page.
  function scoresDo(fn, step = 0) {
    screen.wake();
    const moved = fn();
    if (!(screen instanceof MainMenu) || screen.view !== 'scores') return;
    if (!step) menuLive.textContent = scoreBoard.describe();
    else if (moved) menuLive.textContent = scoreBoard.describeStep(step);
    else menuLive.textContent = step < 0 ? 'Top of the table. ' + scoreBoard.describeStep(-1) : 'End of the table. ' + scoreBoard.describeStep(1);
    draw();
  }
  function scoresKey(e, r) {
    let a = r.action;
    if (a === 'other') {
      const jumps = { PageDown: SCORES_VISIBLE - 1, PageUp: 1 - SCORES_VISIBLE, End: 99, Home: -99 };
      if (e.code === 'KeyQ') a = e.repeat ? 'ignore' : 'back';
      else if (Object.hasOwn(jumps, e.code)) { e.preventDefault(); scoresDo(() => scoreBoard.scroll(jumps[e.code])); return; }
    }
    if (r.prevent || a === 'back') e.preventDefault();
    switch (a) {
      case 'up': scoresDo(() => scoreBoard.scroll(-1), -1); break;
      case 'down': scoresDo(() => scoreBoard.scroll(1), 1); break;
      case 'left': scoresDo(() => scoreBoard.switchTable(-1)); break;
      case 'right': scoresDo(() => scoreBoard.switchTable(1)); break;
      case 'back': closeScores(); break;
      case 'toggle': scoresDo(() => toggleRenderer()); break;
      case 'volume': scoresDo(() => volumeKey(r.dir)); break;
      default: screen.wake(); break;
    }
  }

  function mainHover(e) {
    screen.wake();
    if (screen.demo || screen.view === 'scores') return;
    const p = framePoint(e), h = mainMenu.hit(p.x, p.y);
    if (h && h.index !== mainMenu.index) mainDo(() => mainMenu.select(h.index));
  }
  function mainClick(e) {
    if (screen.demo) { mainWake(); return; }
    if (screen.view === 'scores') { const p = framePoint(e), side = scoreBoard.hit(p.x, p.y); if (side) scoresDo(() => scoreBoard.switchTable(side === 'left' ? -1 : 1)); else screen.wake(); return; }
    const p = framePoint(e), h = mainMenu.hit(p.x, p.y);
    if (!h) { screen.wake(); return; }
    mainDo(() => { mainMenu.select(h.index); if (h.part === 'left') mainMenu.change(-1); else if (h.part === 'right') mainMenu.change(1); else mainMenu.activate(); });
  }

  // ---- sound ----------------------------------------------------------------------------------
  function showAudioState() {
    const s = audio.state;
    audioState.textContent = s === 'unavailable' ? 'No sound in this browser (Web Audio missing).'
      : s === 'failed' ? 'Sound could not be started in this browser.'
        : s === 'locked' ? 'Sound starts with the first click or key.'
          : settings.muted ? 'Sound muted.' : `Sound on (${settings.masterVolume}%).`;
  }
  function unlockAudio() { audio.unlock(); showAudioState(); }
  // Original -/+ keys: the volume in eight steps (SKVolume 0..8), here the master volume.
  function volumeKey(dir) {
    const v = settings.masterVolume;
    const next = dir < 0 ? [...VOLUME_STEPS].reverse().find((x) => x < v) ?? 0 : VOLUME_STEPS.find((x) => x > v) ?? 100;
    masterVolume.value = String(next);
    readOptions();
  }

  // ---- drawing --------------------------------------------------------------------------------
  function resize() {
    // Redux draws more per line, so it caps the backing store: at most 2x the CSS size and about
    // 8 million pixels. Classic keeps the full device resolution, as before.
    const redux = display.reduxShown, r = canvas.getBoundingClientRect();
    let dpr = win.devicePixelRatio || 1;
    if (redux) dpr = Math.min(dpr, 2, Math.sqrt(8.3e6 / Math.max(1, r.width * r.height)));
    const w = Math.max(320, Math.round(r.width * dpr)), h = Math.max(240, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    draw();
  }
  // The whole picture of the screen: the display's frame, the title mark, and the main or pause menu.
  // look ('classic' or 'A' / 'B' / 'C'): draw as that renderer (evidence), else the one shown.
  function drawOn(c, { advanced = false, look = null, menus = true } = {}) {
    const as = look ? (look === 'classic' ? 'classic' : 'redux') : undefined, appearance = look && look !== 'classic' ? look : undefined;
    display.draw(c, screen, { overlay: screen instanceof TitleSequence || (screen instanceof MainMenu && !screen.demo && screen.view === 'menu') ? brand.lines : null, advanced, as, appearance });
    if (!menus) return;
    if (menuOpen && screen instanceof Game) display.drawPauseMenu(c, screen, menu.lines(), { as, appearance });
    else if (screen instanceof MainMenu && !screen.demo) display.drawPauseMenu(c, screen, screen.view === 'scores' ? scoreBoard.lines() : mainMenu.lines(), { dim: false, as, appearance });
  }
  function draw(advanced = false) {
    if (screen) drawOn(ctx, { advanced });
    else { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  }

  function resume() {
    if (suspendBusy) return;                       // a suspend or a restore is being checked
    if (resumeTimer) { win.clearTimeout(resumeTimer); resumeTimer = null; }
    closeMenu();
    paused = false; pausedBy = null; showOverlay(false); input.clear(); gamepad.clear(); acc = 0; last = null;
    unlockAudio(); audio.resume(); canvas.focus(); capture(); describe();
  }
  // Optional auto-resume: only after a pause caused by the window or tab, one second after it is back,
  // and only if nothing else has happened meanwhile; held input is cleared as for a manual resume.
  function maybeAutoResume() {
    if (!settings.autoResume || !paused || pausedBy !== 'focus' || resumeTimer || doc.hidden) return;
    text.textContent = 'Resuming in one second… (press Resume now, or Escape to stay paused)';
    if (menuOpen) { menu.message = 'Resuming in one second - Esc stays paused'; draw(); }
    resumeTimer = win.setTimeout(() => { resumeTimer = null; if (paused && pausedBy === 'focus' && !doc.hidden && doc.hasFocus()) resume(); }, 1000);
  }

  // The options window is modal (aria-modal): while it is up, the playfield behind it is inert, so Tab
  // and Shift+Tab stay inside the window instead of reaching the canvas (M5).
  function showOverlay(shown) {
    overlay.hidden = !shown;
    canvas.inert = shown;
  }
  function showPanel(title, body, button) {
    closeMenu();                                   // the options window and the pause menu never show together
    heading.textContent = title;
    text.textContent = body;
    primary.textContent = button;
    const gamePause = paused && screen instanceof Game;
    saveButton.hidden = !gamePause;
    saveButton.disabled = !(gamePause && screen.phase === 'play' && !review);   // GamePause.c: only during play
    endButton.hidden = !gamePause;
    restartButton.hidden = !gamePause;
    shellOptions.disabled = inGame();
    status.textContent = '';
    closeConfirm();
    showSuspendButton();
    showOverlay(true);
    drawPreview();
    primary.focus();
  }

  function describe() {
    const prefix = review ? `Review start (level ${review.level}${review.seed !== null ? ', seed ' + review.seed : ''}): not recorded. ` : '';
    const m = settings.restart ? 'Practice' : 'Arcade';
    if (screen instanceof Game) {
      note.textContent = prefix + `${m} · level ${screen.level.lvNumber}` + (screen.level.doomsday === 1 ? ' · doomsday level' : '');
    } else if (screen instanceof LevelSelect) note.textContent = `${m} · choose a starting level: move the mouse, wheel or arrow keys; click or any key starts; Q or Return goes back`;
    else if (screen instanceof TitleSequence) note.textContent = `${m} · click or press a key to choose a starting level`;
    else if (screen instanceof MainMenu) note.textContent = `${m} · main menu: arrow keys or mouse choose, Enter or a click selects`;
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
  function toTitle(afterGameTable) {
    screen = new TitleSequence(data, { rngSeed: freshSeed(), restart: settings.restart, scoreTable: records.scores[modeName()] });
    if (afterGameTable) screen.afterGame(afterGameTable);
    describe();
  }
  // The main menu (M6B, owner direction): where the game opens, and where a game, the level select's
  // back and the settings window return to.
  function toMainMenu() {
    if (doc.pointerLockElement === canvas) doc.exitPointerLock();   // the menu's rows want the pointer
    screen = new MainMenu(data, { rngSeed: freshSeed(), restart: settings.restart, scoreTable: records.scores[modeName()] });
    mainMenu.index = 0; refreshMainRows();
    describe();
  }
  function toSelect() {
    screen = new LevelSelect(data, { restart: settings.restart, highestLastLevel: arcadeLimit(progress, sessionHighest, settings.progression), saved: records.saved[modeName()], memory: selectMemory });
    describe();
  }
  function toGame(level, saved) {
    const seed = review && review.seed !== null ? review.seed : freshSeed();
    screen = new Game(data, { seed, startLevel: level, options: { ...options }, restart: settings.restart, scoreTable: records.scores[modeName()], savedGame: saved ? records.saved[modeName()] : null });
    replay = { seed, startLevel: level, saved: saved ? { ...records.saved[modeName()] } : null, restart: settings.restart, options: { ...screen.options }, optionChanges: [], steps: [], assists: { autofire: settings.autofire },
      scoreTable: records.scores[modeName()].map((e) => ({ ...e })) };   // the table this game was given (it shows the score to beat)
    run = { id: newRunId(), startLevel: saved ? records.saved[modeName()].lvnum : level, level, saved, restart: settings.restart, steps: 0, assisted: settings.autofire !== 'off', ended: false };
    describe();
  }
  function toGameOver(game) {
    endRun(game);
    screen = new GameOver(data, { score: game.hero.score, restart: settings.restart, table: records.scores[modeName()], rngSeed: freshSeed() });
    describe();
  }
  function gameOverDone(go) {
    if (go.rank < 51) {
      records.scores[modeName()] = go.table;
      if (!storage.saveRecords(records)) status.textContent = 'Scores could not be stored in this browser.';
    }
    toMainMenu();
  }

  function begin() {
    unlockAudio();
    audio.resume();
    showOverlay(false);
    paused = false;
    input.clear();
    acc = 0; last = null;
    canvas.focus();
    if (!screen) {
      mode = 'run';
      // A review start goes into its game (the mouse is captured, as before); the main menu keeps the
      // pointer free for its rows, and captures it when a game is chosen.
      if (review) { capture(); toGame(review.level, false); } else toMainMenu();
    } else capture();
    describe();
  }

  // by: 'user' (P, Escape, a button), 'focus' (window or tab), 'pad' (gamepad lost), 'capture'.
  function pause(reason, by = 'user') {
    if (paused || overlay.hidden === false) return;
    if (screen instanceof MainMenu) return;          // the main menu has nothing to pause (a demo just goes on)
    paused = true;
    pausedBy = by;
    input.clear();
    gamepad.clear();
    acc = 0; last = null;
    dragging = false;
    if (doc.pointerLockElement === canvas) doc.exitPointerLock();
    audio.suspend();                               // stop now; nothing is kept to play later
    // A game pauses to the vector pause menu (M6B); the title, level select and name entry keep the
    // options window.
    if (screen instanceof Game) openMenu(by === 'user' ? '' : reason.replace(/\.$/, ''));
    else showPanel('Paused', reason + ' Nothing happens while paused; select Resume to continue.', 'Resume');
    draw();
  }

  // One step of whichever screen is up. Inputs that only mean "a press happened" are consumed here.
  function stepScreen() {
    const stepped = screen, ticks = screen.stepTicks();
    const result = display.track(stepped, stepOne);
    if (stepped instanceof TitleSequence) brand.step(stepped.demo ? null : stepped);
    else if (stepped instanceof MainMenu) brand.step(stepped.brandSource);
    audio.handle(stepped.sounds, audioClock);       // after the step; the game never sees this
    audioClock += ticks / 60.15;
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
          showPanel('Review game over', `Score ${screen.hero.score}, level ${screen.level.lvNumber}. Review starts are not recorded.`, 'Play again');
          screen = null;
          return 'stop';
        }
        toGameOver(screen);
      }
      return null;
    }
    const raw = input.take();
    if (screen instanceof MainMenu) {               // its rows act at once (mainKey, mainClick)
      screen.step({ counting: pageActive() });      // no idle count, so no demo, while unfocused (PMO review)
      // Besides the storage event, check the slot once a second: some browsers do not deliver the event
      // between tabs reliably. The Resume row is rebuilt only when the stored text has changed.
      if (screen instanceof MainMenu && screen.stepCount % 20 === 0) {
        const got = storage.loadSuspended(modeName());
        if ((got.text ?? null) !== mainRowsText) { refreshMainRows(); draw(); }
      }
      return null;
    }
    if (screen instanceof TitleSequence) {
      const r = screen.step({ start: presses.start || presses.click, quit: presses.quit });
      if (r === 'start') toSelect();
      else if (r === 'quit') { screen = null; mode = 'panel'; showPanel('Arashi Redux', 'Options: the original start-up dialog.', 'Start'); return 'stop'; }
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

  function frame(now) {
    pollPad();
    if (screen && !paused && overlay.hidden) {
      if (last === null) last = now;
      acc += now - last;
      last = now;
      let steps = 0;
      while (screen && acc >= screen.stepTicks() * TICK_MS && steps < MAX_STEPS_PER_FRAME) {
        acc -= screen.stepTicks() * TICK_MS;
        steps++;
        if (stepScreen() === 'stop') break;
      }
      if (steps >= MAX_STEPS_PER_FRAME) acc = 0;
      if (steps) { draw(true); showInfo(); }
      // Decorative fallback: the frame interval while a Redux appearance runs (never the game's speed).
      if (display.reduxShown && settings.decorFallback === 'auto' && budgetLast !== null && frameBudget.feed(now - budgetLast)) {
        display.lite = true; showRendererState(); showToast('Redux decorations lightened for speed');
      }
      budgetLast = now;
    } else { budgetLast = null; frameBudget.reset(); }
    win.requestAnimationFrame(frame);
  }

  // ---- controls -------------------------------------------------------------------------------
  primary.addEventListener('click', () => {
    if (paused) { resume(); return; }
    screen = null;
    begin();
  });
  saveButton.addEventListener('click', () => {
    if (!(screen instanceof Game) || screen.phase !== 'play' || review) return;
    records.saved[modeName()] = screen.saveRecord();
    status.textContent = storage.saveRecords(records) ? `Game saved (${settings.restart ? 'Practice' : 'Arcade'}): level ${screen.level.lvNumber}, score ${screen.hero.score}.` : 'The game could not be saved in this browser.';
  });
  // Quick restart: the run ends (progress and statistics count it, as for End game) but its score is
  // not entered in the table; a new game starts the same way (same level, or the saved game again).
  suspendButton.addEventListener('click', requestSuspend);
  // Another tab stored, replaced or removed a suspended run: the options list and the main menu's
  // Resume row follow (PMO review). Resuming still acts only on the exact record shown, under the lock.
  win.addEventListener('storage', (e) => {
    if (e.key !== null && !String(e.key).startsWith(SUSPEND_KEY_PREFIX)) return;
    if (!suspendBusy) showSuspended();
    if (screen instanceof MainMenu) { refreshMainRows(); draw(); }
  });
  restartButton.addEventListener('click', () => {
    if (!(screen instanceof Game) || !run) return;
    const again = { level: run.level, saved: run.saved };
    screen.quit();
    endRun(screen);
    toGame(again.level, again.saved);
    resume();
  });
  endButton.addEventListener('click', () => {
    if (!(screen instanceof Game)) return;
    closeMenu();
    screen.quit();                                // GameLoop.c: Q, Escape or Return ends the game
    paused = false;
    showOverlay(false);
    input.clear();
    acc = 0; last = null;
    stepScreen();
    draw();
  });
  for (const control of [modeSelect, sensSelect, reverseKeys, gameModeSelect, fuseScores, muted, loudSounds, audioMixing, soundSet, appearanceSelect, reduxBackgroundSelect, backgroundSelect, reduceMotionSelect, decorFallbackBox, reduceFlashSelect, titleSelect,
    progressionSelect, wheelBox, reverseWheelBox, autofireSelect, padEnabled, hudInfoBox, autoResumeBox, $('mouse-0'), $('mouse-1'), $('mouse-2'), $('pad-fire'), $('pad-zap'), $('pad-pause')]) control.addEventListener('change', () => { readOptions(); showProgress(); });
  padDeadZone.addEventListener('input', readOptions);
  reverseKeys.addEventListener('change', () => { if (!capturing) showKeys(); });
  for (const b of [0, 1, 2]) for (const a of MOUSE_ACTIONS) { const o = doc.createElement('option'); o.value = a; o.textContent = a === 'none' ? 'Nothing' : ACTION_LABELS[a]; $('mouse-' + b).appendChild(o); }
  for (const a of PAD_ACTIONS) for (const [i, name] of Object.entries(PAD_BUTTON_NAMES)) { const o = doc.createElement('option'); o.value = i; o.textContent = name; $('pad-' + a).appendChild(o); }
  presetSelect.addEventListener('change', () => { applyControlPreset(presetSelect.value); controlsStatus.textContent = presetSelect.value === 'custom' ? 'Change keys below.' : 'Keys and mouse buttons set to the ' + presetSelect.value + ' preset.'; });
  $('restore-controls').addEventListener('click', restoreControls);
  $('reset-progress').addEventListener('click', () => askConfirm('Forget the Arcade progress (highest level completed)? Scores, saved games and statistics stay.', () => {
    sessionHighest = 9;
    status.textContent = updateProgress(resetProgress) ? 'Arcade progress reset: starts up to level 9 again.' : 'Progress reset for now, but could not be stored.';
    showProgress();
  }));
  $('reset-stats').addEventListener('click', () => askConfirm('Reset the statistics? Progress, scores and saved games stay.', () => {
    status.textContent = updateProgress(resetStats) ? 'Statistics reset.' : 'Statistics reset for now, but could not be stored.';
    showProgress();
  }));
  $('confirm-yes').addEventListener('click', () => { if (suspendBusy) return; const a = confirmAction; closeConfirm(); if (a) a(); });
  $('confirm-no').addEventListener('click', () => { closeConfirm(); status.textContent = 'Cancelled: nothing was changed.'; });
  for (const control of [masterVolume, sfxVolume]) control.addEventListener('input', readOptions);
  if (motionQuery && motionQuery.addEventListener) motionQuery.addEventListener('change', (e) => { systemReducedMotion = e.matches; applyDisplay(); draw(); });
  for (const id of SOUND_IDS) {
    if (UNREACHED.includes(id)) continue;
    const o = doc.createElement('option');
    o.value = o.textContent = id;
    soundCheck.appendChild(o);
  }
  $('preset-original').addEventListener('click', () => applyPreset(ORIGINAL_PRESET, [...new Set([...settings.explicit, ...Object.keys(ORIGINAL_PRESET)])]));
  $('preset-default').addEventListener('click', () => applyPreset(visualDefaults(), []));
  soundPlay.addEventListener('click', () => { audio.preview(soundCheck.value); showAudioState(); });

  canvas.addEventListener('mousedown', (e) => {
    if (menuOpen) { e.preventDefault(); if (e.button === 0) menuClick(e); return; }
    if (screen instanceof MainMenu && !paused && overlay.hidden) { e.preventDefault(); unlockAudio(); mainConsumed = true; if (e.button === 0) mainClick(e); else mainWake(); return; }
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
    if (mainConsumed) { mainConsumed = false; return; }   // the main menu took this click on mousedown
    if (!(screen instanceof Game) && screen && !paused && overlay.hidden && e.button === 0) pending.click = true;   // mouseUp starts, chooses, picks
  });
  doc.addEventListener('mousemove', (e) => {
    if (menuOpen) { if (e.target === canvas) menuHover(e); return; }
    if (screen instanceof MainMenu && !paused && overlay.hidden) { if (e.target === canvas) mainHover(e); return; }
    if (paused || !screen) return;
    if (doc.pointerLockElement === canvas || dragging) input.mouseMove(e.movementX, e.movementY);
  });
  canvas.addEventListener('wheel', (e) => {
    if (menuOpen) { e.preventDefault(); if (e.deltaY) menuDo(() => menu.move(Math.sign(e.deltaY))); return; }
    if (screen instanceof MainMenu && !paused && overlay.hidden) {
      e.preventDefault();
      if (e.deltaY && screen.view === 'scores' && !screen.demo) scoresDo(() => scoreBoard.scroll(Math.sign(e.deltaY)), Math.sign(e.deltaY));
      else if (e.deltaY) mainDo(() => mainMenu.move(Math.sign(e.deltaY)));
      return;
    }
    if (paused || !screen) return;
    e.preventDefault();
    if (!settings.wheel && screen instanceof Game) return;
    input.wheelNotches(e.deltaMode === 1 ? e.deltaY / 3 : e.deltaY / 100);
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('auxclick', (e) => e.preventDefault());

  // The order of the rules is in routing.mjs keyRoute: browser shortcuts first, always.
  win.addEventListener('keydown', (e) => {
    if (e.key === 'Meta') input.releaseKeys();      // macOS: no key-up arrives for keys let go while Cmd is down
    if (menuOpen && paused && screen instanceof Game && !suspendBusy) { menuKey(e); return; }
    if (screen instanceof MainMenu && !paused && overlay.hidden && !suspendBusy) { mainKey(e); return; }
    // Escape in the full options window of a paused game goes back to the pause menu.
    if (e.code === 'Escape' && !e.repeat && !overlay.hidden && paused && screen instanceof Game && !capturing && !suspendBusy && !confirmAction && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault(); showOverlay(false); openMenu(''); draw(); return;
    }
    const active = !!screen && !paused && overlay.hidden;
    const inField = !!(e.target && /^(INPUT|SELECT)$/.test(e.target.tagName) && e.target.type !== 'checkbox');
    const bound = actionForKey(settings.keys, e.code);
    const r = keyRoute({ code: e.code, key: e.key, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat, inField },
      { capturing: !!capturing, resumePending: !!resumeTimer, screen: screenKind(), active, bound, reverseKeys: false });
    if (suspendBusy && r.route !== 'browser') { e.preventDefault(); return; }   // modal while checking or restoring
    if (r.prevent) e.preventDefault();
    if (r.route === 'browser' || r.route === 'ignore') return;
    if (r.route === 'capture') { e.stopPropagation(); captureKey(e); return; }
    if (r.route === 'stay-paused') { win.clearTimeout(resumeTimer); resumeTimer = null; pausedBy = 'user'; text.textContent = 'Staying paused. Select Resume to continue.'; return; }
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
  function menuToForeground() { if (screen instanceof MainMenu && !paused && overlay.hidden) { screen.wake(); audio.resume(); } }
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
    if (doc.pointerLockElement !== canvas && screen && !paused && overlay.hidden && !captureFailed && !dragging) pause('Mouse capture was released.', 'capture');
  });
  doc.addEventListener('pointerlockerror', () => { captureFailed = true; });
  win.addEventListener('resize', resize);

  // Handle for browser checks and for saving a replay from the console.
  win.__arashi = {
    get screen() { return screen; },
    get game() { return screen instanceof Game ? screen : null; },
    get mode() { return !screen ? 'panel' : paused ? 'paused' : screen instanceof Game ? (screen.phase === 'over' ? 'over' : 'running') : screen.constructor.name; },
    get replay() { return replay; },
    get captureFailed() { return captureFailed; },
    get highestLastLevel() { return arcadeLimit(progress, sessionHighest, settings.progression); },
    get sessionHighest() { return sessionHighest; },
    get progress() { return progress; },
    get run() { return run; },
    get pausedBy() { return pausedBy; },
    get suspendBusy() { return suspendBusy; },
    stateHash: () => (screen instanceof Game ? stateHash(screen) : null),
    sealSuspendRecord: sealRecord,                 // browser checks: re-seal a deliberately changed record
    gamepad,
    get audioClock() { return audioClock; },
    get brand() { return brand; },
    records, settings, review, input, pause, audio, display, storageProblems: storage.problems, toggleRenderer, frameBudget, openSettings,
    // Evidence (tools/m6b-capture.mjs): the current screen drawn into another canvas as a given look.
    drawTo: (canvas, look, menus = true) => { if (screen) drawOn(canvas.getContext('2d'), { look, menus }); },
    get mainMenu() { return screen instanceof MainMenu ? { resumeId: (() => { try { return mainRowsText && mainMenu.rows.some((r) => r.id === 'resume') ? JSON.parse(mainRowsText).id : null; } catch { return null; } })(), demo: !!screen.demo, view: screen.view, table: scoreBoard && scoreBoard.table, first: scoreBoard && scoreBoard.first, row: mainMenu.row.id, rows: mainMenu.rows.map((r) => r.id), value: mainMenu.valueOf(mainMenu.row), idle: screen.idle, redux: !!screen.brandSource } : null; },
    get menu() { return { open: menuOpen, row: menu.row.id, message: menu.message, rows: menu.rows.map((r) => r.id), value: menu.valueOf(menu.row) }; },
  };

  settingsToForm();
  readOptions();
  showStorageNote();
  showAudioState();
  showProgress();
  showSuspended();
  resize();
  // The game opens on the main menu (M6B, owner direction); a review start shows its note and Start.
  if (review) showPanel('Arashi Redux', `Review start: level ${review.level}${review.seed !== null ? ', seed ' + review.seed : ''}. Goes straight into the game; scores and progress are not recorded.`, 'Start');
  else { mode = 'run'; showOverlay(false); toMainMenu(); draw(); }
  describe();
  win.requestAnimationFrame(frame);
}
