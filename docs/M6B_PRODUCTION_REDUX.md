# M6B — production Redux integration

Owner: Nate. PMO: ChatGPT. Implementation candidate for PMO review and owner acceptance; **not merged, not deployed**. The public preview (`preview` branch, PMO-managed) is unchanged.

## Identity

| Item | Value |
|---|---|
| Branch | `feature/m6b-redux-integration`, from `maintenance/retro-redux-org-rename` `bea9240213a6befba1784f3dce246b80414d7fac` (which sits on draft PR #24 `2b8b74d` → #23 `4f4515b` → #21 `e537c0a`; all reviewed commits kept, no rebase, no squash) |
| Candidate commit | the head of the draft PR; the exact SHA is in the PR description. A document cannot name the commit that contains it. |
| `dist/index.html` (the game) | 844,226 bytes, SHA-256 `7fedd39a583ca65eea46ec889d891946ae6868c50678d4514d683930e411d1f4` |
| `dist/visual-lab.html` (M3C lab) | unchanged since bea9240: SHA-256 `4a8ef74bef5b535d76326474ede3ea484215a99c2c54299ae8fe4b5881bb9291` |
| `dist/redux-study.html` (M6 replay study, development controls) | unchanged since bea9240 (git blob `dde98ea8`) |
| `dist/m6a-lab.html` | unchanged since bea9240 (git blob `f8f8d0e1`) |
| `dist/redux-candidate.html` (M6 playable review) | archived as built at bea9240, SHA-256 `d444bc746349c41491d193c8c7e091ccc145aa0f303ede23970806d2d3aa4b0a` |
| `dist/m1-index.html` | archived as built at 8be016b, unchanged |

## What the game does now

- **Main menu (owner direction during M6B, 2026-12-19).** The game opens straight on a vector main menu instead of the original's start-up options dialog and title loop. The original ARASHI logo sweeps in and stays; REDUX (the chosen title treatment) follows about half a second after ARASHI has finished, so the name lands first (first built at about a second; the owner asked for it a little sooner). Rows below, in the same lettering as the pause menu: **Start game** (to the level choice; the mouse is captured from here) · **Mode** ‹Arcade / Practice› · **Resume suspended run** (only when one is stored for that mode; it follows other tabs) · **High Scores** · **Settings** (the full options window; its main button, now "Main menu", comes back). Keys, mouse (hover, click), wheel and gamepad, as in the pause menu; R switches the look. After 10 seconds without a choice a recorded demo plays (one of the original four, picked as the title loop picks them); any click, key or button ends it and the menu returns at once, as does a finished demo. The menu never pauses (nothing runs that could be lost); losing focus just ends a demo. Level select's back (Q / B) and game over return here. Review links (`?level=` / `?seed=`) still go straight into their game. `src/shell/mainmenu.mjs`; the original title loop (text pages, top-10 page, lightning) is no longer shown in the game, and its code is unchanged (the M3C lab still uses it).
- **Classic** stays the first-launch renderer, drawn by exactly the same code and calls as M5 (tested frame by frame against the existing Display and the frozen M3B renderer).
- **Three Redux appearances**, the owner-approved Intense configurations: **A Spectral**, **B Glass**, **C Rails**. They are drawn by the M6 study renderer (`src/render/fx/redux-study.mjs`, unchanged) through a new production display, `src/render/production.mjs`. No variant D, no Atmospheric Horizon.
- **Toggle Classic / Redux** (Controls, rebindable, **R** by default) switches at once between Classic and the selected appearance: in play, in a fly-through, on the star tunnel, between levels, on the title, demo and level select. It is a shell action: never a game input, never recorded, no pause, no reset. A small note ("Redux · Spectral", "Classic") shows for 1.6 s in the top-right corner of the playfield, over no gameplay, and is announced politely to screen readers. Not on the name entry (R is a letter there), not while a key is being captured, never with Ctrl/Alt/Cmd (browser shortcuts first, as before). Holding R switches once.
- **In-game pause menu (owner direction during M6B, 2026-12-19: "settings for the actual game should be way simplified and borrow from the main menu style").** Escape, P, a pause button or a lost focus during a game opens a short arcade menu on the playfield, in the game's own 14-segment vector lettering like the title and level select, over the dimmed field: Classic ink in Classic, the appearance's material ink (with a tight halo, none under reduced motion) in Redux. Rows: **Resume · Look** (Classic / Spectral / Glass / Rails) **· Redux backdrop · Volume** (the original eight steps) **· Sound** (on / muted) **· Sensitivity · Steer keys** (screen / original) **· Save game · Suspend run · Restart · End game · All settings**. Arrows or W/S and A/D, Enter or Space, the mouse (hover selects; a click on a row or its arrows), the wheel, and the gamepad (D-pad or stick, A chooses, B or Start resumes); Escape or the pause key resumes; R switches the look here too, since the field is in view. Unavailable rows (Save game outside play, Suspend run in a review start) are dimmed and say why. A screen-reader line announces the selected row. Every change goes through the same controls as the options window, so a sensitivity change is recorded in the replay exactly as before. All settings opens the full options window over the paused game; Escape there goes back to the menu. Suspend run opens that window too, for its confirmations and progress. The level select and name entry still pause to the options window; the main menu never pauses. `src/shell/pausemenu.mjs` (model and layout), `ProductionDisplay.drawPauseMenu`.
- **The full options window** is the start dialog (main menu) and All settings. Its Display section now has: Redux appearance; Redux background (Black, Deep-space starfield, Nebula clouds, Ion aurora); a compact live preview; Classic background; Reduce motion (Auto / On, new: it was system-only); Reduce flashing (unchanged); "Lighten Redux decorations if the frame rate drops"; Title; Original look; **Restore display defaults** (display settings only). Choosing an appearance or backdrop shows Redux; R or Original look returns to Classic. The line at the top says what is shown and which key switches. There is no separate Classic/Redux switch, and no developer effect controls: the M3C glow/lines/particles/trails sliders are gone with the M3C Redux look (the study page keeps every development control).
- **Remembered across sessions:** the renderer in use, the appearance, the backdrop (settings v7, `arashi-redux.settings.v7`).

## PMO review of 05cef73: findings and corrections

Each finding was reproduced first; each has Node and browser regression checks.

| Finding | Reproduced | Correction | Regression checks |
|---|---|---|---|
| **Held Escape** paused and resumed repeatedly | `keyRoute` returned `pause` for key repeats; the pause menu resumed on any Escape, repeat or not; Escape from the options window back to the menu had no repeat guard | Every pause, resume, "stay paused" (automatic-resume cancel), back and choose needs a fresh press; held arrows still scroll. One rule for all vector menus, `menuKeyAction` (`src/app/routing.mjs`); `keyRoute` ignores repeats for pause and stay-paused | Node: `PMO finding 1`. Browser: holding Escape in play pauses once and stays paused; held Escape in the options window returns to the menu once without resuming; holding the bound pause key pauses once; a held Escape on High Scores goes back once |
| **Renderer toggle conflicts** with menu navigation | A toggle bound to an arrow took over the level select's scrolling; a toggle bound to W switched in play but moved the selection in the menus | Arrows, Enter and Escape always work a menu (`MENU_PRIMARY_KEYS`), whatever is bound to them, so a binding can never lock a menu. A toggle or pause binding takes precedence over the secondary menu keys (W A S D, Space) in every menu, so it behaves as in play. In play every bound key toggles | Node: `PMO finding 2` (every primary key, level select, secondary keys). Browser: toggle on W switches in play and in the pause menu, arrows still move; toggle on ↑ switches in play while ↑ still moves the pause-menu selection |
| **Resume row out of date** across tabs | The `storage` listener refreshed only the options window's list | The main menu's rows are rebuilt on every suspended-run storage event, and while the menu shows it also compares the slot with what its row was built from once a second (WebKit 17.4 did not deliver the event between the two test tabs). The row resumes the exact record it was built from, under the existing lock; a replacement it has not seen yet is refused ("changed since this list was shown"), as before | Browser: a second tab removes, re-stores and replaces the run while the first sits on the main menu; the row goes and comes back, and resuming takes the replacement exactly (its run id), then the slot is empty |
| **Background attract mode** | The menu counted idle steps while unfocused (a demo, with sound, could start in a background window) | The idle count runs only while the page is focused and visible (`MainMenu.step({ counting })`); losing focus or hiding ends a demo and suspends the sound; on return the 10 s count starts from zero | Node: `PMO finding 4` (no demo however long in the background; a full count on return). Browser: unfocused at 195/200 steps, no demo; focus back restarts the count; a demo playing when focus is lost stops, sound suspended |

### Release cleanup (PMO, after 9111805)

| Item | Reproduced | Correction | Checks |
|---|---|---|---|
| Two `.DS_Store` files committed | `docs/.DS_Store`, `src/.DS_Store` tracked; no ignore file | Removed from the repository; `.gitignore` ignores `.DS_Store` | — |
| High Scores announcement gave only the rank range | `describe()` said "ranks 1 to 13 of 50" | Opening, switching tables or jumping announces every entry shown ("1: 30000, no name; …"); a scroll by one announces the entry that came into view and the range; at either end it says so | Node: the full page (13 entries) and single steps; browser: the step and page announcements |
| Shift ignored on the main menu when bound to the toggle | The main menu dropped Shift before looking at bindings | Only Ctrl, Alt and Cmd (which cannot be bound) are dropped there; Shift goes through the menu rules like any other key | Browser: Shift bound to the toggle switches the look on the main menu |
| Pause bound to an arrow took over the level select | `keyRoute` paused on a pause-bound ArrowRight before scrolling | Off the game, a Pause or toggle binding on an arrow or Enter is set aside, as for the vector menus; Escape still pauses; in play every bound key does its action | Node: both actions on ←/→/Enter, a non-menu Pause key, play; browser: Pause on ArrowRight, the level select still moves |

## High Scores (PMO review)

A **High Scores** row on the main menu opens the tables in the menus' vector lettering and the selected look (Classic ink, or the appearance's material): the current mode's table first, ranks 1 to 50 (the original's 51-entry tables; entry 0 is not a rank, as on the title's top-10 page), 13 at a time with "RANKS a-b OF 50" ([Classic](evidence/m6b/high-scores-classic.png), [Spectral](evidence/m6b/high-scores-A.png), [Glass](evidence/m6b/high-scores-B.png), [Rails](evidence/m6b/high-scores-C.png)). ↑/↓ (W/S, the wheel, the D-pad) scroll by one, Page Up/Down by a page, Home/End to the ends; ←/→ (A/D, the header's arrows, the D-pad) switch Arcade / Practice; Escape, Q or gamepad B go back. No demo starts while the tables are open. Read-only: it shows `records.scores` and writes nothing (tested: the stored records are byte-identical after viewing). The main menu with every row (Resume suspended run present) keeps a clear gap above its hint line. `src/shell/scoreboard.mjs`.

