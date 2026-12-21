# Changelog

Arashi Redux: a browser port of Juri Munkki's Macintosh Arashi. Each milestone's document in `docs/` has
the detail, the evidence and the checks.

## v0.9.0-beta.1 (2026-12-21): beta

The owner approved M7 at `1dcf8b4` and declared the project beta complete. This is the first tagged
build. It is not a 1.0 release and it is not deployed. Release record: docs/RELEASE_v0.9.0-beta.1.md.
Everything below is in the beta.

### M7: Presentation and responsiveness (PR #27, `1dcf8b4`)
- The picture is drawn on every display frame (60 Hz and higher), not only when the game steps. The game
  still steps 20.05 times a second with the same rules, timing, scores, sounds, replays and saved runs.
- The ship follows the mouse on the next display frame. It stops where an enemy would stop it.
- Enemies, shots, debris, stars and level transitions move smoothly between steps. Each shape is paired
  with the game object that drew it, so nothing slides into a different object.
- An adaptive cadence never shows fewer pictures than the original 20 Hz.
- F9 switches between the original 20 Hz, Smooth (the default) and Interpolated for comparison. F10 shows
  frame pacing and input latency.
- Owner playtest fixes:
  - Classic field lines are drawn whole between steps.
  - A margin round the picture, so the HUD no longer touches the window's edges.
  - REDUX appears the moment ARASHI is complete.
  - Choosing a level no longer plays the shot sound.

### M6C: Audio polish (PR #26)
- Short, quiet vector-menu sounds.
- A lightning crack as REDUX appears.
- One of four sounds as a new game's first field rides in.
- A "click or press any key" start prompt, so the first sounds can play.

### M6B: Production Redux (PR #25)
- Three owner-approved Redux appearances (Spectral, Glass, Rails) beside Classic, switched live (R or the
  pause menu's Look).
- The game opens on a vector main menu (Start game, Mode, Resume suspended run when one is stored, High scores, Settings),
  with a demo after 10 idle seconds.
- Settings, the pause menu and confirmations are vector menus; the HTML options window is gone.

### M6 / M6A: Redux visual direction (PRs #23, #24)
- A design lab and a real-replay study, which led to the approved appearances.

### M5: Release readiness (PR #21)
- QA matrix, owner checklist and reproducible builds.
- Shell fixes: modal focus and storage notices.

### M4B: Suspended runs (PR #19)
- Suspend run: the whole game in progress, one per mode, continued later exactly where it was. It is
  separate from the original Save game.

### M4A: Input and progression (PR #17)
- Remembered Arcade progress.
- Remappable keys and mouse buttons (Modern and Original presets).
- Gamepad, optional autofire, quick restart, optional auto-resume and an information line.

### M3C: Visuals (PR #15)
- Classic and Redux looks; Dynamic, subtle and black backgrounds; reduced flashing.
- The Arashi Redux title; an "Original look" preset.

### M3B: Sound (PR #13)
- The original Arashi sounds, events and two-channel rules, with authored alternative effects and sound
  settings.

### M3A: Classic shell (PR #11)
- The original title loop and demos, level select, Arcade and Practice, high scores with name entry, and
  saved games.

### M2A / M2B and the starfield (PRs #5, #6, #8, #9)
- Every original enemy (Tankers, Spikers, Fuseballs, Pulsars) on every level, doomsday levels included.
- The starfield between levels.
- The original mouse direction settings.

### M1: Classic vertical slice (PR #3)
- The first playable game (Flippers only) on the original geometry and timing.

### M0: Resource recovery (PR #2)
- The original Arashi data recovered and checked against the shipped 1.1.1 application.
