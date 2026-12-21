# Release record: Arashi Redux v0.9.0-beta.1 (beta)

Owner: Nate. PMO: ChatGPT. On 2026-12-21 the owner approved M7 at `1dcf8b4` and declared Arashi Redux
**beta complete**. This is a **beta**, not a 1.0 release:
- Nothing is deployed.
- The public preview (`preview` branch, the GitHub Pages source) is unchanged at `0a5331c`.
- No GitHub release is published; the tag below is the record.

## Identity

| Item | Value |
|---|---|
| Tag | `v0.9.0-beta.1`: an annotated tag on the release commit, the head of `main` once this record was committed. A document cannot name the commit that contains it; the tag and the pull request comments name it. |
| Accepted head | `1dcf8b4024d6e7944e67df209dc942d8dd966684`: M7 with the owner's playtest fixes (PR #27) |
| `main` | fast-forwarded `98f4bdc` → `1dcf8b4` (3 commits: `d1bbcb3`, `5adcbca`, `1dcf8b4`; no merge commit, nothing rewritten), then one release commit: the version label, this record, CHANGELOG, README, THIRD_PARTY |
| `dist/index.html` (the game) | 911,549 bytes, SHA-256 `d4c952139e685edd1ea3921353ae6090d0f85f544b8402e03eda18a1999923c9` |
| The accepted build it comes from | `1dcf8b4`: 911,557 bytes, SHA-256 `78acde99d6c2cfb304cd4cb1276fb0a3972c6e7a0a85246fb38e4331eeeaa804`. The two differ in exactly three lines of text: the `<title>` ("Arashi Redux v0.9.0-beta.1 (beta)"), the footer label ("v0.9.0-beta.1 · beta", was "M7 candidate build · not a release") and the build's header comment. No code, data, style or behaviour differs. |
| `dist/visual-lab.html` | unchanged: SHA-256 `4a8ef74bef5b535d76326474ede3ea484215a99c2c54299ae8fe4b5881bb9291` |
| `dist/m6a-lab.html` | unchanged: SHA-256 `f21602fd37b171a61e95b2aa3af6e7def33def1767b3425bbb20ceba2fae46a8` |
| `dist/redux-study.html` | unchanged: SHA-256 `8f1e0e7caf8134b656ea2a6ce41c9b8d50b3f4f4b4b959f2d06a8209a5a0afbd` |
| `dist/redux-candidate.html` | archived build of `bea9240`: SHA-256 `d444bc746349c41491d193c8c7e091ccc145aa0f303ede23970806d2d3aa4b0a` |
| `dist/m1-index.html` | archived build of `8be016b`: SHA-256 `126c552ce13fe27fd65917cb693c7d222dc22d2fa66f0e98c651f1eea6785036` |

`tests/m5.test.mjs` checks that the game page in `dist/` is the one recorded here. `node tools/build.mjs --check`
confirms that every page is what the sources at the tag produce, byte for byte.

**Playing it.** Open `dist/index.html` from the tag in a desktop browser; it is one self-contained file
and needs no server or network. A pinned link to the tagged file (raw.githack, by commit) is in the PR #27
comment and in the owner's report. It is a convenience mirror of the repository file, not a deployment.

## What the beta contains

The whole of the original Arashi as recovered (M0–M3A), with its sounds (M3B), the owner-approved Classic
and Redux presentation (M3C, M6), modern input and progress (M4A), suspended runs (M4B), the vector main
menu and settings (M6B), menu sounds (M6C) and smooth presentation (M7). [CHANGELOG.md](../CHANGELOG.md)
lists it by milestone; each milestone document has the detail.

**Approved defaults, unchanged by the release commit.** First launch opens the start prompt, then the
main menu:
- Display: Classic gameplay with the Dynamic background; menus in Redux appearance A (Spectral) on black;
  title B (Arashi Redux).
- Presentation: Smooth (no stored setting; F9 and F10 are development diagnostics).
- Sound: the original Arashi sounds.
- Controls: Rotary mouse steering; Modern keys; autofire off; manual resume.
- Progression: Arcade progress remembered.

## Integration

- **Pull requests.**
  - **#27 (M7)**, base `main`: GitHub records it as merged once `main` contains its head.
  - **#2–#26:** reconciled at the M0–M6C integration (docs/RELEASE_CANDIDATE.md). #2 is merged; #3–#26 are
    closed with their reviewed heads named, because GitHub cannot retarget them to a `main` that already
    contains them.
  - No pull request remains open.
- **Branches:** every review branch is kept, so every reviewed ref still exists.
- **Issues:** the milestone issues #1, #4, #7, #10, #12, #14, #16, #18, #20 and #22 are closed as completed.
  Each closing comment names its milestone's reviewed head and this beta.
- **Deployment check:** pushing `main` and the tag deploys nothing. Pages builds only from `preview`, the
  repository has no workflow files, and no Pages build or workflow ran after the push (the latest Pages
  build is still `preview` `0a5331c`, 2026-12-19).

## Final checks (on the release commit)