## The locked appearances

`REDUX_PRESETS` in `src/render/production.mjs` writes the values out (not imported), so later study experiments cannot move the game. All three use the same values; A, B and C differ by material (`src/render/fx/redux-materials.mjs`). These are the study's starting values at the approved head (2b8b74d, unchanged through bea9240), which are the Intense button's values:

| Group | Values |
|---|---|
| Intensity | effect intensity 95, line weight 125, surface strength 135, tight halo 50 |
| Surfaces | spectral palette, gameplay-reactive, activity 70; all nine switches on (reactive lane lighting, shaded interiors, secondary geometry, decorative motion, depth-tapered lines, near-rim danger markers, animated enemy interiors, contact edge highlight, evolving field colours) |
| Enemies | new Redux chassis (redesigned silhouettes), class accents 70 |
| Gameplay effects | swept-wing ship, plasma dart, shaded needle spikes, lane-cascade superzapper, fragment-burst ship destruction, matched-material title and menus |
| Fire, debris, trail | tapered streak, fine vector spray (particle destruction: screen-space, speed/life/size/spin 100), subtle trail (4 steps, 5.5 % peak: the reduced lateral trail) |
| Backdrop | player's choice (default Black); strength 45, motion 35, star density 65 |
| Transitions | spectral streaks, travel streak 65 (the same material through fly-in, fly-through and fly-out) |
| HUD | minimal vector, readable; score feedback off |

