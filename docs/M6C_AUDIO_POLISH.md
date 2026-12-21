# M6C — audio polish: menu and start-up sounds

Owner: Nate. PMO: ChatGPT. A narrowly scoped candidate for owner playtesting and PMO review; **not merged, not deployed**. The public preview (`preview` branch, PMO-managed) is unchanged.

## Identity

| Item | Value |
|---|---|
| Branch | `feature/m6c-audio-polish`, from the frozen M6B candidate `7757dc0a8ce22d3145f186f79beb4bb37b623a63` (draft PR #25; owner playtest successful 2026-12-20). No rebase, no squash. |
| Candidate commit | the head of the draft PR; the exact SHA is in the PR description. A document cannot name the commit that contains it. |
| `dist/index.html` (the game) | 860,750 bytes, SHA-256 `a86c679fb1a1b454a05c48fe180a201b1052e7b44b281a69d8b634588342262c` (accepted M6C `c381442`: `8d1530d8…`; first M6C commit 6c32b58: `978c8653…`) |
| `dist/visual-lab.html` (M3C lab) | unchanged: SHA-256 `4a8ef74bef5b535d76326474ede3ea484215a99c2c54299ae8fe4b5881bb9291` |
| `dist/m6a-lab.html`, `dist/redux-study.html` | unchanged (byte-identical rebuilds) |
| `dist/redux-candidate.html`, `dist/m1-index.html` | archived builds, unchanged |
| Listening copies | `docs/evidence/m6c/*.wav` (11,127 Hz, as the game plays them, at their in-game level relative to a game sound) — `node tools/render-sounds.mjs <dir> --ui` |

## The brief

Native arcade-style sound feedback for menu movement, value changes, confirming, Back/Cancel and attempting a disabled action; a lightning crack synchronized with REDUX first appearing; one randomly selected single-shot sound synchronized with the initial game board entrance. Short, distinctive, quieter than gameplay audio; once per meaningful action; nothing excessive during hover, held keys, repeated scrolling or submenu transitions; existing audio settings, mute, volume, focus and autoplay rules respected; missed start-up sounds never queued. No change to gameplay, timing, visual settings, controls, storage or the approved vector menu design. Automated browsers muted.

## What plays, and when

| Sound | When | What it is | Length |
|---|---|---|---|
| **move** | the selection moves to another row (keys, D-pad/stick, hover, wheel), a key row's other slot, High Scores scrolls | a thin high tick (new) | 0.05 s |
| **change** | a value changes: ←/→, a click on a value's arrows, Enter on a value row, the volume keys, the renderer key on a menu, High Scores' other table, a key assigned or cleared | two quick steps up (new) | 0.07 s |
| **confirm** | a row's action is chosen: Enter/Space, gamepad A, a click (Start game, Settings and its pages, Resume, Save game, Restart, Yes, …) | a rising three-note arpeggio (new) | 0.17 s |
| **back** | Escape / gamepad B / the Back row / Cancel; Escape resuming the pause menu; Start resuming a pause; leaving High Scores; cancelling a key capture; Escape stopping an auto-resume countdown | a falling chirp (new) | 0.12 s |
| **denied** | a disabled row is tried (the menu then says why, as before), or a reserved key is refused | two low buzzes (new) | 0.17 s |
| **crack** | the step the REDUX mark first draws on the main menu: once per visit, not again when REDUX returns after Settings, High Scores or a demo | the opening 0.7 s of the game's own **Blast** (the original's title lightning) from the chosen sound set, faded out | 0.7 s |
| **entrance** | the step the first field of a new game starts to ride in after the starfield (a new game, Restart, a saved game, a review start); not later levels, not a resumed suspended run | one of four, chosen at random, never the same twice running: *rise* (a filtered sweep up), *warp* (a warbling dive), *stab* (a chord bending into place), *arp* (a fast climbing arpeggio) — all new | 0.5–0.62 s |

The level select, name entry, game over and gameplay keep exactly their original sounds (M3B); nothing was added there. The menu sounds are new recipes in the same 11 kHz, 7-bit style as the authored effects (`src/audio/synth.mjs` layers), so they sit with either sound set. The crack reuses the Blast already shipped (owner decision 2026-12-15, THIRD_PARTY.md); with "New effects" chosen it is the authored Blast.

