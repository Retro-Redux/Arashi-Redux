// Real Safari check (M5, issue #20) through safaridriver (WebDriver), with no dependencies.
// Safari must allow remote automation (Develop > Allow Remote Automation, or `safaridriver --enable`).
// Usage: node tests/safari-check.mjs [screenshot-dir]
// It serves dist/ on 127.0.0.1, starts safaridriver on a free port, opens one automation window (Safari
// shows it with a striped address bar, apart from the user's own windows and data), and closes it.
// Automation still sends its input through WebDriver, so this is not a hand-played check.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const shots = process.argv[2] || '';
if (shots) mkdirSync(shots, { recursive: true });
const root = fileURLToPath(new URL('..', import.meta.url));
const files = { '/index.html': readFileSync(root + 'dist/index.html') };
const srv = createServer((q, r) => {
  const body = files[new URL(q.url, 'http://x').pathname];
  if (!body) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); r.end(body);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const page = `http://127.0.0.1:${srv.address().port}/index.html`;
const port = 47000 + Math.floor(Math.random() * 900);
const driver = spawn('/usr/bin/safaridriver', ['-p', String(port)], { stdio: 'ignore' });
const D = `http://127.0.0.1:${port}`;
const call = async (method, path, body) => {
  const r = await fetch(D + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (j.value && j.value.error) throw new Error(`${path}: ${j.value.error}: ${j.value.message}`);
  return j.value;
};
let session = null;
for (let i = 0; i < 40 && !session; i++) { try { session = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } }); } catch { await new Promise((r) => setTimeout(r, 250)); } }
if (!session) { console.error('safaridriver did not start a session (is remote automation allowed?)'); driver.kill(); srv.close(); process.exit(2); }
const S = '/session/' + session.sessionId;
const js = (script, ...args) => call('POST', S + '/execute/sync', { script, args });
const jsAsync = (script, ...args) => call('POST', S + '/execute/async', { script, args });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const K = { Down: '', Space: '', Left: '', Right: '', Escape: '', Tab: '', Shift: '' };
const keys = (list) => call('POST', S + '/actions', { actions: [{ type: 'key', id: 'k', actions: list.flatMap((k) => (Array.isArray(k) ? k : [{ type: 'keyDown', value: k }, { type: 'pause', duration: 40 }, { type: 'keyUp', value: k }])) }] });
// Script errors after load (WebDriver has no console log in Safari): caught per page load.
const errors = [];
const trap = () => js("window.__errors = []; window.addEventListener('error', (e) => window.__errors.push(e.message)); window.addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason))); return true");
const collect = async () => { errors.push(...((await js('return window.__errors || []')) || [])); };
const shot = async (name) => { if (shots) writeFileSync(`${shots}/safari-${name}.png`, Buffer.from(await call('GET', S + '/screenshot'), 'base64')); };
const waitFor = async (expr, what, ms = 20000) => { const t = Date.now(); for (;;) { if (await js(`return !!(${expr})`)) return; if (Date.now() - t > ms) assert.fail('timed out waiting for ' + what); await sleep(60); } };
let checks = 0;
const notes = [];
const ok = (c, m) => { assert.ok(c, m); checks++; console.log('ok  ' + m); };
const info = (m) => { notes.push(m); console.log('    ' + m); };
try {
  await call('POST', S + '/window/rect', { width: 1280, height: 900, x: 40, y: 40 });
  await call('POST', S + '/url', { url: page });
  await waitFor('window.__arashi', 'the page');
  await js('localStorage.clear(); return true');
  await call('POST', S + '/url', { url: page });
  await waitFor('window.__arashi', 'the page again');
  const env = await js(`return { ua: navigator.userAgent, secure: isSecureContext, locks: !!(navigator.locks && navigator.locks.request), inert: 'inert' in HTMLElement.prototype,
    audio: !!(window.AudioContext || window.webkitAudioContext), storage: (() => { try { localStorage.setItem('arashi-redux.qa', '1'); localStorage.removeItem('arashi-redux.qa'); return true; } catch (e) { return false; } })(),
    panel: document.getElementById('panel-heading').textContent, note: document.getElementById('storage-note').hidden }`);
  ok(env.panel === 'Arashi Redux' && env.note, 'page loads, options window shown, no storage notice');
  ok(env.secure && env.storage && env.inert && env.audio, 'Safari environment: secure context, storage, inert, Web Audio');
  info('Web Locks: ' + (env.locks ? 'available' : 'not available'));
  await trap();
  await shot('1-options');
  // Mouse movement: real Safari reports movementX for moves without pointer lock (automated WebKit in
  // Playwright does not), which drag steering needs. Checked on the options window, before any game.
  await js("window.__mv = []; document.addEventListener('mousemove', (e) => window.__mv.push(e.movementX)); return true");
  await call('POST', S + '/actions', { actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [
    { type: 'pointerMove', x: 200, y: 200, duration: 0 }, { type: 'pointerMove', x: 260, y: 200, duration: 100 }, { type: 'pointerMove', x: 360, y: 200, duration: 100 }] }] });
  await call('DELETE', S + '/actions');
  const mv = await js('return window.__mv');
  ok(mv.slice(1).some((x) => x > 0), 'mouse moves report movementX (' + mv.join(', ') + ')');
  // A window that is not shown (screen locked, display asleep, window covered) gets no animation
  // frames, so nothing can step or draw: report that instead of failing on it.
  if (await js('return document.hidden')) {
    console.log(`safari ${session.capabilities.browserVersion}: ${checks} checks passed; STOPPED: the automation window is hidden (screen locked or display asleep), so drawing, play and suspend/resume could not be checked`);
    process.exitCode = 3;
  } else {
  // Start: the title loop draws.
  await js("document.getElementById('primary').click(); return true");
  await waitFor("window.__arashi.mode === 'TitleSequence'", 'the title loop');
  let lit = 0;
  for (let t = 0; t < 40 && lit <= 500; t++) {
    await sleep(200);
    lit = await js("const c = document.getElementById('screen'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n;");
  }
  ok(lit > 500, `title loop draws (${lit} lit pixels)`);
  await shot('2-title');
  // Keys: any key to the level select, Space starts level 1, arrows move the ship, P pauses.
  await keys([K.Space]);
  await waitFor("window.__arashi.mode === 'LevelSelect'", 'the level select');
  await sleep(300);
  await keys([K.Space]);
  await waitFor("window.__arashi.game && window.__arashi.game.phase === 'play'", 'play', 30000);
  const p0 = await js('return window.__arashi.game.hero.rawpos');
  await keys([[{ type: 'keyDown', value: K.Left }, { type: 'pause', duration: 600 }, { type: 'keyUp', value: K.Left }]]);
  ok(await js('return window.__arashi.game.hero.rawpos') !== p0, 'arrow key moves the ship');
  await keys([[{ type: 'keyDown', value: K.Space }, { type: 'pause', duration: 400 }]]);
  ok(await js('return window.__arashi.game.shots.length') > 0, 'Space fires');
  await keys([[{ type: 'keyUp', value: K.Space }]]);
  await shot('3-play');
  // M6B: R switches to the Redux appearance in play, at once; the run keeps going.
  const f0 = await js('return window.__arashi.game.frameCounter');
  await keys(['r']);
  await sleep(400);
  ok(await js("const a = window.__arashi; return a.display.reduxShown && a.mode === 'running' && !document.getElementById('renderer-toast').hidden"), 'R switches to Redux Spectral in play, with the confirmation');
  ok(await js('return window.__arashi.game.frameCounter') > f0, 'the run kept going');
  const litR = await js("const c = document.getElementById('screen'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n;");
  ok(litR > 500, `Redux draws in Safari (${litR} lit pixels)`);
  await shot('3b-redux-spectral');
  // Mouse: real Safari reports movementX for moves (automated WebKit does not), so drag steering is
  // checked here. Pointer lock, if Safari grants it to automation, steers the same way.
  const locked = await js("return document.pointerLockElement === document.getElementById('screen')");
  info('pointer lock ' + (locked ? 'granted' : 'not granted') + ' in this automation session');
  const r = await js("const b = document.getElementById('screen').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }");
  const p1 = await js('return window.__arashi.game.hero.rawpos');
  await call('POST', S + '/actions', { actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [
    { type: 'pointerMove', x: r.x, y: r.y, duration: 0 }, { type: 'pointerDown', button: 0 },
    { type: 'pointerMove', x: r.x + 60, y: r.y, duration: 150 }, { type: 'pointerMove', x: r.x + 160, y: r.y, duration: 150 }, { type: 'pause', duration: 300 }, { type: 'pointerUp', button: 0 }] }] });
  await call('DELETE', S + '/actions');
  ok(await js('return window.__arashi.game.hero.rawpos') !== p1, 'mouse drag (or captured mouse) moves the ship in real Safari');
  // Pause, suspend, resume the suspended run to the same state.
  await keys(['p']);
  await waitFor("window.__arashi.mode === 'paused'", 'pause');
  ok(await js("return window.__arashi.menu.open && document.getElementById('overlay').hidden"), 'P pauses to the vector pause menu');
  await keys([K.Down, K.Right]);
  ok(await js("return window.__arashi.menu.row === 'look' && window.__arashi.menu.value === 'GLASS' && window.__arashi.display.appearance === 'B'"), 'pause menu: arrows choose Look: Glass');
  await shot('4a-pause-menu-glass');
  await keys([K.Left]);
  await js('window.__arashi.openSettings(); return true');
  ok(await js("return document.getElementById('screen').inert"), 'All settings: the playfield is inert behind the options window');
  await shot('4-paused');
  const before = await js('return { hash: window.__arashi.stateHash(), steps: window.__arashi.replay.steps.length }');
  await js("document.getElementById('suspend-run').click(); return true");
  await waitFor('!window.__arashi.suspendBusy && window.__arashi.screen === null', 'suspend', 30000);
  ok(/Run suspended/.test(await js("return document.getElementById('status').textContent")), 'Suspend run: stored');
  await collect();
  await call('POST', S + '/url', { url: page });
  await waitFor('window.__arashi', 'reload');
  await trap();
  await js("document.getElementById('resume-arcade').click(); return true");
  await waitFor("!window.__arashi.suspendBusy && window.__arashi.mode === 'paused'", 'restore', 30000);
  const after = await js("return { hash: window.__arashi.stateHash(), steps: window.__arashi.replay.steps.length, slot: localStorage.getItem('arashi-redux.suspend.v1.arcade') }");
  ok(after.hash === before.hash && after.steps === before.steps && after.slot === null, `reload, Resume suspended run: same state (${after.hash}), taken out of storage`);
  ok(await js("return window.__arashi.display.reduxShown && window.__arashi.settings.renderer === 'redux'"), 'the Redux renderer was remembered across the reload and draws the restored run');
  await shot('4b-restored-redux');
  await js("document.getElementById('primary').click(); return true");
  await waitFor("window.__arashi.mode === 'running'", 'running after resume');
  ok(true, 'the restored run continues');
  await keys([K.Escape]);
  await waitFor("window.__arashi.mode === 'paused'", 'Escape pauses');
  ok(true, 'Escape pauses');
  // Keyboard: Safari moves Tab only between text fields and lists unless "Press Tab to highlight each
  // item" is on; Option+Tab reaches every control. Record where Tab goes, without judging the setting.
  const seen = [];
  for (let i = 0; i < 12; i++) { await keys([[{ type: 'keyDown', value: '' }, { type: 'keyDown', value: K.Tab }, { type: 'keyUp', value: K.Tab }, { type: 'keyUp', value: '' }]]); seen.push(await js("const e = document.activeElement; return document.getElementById('panel').contains(e) ? 'panel' : (e && (e.id || e.tagName))")); }
  ok(!seen.includes('screen'), 'Option+Tab ×12 never reaches the playfield (' + [...new Set(seen)].join(', ') + ')');
  // A phone-width window: nothing wider than the window.
  await call('POST', S + '/window/rect', { width: 420, height: 860 });
  await sleep(500);
  const narrow = await js("const p = document.getElementById('panel'); return { w: innerWidth, wide: [...p.querySelectorAll('select, button, input, label, li')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1; }).length, h: document.documentElement.scrollWidth - innerWidth }");
  ok(narrow.wide === 0 && narrow.h <= 0, `narrow window (${narrow.w} px inside): nothing wider than the window`);
  await shot('5-narrow');
  await collect();
  ok(errors.length === 0, 'no script errors caught (' + (errors.join(' | ') || 'none') + ')');
  }
  if (process.exitCode !== 3) console.log(`safari ${session.capabilities.browserVersion} (macOS ${session.capabilities['safari:platformVersion']}): ${checks} checks passed; ${notes.join('; ')}`);
} finally {
  try { await call('DELETE', S); } catch { /* already closed */ }
  driver.kill();
  srv.close();
}
