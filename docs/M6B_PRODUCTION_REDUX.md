# M6B — production Redux integration

Owner: Nate. PMO: ChatGPT. Implementation candidate for PMO review and owner acceptance; **not merged, not deployed**. The public preview (`preview` branch, PMO-managed) is unchanged.

## Identity

| Item | Value |
|---|---|
| Branch | `feature/m6b-redux-integration`, from `maintenance/retro-redux-org-rename` `bea9240213a6befba1784f3dce246b80414d7fac` (which sits on draft PR #24 `2b8b74d` → #23 `4f4515b` → #21 `e537c0a`; all reviewed commits kept, no rebase, no squash) |
| Candidate commit | the head of the draft PR; the exact SHA is in the PR description. A document cannot name the commit that contains it. |
| `dist/index.html` (the game) | 842,699 bytes, SHA-256 `ec62e23ac731ac4b046fec970d226f5bebd576ac2e7f4bc01a5cf81a049550a4` |
| `dist/visual-lab.html` (M3C lab) | unchanged since bea9240: SHA-256 `4a8ef74bef5b535d76326474ede3ea484215a99c2c54299ae8fe4b5881bb9291` |
| `dist/redux-study.html` (M6 replay study, development controls) | unchanged since bea9240 (git blob `dde98ea8`) |
| `dist/m6a-lab.html` | unchanged since bea9240 (git blob `f8f8d0e1`) |
| `dist/redux-candidate.html` (M6 playable review) | archived as built at bea9240, SHA-256 `d444bc746349c41491d193c8c7e091ccc145aa0f303ede23970806d2d3aa4b0a` |
| `dist/m1-index.html` | archived as built at 8be016b, unchanged |

## Owner rulings 2026-12-20: vector settings, Redux menus, REDUX timing

Implemented on draft PR #25 from `acdd6c1`. Gameplay rules, simulation timing, controls, the Classic gameplay renderer, the three approved Intense appearances, save formats (settings v7, records, progress, suspended runs) and the separate visual study are unchanged; mouse smoothing is **not** in this pass (owner).

1. **REDUX timing.** The REDUX mark now begins to appear half a second (10 steps at 20.05 a second) after ARASHI first appears, while ARASHI is still sweeping in: the animations overlap ([REDUX beginning mid-sweep](evidence/m6b/menus/main-menu-redux-begins.png)). The mark's own left-to-right reveal is started early by the few steps it needs to reach REDUX's left edge, so the first REDUX stroke shows exactly 10 steps after the first ARASHI stroke (tested). Back on the menu from High Scores, Settings or a demo: the logo at once, REDUX half a second later. `src/shell/mainmenu.mjs` (`brand.mjs` is unchanged: it is bundled in the pinned M3C lab).
2. **Every menu in Redux styling**, whatever the gameplay renderer: the main menu (logo, mark, rows), Settings and all its menus, High Scores, the pause menus, confirmations, status screens and the renderer note are drawn in the **selected Redux appearance's** lettering, material and backdrop. The level select and the game over / name entry are menu screens too and are drawn in the appearance. Classic gameplay itself is unchanged: under the pause menu a Classic field stays Classic (dimmed), with the menu lettered in the appearance ([Classic field, Rails lettering](evidence/m6b/menus/pause-menu-classic-gameplay-rails-lettering.png)). The main menu's attract demos are gameplay, so they follow the gameplay renderer.
3. **The HTML options window is gone.** Settings on the main menu opens vector menus: **Display · Controls · Audio · Game · Accessibility · Back** (`src/app/settingsmenus.mjs`, rows and layout in `src/shell/pausemenu.mjs`):
   - *Display*: Redux appearance (Spectral / Glass / Rails; the menus always use it), Redux background, Classic background, Lighten if slow (the decorative fallback), Original look (Classic gameplay on black), Restore defaults.
   - *Controls*: Key set (Modern / Original, Custom once changed), **Change keys** (every action, two keys each: ←/→ choose key 1 or 2, Enter waits for the key, Escape cancels, Backspace clears; the same conflict and reserved-key rules as before), Steer keys (screen / original), **Mouse** (mode, sensitivity, wheel, reverse wheel, left / middle / right button), **Gamepad** (use, dead zone, fire / superzapper / pause button; a button another action has is swapped, never shared; the connected pad is named), Autofire, Restore defaults.
   - *Audio*: Volume, Effects volume, Sound (on / muted), Loud sounds, Sounds (original / new effects), Mixing; the sound state is shown.
   - *Game*: Mode, Fuseball scores, Arcade progress (remember / session only), **Suspended runs** (Resume or Discard each stored run, acting on the exact record shown, as before), **Statistics** (with Reset statistics), Reset Arcade progress.
   - *Accessibility*: Reduce motion, Reduce flashing, Info line, Auto resume, Autofire (also under Controls).
   - Each row says what its value means on a help line. Storage problems are said on the main menu once and in full on Settings.
   - Removed: the sound check (development), the title-treatment choice (retired: the menus always carry the approved B mark; a stored `titleTreatment` is kept in the record but no longer read), the HTML preview canvas (the menus themselves are drawn in the chosen appearance and backdrop), How to play (the Keys, Mouse and Gamepad pages show the controls). Credits and licences (the notices the MIT and GPL licences require) moved to a plain window from the page footer.
4. **Confirmations and status messages** are vector menus too: Reset Arcade progress, Reset statistics, Discard a suspended run and Replace a suspended run ask on a CONFIRM menu with **Cancel** selected first (Escape cancels); suspend and restore checks show a PLEASE WAIT screen with progress, during which every input is ignored (as the frozen window was); results ("Run suspended …", "Game saved …", storage failures, "Cancelled - nothing was changed") are the menu's message line, also read out by the screen-reader status line.
5. **Pause menu** (Escape, P, a pause button or lost focus in a game): **Resume · Look · Redux background · Volume · Save game · Suspend run · Restart · End game**. All settings is removed (Sound, Sensitivity and Steer keys moved to Settings). Suspend run now confirms and checks on the vector menus and returns to the main menu with its message. The level select and the name entry pause to a short vector menu (Resume; the level select also has Main menu). A review link (`?level=` / `?seed=`) opens on a vector notice with Start, and its game over offers Play again.
6. **Navigation**: every menu works with the keyboard (arrows or W/S and A/D, Enter or Space, Escape back; the primary keys always work a menu whatever is bound), the mouse (hover selects once the mouse really moves after the capture is released; a click on a row, its arrows or a key slot; the wheel moves; a long menu scrolls with marks above and below) and the gamepad (D-pad or stick, A chooses, B back, Start resumes a pause). Screen readers hear each menu's title, text and selected row with its value and help.

## What the game does now (as first built in M6B; superseded where the rulings above say so)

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

## PMO findings on dc92f4e (2026-12-20)

1. **No gameplay selector in Settings.** The Display menu's Gameplay (Classic / Redux) row is removed as redundant. Gameplay is switched by the rebindable toggle key (R by default, Settings → Controls → Change keys) and by **Look** on the pause menu, both unchanged; Original look and Restore defaults still set Classic. Display is now Redux appearance, Redux background, Classic background, Lighten if slow, Original look, Restore defaults, Back; the appearance row's help names the toggle key and Look ("MENUS ALWAYS USE IT. R OR PAUSE MENU LOOK SWITCHES GAMEPLAY", or Look alone when no key is set) ([Display](evidence/m6b/menus/display.png)). Display defaults, the stored record (v7; `renderer` is still kept and remembered) and the three appearances are unchanged.
2. **Auto resume stops when the player uses the pause menu.** Before, only Escape stopped the one-second countdown, and the countdown's resume closed whatever was open, a confirmation included (reproduced: a Suspend run "replace the stored run?" confirmation opened during the countdown was closed and play resumed). Now any key on a menu, a mouse hover that moves the selection, a click on a row, the wheel, or any gamepad press during the countdown stops it, and the pause then counts as the player's own (no auto resume on later returns until the next focus loss). The countdown only starts, and only resumes, while the pause menu alone is up: never over a confirmation, a PLEASE WAIT screen or a key being changed. Escape still says "Staying paused"; a move simply clears the countdown note, as any move clears the menu's message. `src/app/main.mjs` (`stayPaused`, `maybeAutoResume`).

The browser smoke checks both, in every engine: the Display rows, R on Display switching gameplay and the help with and without a toggle key; and for auto resume (with the page reporting focus, so the countdown really runs) no input resumes after a second; then keyboard arrow, Escape, mouse hover, wheel, a mouse click opening the Suspend run confirmation, Up+Enter opening it by keyboard, D-pad down and D-pad up+A opening it by gamepad each stop the countdown, leave the game paused with the menu (or the confirmation) still up after 1.4 s, and a later return to the window does not resume; a confirmation already up when the window comes back starts no countdown; cancelling replaces nothing. Against the dc92f4e behaviour the same checks fail 17 times (the confirmations are closed and play resumes).

## Restart and End game confirmations (PMO, after 9cc03a0) — M6B frozen

Restart and End game on the pause menu now ask first, on the same vector CONFIRM menu as the other confirmations, with **Cancel** selected: "Restart? This run ends without entering its score." (YES, RESTART) and "End this game? Its score is entered as for a game over." (YES, END GAME) ([Restart](evidence/m6b/menus/confirm-restart.png), [End game](evidence/m6b/menus/confirm-end-game.png)). Escape, gamepad B, Enter or A on Cancel, and a click on Cancel return to the pause menu, still paused, with "Cancelled - nothing was changed" and the run untouched ([after Cancel](evidence/m6b/menus/pause-after-cancel.png)). Choosing Yes does exactly what the row did before (Restart counts the run, enters no score and starts again; End game goes to the game over). Auto resume never runs over these confirmations (the countdown only runs with the pause menu alone). Nothing else changed: visuals, defaults, menu layouts, controls, auto resume and suspended runs are as in 9cc03a0. **M6B is frozen after this change** (PMO).

The browser smoke checks, in every engine: each confirmation opens with Cancel selected and only Cancel and Yes; Escape, Enter on the default, a click on Cancel and gamepad B (after A opened it) each cancel with the run byte-for-byte unchanged (run id and steps, score, ships, level, frame, phase, statistics, score tables) and still paused; Restart's confirmation opened during an auto-resume countdown stays up; and every Restart and End game elsewhere in the smoke now goes through its confirmation.

## Verification

### Automated (this machine: macOS 12.7, Node 20.20.2)

| Check | Result |
|---|---|
| `node --test tests/` with `ARASHI_UPSTREAM` (pinned upstream 9478ac6) | 309 tests: 309 pass, 0 fail, 0 skipped (22 in `tests/m6b.test.mjs`, 11 in `tests/m6b-menus.test.mjs`, which now also checks there is no gameplay selector and the appearance help); without the upstream clone the 6 upstream checks skip |
| `node tools/build.mjs --check` | every page matches its sources; both archived pages match their hashes; `dist/visual-lab.html`, `dist/m6a-lab.html` and `dist/redux-study.html` are byte-identical to acdd6c1 (only `dist/index.html` changes) |
| `tests/m6b-menus.test.mjs` (owner rulings 2026-12-20) | the five categories and Back in order; every player-facing setting of the old window has a row, nothing development-only or retired; every value row walks all its values both ways through the page and leaves a valid v7 record; display choices remembered as chosen; key slots, capture and hit areas; gamepad buttons swap, never shared; resets and discards confirm first, Resume acts on the shown record, review starts never resume or discard; every menu at its fullest fits 640×480 with rows clear of the help and hint lines; scrolling; only drawable characters |
| Browser smoke, Google Chrome (Playwright) | Chrome 150.0.7871.125: **405 checks pass** (auto resume exercised), console problems none. Release QA: 16 pass, 0 fail |
| Browser smoke, Firefox (Playwright) | Firefox 148.0.2: **403 checks pass** (auto resume exercised), pointer capture granted, console problems none. Release QA: 16 pass, 0 fail |
| Browser smoke, WebKit 17.4 (Playwright 1.45.3, the last build for macOS 12) | WebKit 17.4: **403 checks pass** (auto resume exercised); mouse-drag steering not verifiable there (automated moves carry no movementX, as in M5). Release QA: 16 pass, 0 fail |
| Real Safari | Not part of the checks: owner ruling 2026-12-19 ("Don't worry about safari"). `tests/safari-check.mjs` still drives the removed options window and was not updated or run |
| Count differences | Chrome runs the optional right-button superzap check (it depends on game state); Firefox grants pointer capture and takes the captured-mouse branch instead of the drag branch |

All browser runs are muted (`tests/mute.mjs`: Chrome `--mute-audio`, Firefox volume 0, and for every engine a zero gain in front of the speakers; the game's audio graph and sound checks are unchanged).

**Since the owner rulings of 2026-12-20** the browser smoke drives every menu through the vector menus by keyboard, mouse (hover, clicks on rows, arrows and key slots, wheel) and the fake gamepad: every Settings page and sub-page; key rebinding by all three (Enter on a slot then a key, Backspace clears, Escape cancels, conflicts and reserved keys), persisted in `arashi-redux.settings.v7` across a reload; confirmations with Cancel first; the PLEASE WAIT screen; storage notices on the main menu and in Settings; the credits window (opens from the footer with the MIT notice; Escape closes it; Enter on its button opens it rather than starting a game); REDUX beginning 10 steps after ARASHI while ARASHI still sweeps; menu screens drawn in the appearance while gameplay stays Classic; the pause menu's exact eight rows; and the suspended-run safeguards (two tabs, the lock, unconfirmed writes, unreadable records, review starts, the Practice slot), now from the vector menus. A sensitivity change can no longer be made mid-run, so the replay-recording check suspends a run, changes sensitivity in Settings, resumes, and checks the change is applied and recorded. The earlier description below is the first M6B build's.

The browser smoke (first M6B build) drove the main menu (rows, the logo then REDUX about half a second later, the logo and mark staying, the demo after about 10 idle seconds and a click ending it, Settings and back, Mode, level select's back), the pause menu (P opens it with Resume selected and nothing else up; releasing the mouse capture does not move the selection; announced; no steps while paused; Look changes the renderer at once; Sensitivity reaches the game, the replay record and the options window; hover, arrow clicks, row clicks and the wheel; Escape and Enter resume; the focus-loss and gamepad reasons; up-wraps to All settings, which opens the window, and Escape returns; Suspend run from its row; a restored run waits in the menu), and adds an M6B section: first launch is Classic, the main-menu preview draws, R in play (immediate, run keeps going, nothing recorded, never held as a game key, stored), the note goes by itself, R ignored while paused, appearance and backdrop chosen in the pause menu with its preview, switching both ways during a fly-through with the travel layers present, Redux carried into the next level, R typed on the name entry stays a letter, rebinding conflicts (R taken by Fire leaves the toggle unbound and says so; the toggle rebinds to T and T works), persistence across a reload, Restore default controls, and Restore display defaults leaving sound, controls and mode alone.

### Evidence (docs/evidence/m6b)

Release QA results (all three engines) and layout screenshots: `docs/evidence/m6b/qa/` (Settings and the pause menu at 1440×900 and 390×844, play at 844×390; since the owner rulings of 2026-12-20 there is no options window, and every size keeps the playfield with its menus in view). Made by `NODE_PATH="$(npm root -g)" node tools/m6b-capture.mjs stills|motion|settings docs/evidence/m6b`. The tool pauses the real page and steps its real game through the production display, one step per frame, seed 12345 with a scripted pilot, so Classic and A/B/C pictures of a moment are the same game state.

- `m6b-sheet.png`: play, fly-through, star tunnel, arrival, ship lost, main menu, High Scores (both tables), demo, level select, game over — Classic (before) beside Spectral, Glass and Rails (after). Each picture is also kept as `<moment>-<classic|A|B|C>.png`.
- `m6b-A-spectral.mp4`, `m6b-B-glass.mp4`, `m6b-C-rails.mp4`, `m6b-classic-classic.mp4`: 20 s of level 1 to the fly-through, star tunnel and level 2 arrival, at the game's 20.05 drawings a second.
- `m6b-compare-2x2.mp4`: the same 20 s, the four renderers frame-synchronous.
- `m6b-live-switch.mp4`: the same 20 s with the renderer changing every 2.5 s, as R does it.
- `main-menu-all-rows.png` (the page) and `main-menu-<classic|A|B|C>.png` (the same instant in each look): the main menu with every row, Resume suspended run included (a real suspended run); `main-menu.png`: a first launch.
- `high-scores-<classic|A|B|C>.png` (Arcade, ranks 1 to 13), `high-scores-practice-end-<…>.png` (Practice, ranks 38 to 50), `high-scores-page.png`: High Scores.
- `menus/` (owner rulings 2026-12-20; the playfield as the player sees it, made by `tools/m6b-capture.mjs settings`): `main-menu-redux-begins.png` (REDUX beginning while ARASHI still sweeps in), `main-menu.png`, `main-menu-all-rows.png`, `settings.png`, `display.png`, `controls.png`, `keys.png`, `keys-waiting-for-a-key.png`, `mouse.png`, `gamepad.png`, `audio.png`, `game.png`, `suspended-runs.png`, `statistics.png`, `confirm-reset-progress.png`, `game-after-cancel.png`, `confirm-restart.png`, `confirm-end-game.png`, `pause-after-cancel.png`, `accessibility.png`, `review-notice.png`, `pause-menu-classic.png`, `pause-menu-spectral.png`, `pause-menu-glass.png`, `pause-menu-rails.png`, `pause-menu-classic-gameplay-rails-lettering.png`, `pause-level-select.png`. The older `pause-menu-*.png` and `settings-*.png` at the top of the folder showed the superseded pause menu and options window and are removed.
- Note on the stills sheet: its Classic column draws every screen with the Classic renderer for comparison; since the rulings above, players see the main menu, High Scores, level select and game over in the appearance whatever the gameplay renderer.

### Owner notes, open

- **Mouse feel** (owner, 2026-12-20): "still feels a little janky, but not a big deal". Not changed in M6B. A likely contributor: the shell draws only when the game steps, at the original's 20 steps a second, so mouse-driven movement is shown at 20 frames a second whatever the display's rate. Smoothing it (drawing between steps, or interpolation) would touch the loop's presentation timing, so it is left for an owner-approved follow-up; the simulation's own timing must not change either way.

### Not checked here

- **No manual play-feel test.** Nobody has played this build by hand; all play above is scripted.
- **Physical devices**: no phone, tablet, external gamepad, spinner or high-refresh display. The fallback threshold is a design value, not measured on slow hardware.
- **Photosensitivity**: Reduce motion and Reduce flashing are not a certification.
- Original sound provenance (open since M3B) is unchanged.

## Owner playtest checklist

1. Open the candidate (below). It opens on the **main menu**: ARASHI sweeps in and REDUX starts to appear half a second after ARASHI first shows, while ARASHI is still sweeping. Leave it alone for 10 seconds: a demo plays; click to stop it.
2. The menus are in the Redux appearance even though gameplay starts Classic. Open **Settings**: Display, Controls, Audio, Game, Accessibility, Back. In Display change **Redux appearance** to Glass and Rails: every menu follows; there is no gameplay selector there (R or the pause menu's Look switches gameplay).
3. Controls → Change keys: pick Fire, → to key 2, Enter, press F; Backspace on a key clears it; Escape while it waits cancels. Try Mouse and Gamepad pages; Restore defaults.
4. Game → Statistics, Suspended runs; Reset Arcade progress asks first (Cancel is selected; Escape cancels).
5. Accessibility: Reduce motion, Reduce flashing, Info line, Auto resume. With Auto resume on, start a game, switch to another window and back: "Resuming in one second" shows; press an arrow (or move the mouse onto another row, or open Suspend run's confirmation if one is stored) within the second and the game stays paused.
6. Start a game (Classic). Escape: the pause menu has Resume, Look, Redux background, Volume, Save game, Suspend run, Restart, End game; the field stays Classic under Redux lettering. Try it with keys, mouse and (if you have one) a gamepad. Restart and End game ask first with Cancel selected; Escape or B cancels and the run carries on where it was. Hold Escape in play: it pauses once and stays paused.
7. On Look press → for Spectral, Glass, Rails; R in play still switches at once.
8. Suspend run: it returns to the main menu, which offers Resume suspended run; resume it and it waits in the pause menu.
9. Reload: settings, renderer and appearance are remembered. The footer's Credits and licences opens the notices.

## Accessing the candidate

- **Local file**: check out the branch (or download `dist/index.html` from it) and open `dist/index.html` in a desktop browser. No server or network is needed.
- **Online without deploying**: the repository is public, so the raw file can be viewed through a raw-file proxy such as `https://raw.githack.com/Retro-Redux/Arashi-Redux/<candidate commit>/dist/index.html`. That is a third-party service, not this project's Pages; the Pages preview is not changed by this milestone.

## Files

| Part | Files |
|---|---|
| Production display, locked presets, fallback | `src/render/production.mjs` (new) |
| Shell: menu stack, main menu, settings menus wiring, toggle, note, fallback, resume watch, pause menu, review notice, credits window | `src/app/main.mjs`, `tools/page.html` |
| Settings menus (owner rulings 2026-12-20) | `src/app/settingsmenus.mjs` (new) |
| Main menu | `src/shell/mainmenu.mjs` (new) |
| High Scores | `src/shell/scoreboard.mjs` (new) |
| Menu key rules (fresh presses, primary menu keys) | `menuKeyAction`, `MENU_PRIMARY_KEYS` in `src/app/routing.mjs` |
| Vector menus: rows, scrolling, key slots, help, body text, wrapping; drawing | `src/shell/pausemenu.mjs` (new), `ProductionDisplay.drawPauseMenu` in `src/render/production.mjs` |
| Settings v7, toggle action, routing | `src/shell/records.mjs`, `src/app/storage.mjs`, `src/app/bindings.mjs`, `src/app/routing.mjs` |
| Resume history hook | `src/shell/suspend.mjs`, `src/app/suspendops.mjs` |
| Archived review page | `tools/build.mjs` (`ARCHIVED`), `dist/redux-candidate.html` (unchanged bytes) |
| Tests | `tests/m6b.test.mjs`, `tests/m6b-menus.test.mjs` (new); updated: `records`, `display`, `m4a`, `m5`, `m6a`, `redux-candidate`, `browser-smoke.mjs`, `release-qa.mjs` |
| Evidence | `tools/m6b-capture.mjs` (new), `docs/evidence/m6b/` |