`tests/m6b.test.mjs` fails if either side changes: the locked values, or the study's defaults.

## Presentation consistency

- The production display **watches every game step whichever renderer is shown**: the run, title demos, and the last 64 steps of a resumed run's rebuild. Switching therefore finds the trail, debris, fly-through field and star tunnel already in place. A Redux appearance never asks the Classic renderer to draw (tested: title, demo, level select, every game phase, game over, all three appearances).
- **Resumed runs**: the M6 review's known limitation (a resumed run's first paused frame showed the original silhouettes) is gone. The rebuild watches its last 64 steps (`rebuilder(..., { watch })`, `resumeFromSlot(..., watch)`); a resumed run's first frame is drawn exactly as the uninterrupted run's (tested; without the watched steps it differs). The rebuild's own check (state hash) is unchanged and still decides.
- Hazard readability is the approved study's: luminance-bounded actor ink with dark keylines, real spike tips, no full-screen flashes or expanding rings, backdrop texture capped at 105 per channel and dimmed at the centre (study tests). The confirmation note sits in the corner, outside the field.

## Decorative-effects fallback

When a Redux appearance has averaged over about 24 ms a frame (under ~42 frames a second) for 120 frames in a row, the halo strokes, backdrop animation (the backdrop stays, still) and ship trail are dropped for the rest of the page, once (no flicker back and forth). The settings line says so, and a note shows once. The game's speed never depends on drawing: the fixed-step loop and its rules are unchanged. The checkbox turns the fallback off. A stall (another tab, a breakpoint) does not count.

