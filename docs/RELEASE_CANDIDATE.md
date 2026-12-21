# Release candidate: M0–M6C integrated on `main`

> **Superseded.** M7 followed, and the beta `v0.9.0-beta.1` is recorded in [RELEASE_v0.9.0-beta.1.md](RELEASE_v0.9.0-beta.1.md). This record is kept as it was.

Owner: Nate. PMO: ChatGPT. The owner accepted M6C at `c381442` on 2026-12-21, and M0–M6C were integrated into `main` the same day. The owner then made one correction directly on `main` (REDUX timing, below). **This is a release candidate, not a release.**
- Nothing is tagged and nothing is deployed.
- The public preview (`preview` branch, the GitHub Pages source) is unchanged at `0a5331c`.

## Identity

| Item | Value |
|---|---|
| Accepted head | `c3814420e018676bc7fbd8256c1613e29dc1eac1`, M6C with the start prompt |
| `main` | fast-forwarded `dd414c9` → `c381442` (87 commits, no merge commits, nothing rewritten), then one commit on top: the owner's REDUX timing correction with this document. The release-candidate commit is the head of `main` (a document cannot name the commit that contains it). |
| `dist/index.html` (the game) | 860,750 bytes, SHA-256 `a86c679fb1a1b454a05c48fe180a201b1052e7b44b281a69d8b634588342262c` (also recorded in docs/M6C_AUDIO_POLISH.md, which the tests check). The accepted `c381442` build was `8d1530d8…`. |
| `dist/visual-lab.html` | SHA-256 `4a8ef74bef5b535d76326474ede3ea484215a99c2c54299ae8fe4b5881bb9291` |
| `dist/m6a-lab.html` | SHA-256 `f21602fd37b171a61e95b2aa3af6e7def33def1767b3425bbb20ceba2fae46a8` |
| `dist/redux-study.html` | SHA-256 `8f1e0e7caf8134b656ea2a6ce41c9b8d50b3f4f4b4b959f2d06a8209a5a0afbd` |
| `dist/redux-candidate.html` | archived build of `bea9240`, SHA-256 `d444bc746349c41491d193c8c7e091ccc145aa0f303ede23970806d2d3aa4b0a` |
| `dist/m1-index.html` | archived build of `8be016b`, SHA-256 `126c552ce13fe27fd65917cb693c7d222dc22d2fa66f0e98c651f1eea6785036` |
| Page label | "M6C candidate build · not a release" |

## Deployment check (before integrating)

Updating `main` deploys nothing:
- **Pages:** GitHub Pages builds from `preview` at `/` ("legacy" build). The only workflow is GitHub's built-in `pages-build-deployment`, which runs only on pushes to that branch.
- **Workflows and hooks:** the repository has no workflow files on `main`, `preview` or the candidate, and no webhooks or rulesets.
- **Protection:** `main` is unprotected.

After the push there was no new Pages build or workflow run: the latest is still `preview` `0a5331c`, from 2026-12-19.

## The integrated stack

Each reviewed head was confirmed unchanged at its branch tip and confirmed as an ancestor of `c381442`. Each PR's base was confirmed to sit under its head. No commit was rebased, squashed or rewritten.

| Milestone | PR | Reviewed head | Base |
|---|---|---|---|
| M0 resource recovery | #2 | `6f581cd` | `main` |
| M1 Classic vertical slice | #3 | `8be016b` | #2 |
| M2A Tankers, Spikers | #5 | `1006159` | #3 |
| Input direction options | #6 | `ae2fe26` | #5 |
| M2B Fuseballs, Pulsars | #8 | `2adace0` | #6 |
| Starfield intermission | #9 | `6d1a13f` | #8 |
| M3A Classic shell | #11 | `fdd04ea` | #9 |
| M3B audio | #13 | `8f6aeb8` | #11 |
| M3C visuals | #15 | `dd17bec` | #13 |
| M4A input and progression | #17 | `5e83453` | #15 |
| M4B suspended runs | #19 | `5befa58` | #17 |
| M5 release readiness | #21 | `e537c0a` | #19 |
| M6A design lab | #23 | `4f4515b` | #21 |
| M6 visual review | #24 | `2b8b74d` | #23 |
| Org rename (maintenance) | — | `bea9240` | #24 |
| M6B production Redux | #25 | `7757dc0` | org rename |
| M6C audio polish | #26 | `c381442` | #25 |

