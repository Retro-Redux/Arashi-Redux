// Real-browser check of the standalone build (dist/index.html). Not part of `node --test`:
// it needs a Playwright install, which is not a project dependency.
// Usage: NODE_PATH="$(npm root -g)" node tests/browser-smoke.mjs [chrome|chromium|firefox|webkit] [screenshot-dir]
// ARASHI_BASE=http://127.0.0.1:8123/ runs the same checks on the pages served over HTTP from that address
// (a folder holding index.html and visual-lab.html) instead of the files in dist/ (M5).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { muteLaunch, muteScript } from './mute.mjs';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { console.error('Playwright not found. Install it globally and run with NODE_PATH="$(npm root -g)".'); process.exit(2); }
const engine = process.argv[2] || 'chrome', shots = process.argv[3] || '';
if (shots) mkdirSync(shots, { recursive: true });
const base = process.env.ARASHI_BASE || 'file://' + fileURLToPath(new URL('../dist/', import.meta.url)).split('/').map(encodeURIComponent).join('/');
const url = base + 'index.html?seed=12345';
const browser = engine === 'chrome' ? await playwright.chromium.launch(muteLaunch('chrome', { channel: 'chrome' }))
  : engine === 'chromium' ? await playwright.chromium.launch(muteLaunch('chromium', { args: ['--disable-gpu'] })) : await playwright[engine].launch(muteLaunch(engine));