## Settings v7 and migration

| From | What happens |
|---|---|
| v1–v5 | as before (sound, display, controls defaults), then the v7 steps below |
| v6 (M4A–M5) | the toggle gets R, unless R already does something (then it stays unbound: never taken). Steering correction (below). A chosen M3C Redux look becomes the Redux renderer (appearance Spectral); the M3C glow/lines/particles/trails are retired. Classic background, reduced flashing and title choices are kept as chosen. |
| unreadable v7 | set aside as `.corrupt`, the newest older record is used (unchanged rule) |

Older keys are read once and left in place, so an older build on the same site keeps its own record (as since M3B).

**Steering (the reversed-control correction, cba7b82).** New defaults: keyboard and gamepad "right moves right at the bottom" (`reverseKeys` true) and rotary mouse "left turns clockwise". Earlier records did not track deliberate steering choices, so the old default is corrected once (as the M6 review did); directional and vertical mouse modes, sensitivity, bindings and the wheel are kept. The level select always moves the way the press points. The original rotary pair is one choice away. See docs/INPUT_DIRECTION.md.

## Verification

### Automated (this machine: macOS 12.7, Node 20.20.2)

| Check | Result |
|---|---|
| `node --test tests/` with `ARASHI_UPSTREAM` (pinned upstream 9478ac6) | 298 tests: 298 pass, 0 fail, 0 skipped (22 in `tests/m6b.test.mjs`); without the upstream clone 292 run and the 6 upstream checks skip, as the PMO saw |
| `node tools/build.mjs --check` | every page matches its sources; both archived pages match their hashes |
| New `tests/m6b.test.mjs` (22 tests) | locked presets; state identity (snapshot, display list, sounds, events) with live switches every 7 steps through 2,600 steps, deaths and level changes; title demos; no Classic fallback in any screen or phase; switching mid-fly-through; Classic draw parity with the existing Display; resumed-run presentation; toggle routing and rebinding; corrected steering moves the projected ship; fallback rules; pause menu model (wrapping, values, disabled reasons, hit areas, fits the frame) and drawing (Classic plain, appearance halo, none under reduced motion, game untouched); main menu (sweep, REDUX about half a second after ARASHI, demo after exactly 10 idle seconds and replaying exactly as the recording, input restarting the count, back to the menu; rows under the lifted logo and mark) |
| Browser smoke, Google Chrome (Playwright) | Chrome 150.0.7871.125: **294 checks pass** (M5: 213), console problems none. Release QA (`tests/release-qa.mjs`): 14 pass, 0 fail |
| Browser smoke, Firefox (Playwright) | Firefox 148.0.2: **292 checks pass** (M5: 211), pointer capture granted, console problems none. Release QA: 14 pass, 0 fail |
| Browser smoke, WebKit 17.4 (Playwright 1.45.3, the last build for macOS 12) | WebKit 17.4: **292 checks pass** (M5: 211); mouse-drag steering not verifiable there (automated moves carry no movementX, as in M5). Release QA: 14 pass, 0 fail |
| Real Safari | Not part of the checks: owner ruling 2026-12-19 ("Don't worry about safari"). For the record, an earlier run on the build before the menus passed 15 checks; `tests/safari-check.mjs` is kept up to date but was not run on the final build |
| Reproducibility | `git archive` of the head into an empty folder, built pages deleted, rebuilt with Node 20.20.2 and with Node 24.21.0: byte-identical to the committed pages; `--check` passes all six |