**One change to an existing sound.** The main menu used to start with the full 3-second Blast as ARASHI begins to sweep in (carried over from the original title loop). With the crack now on REDUX half a second later, the two would overlap, so the sweep-start Blast is gone; the crack replaces it. A demo started from the main menu still opens with the original's Blast, as on the title.

## REDUX after ARASHI is complete (owner ruling 2026-12-21)

The owner clarified the 2026-12-20 REDUX timing: "a half second after ARASHI finishes appearing, not begins". REDUX now starts to draw exactly 10 steps (0.5 s) after the step on which the ARASHI sweep completes, and never while ARASHI is still writing out. Coming back to the menu (after Settings, High Scores or a demo) shows the complete logo at once and REDUX half a second later, as before. The crack moves with REDUX: it still plays on REDUX's first step, once per visit. `src/shell/mainmenu.mjs` (`sinceSwept`); `brand.mjs` and `logo.mjs` are unchanged.

## Start prompt (owner direction 2026-12-20, after the first M6C candidate)

Browsers let a page make sound only after a click or a key. With the first candidate, the crack on the very first visit was always missed: REDUX appears half a second after the page opens, before any gesture. Now, when the page opens with sound locked, it shows **CLICK OR PRESS ANY KEY** dead centre, in the menus' Redux lettering on the menu backdrop ([screenshot](evidence/m6c/start-prompt.png)), and the main menu holds still behind it: no logo sweep, no rows, no idle count, no demo. The first click on the playfield, or any key except browser shortcuts, modifiers and Tab, starts the sound and then the menu from its first step. So the ARASHI sweep, then REDUX and its crack, always play in full. The input does nothing else: it chooses no row. A gamepad button also passes the prompt, but browsers may not start sound for one.

- No prompt when sound would not be heard anyway: sound muted, Volume 0 or Effects volume 0, or no Web Audio. The menu then opens at once, as in M6B.
- Only on opening the page. Returning to the main menu later never shows it. Review links (`?level=` / `?seed=`) keep their own Start notice.
- Nothing is queued: the animation itself waits, and the crack is still due on REDUX's first step or never.
- Screen readers hear "Arashi Redux. Click or press any key to begin."; the line under the playfield says so too.

## How it behaves

- **Once per action.** Each menu action makes at most one sound, chosen after the action has run: a move only if the selection really moved, a change only if the value changed, confirm/back for the row's action, denied if the row is disabled. Opening or closing a submenu makes no sound of its own: only the confirm or back that caused it.
- **Held keys:** the first press sounds, auto-repeats never do (the selection still moves). **Hover and the wheel:** at most one tick every 0.12 s, so gliding across rows or spinning the wheel gives a few ticks, not one per row. **Every separate key press and click is heard**, however fast. The gamepad gives one press per push (it has no repeat).
- **Levels.** Menu sounds play at 0.12–0.14 and start-up sounds at 0.14–0.16 of full scale, against 0.5 for each game voice. Measured on the loudest 25 ms: every menu sound is quieter than a shot, and every sound is under 0.6 × the typical (median) game sound, with either sound set (tested).
- **Their own voices.** Menu sounds use a voice named `ui` (a new one cuts the last), start-up sounds `stinger`. They never take one of the original's two channels, never change its priorities or trace, and never count as game sounds. They pass through the existing effects volume, master volume and mute.
- **Settings.** Sound muted, Volume 0 or Effects volume 0 silences them like everything else. Changing a volume sounds at the new level.
- **Autoplay and focus.** Before the first click or key nothing can play (the start prompt waits for it); a menu sound may start the sound with its own key or click. The crack and the entrance sound play only if sound is already running at that moment: in the background or while the game is paused they are **missed and never played later**. A hidden page makes no menu sounds; in the background the sound is suspended (as since M3B), so a hover there stays silent.
- **Nothing in the game changes.** The sounds are chosen by the page from what the menus and screens already show; `src/core` and `src/shell` do not know about them. The entrance moment is read from the game's state (`fieldRidingIn`: intro, starfield finished, field one step in); the random choice uses its own generator, never the game's.

