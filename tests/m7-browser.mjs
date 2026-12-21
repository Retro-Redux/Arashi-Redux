// M7 presentation: real-browser measurements and checks of dist/index.html in each presentation
// (step = the original 20 Hz, smooth, interp). Not part of `node --test`: it needs Playwright.
// Usage: NODE_PATH="$(npm root -g)" node tests/m7-browser.mjs [chrome|firefox|webkit] [report.json]
//
// For each presentation, on the same review start (level 1, fixed seed) in the Redux appearance and in
// Classic: the field's entrance, then play with scripted keys and mouse moves. Measured on the page
// (render/present.mjs PresentStats): game steps per second, pictures drawn and distinct pictures per
// second, the gap between pictures, the cost of drawing, and the time from a mouse movement to the
// first picture with the ship moved. Checked: the step rate stays 20.05 a second in every presentation,
// smooth and interp show many more distinct pictures than step, smooth adds no latency over step, and
// the replay recorded in every presentation replays in Node to the live game's exact state.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { muteLaunch, muteScript } from './mute.mjs';
import { Game } from '../src/core/game.mjs';
import { unpackInput } from '../src/app/input.mjs';
import { stateHash } from '../src/shell/suspend.mjs';
import { data } from './helpers.mjs';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { console.error('Playwright not found. Install it globally and run with NODE_PATH="$(npm root -g)".'); process.exit(2); }
const engine = process.argv[2] || 'chrome', out = process.argv[3] || '';
const base = 'file://' + fileURLToPath(new URL('../dist/', import.meta.url)).split('/').map(encodeURIComponent).join('/');
const browser = engine === 'chrome' ? await playwright.chromium.launch(muteLaunch('chrome', { channel: 'chrome' })) : await playwright[engine].launch(muteLaunch(engine));
const problems = [], report = { engine, version: browser.version(), runs: [] };
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