| Check | Result |
|---|---|
| `node tools/build.mjs --check` | every page matches its sources; both archived pages match their recorded hashes |
| `node --test tests/` with `ARASHI_UPSTREAM` = pulkomandy/Arashi `9478ac6` | 339 / 339 |
| `tools/m7-pairing-audit.mjs` | game state unchanged with identity watching; ship preview 0 wrong in 12,999 steered steps; 0 wrong and 0 missed pairs for every kind |
| `tests/browser-smoke.mjs` (Smooth, the default) | Chrome 150: 441 · Firefox 148: 439 · WebKit 17.4 (Playwright 1.45.3): 439. No console problems, no navigation retries |
| `tests/release-qa.mjs` | 16 pass, 0 fail in Chrome, Firefox and WebKit, including a run suspended by the accepted M4B build resuming to the same state |
| `tests/m7-browser.mjs` | Chrome 89, Firefox 71, WebKit 85 checks. The count varies by one in Firefox: the "many more pictures" check runs only when drawing is fast enough there (72 on the accepted build) |

All automated browsers were muted (`tests/mute.mjs`). Safari was not tested (owner ruling). The
repository has no CI, so these are local runs on macOS 12.

## Known limitations

Recorded so that the beta's users and the next milestone see them. None blocks the beta.

**Rights and provenance**
1. **Original sound provenance.** The original sound samples are shipped under the owner's 2026-12-15
   decision, treated as covered by the upstream MIT licence. There is no provenance statement for the
   samples. THIRD_PARTY.md has the risk and the one-change removal path (the authored effects are built in).
2. **Original resource version.** The recovered resources are version 1.1d2. The ones the game uses are
   byte-identical to the shipped 1.1.1 application (docs/M0_VALIDATION.md).

**Fidelity**
3. **Not proven against the shipped game.**
   - Source parity with the shipped 1.1.1 binary is unproven: the source is dated Nov 1994–1995, the
     binary shipped Sep 1994.
   - Demo recordings 132 and 135 diverge and are unresolved. Demo 129 matches real 1.1.1 footage.
   - Uncertain rules are listed in docs/M1_FIDELITY.md through docs/M2B_FIDELITY.md.
4. **Owner points never closed in the repository:** the M1 play-feel assessment, the autofire tables, and
   a written ruling on the default mouse direction. Rotary ships, after the owner's playtests.

**Presentation (M7)**
5. **Real high-refresh displays are untested.** 120/144/240 Hz were tested with a display clock driven at
   those rates. Real GPU compositing may cost more; the cadence then draws every second frame, evenly,
   and never fewer pictures than 20 Hz. F10 shows the pacing on the player's own screen.
6. **Only mouse steering is previewed between steps.** Keys, gamepad, new shots and zaps take effect at
   the next game step, as in the original. The logo sweep, lightning and REDUX sizzle are 20 Hz step
   events.
7. **Power.** Drawing at the display rate uses more power than 20 Hz.

**Browsers, devices and accessibility**
8. **Browsers tested:** Chrome, Firefox, and WebKit 17.4 (Playwright's frozen macOS 12 build).
   - Real Safari is not tested (owner ruling). `tests/safari-check.mjs` still targets the M5 options
     window, which no longer exists.
9. **Automation gaps:**
   - Pointer lock is never granted to headless Chrome or WebKit.
   - WebKit's automated mouse moves carry no movement.
   - Playwright's Firefox moves do not give usable mouse-to-ship times (docs/M7_PRESENTATION.md). The
     preview is checked directly instead.
   - Gamepads are tested only with a simulated pad.
10. **Not tested at all:** screen readers, physical gamepads, spinners or trackballs, phones and touch.
    There are no touch controls.
11. **Photosensitivity.** Reduce motion and Reduce flashing are not a certification.
12. **Sound is checked by decision, not by ear.** The automated runs record what the engine decides and
    starts, through a muted output. Loudness and feel were the owner's playtest judgement.

**Saved data**
13. **Suspended runs do not survive rule or data changes.** Any later change to `src/core` or `src/data`
    makes stored suspended runs unresumable; such a build refuses them with a reason.
14. **Storage races without Web Locks.** In a browser without Web Locks, two tabs could still race on a
    suspended run. Every engine tested here has Web Locks.

**Publishing**
15. **The public preview is behind `main`.** `preview` (Pages) still serves an older promotion. Updating
    it, or changing the Pages source, is a separate deployment decision.

## Deferred work

Approved in principle in the project direction (README), or raised during milestones, and not in the beta:
- **Modes:** Enhanced and Endless modes. Classic and Practice ship.
- **Level editor:** approved, deferred until the main engine is complete.
- **Audio:** an optional electronic soundtrack and positional effects.
- **Display:** fullscreen control in the game's own menus (the browser's fullscreen works) and CRT/phosphor
  options.
- **Input:** touch controls; validation on spinners, trackballs and physical gamepads.
- **Testing:** real Safari, screen readers and real high-refresh displays.
- **Fidelity:** a footage or emulator comparison against the shipped 1.1.1; resolving demos 132 and 135.
- **Publishing:** a refreshed public preview or another deployment, and the 1.0 release. Each needs its
  own authorisation.

## For a 1.0 release (each step only on explicit authorisation)

1. Settle or accept the provenance and fidelity items above.
2. Change the page label in `tools/page.html`, rebuild, rerun every check above, and record the new
   hashes. That commit is the release identity.
3. Tag it.
4. Decide on deployment (Pages source, URL) and record the deployed hashes.
5. Write release notes: the sound provenance risk; not photosensitivity-certified; no touch controls;
   suspended runs do not carry over builds that change game rules or data.
