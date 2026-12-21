// Release-readiness checks (M5, issue #20) in a real browser. Not part of `node --test`: it needs a
// Playwright install, which is not a project dependency. Complements tests/browser-smoke.mjs with:
//   - the environment the page gets from file:// and from http://127.0.0.1 (secure context, Web Locks,
//     storage, inert, Web Audio, pointer lock);
//   - the layout at desktop, tablet and phone-sized windows (the playfield with its vector menus in view,
//     nothing wider than the window, the playfield size; M6B: there is no HTML options window);
//   - the keyboard: every vector settings menu reached and left with the keys alone;
//   - suspended-run compatibility: a run suspended by the accepted M4B build (git 5befa58) is resumed by
//     this build, to the same state;
//   - optionally, the hosted preview (read only: it is loaded and compared, never changed).
// Usage: NODE_PATH="$(npm root -g)" node tests/release-qa.mjs [chrome|firefox|webkit] [out-dir] [--hosted=URL]
// It serves dist/ (and the M4B page, from git) on 127.0.0.1 on a free port; nothing leaves the machine
// unless --hosted is given.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { muteLaunch, muteScript } from './mute.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { console.error('Playwright not found. Install it globally and run with NODE_PATH="$(npm root -g)".'); process.exit(2); }
const args = process.argv.slice(2), flags = args.filter((a) => a.startsWith('--')), plainArgs = args.filter((a) => !a.startsWith('--'));
const engine = plainArgs[0] || 'chrome', outDir = plainArgs[1] || '';
const hosted = (flags.find((f) => f.startsWith('--hosted=')) || '').slice(9);
if (outDir) mkdirSync(outDir, { recursive: true });
const root = fileURLToPath(new URL('..', import.meta.url));
const M4B = '5befa584400f77e6cc7c412d704fc4c948cb3d25';
const sha = (b) => createHash('sha256').update(b).digest('hex');

// ---- a local server: dist/ as it is, and the M4B page from git ----
const files = {
  '/index.html': readFileSync(root + 'dist/index.html'),
  '/visual-lab.html': readFileSync(root + 'dist/visual-lab.html'),
  '/m4b-index.html': execFileSync('git', ['show', `${M4B}:dist/index.html`], { cwd: root, maxBuffer: 1 << 26 }),
};
const notFound = [];
const server = createServer((req, res) => {
  const body = files[new URL(req.url, 'http://x').pathname];
  if (!body) { notFound.push({ url: req.url, from: String(req.headers.referer || '') }); res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const http = `http://127.0.0.1:${server.address().port}/`;
const fileBase = 'file://' + (root + 'dist/').split('/').map(encodeURIComponent).join('/');

// Safari and WebKit Tab only between fields and lists unless the system setting is on; Option+Tab
// reaches every control.
const TAB = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
const browser = engine === 'chrome' ? await playwright.chromium.launch(muteLaunch('chrome', { channel: 'chrome' })) : await playwright[engine].launch(muteLaunch(engine));
const version = browser.version();
const problems = [], results = [];
let failed = 0;
const record = (area, check, pass, detail = '') => { results.push({ area, check, result: pass === null ? 'info' : pass ? 'pass' : 'FAIL', detail }); if (pass === false) failed++; };
async function open(url, vp = { width: 1280, height: 800 }, init = null) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript(muteScript);               // silent (tests/mute.mjs)
  const page = await ctx.newPage();
  if (init) await page.addInitScript(init);
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('willReadFrequently')) problems.push(`${url} ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${url} pageerror: ${e.message}`));
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(http) && !u.startsWith('file://') && !(hosted && u.startsWith(hosted)) && !u.startsWith('data:')) problems.push('foreign request: ' + u); });
  await page.goto(url);
  await page.waitForFunction(() => !!window.__arashi);
  // The start prompt (M6C): a key gets past it, as a player's first key does.
  if (await page.evaluate(() => !!window.__arashi.gate)) { await page.keyboard.press('Space'); await page.waitForFunction(() => !window.__arashi.gate); }
  return { ctx, page };
}
const envOf = (page) => page.evaluate(() => ({
  secure: isSecureContext, locks: !!(navigator.locks && navigator.locks.request), inert: 'inert' in HTMLElement.prototype,
  audio: !!(window.AudioContext || window.webkitAudioContext), pointerLock: !!HTMLCanvasElement.prototype.requestPointerLock,
  storage: (() => { try { localStorage.setItem('arashi-redux.qa', '1'); localStorage.removeItem('arashi-redux.qa'); return true; } catch { return false; } })(),
  gamepadApi: typeof navigator.getGamepads === 'function',
}));

