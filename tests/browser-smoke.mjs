// Real-browser check of the standalone build (dist/index.html). Not part of `node --test`:
// it needs a Playwright install, which is not a project dependency.
// Usage: NODE_PATH="$(npm root -g)" node tests/browser-smoke.mjs [chrome|chromium|firefox|webkit] [screenshot-dir]
// ARASHI_BASE=http://127.0.0.1:8123/ runs the same checks on the pages served over HTTP from that address
// (a folder holding index.html and visual-lab.html) instead of the files in dist/ (M5).
//
// M6B (owner direction 2026-12-20): there is no HTML options window. Every menu (main menu, settings,
// pause, confirmations, status screens) is a vector menu on the playfield, driven here as a player
// drives it: arrow keys / Enter / Escape, the mouse on the rows (window.__arashi.menuPoint gives where a
// row is drawn) and the stand-in gamepad. window.__arashi.menus says which menu is up and what it shows.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { muteLaunch, muteScript } from './mute.mjs';
import { FIELDSTART, FIELDADVANCE } from '../src/core/grid.mjs';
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
  return { mode: a.mode, note: document.getElementById('note').textContent, locked: document.pointerLockElement === document.getElementById('screen'),
    ...(g ? { phase: g.phase, frame: g.frameCounter, rawpos: g.hero.rawpos, lane: g.hero.lane, shots: g.shots.length, score: g.hero.score, lives: g.hero.lives, level: g.level.lvNumber, zaps: g.level.plSuperZaps, heroState: g.hero.state, flCount: g.level.flCount } : {}) };
});
const lit = () => page.evaluate(() => { const c = document.getElementById('screen'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; });
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${engine}-${name}.png` }); };
const waitFor = async (fn, what, ms = 15000) => { const t = Date.now(); for (;;) { const s = await state(); if (fn(s)) return s; if (Date.now() - t > ms) assert.fail('timed out waiting for ' + what + ': ' + JSON.stringify(s)); await page.waitForTimeout(40); } };

// ---- the vector menus, as a player works them ----
const menus = (pg = page) => pg.evaluate(() => window.__arashi.menus);
const menu = () => page.evaluate(() => window.__arashi.menu);
// Arrow down until the row is selected, then Enter (choose) or right until the value shows (setValue).
const gotoRow = async (id, pg = page) => {
  for (let i = 0; i < 30; i++) { const m = await menus(pg); if (m.active && m.active.row === id) return; await pg.keyboard.press('ArrowDown'); }
  assert.fail('row ' + id + ' not reached: ' + JSON.stringify(await menus(pg)));
};
const choose = async (id, pg = page) => { await gotoRow(id, pg); await pg.keyboard.press('Enter'); };
// Restart and End game ask first (Cancel selected): choose the row, then Down to the Yes row and Enter.
const chooseConfirmed = async (id) => {
  await choose(id);
  const m = await menus();
  assert.ok(m.active && m.active.name === 'confirm' && m.active.row === 'no', id + ' asks first, with Cancel selected: ' + JSON.stringify(m));
  await choose('yes');
};
const setValue = async (id, text) => {
  await gotoRow(id);
  for (let i = 0; i < 30; i++) { const m = await menus(); if (m.active.value === text) return; await page.keyboard.press('ArrowRight'); }
  assert.fail(`${id} never showed ${text}: ` + JSON.stringify(await menus()));
};
// Escape back to the main menu (from any settings menu, High Scores or a demo).
const toMain = async () => {
  for (let i = 0; i < 12; i++) {
    const s = await page.evaluate(() => ({ mode: window.__arashi.mode, n: window.__arashi.menus.stack.length, scores: window.__arashi.menus.scores, demo: window.__arashi.mainMenu && window.__arashi.mainMenu.demo }));
    if (s.mode === 'MainMenu' && !s.n && !s.scores && !s.demo) return;
    await page.keyboard.press('Escape'); await page.waitForTimeout(40);
  }
  assert.fail('not back on the main menu: ' + JSON.stringify(await menus()));
};
const openSet = async (...path) => { await toMain(); await choose('settings'); for (const p of path) await choose(p); };
const point = (id, part = 'row', pg = page) => pg.evaluate(([i, p]) => window.__arashi.menuPoint(i, p), [id, part]);
const clickRow = async (id, part = 'row') => { const p = await point(id, part); assert.ok(p, 'row ' + id + ' is on screen'); await page.mouse.click(p.x, p.y); };
const active = async () => (await menus()).active;
// Spy on what the display draws, and as which renderer (the menus are always Redux, owner direction).
const spy = () => page.evaluate(() => {
  const d = window.__arashi.display, draw = d.draw.bind(d), pm = d.drawPauseMenu.bind(d);
  window.__draws = [];
  const note = (x) => { window.__draws.push(x); if (window.__draws.length > 400) window.__draws.shift(); };
  d.draw = (c, sc, det = {}) => { if (c.canvas && c.canvas.id === 'screen') note({ kind: sc ? sc.constructor.name : 'none', as: det.as || null, demo: !!(sc && sc.demo) }); return draw(c, sc, det); };
  d.drawPauseMenu = (c, sc, l, o = {}) => { if (c.canvas && c.canvas.id === 'screen') note({ kind: 'menu', as: o.as || null }); return pm(c, sc, l, o); };
});
const drawsOf = (kind) => page.evaluate((k) => window.__draws.filter((x) => x.kind === k).slice(-5), kind);

await page.goto(url);
let s = await state(), m = await active();
ok(s.mode === 'notice' && m.name === 'review' && m.rows.join() === 'start' && /LEVEL 1, SEED 12345/.test(m.body.join(' ')), 'review start: a vector notice with Start (' + JSON.stringify(m) + ')');
ok(await page.evaluate(() => !document.getElementById('overlay') && !document.getElementById('panel') && !document.querySelector('select, input')), 'no HTML options window, no form controls');
ok(await page.locator('#credits pre').first().evaluate((e) => e.textContent.includes('Juri Munkki')), 'MIT notice present in the page (Credits and licences)');
await shot('1-review-notice');

// Start: the field rides in, then play begins.
await clickRow('start');
s = await waitFor((x) => x.mode === 'running' && x.phase === 'intro' && x.frame > 8, 'intro');
ok((await menus()).stack.length === 0, 'no menu while running');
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

// Pause on P, with held input cleared; nothing advances while paused; manual resume. A game pauses to
// the vector pause menu (owner direction 2026-12-20: Resume, Look, Redux background, Volume, Save game,
// Suspend run, Restart, End game; no All settings).
await spy();
await page.keyboard.down('KeyA'); await page.waitForTimeout(150);
await page.keyboard.press('KeyP');
s = await state();
m = await menu();
ok(s.mode === 'paused' && m.open && m.row === 'resume', 'P pauses to the vector pause menu (Resume selected)');
ok(m.rows.join() === 'resume,look,backdrop,volume,save,suspend,restart,end', 'pause menu rows: exactly Resume, Look, Redux background, Volume, Save game, Suspend run, Restart, End game (' + m.rows.join() + ')');
ok(/Paused\. RESUME/.test(await page.textContent('#menu-live')), 'the menu is announced to screen readers');
const frozen = s.frame;
await page.waitForTimeout(600);
ok((await state()).frame === frozen, 'no steps while paused');
ok(await lit() > 500, 'the menu and the dimmed field are drawn');
ok(await page.evaluate(() => { const g = window.__draws.filter((x) => x.kind === 'Game').slice(-3), mm = window.__draws.filter((x) => x.kind === 'menu').slice(-3);
  return !window.__arashi.display.reduxShown && g.length && g.every((x) => x.as === null) && mm.length && mm.every((x) => x.as === 'redux'); }), 'Classic gameplay stays Classic under the pause menu; the menu itself is drawn in Redux lettering');
await shot('4-pause-menu-classic');
await page.keyboard.up('KeyA');
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowRight');
ok(await page.evaluate(() => { const a = window.__arashi; return a.menu.row === 'look' && a.menu.value === 'SPECTRAL' && a.display.reduxShown && a.settings.renderer === 'redux' && a.mode === 'paused'; }), 'Look: right arrow chooses Spectral at once, still paused');
await shot('4b-pause-menu-redux-spectral');
await page.keyboard.press('ArrowLeft');
ok(await page.evaluate(() => !window.__arashi.display.reduxShown && window.__arashi.menu.value === 'CLASSIC'), 'and back to Classic');
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowRight');
ok(await page.evaluate(() => { const a = window.__arashi; return a.menu.row === 'backdrop' && a.settings.reduxBackground === 'stars' && a.display.reduxShown; }), 'Redux background: a starfield, shown at once (the backdrop is the Redux picture\'s)');
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowLeft');
ok(await page.evaluate(() => { const a = window.__arashi; return a.settings.reduxBackground === 'black' && !a.display.reduxShown && a.menu.value === 'CLASSIC'; }), 'black again, and Look back to Classic');
await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
const vol0 = await page.evaluate(() => window.__arashi.settings.masterVolume);
await page.keyboard.press('ArrowRight');
ok(await page.evaluate((v) => { const a = window.__arashi; return a.menu.row === 'volume' && a.settings.masterVolume > v && a.menu.value === String(a.settings.masterVolume); }, vol0), 'Volume: right raises it one of the original eight steps');
await page.keyboard.press('ArrowLeft');
// Mouse: hovering selects, a click on a row's arrow changes it, a click on an action runs it.
let pt = await point('save');
await page.mouse.move(pt.x, pt.y);
await page.mouse.move(pt.x + 40, pt.y, { steps: 3 });
ok((await menu()).row === 'save', 'moving the mouse over a row selects it');
const volA = await page.evaluate(() => window.__arashi.settings.masterVolume);
await clickRow('volume', 'right');
ok(await page.evaluate((v) => window.__arashi.settings.masterVolume > v && window.__arashi.menu.row === 'volume', volA), 'a click on the right arrow raises the volume');
await clickRow('volume', 'left');
ok(await page.evaluate((v) => window.__arashi.settings.masterVolume === v, volA), 'and a click on the left arrow lowers it again');
pt = await point('volume');
await page.mouse.move(pt.x, pt.y - 300);
await page.mouse.wheel(0, 100);
ok((await menu()).row === 'save', 'the wheel moves the selection');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'running', 'Escape resumes from the menu');
await page.keyboard.down('KeyD');                              // held across the next pause
await page.keyboard.press('KeyP');
await clickRow('resume');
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
await page.keyboard.press('ArrowUp');
ok((await menu()).row === 'end', 'up from Resume wraps to End game (there is no All settings)');
await page.keyboard.press('ArrowDown');
// PMO finding 1: a held Escape (or pause key) acts once; the next action needs a fresh press.
await page.keyboard.down('Escape');
for (let i = 0; i < 6; i++) { await page.keyboard.down('Escape'); await page.waitForTimeout(30); }   // key repeats
await page.keyboard.up('Escape');
ok(await page.evaluate(() => window.__arashi.mode === 'running'), 'held Escape on the pause menu resumes once (no resume / pause flicker)');
await page.keyboard.down('Escape');
for (let i = 0; i < 6; i++) { await page.keyboard.down('Escape'); await page.waitForTimeout(30); }
await page.keyboard.up('Escape');
ok(await page.evaluate(() => window.__arashi.mode === 'paused' && window.__arashi.menu.open), 'holding Escape pauses once and stays paused');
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

// Clear a level with the built-in controls: follow the nearest Flipper and hold fire. With the corrected
// steering (default) D turns counter-clockwise, so the keys swap.
const flyPilot = () => setInterval(() => {
  page.evaluate(() => {
    const g = window.__arashi.game; if (!g || g.phase !== 'play') return 0;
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
await page.keyboard.down('Space');
const pilot = flyPilot();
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
s = await waitFor((x) => x.mode === 'notice', 'review game over', 20000);
m = await active();
ok(m.title === 'REVIEW GAME OVER' && m.rows.join() === 'start' && /NOT RECORDED/.test(m.body.join(' ')), 'review game over: a vector notice, not recorded');
await shot('7-review-game-over');
await page.keyboard.press('Enter');
s = await waitFor((x) => x.mode === 'running' && x.phase === 'intro', 'new game');
ok(s.score === 0 && s.lives === 3 && s.level === 1, 'Play again starts a fresh game');
await waitFor((x) => x.frame > 3, 'first steps of the new game');
ok(await page.evaluate(() => window.__arashi.replay.steps.length > 0 && window.__arashi.replay.seed === 12345), 'input log is being recorded');

// Levels with Tankers, Spikers and spikes: start on level 5 and let a pilot inside the page fly
// it through the real input layer, loop and renderer.
await page.goto(url + '&level=5');
await page.keyboard.press('Enter');
s = await waitFor((x) => x.phase === 'play' && x.level === 5, 'level 5 in play', 20000);
ok(/level 5\b/.test(s.note), 'level 5 note');
ok(await page.evaluate(() => { const g = window.__arashi.game; return g.spikers.slice(0, g.grid.numsegs).every((sp) => sp.top === 104) && g.level.tk[0].count === 2 && g.level.spProb === 62; }), 'spikes laid at depth 104, two Tankers owed, Spikers enabled');
await page.evaluate(() => {
  const a = window.__arashi, seen = window.__seen = { tankers: 0, spikers: 0, plasma: 0, message: 0, phases: [] };
  a.game.hero.lives = 5;
  a.input.mouseDown(0);                                       // hold fire
  const cw = a.settings.reverseKeys ? 'KeyA' : 'KeyD', ccw = a.settings.reverseKeys ? 'KeyD' : 'KeyA';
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
    if (target !== null) { let d = target - H.lane; if (d > n / 2) d -= n; if (d < -n / 2) d += n; if (d > 0) a.input.keyDown(cw); else if (d < 0) a.input.keyDown(ccw); }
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
  await page.keyboard.press('Enter');
  s = await waitFor((x) => x.phase === 'play' && x.level === lv, 'level ' + lv + ' in play', 30000);
  ok(new RegExp('level ' + lv + '\\b').test(s.note), 'level ' + lv + ' note');
  await page.evaluate(() => {
    const a = window.__arashi, seen = window.__seen = { fuseballs: 0, pulsars: 0, blanked: 0, fuseKills: 0, pulsKills: 0, fuseTankers: 0, numbers: 0 };
    a.game.hero.lives = 5;
    a.input.mouseDown(0);
    const cw = a.settings.reverseKeys ? 'KeyA' : 'KeyD', ccw = a.settings.reverseKeys ? 'KeyD' : 'KeyA';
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
      if (target !== null) { let d = target - H.lane; if (g.grid.wraps) { if (d > n / 2) d -= n; if (d < -n / 2) d += n; } if (d > 0) a.input.keyDown(cw); else if (d < 0) a.input.keyDown(ccw); }
      if (g.hero.lives < 2) g.hero.lives = 2;
    }, 25);
  });
  await page.waitForFunction((c) => window.__seen[c] > 0, check, { timeout: 90000 });
  await page.waitForTimeout(1500);
  await shot(`${12 + [11, 17, 33].indexOf(lv)}-level${lv}`);
  const seen = await page.evaluate(() => { clearInterval(window.__pilot); window.__arashi.input.clear(); return window.__seen; });
  if (lv === 11) ok(seen.fuseballs > 0, 'Fuseballs appear on level 11');
  if (lv === 17) ok(seen.pulsars > 0, 'Pulsars appear on level 17');
  if (lv === 33) ok(seen.fuseTankers > 0, 'a Fuseball Tanker appears on level 33');
  await page.keyboard.press('KeyP');
}

// ---- The full flow (no review start): main menu, level select, game, saved game, game over, name
// entry, stored tables, a reload, corrupt storage, Practice. ----
const plain = url.split('?')[0];
const shell = () => page.evaluate(() => { const a = window.__arashi, s = a.screen; return { kind: a.mode, stage: s && s.mainStage, select: s && s.current ? s.current.levelnumber : null, level: a.game ? a.game.level.lvNumber : null, phase: a.game ? a.game.phase : null, go: s && s.stage, score: a.game ? a.game.hero.score : null }; });
const waitShell = async (fn, what, ms = 30000) => { const t = Date.now(); for (;;) { const v = await shell(); if (fn(v)) return v; if (Date.now() - t > ms) assert.fail('timed out waiting for ' + what + ': ' + JSON.stringify(v)); await page.waitForTimeout(40); } };
// The start prompt (M6C): opening with sound locked shows CLICK OR PRESS ANY KEY; Space gets past it.
const passGate = async (pg = page) => { if (await pg.evaluate(() => !!(window.__arashi && window.__arashi.gate))) { await pg.keyboard.press('Space'); await pg.waitForFunction(() => !window.__arashi.gate); } };
// Playwright 1.45's WebKit 17.4 has, deep into this long run, now and then never reported 'load' for this
// file:// page (2 of 6 runs on 2026-12-21; not reproduced on its own: 6 of 6 reloads after a game in 50-135
// ms). One retry, counted and printed in the result line so it is never hidden.
let navRetries = 0;
const gotoPlain = async (pass = true) => {
  try { await page.goto(plain); } catch (e) { if (e.name !== 'TimeoutError') throw e; navRetries++; await page.goto(plain); }
  await page.waitForFunction(() => window.__arashi && window.__arashi.mode === 'MainMenu'); if (pass) await passGate();
};
// The main menu's rows, at fixed places (from y 336 in the 640 x 480 frame, 24 apart): for clicks while a
// demo plays (no menu then).
const mainPoint = (index) => page.evaluate((index) => {
  const c = document.getElementById('screen').getBoundingClientRect(), k = Math.min(c.width / 640, c.height / 480);
  return { x: c.left + (c.width - 640 * k) / 2 + 260 * k, y: c.top + (c.height - 480 * k) / 2 + (336 + index * 24 - 6) * k };
}, index);
const clickStart = () => clickRow('start');
const toArcadeGame = async () => {
  await toMain();
  await choose('start');
  await waitShell((x) => x.kind === 'LevelSelect', 'level select');
  await page.keyboard.press('Space');
  return waitShell((x) => x.phase === 'play', 'play', 30000);
};
// Game over to the main menu: Enter moves the tables on and finishes a name entry.
const finishGameOver = async () => {
  for (let i = 0; i < 150; i++) { const k = await page.evaluate(() => window.__arashi.mode); if (k === 'MainMenu') return; if (k === 'GameOver') await page.keyboard.press('Enter'); await page.waitForTimeout(250); }
  assert.fail('no main menu after the game over');
};
const endGame = async () => { if ((await state()).mode !== 'paused') await page.keyboard.press('KeyP'); await chooseConfirmed('end'); await finishGameOver(); };
await gotoPlain();
await page.evaluate(() => localStorage.clear());
await gotoPlain(false);
// M6C start prompt: the menu holds still behind CLICK OR PRESS ANY KEY until the first click or key.
await page.waitForTimeout(800);
const gated = await page.evaluate(() => ({ gate: window.__arashi.gate, steps: window.__arashi.screen.stepCount, audio: window.__arashi.audio.state, rows: window.__arashi.menus.active, ui: window.__arashi.audio.uiTrace.length }));
ok(gated.gate && gated.steps === 0 && gated.audio === 'locked' && gated.rows === null && gated.ui === 0, 'M6C: the page opens on the start prompt: nothing moves, no rows, sound locked: ' + JSON.stringify(gated));
ok(await lit() > 200, 'the prompt is drawn');
await shot('00-start-prompt');
await page.keyboard.press('Shift');
ok(await page.evaluate(() => window.__arashi.gate), 'a modifier key alone does not pass it');
{ const b = await page.locator('#screen').boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); }   // a click on the playfield passes it
await page.waitForFunction(() => !window.__arashi.gate);
ok(await page.evaluate(() => ['starting', 'running'].includes(window.__arashi.audio.state) && window.__arashi.mainMenu.row === 'start'), 'a click passes the prompt and starts the sound; it chooses nothing');
// REDUX begins as soon as ARASHI has finished sweeping in (owner rulings 2026-12-21: never during it, no wait).
const markSeen = await page.evaluate(() => new Promise((resolve) => {
  const t0 = performance.now(), seen = { drewDuringSweep: false };
  const poll = () => { const a = window.__arashi, s = a && a.screen; if (s && !s.swept && a.brand.lines.length) seen.drewDuringSweep = true; if (s && a.brand.lines.length) resolve({ ...seen, since: s.sinceSwept, swept: s.swept, ms: performance.now() - t0 }); else setTimeout(poll, 5); };
  poll();
}));
ok(markSeen.since >= 0 && markSeen.since <= 2 && markSeen.swept && !markSeen.drewDuringSweep && markSeen.ms > 2500 && markSeen.ms < 15000, 'REDUX begins as ARASHI is complete, not during the sweep and without a wait (' + JSON.stringify(markSeen) + ')');
await page.waitForTimeout(300);
await shot('19-main-menu-redux');
await page.waitForFunction(() => window.__arashi.mode === 'MainMenu');
await spy();
ok(await page.evaluate(() => { const m = window.__arashi.mainMenu; return m.row === 'start' && m.rows.join() === 'start,mode,scores,settings' && !m.demo; }), 'main menu: Start game, Mode, High scores, Settings (no suspended run stored)');
await page.waitForFunction(() => window.__arashi.screen.swept, null, { timeout: 30000 });
await shot('20-main-menu');
await page.waitForTimeout(400);
ok(await page.evaluate(() => /main menu/.test(document.getElementById('note').textContent)), 'main menu note');
ok(await page.evaluate(() => { const d = window.__draws.filter((x) => x.kind === 'MainMenu').slice(-3); return window.__arashi.settings.renderer === 'classic' && d.length && d.every((x) => x.as === 'redux'); }), 'the main menu is drawn in the Redux appearance with Classic gameplay chosen');
// Options reach the game: the mouse mode, sensitivity and steering chosen in Settings.
await openSet('controls', 'mouse');
await shot('42-settings-mouse');
await setValue('mouseMode', 'DIRECTIONAL'); await setValue('sensitivity', 'HIGH');
await gotoRow('mouseMode');
ok((await active()).help === 'THE SHIP FOLLOWS THE MOUSE AROUND THE RIM (EASIER)', 'each choice explains itself on the help line');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).mouseMode === 'directional'), 'control choices are remembered');
await toArcadeGame();
ok(await page.evaluate(() => { const o = window.__arashi.game.options; return o.absMove === false && o.sensitivity === 7; }), 'mouse mode and sensitivity reach the game');
const beforeReverse = (await state()).rawpos;
await page.keyboard.down('KeyD'); await page.waitForTimeout(260); await page.keyboard.up('KeyD');
const afterReverse = (await state()).rawpos;
ok(afterReverse !== beforeReverse && ((beforeReverse - afterReverse + 128) % 128) < 64 && await page.evaluate(() => window.__arashi.input.reverseKeys === true), 'with Steer keys on Screen (default), D turns counter-clockwise (' + beforeReverse + ' to ' + afterReverse + ')');
await endGame();
await openSet('controls', 'mouse');
await setValue('mouseMode', 'ROTARY'); await setValue('sensitivity', 'MEDIUM');
await toMain();
await clickStart();
let v = await waitShell((x) => x.kind === 'LevelSelect', 'level select');
ok(v.select === 1, 'level select opens on the saved-game slot (level 1)');
ok((await drawsOf('LevelSelect')).every((x) => x.as === 'redux'), 'the level select is drawn as a menu, in Redux');
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250);
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250);
v = await shell();
ok(v.select === 3, 'two presses: level 3');
await shot('21-level-select');
// The level select pauses to a short menu: Resume, Main menu.
await page.keyboard.press('KeyP');
ok(await page.evaluate(() => { const a = window.__arashi; return a.mode === 'paused' && a.menu.open && a.menu.rows.join() === 'resume,main'; }), 'the level select pauses to a short vector menu (Resume, Main menu)');
await shot('21b-level-select-pause');
await page.keyboard.press('Escape');
await page.keyboard.press('Space');
v = await waitShell((x) => x.kind === 'running' && x.level === 3, 'game on level 3');
ok(await page.evaluate(() => window.__arashi.review === null && window.__arashi.game.restart === 0), 'a normal Arcade game');
await waitShell((x) => x.phase === 'play', 'play');
await page.keyboard.press('KeyP');
await page.evaluate(() => { window.__arashi.game.hero.score = 1234; });
await choose('save');
ok(/^Game saved \(Arcade\) - level 3, score 1234$/.test((await menu()).message), 'Save game, from the pause menu: says so (' + (await menu()).message + ')');
await page.evaluate(() => { window.__arashi.game.hero.score = 45000; });
await chooseConfirmed('end');
v = await waitShell((x) => x.kind === 'GameOver', 'game over sequence');
await waitShell((x) => x.go === 'scroll' || x.go === 'initials', 'score table');
ok((await drawsOf('GameOver')).every((x) => x.as === 'redux'), 'the game over and name entry are drawn as menus, in Redux');
await shot('22-game-over-table');
await waitShell((x) => x.go === 'initials', 'name entry', 30000);
await page.waitForTimeout(800);
await shot('23-name-entry');
// R is a letter here, not the renderer toggle (M6B).
for (const k of ['r', 'b', 'c']) { await page.keyboard.press('Key' + k.toUpperCase()); await page.waitForTimeout(120); }
ok(await page.evaluate(() => window.__arashi.settings.renderer === 'classic' && !window.__arashi.display.reduxShown), 'R typed on the name entry does not switch the renderer');
await page.keyboard.press('Enter');
v = await waitShell((x) => x.kind === 'MainMenu', 'back to the main menu');
ok(await page.evaluate(() => { const r = JSON.parse(localStorage.getItem('arashi-redux.records.v1')); return r.scores.arcade[1].score === 45000 && r.scores.arcade[1].name === 'RBC   ' && r.saved.arcade.lvnum === 3; }), 'table and saved game stored');
ok(await page.evaluate(() => window.__arashi.progress.arcadeHighest === 2 && JSON.parse(localStorage.getItem('arashi-redux.progress.v1')).arcadeHighest === 2), 'Arcade progress: level 2 completed, kept in its own key');
// Reload: the tables and the saved game survive; slot 0 resumes it.
await gotoPlain();
ok(await page.evaluate(() => window.__arashi.records.scores.arcade[1].name === 'RBC   '), 'tables persist across a reload');
await clickStart();
v = await waitShell((x) => x.kind === 'LevelSelect', 'level select');
ok(v.select === 3 && await page.evaluate(() => window.__arashi.screen.current.levelbonus) === 1234, 'slot 0 shows the saved game: level 3 with its score');
await page.keyboard.press('Space');
v = await waitShell((x) => x.kind === 'running', 'resumed game');
ok(v.level === 3 && v.score === 1234, 'the saved game resumes with its score');
await page.keyboard.press('KeyP');
await chooseConfirmed('end');
await waitShell((x) => x.kind === 'GameOver', 'game over');
// Corrupt storage falls back to the defaults and keeps the text aside.
await page.evaluate(() => localStorage.setItem('arashi-redux.records.v1', '{broken'));
await gotoPlain();
ok(await page.evaluate(() => window.__arashi.records.scores.arcade[1].name === '------' && localStorage.getItem('arashi-redux.records.v1.corrupt') === '{broken'), 'corrupt records: defaults used, text kept');
ok(/could not be read/i.test((await page.evaluate(() => window.__arashi.mainMenu)).message), 'and the main menu says so');
await page.evaluate(() => { localStorage.removeItem('arashi-redux.records.v1'); localStorage.removeItem('arashi-redux.records.v1.corrupt'); });
await gotoPlain();
// Practice: its own list (odd levels to 95) and counters; Mode on the main menu.
await setValue('mode', 'PRACTICE');
ok(await page.evaluate(() => window.__arashi.settings.restart === 1), 'Mode on the main menu: Practice');
await clickStart();
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
ok(await page.evaluate(() => { const s = window.__arashi.screen; return s.restart === 1 && s.stable[s.stable.length - 1].levelnumber === 95; }), 'Practice lists odd levels to 95');
await page.keyboard.press('Space');
await waitShell((x) => x.phase === 'play', 'practice game');
await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__arashi.game.staticScene().counters.length === 2), 'Practice counters shown');
await shot('25-practice');
await endGame();
await setValue('mode', 'ARCADE');

// ---- Sound (M3B): unlock on a gesture, the original calls reach the engine, pause/resume, settings,
// volume keys; no requests beyond the page itself. ----
const audio = () => page.evaluate(() => { const a = window.__arashi.audio; return { state: a.state, ctx: a.ctx ? a.ctx.state : null, time: a.ctx ? a.ctx.currentTime : 0, played: a.played, trace: a.trace.map((t) => t.call + ' -> ' + t.result) }; });
await gotoPlain(false);
let au = await audio();
ok(au.state === 'locked' && au.ctx === null, 'no audio context before a gesture: ' + au.state);
await page.keyboard.press('ArrowDown');                                // the first key is the gesture (it passes the start prompt)
au = await audio();
ok(au.state === 'running' || au.state === 'starting', 'the first key starts the audio context (' + au.state + ', context ' + au.ctx + ')');
await page.waitForFunction(() => window.__arashi.audio.uiTrace.some((x) => x.cue === 'crack'));
ok((await audio()).trace.length === 0, 'M6C: no Blast as the main menu sweeps in (the crack at REDUX replaces it): ' + (await audio()).trace.join(' | '));
const t1 = au.time; await page.waitForTimeout(500); au = await audio();
const audioClockRuns = au.time > t1;
ok(true, 'audio context clock ' + (audioClockRuns ? 'advancing (' + (au.time - t1).toFixed(2) + ' s in 0.5 s)' : 'not advancing in this headless run'));
ok(await page.evaluate(() => window.__arashi.settings.soundSet === 'original'), 'original Arashi sounds by default');
await openSet('audio');
m = await active();
ok(/^SOUND (ON \(VOLUME 70\)|STARTS WITH THE FIRST CLICK OR KEY)$/.test(m.body[0]) && m.rows.join() === 'masterVolume,sfxVolume,muted,loudSounds,soundSet,audioMixing,back', 'Audio: the sound state, volume, effects, mute, loud sounds, sound set and mixing; no sound check (development only) (' + m.body[0] + ')');
await shot('43-settings-audio');
for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');   // 70 -> 40
await setValue('muted', 'MUTED');
ok(await page.evaluate(() => { const st = JSON.parse(localStorage.getItem('arashi-redux.settings.v7')); return st.version === 7 && st.muted === true && st.masterVolume === 40; }), 'sound settings stored (v7)');
await page.keyboard.press('Escape'); await choose('audio');
ok(/MUTED/.test((await active()).body[0]), 'the Audio menu shows muted');
await setValue('muted', 'ON');
await setValue('soundSet', 'NEW EFFECTS');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).soundSet === 'authored' && window.__arashi.audio.buffers.size === 0), 'switching to the new effects is stored and reloads the sounds');
await page.evaluate(() => window.__arashi.audio.preview('Springy'));
ok(await page.evaluate(() => window.__arashi.audio.buffers.get('Springy').length === 7078), 'the new effects play (same length as the original)');
await setValue('soundSet', 'ORIGINAL');
await page.evaluate(() => window.__arashi.audio.preview('Blast'));
ok(await page.evaluate(() => { const b = window.__arashi.audio.buffers.get('Blast'); return !!b && b.length === 34096 && Math.abs(b.sampleRate - 11127.27) < 0.01; }), 'Blast plays the original recording (34096 samples at 11127 Hz)');
await toMain();
await clickStart();
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
const chosenBefore = await page.evaluate(() => { const t = window.__arashi.audio.trace; return t.length ? t.at(-1).t : -1; });   // the trace keeps the last 400: by time, not index
await page.keyboard.press('Space');
await waitShell((x) => x.phase === 'play', 'game');
au = await audio();
// Owner ruling 2026-12-21: the level select's PhazerIn (the shot's sound) is no longer played as a level is
// chosen; the game's first sounds are its own.
const chosen = await page.evaluate((t0) => window.__arashi.audio.trace.filter((x) => x.t > t0 && /^[AB]0 PhazerIn/.test(x.call)).map((x) => x.call), chosenBefore);
ok(chosen.length === 0, 'level chosen: no PhazerIn (the shot sound) from the level select: ' + (chosen.join(' | ') || 'none'));
await page.keyboard.down('Space'); await page.waitForTimeout(400); await page.keyboard.up('Space');
au = await audio();
ok(au.trace.some((l) => l.startsWith('A2 PhazerIn')), 'shots call PlayA(PhazerIn, 2)');
ok(au.played >= 2, 'sources started: ' + au.played);
await page.keyboard.press('KeyP');
await page.waitForTimeout(200);
au = await audio();
ok(au.state === 'suspended', 'pause suspends sound (' + au.state + ', context ' + au.ctx + ')');
const pausedPlayed = au.played;
await page.waitForTimeout(400);
ok((await audio()).played === pausedPlayed, 'nothing plays while paused');
await page.keyboard.press('Escape');
await waitShell((x) => x.kind === 'running', 'resume');
au = await audio();
ok(au.state === 'running' || au.state === 'starting', 'resume restarts sound (' + au.state + ')');
await page.keyboard.press('Minus');
ok(await page.evaluate(() => window.__arashi.settings.masterVolume) === 38, '- lowers the volume one of eight steps (40 -> 38)');
await page.keyboard.press('Equal'); await page.keyboard.press('Equal');
ok(await page.evaluate(() => window.__arashi.settings.masterVolume) === 63, '= raises it (38 -> 50 -> 63)');
ok((await state()).mode === 'running', 'volume keys do not pause or start anything');
if (shots) writeFileSync(`${shots}/${engine}-sound-trace.txt`, (await audio()).trace.join('\n') + '\n');

// ---- M6C: menu and start-up sounds (owner brief 2026-12-20). Every sound is checked in the page's own
// trace (audio.uiTrace): what was asked for, how (key, repeat, hover, wheel, click, auto) and what became of
// it. The browsers are muted (tests/mute.mjs); the page's graph and decisions are as with speakers. ----
const ui = () => page.evaluate(() => window.__arashi.audio.uiTrace.map((x) => ({ ...x })));
const uiFrom = async (n) => (await ui()).slice(n);
const said = (list) => list.map((x) => `${x.cue}/${x.via}: ${x.result}`).join(' | ');
const played = (list, cue) => list.filter((x) => x.cue === cue && x.result.startsWith('played'));
await endGame();
await gotoPlain(false);
await page.waitForTimeout(700);
let u = await ui();
ok(u.length === 0 && await page.evaluate(() => window.__arashi.gate), 'M6C: on the start prompt the menu waits: no crack is due yet: ' + said(u));
await page.keyboard.press('Enter');                                     // the gesture: passes the prompt, chooses nothing
await page.waitForFunction(() => window.__arashi.audio.uiTrace.some((x) => x.cue === 'crack'));
u = await ui();
ok(u.length === 1 && u[0].cue === 'crack' && u[0].result === 'played' && (await menus()).active.row === 'start', 'M6C: after the prompt, the crack plays as REDUX first appears (the prompt\'s key chose nothing): ' + said(u));
ok(u[0].note.sinceSwept === 0 && u[0].note.step === u[0].note.sweptAt, 'M6C: on the step REDUX first draws, the step ARASHI is complete (' + JSON.stringify(u[0].note) + ')');
const gamePlayed0 = (await audio()).played;
await page.keyboard.press('ArrowDown');
u = await uiFrom(1);
ok(u.length === 1 && u[0].cue === 'move' && u[0].via === 'key' && u[0].result === 'played', 'M6C: a key moves the selection with one tick: ' + said(u));
// Opened with sound muted (or at volume 0): no prompt, the menu runs at once.
{
  const st = await page.evaluate(() => localStorage.getItem('arashi-redux.settings.v7'));
  await page.evaluate((t) => { const o = JSON.parse(t); o.muted = true; localStorage.setItem('arashi-redux.settings.v7', JSON.stringify(o)); }, st);
  await gotoPlain(false);
  await page.waitForTimeout(500);
  ok(await page.evaluate(() => !window.__arashi.gate && window.__arashi.screen.stepCount > 3), 'M6C: opened muted: no start prompt, the menu runs');
  await page.evaluate((t) => localStorage.setItem('arashi-redux.settings.v7', t), st);
  await gotoPlain();
  await page.waitForFunction(() => window.__arashi.audio.uiTrace.some((x) => x.cue === 'crack'));   // this menu's crack, before the checks below
}
// A held key: the first press ticks, the auto-repeats are silent.
let n0 = (await ui()).length;
await page.keyboard.down('ArrowDown'); for (let i = 0; i < 4; i++) { await page.keyboard.down('ArrowDown'); await page.waitForTimeout(30); } await page.keyboard.up('ArrowDown');
u = await uiFrom(n0);
ok(played(u, 'move').length === 1 && u.filter((x) => x.via === 'repeat').length === 4 && u.filter((x) => x.via === 'repeat').every((x) => x.result === 'skipped (held key)'), 'M6C: holding a key: one tick, the repeats silent: ' + said(u));
// Values, confirm, back: once each per action; opening a menu adds nothing of its own.
await gotoRow('mode');
n0 = (await ui()).length;
await page.keyboard.press('ArrowRight');
u = await uiFrom(n0);
ok(u.length === 1 && u[0].cue === 'change' && u[0].result === 'played', 'M6C: a value change: ' + said(u));
await page.keyboard.press('ArrowLeft');
await gotoRow('settings');
n0 = (await ui()).length;
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
u = await uiFrom(n0);
ok(u.length === 1 && u[0].cue === 'confirm' && (await active()).name === 'settings', 'M6C: Enter on Settings: one confirm, the submenu opens silently: ' + said(u));
n0 = (await ui()).length;
await choose('audio');
u = await uiFrom(n0);
ok(played(u, 'confirm').length === 1 && u.filter((x) => x.cue !== 'move').length === 1, 'M6C: moving to Audio and opening it: ticks and one confirm: ' + said(u));
// Mute: nothing plays; the setting change itself is silent once muted.
await setValue('muted', 'MUTED');
n0 = (await ui()).length;
await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowDown');
u = await uiFrom(n0);
ok(u.length === 2 && u.every((x) => x.result === 'muted'), 'M6C: muted: menu sounds are silent: ' + said(u));
await setValue('muted', 'ON');
u = (await ui()).slice(-1);
ok(u[0].cue === 'change' && u[0].result === 'played', 'M6C: unmuting is heard at once: ' + said(u));
// Effects volume 0 silences them too; the volume row's own sound plays at the new volume.
await gotoRow('sfxVolume');
const sfx0 = await page.evaluate(() => window.__arashi.settings.sfxVolume);
for (let i = 0; i < sfx0 / 5; i++) await page.keyboard.press('ArrowLeft');   // 5 a step (the values wrap)
u = (await ui()).slice(-1);
ok(await page.evaluate(() => window.__arashi.settings.sfxVolume) === 0 && u[0].result === 'muted', 'M6C: effects volume 0 silences menu sounds: ' + said(u));
for (let i = 0; i < sfx0 / 5; i++) await page.keyboard.press('ArrowRight');
ok(await page.evaluate(() => window.__arashi.settings.sfxVolume) === sfx0, 'effects volume restored');
n0 = (await ui()).length;
await page.keyboard.press('Escape');
u = await uiFrom(n0);
ok(u.length === 1 && u[0].cue === 'back' && u[0].result === 'played' && (await active()).name === 'settings', 'M6C: Escape: one back: ' + said(u));
n0 = (await ui()).length;
await choose('back');
u = await uiFrom(n0);
ok(played(u, 'back').length === 1 && !played(u, 'confirm').length, 'M6C: the Back row sounds as Back, not as confirm: ' + said(u));
// Gliding the mouse over the rows, and spinning the wheel: paced, not one tick per row.
await page.evaluate(() => window.__arashi.mainMenu);
const top0 = await point('start'), bottom0 = await point('settings');
await page.mouse.move(top0.x, top0.y - 60); await page.mouse.move(top0.x + 5, top0.y - 60);
await page.waitForTimeout(250);                                         // clear of the Back sound's pacing
n0 = (await ui()).length;
for (let k = 0; k < 3; k++) { await page.mouse.move(top0.x, top0.y, { steps: 3 }); await page.mouse.move(bottom0.x, bottom0.y, { steps: 3 }); }
u = await uiFrom(n0);
const hoverPlayed = played(u, 'move').length;
ok(u.length > hoverPlayed && hoverPlayed >= 1 && u.every((x) => x.via === 'hover' && (x.result === 'played' || x.result === 'skipped (gliding)')), `M6C: gliding over the rows: ${hoverPlayed} of ${u.length} selection changes ticked` + " " + said(u));
n0 = (await ui()).length;
for (let i = 0; i < 8; i++) await page.mouse.wheel(0, i % 2 ? -100 : 100);
u = await uiFrom(n0);
{
  const span = u.length ? u.at(-1).t - u[0].t : 0, allowed = Math.floor(span / 0.12) + 1, n = played(u, 'move').length;   // at most one tick per 0.12 s
  ok(n >= 1 && n <= allowed && n < u.length && u.every((x) => x.via === 'wheel'), `M6C: a wheel spin: ${n} of ${u.length} ticked over ${span.toFixed(2)} s (at most ${allowed})`);
}
ok((await audio()).played === gamePlayed0, 'M6C: menu sounds never count as game sounds (played ' + gamePlayed0 + ')');
// A game: confirm by click; pause during the intro; a disabled row; the entrance sound waits for the field.
await page.mouse.move(top0.x, top0.y - 60);
await page.waitForTimeout(200);
n0 = (await ui()).length;
await clickStart();
u = await uiFrom(n0);
ok(played(u, 'confirm').length === 1, 'M6C: a click on START GAME: one confirm: ' + said(u));
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
await page.keyboard.press('Space');
await waitShell((x) => x.phase === 'intro', 'intro');
await page.keyboard.press('KeyP');
const atPause = await page.evaluate(() => ({ mode: window.__arashi.mode, phase: window.__arashi.game.phase, plan: window.__arashi.game.introPlan.length, d: window.__arashi.game.fieldDistance }));
ok(atPause.mode === 'paused' && atPause.phase === 'intro' && atPause.plan > 0 && atPause.d === FIELDSTART, 'paused during the starfield, before the field rides in: ' + JSON.stringify(atPause));
await gotoRow('save');
n0 = (await ui()).length;
await page.keyboard.press('Enter');
u = await uiFrom(n0);
ok(u.length === 1 && u[0].cue === 'denied' && u[0].result === 'played' && /only during play/i.test((await menu()).message), 'M6C: Save game during the intro is disabled: one denied sound and the reason: ' + said(u));
await page.waitForTimeout(800);
ok(!(await ui()).some((x) => x.cue === 'entrance'), 'M6C: no entrance sound while paused (nothing kept for later)');
n0 = (await ui()).length;
await page.keyboard.press('Escape');
await waitShell((x) => x.phase === 'play', 'play');
u = await uiFrom(n0);
const ent = u.filter((x) => x.cue === 'entrance');
ok(u[0].cue === 'back' && u[0].result === 'played', 'M6C: Escape resumes with one back: ' + said(u.slice(0, 1)));
ok(ent.length === 1 && ent[0].note.fieldDistance === FIELDSTART - FIELDADVANCE && ent[0].note.level === 1, 'M6C: one entrance sound, on the step the field first rides in: ' + said(ent) + ' ' + JSON.stringify(ent[0] && ent[0].note));
const entranceResult = ent[0].result;
ok(/^played entrance-(rise|warp|stab|arp)$/.test(entranceResult) || /^missed \((suspended|starting|running|interrupted)\)$/.test(entranceResult), 'M6C: entrance: ' + entranceResult);
await page.waitForTimeout(1500);
ok((await ui()).filter((x) => x.cue === 'entrance').length === 1, 'M6C: only for the first field');
// Restart: a new game, a new entrance sound (a different one when both play).
n0 = (await ui()).length;
await page.keyboard.press('KeyP');
await chooseConfirmed('restart');
await waitShell((x) => x.phase === 'play', 'play after restart');
u = await uiFrom(n0);
const ent2 = u.filter((x) => x.cue === 'entrance');
ok(ent2.length === 1 && (!entranceResult.startsWith('played') || !ent2[0].result.startsWith('played') || ent2[0].result !== entranceResult), 'M6C: Restart: one entrance sound for the new game, not the same one twice running: ' + entranceResult + ' then ' + said(ent2));
ok(played(u, 'confirm').length >= 2, 'M6C: Restart and Yes each confirm: ' + said(u.filter((x) => x.cue !== 'entrance')));
// Back on the main menu with sound running: the crack plays on REDUX's first step, once.
n0 = (await ui()).length;
await endGame();
await page.waitForFunction((n) => window.__arashi.audio.uiTrace.slice(n).some((x) => x.cue === 'crack'), n0, { timeout: 30000 });
await page.waitForTimeout(300);
u = await uiFrom(n0);
const cracks = u.filter((x) => x.cue === 'crack');
ok(cracks.length === 1 && cracks[0].note.sinceSwept <= 1, 'M6C: back on the main menu: one crack as REDUX first appears: ' + said(cracks) + ' ' + JSON.stringify(cracks[0] && cracks[0].note));
ok(cracks[0].result === 'played' || /^missed \(/.test(cracks[0].result), 'M6C: crack: ' + cracks[0].result);
n0 = (await ui()).length;
await choose('settings'); await page.keyboard.press('Escape');
await page.waitForFunction(() => window.__arashi.mainMenu.redux);
await page.waitForTimeout(400);
u = await uiFrom(n0);
ok(!u.some((x) => x.cue === 'crack'), 'M6C: REDUX coming back after the settings: no second crack');
const scoresAt = (await ui()).length;
await choose('scores');
await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Escape');
u = await uiFrom(scoresAt);
ok(played(u, 'confirm').length === 1 && played(u, 'change').length === 1 && played(u, 'back').length === 1, 'M6C: High Scores: confirm, the other table, back: ' + said(u));
if (shots) writeFileSync(`${shots}/${engine}-ui-sound-trace.txt`, (await ui()).map((x) => `${x.t}\t${x.cue}\t${x.via}\t${x.result}${x.note ? '\t' + JSON.stringify(x.note) : ''}`).join('\n') + '\n');

// ---- Display (M3C, M6B): Classic renderer and Dynamic background by default; Redux appearances and
// backdrops, reduced flashing; presets; reduced motion; the backing-store cap. ----
await gotoPlain();
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.renderer === 'classic' && st.appearance === 'A' && st.reduxBackground === 'black' && st.background === 'dynamic' && st.explicit.length === 0; }), 'approved defaults: Classic, Dynamic; Redux Spectral on black when switched');
await page.waitForFunction(() => window.__arashi.screen.swept && window.__arashi.brand.lines.length > 0, null, { timeout: 30000 });
ok(await page.evaluate(() => window.__arashi.brand.kind === 'outline' && window.__arashi.brand.lines.length > 0), 'the Arashi Redux mark (title B) is on the main menu, with the Classic renderer');
await page.waitForTimeout(2000);
ok(await page.evaluate(() => window.__arashi.brand.lines.length > 40 && window.__arashi.screen.dl.lines.length > 100), 'the logo and the mark stay on the main menu');
// Idle: a demo after 10 s without a choice; a click ends it and the menu is back.
const idleFrom = Date.now();
await page.waitForFunction(() => window.__arashi.mainMenu && window.__arashi.mainMenu.demo, null, { timeout: 20000 });
const idleTook = Date.now() - idleFrom;
ok(idleTook > 4000 && idleTook < 13000 && await page.evaluate(() => window.__arashi.screen.demoId >= 128 && window.__arashi.screen.demoId <= 131), 'a recorded demo starts after about 10 idle seconds (' + idleTook + ' ms after the last wait)');
await page.waitForTimeout(800);
ok(await lit() > 500, 'the demo draws');
const mp0 = await mainPoint(0);
await page.mouse.click(mp0.x, mp0.y);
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
const padS = await sc();
ok(padS.first === 2, 'gamepad D-pad down scrolls (' + JSON.stringify(padS) + ')');
await padPress(15);
ok((await sc()).table !== padT0, 'D-pad right switches the table');
await padPress(1);
ok(await page.evaluate(() => window.__arashi.mainMenu.view === 'menu'), 'gamepad B goes back');
// The settings menus by gamepad: D-pad moves, right changes, A opens, B goes back.
ok((await sc()).row === 'scores', 'back on the High Scores row');
await padPress(13); await padPress(0);
ok((await menus()).stack.join() === 'settings', 'gamepad: down to Settings; A opens it');
await padPress(0);
ok((await active()).name === 'display', 'A opens Display');
await padPress(15);
ok(await page.evaluate(() => window.__arashi.settings.appearance === 'B' && window.__arashi.settings.renderer === 'classic'), 'D-pad right changes the Redux appearance (gameplay stays Classic)');
await padPress(14);
await padPress(13);
ok((await active()).row === 'reduxBackground' && await page.evaluate(() => window.__arashi.settings.appearance === 'A'), 'left changes it back; down moves');
await padPress(1); await padPress(1);
ok((await menus()).stack.length === 0 && (await page.evaluate(() => window.__arashi.mode)) === 'MainMenu', 'B, B: back to the main menu');
await page.evaluate(() => { window.__fakePad = null; });
ok(await page.evaluate(() => localStorage.getItem('arashi-redux.records.v1')) === recordsBefore, 'viewing the scores changed nothing stored');
// Keys are changed on Settings > Controls > Change keys: the row's slot (left / right), Enter, then the key.
const bindSlot = async (action, slot, code) => {
  await openSet('controls', 'keys');
  await gotoRow('key-' + action);
  await page.keyboard.press(slot ? 'ArrowRight' : 'ArrowLeft');
  await page.keyboard.press('Enter'); await page.keyboard.press(code);
  const msg = (await active()).message;
  await toMain();
  return msg;
};
// Release cleanup: Shift can be bound to the renderer toggle, and then works on the main menu too.
await bindSlot('toggleRenderer', 1, 'ShiftLeft');
ok(await page.evaluate(() => window.__arashi.settings.keys.toggleRenderer.includes('ShiftLeft')), 'Shift bound to the toggle');
const shownMM = await page.evaluate(() => window.__arashi.display.reduxShown);
await page.keyboard.press('ShiftLeft');
ok(await page.evaluate((w) => window.__arashi.display.reduxShown !== w && window.__arashi.mode === 'MainMenu', shownMM), 'Shift switches the gameplay look from the main menu');
await page.keyboard.press('ShiftLeft');
await bindSlot('toggleRenderer', 1, 'Backspace');                                // clears it again
ok(await page.evaluate(() => window.__arashi.settings.keys.toggleRenderer.join() === 'KeyR'), 'Backspace while listening clears the slot');
// Release cleanup: Pause bound to an arrow pauses play, but the level select still scrolls with it.
await bindSlot('pause', 1, 'ArrowRight');
ok(await page.evaluate(() => window.__arashi.settings.keys.pause.includes('ArrowRight')), 'Pause bound to ArrowRight (taken from steering)');
await choose('start');
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
const sel0 = await page.evaluate(() => { const s = window.__arashi.screen; return s.stable.indexOf(s.current); });
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
ok(await page.evaluate((i) => { const s = window.__arashi.screen; return window.__arashi.mode === 'LevelSelect' && s.stable.indexOf(s.current) === i + 1; }, sel0), 'ArrowRight still moves the level select (it does not pause it)');
await page.keyboard.press('KeyQ');
await waitShell((x) => x.kind === 'MainMenu', 'back to the main menu');
await openSet('controls');
await choose('restore');
ok(/Default controls restored/.test((await active()).message), 'Restore defaults: says so');
// M6B: the display settings: appearance and gameplay look chosen apart; no effect sliders or developer
// controls; the title treatments are retired.
await page.keyboard.press('Escape');
await choose('display');
m = await active();
ok(m.rows.join() === 'appearance,reduxBackground,background,decorFallback,original,defaults,back', 'Display: Redux appearance, Redux background, Classic background, lighten if slow, Original look, Restore defaults (no gameplay selector, no title choice, no sliders)');
ok(/R OR PAUSE MENU LOOK SWITCHES GAMEPLAY/.test(m.help), 'the appearance row names the toggle key and Look (' + m.help + ')');
await shot('41-settings-display');
await setValue('appearance', 'GLASS');
ok(await page.evaluate(() => window.__arashi.settings.renderer === 'classic' && window.__arashi.display.appearance === 'B'), 'choosing the appearance keeps Classic gameplay (the menus show it)');
await page.keyboard.press('KeyR');                                // the rebindable toggle still works on the menus
ok(await page.evaluate(() => window.__arashi.settings.renderer === 'redux' && window.__arashi.settings.explicit.includes('renderer')), 'R on Display switches gameplay to Redux');
await page.keyboard.press('Escape'); await choose('accessibility');
await shot('46-settings-accessibility');
await setValue('reduceFlashing', 'NO FLASHES');
ok(/NOT A GUARANTEE/.test((await active()).help), 'reduced flashing says it is not a guarantee');
ok(await page.evaluate(() => { const st = JSON.parse(localStorage.getItem('arashi-redux.settings.v7')); return st.renderer === 'redux' && st.appearance === 'B' && st.reduceFlashing === 'strict' && ['renderer', 'appearance', 'reduceFlashing'].every((k) => st.explicit.includes(k)) && !st.explicit.includes('background'); }), 'chosen display settings are stored as chosen (v7); the rest still follow the defaults');
ok(await page.evaluate(() => window.__arashi.display.reduxShown && window.__arashi.display.appearance === 'B' && window.__arashi.display.flashMode === 'strict'), 'Redux Glass shown; no full-screen flashes');
ok(await page.evaluate(() => ['look', 'glow', 'thickness', 'particles', 'trails', 'candidate-look', 'candidate-tweaks', 'redux-review-controls', 'title-treatment', 'sound-check'].every((id) => !document.getElementById(id))), 'no effect sliders, title choices or developer controls in the page');
ok(await page.evaluate(() => { const c = document.getElementById('screen'), r = c.getBoundingClientRect(); return c.width <= r.width * 2 + 1 && c.width * c.height <= 8.4e6; }), 'Redux backing store within the cap');
await page.keyboard.press('Escape'); await choose('display');
await choose('original');
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.renderer === 'classic' && st.background === 'black' && ['renderer', 'background'].every((k) => st.explicit.includes(k)) && st.appearance === 'B'; }), 'Original look: Classic on black, kept as chosen; the Redux appearance stays chosen for the menus and R');
const unrelated = await page.evaluate(() => JSON.stringify((({ masterVolume, muted, sensitivity, mouseMode, keys, restart }) => ({ masterVolume, muted, sensitivity, mouseMode, keys, restart }))(window.__arashi.settings)));
await choose('defaults');
ok(await page.evaluate((u) => { const st = window.__arashi.settings; return st.renderer === 'classic' && st.appearance === 'A' && st.reduxBackground === 'black' && st.background === 'dynamic' && st.reduceFlashing === 'auto' && st.reduceMotion === 'auto' && st.explicit.length === 0
  && JSON.stringify((({ masterVolume, muted, sensitivity, mouseMode, keys, restart }) => ({ masterVolume, muted, sensitivity, mouseMode, keys, restart }))(st)) === u; }, unrelated), 'Restore defaults restores only the display settings');
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.waitForTimeout(100);
ok(await page.evaluate(() => window.__arashi.display.prefersReducedMotion && window.__arashi.display.flashMode === 'strict'), 'Auto: no full-screen flashes under the system reduced-motion setting');
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.waitForTimeout(100);
ok(await page.evaluate(() => window.__arashi.display.flashMode === 'off'), 'Auto without it: flashes as the original');
// Mouse on a settings menu: a click on a row's arrow changes it; a click on Back goes back.
await clickRow('background', 'right');
ok(await page.evaluate(() => window.__arashi.settings.background === 'subtle'), 'a click on a value arrow changes it');
await clickRow('background', 'left');
await clickRow('back');
ok((await menus()).stack.join() === 'settings', 'a click on Back goes back');
await toMain();

// ---- M6B: live Classic / Redux switching, persistence. ----
await page.goto(url);
await page.evaluate(() => { localStorage.removeItem('arashi-redux.settings.v7'); });
await page.goto(url);
ok(await page.evaluate(() => window.__arashi.settings.renderer === 'classic' && !window.__arashi.display.reduxShown), 'first launch: Classic');
await page.keyboard.press('Enter');
await waitFor((x) => x.mode === 'running' && x.phase === 'play', 'M6B play', 20000);
const m6b0 = await page.evaluate(() => ({ changes: window.__arashi.replay.optionChanges.length, frame: window.__arashi.game.frameCounter }));
await page.keyboard.press('KeyR');
ok(await page.evaluate(() => { const a = window.__arashi; return a.display.reduxShown && a.settings.renderer === 'redux' && a.mode === 'running' && document.getElementById('renderer-toast').textContent === 'Redux · Spectral'; }), 'R switches to Redux at once, in play, with a short confirmation; the game keeps running');
await page.waitForTimeout(500);
ok(await page.evaluate((b) => { const a = window.__arashi; return a.game.frameCounter > b.frame + 3 && a.replay.optionChanges.length === b.changes && a.input.held.size === 0; }, m6b0), 'the run went on; nothing recorded; R never held as a game key');
ok(await lit() > 500, 'Redux draws the game');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).renderer === 'redux'), 'the renderer is remembered');
await shot('m6b-1-toggle-redux-spectral');
await page.waitForTimeout(1800);
ok(await page.evaluate(() => document.getElementById('renderer-toast').textContent === ''), 'the confirmation goes by itself');
await page.keyboard.press('KeyR');
ok(await page.evaluate(() => !window.__arashi.display.reduxShown && document.getElementById('renderer-toast').textContent === 'Classic'), 'R again: Classic');
await page.keyboard.press('KeyR');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'paused', 'Escape pauses');
await page.keyboard.press('KeyR');
ok(await page.evaluate(() => !window.__arashi.display.reduxShown && window.__arashi.mode === 'paused' && window.__arashi.menu.open), 'R in the pause menu switches the look (the field is in view), still paused');
await page.keyboard.press('KeyR');
await setValue('look', 'RAILS');
ok(await page.evaluate(() => window.__arashi.display.appearance === 'C' && window.__arashi.display.reduxShown), 'the pause menu chooses the appearance');
await setValue('backdrop', 'NEBULA');
ok(await page.evaluate(() => window.__arashi.display.reduxBackground === 'nebula'), 'backdrop chosen');
await shot('m6b-2-pause-menu-rails-nebula');
await setValue('look', 'GLASS');
await setValue('backdrop', 'BLACK');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'running', 'resume after display settings');
// A fly-through: level 1 cleared by the pilot; R switches mid-flight.
await page.keyboard.down('Space');
const pilot6 = flyPilot();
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
// Rebinding follows the existing rule: R taken by Fire leaves the toggle without a key (from the main menu).
await gotoPlain();
const takenMsg = await bindSlot('fire', 1, 'KeyR');
ok(await page.evaluate(() => { const k = window.__arashi.settings.keys; return k.fire.includes('KeyR') && k.toggleRenderer.length === 0; }) && /taken from CLASSIC \/ REDUX/.test(takenMsg), 'binding R to Fire takes it from the toggle, as for any action (' + takenMsg + ')');
await openSet('display');
ok(/^MENUS ALWAYS USE IT\. PAUSE MENU LOOK SWITCHES GAMEPLAY$/.test((await active()).help), 'the display settings name only Look when the toggle has no key (' + (await active()).help + ')');
await bindSlot('toggleRenderer', 0, 'KeyT');
ok(await page.evaluate(() => window.__arashi.settings.keys.toggleRenderer[0] === 'KeyT'), 'the toggle rebinds to T');
await toArcadeGame();
const shown = () => page.evaluate(() => window.__arashi.display.reduxShown);
let was = await shown();
await page.keyboard.press('KeyT');
ok(await shown() !== was, 'T switches now');
await page.keyboard.press('KeyT');
await endGame();
// PMO finding 2: a custom toggle key works the same in play and in the menus, and never locks a menu.
await bindSlot('toggleRenderer', 0, 'KeyW');
ok(await page.evaluate(() => window.__arashi.settings.keys.toggleRenderer[0] === 'KeyW'), 'toggle bound to W');
await toArcadeGame();
await page.keyboard.press('Escape');
was = await shown();
await page.keyboard.press('KeyW');
ok(await shown() !== was && (await menu()).row === 'resume', 'W switches the look in the pause menu too (it no longer moves the selection there)');
await page.keyboard.press('ArrowDown');
ok((await menu()).row === 'look', 'the arrows still move');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'running', 'resume');
was = await shown();
await page.keyboard.press('KeyW');
ok(await shown() !== was, 'and W switches in play');
await endGame();
await bindSlot('toggleRenderer', 0, 'ArrowUp');
ok(await page.evaluate(() => window.__arashi.settings.keys.toggleRenderer[0] === 'ArrowUp'), 'toggle bound to an arrow (up)');
await toArcadeGame();
await page.keyboard.press('Escape');
was = await shown();
await page.keyboard.press('ArrowUp');
ok(await shown() === was && (await menu()).row === 'end', 'in the pause menu the arrow keeps moving the selection (the menu stays usable)');
await page.keyboard.press('Escape');
await waitFor((x) => x.mode === 'running', 'resume');
await page.keyboard.press('ArrowUp');
ok(await shown() !== was, 'in play the arrow switches the look');
await endGame();
await bindSlot('toggleRenderer', 0, 'KeyT');
await openSet('display');
if (await page.evaluate(() => window.__arashi.settings.renderer !== 'redux')) await page.keyboard.press('KeyT');   // the toggle, now on T
ok(await page.evaluate(() => window.__arashi.settings.renderer === 'redux'), 'T on Display: Redux gameplay');
await setValue('appearance', 'GLASS');
await page.goto(url);
ok(await page.evaluate(() => { const a = window.__arashi; return a.display.reduxShown && a.settings.appearance === 'B' && a.settings.keys.toggleRenderer[0] === 'KeyT' && a.settings.keys.fire.includes('KeyR'); }), 'after a reload: Redux Glass, the new keys (settings persist)');
await gotoPlain();
await openSet('controls'); await choose('restore');
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.keys.toggleRenderer[0] === 'KeyR' && st.mouseMode === 'left-clockwise' && st.reverseKeys === true; }), 'Restore default controls: R, corrected steering');
await page.keyboard.press('Escape'); await choose('display'); await choose('defaults');

// ---- M4A: controls, remapping by keyboard, mouse and gamepad, autofire, progress, restart, auto-resume. ----
await gotoPlain();
await page.evaluate(() => { localStorage.removeItem('arashi-redux.settings.v7'); localStorage.removeItem('arashi-redux.progress.v1'); });
await gotoPlain();
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.version === 7 && st.controlPreset === 'modern' && st.autofire === 'off' && st.progression === 'saved' && st.mouseMode === 'left-clockwise' && st.reverseKeys === true && st.renderer === 'classic'; }), 'M4A defaults (M6B): modern keys, autofire off, saved progress, corrected steering, Classic');
await choose('settings');
m = await active();
ok(m.title === 'SETTINGS' && m.rows.join() === 'display,controls,audio,game,accessibility,back', 'Settings: Display, Controls, Audio, Game, Accessibility, Back');
ok(m.body.length === 0, 'no storage notice when storage works (' + m.body.join(' ') + ')');
await shot('40-settings');
await choose('controls');
ok((await active()).rows.join() === 'preset,keys,steering,mouse,gamepad,autofire,restore,back', 'Controls: key set, change keys, steering, mouse, gamepad, autofire, restore');
await shot('41b-settings-controls');
await choose('keys');
m = await active();
ok(m.rows.join() === 'key-right,key-left,key-fire,key-zap,key-pause,key-toggleRenderer,back' && m.value === 'RIGHT ARROW, D', 'Change keys: two slots per action, shown by name (' + m.value + ')');
await shot('44a-settings-keys');
// Keyboard only: down to Fire, Enter, then press F.
await gotoRow('key-fire');
await page.keyboard.press('Enter');
m = await menus();
ok(m.capturing && m.capturing.action === 'fire' && m.capturing.slot === 0 && /Press the key for FIRE/.test(m.active.message), 'Enter starts listening for a key (the slot says PRESS A KEY)');
await shot('44-settings-keys-capture');
await page.keyboard.press('KeyF');
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.keys.fire[0] === 'KeyF' && st.controlPreset === 'custom' && JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).keys.fire[0] === 'KeyF'; }), 'F bound to fire, stored, preset now custom');
ok((await active()).row === 'key-fire' && !(await menus()).capturing, 'the selection stays on the changed row');
await page.keyboard.press('ArrowRight');
await page.keyboard.press('Enter'); await page.keyboard.press('KeyE');
ok(await page.evaluate(() => window.__arashi.settings.keys.zap.length === 0) && /taken from SUPERZAPPER/.test((await active()).message), 'a key taken from another action is reported');
await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
ok(/Not changed/.test((await active()).message) && (await menus()).stack.join() === 'settings,controls,keys' && (await page.evaluate(() => window.__arashi.mode)) === 'MainMenu', 'Escape cancels listening (it does not leave the menu)');
await page.keyboard.press('Enter'); await page.keyboard.press('Tab');
ok(/TAB is reserved/i.test((await active()).message), 'a reserved key is refused, with the reason (' + (await active()).message + ')');
// The mouse: a click on a slot listens for a key.
await clickRow('key-zap', 'slot0');
ok(await page.evaluate(() => { const c = window.__arashi.menus.capturing; return c && c.action === 'zap' && c.slot === 0; }), 'a click on a slot listens for its key');
await page.keyboard.press('KeyG');
ok(await page.evaluate(() => window.__arashi.settings.keys.zap[0] === 'KeyG'), 'G bound to the superzapper by mouse');
// The gamepad: A on a row listens, B cancels.
await page.evaluate(() => { window.__setPad([]); }); await page.waitForTimeout(200);
await padPress(13); await padPress(0);
ok(await page.evaluate(() => { const c = window.__arashi.menus.capturing; return c && c.action === 'pause'; }), 'gamepad: down, A listens for the next row\'s key');
await padPress(1);
ok(!(await menus()).capturing && /Not changed/.test((await active()).message), 'gamepad B cancels listening');
await page.evaluate(() => { window.__fakePad = null; });
await page.keyboard.press('Escape');
await choose('restore');
ok(await page.evaluate(() => { const st = window.__arashi.settings; return st.keys.fire[0] === 'Space' && st.keys.zap[0] === 'KeyE' && st.controlPreset === 'modern'; }), 'restore default controls');
await setValue('preset', 'ORIGINAL');
ok(await page.evaluate(() => { const k = window.__arashi.settings.keys; return k.right[0] === 'KeyZ' && k.left[0] === 'ShiftLeft' && k.fire[0] === 'Comma' && k.zap[0] === 'Space'; }), 'original preset: Z, Shift, comma, Space');
await choose('gamepad');
m = await active();
ok(m.rows.join() === 'padEnabled,deadZone,pad-fire,pad-zap,pad-pause,back' && m.body.length > 0, 'Gamepad: use, dead zone, three buttons; the pad state above');
await shot('45-settings-gamepad');
await gotoRow('pad-fire'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
ok(await page.evaluate(() => { const b = window.__arashi.settings.pad.buttons; return b.fire === 2 && b.zap === 1 && new Set(Object.values(b)).size === 3; }) && /SUPERZAPPER moved to B \/ CIRCLE/.test((await active()).message), 'choosing another action\'s button swaps the two (each action keeps its own button)');
await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
ok(await page.evaluate(() => { const b = window.__arashi.settings.pad.buttons; return b.fire === 0 && b.zap === 2; }), 'and back');
// Play with the original keys and the gamepad.
await toMain();
await choose('start');                                            // START GAME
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
ok(await page.evaluate(() => /Smoke test pad/.test(window.__arashi.gamepad.id)), 'gamepad noticed');
rp = await page.evaluate(() => window.__arashi.game.hero.rawpos);
await page.evaluate(() => window.__setPad([], [0.9, 0])); await page.waitForTimeout(400); await page.evaluate(() => window.__setPad([]));
ok(await page.evaluate((x) => window.__arashi.game.hero.rawpos !== x, rp), 'stick moves the ship');
await page.evaluate(() => window.__setPad([0])); await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__arashi.game.shots.length > 0), 'A fires');
await page.evaluate(() => window.__setPad([]));
await page.evaluate(() => { window.__fakePad = null; });
await page.waitForTimeout(200);
ok((await state()).mode === 'paused' && /gamepad was disconnected/i.test((await menu()).message), 'disconnecting the gamepad pauses (the pause menu says why)');
await page.evaluate(() => window.__setPad([9])); await page.waitForTimeout(150); await page.evaluate(() => window.__setPad([])); await page.waitForTimeout(150);
await page.evaluate(() => window.__setPad([9])); await page.waitForTimeout(150); await page.evaluate(() => window.__setPad([]));
await page.waitForTimeout(150);
ok((await state()).mode === 'running', 'Start resumes (the button that woke the pad is ignored first)');
await page.evaluate(() => { window.__fakePad = null; });
await page.waitForTimeout(150);
await endGame();
// Autofire, the information line, auto-resume (Accessibility), quick restart.
await openSet('controls'); await setValue('preset', 'MODERN');
await page.keyboard.press('Escape'); await choose('accessibility');
await setValue('autofireA', 'ALWAYS'); await setValue('hudInfo', 'ON'); await setValue('autoResume', 'ON');
await toArcadeGame();
await page.waitForTimeout(500);
ok(await page.evaluate(() => window.__arashi.game.shots.length > 0 && window.__arashi.run.assisted), 'autofire fires with no input; the run is marked assisted');
ok(/Enemies left: \d+ · Superzapper: (ready|weak zap left|used)/.test(await page.textContent('#info')), 'enemy count and superzapper state below the screen');
await shot('41-info-line-autofire');
const gamesBefore = await page.evaluate(() => window.__arashi.progress.stats.games.arcade);
const table = await page.evaluate(() => JSON.stringify(window.__arashi.records.scores.arcade));
await page.keyboard.press('KeyP');
await chooseConfirmed('restart');
ok(await page.evaluate((n) => window.__arashi.progress.stats.games.arcade === n + 1 && window.__arashi.game.hero.score === 0 && window.__arashi.run.steps < 5 && window.__arashi.mode === 'running', gamesBefore), 'Restart: the run counts, a new game starts');
ok(await page.evaluate((t) => JSON.stringify(window.__arashi.records.scores.arcade) === t, table), 'Restart enters no score');
// Auto-resume after a focus loss, but not after a manual pause.
await page.evaluate(() => window.dispatchEvent(new Event('blur')));
ok((await state()).mode === 'paused', 'focus loss pauses');
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
await page.waitForTimeout(1400);
const autoResumed = (await state()).mode === 'running', hadFocus = await page.evaluate(() => document.hasFocus());
ok(autoResumed || !hadFocus, 'auto-resume after a second (when the page has focus)');
if (!autoResumed) { await page.keyboard.press('Escape'); await waitShell((x) => x.kind === 'running', 'manual resume'); }
await page.keyboard.press('KeyP');
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
await page.waitForTimeout(1400);
ok((await state()).mode === 'paused', 'a manual pause is never resumed by itself');
// M6B PMO finding: anything done on the pause menu during the auto-resume second stops the countdown
// (keyboard, mouse hover, click and wheel, gamepad), and an automatic resume never closes a confirmation.
// Headless pages may say they have no focus; the page is told it has, so the countdown really runs.
// The pause menu's confirmation is Suspend run's "replace the suspended run": one is planted.
await page.evaluate(() => { window.__hasFocus = document.hasFocus.bind(document); document.hasFocus = () => true; localStorage.setItem('arashi-redux.suspend.v1.arcade', 'planted'); });
const plantKept = () => page.evaluate(() => localStorage.getItem('arashi-redux.suspend.v1.arcade') === 'planted');
const ar = () => page.evaluate(() => { const a = window.__arashi; return { mode: a.mode, pending: a.resumePending, by: a.pausedBy, stack: a.menus.stack.join(), row: a.menus.active && a.menus.active.row, message: a.menu.message }; });
const toRunning = async () => {
  for (let i = 0; i < 6 && (await state()).mode !== 'running'; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(60); }
  ok((await state()).mode === 'running', 'back in play');
};
// Lose the window and get it back: the pause menu counts down one second.
const countdown = async () => {
  await toRunning();
  await page.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
  const c = await ar();
  ok(c.mode === 'paused' && c.pending && c.by === 'focus' && c.stack === 'pause' && /Resuming in one second/.test(c.message), 'focus back: the auto-resume countdown is running (' + JSON.stringify(c) + ')');
};
// After the second (and more): still paused, the menu still up, and nothing resumes on the next return.
const stayed = async (what, stack = 'pause') => {
  await page.waitForTimeout(1400);
  let c = await ar();
  ok(c.mode === 'paused' && !c.pending && c.by === 'user' && c.stack === stack, what + ': the countdown stopped; still paused (' + JSON.stringify(c) + ')');
  if (stack === 'pause') ok(!/Resuming/.test(c.message || ''), what + ': the countdown note is gone (' + c.message + ')');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(1200);
  c = await ar();
  ok(c.mode === 'paused' && !c.pending && c.stack === stack, what + ': coming back to the window again does not resume it');
};
await countdown();
await page.waitForTimeout(1400);
ok((await state()).mode === 'running', 'auto-resume with no input: resumed after one second');
await countdown();
await page.keyboard.press('ArrowDown');
ok((await ar()).row === 'look', 'keyboard: Down moves during the countdown');
await stayed('keyboard (arrow)');
await countdown();
await page.keyboard.press('Escape');
ok((await ar()).message === 'Staying paused', 'Escape during the countdown: the pause menu says it stays paused');
await stayed('keyboard (Escape)');
await countdown();
// The mouse capture was released by the pause: a first move only arms hovering, the next one selects.
let arPt = await point('save');
await page.mouse.move(arPt.x + 30, arPt.y + 30); await page.mouse.move(arPt.x + 30, arPt.y); await page.mouse.move(arPt.x, arPt.y, { steps: 3 });
ok((await ar()).row === 'save', 'mouse: hovering selects Save game during the countdown');
await stayed('mouse hover');
await countdown();
arPt = await point('resume');
await page.mouse.move(arPt.x, arPt.y - 60); await page.mouse.move(arPt.x + 8, arPt.y - 64, { steps: 3 });
ok((await ar()).row === 'resume' && (await ar()).pending, 'mouse: moving off the rows changes nothing (still counting down)');
await page.mouse.wheel(0, 120); await page.waitForTimeout(100);
await stayed('mouse wheel');
await countdown();
await clickRow('suspend');
ok((await ar()).stack === 'pause,confirm', 'mouse: a click on Suspend run opens its confirmation (replace the stored run) during the countdown');
await stayed('mouse click (confirmation)', 'pause,confirm');
await page.keyboard.press('Escape');
ok((await ar()).stack === 'pause' && (await state()).mode === 'paused' && await plantKept(), 'Escape cancels the confirmation; still paused; nothing replaced');
await countdown();
for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
await page.keyboard.press('Enter');
ok((await ar()).stack === 'pause,confirm', 'keyboard: Up to Suspend run, Enter opens its confirmation during the countdown');
await stayed('keyboard (confirmation)', 'pause,confirm');
// A confirmation already open when the window is lost and comes back: no countdown at all.
await page.keyboard.press('Escape');
await page.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
ok(!(await ar()).pending, 'no countdown after a pause by hand');
await page.keyboard.press('Enter');
await page.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
ok((await ar()).stack === 'pause,confirm' && !(await ar()).pending, 'a confirmation up when the window comes back: no countdown');
await page.waitForTimeout(1400);
ok((await ar()).stack === 'pause,confirm' && (await state()).mode === 'paused', 'the confirmation stays up');
await page.keyboard.press('Escape');
// The gamepad: a D-pad press, then A on End game's confirmation.
await page.evaluate(() => window.__setPad([])); await page.waitForTimeout(200);
await countdown();
await padPress(13);
ok((await ar()).row === 'look', 'gamepad: D-pad down moves during the countdown');
await stayed('gamepad (D-pad)');
await countdown();
for (let i = 0; i < 3; i++) await padPress(12);
await padPress(0);
ok((await ar()).stack === 'pause,confirm', 'gamepad: up to Suspend run, A opens its confirmation during the countdown');
await stayed('gamepad (confirmation)', 'pause,confirm');
await padPress(1);
ok((await ar()).stack === 'pause' && await plantKept(), 'gamepad B cancels the confirmation; nothing replaced');
await page.evaluate(() => { window.__fakePad = null; }); await page.waitForTimeout(200);
// PMO (after 9cc03a0): Restart and End game ask first on a vector confirmation with Cancel selected;
// Escape, gamepad B, Enter on Cancel and a click on Cancel leave the run exactly as it was, still paused.
const runNow = () => page.evaluate(() => { const a = window.__arashi, g = a.game; return JSON.stringify({ id: a.run.id, steps: a.run.steps, ended: a.run.ended, score: g.hero.score, lives: g.hero.lives, level: g.level.lvNumber, frame: g.frameCounter, phase: g.phase, games: a.progress.stats.games, scores: a.records.scores, mode: a.mode }); });
await page.evaluate(() => { window.__arashi.game.hero.score = 4321; });
const run0 = await runNow();
const confirmUp = async (id, how) => {
  await gotoRow(id); await page.keyboard.press('Enter');
  const m = (await menus()).active;
  ok(m.name === 'confirm' && m.title === 'CONFIRM' && m.row === 'no' && m.rows.join() === 'no,yes' && (await menus()).stack.join() === 'pause,confirm' && (await state()).mode === 'paused',
    id + ': a vector confirmation with Cancel selected (' + how + ')');
  return m;
};
const cancelled = async (id, how) => {
  const c = await ar();
  ok(c.stack === 'pause' && c.mode === 'paused' && c.row === id && /Cancelled - nothing was changed/.test(c.message) && await runNow() === run0, id + ': ' + how + ' cancels; the run is unchanged and still paused');
};
let cm = await confirmUp('restart', 'keyboard');
ok(/^RESTART\? /i.test(cm.body.join(' ')) && (await menus()).active.rows.length === 2, 'Restart asks: ' + cm.body.join(' '));
await shot('47-confirm-restart');
await page.keyboard.press('Escape');
await cancelled('restart', 'Escape');
cm = await confirmUp('end', 'keyboard');
ok(/^END THIS GAME\? /i.test(cm.body.join(' ')), 'End game asks: ' + cm.body.join(' '));
await shot('47-confirm-end-game');
await page.keyboard.press('Escape');
await cancelled('end', 'Escape');
await confirmUp('end', 'keyboard'); await page.keyboard.press('Enter');
await cancelled('end', 'Enter on the default (Cancel)');
await confirmUp('restart', 'keyboard'); await page.keyboard.press('Enter');
await cancelled('restart', 'Enter on the default (Cancel)');
await confirmUp('restart', 'keyboard'); await clickRow('no');
await cancelled('restart', 'a click on Cancel');
await page.evaluate(() => window.__setPad([])); await page.waitForTimeout(200);
for (const id of ['restart', 'end']) {
  await gotoRow(id); await padPress(0);
  ok((await menus()).active.name === 'confirm' && (await menus()).active.row === 'no', id + ': gamepad A asks first, Cancel selected');
  await padPress(1);
  await cancelled(id, 'gamepad B');
}
await page.evaluate(() => { window.__fakePad = null; }); await page.waitForTimeout(200);
// The confirmations hold through an auto-resume countdown too (the Restart one, by keyboard).
await page.evaluate(() => { document.hasFocus = () => true; });
await countdown();
await gotoRow('restart'); await page.keyboard.press('Enter');
ok((await ar()).stack === 'pause,confirm', 'Restart\'s confirmation opened during the countdown');
await stayed('keyboard (Restart confirmation)', 'pause,confirm');
await page.keyboard.press('Escape');
ok((await ar()).stack === 'pause' && (await state()).mode === 'paused', 'cancelled; still paused');
await page.evaluate(() => { document.hasFocus = window.__hasFocus; localStorage.removeItem('arashi-redux.suspend.v1.arcade'); });
await chooseConfirmed('end'); await finishGameOver();
await openSet('accessibility');
await setValue('autofireA', 'OFF'); await setValue('autoResume', 'OFF');
// Progress: stored, used by the level select, reset with a confirmation (Settings > Game).
await page.evaluate(() => localStorage.setItem('arashi-redux.progress.v1', JSON.stringify({ ...window.__arashi.progress, arcadeHighest: 21 })));
await gotoPlain();
await clickStart();
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
ok(await page.evaluate(() => { const s = window.__arashi.screen; return s.stable[s.stable.length - 1].levelnumber === 20; }), 'saved progress (21 completed) offers Arcade starts to level 20, as the script allows');
await page.keyboard.press('KeyQ');
await waitShell((x) => x.kind === 'MainMenu', 'main menu');
await openSet('game');
ok((await active()).rows.join() === 'restart,fuse,progression,suspended,stats,resetProgress,back', 'Game: mode, Fuseball scores, progress, suspended runs, statistics, reset progress');
await shot('47-settings-game');
await choose('stats');
m = await active();
ok(m.title === 'STATISTICS' && /GAMES PLAYED - \d+ ARCADE, \d+ PRACTICE/.test(m.body.join(' ')) && /HIGHEST LEVEL COMPLETED 21/.test(m.body.join(' ')), 'Statistics: progress and games, read-only (' + m.body.join(' / ') + ')');
await shot('48-settings-statistics');
await page.keyboard.press('Escape');
await choose('resetProgress');
m = await active();
ok(m.name === 'confirm' && m.title === 'CONFIRM' && m.rows.join() === 'no,yes' && m.row === 'no' && /FORGET THE ARCADE PROGRESS/.test(m.body.join(' ')), 'reset asks first, in the menus\' lettering, Cancel chosen first');
await shot('49-confirm');
await page.keyboard.press('Enter');
ok(await page.evaluate(() => window.__arashi.progress.arcadeHighest === 21) && /Cancelled/.test((await active()).message) && (await active()).name === 'game', 'Cancel keeps it, and says so');
await choose('resetProgress'); await page.keyboard.press('Escape');
ok(await page.evaluate(() => window.__arashi.progress.arcadeHighest === 21) && (await active()).name === 'game', 'Escape cancels too');
await choose('resetProgress'); await choose('yes');
ok(await page.evaluate(() => window.__arashi.progress.arcadeHighest === null && JSON.parse(localStorage.getItem('arashi-redux.progress.v1')).arcadeHighest === null && window.__arashi.highestLastLevel === 9), 'reset: back to level 9, scores untouched');
ok((await active()).name === 'game' && /Arcade progress reset/.test((await active()).message), 'the confirmation closes; the result is said');
await choose('stats'); await choose('resetStats'); await clickRow('yes');
ok(await page.evaluate(() => window.__arashi.progress.stats.games.arcade === 0) && /Statistics reset/.test((await active()).message), 'Reset statistics, confirmed by mouse');

// ---- M4A reliability pass (PMO review of f3eb016): the five corrections, in a real browser. ----
const kd = (code, key, mods = {}) => page.evaluate(([c, k, m]) => { const e = new KeyboardEvent('keydown', { code: c, key: k, bubbles: true, cancelable: true, ...m }); document.body.dispatchEvent(e); return e.defaultPrevented; }, [code, key, mods]);
const ku = (code, key) => page.evaluate(([c, k]) => document.body.dispatchEvent(new KeyboardEvent('keyup', { code: c, key: k, bubbles: true })), [code, key]);
const md = (button, type = 'mousedown') => page.evaluate(([b, t]) => (t === 'mousedown' ? document.getElementById('screen') : window).dispatchEvent(new MouseEvent(t, { button: b, bubbles: true, cancelable: true })), [button, type]);
const pads = (list) => page.evaluate((l) => { window.__pads = l.map((p) => (p ? window.__mkPad(...p) : null)); }, list);
const clearLevel = () => page.evaluate(() => { const L = window.__arashi.game.level; L.flCount = 0; L.fuCount = 0; L.puCount = 0; for (const t of L.tk) t.count = 0; L.spProb = 0; L.totalCount = 0; });
await gotoPlain();
await page.evaluate(() => { localStorage.removeItem('arashi-redux.settings.v7'); localStorage.removeItem('arashi-redux.progress.v1'); });
await gotoPlain();
// 1. Browser shortcuts first: Ctrl / Cmd / Alt with bound keys do nothing in the game and are not blocked.
await openSet('controls', 'keys'); await gotoRow('key-fire'); await page.keyboard.press('Enter');
ok(await kd('KeyK', 'k', { ctrlKey: true }) === false && await kd('ControlLeft', 'Control', { ctrlKey: true }) === false &&
  !!(await menus()).capturing && await page.evaluate(() => window.__arashi.settings.keys.fire[0] === 'Space'), 'key capture: Ctrl+K and Ctrl itself go to the browser, nothing bound');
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
ok(await page.evaluate(() => window.__arashi.gamepad.id === 'Pad A') && (await state()).mode === 'running', 'two pads: the first is used');
await pads([null, [1, 'Pad B', [0], [0.9, 0]]]);
await page.waitForTimeout(200);
ok((await state()).mode === 'paused' && /gamepad changed \(now Pad B\)/.test((await menu()).message), 'pad A unplugged while B is held: pauses, says so');
await pads([null, [1, 'Pad B', [0, 9], [0.9, 0]]]); await page.waitForTimeout(150);
ok((await state()).mode === 'running', 'Start on B resumes');
rp = await page.evaluate(() => window.__arashi.game.hero.rawpos);
await page.waitForTimeout(400);
ok(await page.evaluate((x) => { const a = window.__arashi; return !a.input.pad.right && !a.input.pad.fire && a.game.hero.rawpos === x; }, rp), 'B\'s stick and fire, held since before, are ignored');
await pads([null, [1, 'Pad B']]); await page.waitForTimeout(150);
await pads([null, [1, 'Pad B', [], [0.9, 0]]]); await page.waitForTimeout(300);
ok(await page.evaluate((x) => window.__arashi.input.pad.right && window.__arashi.game.hero.rawpos !== x, rp), 'released and pushed again: B steers');
await pads([null, [1, 'Pad B']]); await page.waitForTimeout(100);
await page.keyboard.press('KeyP');
await page.evaluate(() => { window.__noFocus = true; });
await pads([null, [1, 'Pad B', [9]]]); await page.waitForTimeout(250);
ok((await state()).mode === 'paused', 'Start does nothing while the page has no focus');
await page.evaluate(() => { window.__noFocus = false; }); await page.waitForTimeout(250);
ok((await state()).mode === 'paused', 'focus back with Start still held: still paused');
await pads([null, [1, 'Pad B']]); await page.waitForTimeout(150);
await pads([null, [1, 'Pad B', [9]]]); await page.waitForTimeout(150);
await pads([null, [1, 'Pad B']]); await page.waitForTimeout(100);
ok((await state()).mode === 'running', 'released and pressed again: resumes');
await page.evaluate(() => { window.__pads = null; });
await page.waitForTimeout(150);
await endGame();
// 4. Fire on two mouse buttons; toggle autofire from the mouse.
await openSet('controls', 'mouse'); await setValue('button2', 'FIRE');
await toArcadeGame();
await md(0); await md(2); await md(0, 'mouseup');
await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__arashi.input.button && window.__arashi.game.shots.length > 0), 'fire on two buttons: one let go, the other still fires');
await md(2, 'mouseup');
ok(await page.evaluate(() => !window.__arashi.input.button), 'both let go: no fire');
await endGame();
await openSet('controls'); await setValue('autofire', 'TOGGLE');
await toArcadeGame();
await md(0); await md(0, 'mouseup'); await page.waitForTimeout(400);
ok(await page.evaluate(() => window.__arashi.input.autofireOn && window.__arashi.game.shots.length > 0), 'toggle autofire: a mouse fire press starts it');
await md(0); await page.waitForTimeout(1500);
ok(await page.evaluate(() => !window.__arashi.input.autofireOn && window.__arashi.game.shots.length === 0), 'another press stops it, even with the button still held');
await md(0, 'mouseup');
// 3. Gamepad on the name entry: Start finishes it (it does not pause).
await page.evaluate(() => { window.__arashi.game.hero.score = 46000; });
await page.keyboard.press('KeyP'); await chooseConfirmed('end');
await waitShell((x) => x.go === 'initials', 'name entry', 40000);
await page.waitForTimeout(500);
await pads([null, [1, 'Pad B']]); await page.waitForTimeout(200);
for (const b of [14, 0]) { await pads([null, [1, 'Pad B', [b]]]); await page.waitForTimeout(150); await pads([null, [1, 'Pad B']]); await page.waitForTimeout(150); }
await pads([null, [1, 'Pad B', [9]]]); await page.waitForTimeout(150); await pads([null, [1, 'Pad B']]);
await waitShell((x) => x.kind === 'MainMenu', 'main menu after the pad finished the name entry', 10000);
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
ok((await state()).mode === 'MainMenu', 'the pad going away does not pause the main menu');
await openSet('controls'); await setValue('autofire', 'OFF'); await choose('mouse'); await setValue('button2', 'SUPERZAPPER');
// 3. Level select: a remapped arrow moves the way it is bound.
await bindSlot('left', 0, 'ArrowRight');
ok(await page.evaluate(() => { const k = window.__arashi.settings.keys; return k.left[0] === 'ArrowRight' && k.right[0] === 'KeyD'; }), 'ArrowRight bound to counter-clockwise');
await clickStart();
await waitShell((x) => x.kind === 'LevelSelect', 'level select');
const j0 = await selIndex();
await page.keyboard.press('KeyD'); await page.waitForTimeout(150); await page.keyboard.press('KeyD'); await page.waitForTimeout(150);
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
ok(await selIndex() === j0 + 1, 'D, D, then ArrowRight (bound left): forward two, back one');
await page.keyboard.press('KeyQ');
await waitShell((x) => x.kind === 'MainMenu', 'Q: back to the main menu');
await openSet('controls'); await choose('restore');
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
await page.keyboard.press('Enter');
await waitShell((x) => x.phase === 'play', 'review play', 30000);
await clearLevel();
await waitShell((x) => x.level === 2, 'review next level', 40000);
await gotoPlain();
await setValue('mode', 'PRACTICE');
const pStart = (await toArcadeGame()).level;
await clearLevel();
await waitShell((x) => x.level === pStart + 1, 'practice next level', 40000);
ok(await page.evaluate((n) => JSON.parse(localStorage.getItem('arashi-redux.progress.v1')).arcadeHighest === n, startAt), 'a review start and a Practice game completing levels change nothing');
await gotoPlain();
await setValue('mode', 'ARCADE');

// ---- M4B: suspended runs (issue #18), through the vector menus. ----
const SK = (m) => 'arashi-redux.suspend.v1.' + m;
const stored = (m = 'arcade') => page.evaluate((k) => localStorage.getItem(k), SK(m));
const legacy = () => page.evaluate(() => ['arashi-redux.records.v1', 'arashi-redux.progress.v1'].map((k) => localStorage.getItem(k)).join('\n'));
const idle = () => page.waitForFunction(() => !window.__arashi.suspendBusy, null, { timeout: 30000 });
// Settings > Game > Suspended runs: what it lists.
const listText = async () => { await openSet('game', 'suspended'); return (await active()).body.join(' '); };
const mainMsg = () => page.evaluate(() => window.__arashi.mainMenu && window.__arashi.mainMenu.message);
await gotoPlain();
await page.evaluate(() => { localStorage.removeItem('arashi-redux.suspend.v1.arcade'); localStorage.removeItem('arashi-redux.suspend.v1.practice'); });
await gotoPlain();
ok((await listText()).startsWith('NONE ') && (await active()).rows.join() === 'back', 'no suspended run listed at first');
await shot('50-settings-suspended-none');
await openSet('accessibility'); await setValue('autofireA', 'ALWAYS');   // assisted
await toArcadeGame();
await page.keyboard.down('KeyD'); await page.keyboard.down('Space'); await page.waitForTimeout(600); await page.keyboard.up('KeyD'); await page.keyboard.up('Space');
await page.keyboard.press('KeyP');
ok((await menu()).rows.includes('suspend'), 'pause menu: Suspend run offered');
await shot('50b-pause-suspend');
const susp0 = await page.evaluate(() => { const a = window.__arashi; return { hash: a.stateHash(), id: a.run.id, steps: a.run.steps, games: a.progress.stats.games.arcade, frame: a.game.frameCounter, changes: a.replay.optionChanges.length }; });
const legacyBefore = await legacy();
await choose('suspend');
await waitShell((x) => x.kind === 'MainMenu', 'back to the main menu after suspending');
ok(/^Run suspended - Arcade, level \d+/.test(await mainMsg()), 'suspended: the main menu says so (' + await mainMsg() + ')');
ok(await page.evaluate(([k, b]) => { const r = JSON.parse(localStorage.getItem(k)); return r.format === 2 && /^[0-9a-f]{16}$/.test(r.sum) && r.id === b.id && r.stepCount === b.steps && r.run.assisted && r.check === b.hash; }, [SK('arcade'), susp0]), 'stored: this run, every step, assisted, with its state check');
ok(await legacy() === legacyBefore && await page.evaluate((n) => window.__arashi.progress.stats.games.arcade === n, susp0.games), 'scores, saved games and progress untouched; the game is not counted');
ok(await page.evaluate(() => window.__arashi.mainMenu.rows.join() === 'start,mode,resume,scores,settings'), 'the main menu offers Resume suspended run');
ok(/ARCADE, LEVEL \d+, SCORE \d+/.test(await listText()) && (await active()).rows.join() === 'resume-arcade,discard-arcade,back' && (await active()).row === 'resume-arcade', 'listed under Settings > Game > Suspended runs, with Resume (chosen first) and Discard');
await shot('51-settings-suspended-list');
await gotoPlain();
await page.waitForTimeout(600);
ok((await state()).mode === 'MainMenu' && await page.evaluate(() => window.__arashi.game === null) && await stored() !== null, 'reload: nothing resumes by itself');
await openSet('accessibility'); await setValue('autofireA', 'OFF');
await page.keyboard.press('Escape'); await choose('controls'); await choose('mouse'); await setValue('sensitivity', 'HIGH');   // a different setting than the run had
await page.evaluate(() => { window.__fakePad = null; window.__pads = null; });
await page.waitForTimeout(150);
await page.evaluate(() => window.__setPad([0]));                   // fire held on the pad (from before it connected) while restoring
await page.waitForTimeout(200);
await openSet('game', 'suspended');
await gotoRow('resume-arcade');
const clock0 = await page.evaluate(() => window.__arashi.audioClock), wall0 = Date.now();
await page.keyboard.press('Enter');
await idle();
const clockRan = await page.evaluate(() => window.__arashi.audioClock), wallRan = (Date.now() - wall0) / 1000;
await waitShell((x) => x.kind === 'paused', 'restored, paused');
ok(await page.evaluate((h) => window.__arashi.stateHash() === h, susp0.hash), 'restored exactly: the same game state');
ok(await stored() === null, 'taken out of storage: it can be resumed once');
ok(await page.evaluate((b) => { const a = window.__arashi; return a.run.id === b.id && a.run.steps === b.steps && a.run.assisted && a.run.resumed && !a.run.ended && a.replay.optionChanges.length === b.changes + 1 && a.game.options.sensitivity === 7; }, susp0), 'the same run: identity, steps, assisted flag; the sensitivity chosen since applies and is recorded');
ok(await page.evaluate(() => { const i = window.__arashi.input; return i.held.size === 0 && !i.autofireOn && !i.button && !i.pad.fire && !i.pad.left && !i.pad.right; }), 'nothing held or queued');
ok(clockRan - clock0 <= wallRan * 1.1 + 0.2, `no sound replayed while rebuilding (sound clock moved ${(clockRan - clock0).toFixed(2)} s in ${wallRan.toFixed(2)} s, only the main menu's own steps)`);
ok(await page.evaluate(() => /^Restored - Arcade/.test(window.__arashi.menu.message) && window.__arashi.menu.open && window.__arashi.menu.row === 'resume'), 'says so, in the pause menu with Resume selected');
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
ok(await page.evaluate(() => !window.__arashi.input.pad.fire), 'the pad fire held since before is ignored until released');
await page.evaluate(() => { window.__fakePad = null; });
await page.waitForTimeout(150);
if ((await state()).mode !== 'paused') await page.keyboard.press('KeyP');
await chooseConfirmed('end');
ok(await page.evaluate((n) => window.__arashi.progress.stats.games.arcade === n + 1, susp0.games), 'ending the resumed run counts it once');
await finishGameOver();
ok((await listText()).startsWith('NONE ') && await stored() === null, 'a finished run is never listed again');
await openSet('controls', 'mouse'); await setValue('sensitivity', 'MEDIUM');
// Replacing asks first; Cancel keeps everything; a refused write keeps the old run and the game.
await toArcadeGame();
// From the pause menu itself: up three rows from Resume is Suspend run.
await page.keyboard.press('KeyP');
for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
ok((await menu()).row === 'suspend', 'pause menu: Suspend run row');
await page.keyboard.press('Enter');
await waitShell((x) => x.kind === 'MainMenu', 'first run suspended');
const firstText = await stored();
await toArcadeGame();
await page.keyboard.press('KeyP');
await choose('suspend');
m = await active();
ok(m.name === 'confirm' && m.row === 'no' && /REPLACE THE SUSPENDED ARCADE RUN/.test(m.body.join(' ')), 'replacing another suspended run asks first (Cancel chosen first)');
await shot('53-confirm-replace');
await page.keyboard.press('Enter');
ok((await state()).mode === 'paused' && await stored() === firstText && /Cancelled/.test((await menu()).message), 'Cancel: still paused, the stored run unchanged');
await page.evaluate(() => { const real = Storage.prototype.setItem; window.__realSetItem = real; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('arashi-redux.suspend')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
await choose('suspend'); await choose('yes'); await idle();
ok(/could not be suspended - this browser refused/.test((await menu()).message) && (await state()).mode === 'paused' && await stored() === firstText, 'refused write: message, still paused, the old run kept');
await page.evaluate(() => { Storage.prototype.setItem = window.__realSetItem; });
const secondId = await page.evaluate(() => window.__arashi.run.id);
await choose('suspend'); await choose('yes');
await waitShell((x) => x.kind === 'MainMenu', 'replaced');
ok(await page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k)).id === id, [SK('arcade'), secondId]), 'Yes: replaced by this run');
// Two tabs press Resume together: one gets the run.
await gotoPlain();
// A second tab in the same profile (same storage): a window the page opens.
const [page2] = await Promise.all([page.waitForEvent('popup'), page.evaluate((u) => { window.open(u, '_blank'); }, plain)]);
await page2.waitForFunction(() => window.__arashi && window.__arashi.mainMenu && window.__arashi.mainMenu.rows.includes('resume'), null, { timeout: 30000 });
await passGate(page2);
const locks = await page.evaluate(() => !!(navigator.locks && navigator.locks.request));
for (const pg of [page, page2]) await pg.evaluate(() => { for (let i = 0; i < 2; i++) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown', key: 'ArrowDown', bubbles: true, cancelable: true })); });
ok((await page.evaluate(() => window.__arashi.mainMenu.row)) === 'resume' && (await page2.evaluate(() => window.__arashi.mainMenu.row)) === 'resume', 'both tabs on Resume suspended run');
const enter = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true }));
await Promise.all([page.evaluate(enter), page2.evaluate(enter)]);
for (const pg of [page, page2]) await pg.waitForFunction(() => !window.__arashi.suspendBusy, null, { timeout: 30000 });
const tabs = await Promise.all([page, page2].map((pg) => pg.evaluate(() => ({ mode: window.__arashi.mode, status: window.__arashi.mainMenu ? window.__arashi.mainMenu.message : '' }))));
ok(tabs.filter((t) => t.mode === 'paused').length === 1 && tabs.some((t) => /no suspended Arcade run|changed since it was shown/.test(t.status)), 'two tabs at once: exactly one resumes (' + (locks ? 'Web Locks' : 'no Web Locks: guarded removal') + '; ' + JSON.stringify(tabs) + ')');
await page2.close();
// Every slot change acts only on the record shown: a replacement made meanwhile is left alone.
const busyNow = () => page.evaluate(() => window.__arashi.suspendBusy && window.__arashi.menus.active.name === 'busy');
const holdLock = () => page.evaluate(() => { window.__hold = new Promise((r) => { window.__releaseLock = r; }); navigator.locks.request('arashi-redux.suspend', () => window.__hold); });
await gotoPlain();
await toArcadeGame(); await page.keyboard.press('KeyP'); await choose('suspend');
await waitShell((x) => x.kind === 'MainMenu', 'run A suspended');
const textA = await stored();
await toArcadeGame(); await page.keyboard.press('KeyP'); await choose('suspend'); await choose('yes');
await waitShell((x) => x.kind === 'MainMenu', 'run B replaced A');
const textB = await stored();
await openSet('game', 'suspended'); await gotoRow('resume-arcade');
// As another tab would (no event in this tab), then Enter at once, before the list is checked again.
await page.evaluate(([k, v]) => { localStorage.setItem(k, v); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true })); }, [SK('arcade'), textA]);
await idle();
ok(/changed since it was shown/.test((await active()).message) && await stored() === textA && (await state()).mode === 'MainMenu', 'Resume takes only the run it showed; the replacement is kept (' + (await active()).message + ')');
await toMain(); await openSet('game', 'suspended'); await gotoRow('discard-arcade');
await page.evaluate(([k, v]) => { localStorage.setItem(k, v); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true })); }, [SK('arcade'), textB]);
await choose('yes'); await idle();
ok(/changed since it was shown; nothing was discarded/.test((await active()).message) && await stored() === textB, 'Discard removes only the run it showed');
await choose('discard-arcade'); await choose('no');
ok(await stored() === textB && /Cancelled/.test((await active()).message), 'Cancel on Discard: nothing changed');
// PMO finding 3: another tab storing, replacing or removing a suspended run updates the main menu's row.
await gotoPlain();
const mmRows = () => page.evaluate(() => window.__arashi.mainMenu.rows.join());
ok(await mmRows() === 'start,mode,resume,scores,settings', 'a stored run is offered on the main menu (every row present)');
await page.waitForFunction(() => window.__arashi.screen.swept, null, { timeout: 30000 });
await shot('70-main-menu-all-rows');
const [tab2] = await Promise.all([page.waitForEvent('popup'), page.evaluate((u) => { window.open(u, '_blank'); }, plain)]);
await tab2.waitForFunction(() => !!window.__arashi);
await passGate(tab2);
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
await page.bringToFront();
await gotoRow('resume');
await page.keyboard.press('Enter');
await waitShell((x) => x.kind === 'paused', 'resumed from the main menu', 30000);
ok(await page.evaluate((id) => window.__arashi.run.id === id && window.__arashi.menu.open, JSON.parse(textB).id) && await stored() === null, 'replaced in another tab: the row resumes the replacement (the exact record, under the lock), then it is gone');
await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), textB]);   // as before, for the checks below
await gotoPlain();
// While a restore waits for the lock (another tab holding it), a status screen is up and nothing changes.
if (locks) {
  await holdLock();
  const set0 = await page.evaluate(() => ({ vol: window.__arashi.settings.masterVolume }));
  await gotoRow('resume');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  ok(await busyNow() && /RESTORING THE RUN/.test((await active()).body.join(' ')), 'waiting: a PLEASE WAIT status screen in the menus\' lettering');
  await shot('54-busy');
  for (const k of ['Equal', 'Escape', 'ArrowDown', 'Enter', 'KeyR']) await page.keyboard.press(k);
  await page.mouse.click(cx, cy);
  ok(await page.evaluate((s0) => { const a = window.__arashi; return a.settings.masterVolume === s0.vol && a.suspendBusy && a.menus.active.name === 'busy' && a.settings.renderer === 'classic'; }, set0), 'keys, clicks and the toggle do nothing while busy');
  await page.evaluate(() => window.__releaseLock());
  await idle();
  await waitShell((x) => x.kind === 'paused', 'restored after the lock was released');
  ok(await stored() === null && (await menus()).stack.join() === 'pause', 'released: the run shown is restored; the status screen is gone');
  // Suspending while the lock is held elsewhere, then refused: the paused run is exactly as it was.
  const run0 = await page.evaluate(() => { const a = window.__arashi; return { hash: a.stateHash(), changes: a.replay.optionChanges.length, sens: a.game.options.sensitivity, steps: a.run.steps, vol: a.settings.masterVolume }; });
  await holdLock();
  await choose('suspend');
  await page.waitForTimeout(250);
  ok(await busyNow() && /CHECKING THE RUN/.test((await active()).body.join(' ')), 'suspend waiting for the lock: the status screen, everything frozen');
  for (const k of ['Equal', 'Escape', 'ArrowDown', 'Enter']) await page.keyboard.press(k);
  await page.evaluate(() => { const real = Storage.prototype.setItem; window.__realSetItem = real; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('arashi-redux.suspend')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
  await page.evaluate(() => window.__releaseLock());
  await idle();
  ok(await page.evaluate((r) => { const a = window.__arashi; return a.mode === 'paused' && a.stateHash() === r.hash && a.replay.optionChanges.length === r.changes && a.game.options.sensitivity === r.sens && a.run.steps === r.steps && a.settings.masterVolume === r.vol; }, run0)
    && /refused to store it/.test((await menu()).message) && (await menu()).row === 'suspend' && (await menus()).stack.join() === 'pause', 'refused after the wait: the paused run unchanged, back on Suspend run');
  await page.evaluate(() => { Storage.prototype.setItem = window.__realSetItem; });
}
// A write that goes through but cannot be read back: not claimed as stored or as unchanged; the live run
// closes, so one run can never be playable twice.
await page.evaluate(() => { const g = Storage.prototype.getItem, st = Storage.prototype.setItem; window.__realGetItem = g; window.__realSetItem2 = st; let armed = false;
  Storage.prototype.setItem = function (k, v) { const r = st.call(this, k, v); if (String(k).startsWith('arashi-redux.suspend')) armed = true; return r; };
  Storage.prototype.getItem = function (k) { if (armed && String(k).startsWith('arashi-redux.suspend')) throw new DOMException('read failed', 'UnknownError'); return g.call(this, k); }; });
if ((await state()).mode !== 'paused') { await toArcadeGame(); await page.keyboard.press('KeyP'); }
await choose('suspend');
if ((await active()).name === 'confirm') await choose('yes');
await idle();
const unconfirmed = await page.evaluate(() => ({ mode: window.__arashi.mode, game: window.__arashi.game === null, msg: window.__arashi.mainMenu && window.__arashi.mainMenu.message }));
await page.evaluate(() => { Storage.prototype.getItem = window.__realGetItem; Storage.prototype.setItem = window.__realSetItem2; });
ok(unconfirmed.mode === 'MainMenu' && unconfirmed.game && /Suspend not confirmed by this browser, so the run was closed/.test(unconfirmed.msg), 'unconfirmed write: says so honestly and closes the live run (' + JSON.stringify(unconfirmed) + ')');
// Records that cannot be resumed are reported and kept until discarded.
await gotoPlain();
await toArcadeGame();
await page.keyboard.press('KeyP'); await choose('suspend');
if ((await active()) && (await active()).name === 'confirm') await choose('yes');
await waitShell((x) => x.kind === 'MainMenu', 'suspended for the damage checks');
const validText = await stored();
await page.evaluate(([k, t]) => { const r = JSON.parse(t); r.start.seed += 1; localStorage.setItem(k, JSON.stringify(r)); }, [SK('arcade'), validText]);
await gotoPlain();
ok(!(await mmRows()).includes('resume'), 'a damaged run is not offered on the main menu');
ok(/checksum does not match/i.test(await listText()), 'a changed record without a matching checksum: reported');
await choose('resume-arcade');
ok(/checksum does not match/i.test((await active()).message) && (await state()).mode === 'MainMenu', '…and cannot be resumed (the row says why)');
await page.evaluate(([k, t]) => { const r = JSON.parse(t); r.start.seed += 1; localStorage.setItem(k, JSON.stringify(window.__arashi.sealSuspendRecord(r))); }, [SK('arcade'), validText]);
await gotoPlain();
const damaged = await stored();
await openSet('game', 'suspended'); await choose('resume-arcade'); await idle();
ok(/could not be restored exactly/.test((await active()).message) && await stored() === damaged && (await state()).mode === 'MainMenu', 'a record that does not rebuild exactly: refused, kept');
for (const [label, make, re] of [
  ['another version', (t) => { const r = JSON.parse(t); r.format = 99; return JSON.stringify(r); }, /another version/i],
  ['the wrong mode', (t) => { const r = JSON.parse(t); r.mode = 'practice'; return JSON.stringify(r); }, /wrong mode/i],
  ['unreadable text', () => '{"format":1,', /unreadable/i],
]) {
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), make(validText)]);
  await gotoPlain();
  const listed = await listText();
  await choose('resume-arcade');
  ok(re.test(listed) && re.test((await active()).message) && (await state()).mode === 'MainMenu' && await stored() === make(validText), `${label}: reported, cannot be resumed, kept`);
}
await choose('discard-arcade');
ok(/DISCARD THE SUSPENDED ARCADE RUN/.test((await active()).body.join(' ')), 'Discard asks first');
await choose('yes'); await idle();
ok(await stored() === null && (await active()).body[0] === 'NONE' && /discarded/.test((await active()).message), 'discarded');
// Review starts neither resume nor suspend.
await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SK('arcade'), validText]);
await page.goto(url);
ok((await active()).rows.join() === 'start', 'review start: no way to the suspended runs (only Start)');
await page.keyboard.press('Enter');
await waitShell((x) => x.phase === 'play', 'review play', 30000);
await page.keyboard.press('KeyP');
await choose('suspend');
ok(/Review starts are never recorded/.test((await menu()).message) && (await state()).mode === 'paused', 'review start: Suspend run not available, with the reason');
ok(await stored() === validText, 'the stored run untouched by the review start');
// Practice has its own slot; resuming it switches the mode.
await gotoPlain();
await setValue('mode', 'PRACTICE');
await toArcadeGame();
await page.keyboard.press('KeyP'); await choose('suspend');
await waitShell((x) => x.kind === 'MainMenu', 'Practice suspended');
ok(await stored('practice') !== null && await stored() === validText, 'Practice suspended in its own slot; the Arcade one unchanged');
await setValue('mode', 'ARCADE');
ok((await mmRows()).includes('resume') && await page.evaluate((id) => window.__arashi.mainMenu.resumeId === id, JSON.parse(validText).id), 'Arcade: the main menu offers the Arcade run');
await openSet('game', 'suspended');
ok((await active()).rows.join() === 'resume-arcade,discard-arcade,resume-practice,discard-practice,back', 'both runs listed');
await choose('resume-practice'); await idle();
await waitShell((x) => x.kind === 'paused', 'Practice restored');
ok(await page.evaluate(() => window.__arashi.game.restart === 1 && window.__arashi.settings.restart === 1), 'resuming the Practice run switches to Practice');
await chooseConfirmed('end'); await finishGameOver();
await setValue('mode', 'ARCADE');
// Narrow screens: the playfield and its menus fit.
await page.setViewportSize({ width: 390, height: 844 });
await gotoPlain();
await openSet('game', 'suspended');
ok(await page.evaluate(() => { const c = document.getElementById('screen').getBoundingClientRect(); return c.right <= innerWidth + 1 && c.left >= -1 && c.width > 300; }) && await point('back'), 'narrow screen (390 px): the playfield and its menus fit');
await shot('55-narrow-suspended-list');
await page.setViewportSize({ width: 1100, height: 860 });
await page.evaluate(() => localStorage.removeItem('arashi-redux.suspend.v1.arcade'));