async function session(mode, look) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 860 } });
  await ctx.addInitScript(muteScript);
  // Classic or Redux without touching the stored settings record format: the page reads the settings
  // record, so the run sets only the renderer in it before the page starts.
  await ctx.addInitScript((renderer) => { try { const k = 'arashi-redux.settings'; const s = JSON.parse(localStorage.getItem(k) || 'null'); if (s) { s.renderer = renderer; localStorage.setItem(k, JSON.stringify(s)); } } catch { /* first visit */ } }, look);
  const page = await ctx.newPage();
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('willReadFrequently')) problems.push(`${mode}/${look} ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${mode}/${look} pageerror: ${e.message}`));
  await page.goto(base + `index.html?level=1&seed=4242&present=${mode}`);
  await page.waitForFunction(() => !!window.__arashi);
  if ((await page.evaluate(() => window.__arashi.display.renderer)) !== look) await page.evaluate(() => window.__arashi.toggleRenderer());
  ok((await page.evaluate(() => window.__arashi.present.mode)) === mode, `${mode}: ?present= chooses the presentation`);
  await page.evaluate(() => window.__arashi.present.sample(true));
  await page.keyboard.press('Enter');                                   // the review notice's START
  await page.waitForFunction(() => window.__arashi.mode === 'running');
  const t0 = Date.now();
  await page.evaluate(() => window.__arashi.present.clear());
  // Entrance: the starfield and the field riding in, untouched.
  await page.waitForFunction(() => window.__arashi.game && window.__arashi.game.phase === 'play', null, { timeout: 15000 });
  const entrance = await page.evaluate(() => window.__arashi.present.stats());
  // Play: steer with the mouse (drag, or captured), fire, and once in a while a key move.
  const box = await page.locator('#screen').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const locked = await page.evaluate(() => document.pointerLockElement === document.getElementById('screen'));
  await page.mouse.move(cx, cy);
  if (!locked) await page.mouse.down();
  await page.evaluate(() => window.__arashi.present.clear());
  // The movement each mouse event reports, and, on the first display frame after it (after the page has
  // drawn it), whether the ship drawn is ahead of the game's own ship (the mouse preview).
  await page.evaluate(() => {
    const w = window; w.__mv = []; w.__lead = { moves: 0, ahead: 0 };
    w.addEventListener('mousemove', (e) => {
      if (w.__mv.length < 500) w.__mv.push(e.movementX);
      requestAnimationFrame(() => { const a = w.__arashi, v = a.game && a.present.view(); w.__lead.moves++; if (v && v.ship !== null && v.ship !== a.game.hero.rawpos) w.__lead.ahead++; });
    }, true);
  });
  let x = cx;
  const tPlay = Date.now();
  for (let k = 0; Date.now() - tPlay < 6000; k++) {
    const g = await page.evaluate(() => window.__arashi.game && window.__arashi.game.phase);
    if (g !== 'play' && g !== 'spikemsg' && g !== 'fly') break;
    x += (k % 10 < 5 ? 1 : -1) * 36;
    await page.mouse.move(x, cy, { steps: 1 });
    await page.waitForTimeout(37 + ((k * 53) % 71));                   // moves at uneven times between steps
    if (k % 25 === 12) { await page.keyboard.down('KeyD'); await page.waitForTimeout(160); await page.keyboard.up('KeyD'); }
  }
  if (!locked) await page.mouse.up();
  const play = await page.evaluate(() => window.__arashi.present.stats());
  const movement = await page.evaluate(() => ({ reported: window.__mv.slice(), lead: { ...window.__lead } }));
  // Playwright's Firefox has been seen to report movementX counted from where the capture began (29, 59,
  // 89, ... for moves of 30): the ship then turns on every step whatever the mouse does, and the time to
  // its first change after a move is the same in every presentation. Moves of 36 px never report more.
  const mags = movement.reported.map((v) => Math.abs(v)).sort((p, q) => p - q);
  const accumulating = mags.length >= 10 && mags[Math.floor(mags.length / 2)] > 3 * 36;
  const noMovement = mags.every((v) => v === 0);   // WebKit 17.4's automated moves carry no movementX
  // Replay compatibility: pause, then the recorded replay must reach the live state exactly.
  await page.keyboard.press('KeyP');
  await page.waitForFunction(() => window.__arashi.mode === 'paused' || (window.__arashi.game && window.__arashi.game.phase === 'over'));
  const live = await page.evaluate(() => ({ hash: window.__arashi.stateHash(), replay: window.__arashi.replay, mode: window.__arashi.mode }));
  const r = live.replay;
  ok(r.optionChanges.length === 0, `${mode}/${look}: no option changed during the run`);
  const again = new Game(data, { seed: r.seed, startLevel: r.startLevel, options: r.options, restart: r.restart, scoreTable: r.scoreTable, savedGame: r.saved });
  for (const p of r.steps) again.step(unpackInput(p));
  const replayOk = stateHash(again) === live.hash;
  ok(replayOk, `${mode}/${look}: the replay recorded in this presentation replays to the live state (${r.steps.length} steps)`);
  const run = { mode, look, locked, seconds: (Date.now() - t0) / 1000, entrance, play, replaySteps: r.steps.length, replayOk, lead: movement.lead, accumulating, noMovement };
  report.runs.push(run);
  await ctx.close();
  return run;
}

