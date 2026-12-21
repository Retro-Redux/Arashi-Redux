// SPDX-License-Identifier: GPL-2.0-only
// M6B evidence from the built game page (dist/index.html), in headless Google Chrome. The page's own
// shell, game and display are used: the shell is paused (so its loop takes no steps) and this script
// steps the real game through the display's own watcher, one game step per frame, with a fixed seed
// and a scripted pilot. Every renderer therefore sees exactly the same game, frame for frame, and the
// Classic / Spectral / Glass / Rails pictures of a moment are the same moment.
// Needs Playwright (not a project dependency) and ffmpeg on the PATH for the recordings.
//   stills <dir>     Classic / A / B / C pictures of each moment (play, ship lost, fly-through, stars,
//                    arrival, main menu, demo, level select, game over) and a contact sheet
//   motion <dir>     MP4: each appearance (20 s around the level-1 fly-through), a 2x2 comparison, and
//                    a live-switching reel (R every 2.5 s)
//   settings <dir>   the vector menus (owner direction 2026-12-20: no HTML options window): the main menu
//                    (REDUX beginning during the ARASHI sweep, and every row), Settings and each of its
//                    menus and sub-pages (a key change waiting for its key, confirmations), the review
//                    notice, the pause menu over Classic gameplay and in each appearance, and the short
//                    pause of the level select; written to <dir>/menus/
// Usage: NODE_PATH="$(npm root -g)" node tools/m6b-capture.mjs <mode> <dir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { muteLaunch, muteScript } from '../tests/mute.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [mode, out] = process.argv.slice(2);
if (!['stills', 'motion', 'settings'].includes(mode) || !out) { console.error('usage: m6b-capture.mjs stills|motion|settings <dir>'); process.exit(2); }
mkdirSync(out, { recursive: true });
const page0 = 'file://' + fileURLToPath(new URL('../dist/index.html', import.meta.url)).split('/').map(encodeURIComponent).join('/');
export const LOOKS = [['classic', 'Classic'], ['A', 'Spectral'], ['B', 'Glass'], ['C', 'Rails']];
const SEED = 12345, W = 800, H = 600;

const browser = await chromium.launch(muteLaunch('chrome', { channel: 'chrome' }));
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await ctx.addInitScript(muteScript);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

// In-page helpers: a deterministic driver over the real shell objects.
async function install() {
  await page.evaluate(({ W, H }) => {
    const a = window.__arashi;
    const off = document.createElement('canvas'); off.width = W; off.height = H;
    const input = (o = {}) => ({ mx: 0, my: 0, wheel: 0, left: false, right: false, fire: false, button: false, buttonDown: false, zap: false, ...o });
    // The smoke test's pilot: turn towards the nearest active Flipper, fire two steps in three.
    function pilot(g, t, fire = true) {
      let best = null; for (const f of g.flippers) if (f.state === 2 && (!best || f.levelF < best.levelF)) best = f;
      let d = 0;
      if (best && g.phase === 'play') { const n = g.grid.numsegs; d = best.lane - g.hero.lane; if (d > n / 2) d -= n; if (d < -n / 2) d += n; }
      return input({ right: d > 0, left: d < 0, fire: fire && t % 3 !== 1 });
    }
    window.__cap = {
      off, input, pilot,
      step(i) { const s = a.screen; return a.display.track(s, () => s.step(i)); },
      // Draw the current screen as one renderer (classic, A, B, C) into the offscreen canvas.
      // menus false: the game frame alone (the capture pauses the game, which opens the pause menu).
      draw(look, menus = false) { a.drawTo(off, look, menus); return off.toDataURL('image/png'); },
      // Every look of the same instant, in one call (a live screen cannot move between them).
      drawAll(looks, menus = true) { return looks.map((l) => this.draw(l, menus)); },
    };
  }, { W, H });
}
const savePng = (file, dataUrl) => writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
const state = () => page.evaluate(() => { const a = window.__arashi, g = a.game, s = a.screen; return { kind: s && s.constructor.name, mode: a.mode, demo: !!(s && s.demo), phase: g && g.phase, lives: g && g.hero.lives, level: g && g.level.lvNumber, heroState: g && g.hero.state, frame: g && g.frameCounter, stars: !!(a.display.studyTrace && a.display.studyTrace.starfields.length), fields: !!(a.display.studyTrace && a.display.studyTrace.fields.length) }; });