// ---- 1. environment, file:// and http:// ----
for (const [where, url] of [['file://', fileBase + 'index.html'], ['http://127.0.0.1', http + 'index.html']]) {
  const { ctx, page } = await open(url);
  const e = await envOf(page);
  record('environment', `${where}: storage, Web Locks, inert, Web Audio, pointer lock, Gamepad API`, e.storage && e.inert && e.audio, JSON.stringify(e));
  record('environment', `${where}: Suspend run can use Web Locks`, null, e.locks ? 'Web Locks available' : 'no Web Locks: in-page queue only (documented limitation)');
  await ctx.close();
}

// ---- 2. layout ----
// M6B (owner direction 2026-12-20): the main menu, the settings and the pause menu are vector menus on the
// playfield, so the playfield in view is the whole layout check; nothing else may be wider than the window.
const SIZES = [[1920, 1080, 'desktop'], [1440, 900, 'laptop'], [1366, 768, 'small laptop'], [1280, 800, 'small laptop'], [1024, 768, 'tablet landscape'],
  [768, 1024, 'tablet portrait'], [390, 844, 'phone portrait'], [844, 390, 'phone landscape'], [360, 640, 'small phone']];
const playfield = (page) => page.evaluate(() => { const r = document.getElementById('screen').getBoundingClientRect(), f = document.querySelector('footer').getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), inView: r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1, hScroll: document.documentElement.scrollWidth - innerWidth, footer: f.bottom <= innerHeight + 1 }; });
for (const [w, h, kind] of SIZES) {
  const { ctx, page } = await open(http + 'index.html', { width: w, height: h });
  const menu = await playfield(page), onMenu = await page.evaluate(() => window.__arashi.mode === 'MainMenu');
  await page.evaluate(() => window.__arashi.openSettings());
  await page.waitForTimeout(100);
  const settingsUp = await page.evaluate(() => window.__arashi.menus.active && window.__arashi.menus.active.name === 'settings');
  if (outDir) await page.screenshot({ path: `${outDir}/${engine}-settings-${w}x${h}.png` });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');                              // START GAME
  await page.waitForFunction(() => window.__arashi.mode === 'LevelSelect');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !!window.__arashi.game, null, { timeout: 20000 });
  await page.waitForTimeout(300);
  const c = await playfield(page);
  if (outDir) await page.screenshot({ path: `${outDir}/${engine}-play-${w}x${h}.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  const paused = await page.evaluate(() => window.__arashi.menu.open);
  if (outDir) await page.screenshot({ path: `${outDir}/${engine}-pause-${w}x${h}.png` });
  record('layout', `${w}×${h} (${kind}): main menu, settings, play and pause menu on the playfield, in view; nothing wider than the window`,
    onMenu && settingsUp && paused && menu.inView && c.inView && menu.hScroll <= 0 && c.hScroll <= 0, `playfield ${c.w}×${c.h}; footer ${c.footer ? 'in view' : 'below the fold'}`);
  await ctx.close();
}

// ---- 3. keyboard: every vector menu by keys alone; the page's own controls ----
{
  const { ctx, page } = await open(http + 'index.html', { width: 1440, height: 900 });
  const active = () => page.evaluate(() => { const m = window.__arashi.menus.active; return m && { name: m.name, row: m.row }; });
  const goTo = async (id) => { for (let i = 0; i < 20; i++) { const a = await active(); if (a && a.row === id) return true; await page.keyboard.press('ArrowDown'); } return false; };
  const visited = [];
  let okAll = await goTo('settings');
  await page.keyboard.press('Enter');
  for (const [cat, subs] of [['display', []], ['controls', ['keys', 'mouse', 'gamepad']], ['audio', []], ['game', ['suspended', 'stats']], ['accessibility', []]]) {
    okAll = (await goTo(cat)) && okAll;
    await page.keyboard.press('Enter');
    okAll = ((await active()).name === cat) && okAll; visited.push(cat);
    for (const sub of subs) {
      okAll = (await goTo(sub)) && okAll;
      await page.keyboard.press('Enter');
      okAll = ((await active()).name === sub) && okAll; visited.push(sub);
      await page.keyboard.press('Escape');
    }
    await page.keyboard.press('Escape');
    okAll = ((await active()).name === 'settings') && okAll;
  }
  await page.keyboard.press('Escape');
  okAll = ((await active()).name === 'main') && okAll;
  record('keyboard', 'arrows, Enter and Escape reach and leave every settings menu and sub-page, back to the main menu', okAll, visited.join(', '));
  // Tab reaches only the playfield and the footer's Credits button: no hidden form controls are left.
  const tabbed = [];
  await page.focus('#screen');
  for (let i = 0; i < 6; i++) { await page.keyboard.press(TAB); tabbed.push(await page.evaluate(() => (document.activeElement && (document.activeElement.id || document.activeElement.tagName)) || 'none')); }
  const extra = [...new Set(tabbed)].filter((x) => !['screen', 'credits-open', 'BODY', 'none'].includes(x));
  record('keyboard', `${TAB} moves only between the playfield and Credits and licences`, extra.length === 0, [...new Set(tabbed)].join(', '));
  await page.click('#credits-open');
  const creditsOpen = await page.evaluate(() => document.getElementById('credits').open && document.getElementById('credits').textContent.includes('Juri Munkki'));
  await page.keyboard.press('Escape');
  const creditsClosed = await page.evaluate(() => !document.getElementById('credits').open);
  record('keyboard', 'Credits and licences opens from the footer with the notices and closes with Escape', creditsOpen && creditsClosed);
  const focusRing = await page.evaluate(() => { const b = document.getElementById('screen'); b.focus(); return getComputedStyle(document.getElementById('stage')).outlineStyle; });
  record('keyboard', 'focus outline round the playfield', null, 'outline: ' + focusRing + ' (the stage\'s 2px #8bd5ff ring while the canvas has keyboard focus, in the page CSS)');
  await ctx.close();
}

// ---- 4. suspended runs: M4B (5befa58) record resumed by this build ----
{
  const { ctx, page } = await open(http + 'm4b-index.html');
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('arashi-redux.')) localStorage.removeItem(k); });
  await page.reload();
  await page.waitForFunction(() => !!window.__arashi);
  await page.evaluate(() => document.getElementById('primary').click());
  await page.waitForFunction(() => window.__arashi.mode === 'TitleSequence');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__arashi.mode === 'LevelSelect');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__arashi.game && window.__arashi.game.phase === 'play', null, { timeout: 30000 });
  await page.keyboard.down('ArrowLeft'); await page.keyboard.down('Space');
  await page.waitForTimeout(1500);
  await page.keyboard.up('ArrowLeft'); await page.keyboard.up('Space');
  await page.keyboard.press('KeyP');
  const before = await page.evaluate(() => ({ hash: window.__arashi.stateHash(), steps: window.__arashi.replay.steps.length, level: window.__arashi.game.level.lvNumber }));
  await page.evaluate(() => document.getElementById('suspend-run').click());
  await page.waitForFunction(() => !window.__arashi.suspendBusy && window.__arashi.screen === null, null, { timeout: 30000 });
  const stored = await page.evaluate(() => localStorage.getItem('arashi-redux.suspend.v1.arcade'));
  await ctx.close();
  // Same origin, same profile? Each context is a fresh profile, so carry the record over by hand.
  const { ctx: ctx2, page: p2 } = await open(http + 'index.html');
  await p2.evaluate((t) => localStorage.setItem('arashi-redux.suspend.v1.arcade', t), stored);
  await p2.reload();
  await p2.waitForFunction(() => !!window.__arashi);
  if (await p2.evaluate(() => !!window.__arashi.gate)) { await p2.keyboard.press('Space'); await p2.waitForFunction(() => !window.__arashi.gate); }   // M6C start prompt
  const listed = await p2.evaluate(() => ({ can: window.__arashi.mainMenu.rows.includes('resume') }));
  // M6B: from the main menu's Resume suspended run row (Start game, Mode, Resume…).
  await p2.keyboard.press('ArrowDown'); await p2.keyboard.press('ArrowDown');
  await p2.keyboard.press('Enter');
  await p2.waitForFunction(() => !window.__arashi.suspendBusy && window.__arashi.mode === 'paused', null, { timeout: 30000 });
  const after = await p2.evaluate(() => ({ hash: window.__arashi.stateHash(), steps: window.__arashi.replay.steps.length, level: window.__arashi.game.level.lvNumber, slot: localStorage.getItem('arashi-redux.suspend.v1.arcade') }));
  record('suspend', 'a run suspended by the accepted M4B build (5befa58) is offered on the main menu and resumes in this build to the same state', !!stored && listed.can && after.hash === before.hash && after.steps === before.steps && after.slot === null,
    `level ${before.level}, ${before.steps} steps, state ${before.hash} → ${after.hash}`);
  await ctx2.close();
}

// ---- 5. hosted preview (read only) ----
if (hosted) {
  const page0 = await (await browser.newContext()).newPage();
  const resp = await page0.goto(hosted);
  const body = await resp.body();
  record('hosted', `${hosted}: served page`, resp.status() === 200, `HTTP ${resp.status()}, SHA-256 ${sha(body)}`);
  await page0.context().close();
  const { ctx, page } = await open(hosted);
  const e = await envOf(page);
  record('hosted', 'environment on the hosted preview', e.secure && e.locks && e.storage && e.inert, JSON.stringify(e));
  await page.evaluate(() => document.getElementById('primary').click());
  await page.waitForFunction(() => window.__arashi.mode === 'TitleSequence' || window.__arashi.mode === 'running');
  // The title sequence starts dark: wait up to 8 s for it to draw.
  let lit = 0;
  for (let t = 0; t < 40 && lit <= 500; t++) {
    await page.waitForTimeout(200);
    lit = await page.evaluate(() => { const c = document.getElementById('screen'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; });
  }
  record('hosted', 'the title loop runs and draws', lit > 500, lit + ' lit pixels');
  if (outDir) await page.screenshot({ path: `${outDir}/${engine}-hosted-title.png` });
  await ctx.close();
}

await browser.close();
server.close();
// The M4B page and the hosted preview are the old build, which still makes the browser's /favicon.ico
// request (fixed in M5); their messages are listed apart from this build's.
const old = (t) => t.includes('m4b-index.html') || (!!hosted && t.includes(hosted));
const oldNotes = [...problems.filter(old), ...notFound.filter((n) => old(n.from)).map((n) => 'not found: ' + n.url)];
const own = [...problems.filter((p) => !old(p)), ...notFound.filter((n) => !old(n.from)).map((n) => 'not found: ' + n.url + (n.from ? ' (from ' + n.from + ')' : ''))];
if (oldNotes.length) record('console', 'the M4B comparison page and hosted preview (old build)', null, [...new Set(oldNotes)].join(' | '));
record('console', 'this build: no console errors or warnings, no requests elsewhere', own.length === 0, own.join(' | ') || 'none');
const report = { engine, version, date: new Date().toISOString().slice(0, 10), results };
if (outDir) writeFileSync(`${outDir}/${engine}-release-qa.json`, JSON.stringify(report, null, 1) + '\n');
for (const r of results) console.log(`${r.result.padEnd(5)} ${r.area.padEnd(12)} ${r.check}${r.detail ? ' — ' + r.detail : ''}`);
console.log(`${engine} ${version}: ${results.filter((r) => r.result === 'pass').length} pass, ${failed} fail, ${results.filter((r) => r.result === 'info').length} info`);
process.exit(failed ? 1 : 0);