const f = (v, d = 1) => (v === null || v === undefined ? '-' : v.toFixed(d));
for (const look of ['redux', 'classic']) {
  const runs = {};
  for (const mode of ['step', 'smooth', 'interp']) {
    const r = runs[mode] = await session(mode, look);
    for (const [phase, s] of [['entrance', r.entrance], ['play', r.play]]) {
      console.log(`${engine} ${look.padEnd(7)} ${mode.padEnd(6)} ${phase.padEnd(8)} steps ${f(s.stepsPerSecond, 2)}/s  drawn ${f(s.fps)}/s  distinct ${f(s.distinctPerSecond)}/s  gap ${f(s.gapMean)}±${f(s.gapSd)} ms (p95 ${f(s.gapP95)}, max ${f(s.gapMax)})  draw p50 ${f(s.costP50)} p95 ${f(s.costP95)} ms  mouse→ship ${mode === 'interp' ? '(arrives one step after step: see the record)' : `p50 ${f(s.latencyP50)} p95 ${f(s.latencyP95)} ms (n ${s.latencyN})`}`);
      ok(s.stepsPerSecond > 18.5 && s.stepsPerSecond < 21.5, `${engine} ${look} ${mode} ${phase}: the game still steps 20.05 times a second (${f(s.stepsPerSecond, 2)})`);
    }
  }
  for (const phase of ['entrance', 'play']) {
    const st = runs.step[phase], sm = runs.smooth[phase], ip = runs.interp[phase];
    ok(st.distinctPerSecond <= 21.5, `${look} ${phase}: step shows at most one picture per game step (${f(st.distinctPerSecond)}/s)`);
    // Never fewer pictures than step; many more wherever the browser keeps up with drawing (a loaded
    // machine or a software renderer is reported, not failed: the cadence then draws every second frame).
    for (const [name, r] of [['smooth', sm], ['interp', ip]]) {
      ok(r.distinctPerSecond >= 0.95 * st.distinctPerSecond, `${look} ${phase}: ${name} never shows fewer pictures than step (${f(r.distinctPerSecond)} vs ${f(st.distinctPerSecond)})`);
      if (r.costP95 < 8) ok(r.distinctPerSecond > st.distinctPerSecond * 1.8, `${look} ${phase}: ${name} shows many more distinct pictures than step (${f(r.distinctPerSecond)} vs ${f(st.distinctPerSecond)})`);
      else console.log(`${engine} ${look} ${phase} ${name}: drawing too slow here to show every frame (p95 ${f(r.costP95)} ms): ${f(r.distinctPerSecond)} pictures/s`);
    }
  }
  const st = runs.step.play, sm = runs.smooth.play;
  // The preview itself: on the frame after a mouse move, smooth draws the ship ahead of the game's ship
  // (it steers: the scripted moves turn it); step never does.
  console.log(`${engine} ${look}: ship drawn ahead of the game on the frame after a mouse move: smooth ${runs.smooth.lead.ahead} of ${runs.smooth.lead.moves}, step ${runs.step.lead.ahead} of ${runs.step.lead.moves}${runs.smooth.noMovement ? ' (automated moves carry no movement here)' : ''}${runs.step.accumulating || runs.smooth.accumulating ? ' (movement counted from the capture\'s start)' : ''}`);
  ok(runs.step.lead.ahead === 0, `${look}: step never draws the ship ahead of the game (${runs.step.lead.ahead} of ${runs.step.lead.moves})`);
  if (!runs.smooth.noMovement && runs.smooth.lead.moves >= 10) ok(runs.smooth.lead.ahead >= 0.5 * runs.smooth.lead.moves, `${look}: smooth draws the ship ahead of the game on the frame after a mouse move (${runs.smooth.lead.ahead} of ${runs.smooth.lead.moves} moves)`);
  // Time from a mouse event to the first change of the drawn ship: compared in Chrome. Firefox's automated
  // moves either report movement counted from the capture's start (the ship turns every step) or give
  // event times this measure cannot use (2026-12-21: smooth drew the ship ahead on 64 of 65 moves, yet
  // measured later than step); there the check above is the evidence, and the figure is reported.
  if (engine !== 'chrome' || runs.step.accumulating || runs.smooth.accumulating) console.log(`${engine} ${look}: mouse-to-ship first-change latency reported only here: p50 smooth ${f(sm.latencyP50)} vs step ${f(st.latencyP50)} ms`);
  else if (st.latencyN >= 10 && sm.latencyN >= 10) ok(sm.latencyP50 < st.latencyP50, `${look}: the ship answers the mouse sooner in smooth than in step (p50 ${f(sm.latencyP50)} vs ${f(st.latencyP50)} ms)`);
  else console.log(`${engine} ${look}: mouse latency not measurable here (automated moves carry no movement: ${st.latencyN}/${sm.latencyN} samples)`);
}
// Higher refresh rates (headless browsers draw at 60 Hz): the page's animation frames are driven by a
// display clock of 120, 144 or 240 Hz (exact timestamps, as a display of that rate gives), at the normal
// and at a high-density canvas. The step rate must stay 20.05 a second of display time, every display
// frame (or every second, third one, evenly, when a frame costs more than the display allows) shows a new
// picture, and the gaps between pictures stay even.
async function sweep(hz, scale, mode) {
  const ctx = await browser.newContext({ viewport: { width: 1150, height: 863 }, deviceScaleFactor: scale });
  await ctx.addInitScript(muteScript);
  await ctx.addInitScript((rate) => {
    const step = 1000 / rate; let t = performance.now(), queue = [];
    const flush = () => { t += step; const q = queue; queue = []; for (const cb of q) cb(t); };
    window.requestAnimationFrame = (cb) => { queue.push(cb); if (queue.length === 1) setTimeout(flush, step); return queue.length; };
  }, hz);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`sweep ${hz} pageerror: ${e.message}`));
  await page.goto(base + `index.html?level=3&seed=99&present=${mode}`);
  await page.waitForFunction(() => !!window.__arashi);
  if ((await page.evaluate(() => window.__arashi.display.renderer)) !== 'redux') await page.evaluate(() => window.__arashi.toggleRenderer());
  await page.evaluate(() => window.__arashi.present.sample(true));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__arashi.game && window.__arashi.game.phase === 'play', null, { timeout: 30000 });
  await page.keyboard.down('Space');
  await page.evaluate(() => window.__arashi.present.clear());
  await page.waitForTimeout(4000);
  const s = await page.evaluate(() => ({ ...window.__arashi.present.stats(), divisor: window.__arashi.present.divisor, canvas: [document.getElementById('screen').width, document.getElementById('screen').height] }));
  await ctx.close();
  return s;
}
report.sweep = [];
for (const scale of [1, 2]) for (const hz of [60, 120, 144, 240]) {
  const s = await sweep(hz, scale, 'smooth');
  report.sweep.push({ hz, scale, ...s });
  console.log(`${engine} sweep ${String(hz).padStart(3)} Hz canvas ${s.canvas.join('x').padEnd(9)} smooth: steps ${f(s.stepsPerSecond, 2)}/s  drawn ${f(s.fps)}/s  distinct ${f(s.distinctPerSecond)}/s  every ${s.divisor} frame(s)  gap ${f(s.gapMean, 2)}±${f(s.gapSd, 2)} ms  draw p50 ${f(s.costP50)} p95 ${f(s.costP95)} ms`);
  ok(s.stepsPerSecond > 19.6 && s.stepsPerSecond < 20.5, `sweep ${hz} Hz x${scale}: the game steps 20.05 times a second of display time (${f(s.stepsPerSecond, 2)})`);
  ok(s.distinctPerSecond > 0.85 * s.fps, `sweep ${hz} Hz x${scale}: a new picture on every drawn frame (${f(s.distinctPerSecond)} of ${f(s.fps)}/s)`);
  if (s.costP95 < 0.6 * 1000 / hz) {
    ok(s.fps > 0.9 * hz, `sweep ${hz} Hz x${scale}: drawing keeps up, every display frame is drawn (${f(s.fps)}/s)`);
    ok(s.gapSd < 0.25 * (1000 / hz) + 0.5, `sweep ${hz} Hz x${scale}: even gaps between pictures (sd ${f(s.gapSd, 2)} ms)`);
  } else console.log(`${engine} sweep ${hz} Hz x${scale}: drawing costs more than this display allows (p95 ${f(s.costP95)} ms): every ${s.divisor} frame(s)`);
}
await browser.close();
ok(problems.length === 0, 'no console errors or warnings:\n' + problems.join('\n'));
if (out) writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`${engine} ${report.version}: ${checks} checks passed`);