All browser runs are muted (`tests/mute.mjs`: Chrome `--mute-audio`, Firefox volume 0, and for every engine a zero gain in front of the speakers; the game's audio graph and sound checks are unchanged). The browser smoke drives the main menu (rows, the logo then REDUX about half a second later, the logo and mark staying, the demo after about 10 idle seconds and a click ending it, Settings and back, Mode, level select's back), the pause menu (P opens it with Resume selected and nothing else up; releasing the mouse capture does not move the selection; announced; no steps while paused; Look changes the renderer at once; Sensitivity reaches the game, the replay record and the options window; hover, arrow clicks, row clicks and the wheel; Escape and Enter resume; the focus-loss and gamepad reasons; up-wraps to All settings, which opens the window, and Escape returns; Suspend run from its row; a restored run waits in the menu), and adds an M6B section: first launch is Classic, the main-menu preview draws, R in play (immediate, run keeps going, nothing recorded, never held as a game key, stored), the note goes by itself, R ignored while paused, appearance and backdrop chosen in the pause menu with its preview, switching both ways during a fly-through with the travel layers present, Redux carried into the next level, R typed on the name entry stays a letter, rebinding conflicts (R taken by Fire leaves the toggle unbound and says so; the toggle rebinds to T and T works), persistence across a reload, Restore default controls, and Restore display defaults leaving sound, controls and mode alone.

### Evidence (docs/evidence/m6b)

Release QA results (all three engines) and their layout screenshots: `docs/evidence/m6b/qa/` (desktop 1920×1080 and laptop 1440×900 need no scrolling in the options window, as in M5). Made by `NODE_PATH="$(npm root -g)" node tools/m6b-capture.mjs stills|motion|settings docs/evidence/m6b`. The tool pauses the real page and steps its real game through the production display, one step per frame, seed 12345 with a scripted pilot, so Classic and A/B/C pictures of a moment are the same game state.

- `m6b-sheet.png`: play, fly-through, star tunnel, arrival, ship lost, main menu, High Scores (both tables), demo, level select, game over — Classic (before) beside Spectral, Glass and Rails (after). Each picture is also kept as `<moment>-<classic|A|B|C>.png`.
- `m6b-A-spectral.mp4`, `m6b-B-glass.mp4`, `m6b-C-rails.mp4`, `m6b-classic-classic.mp4`: 20 s of level 1 to the fly-through, star tunnel and level 2 arrival, at the game's 20.05 drawings a second.
- `m6b-compare-2x2.mp4`: the same 20 s, the four renderers frame-synchronous.
- `m6b-live-switch.mp4`: the same 20 s with the renderer changing every 2.5 s, as R does it.
- `pause-menu-classic.png`, `pause-menu-spectral.png`, `pause-menu-glass.png`, `pause-menu-rails.png`: the in-game vector pause menu.
- `main-menu-all-rows.png` (the page) and `main-menu-<classic|A|B|C>.png` (the same instant in each look): the main menu with every row, Resume suspended run included (a real suspended run); `main-menu.png`: a first launch.
- `high-scores-<classic|A|B|C>.png` (Arcade, ranks 1 to 13), `high-scores-practice-end-<…>.png` (Practice, ranks 38 to 50), `high-scores-page.png`: High Scores.
- `settings-main-menu.png`, `settings-display-section.png`, `settings-from-pause.png`: the options window from the main menu's Settings and from the pause menu's All settings.

### Owner notes, open

