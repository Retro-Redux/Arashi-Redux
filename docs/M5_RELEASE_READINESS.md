# M5 — Release readiness and human playtest candidate (issue #20)

**Status: playtest candidate, not a release.** Nothing here certifies the game for release. That needs the owner's own play and device review (the checklist below) and a separate release authorisation. Nothing was merged, deployed or published. `main`, `preview` and the review branches are untouched.

## Candidate identity

> Organization rename maintenance: the hashes below pin the rebuilt pages with the current source URL. The original M5 candidate and the dated QA results remain historical at their original commit; the hosted-check label in the copied evidence identifies the new address without claiming a new hosted check. No preview was redeployed for this rename.

| Item | Value |
|---|---|
| Base | accepted M4B `5befa584400f77e6cc7c412d704fc4c948cb3d25` (draft PR #19) |
| Branch | `feature/m5-release-readiness` (draft PR, stacked on #19) |
| Candidate commit | the head of that PR; the exact SHA is in the PR description and the handoff comment on issue #20. A document cannot name the commit that contains it. |
| `dist/index.html` | 674,306 bytes, SHA-256 `21fe4ef2e8c41d4514e7c11698d4f24b54289961aa9e96a6fb91a114fe3193f9` |
| `dist/visual-lab.html` | 261,319 bytes, SHA-256 `4a8ef74bef5b535d76326474ede3ea484215a99c2c54299ae8fe4b5881bb9291` |
| Development preview (unchanged) | `preview` `bf4659fcc26aac11aad1114de2d2c13b50b3fd84` serves the M4B build: `index.html` = `candidate.html` SHA-256 `906dea1b…c2ddf1`, `visual-lab.html` `14a6d4b3…cfffb53` (checked over HTTPS on 2026-12-15) |

`tests/m5.test.mjs` fails if the two hashes above stop matching `dist/`, so this table cannot silently go stale. The page footer reads "M5 candidate build · not a release".

## Summary

- **Automated results.** Node 238/238. Both pages rebuild byte for byte. The browser smoke passes in Chrome, Firefox and WebKit, from `file://` and over HTTP (counts in the matrix).
- **Shell defects found and fixed.** Four, each with regression tests:
  1. Keyboard focus could leave the modal options window.
  2. Blocked storage was silent.
  3. Settings that could not be stored, and unreadable stored data, were silent.
  4. Each page made an automatic `/favicon.ico` request.
- **Not changed.** Game rules, data, timing, scoring, audio, visual defaults and settings.
- **Real Safari 17.6** is installed and automatable. Only the checks that need no visible window could run, because the Mac's screen was locked. Drawing, play and suspend/resume in real Safari are on the owner checklist, with a script ready to re-run.
- **Not done and not claimed:** real devices (rotary mouse, trackball or spinner, gamepad, phone), screen readers, play feel. The audio provenance gap and photosensitivity remain open as before.

## Test matrix

Pass = automated check passed. Not tested = no check run. Owner = needs a person, listed in the checklist.

| Area | Chrome 150.0.7871.125 | Firefox 148.0.2 | WebKit 17.4 (Playwright) | Safari 17.6 (real, WebDriver) | Real devices |
|---|---|---|---|---|---|
| Browser smoke, `file://` (`tests/browser-smoke.mjs`) | pass, 213 checks | pass, 211 checks | pass, 211 checks¹ | not run² | — |
| Browser smoke, `http://127.0.0.1` (`ARASHI_BASE`) | pass, 213 checks⁴ | pass, 211 checks | pass, 211 checks¹ | — | — |
| Release QA (`tests/release-qa.mjs`): environment, layout ×9 sizes, modal focus, M4B→M5 suspend compatibility | pass, 17/17 | pass, 14/14 | pass, 14/14 | — | — |
| Page loads, storage, `inert`, Web Audio, secure context | pass | pass | pass | pass | owner |
| Web Locks (cross-tab suspend lock) | available | available | available | available | — |
| Keyboard play (move, fire, zap, pause, menus) | pass | pass | pass | not run² | owner |
| Mouse steering by drag | pass | pass (captured) | not verifiable¹ | movementX reported (pass); play not run² | owner: rotary mouse, trackball |
| Pointer capture (pointer lock) | not granted headless | pass | not granted headless | not run² | owner |
| Gamepad (simulated `getGamepads`) | pass | pass | pass | — | owner: physical pad |
| Spinner / trackball | — | — | — | — | not tested (no hardware) |
| Settings, remapping, presets, reset | pass | pass | pass | — | owner |
| Pause on blur, hidden tab, pad loss; auto-resume | pass | pass | pass | — | owner |
| Persistence: settings, scores, saved games, progress | pass | pass | pass | — | owner |
| Suspended runs: suspend, resume, discard, replace, two tabs, damaged records, commit failures | pass | pass | pass | suspend/resume not run² | owner |
| Storage isolation (one key per store; suspend never touches the others) | pass | pass | pass | — | — |
| Failure messages (storage refused, unreadable data, storage blocked) | pass | pass | pass | — | — |
| Modal options window keeps keyboard focus | pass | pass | pass (Option+Tab)³ | not run² | owner: screen reader |
| Responsive layout, 9 window sizes 360–1920 px | pass | pass | pass | narrow window: not run² | owner: actual phone |
| Visual lab page | pass | pass | pass | — | — |
| No requests beyond the page | pass | pass | pass | — | — |
| Screen reader (VoiceOver, NVDA) | — | — | — | — | not tested |
| Touch play on a phone | — | — | — | — | not supported (no touch controls; not in scope) |
| Hosted preview (read only, `--hosted`) | pass: serves the M4B build (SHA-256 `906dea1b…c2ddf1`), runs and draws | — | — | — | — |

1. Playwright's WebKit sends mouse moves with `movementX`/`movementY` = 0, so nothing can steer from them. The smoke marks mouse steering "not verifiable" there; the button checks still run. Real Safari 17.6 does report `movementX` for the same kind of moves (50, 100 px), so this is an automation limit, not a Safari defect.
2. Real Safari ran through `safaridriver` while the Mac's screen was locked. The automation window was hidden (`document.hidden`), so the page got no animation frames and nothing could step or draw. `tests/safari-check.mjs` stops with exit code 3 and says so. Run it again on an unlocked Mac to cover drawing, keys, drag, suspend/resume and a narrow window.
3. Safari moves Tab only between text fields and lists unless "Press Tab to highlight each item" (Safari settings, Advanced) or macOS keyboard navigation is on; Option+Tab reaches every control. The checks use Option+Tab there.
4. One earlier Chrome HTTP run, made while a WebKit run shared the machine, timed out once in the new M5 section: the title was still paused after Resume. The same run alone passed, and the failure did not come back. It is recorded in `docs/evidence/m5/results.txt`.

Chrome and Firefox counts are the M4B baselines (202, 200) plus 11 new M5 checks; Firefox's own count is 2 lower than Chrome's, as before. WebKit's 211 omits the 2 drag-steering checks (footnote 1).

## Shell defects fixed in M5

| # | Defect, as demonstrated | Fix | Regression checks |
|---|---|---|---|
| 1 | The options window is a modal dialog (`aria-modal`), but Tab past the last control, or Shift+Tab from Start, put focus on the playfield canvas behind it. Shown by `tests/release-qa.mjs` on the M4B build in Chrome ("outside: screen") and in WebKit. | While the window is up, the canvas is `inert`. One helper (`showOverlay`) now shows and hides the window everywhere it was done by hand. Start and Resume make the canvas live and focus it as before. | Smoke: Tab ×(stops+3) and Shift+Tab never reach the canvas; inert while paused; live after Start and Resume. Release QA: Shift+Tab then Tab ×150. |
| 2 | With storage blocked (the `localStorage` getter throws: some privacy settings and embedded contexts), the page silently used memory only. The player was not told that settings, scores, progress and saved games would be lost. | A notice line (`#storage-note`) at the top of the options window says so. Suspend run was already refused with its reason. | Smoke: a context with storage blocked shows the notice and still runs the title and pause. |
| 3 | A settings change that could not be stored (storage full or refused) was silently lost on reload. Unreadable stored data was set aside as `….corrupt` and replaced with defaults, without a word. | The same line names settings that could not be stored, and which stored data (settings, scores and saved games, progress) was unreadable and set aside. It clears once the cause is gone. | Smoke: refused settings write → notice, then cleared after a good write; unreadable progress → notice, text kept aside; readable again → no notice. |
| 4 | Each page made the browser's automatic `/favicon.ico` request: a 404 and a console error over HTTP, and a request beyond the page itself. | `<link rel="icon" href="data:,">` in both pages, so no request is made. The visual lab gains only this line. | Release QA: the local server logs every 404, and none are expected. Node: the build test allows only `data:` links. |

Also, as packaging fixes rather than shell defects:
- `.gitattributes` keeps LF line endings in every checkout (`* text=auto eol=lf`, `*.png binary`). Before it, a Windows checkout with `core.autocrlf=true` would have rebuilt different bytes and failed `build.mjs --check`. Renormalising changed no tracked file.
- The page title and footer name the M5 candidate.

Nothing in `src/core`, `src/data`, `src/audio` or `src/render` changed. In `src/app/main.mjs` only the window and notice code changed. A run suspended by the accepted M4B build resumes in this build to the identical state (release QA, all three engines).

## Persistence review

- **Storage keys.** One per store: `arashi-redux.settings.v6`, `.records.v1` (score tables and the original saved games), `.progress.v1`, `.suspend.v1.arcade`, `.suspend.v1.practice`. Unreadable text is kept under `<key>.corrupt`. Older settings keys v2–v5 are read once and left for older builds on the same site. Nothing is sent anywhere.
- **Non-atomic fallback.**
  - With Web Locks, every suspended-run change in every tab of a profile is serialised. Each change acts only on the record the player was shown.
  - Without Web Locks, the in-page queue still serialises one tab. Two checks of the expected text (before the rebuild and just before the write) narrow the race between tabs, but cannot exclude another tab writing between this tab's last read and its own write.
  - All four engines tested here have Web Locks, including real Safari 17.6 and WebKit from `file://`. The gap remains for browsers without them.
- **Fail-closed loss risk.**
  - If a suspend's write and its undo both fail to confirm, the live run is closed without being stored, so it can never be played twice. That is the one path that loses a run.
  - A resume that cannot confirm the record was taken out is not played; the record is put back where possible.
  - These paths were reached by replacing storage methods in tests, not seen in a real browser.
- **Checkpoint compatibility.**
  - Records are format 2 and carry a fingerprint of the game data and of the full game state. A build whose rules or data differ refuses them with a reason and keeps them for the player to discard.
  - M5 changed no rule or data: M4B records resume (tested).
  - Format 1 records (the first M4B review build only) show as "another version".
  - **Any future change to `src/core` or `src/data` will make existing suspended runs unresumable.** A release note should say so.
- **Reset behaviour.**
  - "Reset Arcade progress" changes only the highest level completed. "Reset statistics" changes only the statistics. Neither touches scores, saved games, suspended runs or settings (smoke-tested).
  - "Restore default controls" and "Default look" change only their own settings.
  - There is no "erase everything" button. Clearing the site's data in the browser removes it all.
  - A suspended run made before a progress reset keeps its level; finishing levels afterwards counts as usual.
- **Statistics.** A suspended run counts in the statistics only when it finally ends. A run discarded while suspended is never counted (as documented in M4B).

## Packaging and reproducibility

- **Corresponding source.** `src/` (ES modules), `src/data/arashi-data.json` and `arashi-sounds.json` (generated by `tools/extract-game-data.mjs` from the pinned upstream `STORM.rsrc`), `tools/page.html` and `tools/lab.html`, `tools/build.mjs`, `LICENSE` (GPL v2), `research/ARASHI-LICENSE.txt` (MIT). The build is dependency-free: Node only.
- **Build:** `node tools/build.mjs`. **Check:** `node tools/build.mjs --check`.
- **Reproduced.**
  - `git archive 5befa58` into an empty folder, `dist/` deleted, rebuilt with Node 20.20.2 and with Node 24.14.1: byte-identical to the committed pages (SHA-256 above for M4B; the same method applies to the candidate).
  - `tests/m5.test.mjs` checks that two builds are identical, that no build input contains CR, and that `.gitattributes` forces LF.
- **Self-contained.** One HTML file each, no external scripts, styles, fonts or images, and no network APIs in the script (`fetch`, XHR, WebSocket, beacons and workers are absent; tested). The only URLs are links in the credits.
- **Notices in each page.** Full MIT text of the original Arashi; full GPL v2 text; the ArashiJS credit pinned at `cb8c908`; the upstream revision `9478ac6`; where the source is (`github.com/Retro-Redux/Arashi-Redux`). THIRD_PARTY.md lists every import.
- **Provenance caveats (unchanged, not cleared).**
  - **Original sound samples.** They ship under the owner's decision of 2026-12-15 that the upstream MIT licence covers them. The upstream README names only the code, no file says who made the samples, FallYell is a voice of unknown origin, and the 1.1.1 ReadMe allowed only non-profit distribution. The removal path is in THIRD_PARTY.md. **This provenance issue is not cleared.**
  - **Resource version.** It is 1.1d2. SPCE, CLOT, GNRL, TEXT 2128 and SKIT match the shipped 1.1.1, but parity between the source and the shipped binary is not proven in general (M0).
- **Photosensitivity.** The reduced-flashing modes limit full-screen flashes and are measured by `tools/flash-report.mjs`. **The game is not certified photosensitivity-safe**; the page says so under Display.
- **Visibility.** The repository is public (GitHub reports `visibility: public`), and the Pages development preview at `https://retro-redux.github.io/Arashi-Redux/` was publicly reachable during M5 QA; the organization has since moved to the address shown.

## Integration audit: main through M4B

The stack is strictly linear. Every head is an ancestor of the next, no branch is behind its base, and nothing is merged (checked 2026-12-15 against `origin`):

| PR | Branch | Head | Base | Commits on top of base |
|---|---|---|---|---|
| — | `main` | `dd414c9b40b7498bce33d58844064ea3153620a1` | — | 2 |
| #2 | `research/m0-original-resource-recovery` | `6f581cd974ccde1b9df4a7b277176bd3b47b5891` | `main` | 20 |
| #3 | `feature/m1-classic-vertical-slice` | `8be016b6814604ffddb66b7b69d90f63647e5c54` | #2 | 1 |
| #5 | `feature/m2a-tankers-spikers` | `1006159a4c3df9216b69db5ed48d47559e5603be` | #3 | 3 |
| #6 | `feature/input-direction-options` | `ae2fe262ad5156f76c5785decdcdaa3a78e3bb5e` | #5 | 1 |
| #8 | `feature/m2b-fuseballs-pulsars` | `2adace03def9d1db88ed523676e9f34453cd51f4` | #6 | 1 |
| #9 | `feature/m2b-starfield-intermission` | `6d1a13f29982fc5ef4f839d04e6edfe74913fd6c` | #8 | 1 |
| #11 | `feature/m3a-classic-shell` | `fdd04ea6a9df74be499e71f3b04ee645aaefd3aa` | #9 | 2 |
| #13 | `feature/m3b-audio` | `8f6aeb861bd225716b708b88c4f9ebce1f3331f4` | #11 | 2 |
| #15 | `feature/m3c-visuals` | `dd17becdd98f5aaf827c77ac695d57cd4a8b2cef` | #13 | 2 |
| #17 | `feature/m4a-input-progression` | `5e834535e61dbc2d1c4a91192a33e75554632c13` | #15 | 2 |
| #19 | `feature/m4b-suspend-resume` | `5befa584400f77e6cc7c412d704fc4c948cb3d25` | #17 | 2 |
| M5 | `feature/m5-release-readiness` | candidate (PR description) | #19 | 1 |

**Obstacles.**
1. **Stacked bases.** Each PR's base is the branch before it, so GitHub's merge button on any PR but #2 would merge into a feature branch, not `main`.
2. **Squash or "Rebase and merge" would rewrite every SHA.** The later PRs would then carry duplicate commits. The pinned SHAs that docs, fixtures and the preview cite (for example "recorded from 8be016b", "pinned to 5befa58") would no longer be on `main`. Do not use either.
3. **`preview` must not go into `main`.** It is a line of promotion merges that adds Pages copies at the root (`index.html`, `candidate.html`, `visual-lab.html`, `PREVIEW.md`, `.nojekyll`).
4. **Open owner gate inside the stack.** M1's play-feel assessment (docs/M1_FIDELITY.md, "Owner assessment requested") and the default mouse direction (docs/INPUT_DIRECTION.md) are still open. `dist/m1-index.html` is kept for that assessment.
5. **No CI.** The repository has no workflows; every result here is a local run.
6. **Pages.** Pages builds from `preview` (legacy build, public). Changing its source is a deployment decision, outside this task.

There are no content conflicts: `main` is an ancestor of the candidate, so integration is a fast-forward.

**Proposed plan (owner/PMO to execute after acceptance; nothing here was run).**
1. **Freeze.** No further commits to the stack. Confirm every head with `git ls-remote origin` against the table above, plus the M5 candidate SHA.
2. **Verify the candidate.**
   - `git merge-base --is-ancestor dd414c9b40b7498bce33d58844064ea3153620a1 <candidate>` must succeed.
   - `node tools/build.mjs --check`, `node --test tests/`, and the browser smoke must pass.
   - The `dist/` hashes must equal the table at the top.
3. **Integrate by fast-forward (recommended).**
   - Run `git push origin <candidate>:main`. Git refuses anything but a fast-forward without `--force`; never add it.
   - This keeps every reviewed SHA exactly and adds no merge commits.
   - GitHub then marks #2 merged (its head is in its base). The stacked PRs (#3 … M5) keep feature-branch bases. Close them with a note "included in main at `<candidate>` by fast-forward", or retarget each to `main` in order (#3, #5, #6, #8, #9, #11, #13, #15, #17, #19, M5) and check how GitHub shows them; behaviour on retargeting was not tested here.
4. **Alternative: GitHub merges in order.** Merge #2 into `main` with "Create a merge commit", retarget #3 to `main`, merge with a merge commit, and so on to M5. This keeps every SHA as a parent but adds 12 merge commits. Never squash or rebase.
5. **After integration.** Leave `preview` and the Pages source as they are until a deployment is separately authorised. Keep the review branches until the owner says they can go.

## Owner playtest checklist (Nate)

Use the candidate page (`dist/index.html` from the PR branch, opened from disk, or served locally with `python3 -m http.server --directory dist`). A preview URL, if the PMO promotes one, works too. Mark each line pass, fail (with a note) or not tried. Items marked ★ cannot be checked automatically at all.

**Hardware and play feel**
- [ ] ★ Rotary mouse (the original default, right = clockwise): steer for a few levels; does Medium feel right? Try Low/High and Directional. Decide the default (docs/INPUT_DIRECTION.md).
- [ ] ★ Trackball or spinner, if you have one: steering with the rotary setting; nothing drifts when it is still.
- [ ] Mouse drag without capture (hold the left button and drag) and with capture (after Start). Escape releases the pointer and pauses.
- [ ] Keyboard: Modern preset (arrows/A D, Space, E, P) and Original preset (Z, Shift, comma, Space); rebind one key, reload, still bound.
- [ ] ★ Physical gamepad: stick and D-pad move, A fires, X zaps, Start pauses; unplug it in play (pauses); plug a second pad in (the new one's held buttons are ignored until released); menus and name entry by pad.
- [ ] ★ Play feel at 20 steps per second: fire rate, shot and enemy speeds against your memory of the original (M1 assessment).
- [ ] ★ Sound: original sounds at a comfortable volume; mute, volume keys, the new effects set.

**Safari and other browsers**
- [ ] ★ Real Safari 17.6 on this Mac, unlocked: open the page, play a level by keys and by mouse, suspend and resume. Or run `node tests/safari-check.mjs` while the screen is unlocked (it needs Develop > Allow Remote Automation, which is already on). Note Safari's Tab setting (footnote 3).
- [ ] Chrome and Firefox: one full game to game over and name entry; the score is kept after a reload.

**Phone-width and accessibility**
- [ ] ★ An actual phone: the options window opens and scrolls, nothing is cut off, Start reaches the title. (No touch controls exist, so play on a phone is not expected; say if it should be a future item.)
- [ ] Keyboard only: Tab (Option+Tab in Safari) through the options window; focus is always visible and never goes behind the window; Escape pauses, Resume works.
- [ ] ★ Screen reader (VoiceOver: Cmd+F5): the window is announced as a dialog with its heading; buttons and settings have names; status messages are read. Not tested at all so far; report what you hear.
- [ ] ★ Reduced flashing: with the system's reduced motion on, no full-screen flashes. This is not a safety certification.

**Suspend and resume by hand**
- [ ] Play Arcade to level 2 or 3, pause, Suspend run; close the tab; reopen; "Resume suspended run"; Resume: same level, score, enemies; it is no longer listed.
- [ ] Suspend a Practice run too: both are listed, each resumes into its own mode.
- [ ] Two tabs: resume in one, then try in the other (it says the run is gone).
- [ ] Discard asks first; Cancel changes nothing.
- [ ] Save game (original) still works beside Suspend run.

**Decisions to record (not blockers for the candidate, but for a release)**
- [ ] Default mouse direction. Autofire score tables (shared or separate).
- [ ] Accept or waive the M1 play-feel assessment.
- [ ] Confirm the original-sound decision stands with its recorded risk.
- [ ] Authorise (or not) integration into `main`, a release label, and a deployment.

## Outstanding blockers to a release

1. The owner's manual play and device review (the checklist) is not done.
2. Owner decisions still open: default mouse direction, autofire tables, the M1 play-feel assessment.
3. Real-Safari play, drawing and suspend/resume are unverified (screen locked during the run).
4. Untested: screen readers, physical gamepads, spinners or trackballs, an actual phone.
5. Original sound provenance remains a recorded risk under the owner's decision; it is not cleared.
6. Photosensitivity is not certified.
7. A release build needs its label changed from "M5 candidate build · not a release". That changes the page hash: rebuild, rerun the checks, and record the new identity.

## Release checklist (after owner acceptance and authorisation only)

1. The owner records acceptance of the checklist and the open decisions on issue #20 (or a release issue).
2. The PMO confirms the candidate SHA and the `dist/` hashes; `node tools/build.mjs --check`, the Node suite and the browser smoke pass on that SHA.
3. Integrate into `main` by the plan above (fast-forward preferred).
4. If a release label is wanted: change the title and footer in `tools/page.html`, rebuild, rerun all checks, record the new hashes here, and commit. That commit is the release identity.
5. Tag it only when authorised (name chosen by the owner). The tag is the complete corresponding source: `git archive <tag>` rebuilds `dist/` byte for byte.
6. Distribute `dist/index.html` (and `dist/visual-lab.html` if wanted) with a pointer to the tagged source. LICENSE and THIRD_PARTY.md go with any copy of the source.
7. Deploy (Pages source, URL) only on explicit authorisation. Record the deployed hashes against step 4.
8. Release notes: the sound provenance risk, "not photosensitivity-certified", no touch controls, and that suspended runs do not carry over builds that change game rules or data.

## Evidence and how to reproduce

- **Node:** `ARASHI_UPSTREAM=<pinned upstream clone> node --test tests/` (238 tests; `tests/m5.test.mjs` is new).
- **Build check:** `node tools/build.mjs --check`.
- **Browser smoke:** `NODE_PATH="$(npm root -g)" node tests/browser-smoke.mjs chrome|firefox [shots-dir]`. For HTTP: `python3 -m http.server 8123 --bind 127.0.0.1 --directory dist`, then `ARASHI_BASE=http://127.0.0.1:8123/ …`.
- **WebKit on macOS 12.** Current Playwright (1.59.1) refuses WebKit there. Playwright 1.45.3, installed in a scratch folder and not a project dependency, runs its frozen macOS 12 WebKit build (17.4): `PLAYWRIGHT_BROWSERS_PATH=<dir> NODE_PATH=<scratch>/node_modules node tests/browser-smoke.mjs webkit`.
- **Release QA:** `NODE_PATH=… node tests/release-qa.mjs chrome|firefox|webkit [out-dir] [--hosted=URL]` writes `<engine>-release-qa.json` with every result.
- **Real Safari:** `node tests/safari-check.mjs [shots-dir]`.
- **Screenshots** in `docs/evidence/m5/`, each file named by engine and window size:
  - the options window at 1366×768 and 390×844, and the playfield just after Start at 844×390 (the title is still dark at that moment), in Chrome, Firefox and WebKit;
  - the storage notice (`firefox-60-storage-notice.png`).
  - There is no real-Safari screenshot: with the screen locked, Safari's screenshot of the hidden window is entirely black.
- **Results files:** `docs/evidence/m5/*-release-qa.json` and `docs/evidence/m5/results.txt` (the final summary lines of every run).
