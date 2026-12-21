// SPDX-License-Identifier: GPL-2.0-only
// M5 (release-readiness QA, issue #20): packaging and reproducibility checks for the candidate build.
// The shell fixes of M5 (modal focus, storage notices) need a browser: tests/browser-smoke.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, PAGES } from '../tools/build.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

test('M5: both standalone pages build the same bytes every time', () => {
  for (const name of Object.keys(PAGES)) {
    const a = build(name), b = build(name);
    assert.equal(a, b, name + ' is deterministic');
    assert.equal(read(name), a, name + ' matches the sources (run node tools/build.mjs)');
  }
});

test('M5: every build input keeps LF line endings, on every checkout', () => {
  assert.match(read('.gitattributes'), /^\* text=auto eol=lf$/m, '.gitattributes forces LF in the working tree');
  const inputs = ['LICENSE', 'research/ARASHI-LICENSE.txt', 'tools/page.html', 'tools/lab.html', 'tools/build.mjs'];
  const walk = (dir) => readdirSync(join(root, dir)).flatMap((f) => (statSync(join(root, dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
  for (const f of [...inputs, ...walk('src')]) assert.ok(!read(f).includes('\r'), f + ' has no CR');
});

test('M5: the pages make no network requests of their own and carry their notices', () => {
  for (const name of Object.keys(PAGES)) {
    const html = read(name), script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    for (const api of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'EventSource', 'importScripts', 'new Worker']) assert.ok(!script.includes(api), `${name}: no ${api}`);
    assert.ok(!/<(script|link|img|iframe)[^>]+(src|href)=["']?https?:/i.test(html), name + ': nothing loaded from elsewhere');
    assert.ok(html.includes('Copyright (c) 1992-1993, Juri Munkki'), name + ': original MIT notice');
    assert.ok(html.includes('Version 2, June 1991'), name + ': GPL v2 text');
    assert.ok(html.includes('github.com/Retro-Redux/Arashi-Redux'), name + ': where the corresponding source is');
  }
});

// Since v0.9.0-beta.1 the game page is the beta: its identity is recorded in docs/RELEASE_v0.9.0-beta.1.md
// (the M6B, M6C and M7 documents keep their candidates' game-page identities as records; the M5, M6B, M6C
// and M7 documents keep the visual lab's, which none of them changes).
test('M5/M6B/M6C/M7/beta: the identities recorded in the documents are the builds in dist/', () => {
  for (const [docName, name] of [['docs/RELEASE_v0.9.0-beta.1.md', 'dist/index.html'], ['docs/M5_RELEASE_READINESS.md', 'dist/visual-lab.html'], ['docs/M6B_PRODUCTION_REDUX.md', 'dist/visual-lab.html'], ['docs/M6C_AUDIO_POLISH.md', 'dist/visual-lab.html'], ['docs/M7_PRESENTATION.md', 'dist/visual-lab.html']]) {
    const m = read(docName).match(new RegExp('`' + name.replace('.', '\\.') + '`[^\\n]*?`([0-9a-f]{64})`'));
    assert.ok(m, docName + ': ' + name + ' has a recorded SHA-256');
    assert.equal(m[1], sha256(read(name)), docName + ': ' + name + ': the recorded SHA-256 is the file in dist/ (update the document when the build changes)');
  }
  assert.ok(read('dist/index.html').includes('v0.9.0-beta.1 · beta'), 'the page names its version and says it is a beta');
});