- **Mouse feel** (owner, 2026-12-20): "still feels a little janky, but not a big deal". Not changed in M6B. A likely contributor: the shell draws only when the game steps, at the original's 20 steps a second, so mouse-driven movement is shown at 20 frames a second whatever the display's rate. Smoothing it (drawing between steps, or interpolation) would touch the loop's presentation timing, so it is left for an owner-approved follow-up; the simulation's own timing must not change either way.

### Not checked here

- **No manual play-feel test.** Nobody has played this build by hand; all play above is scripted.
- **Physical devices**: no phone, tablet, external gamepad, spinner or high-refresh display. The fallback threshold is a design value, not measured on slow hardware.
- **Photosensitivity**: Reduce motion and Reduce flashing are not a certification.
- Original sound provenance (open since M3B) is unchanged.

## Owner playtest checklist

1. Open the candidate (below). It opens on the **main menu**: ARASHI sweeps in, REDUX follows about half a second later. Leave it alone for 10 seconds: a demo plays; click to stop it. Try Mode, **High Scores** (↑/↓ or the wheel scroll, ←/→ switch Arcade / Practice, Escape or Q back) and Settings (the options window, with a Display preview; "Main menu" goes back). First launch shows Classic.
2. Start; in play press **R** several times: Classic ↔ Redux Spectral, no pause, no hitch, the note in the corner.
3. Escape: the vector pause menu. Is it simple enough, and does it feel like the arcade screens? On **Look** press → for Spectral, Glass, Rails; try the backdrop, volume, mute, sensitivity, steer keys, with keys, mouse and (if you have one) a gamepad. Resume.
3a. In the menu choose **All settings**: the full window; Escape goes back to the menu. Hold Escape down in play: it pauses once and stays paused.
4. Clear a level with Redux on: the fly-through, star tunnel and arrival keep the appearance; press R mid-flight.
5. Lose a ship in Redux: the fragment burst; game over and name entry in Redux (type an R: it is a letter).
6. Steering: arrow keys / A-D and horizontal mouse move the ship the way they point along the bottom; level select Right raises the level.
7. Reload: the renderer and appearance are remembered. Try Reduce motion: On.
8. Suspend a run in Redux (pause menu → Suspend run), reload, Resume suspended run: the restored run waits in the pause menu over a Redux frame drawn exactly as before the suspend.
9. Optional: Controls → rebind Toggle Classic / Redux; Restore display defaults; Original look.

## Accessing the candidate

- **Local file**: check out the branch (or download `dist/index.html` from it) and open `dist/index.html` in a desktop browser. No server or network is needed.
- **Online without deploying**: the repository is public, so the raw file can be viewed through a raw-file proxy such as `https://raw.githack.com/Retro-Redux/Arashi-Redux/<candidate commit>/dist/index.html`. That is a third-party service, not this project's Pages; the Pages preview is not changed by this milestone.

## Files

| Part | Files |
|---|---|
| Production display, locked presets, fallback | `src/render/production.mjs` (new) |
| Shell: main menu, toggle, settings, preview, note, fallback, resume watch, pause menu | `src/app/main.mjs`, `tools/page.html` |
| Main menu | `src/shell/mainmenu.mjs` (new) |
| High Scores | `src/shell/scoreboard.mjs` (new) |
| Menu key rules (fresh presses, primary menu keys) | `menuKeyAction`, `MENU_PRIMARY_KEYS` in `src/app/routing.mjs` |
| In-game pause menu (vector) | `src/shell/pausemenu.mjs` (new), `ProductionDisplay.drawPauseMenu` in `src/render/production.mjs` |
| Settings v7, toggle action, routing | `src/shell/records.mjs`, `src/app/storage.mjs`, `src/app/bindings.mjs`, `src/app/routing.mjs` |
| Resume history hook | `src/shell/suspend.mjs`, `src/app/suspendops.mjs` |
| Archived review page | `tools/build.mjs` (`ARCHIVED`), `dist/redux-candidate.html` (unchanged bytes) |
| Tests | `tests/m6b.test.mjs` (new); updated: `records`, `display`, `m4a`, `m5`, `m6a`, `redux-candidate`, `browser-smoke.mjs`, `safari-check.mjs` |
| Evidence | `tools/m6b-capture.mjs` (new), `docs/evidence/m6b/` |