// A review start (level 1, fixed seed), paused at once: the shell will not step it.
async function reviewGame(level = 1) {
  await page.goto(`${page0}?level=${level}&seed=${SEED}`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${page0}?level=${level}&seed=${SEED}`);
  await page.keyboard.press('Enter');                             // START on the review notice
  await page.waitForFunction(() => window.__arashi.game);
  await page.evaluate(() => window.__arashi.pause('Evidence capture.', 'user'));
  await install();
}

// The game's moments, found by running the pilot: first kill, a lost ship, the fly-through, stars, arrival.
async function gameMoments(dir) {
  await reviewGame(1);
  const moments = [];
  const want = { play: false, death: false, fly: false, stars: false, arrival: false };
  let lives = null, flyAt = null, starsAt = null;
  for (let t = 0; t < 4000 && Object.values(want).some((v) => !v); t++) {
    // After the first fly-through the pilot holds fire back for a while so the next level costs a ship.
    const holdFire = flyAt !== null && t > flyAt + 200 && !want.death;
    await page.evaluate(([t, f]) => { const c = window.__cap, g = window.__arashi.game; c.step(c.pilot(g, t, f)); }, [t, !holdFire]);
    const s = await state();
    let name = null;
    if (!want.play && s.phase === 'play' && t > 160) { want.play = true; name = 'play'; }
    // The ship breaking up: HeroCracking (3), HeroDisintegrating (4) or, after a Flipper drags it down,
    // HeroPostMortem (5) (game.mjs hero states).
    else if (!want.death && s.phase === 'play' && (s.heroState === 3 || s.heroState === 4 || s.heroState === 5)) { want.death = true; name = 'ship-lost'; }
    else if (!want.fly && s.phase === 'fly' && s.fields) { if (flyAt === null) flyAt = t; if (t >= flyAt + 6) { want.fly = true; name = 'fly-through'; } }
    else if (!want.stars && want.fly && s.stars && s.phase !== 'fly') { starsAt ??= t; if (t >= starsAt + 24) { want.stars = true; name = 'stars'; } }
    else if (!want.arrival && want.stars && s.phase === 'intro' && s.fields) { want.arrival = true; name = 'arrival'; }
    lives = s.lives;
    if (s.phase === 'over') break;
    if (name) {
      // The ship-lost picture: a few steps into the break-up, when the debris is out.
      if (name === 'ship-lost') for (let k = 0; k < 3; k++) await page.evaluate((k) => { const c = window.__cap; c.step(c.input()); }, k);
      moments.push(name);
      for (const [look] of LOOKS) savePng(`${dir}/${name}-${look}.png`, await page.evaluate((l) => window.__cap.draw(l), look));
      console.log('moment', name, 'at step', t, JSON.stringify(s));
    }
  }
  return moments;
}

// The screens around the game: the title (logo and mark), a demo, the level select and game over.
async function shellMoments(dir) {
  const moments = [];
  const all = async (name) => { moments.push(name); const urls = await page.evaluate((l) => window.__cap.drawAll(l), LOOKS.map(([k]) => k)); LOOKS.forEach(([look], i) => savePng(`${dir}/${name}-${look}.png`, urls[i])); };
  // The main menu runs live (it never pauses): each moment is taken as all four looks in one call.
  await page.goto(page0);
  await page.evaluate(() => localStorage.clear());
  await page.goto(page0);
  await page.waitForFunction(() => window.__arashi.mode === 'MainMenu');
  if (await page.evaluate(() => !!window.__arashi.gate)) { await page.keyboard.press('Space'); await page.waitForFunction(() => !window.__arashi.gate); }   // M6C start prompt
  // A real suspended run first, so the main menu shows every row (Resume suspended run included).
  await page.keyboard.press('Enter');                             // START GAME
  await page.waitForFunction(() => window.__arashi.mode === 'LevelSelect');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__arashi.game && window.__arashi.game.phase === 'play', null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');   // Resume -> End game -> Restart -> Suspend run
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !window.__arashi.suspendBusy && window.__arashi.mode === 'MainMenu' && !!localStorage.getItem('arashi-redux.suspend.v1.arcade') && window.__arashi.mainMenu.rows.includes('resume'), null, { timeout: 30000 });
  await install();
  await page.waitForFunction(() => window.__arashi.screen.swept && window.__arashi.brand.lines.length > 40, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  await all('main-menu');
  await page.screenshot({ path: `${dir}/main-menu-all-rows.png` });
  // High Scores: up from Start game is Settings, then High Scores.
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__arashi.mainMenu.view === 'scores');
  await page.waitForTimeout(200);
  await all('high-scores');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('End');
  await page.waitForTimeout(200);
  await all('high-scores-practice-end');
  await page.screenshot({ path: `${dir}/high-scores-page.png` });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__arashi.mainMenu.view === 'menu');
  await page.waitForFunction(() => window.__arashi.mainMenu && window.__arashi.mainMenu.demo, null, { timeout: 30000 });
  await page.waitForTimeout(6000);
  await all('demo');
  await page.keyboard.press('KeyZ');                              // any key ends the demo
  // Level select and game over through the shell itself (real time), then paused for the pictures.
  await page.waitForFunction(() => window.__arashi.mainMenu && !window.__arashi.mainMenu.demo);
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');   // High Scores -> Settings -> Start game
  await page.waitForFunction(() => window.__arashi.mainMenu.row === 'start');
  await page.keyboard.press('Enter');                             // START GAME
  await page.waitForFunction(() => window.__arashi.screen.constructor.name === 'LevelSelect', null, { timeout: 30000 });
  await page.waitForTimeout(900);
  await page.evaluate(() => window.__arashi.pause('Evidence capture.', 'user'));
  moments.push('level-select');
  for (const [look] of LOOKS) savePng(`${dir}/level-select-${look}.png`, await page.evaluate((l) => window.__cap.draw(l, false), look));
  await page.keyboard.press('Enter');                             // RESUME on the short pause menu
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__arashi.game);
  await page.evaluate(() => { window.__arashi.game.hero.score = 52000; window.__arashi.pause('Evidence capture.', 'user'); });
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter');   // the pause menu's END GAME
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); // its confirmation: YES, END GAME
  await page.waitForFunction(() => window.__arashi.screen.constructor.name === 'GameOver' && window.__arashi.screen.stage === 'initials', null, { timeout: 40000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__arashi.pause('Evidence capture.', 'user'));
  moments.push('game-over');
  for (const [look] of LOOKS) savePng(`${dir}/game-over-${look}.png`, await page.evaluate((l) => window.__cap.draw(l, false), look));
  return moments;
}

// A contact sheet: one row per moment, Classic and the three appearances across.
async function sheet(dir, moments, file) {
  const cell = 320, gap = 6, label = 22;
  const imgs = {};
  for (const m of moments) for (const [look] of LOOKS) imgs[`${m}-${look}`] = 'data:image/png;base64,' + require('node:fs').readFileSync(`${dir}/${m}-${look}.png`).toString('base64');
  const url = await page.evaluate(async ({ moments, imgs, looks, cell, gap, label }) => {
    const c = document.createElement('canvas'), h = cell * 0.75;
    c.width = 150 + looks.length * (cell + gap); c.height = label + moments.length * (h + gap);
    const g = c.getContext('2d'); g.fillStyle = '#0b0d12'; g.fillRect(0, 0, c.width, c.height);
    g.font = '15px Menlo, monospace'; g.fillStyle = '#e6e8ee';
    looks.forEach(([, name], i) => g.fillText(name, 150 + i * (cell + gap) + 6, 16));
    for (let r = 0; r < moments.length; r++) {
      g.fillStyle = '#9aa3b5'; g.fillText(moments[r], 8, label + r * (h + gap) + h / 2);
      for (let i = 0; i < looks.length; i++) {
        const im = new Image(); im.src = imgs[`${moments[r]}-${looks[i][0]}`]; await im.decode();
        g.drawImage(im, 150 + i * (cell + gap), label + r * (h + gap), cell, h);
      }
    }
    return c.toDataURL('image/png');
  }, { moments, imgs, looks: LOOKS, cell, gap, label });
  savePng(file, url);
}

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw Error('ffmpeg failed: ' + args.join(' '));
}

// Frame-synchronous recordings around the first fly-through: the same steps drawn by each renderer.
async function motion(dir) {
  // A dry run finds the first fly-through, then the recording covers 260 steps before it and 140 after.
  await reviewGame(1);
  let flyAt = null;
  for (let t = 0; t < 4000 && flyAt === null; t++) {
    await page.evaluate((t) => { const c = window.__cap; c.step(c.pilot(window.__arashi.game, t)); }, t);
    if ((await state()).phase === 'fly') flyAt = t;
  }
  if (flyAt === null) throw Error('no fly-through');
  const from = Math.max(0, flyAt - 260), to = flyAt + 140;
  await reviewGame(1);
  const frames = `${dir}/.frames`;
  rmSync(frames, { recursive: true, force: true });
  for (const [look] of LOOKS) mkdirSync(`${frames}/${look}`, { recursive: true });
  mkdirSync(`${frames}/switch`, { recursive: true });
  const switchOrder = ['classic', 'A', 'B', 'C'];
  for (let t = 0; t < to; t++) {
    await page.evaluate((t) => { const c = window.__cap; c.step(c.pilot(window.__arashi.game, t)); }, t);
    if (t < from) continue;
    const n = String(t - from).padStart(4, '0');
    for (const [look] of LOOKS) savePng(`${frames}/${look}/${n}.png`, await page.evaluate((l) => window.__cap.draw(l), look));
    // The switching reel: the renderer changes every 50 steps (2.5 s), as R would change it.
    const shown = switchOrder[Math.floor((t - from) / 50) % switchOrder.length];
    savePng(`${frames}/switch/${n}.png`, await page.evaluate((l) => window.__cap.draw(l), shown));
  }
  const rate = '20.05';                               // the game's step rate: one drawing per step
  for (const [look, name] of LOOKS) ffmpeg(['-framerate', rate, '-i', `${frames}/${look}/%04d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'slow', `${dir}/m6b-${look}-${name.toLowerCase()}.mp4`]);
  ffmpeg(['-framerate', rate, '-i', `${frames}/classic/%04d.png`, '-framerate', rate, '-i', `${frames}/A/%04d.png`, '-framerate', rate, '-i', `${frames}/B/%04d.png`, '-framerate', rate, '-i', `${frames}/C/%04d.png`,
    '-filter_complex', '[0][1]hstack[t];[2][3]hstack[b];[t][b]vstack,scale=1200:900', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '25', '-preset', 'slow', `${dir}/m6b-compare-2x2.mp4`]);
  ffmpeg(['-framerate', rate, '-i', `${frames}/switch/%04d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'slow', `${dir}/m6b-live-switch.mp4`]);
  rmSync(frames, { recursive: true, force: true });
  console.log('recorded steps', from, 'to', to, '(fly-through at', flyAt + ')');
}

// The vector menus, as the player sees them (the playfield only). Every step is a key press; the menu up is
// checked before each picture.
async function settingsShots(dir) {
  const d = `${dir}/menus`;
  mkdirSync(d, { recursive: true });
  const shot = async (name, menuName = null) => {
    if (menuName) await page.waitForFunction((n) => { const m = window.__arashi.menus.active; return m && m.name === n; }, menuName, { timeout: 10000 });
    await page.waitForTimeout(120);
    await page.locator('#screen').screenshot({ path: `${d}/${name}.png` });
  };
  const active = () => page.evaluate(() => { const m = window.__arashi.menus.active; return m && { name: m.name, row: m.row }; });
  const goTo = async (id) => { for (let i = 0; i < 24; i++) { const a = await active(); if (a && a.row === id) return; await page.keyboard.press('ArrowDown'); } throw Error('no row ' + id); };
  const open = async (id, name, file = name) => { await goTo(id); await page.keyboard.press('Enter'); await shot(file, name); };
  await page.goto(page0);
  await page.evaluate(() => localStorage.clear());
  await page.goto(page0);
  await page.waitForFunction(() => !!window.__arashi);
  if (await page.evaluate(() => !!window.__arashi.gate)) { await page.keyboard.press('Space'); await page.waitForFunction(() => !window.__arashi.gate); }   // M6C start prompt
  // REDUX begins half a second after ARASHI has finished sweeping in (owner ruling 2026-12-21).
  await page.waitForFunction(() => { const m = window.__arashi.mainMenu; return m && m.redux && m.sinceSwept >= 14; }, null, { timeout: 30000, polling: 10 });
  await page.locator('#screen').screenshot({ path: `${d}/main-menu-redux-begins.png` });
  console.log('REDUX begins:', JSON.stringify(await page.evaluate(() => ({ sinceSwept: window.__arashi.mainMenu.sinceSwept, swept: window.__arashi.screen.swept }))));
  await page.waitForFunction(() => window.__arashi.screen.swept && window.__arashi.brand.lines.length > 40, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  await shot('main-menu');
  // A suspended run, so the main menu has every row and Settings > Game > Suspended runs lists one.
  await page.keyboard.press('Enter');                             // START GAME
  await page.waitForFunction(() => window.__arashi.mode === 'LevelSelect');
  await page.keyboard.press('Escape');
  await shot('pause-level-select', 'pause-short');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__arashi.game && window.__arashi.game.phase === 'play', null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');   // Resume -> End game -> Restart -> Suspend run
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__arashi.mode === 'MainMenu' && window.__arashi.mainMenu.rows.includes('resume'), null, { timeout: 30000 });
  await page.waitForFunction(() => window.__arashi.screen.swept, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  await shot('main-menu-all-rows', 'main');
  await open('settings', 'settings');
  await open('display', 'display');
  await page.keyboard.press('Escape');
  await open('controls', 'controls');
  await open('keys', 'keys');
  await goTo('key-fire'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
  await shot('keys-waiting-for-a-key', 'keys');
  await page.keyboard.press('Escape');                            // cancels the change
  await page.keyboard.press('Escape');
  await open('mouse', 'mouse');
  await page.keyboard.press('Escape');
  await open('gamepad', 'gamepad');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await open('audio', 'audio');
  await page.keyboard.press('Escape');
  await open('game', 'game');
  await open('suspended', 'suspended', 'suspended-runs');
  await page.keyboard.press('Escape');
  await open('stats', 'stats', 'statistics');
  await page.keyboard.press('Escape');
  await open('resetProgress', 'confirm', 'confirm-reset-progress');
  await page.keyboard.press('Escape');                            // Cancel
  await shot('game-after-cancel', 'game');
  await page.keyboard.press('Escape');
  await open('accessibility', 'accessibility');
  // The pause menu over Classic gameplay, then in each appearance (Right on the Look row), and Classic
  // gameplay again under Rails lettering: the menus keep the chosen appearance, the field stays Classic.
  await page.goto(`${page0}?level=8&seed=108`);
  await shot('review-notice', 'review');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__arashi.game && window.__arashi.game.phase === 'play', null, { timeout: 30000 });
  await page.waitForTimeout(2500);
  await page.keyboard.press('Escape');
  await shot('pause-menu-classic', 'pause');
  await page.keyboard.press('ArrowDown');
  for (const name of ['spectral', 'glass', 'rails']) { await page.keyboard.press('ArrowRight'); await shot(`pause-menu-${name}`, 'pause'); }
  await page.keyboard.press('ArrowRight');
  await shot('pause-menu-classic-gameplay-rails-lettering', 'pause');
  // Restart and End game ask first, Cancel selected; Escape cancels (PMO, after 9cc03a0).
  await open('restart', 'confirm', 'confirm-restart');
  await page.keyboard.press('Escape');
  await open('end', 'confirm', 'confirm-end-game');
  await page.keyboard.press('Escape');
  await shot('pause-after-cancel', 'pause');
}

if (mode === 'stills') {
  const moments = [...await gameMoments(out), ...await shellMoments(out)];
  await sheet(out, moments, `${out}/m6b-sheet.png`);
  console.log('moments:', moments.join(', '));
} else if (mode === 'motion') await motion(out);
else await settingsShots(out);
await browser.close();
if (errors.length) { console.error('page errors:', errors); process.exit(1); }