// ---- M5 / M6B: the page around the canvas, Escape on the main menu, storage notices. ----
await page.bringToFront();
await gotoPlain();
await page.focus('#screen');
await page.keyboard.press(TAB);
ok(await page.evaluate(() => document.activeElement && document.activeElement.id === 'credits-open'), 'Tab from the playfield reaches Credits and licences');
await page.keyboard.press('Enter');
ok(await page.evaluate(() => document.getElementById('credits').open && /Juri Munkki/.test(document.getElementById('credits').textContent)), 'Credits and licences: a plain window with the notices');
await shot('56-credits');
const row0 = await page.evaluate(() => window.__arashi.mainMenu.row);
await page.keyboard.press('ArrowDown');
ok(await page.evaluate((r) => window.__arashi.mainMenu.row === r, row0), 'keys in the credits window do not reach the menu behind it');
await page.keyboard.press('Escape');
ok(await page.evaluate(() => !document.getElementById('credits').open), 'Escape closes it');
await page.waitForTimeout(100);
ok(await page.evaluate(() => document.activeElement === document.getElementById('screen')), 'the playfield has the focus again');
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
ok((await state()).mode === 'MainMenu' && (await menus()).stack.length === 0, 'Escape on the main menu does nothing (nothing to pause)');
await page.keyboard.press('ArrowUp');                              // up from Start game wraps to Settings
await page.keyboard.press('Enter');
ok((await menus()).stack.join() === 'settings', 'Settings from the main menu');
await page.keyboard.press('Escape');
ok((await menus()).stack.length === 0 && (await state()).mode === 'MainMenu', 'Escape: back on the main menu');
// Storage notices: settings that could not be stored, unreadable stored data, and a browser that keeps
// nothing are said on the menus, not lost silently.
await gotoPlain();
ok(!(await mainMsg()), 'no storage notice when storage works');
await page.evaluate(() => { window.__realSet5 = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('arashi-redux.settings')) throw new DOMException('full', 'QuotaExceededError'); return window.__realSet5.call(this, k, v); }; });
await openSet('accessibility');
await setValue('reduceFlashing', 'NO FLASHES');
ok(/Settings could not be stored in this browser/.test((await active()).message), 'a settings change that cannot be stored: said at once (' + (await active()).message + ')');
await page.keyboard.press('Escape');
ok(/SETTINGS COULD NOT BE STORED/.test((await active()).body.join(' ')), 'and under Settings');
await shot('60-storage-notice');
await page.evaluate(() => { Storage.prototype.setItem = window.__realSet5; });
await choose('accessibility');
await setValue('reduceFlashing', 'AUTO');
await page.keyboard.press('Escape');
ok((await active()).body.length === 0 && await page.evaluate(() => JSON.parse(localStorage.getItem('arashi-redux.settings.v7')).reduceFlashing === 'auto'), 'stored again: the notice goes');
const settingsBefore = await page.evaluate(() => localStorage.getItem('arashi-redux.settings.v7'));
await page.evaluate(() => localStorage.setItem('arashi-redux.progress.v1', '{not json'));
await gotoPlain();
ok(/Stored data could not be read/.test(await mainMsg()) && await page.evaluate(() => localStorage.getItem('arashi-redux.progress.v1.corrupt') === '{not json'), 'unreadable progress: said on the main menu, defaults used, text kept aside');
await openSet();
ok(/DEFAULTS ARE USED FOR - PROGRESS/.test((await active()).body.join(' ')), 'and in full under Settings (' + (await active()).body.join(' ') + ')');
await page.evaluate((t) => { localStorage.removeItem('arashi-redux.progress.v1'); localStorage.removeItem('arashi-redux.progress.v1.corrupt'); localStorage.setItem('arashi-redux.settings.v7', t); }, settingsBefore);
await gotoPlain();
ok(!(await mainMsg()), 'readable again: no notice');
{
  const ctx2 = await browser.newContext({ viewport: { width: 1100, height: 860 } });
  await ctx2.addInitScript(muteScript);
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => problems.push('pageerror (no storage): ' + e.message));
  await p2.addInitScript(() => { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } }); });
  await p2.goto(plain);
  await p2.waitForFunction(() => window.__arashi && window.__arashi.mode === 'MainMenu');
  await passGate(p2);
  const n = await p2.evaluate(() => window.__arashi.mainMenu.message);
  ok(/not keeping data for this page/.test(n), 'storage blocked: the main menu says nothing will be kept');
  await p2.keyboard.press('Enter');                                  // START GAME: the level select
  await p2.waitForFunction(() => window.__arashi.mode === 'LevelSelect');
  await p2.evaluate(() => window.__arashi.pause('check', 'user'));
  ok(await p2.evaluate(() => window.__arashi.mode === 'paused' && window.__arashi.menu.rows.join() === 'resume,main'), 'storage blocked: the page still runs (main menu, level select, pause)');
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
console.log(`${engine} ${version}: ${checks} checks passed; mouse steering ${mouseSteering}; Web Locks ${locks ? 'available' : 'not available'}; auto-resume ${autoResumed ? 'resumed' : 'not exercised (page without focus headless)'}; navigation retries ${navRetries}; audio clock ${audioClockRuns ? 'running' : 'not running'}; pointer capture ${capture ? 'granted' : 'not granted in this automation run (drag mode exercised)'}; console problems: ${problems.length ? problems.join(' | ') : 'none'}`);
if (problems.length) process.exit(1);