**How the PRs were reconciled:**
- **#2:** GitHub recorded it as merged at its own head `6f581cd`, because its base is `main`.
- **#3–#26:** GitHub cannot show these as merged. Their base branches were not moved, and GitHub refuses to retarget a PR to `main` once `main` contains its head (tried on #3). Each was closed with a comment naming its reviewed head and the integration.
- **Branches:** every review branch is kept, so every reviewed ref still exists.
- **Issues:** the milestone issues (#1, #4, #7, #10, #12, #14, #16, #18, #20, #22) are still open, for the PMO to close or keep.

## Owner correction on `main` (2026-12-21)

**REDUX after ARASHI is complete.** REDUX now starts half a second after the ARASHI sweep finishes, not half a second after it begins: "a half second after ARASHI finishes appearing, not begins". The crack moves with it. Details are in docs/M6C_AUDIO_POLISH.md. No other change was made. Per the owner, this went straight to `main` with no branch.

## Final checks on `main` (the release-candidate head)

| Check | Result |
|---|---|
| `node tools/build.mjs --check` | every page matches its sources; both archived pages match their recorded hashes |
| `node --test tests/` with `ARASHI_UPSTREAM` = pulkomandy/Arashi `9478ac6` | 321 / 321 |
| `tests/browser-smoke.mjs` | Chrome 150: 441 · Firefox 148: 439 · WebKit 17.4 (Playwright 1.45.3): 439 (twice). No console problems, no navigation retries. |
| `tests/release-qa.mjs` | 16 pass, 0 fail in Chrome, Firefox and WebKit |

All automated browsers were muted (`tests/mute.mjs`). Safari was not tested (owner ruling). The repository has no CI, so these are local runs on macOS 12.

The accepted `c381442` itself also passed before the correction: build check, Node 321/321, Chrome smoke 441 and Chrome release QA 16/0. Its remaining runs were stopped when the correction began. Earlier the same day, M6C at `c381442` had passed every engine.

Two harness notes, from the runs on this candidate:
- **WebKit navigation.** In 2 of 6 full WebKit runs, deep into the run, Playwright's WebKit 17.4 never reported the page's 'load' event after a game. It did not reproduce on its own: six reloads after a game each took 50–135 ms with the page working. `gotoPlain()` now retries once and prints the count; the final runs needed none.
- **Wheel pacing check.** It now measures against how long the events actually took to arrive. Firefox delivered them more slowly once (4 ticks over the span, which is correct pacing).


## Remaining risks and open items

Each risk is recorded in its milestone document. None blocks this candidate, but each matters for a release:

1. **Original sound provenance.** The game ships the original Arashi sound samples under the owner's 2026-12-15 decision, treated as covered by the upstream MIT licence. There is no provenance statement for the samples. The risk and the removal path (the authored effects are already built in) are in THIRD_PARTY.md.
2. **Fidelity is not proven against the shipped game.**
   - Source parity with the shipped 1.1.1 binary is unproven. The source is dated Nov 1994–1995; the binary shipped in Sep 1994.
   - Demo recordings 132 and 135 diverge and are unresolved. Demo 129 matches real 1.1.1 footage.
   - Uncertain rules are listed in docs/M1_FIDELITY.md through docs/M2B_FIDELITY.md.
3. **Mouse feel and menu frame rate.**
   - The owner noted on 2026-12-20 that the mouse feels "a little janky, not a big deal". On 2026-12-21 he called the menu frame rate "bad".
   - Both have one cause: the page redraws only when the game steps, at the original's 20 steps a second. The menus, the logo sweep and gameplay are therefore shown at 20 frames a second.
   - Measured on the main menu in Chrome at 1440×900, 2× scale: about 8 ms per backdrop-and-logo draw, plus 2 ms for the lettering. M6B and M6C measure the same.
   - Not changed: drawing between steps is a presentation change that needs its own owner decision. The game's 20-step timing must not change either way.
4. **Owner points recorded as open in M5.** These were never closed in the repository:
   - the M1 play-feel assessment (docs/M1_FIDELITY.md)
   - the autofire tables
   - the default mouse direction. M6B ships Rotary (moving right moves the ship right along the bottom) after the owner's playtests, but no ruling is written down.
5. **Browsers and devices.**
   - Real Safari is not tested (owner ruling). `tests/safari-check.mjs` still targets the M5 options window, which no longer exists.
   - Automation gaps: pointer lock is never granted to headless Chrome or WebKit, and WebKit's automated mouse moves carry no movement. Gamepads are tested with a simulated pad only.
   - Not tested at all: screen readers, physical gamepads, spinners or trackballs, phones and touch. There are no touch controls.
6. **Old automation WebKit.** WebKit is Playwright 1.45.3's frozen macOS 12 build, 17.4, run from a scratch install. It occasionally fails to report a page load late in the long smoke run (see the harness notes above). Real Safari is not tested.
7. **Sound is checked by decision, not by ear.** The automated runs record what the engine decides and starts, through a muted output. Loudness and feel are the owner's playtest judgement (accepted for M6C).
8. **Suspended runs and future changes.** Any later change to `src/core` or `src/data` makes stored suspended runs unresumable; such a build refuses them with a reason.
9. **Storage races without Web Locks.** In a browser without Web Locks, two tabs could still race on a suspended run (M5 persistence review). Every engine tested here has Web Locks.
10. **Photosensitivity.** Reduce motion and Reduce flashing are not a certification.
11. **The preview is behind `main`.** `preview` (Pages) still serves an older promotion. Updating it, or changing the Pages source, is a separate deployment decision.

## For a release (each step only on explicit authorisation)

These steps follow the M5 release checklist:
1. Change the page label in `tools/page.html`, rebuild, rerun every check above, and record the new hashes. That commit is the release identity.
2. Tag it. The tag name is the owner's choice. `git archive <tag>` rebuilds `dist/` byte for byte.
3. Decide on deployment (Pages source, URL) and record the deployed hashes.
4. Release notes: the sound provenance risk; not photosensitivity-certified; no touch controls; suspended runs do not carry over builds that change game rules or data.