const page = await browser.newPage({ viewport: { width: 1100, height: 860 } });
await page.context().addInitScript(muteScript);              // silent, every engine (tests/mute.mjs)
// A stand-in gamepad (M4A): navigator.getGamepads() returns window.__fakePad when set.
await page.addInitScript(() => {
  window.__fakePad = null;
  const real = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : () => [];
  // Several pads at once (reliability pass): window.__pads, a whole getGamepads() list, wins when set.
  window.__pads = null;
  navigator.getGamepads = () => (window.__pads ? window.__pads : window.__fakePad ? [window.__fakePad] : real());
  window.__mkPad = (index, id, down = [], axes = [0, 0]) => ({ index, id, mapping: 'standard', connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })) });
  window.__setPad = (down = [], axes = [0, 0]) => { window.__fakePad = window.__mkPad(0, 'Smoke test pad (standard)', down, axes); };
  // A page without focus, without touching the real window (reliability pass): window.__noFocus.
  const realFocus = document.hasFocus.bind(document);
  document.hasFocus = () => (window.__noFocus ? false : realFocus());
});
const problems = [];
// Safari (and WebKit) move Tab only between text fields and lists unless "Press Tab to highlight each
// item" is on in the system settings; Option+Tab reaches every control, so WebKit is driven with it.
const TAB = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('willReadFrequently')) problems.push(`after check ${checks}: ` + m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
const requests = [];
page.on('request', (r) => requests.push(r.url()));
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const state = () => page.evaluate(() => {
  const a = window.__arashi, g = a.game;
  return { mode: a.mode, overlay: !document.getElementById('overlay').hidden, heading: document.getElementById('panel-heading').textContent,
    button: document.getElementById('primary').textContent, note: document.getElementById('note').textContent,
    locked: document.pointerLockElement === document.getElementById('screen'),
    ...(g ? { phase: g.phase, frame: g.frameCounter, rawpos: g.hero.rawpos, lane: g.hero.lane, shots: g.shots.length, score: g.hero.score, lives: g.hero.lives, level: g.level.lvNumber, zaps: g.level.plSuperZaps, heroState: g.hero.state, flCount: g.level.flCount } : {}) };
});
const lit = () => page.evaluate(() => { const c = document.getElementById('screen'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; });
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${engine}-${name}.png` }); };
const waitFor = async (fn, what, ms = 15000) => { const t = Date.now(); for (;;) { const s = await state(); if (fn(s)) return s; if (Date.now() - t > ms) assert.fail('timed out waiting for ' + what + ': ' + JSON.stringify(s)); await page.waitForTimeout(40); } };
// M6B: a game pauses to the vector pause menu. Checks of the options window during a game open it the
// way a player does from the menu (All settings).
const toPanel = async () => { if (await page.evaluate(() => window.__arashi.menu.open || window.__arashi.mode === 'MainMenu')) await page.evaluate(() => window.__arashi.openSettings()); };
const pausePanel = async (key = 'KeyP') => { await page.keyboard.press(key); await toPanel(); };

await page.goto(url);
let s = await state();
ok(s.mode === 'panel' && s.overlay && s.button === 'Start', 'options panel shown (review start)');
ok(await page.locator('details pre').first().evaluate((e) => e.textContent.includes('Juri Munkki')), 'MIT notice present in the page');
await shot('1-title');

// Start: the field rides in, then play begins.
await page.click('#primary');
s = await waitFor((x) => x.mode === 'running' && x.phase === 'intro' && x.frame > 8, 'intro');
ok(!s.overlay, 'panel hidden while running');
await shot('2-intro');
s = await waitFor((x) => x.phase === 'play', 'play');
ok(s.lives === 2 && s.level === 1 && /level 1\b/.test(s.note), 'level 1 in play with two spare ships');
ok(await lit() > 3000, 'field is drawn');
const capture = s.locked;

// Step rate: about 20 per second of wall time.
const f0 = (await state()).frame, t0 = Date.now();
await page.waitForTimeout(2000);
const rate = ((await state()).frame - f0) / ((Date.now() - t0) / 1000);
ok(rate > 18.5 && rate < 21.5, 'step rate ' + rate.toFixed(2) + ' per second');

// Keyboard movement and fire.
const r0 = (await state()).rawpos;
await page.keyboard.down('KeyD'); await page.waitForTimeout(500); await page.keyboard.up('KeyD');
s = await state();
ok(s.rawpos !== r0, 'D moves the ship');
await page.keyboard.down('Space'); await page.waitForTimeout(450);
s = await state();
ok(s.shots >= 3, 'Space fires repeatedly (' + s.shots + ' shots in flight)');
await shot('3-play');
await page.keyboard.up('Space');

// Mouse: drag when the pointer is not captured; wheel; left button fires.
const box = await page.locator('#screen').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
// Automated WebKit (Playwright) sends mouse moves with movementX/Y = 0, so the ship cannot be steered by
// them; real Safari 17.6 reports movement for the same moves (M5, docs/M5_RELEASE_READINESS.md). Steering
// by mouse is then marked not verifiable here instead of failing; the button checks still run.
await page.evaluate(() => { window.__mv = []; document.addEventListener('mousemove', (e) => window.__mv.push(e.movementX), { once: false }); });
await page.mouse.move(cx - 10, cy + 40); await page.mouse.move(cx + 10, cy + 40, { steps: 2 });
const movementReported = await page.evaluate(() => window.__mv.some((x) => x !== 0));
let mouseSteering = 'checked';
if (!capture && !movementReported) {
  mouseSteering = 'not verifiable (automated moves carry no movementX)';
  await page.waitForTimeout(600);
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.waitForTimeout(500);
  ok((await state()).shots > 0, 'left button fires');
  await page.mouse.up();
} else if (!capture) {
  await page.waitForTimeout(600);
  const before = (await state()).rawpos;
  await page.mouse.move(cx, cy); await page.mouse.move(cx + 80, cy, { steps: 4 }); await page.waitForTimeout(300);
  ok((await state()).rawpos === before, 'mouse without capture or drag does not move the ship');
  await page.mouse.down(); await page.mouse.move(cx + 144, cy, { steps: 4 }); await page.waitForTimeout(500);
  s = await state();
  ok(s.rawpos !== before, 'dragging moves the ship');
  ok(s.shots > 0, 'left button fires');
  await page.mouse.up();
} else {
  const before = (await state()).rawpos;
  await page.mouse.move(cx + 64, cy, { steps: 4 }); await page.waitForTimeout(400);
  ok((await state()).rawpos !== before, 'captured mouse moves the ship');
}
await page.mouse.move(cx, cy);
const w0 = (await state()).rawpos;
await page.mouse.wheel(0, 100); await page.waitForTimeout(250);
ok((await state()).rawpos !== w0, 'wheel moves the ship');

// Pause on P, with held input cleared; nothing advances while paused; manual resume. Since M6B a game
// pauses to the vector pause menu on the playfield (owner direction), not the options window.
const menu = () => page.evaluate(() => window.__arashi.menu);
// A row of the pause menu, in page coordinates (rows are 24 frame px apart from y = 128, labels at x 130).
const menuPoint = (index, fx = 200) => page.evaluate(([index, fx]) => {
  const c = document.getElementById('screen').getBoundingClientRect(), f = window.__arashi.game.grid.frame, w = f.right - f.left, h = f.bottom - f.top;
  const k = Math.min(c.width / w, c.height / h), ox = (c.width - w * k) / 2, oy = (c.height - h * k) / 2;
  return { x: c.left + ox + (fx - f.left) * k, y: c.top + oy + (128 + index * 24 - 6 - f.top) * k };
}, [index, fx]);
await page.keyboard.down('KeyA'); await page.waitForTimeout(150);
await page.keyboard.press('KeyP');
s = await state();
let m = await menu();
ok(s.mode === 'paused' && !s.overlay && m.open && m.row === 'resume', 'P pauses to the vector pause menu (Resume selected, no options window)');
ok(m.rows.join() === 'resume,look,backdrop,volume,sound,sensitivity,steering,save,suspend,restart,end,settings', 'menu: run actions, look and backdrop, volume and mute, steering, all settings');
ok(/Paused\. RESUME/.test(await page.textContent('#menu-live')), 'the menu is announced to screen readers');
const frozen = s.frame;
await page.waitForTimeout(600);
ok((await state()).frame === frozen, 'no steps while paused');
ok(await lit() > 500, 'the menu and the dimmed field are drawn');
await shot('4-paused');
await page.keyboard.up('KeyA');
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowRight');
ok(await page.evaluate(() => { const a = window.__arashi; return a.menu.row === 'look' && a.menu.value === 'SPECTRAL' && a.display.reduxShown && a.settings.renderer === 'redux' && a.mode === 'paused'; }), 'Look: right arrow chooses Spectral at once, still paused');
await shot('4b-paused-menu-spectral');
await page.keyboard.press('ArrowLeft');
ok(await page.evaluate(() => !window.__arashi.display.reduxShown && window.__arashi.menu.value === 'CLASSIC'), 'and back to Classic');
for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
const sens0 = await page.evaluate(() => ({ s: window.__arashi.settings.sensitivity, n: window.__arashi.replay.optionChanges.length }));
await page.keyboard.press('ArrowRight');
ok(await page.evaluate((b) => { const a = window.__arashi; return a.menu.row === 'sensitivity' && a.settings.sensitivity === 7 && a.game.options.sensitivity === 7 && a.replay.optionChanges.length === b.n + 1 && document.getElementById('sensitivity').value === '7'; }, sens0), 'Sensitivity changes reach the game, the replay record and the options window');
await page.keyboard.press('ArrowLeft');
// Mouse: hovering selects, a click on a row's arrow changes it, a click on an action runs it.
let pt = await menuPoint(4);
await page.mouse.move(pt.x, pt.y);
await page.mouse.move(pt.x + 40, pt.y, { steps: 3 });
ok((await menu()).row === 'sound', 'moving the mouse over a row selects it');
pt = await menuPoint(4, 470);
await page.mouse.click(pt.x, pt.y);
ok(await page.evaluate(() => window.__arashi.settings.muted === true && window.__arashi.menu.value === 'MUTED'), 'a click on the right arrow mutes');
await page.mouse.click(pt.x, pt.y);
ok(await page.evaluate(() => window.__arashi.settings.muted === false), 'and a second click turns sound on again');
await page.mouse.move(pt.x, pt.y - 300);
await page.mouse.wheel(0, 100);
ok((await menu()).row === 'sensitivity', 'the wheel moves the selection');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'running', 'Escape resumes from the menu');
await page.keyboard.down('KeyD');                              // held across the next pause
await page.keyboard.press('KeyP');
pt = await menuPoint(0);
await page.mouse.click(pt.x, pt.y);
s = await waitFor((x) => x.mode === 'running', 'resume');
const afterResume = s.rawpos, frozen2 = s.frame;
await page.waitForTimeout(400);
s = await state();
ok(s.frame > frozen2 && s.frame - frozen2 < 14, 'a click on Resume resumes without replaying the paused time (' + (s.frame - frozen2) + ' steps)');
ok(s.rawpos === afterResume, 'a key held through the pause is not applied until pressed again');
await page.keyboard.up('KeyD');

// Losing focus pauses and stays paused when focus returns.
await page.evaluate(() => window.dispatchEvent(new Event('blur')));
s = await state();
ok(s.mode === 'paused' && /lost focus/i.test((await menu()).message), 'window blur pauses (the menu says why)');
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
await page.waitForTimeout(300);
ok((await state()).mode === 'paused', 'stays paused after focus returns');
await page.keyboard.press('Enter');
await waitFor((x) => x.mode === 'running', 'Enter on Resume');
await page.keyboard.press('Escape');
s = await waitFor((x) => x.mode === 'paused', 'Escape pause');
ok((await menu()).open && (await menu()).row === 'resume', 'Escape pauses to the menu with Resume selected (releasing the mouse does not move the selection)');
// All settings opens the options window over the paused game; Escape there goes back to the menu.
await page.keyboard.press('ArrowUp');
ok((await menu()).row === 'settings', 'up from Resume wraps to All settings');
await page.keyboard.press('Enter');
s = await state();
ok(s.mode === 'paused' && s.overlay && s.button === 'Resume' && !(await menu()).open && await page.evaluate(() => !document.getElementById('end-game').hidden), 'All settings: the options window with the pause buttons');
await page.keyboard.press('Escape');
ok(await page.evaluate(() => document.getElementById('overlay').hidden && window.__arashi.menu.open && window.__arashi.mode === 'paused'), 'Escape in the options window returns to the pause menu');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'running', 'resume after Escape');
// PMO finding 1: a held Escape (or pause key) acts once; the next action needs a fresh press.
await page.keyboard.down('Escape');
for (let i = 0; i < 6; i++) { await page.keyboard.down('Escape'); await page.waitForTimeout(30); }   // key repeats
await page.keyboard.up('Escape');
ok(await page.evaluate(() => window.__arashi.mode === 'paused' && window.__arashi.menu.open), 'holding Escape pauses once and stays paused (no pause / resume flicker)');
await page.evaluate(() => window.__arashi.openSettings());
await page.keyboard.down('Escape');
for (let i = 0; i < 6; i++) { await page.keyboard.down('Escape'); await page.waitForTimeout(30); }
await page.keyboard.up('Escape');
ok(await page.evaluate(() => window.__arashi.mode === 'paused' && window.__arashi.menu.open), 'held Escape in the options window: back to the pause menu once, not resumed');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'running', 'a fresh Escape resumes');
await page.keyboard.down('KeyP');
for (let i = 0; i < 6; i++) { await page.keyboard.down('KeyP'); await page.waitForTimeout(30); }
await page.keyboard.up('KeyP');
ok(await page.evaluate(() => window.__arashi.mode === 'paused'), 'holding the pause key pauses once');
await page.keyboard.press('KeyP');
await waitFor((x) => x.mode === 'running', 'a fresh P resumes');

// Superzapper on the right button (context menu suppressed) or E.
s = await waitFor((x) => x.phase === 'play' && x.heroState === 0, 'ship in play', 20000);
if (s.zaps === 1) {
  await page.mouse.click(cx, cy, { button: 'right' });
  s = await waitFor((x) => x.zaps === 0, 'right-button zap', 3000);
  ok(true, 'right button uses the superzapper');
}

// Options take effect in the running game.
await pausePanel();
await page.selectOption('#mouse-mode', 'directional'); await page.selectOption('#sensitivity', '7');
ok(await page.evaluate(() => { const o = window.__arashi.game.options; return o.absMove === false && o.sensitivity === 7; }), 'mouse mode and sensitivity reach the game');
await page.selectOption('#mouse-mode', 'left-clockwise'); await page.locator('#reverse-keys').check();
ok(await page.evaluate(() => { const a = window.__arashi; return a.game.options.absMove === true && a.game.options.rotationType === 1 && a.input.reverseKeys === true; }), 'rotary direction and reversed keys reach the game');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).mouseMode === 'left-clockwise'), 'control choices are remembered');
await page.click('#primary');
await waitFor((x) => x.mode === 'running' && x.phase === 'play' && x.heroState === 0, 'resume with reversed keys', 20000);
const beforeReverse = (await state()).rawpos;
await page.keyboard.down('KeyD'); await page.waitForTimeout(260); await page.keyboard.up('KeyD');
const afterReverse = (await state()).rawpos;
ok(afterReverse !== beforeReverse && ((beforeReverse - afterReverse + 128) % 128) < 64, 'with Reverse ticked, D turns counter-clockwise (' + beforeReverse + ' to ' + afterReverse + ')');
await pausePanel();
await page.selectOption('#mouse-mode', 'right-clockwise'); await page.locator('#reverse-keys').uncheck(); await page.selectOption('#sensitivity', '4');
await page.click('#primary');
await waitFor((x) => x.mode === 'running', 'resume after options');

// Clear a level with the built-in controls: follow the nearest Flipper and hold fire.
await page.keyboard.down('Space');
const pilot = setInterval(() => {
  page.evaluate(() => {
    const g = window.__arashi.game; if (g.phase !== 'play') return 0;
    let best = null; for (const f of g.flippers) if (f.state === 2 && (!best || f.levelF < best.levelF)) best = f;
    if (!best) return 0;
    const n = g.grid.numsegs; let d = best.lane - g.hero.lane; if (d > n / 2) d -= n; if (d < -n / 2) d += n;
    return Math.sign(d);
  }).then(async (dir) => {
    if (dir > 0) { await page.keyboard.up('KeyA'); await page.keyboard.down('KeyD'); }
    else if (dir < 0) { await page.keyboard.up('KeyD'); await page.keyboard.down('KeyA'); }
    else { await page.keyboard.up('KeyA'); await page.keyboard.up('KeyD'); }
  }).catch(() => {});
}, 60);
s = await waitFor((x) => x.phase === 'fly' || x.mode === 'over', 'level cleared', 90000);
clearInterval(pilot);
await page.waitForTimeout(150);
await page.keyboard.up('KeyA'); await page.keyboard.up('KeyD'); await page.keyboard.up('Space');
ok(s.phase === 'fly' && s.score >= 600, 'level 1 cleared by play (score ' + s.score + ')');
await page.waitForTimeout(1400);
await shot('5-flythrough');
s = await waitFor((x) => x.level === 2 && x.phase === 'play', 'level 2', 20000);
ok(s.score >= 700 && /level 2\b/.test(s.note), 'level 2 reached with the level bonus');
await shot('6-level2');

// Game over and a new game.
await page.evaluate(() => { const g = window.__arashi.game; g.hero.lives = 0; g.hero.lanestat[g.hero.lane] = 1; });
s = await waitFor((x) => x.mode === 'panel' && x.overlay, 'review game over', 20000);
ok(s.overlay && s.heading === 'Review game over' && s.button === 'Play again', 'review game over panel: not recorded');
await shot('7-gameover');
await page.click('#primary');
s = await waitFor((x) => x.mode === 'running' && x.phase === 'intro', 'new game');
ok(s.score === 0 && s.lives === 3 && s.level === 1, 'Play again starts a fresh game');
await waitFor((x) => x.frame > 3, 'first steps of the new game');
ok(await page.evaluate(() => window.__arashi.replay.steps.length > 0 && window.__arashi.replay.seed === 12345), 'input log is being recorded');

// Levels with Tankers, Spikers and spikes: start on level 5 and let a pilot inside the page fly
// it through the real input layer, loop and renderer.
await page.goto(url + '&level=5');
await page.click('#primary');
s = await waitFor((x) => x.phase === 'play' && x.level === 5, 'level 5 in play', 20000);
ok(/level 5\b/.test(s.note), 'level 5 note');
ok(await page.evaluate(() => { const g = window.__arashi.game; return g.spikers.slice(0, g.grid.numsegs).every((sp) => sp.top === 104) && g.level.tk[0].count === 2 && g.level.spProb === 62; }), 'spikes laid at depth 104, two Tankers owed, Spikers enabled');
await page.evaluate(() => {
  const a = window.__arashi, seen = window.__seen = { tankers: 0, spikers: 0, plasma: 0, message: 0, phases: [] };
  a.game.hero.lives = 5;
  a.input.mouseDown(0);                                       // hold fire
  window.__pilot = setInterval(() => {
    const g = a.game, n = g.grid.numsegs, H = g.hero;
    if (a.mode !== 'running') return;
    if (seen.phases[seen.phases.length - 1] !== g.phase + g.level.lvNumber) seen.phases.push(g.phase + g.level.lvNumber);
    seen.tankers = Math.max(seen.tankers, g.activeTankers);
    seen.spikers = Math.max(seen.spikers, g.spikers.slice(0, n).filter((sp) => sp.direction).length);
    seen.plasma = Math.max(seen.plasma, g.spikers.slice(0, n).filter((sp) => (sp.plasmaF >> 16) <= 120).length);
    if (g.phase === 'spikemsg' && g.message) seen.message++;
    let target = null, best = Infinity;
    if (g.phase === 'play') {
      for (const f of g.flippers) if (f.state === 2 && f.levelF < best) { best = f.levelF; target = f.lane; }
      for (const t of g.tankers) if (t.state === 2 && t.levelF < best) { best = t.levelF; target = t.lane; }
    } else if (g.phase === 'fly' || g.phase === 'spikemsg') {
      best = -1;
      for (let i = 0; i < n; i++) if (g.spikers[i].top > best) { best = g.spikers[i].top; target = i; }
    }
    a.input.keyUp('KeyA'); a.input.keyUp('KeyD');
    if (target !== null) { let d = target - H.lane; if (d > n / 2) d -= n; if (d < -n / 2) d += n; if (d > 0) a.input.keyDown('KeyD'); else if (d < 0) a.input.keyDown('KeyA'); }
  }, 25);
});
await page.waitForFunction(() => window.__seen.tankers > 0 || window.__arashi.game.level.lvNumber > 5, null, { timeout: 60000 });
await shot('8-level5-tanker');
await page.waitForFunction(() => window.__seen.spikers > 0 || window.__arashi.game.level.lvNumber > 5, null, { timeout: 60000 });
await shot('9-level5-spiker');
s = await waitFor((x) => x.phase === 'spikemsg' || x.mode === 'over', 'spike warning', 120000);
ok(s.phase === 'spikemsg', 'the "Avoid Spikes" warning comes before the ride on level 5');
await page.waitForTimeout(700);
await shot('10-avoid-spikes');
s = await waitFor((x) => (x.level === 6 && x.phase === 'play') || x.mode === 'over', 'level 6', 60000);
const seen = await page.evaluate(() => { clearInterval(window.__pilot); window.__arashi.input.clear(); return window.__seen; });
ok(s.level === 6 && s.mode === 'running', 'level 5 cleared and ridden through to level 6');
ok(seen.tankers > 0, 'a Tanker was on the field');
ok(seen.spikers > 0 && seen.plasma > 0, 'Spikers and plasma were on the field');
ok(seen.message > 0 && seen.phases.includes('fly5'), 'warning shown, then the ride');
ok(await page.evaluate(() => window.__arashi.game.spikers.slice(0, 15).every((sp) => sp.top === 96)), 'level 6 lays its own spikes at depth 96');
await shot('11-level6');

// Later levels: Fuseballs on level 11, Pulsars on 17, Fuseball Tankers on 33. A pilot inside the
// page flies each for a while through the real input layer, loop and renderer.
for (const [lv, check] of [[11, 'fuseballs'], [17, 'pulsars'], [33, 'fuseTankers']]) {
  await page.goto(url + '&level=' + lv);
  await page.click('#primary');
  s = await waitFor((x) => x.phase === 'play' && x.level === lv, 'level ' + lv + ' in play', 30000);
  ok(new RegExp('level ' + lv + '\\b').test(s.note), 'level ' + lv + ' note');
  await page.evaluate(() => {
    const a = window.__arashi, seen = window.__seen = { fuseballs: 0, pulsars: 0, blanked: 0, fuseKills: 0, pulsKills: 0, fuseTankers: 0, numbers: 0 };
    a.game.hero.lives = 5;
    a.input.mouseDown(0);
    window.__pilot = setInterval(() => {
      const g = a.game, n = g.grid.numsegs, H = g.hero;
      if (a.mode !== 'running' || g.phase !== 'play') return;
      seen.fuseballs = Math.max(seen.fuseballs, g.numBalls);
      seen.pulsars = Math.max(seen.pulsars, g.activePulsars);
      seen.blanked = Math.max(seen.blanked, H.lanemissing.filter(Boolean).length);
      seen.fuseTankers = Math.max(seen.fuseTankers, g.tankers.filter((t) => t.state === 2 && t.tanktype === 1).length);
      seen.numbers = Math.max(seen.numbers, g.staticScene().numbers.length);
      seen.score = g.hero.score;
      let target = null, best = Infinity;
      for (const f of g.flippers) if (f.state === 2 && f.levelF < best) { best = f.levelF; target = f.lane; }
      for (const t of g.tankers) if (t.state === 2 && t.levelF < best) { best = t.levelF; target = t.lane; }
      for (const p of g.pulsars) if (p.state === 2 && p.levelF < best) { best = p.levelF; target = p.lane; }
      for (const b of g.fuseballs) if (b.activeflag && b.mode > 0 && (b.level << 12) < best && b.sublane > 64 && b.sublane < 192) { best = b.level << 12; target = b.lane; }
      a.input.keyUp('KeyA'); a.input.keyUp('KeyD');
      if (target !== null) { let d = target - H.lane; if (g.grid.wraps) { if (d > n / 2) d -= n; if (d < -n / 2) d += n; } if (d > 0) a.input.keyDown('KeyD'); else if (d < 0) a.input.keyDown('KeyA'); }
      if (g.hero.lives < 2) g.hero.lives = 2;
    }, 25);
  });
  await page.waitForFunction((c) => window.__seen[c] > 0, check, { timeout: 90000 });
  await page.waitForTimeout(1500);
  await shot(`${12 + [11, 17, 33].indexOf(lv)}-level${lv}`);
  const seen = await page.evaluate(() => { clearInterval(window.__pilot); window.__arashi.input.clear(); return window.__seen; });
  if (lv === 11) ok(seen.fuseballs > 0, 'Fuseballs appear on level 11');
  if (lv === 17) {
    ok(seen.pulsars > 0, 'Pulsars appear on level 17');
    await page.waitForTimeout(10);
  }
  if (lv === 33) ok(seen.fuseTankers > 0, 'a Fuseball Tanker appears on level 33');
  await pausePanel();
}

// ---- The full Classic flow (no review start): title, level select, game, saved game, game over,
// name entry, stored tables, a reload, corrupt storage, Practice. ----
const plain = url.split('?')[0];
const shell = () => page.evaluate(() => { const a = window.__arashi, s = a.screen; return { kind: a.mode, stage: s && s.mainStage, select: s && s.current ? s.current.levelnumber : null, level: a.game ? a.game.level.lvNumber : null, phase: a.game ? a.game.phase : null, go: s && s.stage, score: a.game ? a.game.hero.score : null }; });
const waitShell = async (fn, what, ms = 30000) => { const t = Date.now(); for (;;) { const v = await shell(); if (fn(v)) return v; if (Date.now() - t > ms) assert.fail('timed out waiting for ' + what + ': ' + JSON.stringify(v)); await page.waitForTimeout(40); } };
// M6B (owner direction): the game opens on the vector main menu. gotoPlain() loads the page and opens
// Settings from it, as a player would, for the checks that start from the options window; clickStart()
// clicks the menu's START GAME row (rows from y 336 in the 640 x 480 frame, 24 apart).
const gotoPlain = async () => { await page.goto(plain); await page.waitForFunction(() => window.__arashi); if (await page.evaluate(() => window.__arashi.mode === 'MainMenu')) await page.evaluate(() => window.__arashi.openSettings()); };
const mainPoint = (index) => page.evaluate((index) => {
  const c = document.getElementById('screen').getBoundingClientRect(), k = Math.min(c.width / 640, c.height / 480);
  return { x: c.left + (c.width - 640 * k) / 2 + 260 * k, y: c.top + (c.height - 480 * k) / 2 + (336 + index * 24 - 6) * k };
}, index);
const clickStart = async () => { const p = await mainPoint(0); await page.mouse.click(p.x, p.y); };
await gotoPlain();
await page.evaluate(() => localStorage.clear());
await gotoPlain();
await page.click('#primary');
let v = await waitShell((x) => x.kind === 'MainMenu', 'main menu');
ok(await page.evaluate(() => { const m = window.__arashi.mainMenu; return m.row === 'start' && m.rows.join() === 'start,mode,scores,settings' && !m.demo; }), 'main menu: Start game, Mode, High scores, Settings (no suspended run stored)');
await page.waitForFunction(() => window.__arashi.screen.swept, null, { timeout: 30000 });
await shot('20-title-logo');
await page.waitForTimeout(400);
ok(await page.evaluate(() => /main menu/.test(document.getElementById('note').textContent)), 'main menu note');
const cb = await page.locator('#screen').boundingBox();
await clickStart();
v = await waitShell((x) => x.kind === 'LevelSelect', 'level select');
ok(v.select === 1, 'level select opens on the saved-game slot (level 1)');
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250);
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250);
v = await shell();
ok(v.select === 3, 'two presses: level 3');
await shot('21-level-select');
await page.keyboard.press('Space');
v = await waitShell((x) => x.kind === 'running' && x.level === 3, 'game on level 3');
ok(await page.evaluate(() => window.__arashi.review === null && window.__arashi.game.restart === 0), 'a normal Arcade game');
await waitShell((x) => x.phase === 'play', 'play');
await pausePanel();
ok(await page.evaluate(() => !document.getElementById('save-game').hidden && !document.getElementById('save-game').disabled), 'Save game offered while paused in play');
await page.evaluate(() => { window.__arashi.game.hero.score = 1234; });
await page.click('#save-game');
ok(/Game saved \(Arcade\): level 3, score 1234/.test(await page.textContent('#status')), 'game saved');
await page.evaluate(() => { window.__arashi.game.hero.score = 45000; });
await page.click('#end-game');
v = await waitShell((x) => x.kind === 'GameOver', 'game over sequence');
await waitShell((x) => x.go === 'scroll' || x.go === 'initials', 'score table');
await shot('22-game-over-table');
await waitShell((x) => x.go === 'initials', 'name entry', 30000);
await page.waitForTimeout(800);
await shot('23-name-entry');
// R is a letter here, not the renderer toggle (M6B).
for (const k of ['r', 'b', 'c']) { await page.keyboard.press('Key' + k.toUpperCase()); await page.waitForTimeout(120); }
ok(await page.evaluate(() => window.__arashi.settings.renderer === 'classic' && !window.__arashi.display.reduxShown), 'R typed on the name entry does not switch the renderer');
await page.keyboard.press('Enter');
v = await waitShell((x) => x.kind === 'MainMenu', 'back to the title');
ok(await page.evaluate(() => { const r = JSON.parse(localStorage.getItem('arashi-redux.records.v1')); return r.scores.arcade[1].score === 45000 && r.scores.arcade[1].name === 'RBC   ' && r.saved.arcade.lvnum === 3; }), 'table and saved game stored');
await shot('24-top10-after-game');
ok(await page.evaluate(() => window.__arashi.sessionHighest === 2 && window.__arashi.progress.arcadeHighest === 2 && JSON.parse(localStorage.getItem('arashi-redux.progress.v1')).arcadeHighest === 2), 'Arcade progress: level 2 completed, kept in its own key');
// Reload: the tables and the saved game survive; slot 0 resumes it.
await gotoPlain();
ok(await page.evaluate(() => window.__arashi.records.scores.arcade[1].name === 'RBC   '), 'tables persist across a reload');
await page.click('#primary');
await waitShell((x) => x.kind === 'MainMenu', 'title');
await clickStart();
v = await waitShell((x) => x.kind === 'LevelSelect', 'level select');
ok(v.select === 3 && await page.evaluate(() => window.__arashi.screen.current.levelbonus) === 1234, 'slot 0 shows the saved game: level 3 with its score');
await page.keyboard.press('Space');
v = await waitShell((x) => x.kind === 'running', 'resumed game');
ok(v.level === 3 && v.score === 1234, 'the saved game resumes with its score');
await pausePanel();
await page.click('#end-game');
await waitShell((x) => x.kind === 'GameOver', 'game over');
// Corrupt storage falls back to the defaults and keeps the text aside.
await page.evaluate(() => localStorage.setItem('arashi-redux.records.v1', '{broken'));
await gotoPlain();
ok(await page.evaluate(() => window.__arashi.records.scores.arcade[1].name === '------' && localStorage.getItem('arashi-redux.records.v1.corrupt') === '{broken'), 'corrupt records: defaults used, text kept');
// Practice: its own list (odd levels to 95) and counters.
await page.selectOption('#game-mode', '1');
await page.click('#primary');
await waitShell((x) => x.kind === 'MainMenu', 'title');
await clickStart();
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
ok(await page.evaluate(() => { const s = window.__arashi.screen; return s.restart === 1 && s.stable[s.stable.length - 1].levelnumber === 95; }), 'Practice lists odd levels to 95');
await page.keyboard.press('Space');
await waitShell((x) => x.phase === 'play', 'practice game');
await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__arashi.game.staticScene().counters.length === 2), 'Practice counters shown');
await shot('25-practice');

// ---- Sound (M3B): unlock on a gesture, the original calls reach the engine, pause/resume, settings,
// volume keys, sound check; no requests beyond the page itself. ----
const audio = () => page.evaluate(() => { const a = window.__arashi.audio; return { state: a.state, ctx: a.ctx ? a.ctx.state : null, time: a.ctx ? a.ctx.currentTime : 0, played: a.played, trace: a.trace.map((t) => t.call + ' -> ' + t.result) }; });
await gotoPlain();
let au = await audio();
ok(au.state === 'locked' && au.ctx === null, 'no audio context before a gesture: ' + au.state);
ok(/first click or key/.test(await page.textContent('#audio-state')), 'the page says sound starts with the first click');
await page.click('#primary');
await waitShell((x) => x.kind === 'MainMenu', 'title');
au = await audio();
ok(au.state === 'running' || au.state === 'starting', 'Start click starts the audio context (' + au.state + ', context ' + au.ctx + ')');
const t1 = au.time; await page.waitForTimeout(500); au = await audio();
const audioClockRuns = au.time > t1;
ok(true, 'audio context clock ' + (audioClockRuns ? 'advancing (' + (au.time - t1).toFixed(2) + ' s in 0.5 s)' : 'not advancing in this headless run'));
for (let i = 0; i < 300 && !(await audio()).trace.some((l) => /Blast/.test(l)); i++) await page.waitForTimeout(50);
au = await audio();
ok(au.trace.slice(0, 2).join(' | ') === 'A999 Blast -> A | B999! Blast -> B', 'title lightning: Blast on both channels: ' + au.trace.slice(0, 2).join(' | '));
ok(au.played >= 2, 'sources started: ' + au.played);
ok(await page.evaluate(() => window.__arashi.settings.soundSet === 'original' && document.getElementById('sound-set').value === 'original'), 'original Arashi sounds by default');
ok(await page.evaluate(() => { const b = window.__arashi.audio.buffers.get('Blast'); return !!b && b.length === 34096 && Math.abs(b.sampleRate - 11127.27) < 0.01; }), 'Blast plays the original recording (34096 samples at 11127 Hz)');
await clickStart();
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
await page.keyboard.press('Space');
await waitShell((x) => x.phase === 'play', 'game');
au = await audio();
const chosen = au.trace.filter((l) => /^[AB]0 PhazerIn/.test(l));
ok(chosen.length === 2 && chosen[0].startsWith('A0') && chosen[1].startsWith('B0'), 'level chosen: PlayA and PlayB(PhazerIn, 0): ' + chosen.join(' | '));
await page.keyboard.down('Space'); await page.waitForTimeout(400); await page.keyboard.up('Space');
au = await audio();
ok(au.trace.some((l) => l.startsWith('A2 PhazerIn')), 'shots call PlayA(PhazerIn, 2)');
await pausePanel();
await page.waitForTimeout(200);
au = await audio();
ok(au.state === 'suspended', 'pause suspends sound (' + au.state + ', context ' + au.ctx + ')');
const pausedPlayed = au.played;
await page.waitForTimeout(400);
ok((await audio()).played === pausedPlayed, 'nothing plays while paused');
await page.locator('#muted').check();
await page.fill('#master-volume', '40');
await page.dispatchEvent('#master-volume', 'input');
ok(await page.evaluate(() => { const st = JSON.parse(localStorage.getItem('arashi-redux.settings.v7')); return st.version === 7 && st.muted === true && st.masterVolume === 40; }), 'sound settings stored (v6)');
ok(/muted/i.test(await page.textContent('#audio-state')), 'the page shows muted');
await shot('26-sound-settings');
await page.locator('#muted').uncheck();
await page.click('#primary');
await waitShell((x) => x.kind === 'running', 'resume');
au = await audio();
ok(au.state === 'running' || au.state === 'starting', 'resume restarts sound (' + au.state + ')');
await page.keyboard.press('Minus');
ok(await page.evaluate(() => window.__arashi.settings.masterVolume) === 38, '- lowers the volume one of eight steps (40 -> 38)');
await page.keyboard.press('Equal'); await page.keyboard.press('Equal');
ok(await page.evaluate(() => window.__arashi.settings.masterVolume) === 63, '= raises it (38 -> 50 -> 63)');
ok((await state()).mode === 'running', 'volume keys do not pause or start anything');
if (shots) writeFileSync(`${shots}/${engine}-sound-trace.txt`, (await audio()).trace.join('\n') + '\n');
await pausePanel();
await page.selectOption('#sound-check', 'Springy');
const before = (await audio()).played;
await page.click('#sound-play');
ok(await page.evaluate(() => !!window.__arashi.audio.sources.preview), 'sound check plays the chosen effect');
ok((await audio()).played === before, 'the sound check is outside the game\'s channels');
await page.selectOption('#sound-set', 'authored');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).soundSet === 'authored' && window.__arashi.audio.buffers.size === 0), 'switching to the new effects is stored and reloads the sounds');
await page.click('#sound-play');
ok(await page.evaluate(() => window.__arashi.audio.buffers.get('Springy').length === 7078), 'the new effects play (same length as the original)');
await page.selectOption('#sound-set', 'original');
// ---- Display (M3C, approved): Classic renderer, Dynamic background and title B by default; Redux,
// other backgrounds, the original title and reduced flashing selectable; presets; reduced motion;
// the backing-store cap; then the visual lab page. ----
await gotoPlain();
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.renderer === 'classic' && st.appearance === 'A' && st.reduxBackground === 'black' && st.background === 'dynamic' && st.titleTreatment === 'outline' && st.explicit.length === 0; }), 'approved defaults: Classic, Dynamic, title B; Redux Spectral on black when switched');
ok(await page.evaluate(() => document.getElementById('appearance').value === 'A' && document.getElementById('background').value === 'dynamic' && document.getElementById('title-treatment').value === 'outline'), 'the form shows the defaults');
await page.click('#primary');
await waitShell((x) => x.kind === 'MainMenu', 'title');
await page.waitForFunction(() => window.__arashi.screen.swept, null, { timeout: 30000 });
const sweptAt = Date.now();
ok(await page.evaluate(() => window.__arashi.brand.lines.length === 0), 'REDUX waits while ARASHI lands');
for (let i = 0; i < 400 && !(await page.evaluate(() => window.__arashi.brand.lines.length > 0)); i++) await page.waitForTimeout(25);
const markDelay = Date.now() - sweptAt;
ok(await page.evaluate(() => window.__arashi.brand.kind === 'outline' && window.__arashi.brand.lines.length > 0) && markDelay >= 250 && markDelay < 1800, 'title B appears about half a second after the logo (' + markDelay + ' ms), with the Classic renderer');
await page.waitForTimeout(1200);                // let the mark finish its reveal
await shot('30-title-B-default-classic');
await page.waitForTimeout(2000);
ok(await page.evaluate(() => window.__arashi.brand.lines.length > 40 && window.__arashi.screen.dl.lines.length > 100), 'the logo and the mark stay on the main menu');
// Idle: a demo after 10 s without a choice; a click ends it and the menu is back.
const idleFrom = Date.now();
await page.waitForFunction(() => window.__arashi.mainMenu && window.__arashi.mainMenu.demo, null, { timeout: 20000 });
const idleTook = Date.now() - idleFrom;
ok(idleTook > 4000 && idleTook < 13000 && await page.evaluate(() => window.__arashi.screen.demoId >= 128 && window.__arashi.screen.demoId <= 131), 'a recorded demo starts after about 10 idle seconds (' + idleTook + ' ms after the last wait)');
await page.waitForTimeout(800);
ok(await lit() > 500, 'the demo draws');
await clickStart();
await page.waitForTimeout(200);
ok(await page.evaluate(() => { const m = window.__arashi.mainMenu; return m && !m.demo && window.__arashi.mode === 'MainMenu'; }), 'a click ends the demo: back to the main menu, nothing started');
// PMO finding 4: no demo while the window is unfocused or hidden; the countdown starts again on return.
await page.evaluate(() => { window.__arashi.screen.idle = 195; window.__noFocus = true; window.dispatchEvent(new Event('blur')); });
await page.waitForTimeout(1500);
ok(await page.evaluate(() => !window.__arashi.mainMenu.demo && window.__arashi.mainMenu.idle === 0), 'unfocused: no demo, the idle count held at zero');
await page.evaluate(() => { window.__noFocus = false; window.dispatchEvent(new Event('focus')); });
await page.waitForTimeout(500);
const idleBack = await page.evaluate(() => window.__arashi.mainMenu.idle);
ok(idleBack > 0 && idleBack < 40, 'focus back: the countdown starts again from zero (' + idleBack + ' steps)');
await page.evaluate(() => { window.__arashi.screen.idle = 199; });
await page.waitForFunction(() => window.__arashi.mainMenu.demo, null, { timeout: 5000 });
await page.evaluate(() => { window.__noFocus = true; window.dispatchEvent(new Event('blur')); });
await page.waitForTimeout(400);
ok(await page.evaluate(() => !window.__arashi.mainMenu.demo && window.__arashi.audio.state !== 'running'), 'a demo playing when the window loses focus stops, and the sound with it');
await page.evaluate(() => { window.__noFocus = false; window.dispatchEvent(new Event('focus')); });
// High Scores (PMO review): from the main menu; tables, scrolling by keys, wheel and pad, back.
const recordsBefore = await page.evaluate(() => localStorage.getItem('arashi-redux.records.v1'));
for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowUp');   // up from Start: Settings, then High Scores
ok((await page.evaluate(() => window.__arashi.mainMenu)).row === 'scores', 'High Scores row');
await page.keyboard.press('Enter');
const sc = () => page.evaluate(() => window.__arashi.mainMenu);
const hs0 = await page.evaluate(() => ({ ...window.__arashi.mainMenu, mark: window.__arashi.brand.lines.length, live: document.getElementById('menu-live').textContent, mode: window.__arashi.settings.restart }));
ok(hs0.view === 'scores' && hs0.table === (hs0.mode ? 'practice' : 'arcade') && hs0.first === 1 && hs0.mark === 0 && /High scores, (Arcade|Practice): ranks 1 to 13 of 50/.test(hs0.live), 'High Scores: the current mode\'s table, ranks 1 to 13 of 50, announced (' + JSON.stringify(hs0) + ')');
if (hs0.table === 'practice') await page.keyboard.press('ArrowLeft');
await shot('71-high-scores');
await page.keyboard.press('ArrowDown');
ok(/^14: \d+, .+\. Ranks 2 to 14 of 50\.$/.test(await page.textContent('#menu-live')), 'a scroll by one announces the entry that came into view (' + await page.textContent('#menu-live') + ')');
await page.keyboard.press('PageDown');
ok((await sc()).first === 14 && (await page.textContent('#menu-live')).split('; ').length === 13, 'down one, then a page: the whole page announced, score and name for each rank');
await page.keyboard.press('End');
ok((await sc()).first === 38, 'End: ranks 38 to 50');
const sp = await mainPoint(3);
await page.mouse.move(sp.x, sp.y);
await page.mouse.wheel(0, -100); await page.waitForTimeout(100);
ok((await sc()).first === 37, 'the wheel scrolls');
await page.keyboard.press('ArrowRight');
ok(await page.evaluate(() => { const m = window.__arashi.mainMenu; return m.table === 'practice' && m.first === 1; }), 'right: the Practice table, from its top');
await page.keyboard.press('KeyQ');
ok(await page.evaluate(() => window.__arashi.mainMenu.view === 'menu'), 'Q goes back to the main menu');
await page.keyboard.press('Enter');
await page.keyboard.down('Escape'); for (let i = 0; i < 4; i++) await page.keyboard.down('Escape'); await page.keyboard.up('Escape');
ok(await page.evaluate(() => window.__arashi.mainMenu.view === 'menu' && window.__arashi.mode === 'MainMenu'), 'Escape goes back (held: once, and nothing else)');
await page.keyboard.press('Enter');
await page.evaluate(() => { window.__setPad([]); });
await page.waitForTimeout(200);                     // the pad connects with nothing held (a button held at connection is ignored)
const padPress = async (b) => { await page.evaluate((b) => window.__setPad([b]), b); await page.waitForTimeout(120); await page.evaluate(() => window.__setPad([])); await page.waitForTimeout(120); };
const padT0 = (await sc()).table;
await padPress(13);
let padS = await sc();
ok(padS.first === 2, 'gamepad D-pad down scrolls (' + JSON.stringify(padS) + ')');
await padPress(15);
ok((await sc()).table !== padT0, 'D-pad right switches the table');
await padPress(1);
ok(await page.evaluate(() => window.__arashi.mainMenu.view === 'menu'), 'gamepad B goes back');
await page.evaluate(() => { window.__fakePad = null; });
ok(await page.evaluate(() => localStorage.getItem('arashi-redux.records.v1')) === recordsBefore, 'viewing the scores changed nothing stored');
// Release cleanup: Shift can be bound to the renderer toggle, and then works on the main menu too.
const bindSlot = async (action, slot, code) => {
  await page.evaluate(() => window.__arashi.openSettings());
  await page.evaluate(([a, n]) => document.querySelector(`button[data-action="${a}"][data-slot="${n}"]`).focus(), [action, slot]);
  await page.keyboard.press('Enter'); await page.keyboard.press(code);
  await page.evaluate(() => document.getElementById('primary').click());       // Main menu
  await page.waitForFunction(() => window.__arashi.mode === 'MainMenu');
};
await bindSlot('toggleRenderer', 1, 'ShiftLeft');
ok(await page.evaluate(() => window.__arashi.settings.keys.toggleRenderer.includes('ShiftLeft')), 'Shift bound to the toggle');
const shownMM = await page.evaluate(() => window.__arashi.display.reduxShown);
await page.keyboard.press('ShiftLeft');
ok(await page.evaluate((w) => window.__arashi.display.reduxShown !== w, shownMM), 'Shift switches the look on the main menu');
await page.keyboard.press('ShiftLeft');
await bindSlot('toggleRenderer', 1, 'Backspace');                                // clears it again
// Release cleanup: Pause bound to an arrow pauses play, but the level select still scrolls with it.
await bindSlot('pause', 1, 'ArrowRight');
ok(await page.evaluate(() => window.__arashi.settings.keys.pause.includes('ArrowRight')), 'Pause bound to ArrowRight (taken from steering)');
await page.evaluate(() => { const m = window.__arashi.mainMenu; return m; });
while ((await page.evaluate(() => window.__arashi.mainMenu.row)) !== 'start') await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
const sel0 = await page.evaluate(() => { const s = window.__arashi.screen; return s.stable.indexOf(s.current); });
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
ok(await page.evaluate((i) => { const s = window.__arashi.screen; return window.__arashi.mode === 'LevelSelect' && s.stable.indexOf(s.current) === i + 1; }, sel0), 'ArrowRight still moves the level select (it does not pause it)');
await page.keyboard.press('KeyQ');
await waitShell((x) => x.kind === 'MainMenu', 'back to the main menu');
await page.evaluate(() => window.__arashi.openSettings());
await page.click('#restore-controls');
await page.evaluate(() => document.getElementById('primary').click());
await page.waitForFunction(() => window.__arashi.mode === 'MainMenu');
await pausePanel();
const dprBefore = await page.evaluate(() => document.getElementById('screen').width);
// M6B: choosing a Redux appearance shows it; no effect sliders or developer controls in the game.
await page.selectOption('#appearance', 'B');
await page.selectOption('#reduce-flashing', 'strict');
ok(await page.evaluate(() => { const st = JSON.parse(localStorage.getItem('arashi-redux.settings.v7')); return st.renderer === 'redux' && st.appearance === 'B' && st.reduceFlashing === 'strict' && ['renderer', 'appearance', 'reduceFlashing'].every((k) => st.explicit.includes(k)) && !st.explicit.includes('background'); }), 'chosen display settings are stored as chosen (v7); the rest still follow the defaults');
ok(await page.evaluate(() => window.__arashi.display.reduxShown && window.__arashi.display.appearance === 'B' && window.__arashi.display.flashMode === 'strict'), 'Redux Glass shown; no full-screen flashes');
ok(await page.evaluate(() => ['look', 'glow', 'thickness', 'particles', 'trails', 'candidate-look', 'candidate-tweaks', 'redux-review-controls'].every((id) => !document.getElementById(id))), 'no effect sliders or developer controls in the production settings');
ok(await page.evaluate(() => { const c = document.getElementById('screen'), r = c.getBoundingClientRect(); return c.width <= r.width * 2 + 1 && c.width * c.height <= 8.4e6; }), 'Redux backing store within the cap (' + dprBefore + ' px wide before)');
await page.click('#preset-original');
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.renderer === 'classic' && st.background === 'black' && st.titleTreatment === 'classic' && ['renderer', 'background', 'titleTreatment'].every((k) => st.explicit.includes(k)) && st.appearance === 'B'; }), 'Original look preset: Classic, black, original title, kept as chosen; the Redux appearance stays chosen for R');
const unrelated = await page.evaluate(() => JSON.stringify((({ masterVolume, muted, sensitivity, mouseMode, keys, restart }) => ({ masterVolume, muted, sensitivity, mouseMode, keys, restart }))(window.__arashi.settings)));
await page.click('#preset-default');
ok(await page.evaluate((u) => { const st = window.__arashi.settings; return st.renderer === 'classic' && st.appearance === 'A' && st.reduxBackground === 'black' && st.background === 'dynamic' && st.titleTreatment === 'outline' && st.reduceFlashing === 'auto' && st.reduceMotion === 'auto' && st.explicit.length === 0
  && JSON.stringify((({ masterVolume, muted, sensitivity, mouseMode, keys, restart }) => ({ masterVolume, muted, sensitivity, mouseMode, keys, restart }))(st)) === u; }, unrelated), 'Restore display defaults restores only the display settings');
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.waitForTimeout(100);
ok(await page.evaluate(() => window.__arashi.display.prefersReducedMotion && window.__arashi.display.flashMode === 'strict'), 'Auto: no full-screen flashes under the system reduced-motion setting');
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.waitForTimeout(100);
ok(await page.evaluate(() => window.__arashi.display.flashMode === 'off'), 'Auto without it: flashes as the original');

// ---- M6B: live Classic / Redux switching, the shared settings and preview, persistence. ----
await page.goto(url);
await page.evaluate(() => { localStorage.removeItem('arashi-redux.settings.v7'); });
await page.goto(url);
const previewLit = () => page.evaluate(() => { const c = document.getElementById('display-preview'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; });
ok(await page.evaluate(() => window.__arashi.settings.renderer === 'classic' && !window.__arashi.display.reduxShown), 'first launch: Classic');
ok(await previewLit() > 200, 'the main menu shows a preview of the selected Redux appearance');
ok(/Showing: Classic\. R switches/.test(await page.textContent('#renderer-state')), 'the settings say what is shown and which key switches');
await page.click('#primary');
await waitFor((x) => x.mode === 'running' && x.phase === 'play', 'M6B play', 20000);
const m6b0 = await page.evaluate(() => ({ changes: window.__arashi.replay.optionChanges.length, frame: window.__arashi.game.frameCounter }));
await page.keyboard.press('KeyR');
ok(await page.evaluate(() => { const a = window.__arashi, t = document.getElementById('renderer-toast'); return a.display.reduxShown && a.settings.renderer === 'redux' && a.mode === 'running' && !t.hidden && t.textContent === 'Redux · Spectral'; }), 'R switches to Redux at once, in play, with a short confirmation; the game keeps running');
await page.waitForTimeout(500);
ok(await page.evaluate((b) => { const a = window.__arashi; return a.game.frameCounter > b.frame + 3 && a.replay.optionChanges.length === b.changes && a.input.held.size === 0; }, m6b0), 'the run went on; nothing recorded; R never held as a game key');
ok(await lit() > 500, 'Redux draws the game');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).renderer === 'redux'), 'the renderer is remembered');
await shot('m6b-1-toggle-redux-spectral');
await page.waitForTimeout(1800);
ok(await page.evaluate(() => document.getElementById('renderer-toast').hidden), 'the confirmation goes by itself');
await page.keyboard.press('KeyR');
ok(await page.evaluate(() => !window.__arashi.display.reduxShown && document.getElementById('renderer-toast').textContent === 'Classic'), 'R again: Classic');
await page.keyboard.press('KeyR');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'paused', 'Escape pauses');
await page.keyboard.press('KeyR');
ok(await page.evaluate(() => !window.__arashi.display.reduxShown && window.__arashi.mode === 'paused' && window.__arashi.menu.open), 'R in the pause menu switches the look (the field is in view), still paused');
await page.keyboard.press('KeyR');
await toPanel();
await page.keyboard.press('KeyR');
ok(await page.evaluate(() => window.__arashi.display.reduxShown && window.__arashi.mode === 'paused'), 'R does nothing in the options window');
await page.selectOption('#appearance', 'C');
ok(await page.evaluate(() => window.__arashi.display.appearance === 'C' && window.__arashi.display.reduxShown && /Redux · Rails/.test(document.getElementById('renderer-state').textContent)), 'the pause menu settings choose the appearance');
ok(await previewLit() > 200, 'the pause menu preview shows the paused game in the selected appearance');
await page.selectOption('#redux-background', 'nebula');
ok(await page.evaluate(() => window.__arashi.display.reduxBackground === 'nebula'), 'backdrop chosen');
await shot('m6b-2-pause-settings');
await page.selectOption('#appearance', 'B');
await page.selectOption('#redux-background', 'black');
await page.click('#primary');
await waitFor((x) => x.mode === 'running', 'resume after display settings');
// A fly-through: level 1 cleared by the pilot; R switches mid-flight.
await page.keyboard.down('Space');
// The same pilot as above; with the corrected steering D turns counter-clockwise, so the keys swap.
const pilot6 = setInterval(() => {
  page.evaluate(() => {
    const g = window.__arashi.game; if (g.phase !== 'play') return 0;
    let best = null; for (const f of g.flippers) if (f.state === 2 && (!best || f.levelF < best.levelF)) best = f;
    if (!best) return 0;
    const n = g.grid.numsegs; let d = best.lane - g.hero.lane; if (d > n / 2) d -= n; if (d < -n / 2) d += n;
    return window.__arashi.settings.reverseKeys ? -Math.sign(d) : Math.sign(d);
  }).then(async (dir) => {
    if (dir > 0) { await page.keyboard.up('KeyA'); await page.keyboard.down('KeyD'); }
    else if (dir < 0) { await page.keyboard.up('KeyD'); await page.keyboard.down('KeyA'); }
    else { await page.keyboard.up('KeyA'); await page.keyboard.up('KeyD'); }
  }).catch(() => {});
}, 60);
await waitFor((x) => x.phase === 'fly' || x.phase === 'flywait', 'fly-through', 90000);
clearInterval(pilot6);
await page.waitForTimeout(150);
await page.keyboard.up('KeyA'); await page.keyboard.up('KeyD'); await page.keyboard.up('Space');
await page.keyboard.press('KeyR');
await page.waitForTimeout(150);
ok(await page.evaluate(() => !window.__arashi.display.reduxShown && ['fly', 'flywait', 'intro'].includes(window.__arashi.game.phase)), 'R switches to Classic during the fly-through');
await page.keyboard.press('KeyR');
await page.waitForTimeout(120);
ok(await page.evaluate(() => { const d = window.__arashi.display; return d.reduxShown && d.studyTrace && (d.studyTrace.fields.length > 0 || d.studyTrace.starfields.length > 0); }), 'and back to Redux mid-flight: the travel layers are there (no Classic frame)');
await shot('m6b-3-flythrough-glass');
await waitFor((x) => x.level === 2 && x.phase === 'play', 'level 2', 60000);
ok(await page.evaluate(() => window.__arashi.display.reduxShown && window.__arashi.mode === 'running'), 'Redux carried into the next level');
// Rebinding follows the existing rule: R taken by Fire leaves the toggle without a key.
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'paused', 'pause for rebinding');
await toPanel();
await page.evaluate(() => document.querySelector('button[data-action="fire"][data-slot="1"]').focus());
await page.keyboard.press('Enter'); await page.keyboard.press('KeyR');
ok(await page.evaluate(() => { const k = window.__arashi.settings.keys; return k.fire.includes('KeyR') && k.toggleRenderer.length === 0; }) && /taken from Toggle Classic \/ Redux/.test(await page.textContent('#controls-status')), 'binding R to Fire takes it from the toggle, as for any action');
ok(/No key is set for Toggle Classic \/ Redux/.test(await page.textContent('#renderer-state')), 'the display settings say the toggle has no key');
await page.evaluate(() => document.querySelector('button[data-action="toggleRenderer"][data-slot="0"]').focus());
await page.keyboard.press('Enter'); await page.keyboard.press('KeyT');
ok(await page.evaluate(() => window.__arashi.settings.keys.toggleRenderer[0] === 'KeyT'), 'the toggle rebinds to T');
await page.click('#primary');
await waitFor((x) => x.mode === 'running', 'resume after rebinding');
await page.keyboard.press('KeyT');
ok(await page.evaluate(() => !window.__arashi.display.reduxShown), 'T switches now');
await page.keyboard.press('KeyT');
// PMO finding 2: a custom toggle key works the same in play and in the menus, and never locks a menu.
const rebindToggle = async (code) => {
  await page.keyboard.press('Escape'); await toPanel();
  await page.evaluate(() => document.querySelector('button[data-action="toggleRenderer"][data-slot="0"]').focus());
  await page.keyboard.press('Enter'); await page.keyboard.press(code);
  await page.keyboard.press('Escape');                            // back to the pause menu
};
const shown = () => page.evaluate(() => window.__arashi.display.reduxShown);
await rebindToggle('KeyW');
ok(await page.evaluate(() => window.__arashi.settings.keys.toggleRenderer[0] === 'KeyW' && window.__arashi.menu.open), 'toggle bound to W');
let was = await shown();
await page.keyboard.press('KeyW');
ok(await shown() !== was && (await page.evaluate(() => window.__arashi.menu)).row === 'resume', 'W switches the look in the pause menu too (it no longer moves the selection there)');
await page.keyboard.press('ArrowDown');
ok((await page.evaluate(() => window.__arashi.menu)).row === 'look', 'the arrows still move');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'running', 'resume');
was = await shown();
await page.keyboard.press('KeyW');
ok(await shown() !== was, 'and W switches in play');
await rebindToggle('ArrowUp');
ok(await page.evaluate(() => window.__arashi.settings.keys.toggleRenderer[0] === 'ArrowUp'), 'toggle bound to an arrow (up)');
was = await shown();
await page.keyboard.press('ArrowUp');
ok(await shown() === was && (await page.evaluate(() => window.__arashi.menu)).row === 'settings', 'in the pause menu the arrow keeps moving the selection (the menu stays usable)');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'running', 'resume');
await page.keyboard.press('ArrowUp');
ok(await shown() !== was, 'in play the arrow switches the look');
await page.keyboard.press('ArrowUp');
await rebindToggle('KeyT');
await page.keyboard.press('Escape');
await page.goto(url);
ok(await page.evaluate(() => { const a = window.__arashi; return a.display.reduxShown && a.settings.appearance === 'B' && a.settings.keys.toggleRenderer[0] === 'KeyT'; }), 'after a reload: Redux Glass, the new key');
await page.click('#restore-controls');
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.keys.toggleRenderer[0] === 'KeyR' && st.mouseMode === 'left-clockwise' && st.reverseKeys === true; }), 'Restore default controls: R, corrected steering');
await page.click('#preset-default');

// ---- M4A: controls, remapping by keyboard alone, gamepad, autofire, progress, restart, auto-resume. ----
await gotoPlain();
await page.evaluate(() => { localStorage.removeItem('arashi-redux.settings.v7'); localStorage.removeItem('arashi-redux.progress.v1'); });
await gotoPlain();
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.version === 7 && st.controlPreset === 'modern' && st.autofire === 'off' && st.progression === 'saved' && st.mouseMode === 'left-clockwise' && st.reverseKeys === true && st.renderer === 'classic'; }), 'M4A defaults (M6B): modern keys, autofire off, saved progress, corrected steering, Classic');
ok(await page.evaluate(() => [...document.querySelectorAll('#panel fieldset legend')].map((l) => l.textContent).join('|') === 'Game|Controls|Gamepad|Play and accessibility|Display|Sound'), 'settings in labelled sections');
// Keyboard only: Tab to the Fire "Key 1" button, Enter, then press F.
await page.focus('#primary');
let reached = false;
for (let i = 0; i < 60 && !reached; i++) { await page.keyboard.press(TAB); reached = await page.evaluate(() => document.activeElement && document.activeElement.dataset.action === 'fire' && document.activeElement.dataset.slot === '0'); }
ok(reached, 'the key table is reachable with Tab');
ok(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== 'none'), 'visible focus on the focused control');
await page.keyboard.press('Enter');
ok(/Press the key for Fire/.test(await page.textContent('#controls-status')), 'Enter starts listening for a key');
await page.keyboard.press('KeyF');
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.keys.fire[0] === 'KeyF' && st.controlPreset === 'custom' && JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).keys.fire[0] === 'KeyF'; }), 'F bound to fire, stored, preset now custom');
ok(await page.evaluate(() => document.activeElement && document.activeElement.dataset.action === 'fire'), 'focus stays on the changed control');
await page.evaluate(() => document.querySelector('button[data-action="fire"][data-slot="1"]').focus());
await page.keyboard.press('Enter'); await page.keyboard.press('KeyE');
ok(await page.evaluate(() => window.__arashi.settings.keys.zap.length === 0) && /taken from Superzapper/.test(await page.textContent('#controls-status')), 'a key taken from another action is reported');
await page.evaluate(() => document.querySelector('button[data-action="fire"][data-slot="1"]').focus());
await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
ok(/Not changed/.test(await page.textContent('#controls-status')) && (await page.evaluate(() => window.__arashi.mode)) === 'panel', 'Escape cancels listening and does not pause');
await page.click('#restore-controls');
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.keys.fire[0] === 'Space' && st.keys.zap[0] === 'KeyE' && st.controlPreset === 'modern'; }), 'restore default controls');
await page.selectOption('#control-preset', 'original');
ok(await page.evaluate(() => { const k = window.__arashi.settings.keys; return k.right[0] === 'KeyZ' && k.left[0] === 'ShiftLeft' && k.fire[0] === 'Comma' && k.zap[0] === 'Space'; }), 'original preset: Z, Shift, comma, Space');
// Play with the original keys and the gamepad.
await page.click('#primary');
await waitShell((x) => x.kind === 'MainMenu', 'title');
await page.keyboard.press('Enter');                               // START GAME
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
await page.keyboard.press('Comma');
await waitShell((x) => x.phase === 'play', 'game (original keys)', 30000);
let rp = await page.evaluate(() => window.__arashi.game.hero.rawpos);
await page.keyboard.down('KeyZ'); await page.waitForTimeout(400); await page.keyboard.up('KeyZ');
ok(await page.evaluate((x) => window.__arashi.game.hero.rawpos !== x, rp), 'Z moves the ship (original keys)');
await page.keyboard.down('Comma'); await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__arashi.game.shots.length > 0), 'comma fires');
await page.keyboard.up('Comma');
await page.evaluate(() => window.__setPad([]));
await page.waitForTimeout(200);
ok(/Smoke test pad/.test(await page.textContent('#pad-status')), 'gamepad noticed');
rp = await page.evaluate(() => window.__arashi.game.hero.rawpos);
await page.evaluate(() => window.__setPad([], [0.9, 0])); await page.waitForTimeout(400); await page.evaluate(() => window.__setPad([]));
ok(await page.evaluate((x) => window.__arashi.game.hero.rawpos !== x, rp), 'stick moves the ship');
await page.evaluate(() => window.__setPad([0])); await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__arashi.game.shots.length > 0), 'A fires');
await page.evaluate(() => window.__setPad([]));
await page.evaluate(() => { window.__fakePad = null; });
await page.waitForTimeout(200);
ok((await state()).mode === 'paused' && /gamepad was disconnected/i.test((await page.evaluate(() => window.__arashi.menu)).message), 'disconnecting the gamepad pauses (the pause menu says why)');
await page.evaluate(() => window.__setPad([9])); await page.waitForTimeout(150); await page.evaluate(() => window.__setPad([])); await page.waitForTimeout(150);
await page.evaluate(() => window.__setPad([9])); await page.waitForTimeout(150); await page.evaluate(() => window.__setPad([]));
await page.waitForTimeout(150);
ok((await state()).mode === 'running', 'Start resumes (the button that woke the pad is ignored first)');
// Autofire, the information line, quick restart.
await pausePanel();
await page.selectOption('#autofire', 'always');
await page.locator('#hud-info').check();
await page.click('#primary');
await waitShell((x) => x.phase === 'play', 'play', 20000);
await page.waitForTimeout(500);
ok(await page.evaluate(() => window.__arashi.game.shots.length > 0 && window.__arashi.run.assisted), 'autofire fires with no input; the run is marked assisted');
ok(/Enemies left: \d+ · Superzapper: (ready|weak zap left|used)/.test(await page.textContent('#info')), 'enemy count and superzapper state below the screen');
await shot('41-info-line-autofire');
const gamesBefore = await page.evaluate(() => window.__arashi.progress.stats.games.arcade);
const table = await page.evaluate(() => JSON.stringify(window.__arashi.records.scores.arcade));
await pausePanel();
await page.click('#restart-game');
ok(await page.evaluate((n) => window.__arashi.progress.stats.games.arcade === n + 1 && window.__arashi.game.hero.score === 0 && window.__arashi.run.steps < 5 && window.__arashi.mode === 'running', gamesBefore), 'Restart: the run counts, a new game starts');
ok(await page.evaluate((t) => JSON.stringify(window.__arashi.records.scores.arcade) === t, table), 'Restart enters no score');
// Auto-resume after a focus loss, but not after a manual pause.
await pausePanel();
await page.selectOption('#autofire', 'off');
await page.locator('#auto-resume').check();
await page.click('#primary');
await page.evaluate(() => window.dispatchEvent(new Event('blur')));
ok((await state()).mode === 'paused', 'focus loss pauses');
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
await page.waitForTimeout(1400);
const autoResumed = (await state()).mode === 'running', hadFocus = await page.evaluate(() => document.hasFocus());
ok(autoResumed || !hadFocus, 'auto-resume after a second (when the page has focus)');
if (!autoResumed) { await page.click('#primary'); await waitShell((x) => x.kind === 'running', 'manual resume'); }
await pausePanel();
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
await page.waitForTimeout(1400);
ok((await state()).mode === 'paused', 'a manual pause is never resumed by itself');
// Progress: stored, used by the level select, reset with confirmation.
await page.evaluate(() => localStorage.setItem('arashi-redux.progress.v1', JSON.stringify({ ...window.__arashi.progress, arcadeHighest: 21 })));
await gotoPlain();
await page.click('#primary');
await waitShell((x) => x.kind === 'MainMenu', 'title');
await clickStart();
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
ok(await page.evaluate(() => { const s = window.__arashi.screen; return s.stable[s.stable.length - 1].levelnumber === 20; }), 'saved progress (21 completed) offers Arcade starts to level 20, as the script allows');
await page.keyboard.press('KeyQ');
await page.keyboard.press('Escape');
ok(await page.locator('#confirm-row').isHidden(), 'no confirmation showing before a reset is asked for');
await page.click('#reset-progress');
ok(!(await page.locator('#confirm-row').isHidden()) && await page.evaluate(() => document.activeElement.id === 'confirm-no'), 'reset asks first, focus on Cancel');
await page.click('#confirm-no');
ok(await page.evaluate(() => window.__arashi.progress.arcadeHighest === 21), 'Cancel keeps it');
await page.click('#reset-progress'); await page.click('#confirm-yes');
ok(await page.evaluate(() => window.__arashi.progress.arcadeHighest === null && JSON.parse(localStorage.getItem('arashi-redux.progress.v1')).arcadeHighest === null && window.__arashi.highestLastLevel === 9), 'reset: back to level 9, scores untouched');
ok(await page.locator('#confirm-row').isHidden(), 'the confirmation closes');
ok(await page.evaluate(() => { const p = document.getElementById('panel'); return [...p.querySelectorAll('select, button, input')].every((el) => el.getBoundingClientRect().right <= p.getBoundingClientRect().right + 1); }), 'every control fits inside the panel');
await shot('40-settings-panel');

// ---- M4A reliability pass (PMO review of f3eb016): the five corrections, in a real browser. ----
const kd = (code, key, mods = {}) => page.evaluate(([c, k, m]) => { const e = new KeyboardEvent('keydown', { code: c, key: k, bubbles: true, cancelable: true, ...m }); document.body.dispatchEvent(e); return e.defaultPrevented; }, [code, key, mods]);
const ku = (code, key) => page.evaluate(([c, k]) => document.body.dispatchEvent(new KeyboardEvent('keyup', { code: c, key: k, bubbles: true })), [code, key]);
const md = (button, type = 'mousedown') => page.evaluate(([b, t]) => (t === 'mousedown' ? document.getElementById('screen') : window).dispatchEvent(new MouseEvent(t, { button: b, bubbles: true, cancelable: true })), [button, type]);
const pads = (list) => page.evaluate((l) => { window.__pads = l.map((p) => (p ? window.__mkPad(...p) : null)); }, list);
const clearLevel = () => page.evaluate(() => { const L = window.__arashi.game.level; L.flCount = 0; L.fuCount = 0; L.puCount = 0; for (const t of L.tk) t.count = 0; L.spProb = 0; L.totalCount = 0; });
// Panel buttons by the DOM: after keyboard focus deep in the panel, Firefox cannot scroll back to them for a pointer click.
const press1 = (id) => page.evaluate((x) => { const b = document.getElementById(x); b.scrollIntoView({ block: 'center' }); b.click(); }, id);
const toArcadeGame = async () => {
  await press1('primary');
  await waitShell((x) => x.kind === 'MainMenu', 'title');
  await clickStart();
  await waitShell((x) => x.kind === 'LevelSelect', 'level select');
  await page.keyboard.press('Space');
  return waitShell((x) => x.phase === 'play', 'play', 30000);
};
await gotoPlain();
await page.evaluate(() => { localStorage.removeItem('arashi-redux.settings.v7'); localStorage.removeItem('arashi-redux.progress.v1'); });
await gotoPlain();
// 1. Browser shortcuts first: Ctrl / Cmd / Alt with bound keys do nothing in the game and are not blocked.
await page.focus('button[data-action="fire"][data-slot="0"]'); await page.keyboard.press('Enter');
ok(await kd('KeyK', 'k', { ctrlKey: true }) === false && await kd('ControlLeft', 'Control', { ctrlKey: true }) === false &&
  /Press the key for Fire/.test(await page.textContent('#controls-status')) && await page.evaluate(() => window.__arashi.settings.keys.fire[0] === 'Space'), 'key capture: Ctrl+K and Ctrl itself go to the browser, nothing bound');
await page.keyboard.press('Escape');
await toArcadeGame();
const volBefore = await page.evaluate(() => window.__arashi.settings.masterVolume);
const mods = [];
for (const [code, key, m] of [['KeyD', 'd', { ctrlKey: true }], ['KeyA', 'a', { metaKey: true }], ['ArrowRight', 'ArrowRight', { altKey: true }], ['Space', ' ', { ctrlKey: true }], ['KeyE', 'e', { altKey: true }], ['KeyP', 'p', { ctrlKey: true }], ['KeyP', 'p', { metaKey: true }], ['Escape', 'Escape', { ctrlKey: true }], ['KeyT', 't', { ctrlKey: true }], ['Minus', '-', { ctrlKey: true }], ['Equal', '=', { metaKey: true }]]) mods.push(await kd(code, key, m));
await page.waitForTimeout(150);
ok(mods.every((p) => p === false), 'Ctrl / Cmd / Alt combinations are never blocked (bound and unbound keys)');
ok(await page.evaluate((v) => { const a = window.__arashi; return a.mode === 'running' && a.input.held.size === 0 && !a.input.zap && a.settings.masterVolume === v; }, volBefore), '…and reach neither the game, pause nor the volume');
for (const [code, key] of [['KeyD', 'd'], ['KeyA', 'a'], ['KeyE', 'e']]) await ku(code, key);
ok(await kd('KeyD', 'd') === true && await page.evaluate(() => window.__arashi.input.held.has('KeyD')), 'without a modifier D is the game\'s and is blocked from the browser');
await kd('MetaLeft', 'Meta', { metaKey: true });
ok(await page.evaluate(() => window.__arashi.input.held.size === 0), 'Cmd lets go of held keys (no key-up comes on macOS)');
await ku('KeyD', 'd');
// 2. Controller handoff and focus.
await pads([[0, 'Pad A'], [1, 'Pad B']]);
await page.waitForTimeout(200);
ok(/Pad A/.test(await page.textContent('#pad-status')) && (await state()).mode === 'running', 'two pads: the first is used');
await pads([null, [1, 'Pad B', [0], [0.9, 0]]]);
await page.waitForTimeout(200);
ok((await state()).mode === 'paused' && /gamepad changed \(now Pad B\)/.test((await page.evaluate(() => window.__arashi.menu)).message), 'pad A unplugged while B is held: pauses, says so');
await pads([null, [1, 'Pad B', [0, 9], [0.9, 0]]]); await page.waitForTimeout(150);
ok((await state()).mode === 'running', 'Start on B resumes');
rp = await page.evaluate(() => window.__arashi.game.hero.rawpos);
await page.waitForTimeout(400);
ok(await page.evaluate((x) => { const a = window.__arashi; return !a.input.pad.right && !a.input.pad.fire && a.game.hero.rawpos === x; }, rp), 'B\'s stick and fire, held since before, are ignored');
await pads([null, [1, 'Pad B']]); await page.waitForTimeout(150);
await pads([null, [1, 'Pad B', [], [0.9, 0]]]); await page.waitForTimeout(300);
ok(await page.evaluate((x) => window.__arashi.input.pad.right && window.__arashi.game.hero.rawpos !== x, rp), 'released and pushed again: B steers');
await pads([null, [1, 'Pad B']]); await page.waitForTimeout(100);
await pausePanel();
await page.evaluate(() => { window.__noFocus = true; });
await pads([null, [1, 'Pad B', [9]]]); await page.waitForTimeout(250);
ok((await state()).mode === 'paused', 'Start does nothing while the page has no focus');
await page.evaluate(() => { window.__noFocus = false; }); await page.waitForTimeout(250);
ok((await state()).mode === 'paused', 'focus back with Start still held: still paused');
await pads([null, [1, 'Pad B']]); await page.waitForTimeout(150);
await pads([null, [1, 'Pad B', [9]]]); await page.waitForTimeout(150);
await pads([null, [1, 'Pad B']]); await page.waitForTimeout(100);
ok((await state()).mode === 'running', 'released and pressed again: resumes');
// 4. Fire on two mouse buttons; toggle autofire from the mouse.
await pausePanel();
await page.selectOption('#mouse-2', 'fire');
await press1('primary');
await waitShell((x) => x.kind === 'running', 'resumed');
await md(0); await md(2); await md(0, 'mouseup');
await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__arashi.input.button && window.__arashi.game.shots.length > 0), 'fire on two buttons: one let go, the other still fires');
await md(2, 'mouseup');
ok(await page.evaluate(() => !window.__arashi.input.button), 'both let go: no fire');
await pausePanel();
await page.selectOption('#autofire', 'toggle');
await press1('primary');
await waitShell((x) => x.kind === 'running', 'resumed');
await md(0); await md(0, 'mouseup'); await page.waitForTimeout(400);
ok(await page.evaluate(() => window.__arashi.input.autofireOn && window.__arashi.game.shots.length > 0), 'toggle autofire: a mouse fire press starts it');
await md(0); await page.waitForTimeout(1500);
ok(await page.evaluate(() => !window.__arashi.input.autofireOn && window.__arashi.game.shots.length === 0), 'another press stops it, even with the button still held');
await md(0, 'mouseup');
await pausePanel();
await page.selectOption('#autofire', 'off'); await page.selectOption('#mouse-2', 'zap');
// 3. Gamepad on the name entry: Start finishes it (it does not pause).
await page.evaluate(() => { window.__arashi.game.hero.score = 46000; });
await press1('end-game');
await waitShell((x) => x.go === 'initials', 'name entry', 40000);
await page.waitForTimeout(500);
for (const b of [14, 0]) { await pads([null, [1, 'Pad B', [b]]]); await page.waitForTimeout(150); await pads([null, [1, 'Pad B']]); await page.waitForTimeout(150); }
await pads([null, [1, 'Pad B', [9]]]); await page.waitForTimeout(150); await pads([null, [1, 'Pad B']]);
await waitShell((x) => x.kind === 'MainMenu', 'title after the pad finished the name entry', 10000);
ok(await page.evaluate(() => window.__arashi.records.scores.arcade.some((e) => e.score === 46000)), 'Start finished the name entry and the score was entered');
const press = async (b) => { await pads([null, [1, 'Pad B', [b]]]); await page.waitForTimeout(150); await pads([null, [1, 'Pad B']]); await page.waitForTimeout(150); };
const selIndex = () => page.evaluate(() => { const s = window.__arashi.screen; return s.stable ? s.stable.indexOf(s.current) : null; });
await press(0);
await waitShell((x) => x.kind === 'LevelSelect', 'A opens the level select');
const i0 = await selIndex();
await press(15);
ok(await selIndex() === i0 + 1, 'D-pad right: next start');
await press(1);
await waitShell((x) => x.kind === 'MainMenu', 'B goes back to the main menu');
await press(13);
ok((await page.evaluate(() => window.__arashi.mainMenu)).row === 'mode', 'D-pad down moves the main menu selection');
await press(12);
ok((await page.evaluate(() => window.__arashi.mainMenu)).row === 'start' && (await state()).mode === 'MainMenu', 'and up again; the menu never pauses');
await page.evaluate(() => { window.__pads = null; });
await page.waitForTimeout(250);
if ((await state()).mode === 'paused') await press1('primary');   // the pad going away pauses the title
await waitShell((x) => x.kind === 'MainMenu', 'title running');
// 3. Level select: a remapped arrow moves the way it is bound.
await page.evaluate(() => window.__arashi.openSettings());
await waitShell((x) => x.kind === 'panel', 'Settings: the options window');
await page.focus('button[data-action="left"][data-slot="0"]'); await page.keyboard.press('Enter');
await page.keyboard.press('ArrowRight');
ok(await page.evaluate(() => { const k = window.__arashi.settings.keys; return k.left[0] === 'ArrowRight' && k.right[0] === 'KeyD'; }), 'ArrowRight bound to counter-clockwise');
await press1('primary');
await waitShell((x) => x.kind === 'MainMenu', 'title');
await clickStart();
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
const j0 = await selIndex();
await page.keyboard.press('KeyD'); await page.waitForTimeout(150); await page.keyboard.press('KeyD'); await page.waitForTimeout(150);
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
ok(await selIndex() === j0 + 1, 'D, D, then ArrowRight (bound left): forward two, back one');
await page.keyboard.press('KeyQ');
await waitShell((x) => x.kind === 'MainMenu', 'Q: back to the main menu');
await page.evaluate(() => window.__arashi.openSettings());
await waitShell((x) => x.kind === 'panel', 'Settings: back to the options');
await press1('restore-controls');
// 5. Progress written when a level is completed: kept through a reload before game over.
await page.evaluate(() => localStorage.removeItem('arashi-redux.progress.v1'));
await gotoPlain();
const startAt = (await toArcadeGame()).level;
await clearLevel();
await waitShell((x) => x.level === startAt + 1, 'next level', 40000);
ok(await page.evaluate((n) => { const p = JSON.parse(localStorage.getItem('arashi-redux.progress.v1')); return p.arcadeHighest === n && p.stats.games.arcade === 0 && window.__arashi.run && !window.__arashi.run.ended; }, startAt), `level ${startAt} completed: stored at once, mid-game, statistics untouched`);
await gotoPlain();
ok(await page.evaluate((n) => window.__arashi.progress.arcadeHighest === n && window.__arashi.highestLastLevel === Math.max(9, n), startAt), 'reloaded before game over: the completed level is kept');
// Review starts and Practice never write it.
await page.goto(url);
await press1('primary');
await waitShell((x) => x.phase === 'play', 'review play', 30000);
await clearLevel();
await waitShell((x) => x.level === 2, 'review next level', 40000);
await gotoPlain();
await page.selectOption('#game-mode', '1');
const pStart = (await toArcadeGame()).level;
await clearLevel();
await waitShell((x) => x.level === pStart + 1, 'practice next level', 40000);
ok(await page.evaluate((n) => JSON.parse(localStorage.getItem('arashi-redux.progress.v1')).arcadeHighest === n, startAt), 'a review start and a Practice game completing levels change nothing');
await gotoPlain();
await page.selectOption('#game-mode', '0');

// ---- M4B: suspended runs (issue #18). ----
const SK = (m) => 'arashi-redux.suspend.v1.' + m;
const stored = (m = 'arcade') => page.evaluate((k) => localStorage.getItem(k), SK(m));
const legacy = () => page.evaluate(() => ['arashi-redux.records.v1', 'arashi-redux.progress.v1'].map((k) => localStorage.getItem(k)).join('\n'));
const idle = () => page.waitForFunction(() => !window.__arashi.suspendBusy, null, { timeout: 30000 });
const listText = () => page.textContent('#suspend-list');
await gotoPlain();
await page.evaluate(() => { localStorage.removeItem('arashi-redux.suspend.v1.arcade'); localStorage.removeItem('arashi-redux.suspend.v1.practice'); });
await gotoPlain();
ok((await listText()).trim() === 'None.', 'no suspended run listed at first');
await toArcadeGame();
await page.keyboard.down('KeyD'); await page.keyboard.down('Space'); await page.waitForTimeout(600); await page.keyboard.up('KeyD'); await page.keyboard.up('Space');
await pausePanel();
await page.selectOption('#sensitivity', '7');                      // an option change during the run
await page.selectOption('#autofire', 'always');                    // assisted
await press1('primary');
await waitShell((x) => x.kind === 'running', 'resumed');
await page.waitForTimeout(500);
await pausePanel();
ok(await page.evaluate(() => { const b = document.getElementById('suspend-run'); return !b.hidden && !b.disabled && b.getAttribute('aria-describedby') === 'suspend-reason'; }), 'pause menu: Suspend run offered');
await shot('50-pause-suspend');
const susp0 = await page.evaluate(() => { const a = window.__arashi; return { hash: a.stateHash(), id: a.run.id, steps: a.run.steps, games: a.progress.stats.games.arcade, frame: a.game.frameCounter, changes: a.replay.optionChanges.length }; });
const legacyBefore = await legacy();
ok(susp0.changes > 0, 'the run has an option change to carry');
await press1('suspend-run');
await waitShell((x) => x.kind === 'panel', 'back to the options after suspending');
ok(/Run suspended and stored/.test(await page.textContent('#status')) && /Run suspended: Arcade, level \d+/.test(await page.textContent('#panel-text')), 'suspended: says so, back at the options');
ok(await page.evaluate(([k, b]) => { const r = JSON.parse(localStorage.getItem(k)); return r.format === 2 && /^[0-9a-f]{16}$/.test(r.sum) && r.id === b.id && r.stepCount === b.steps && r.run.assisted && r.check === b.hash; }, [SK('arcade'), susp0]), 'stored: this run, every step, assisted, with its state check');
ok(await legacy() === legacyBefore && await page.evaluate((n) => window.__arashi.progress.stats.games.arcade === n, susp0.games), 'scores, saved games and progress untouched; the game is not counted');
ok(/Arcade, level \d+, score \d+/.test(await listText()), 'listed under Game');
await gotoPlain();
await page.waitForTimeout(600);
ok((await state()).mode === 'panel' && await page.evaluate(() => window.__arashi.screen === null) && await stored() !== null, 'reload: nothing resumes by itself');
await shot('51-suspended-list');
await page.selectOption('#autofire', 'off');
await page.evaluate(() => window.__setPad([0]));                   // fire held on the pad while restoring
await page.waitForTimeout(150);
const clock0 = await page.evaluate(() => window.__arashi.audioClock);
await page.focus('#primary');
reached = false;
for (let i = 0; i < 40 && !reached; i++) { await page.keyboard.press(TAB); reached = await page.evaluate(() => document.activeElement && document.activeElement.id === 'resume-arcade'); }
ok(reached, 'Resume suspended run is reachable with Tab');
await page.keyboard.press('Enter');
await idle();
await waitShell((x) => x.kind === 'paused', 'restored, paused');
ok(await page.evaluate((h) => window.__arashi.stateHash() === h, susp0.hash), 'restored exactly: the same game state');
ok(await stored() === null, 'taken out of storage: it can be resumed once');
ok(await page.evaluate((b) => { const a = window.__arashi; return a.run.id === b.id && a.run.steps === b.steps && a.run.assisted && a.run.resumed && !a.run.ended && a.replay.optionChanges.length >= b.changes; }, susp0), 'the same run: identity, steps, assisted flag, option changes');
ok(await page.evaluate(() => { const i = window.__arashi.input; return i.held.size === 0 && !i.autofireOn && !i.button && !i.pad.fire && !i.pad.left && !i.pad.right; }), 'nothing held or queued');
ok(await page.evaluate((c) => window.__arashi.audioClock === c, clock0), 'no sound replayed while rebuilding');
ok(await page.evaluate(() => /Suspended run restored/i.test(window.__arashi.menu.message) && window.__arashi.menu.open && window.__arashi.menu.row === 'resume' && /Suspended run restored: Arcade/.test(document.getElementById('status').textContent)), 'says so, in the pause menu with Resume selected');
await shot('52-run-restored');
const sf0 = await page.evaluate(() => window.__arashi.game.frameCounter);
await page.waitForTimeout(1000);
ok(await page.evaluate((f) => window.__arashi.game.frameCounter === f, sf0), 'paused: no time passes, none is owed');
await page.keyboard.press('Enter');                             // Resume, in the pause menu
const st0 = Date.now();
await waitShell((x) => x.kind === 'running', 'running again');
await page.waitForTimeout(500);
const ran = await page.evaluate((f) => window.__arashi.game.frameCounter - f, sf0), elapsed = (Date.now() - st0) / 1000;
ok(ran > 0 && ran <= elapsed * 20.05 + 9, `no catch-up: ${ran} steps in ${elapsed.toFixed(2)} s`);
ok(await page.evaluate(() => !window.__arashi.input.pad.fire), 'the pad fire held since susp0 is ignored until released');
await page.evaluate(() => window.__setPad([]));
await pausePanel();
await press1('end-game');
ok(await page.evaluate((n) => window.__arashi.progress.stats.games.arcade === n + 1, susp0.games), 'ending the resumed run counts it once');
await gotoPlain();
ok((await listText()).trim() === 'None.' && await stored() === null, 'a finished run is never listed again');
await page.evaluate(() => { window.__fakePad = null; });
// Replacing asks first; Cancel keeps everything; a refused write keeps the old run and the game.
await toArcadeGame();
// From the pause menu itself: up four rows from Resume is Suspend run; it opens the window and suspends.
await page.keyboard.press('KeyP');
for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp');
ok((await page.evaluate(() => window.__arashi.menu)).row === 'suspend', 'pause menu: Suspend run row');
await page.keyboard.press('Enter');
await waitShell((x) => x.kind === 'panel', 'first run suspended');
const firstText = await stored();
await toArcadeGame();
await pausePanel();
await press1('suspend-run');
ok(!(await page.locator('#confirm-row').isHidden()) && /Replace the suspended Arcade run/.test(await page.textContent('#confirm-text')) && await page.evaluate(() => document.activeElement.id === 'confirm-no'), 'replacing another suspended run asks first (focus on Cancel)');
await press1('confirm-no');
ok((await state()).mode === 'paused' && await stored() === firstText, 'Cancel: still paused, the stored run unchanged');
await page.evaluate(() => { const real = Storage.prototype.setItem; window.__realSetItem = real; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('arashi-redux.suspend')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
await press1('suspend-run'); await press1('confirm-yes'); await idle();
ok(/could not be suspended: this browser refused/.test(await page.textContent('#status')) && (await state()).mode === 'paused' && await stored() === firstText, 'refused write: message, still paused, the old run kept');
await page.evaluate(() => { Storage.prototype.setItem = window.__realSetItem; });
const secondId = await page.evaluate(() => window.__arashi.run.id);
await press1('suspend-run'); await press1('confirm-yes');
await waitShell((x) => x.kind === 'panel', 'replaced');
ok(await page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k)).id === id, [SK('arcade'), secondId]), 'Yes: replaced by this run');
// Two tabs press Resume together: one gets the run.
await gotoPlain();
// A second tab in the same profile (same storage): a window the page opens.
const [page2] = await Promise.all([page.waitForEvent('popup'), page.evaluate((u) => { window.open(u, '_blank'); }, plain)]);
await page2.waitForFunction(() => window.__arashi && document.getElementById('resume-arcade'), null, { timeout: 30000 });
await page2.evaluate(() => { if (window.__arashi.mode === 'MainMenu') window.__arashi.openSettings(); });   // it opens on the main menu
const locks = await page.evaluate(() => !!(navigator.locks && navigator.locks.request));
await Promise.all([page.evaluate(() => document.getElementById('resume-arcade').click()), page2.evaluate(() => document.getElementById('resume-arcade').click())]);
for (const pg of [page, page2]) await pg.waitForFunction(() => !window.__arashi.suspendBusy, null, { timeout: 30000 });
const tabs = await Promise.all([page, page2].map((pg) => pg.evaluate(() => ({ mode: window.__arashi.mode, status: document.getElementById('status').textContent }))));
ok(tabs.filter((t) => t.mode === 'paused').length === 1 && tabs.some((t) => /no suspended Arcade run|changed in another tab/.test(t.status)), 'two tabs at once: exactly one resumes (' + (locks ? 'Web Locks' : 'no Web Locks: guarded removal') + ')');
await page2.close();
// Every slot change acts only on the record shown: a replacement made meanwhile is left alone.
const busyNow = () => page.evaluate(() => window.__arashi.suspendBusy && document.getElementById('panel-columns').inert && document.getElementById('primary').parentElement.inert && !document.getElementById('status').closest('[inert]'));
const holdLock = () => page.evaluate(() => { window.__hold = new Promise((r) => { window.__releaseLock = r; }); navigator.locks.request('arashi-redux.suspend', () => window.__hold); });
await gotoPlain();
await toArcadeGame(); await pausePanel(); await press1('suspend-run');
await waitShell((x) => x.kind === 'panel', 'run A suspended');
const textA = await stored();
await toArcadeGame(); await pausePanel(); await press1('suspend-run'); await press1('confirm-yes');
await waitShell((x) => x.kind === 'panel', 'run B replaced A');
const textB = await stored();
await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), textA]);   // as another tab would (no event in this tab)
await press1('resume-arcade'); await idle();
ok(/changed since this list was shown/.test(await page.textContent('#status')) && await stored() === textA && (await state()).mode === 'panel', 'Resume takes only the run it showed; the replacement is kept');
await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), textB]);
await press1('discard-arcade'); await press1('confirm-yes'); await idle();
ok(/changed since this list was shown; nothing was discarded/.test(await page.textContent('#status')) && await stored() === textB, 'Discard removes only the run it showed');
await press1('discard-arcade'); await press1('confirm-no');
ok(await stored() === textB && /Cancelled/.test(await page.textContent('#status')), 'Cancel on Discard: nothing changed');
// PMO finding 3: another tab storing, replacing or removing a suspended run updates the main menu's row.
await page.goto(plain);
await page.waitForFunction(() => window.__arashi.mode === 'MainMenu');
const mmRows = () => page.evaluate(() => window.__arashi.mainMenu.rows.join());
ok(await mmRows() === 'start,mode,resume,scores,settings', 'a stored run is offered on the main menu (every row present)');
await shot('70-main-menu-all-rows');
const [tab2] = await Promise.all([page.waitForEvent('popup'), page.evaluate((u) => { window.open(u, '_blank'); }, plain)]);
await tab2.waitForFunction(() => !!window.__arashi);
await tab2.evaluate((k) => localStorage.removeItem(k), SK('arcade'));
await page.waitForFunction(() => !window.__arashi.mainMenu.rows.includes('resume'), null, { timeout: 5000 });
ok(true, 'removed in another tab: the Resume row goes at once');
await tab2.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), textA]);
await page.waitForFunction(() => window.__arashi.mainMenu.rows.includes('resume'), null, { timeout: 5000 });
ok(true, 'stored in another tab: the row comes back');
ok(await page.evaluate((id) => window.__arashi.mainMenu.resumeId === id, JSON.parse(textA).id), 'the row is for that run');
await tab2.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), textB]);
await page.waitForFunction((id) => window.__arashi.mainMenu.resumeId === id, JSON.parse(textB).id, { timeout: 5000 });
ok(true, 'replaced in another tab: the row now stands for the replacement');
await tab2.close();
await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
ok((await page.evaluate(() => window.__arashi.mainMenu)).row === 'resume', 'Resume row selected');
await page.keyboard.press('Enter');
await waitShell((x) => x.kind === 'paused', 'resumed from the main menu', 30000);
ok(await page.evaluate((id) => window.__arashi.run.id === id && window.__arashi.menu.open, JSON.parse(textB).id) && await stored() === null, 'replaced in another tab: the row resumes the replacement (the exact record, under the lock), then it is gone');
await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), textB]);   // as before, for the checks below
await gotoPlain();
// While a restore waits for the lock (another tab holding it), the panel is frozen.
if (locks) {
  await holdLock();
  const set0 = await page.evaluate(() => ({ vol: window.__arashi.settings.masterVolume, sens: window.__arashi.settings.sensitivity }));
  await page.evaluate(() => document.getElementById('resume-arcade').click());
  await page.waitForTimeout(250);
  ok(await busyNow() && /Restoring the run/.test(await page.textContent('#status')), 'waiting: busy, the panel inert, the status line still visible');
  await page.keyboard.press('Equal');
  await page.evaluate(() => { const sel = document.getElementById('sensitivity'); sel.value = '2'; sel.dispatchEvent(new Event('change')); document.querySelector('button[data-action="fire"][data-slot="0"]').click(); document.getElementById('reset-progress').click(); document.getElementById('discard-arcade').click(); });
  ok(await page.evaluate((s0) => { const a = window.__arashi; return a.settings.masterVolume === s0.vol && a.settings.sensitivity === s0.sens && document.getElementById('sensitivity').value === String(s0.sens)
    && !/Press the key/.test(document.getElementById('controls-status').textContent) && document.getElementById('confirm-row').hidden; }, set0), 'keys, settings, key capture, resets and discard do nothing while busy');
  await page.evaluate(() => window.__releaseLock());
  await idle();
  await waitShell((x) => x.kind === 'paused', 'restored after the lock was released');
  ok(await stored() === null && !(await page.evaluate(() => document.getElementById('panel-columns').inert)), 'released: the run shown is restored; the panel is live again');
  // Suspending while the lock is held elsewhere, then refused: the paused run is exactly as it was.
  const run0 = await page.evaluate(() => { const a = window.__arashi; return { hash: a.stateHash(), changes: a.replay.optionChanges.length, sens: a.game.options.sensitivity, steps: a.run.steps, vol: a.settings.masterVolume }; });
  await toPanel();                                 // the restored run is in the pause menu; Suspend run opens the window
  await holdLock();
  await press1('suspend-run');
  await page.waitForTimeout(250);
  ok(await busyNow(), 'suspend waiting for the lock: the panel is frozen');
  await page.keyboard.press('Equal');
  await page.evaluate(() => { const sel = document.getElementById('sensitivity'); sel.value = '2'; sel.dispatchEvent(new Event('change')); const m = document.getElementById('mouse-mode'); m.value = 'directional'; m.dispatchEvent(new Event('change')); });
  await page.evaluate(() => { const real = Storage.prototype.setItem; window.__realSetItem = real; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('arashi-redux.suspend')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
  await page.evaluate(() => window.__releaseLock());
  await idle();
  ok(await page.evaluate((r) => { const a = window.__arashi; return a.mode === 'paused' && a.stateHash() === r.hash && a.replay.optionChanges.length === r.changes && a.game.options.sensitivity === r.sens && a.run.steps === r.steps && a.settings.masterVolume === r.vol; }, run0)
    && /refused to store it/.test(await page.textContent('#status')) && await page.evaluate(() => document.activeElement.id === 'suspend-run' && !document.getElementById('panel-columns').inert), 'refused after the wait: the paused run unchanged, focus back on Suspend run');
  await page.evaluate(() => { Storage.prototype.setItem = window.__realSetItem; });
}
// A write that goes through but cannot be read back: not claimed as stored or as unchanged; the live run
// closes, so one run can never be playable twice.
await page.evaluate(() => { const g = Storage.prototype.getItem, st = Storage.prototype.setItem; window.__realGetItem = g; window.__realSetItem2 = st; let armed = false;
  Storage.prototype.setItem = function (k, v) { const r = st.call(this, k, v); if (String(k).startsWith('arashi-redux.suspend')) armed = true; return r; };
  Storage.prototype.getItem = function (k) { if (armed && String(k).startsWith('arashi-redux.suspend')) throw new DOMException('read failed', 'UnknownError'); return g.call(this, k); }; });
if ((await state()).mode !== 'paused') { await toArcadeGame(); await pausePanel(); }
await press1('suspend-run'); await idle();
const unconfirmed = await page.evaluate(() => ({ status: document.getElementById('status').textContent, screen: window.__arashi.screen === null, text: document.getElementById('panel-text').textContent }));
await page.evaluate(() => { Storage.prototype.getItem = window.__realGetItem; Storage.prototype.setItem = window.__realSetItem2; });
ok(/Suspend not confirmed: the run was closed/.test(unconfirmed.status) && unconfirmed.screen && /did not confirm whether the run was stored/.test(unconfirmed.text), 'unconfirmed write: says so honestly and closes the live run');
// Records that cannot be resumed are reported and kept until discarded.
await gotoPlain();
await toArcadeGame();
await pausePanel(); await press1('suspend-run');
await waitShell((x) => x.kind === 'panel', 'suspended for the damage checks');
const validText = await stored();
await page.evaluate(([k, t]) => { const r = JSON.parse(t); r.start.seed += 1; localStorage.setItem(k, JSON.stringify(r)); }, [SK('arcade'), validText]);
await gotoPlain();
ok(/checksum does not match/.test(await listText()) && await page.evaluate(() => document.getElementById('resume-arcade').disabled), 'a changed record without a matching checksum: reported, cannot be resumed');
await page.evaluate(([k, t]) => { const r = JSON.parse(t); r.start.seed += 1; localStorage.setItem(k, JSON.stringify(window.__arashi.sealSuspendRecord(r))); }, [SK('arcade'), validText]);
await gotoPlain();
const damaged = await stored();
await press1('resume-arcade'); await idle();
ok(/could not be restored exactly/.test(await page.textContent('#status')) && await stored() === damaged && (await state()).mode === 'panel', 'a record that does not rebuild exactly: refused, kept');
for (const [label, make, re] of [
  ['another version', (t) => { const r = JSON.parse(t); r.format = 99; return JSON.stringify(r); }, /another version/],
  ['the wrong mode', (t) => { const r = JSON.parse(t); r.mode = 'practice'; return JSON.stringify(r); }, /wrong mode/],
  ['unreadable text', () => '{"format":1,', /unreadable/],
]) {
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), make(validText)]);
  await gotoPlain();
  ok(re.test(await listText()) && await page.evaluate(() => document.getElementById('resume-arcade').disabled) && await stored() === make(validText), `${label}: reported, cannot be resumed, kept`);
}
await press1('discard-arcade');
ok(/Discard the suspended Arcade run/.test(await page.textContent('#confirm-text')), 'Discard asks first');
await press1('confirm-yes'); await idle();
ok(await stored() === null && (await listText()).trim() === 'None.', 'discarded');
// Review starts neither resume nor suspend.
await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), validText]);
await page.goto(url);
ok(await page.evaluate(() => document.getElementById('resume-arcade').disabled && document.getElementById('discard-arcade').disabled), 'review start: the suspended run can be neither resumed nor discarded');
await press1('primary');
await waitShell((x) => x.phase === 'play', 'review play', 30000);
await pausePanel();
ok(await page.evaluate(() => document.getElementById('suspend-run').disabled) && /Review starts are never recorded/.test(await page.textContent('#suspend-reason')), 'review start: Suspend run disabled, with the reason');
ok(await stored() === validText, 'the stored run untouched by the review start');
// Practice has its own slot; resuming it switches the mode.
await gotoPlain();
await page.selectOption('#game-mode', '1');
await toArcadeGame();
await pausePanel(); await press1('suspend-run');
await waitShell((x) => x.kind === 'panel', 'Practice suspended');
ok(await stored('practice') !== null && await stored() === validText, 'Practice suspended in its own slot; the Arcade one unchanged');
await page.selectOption('#game-mode', '0');
await gotoPlain();
await press1('resume-practice'); await idle();
await waitShell((x) => x.kind === 'paused', 'Practice restored');
ok(await page.evaluate(() => window.__arashi.game.restart === 1 && window.__arashi.settings.restart === 1 && document.getElementById('game-mode').value === '1'), 'resuming the Practice run switches to Practice');
await press1('end-game');
await gotoPlain();
await page.selectOption('#game-mode', '0');
// Narrow screens: everything fits.
await page.setViewportSize({ width: 390, height: 844 });
await gotoPlain();
ok(await page.evaluate(() => { const p = document.getElementById('panel'), r = p.getBoundingClientRect(); return [...p.querySelectorAll('select, button, input, #suspend-list li')].every((el) => el.getBoundingClientRect().right <= r.right + 1); }), 'narrow screen (390 px): every control fits');
await page.evaluate(() => document.getElementById('suspend-list').scrollIntoView({ block: 'center' }));
await shot('53-narrow-suspended-list');
await page.setViewportSize({ width: 1100, height: 860 });
await page.evaluate(() => localStorage.removeItem('arashi-redux.suspend.v1.arcade'));

// ---- M5 (release-readiness QA): fixes for shell defects found by the QA pass. ----
// The options window is modal: Tab and Shift+Tab never reach the playfield behind it. The page is
// brought to the front first: the second tab above took the focus, and Start asks for pointer capture.
await page.bringToFront();
await gotoPlain();
const tabStops = await page.evaluate(() => [...document.querySelectorAll('button, select, input, summary, a, [tabindex]')].filter((e) => !e.closest('[inert]') && !e.inert && !e.disabled && e.getClientRects().length && e.tabIndex >= 0).length);
let leftPanel = [];
await page.focus('#primary');
for (let i = 0; i < tabStops + 3; i++) {
  await page.keyboard.press(TAB);
  const where = await page.evaluate(() => { const e = document.activeElement; return e && document.getElementById('panel').contains(e) ? null : (e ? e.id || e.tagName : 'none'); });
  if (where) leftPanel.push(where);
}
await page.focus('#primary');
await page.keyboard.press('Shift+' + TAB);
const backFromStart = await page.evaluate(() => (document.getElementById('panel').contains(document.activeElement) ? null : (document.activeElement || {}).id || 'body'));
ok(!leftPanel.includes('screen') && backFromStart !== 'screen' && await page.evaluate(() => document.getElementById('screen').inert), 'options window: Tab and Shift+Tab stay out of the playfield behind it (' + (leftPanel.join(',') || 'stayed in') + ')');
// Shift+Tab from Start can leave the page for the browser's own controls (Firefox): focus the page again,
// as the player's click would, before Start asks for pointer capture.
await page.click('#panel-heading');
await press1('primary');
await waitShell((x) => x.kind !== 'panel', 'title after Start');
ok(await page.evaluate(() => !document.getElementById('screen').inert && document.activeElement === document.getElementById('screen')), 'Start: the playfield is live again and focused');
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
ok((await state()).mode === 'MainMenu', 'Escape on the main menu does nothing (nothing to pause)');
await page.keyboard.press('ArrowUp');                              // up from Start game wraps to Settings
await page.keyboard.press('Enter');
await waitShell((x) => x.kind === 'panel', 'Settings from the main menu');
ok(await page.evaluate(() => document.getElementById('screen').inert && document.getElementById('primary').textContent === 'Main menu'), 'Settings: the playfield is inert behind the window; its button goes back to the main menu');
await press1('primary');
await waitShell((x) => x.kind === 'MainMenu', 'back on the main menu');
ok(await page.evaluate(() => !document.getElementById('screen').inert), 'Main menu: the playfield is live again');
// Storage notices: settings that could not be stored, unreadable stored data, and a browser that keeps
// nothing are said in the window, not lost silently.
await gotoPlain();
ok(await page.evaluate(() => document.getElementById('storage-note').hidden), 'no storage notice when storage works');
await page.evaluate(() => { window.__realSet5 = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('arashi-redux.settings')) throw new DOMException('full', 'QuotaExceededError'); return window.__realSet5.call(this, k, v); }; });
await page.selectOption('#reduce-flashing', 'strict');
const fullNote = await page.evaluate(() => { const n = document.getElementById('storage-note'); return n.hidden ? '' : n.textContent; });
ok(/Settings could not be stored in this browser/.test(fullNote), 'a settings change that cannot be stored: said (' + fullNote + ')');
await page.evaluate(() => { document.getElementById('panel').scrollTop = 0; });
await shot('60-storage-notice');
await page.evaluate(() => { Storage.prototype.setItem = window.__realSet5; });
await page.selectOption('#reduce-flashing', 'auto');
ok(await page.evaluate(() => document.getElementById('storage-note').hidden && JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).reduceFlashing === 'auto'), 'stored again: the notice goes');
const settingsBefore = await page.evaluate(() => localStorage.getItem('arashi-redux.settings.v7'));
await page.evaluate(() => localStorage.setItem('arashi-redux.progress.v1', '{not json'));
await gotoPlain();
const corruptNote = await page.textContent('#storage-note');
ok(/defaults are used for: progress\./.test(corruptNote) && await page.evaluate(() => localStorage.getItem('arashi-redux.progress.v1.corrupt') === '{not json'), 'unreadable progress: said, defaults used, text kept aside');
await page.evaluate((t) => { localStorage.removeItem('arashi-redux.progress.v1'); localStorage.removeItem('arashi-redux.progress.v1.corrupt'); localStorage.setItem('arashi-redux.settings.v7', t); }, settingsBefore);
await gotoPlain();
ok(await page.evaluate(() => document.getElementById('storage-note').hidden), 'readable again: no notice');
{
  const ctx2 = await browser.newContext({ viewport: { width: 1100, height: 860 } });
  await ctx2.addInitScript(muteScript);
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => problems.push('pageerror (no storage): ' + e.message));
  await p2.addInitScript(() => { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } }); });
  await p2.goto(plain);
  const n = await p2.evaluate(() => { const e = document.getElementById('storage-note'); return e.hidden ? '' : e.textContent; });
  ok(/not keeping data for this page/.test(n), 'storage blocked: the page says nothing will be kept');
  await p2.evaluate(() => document.getElementById('primary').click());
  await p2.waitForFunction(() => window.__arashi.mode === 'MainMenu');
  await p2.keyboard.press('Enter');                                  // START GAME: the level select
  await p2.waitForFunction(() => window.__arashi.mode === 'LevelSelect');
  await p2.evaluate(() => window.__arashi.pause('check', 'user'));
  ok(await p2.evaluate(() => window.__arashi.mode === 'paused' && document.getElementById('suspend-run').hidden), 'storage blocked: the page still runs (main menu, level select, pause)');
  await ctx2.close();
}

// The visual lab page.
const lab = base + 'visual-lab.html';
await page.goto(lab + '?scene=level-40&view=looks&look=redux');
await page.waitForFunction(() => window.__lab && window.__lab.ready);
ok(await page.evaluate(() => document.querySelectorAll('canvas.shot').length === 2 && window.__lab.panels[0].settings.title === 'classic' && window.__lab.panels[0].settings.background === 'black' && window.__lab.panels[1].settings.look === 'redux'), 'lab: the Original look beside Redux');
await page.click('#step'); await page.click('#step');
ok(await page.evaluate(() => window.__lab.panels.every((p) => p.steps === 2) && JSON.stringify(window.__lab.panels[0].scene.snapshot()) === JSON.stringify(window.__lab.panels[1].scene.snapshot())), 'lab: both panels step the same game');
await page.selectOption('#scene', 'title-logo'); await page.selectOption('#title', 'segment');
ok(await page.evaluate(() => location.search.includes('scene=title-logo') && location.search.includes('title=segment') && window.__lab.panels[1].brand.lines.length > 0), 'lab: the address follows the settings; candidate C shown');
await page.selectOption('#view', 'flash'); await page.selectOption('#scene', 'superzap');
ok(await page.evaluate(() => { const [a, b] = window.__lab.panels; return a.jump > 0.5 && b.jump <= 0.061 && b.display.flashMode === 'strict'; }), 'lab: the superzap flash, as is and with no full-screen flashes');
await page.click('#play'); await page.waitForTimeout(500); await page.click('#play');
ok(await page.evaluate(() => window.__lab.panels[0].steps > 3), 'lab: play runs the scene');
await shot('31-visual-lab');

const foreign = requests.filter((u) => !u.startsWith(base) || !/\/(index|visual-lab)\.html$/.test(u.split('?')[0]));
ok(foreign.length === 0, 'no requests beyond the page itself (' + requests.length + ' page loads; other: ' + foreign.join(', ') + ')');

const version = browser.version();
await browser.close();
console.log(`${engine} ${version}: ${checks} checks passed; mouse steering ${mouseSteering}; Web Locks ${locks ? 'available' : 'not available'}; auto-resume ${autoResumed ? 'resumed' : 'not exercised (page without focus headless)'}; audio clock ${audioClockRuns ? 'running' : 'not running'}; pointer capture ${capture ? 'granted' : 'not granted in this automation run (drag mode exercised)'}; console problems: ${problems.length ? problems.join(' | ') : 'none'}`);
if (problems.length) process.exit(1);