## Files

- `src/audio/uicues.mjs` (new): the recipes, levels, crack, entrance pick, pacing rules (`UiCuePolicy`) and `fieldRidingIn`.
- `src/audio/engine.mjs`: `cue()` with the `ui` / `stinger` voices, `uiTrace` and `uiPlayed` (browser checks), separate buffers.
- `src/audio/synth.mjs`: the layer renderer is exported as `renderLayers` (the effects render byte-identically, checked).
- `src/app/main.mjs`: every vector-menu action names its sound; High Scores; key capture; the crack and entrance hooks after each step; the start prompt (`gate`, `passGate`; `__arashi.gate` for checks).
- `src/shell/mainmenu.mjs`: no Blast at the start of the sweep.
- `tools/render-sounds.mjs --ui`, `tools/page.html` / `tools/build.mjs` (M6C label), `README.md`.

Not changed: game rules and timing, input routing and bindings, settings record (v7) and every other stored record, display and renderers, menu rows, layout and lettering, the pinned lab pages. The start prompt is the one addition to the menu flow (owner direction).

## Tests

- `tests/m6c-audio.test.mjs` (new, 12 tests): lengths, determinism and 7-bit grain; the crack is the set's Blast, cut and faded; loudness against both sound sets; the entrance pick (random, all four, no repeat); pacing (repeats silent, glide and wheel paced, every key and click heard, gamepad duplicates merged); the engine before a gesture (missed start-up sounds never play after unlocking), own voices and levels, no gameplay channel/count/trace touched, mute and both volumes, background suspension, sound-set switch; the entrance due on exactly the step the field first moves (levels 1, 7, 33) with the game state hash identical to an unobserved game; the main menu has no sweep-start Blast, REDUX first draws on step 11, a demo still opens with Blast; the page wiring.
- Start prompt (browser smoke): the page opens on the prompt with nothing moving, no rows and sound locked; a modifier key alone does not pass it; a click passes it, starts sound and chooses nothing; after Enter on the prompt the crack plays on REDUX's first step (10 steps after ARASHI) and no row was chosen; opened muted there is no prompt. `gotoPlain()` and the release QA pages pass it with a key, as a player does.
- `tests/browser-smoke.mjs`, new M6C section in Chrome, Firefox and WebKit, from the page's own sound trace: a key ticks; a held key ticks once (four repeats silent); value change, confirm into Settings and Audio (submenus silent), Escape and the Back row as back; muted and Effects volume 0 silence them; gliding over rows and a wheel spin are paced; menu sounds never count as game sounds; a click on Start game confirms once; a pause during the starfield, Save game there is denied with its reason, no entrance sound while paused, Escape resumes with back, then exactly one entrance sound on the step the field rides in; Restart gives one new (different) entrance sound; back on the main menu one crack on REDUX's first step, none when REDUX returns after Settings; High Scores confirm, change, back. The existing sound check now expects no Blast at the menu's start.
- Results after the REDUX correction (2026-12-21, on `main`): Node 321/321, smoke Chrome 441 / Firefox 439 / WebKit 439, release QA 16/0 ×3 (docs/RELEASE_CANDIDATE.md).
- Results on the accepted candidate: Node 321/321 with `ARASHI_UPSTREAM` (pinned upstream 9478ac6); browser smoke Chrome 441 / Firefox 439 / WebKit 439 with the start prompt (first M6C commit: 436 / 434 / 434; M6B: 405 / 403 / 403); release QA 16/0 in all three; `node tools/build.mjs --check` clean. Safari not tested (owner ruling). All automated browsers muted (`tests/mute.mjs`).

## For the owner's playtest

What to listen for: the crack as REDUX appears (open the page and click or press a key on the prompt; it is heard again each time the main menu comes back after a game); the menu sounds while moving, changing values, confirming, going back and trying Save game during a level's starfield; one entrance sound as the first field rides in (four variants, Restart to hear another). Things to judge: loudness against gameplay, whether hover ticks feel right, and whether any of the four entrance sounds should go.
