# M7 — Presentation and responsiveness

Branch `feature/m7-presentation`, from `main` at `98f4bdc`. Draft; not merged, not deployed. `main` and
`preview` are unchanged.

The game still takes 20.05 steps a second with the same rules, collisions, movement, timing, scores,
sounds, replays and saved runs. M7 changes only **when and where the picture is drawn**: on every display
frame instead of only on the frames where the game stepped, and the ship's position follows the mouse
from the next display frame on.

## Candidate identity

| File | Identity |
|---|---|
| `dist/index.html` (the game) | 897,987 bytes, SHA-256 `f77e2cd919960512589a8093c3421ebf5017f1bbbb18f88c5e7cbad5b6628360` (from M6C on `main` `98f4bdc`: `a86c679f…`) |
| `dist/visual-lab.html` (M3C lab) | unchanged: SHA-256 `4a8ef74bef5b535d76326474ede3ea484215a99c2c54299ae8fe4b5881bb9291` |
| `dist/m6a-lab.html`, `dist/redux-study.html` | unchanged (no module they bundle changed) |
| `dist/redux-candidate.html`, `dist/m1-index.html` | archived builds, unchanged |

Pinned playtest URL: in the draft pull request (it names the commit, so it cannot be written into that commit).

## The comparison tool

| Control | What it does |
|---|---|
| **F9** | Switches the presentation: 20 Hz (original) → Smooth → Interpolated (+1 step) → back. A toast names the one in force. Works anywhere: menus, play, pause. |
| **F10** | Shows or hides the measurements: display rate, how often a picture is drawn, distinct pictures per second, the gaps between pictures, the cost of drawing, and mouse-to-ship latency. |
| `?present=step`, `?present=smooth`, `?present=interp` | Starts the page in that presentation (default: Smooth). |

F9 and F10 are reserved keys, so they can never be bound to a game action. On a Mac keyboard they may need
**fn**. Neither key changes anything stored, so a playtest can switch back and forth freely.

## The three presentations

* **20 Hz (original).** The page draws exactly as before M7: once on each display frame that took a game
  step, and on input that changes a menu. Same draw calls, same frames.
* **Smooth (default).** Right after each real step, a render-only copy of the game (the *twin*) takes the
  next step with the input held at that moment. Every display frame then draws the picture moved from
  the real step towards the twin's step, in proportion to the time passed. The motion between steps is
  the game's own next step, worked out by its own rules, not a guess. If the player does nothing new,
  the real step lands exactly where the twin did (checked on every step of several thousand, below).
  Nothing is held back, so nothing appears later than in 20 Hz.
  The ship follows the mouse at once. Each frame works out where the next step will put the ship from
  the mouse movement it has not yet taken, using the game's own steering arithmetic (sensitivity,
  carried remainder, per-step cap, wrapping), and draws it there. When the step comes, the game puts
  it in the same place, so it never snaps.
* **Interpolated (+1 step), for comparison.** The textbook method: every frame draws the picture
  between the previous step and the current one. Smooth too, but everything, the ship included, is
  shown one step (about 50 ms) late. This is the extra step of latency the brief rules out. It is kept
  only so the owner can feel the difference.

### What moves between steps, and what does not

Only coordinates move, and only between shapes that are clearly the same object in both steps: the same
kind (flipper, tanker, spiker, fuseball, pulsar, plasma, shot), the same number of lines, close enough.
For shots and plasma, they must also be in the same lane and moving the right way. The objects keep the
**current step's** structure:

* A shape that appears in a step appears when that step is taken. One that is gone (shot down, a shot
  that hit) is gone then. That is the same moment as in 20 Hz.
* Moving smoothly: the board's entrance (the field riding in) and the travel stars, the fly-through
  between levels and the fly-out after the last ship, enemies, shots and enemy plasma, debris, spikes
  growing and shrinking, and the Redux debris sparks, hit glows and zap cascade (their age advances by
  the same fraction of a step).
* Never moved between steps: explosion pixels (each step is a frame of the original's explosion
  animation), text and numbers (score, level, messages), colours and palette flashes, and the spare
  ships. These change exactly when the game steps.
* The ship is never slid between lanes. It is where the game put it, or where the pending mouse
  movement will put it. Lane changes stay crisp, as in the original.
* Keys and gamepad directions steer as before. The game reads them when it steps, so a preview could
  show a move the game never makes (a tap shorter than a step).

### Menus and the logo

The ARASHI sweep, its lightning and the REDUX mark's sizzle are made of step events. Each step lights
whole segments, or draws a new random lightning bolt. There is no in-between position to show, and
inventing one would change the approved look, so they still change 20 times a second. What does move
continuously on the menus is now drawn on every frame:
* the demo games behind the menu (they are games, with everything above);
* the Redux backdrops with motion (starfield, nebula, aurora).

On a still menu (the black backdrop), nothing is redrawn between steps, so no identical frames are
repeated. Menu input (keys, hover, the wheel) is drawn on the next frame, as before.

### Even pacing, at 60 Hz and above

The picture is drawn on every display frame (60, 120, 144, 240 Hz...) while drawing keeps up. A browser
can fall behind in two ways: drawing costs more than 70 % of the display's frame time, or frames keep
arriving late. Then the page draws every second frame (or every third, ...), evenly, as long as that
still gives at least 24 pictures a second. Past that it draws only the frames that took a step, which
is exactly the 20 Hz presentation, so Smooth never shows fewer pictures than the original. It returns to
every frame once drawing is cheap again. The game's step timing never depends on any of this.

## Measurements

Measured on the page itself (`render/present.mjs` `PresentStats`, the same numbers F10 shows), by
`tests/m7-browser.mjs`. Each run is a review start (level 1, seed 4242) in the Redux appearance and in
Classic. It measures the entrance, then six seconds of play with scripted mouse moves at uneven times,
fire, and key turns.

* *Distinct pictures* counts drawn frames whose picture differs from the one before. Repeated identical
  frames do not count.
* *Mouse → ship* is the time from a mouse movement to the first frame drawn with the ship moved.

### Chrome 150.0.7871.125 (headless, 60 Hz display, 1100 × 860)

| Look | Presentation | Phase | Steps/s | Pictures/s | Distinct/s | Gap between pictures | Draw p50 / p95 | Mouse → ship p50 / p95 |
|---|---|---|---|---|---|---|---|---|
| Redux | 20 Hz | entrance | 20.26 | 20.3 | 20.3 | 50.0 ± 0.1 ms | 0.4 / 0.6 ms | – |
| Redux | 20 Hz | play | 20.22 | 20.2 | 20.2 | 49.9 ± 1.5 ms | 0.6 / 0.9 ms | 24.2 / 47.4 ms |
| Redux | Smooth | entrance | 20.16 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 0.4 / 0.5 ms | – |
| Redux | Smooth | play | 20.11 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 0.6 / 0.8 ms | **8.6 / 14.0 ms** |
| Redux | Interpolated | entrance | 20.16 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 0.4 / 0.6 ms | – |
| Redux | Interpolated | play | 20.17 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 0.7 / 0.9 ms | arrives one step after 20 Hz |
| Classic | 20 Hz | entrance | 20.08 | 20.1 | 20.1 | 50.0 ± 0.1 ms | 0.2 / 0.4 ms | – |
| Classic | 20 Hz | play | 20.22 | 20.2 | 20.2 | 49.9 ± 1.5 ms | 0.2 / 0.4 ms | 26.8 / 47.8 ms |
| Classic | Smooth | entrance | 20.16 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 0.3 / 0.4 ms | – |
| Classic | Smooth | play | 20.00 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 0.3 / 0.4 ms | **8.6 / 14.8 ms** |
| Classic | Interpolated | entrance | 20.16 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 0.3 / 0.5 ms | – |
| Classic | Interpolated | play | 20.22 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 0.3 / 0.4 ms | arrives one step after 20 Hz |

How to read the latency:
* **20 Hz:** the ship moves at the next game step, about 25 ms after the input (median) and up to 50 ms.
* **Smooth:** it moves at the next display frame, about 9 ms (median) and under one 60 Hz frame at p95
  in Chrome. That is roughly three times quicker, and no step of latency is added anywhere.
* **Interpolated:** a "first movement" figure would be misleading, because the ship is always still
  catching up with earlier moves. By construction it reaches the position an input leads to one full
  step (about 50 ms) after 20 Hz shows it.

The game steps 20.05 times a second in every row. The difference from 20.05 is measurement-window
granularity.

### Higher refresh rates (Chrome, display clock driven at the given rate)

Headless browsers present at 60 Hz, so for these runs the page's animation frames are driven by a display
clock of the given rate (exact timestamps, as such a display gives). Smooth, Redux, level 3, holding fire:

| Display | Canvas | Steps/s | Pictures/s | Distinct/s | Drawing | Gap sd | Draw p50 / p95 |
|---|---|---|---|---|---|---|---|
| 60 Hz | 1101 × 825 | 20.09 | 60.3 | 60.3 | every frame | 0.00 ms | 0.6 / 0.9 ms |
| 120 Hz | 1101 × 825 | 20.05 | 120.3 | 120.3 | every frame | 0.00 ms | 0.6 / 0.9 ms |
| 144 Hz | 1101 × 825 | 19.93 | 144.3 | 144.3 | every frame | 0.00 ms | 0.6 / 0.8 ms |
| 240 Hz | 1101 × 825 | 20.43 | 240.4 | 240.4 | every frame | 0.00 ms | 0.6 / 0.8 ms |
| 60 Hz | 2201 × 1651 | 20.09 | 60.3 | 60.3 | every frame | 0.00 ms | 0.6 / 0.9 ms |
| 120 Hz | 2201 × 1651 | 20.05 | 120.3 | 120.3 | every frame | 0.00 ms | 0.6 / 0.8 ms |
| 144 Hz | 2201 × 1651 | 20.09 | 144.3 | 144.3 | every frame | 0.00 ms | 0.6 / 0.8 ms |
| 240 Hz | 2201 × 1651 | 20.03 | 240.4 | 240.4 | every frame | 0.00 ms | 0.6 / 0.7 ms |

The Node tests (below) prove the same against the page's own accumulator at 60, 75, 120, 144, 165 and
240 Hz, with and without frame-time jitter. The step count is the same as 20 Hz to within one step over
six seconds, and the games are identical. A new picture is drawn on every frame. Within each step, the
riding field moves in exact proportion to the time passed (worst deviation under 1 %).

### Firefox 148.0.2 (headless, software rendering)

| Look | Presentation | Phase | Steps/s | Pictures/s | Distinct/s | Gap between pictures | Draw p50 / p95 | Mouse → ship p50 / p95 |
|---|---|---|---|---|---|---|---|---|
| Redux | 20 Hz | entrance | 20.08 | 20.1 | 20.1 | 50.0 ± 0.3 ms | 2.0 / 5.0 ms | – |
| Redux | 20 Hz | play | 20.11 | 20.1 | 20.1 | 49.9 ± 1.5 ms | 6.0 / 7.0 ms | 27.0 / 46.0 ms |
| Redux | Smooth | entrance | 20.16 | 60.2 | 60.2 | 16.7 ± 0.2 ms | 2.0 / 5.0 ms | – |
| Redux | Smooth | play | 20.17 | 60.2 | 60.2 | 16.7 ± 0.2 ms | 6.0 / 8.0 ms | **17.4 / 39.8 ms** |
| Redux | Interpolated | entrance | 20.08 | 60.2 | 59.5 | 16.7 ± 0.2 ms | 2.0 / 4.0 ms | – |
| Redux | Interpolated | play | 20.00 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 6.0 / 8.0 ms | arrives one step after 20 Hz |
| Classic | 20 Hz | entrance | 20.16 | 20.2 | 20.2 | 50.0 ± 0.2 ms | 3.0 / 4.0 ms | – |
| Classic | 20 Hz | play | 20.22 | 20.2 | 20.2 | 49.9 ± 1.5 ms | 4.0 / 4.0 ms | 27.0 / 45.0 ms |
| Classic | Smooth | entrance | 20.08 | 60.2 | 60.2 | 16.7 ± 0.1 ms | 3.0 / 5.0 ms | – |
| Classic | Smooth | play | 20.16 | 60.2 | 60.2 | 16.7 ± 0.2 ms | 4.0 / 5.0 ms | **19.0 / 42.7 ms** |
| Classic | Interpolated | entrance | 20.16 | 60.2 | 59.8 | 16.7 ± 0.2 ms | 3.0 / 4.0 ms | – |
| Classic | Interpolated | play | 20.11 | 60.2 | 60.2 | 16.7 ± 0.2 ms | 4.0 / 7.0 ms | arrives one step after 20 Hz |

Firefox's headless renderer draws in software, so Redux costs 6–8 ms a frame here (about 10 times
Chrome's). At 60 Hz it still draws every frame. Mouse to ship: 17–19 ms against 27 ms in 20 Hz.
The same clock-driven runs show the cadence at work when drawing costs more than the display allows.
It draws every second, third, fourth or fifth frame, the game still takes 20.05 steps a second, and
every drawn frame is a new picture:

| Display | Canvas | Steps/s | Pictures/s | Distinct/s | Drawing | Gap sd | Draw p50 / p95 |
|---|---|---|---|---|---|---|---|
| 60 Hz | 1101 × 825 | 20.00 | 60.4 | 60.4 | every frame | 0.00 ms | 6.0 / 10.0 ms |
| 120 Hz | 1101 × 825 | 19.73 | 66.8 | 66.8 | every 2 frames | 3.29 ms | 6.0 / 9.0 ms |
| 144 Hz | 1101 × 825 | 20.09 | 49.7 | 49.7 | every 3 frames | 1.98 ms | 6.0 / 12.0 ms |
| 240 Hz | 1101 × 825 | 20.03 | 83.0 | 83.0 | every 4 frames | 3.93 ms | 6.0 / 9.0 ms |
| 60 Hz | 2201 × 1651 | 20.15 | 56.3 | 56.3 | every 2 frames | 4.36 ms | 10.0 / 18.0 ms |
| 120 Hz | 2201 × 1651 | 19.69 | 60.5 | 60.5 | every 2 frames | 0.00 ms | 10.0 / 12.0 ms |
| 144 Hz | 2201 × 1651 | 20.06 | 49.3 | 49.3 | every 3 frames | 1.72 ms | 11.0 / 12.0 ms |
| 240 Hz | 2201 × 1651 | 20.04 | 57.8 | 57.8 | every 5 frames | 2.34 ms | 10.0 / 12.0 ms |

### WebKit 17.4 (Playwright automation build)

| Look | Presentation | Phase | Steps/s | Pictures/s | Distinct/s | Gap between pictures | Draw p50 / p95 | Mouse → ship p50 / p95 |
|---|---|---|---|---|---|---|---|---|
| Redux | 20 Hz | entrance | 20.07 | 20.1 | 20.1 | 49.8 ± 4.8 ms | 1.0 / 1.0 ms | – |
| Redux | 20 Hz | play | 20.05 | 20.1 | 20.1 | 49.9 ± 3.5 ms | 1.0 / 1.0 ms | not measurable (automation sends no movement) |
| Redux | Smooth | entrance | 20.08 | 60.2 | 59.7 | 16.7 ± 1.1 ms | 1.0 / 1.0 ms | – |
| Redux | Smooth | play | 20.06 | 60.2 | 60.2 | 16.7 ± 1.0 ms | 1.0 / 1.0 ms | not measurable (automation sends no movement) |
| Redux | Interpolated | entrance | 20.08 | 60.2 | 59.3 | 16.7 ± 1.0 ms | 1.0 / 1.0 ms | – |
| Redux | Interpolated | play | 20.17 | 60.2 | 60.2 | 16.7 ± 1.1 ms | 1.0 / 1.0 ms | arrives one step after 20 Hz |
| Classic | 20 Hz | entrance | 20.07 | 20.1 | 20.1 | 49.8 ± 4.7 ms | 1.0 / 1.0 ms | – |
| Classic | 20 Hz | play | 20.12 | 20.1 | 20.1 | 49.9 ± 2.9 ms | 0.0 / 1.0 ms | not measurable (automation sends no movement) |
| Classic | Smooth | entrance | 20.16 | 60.2 | 60.0 | 16.7 ± 1.1 ms | 0.0 / 1.0 ms | – |
| Classic | Smooth | play | 20.11 | 60.2 | 60.2 | 16.7 ± 1.1 ms | 0.0 / 1.0 ms | not measurable (automation sends no movement) |
| Classic | Interpolated | entrance | 20.04 | 60.4 | 59.2 | 16.6 ± 1.3 ms | 0.0 / 1.0 ms | – |
| Classic | Interpolated | play | 20.11 | 60.2 | 60.2 | 16.7 ± 1.1 ms | 0.0 / 1.0 ms | arrives one step after 20 Hz |

Automated WebKit sends mouse moves without movement (`movementX` 0, as in the M5 and M6 smoke runs), so
mouse latency cannot be measured there. Its clock-driven runs draw every frame at every rate:

| Display | Canvas | Steps/s | Pictures/s | Distinct/s | Drawing | Gap sd | Draw p50 / p95 |
|---|---|---|---|---|---|---|---|
| 60 Hz | 1101 × 825 | 20.18 | 60.3 | 60.3 | every frame | 0.00 ms | 1.0 / 2.0 ms |
| 120 Hz | 1101 × 825 | 19.95 | 120.3 | 120.3 | every frame | 0.00 ms | 1.0 / 1.0 ms |
| 144 Hz | 1101 × 825 | 20.00 | 144.3 | 144.3 | every frame | 0.00 ms | 1.0 / 1.0 ms |
| 240 Hz | 1101 × 825 | 20.43 | 240.4 | 240.4 | every frame | 0.00 ms | 1.0 / 1.0 ms |
| 60 Hz | 2201 × 1651 | 20.00 | 60.3 | 60.3 | every frame | 0.00 ms | 1.0 / 2.0 ms |
| 120 Hz | 2201 × 1651 | 19.95 | 120.3 | 120.3 | every frame | 0.00 ms | 1.0 / 1.0 ms |
| 144 Hz | 2201 × 1651 | 19.88 | 144.3 | 144.3 | every frame | 0.00 ms | 1.0 / 1.0 ms |
| 240 Hz | 2201 × 1651 | 20.03 | 240.4 | 240.4 | every frame | 0.00 ms | 1.0 / 1.0 ms |

All these runs were taken on the same build, with the machine otherwise idle. Earlier attempts under a
load average above 100 (other sessions' browsers) are not reported. The page behaved as designed even
then: when Firefox could not keep up, the cadence stepped down to one picture a step.

### Cost

* **The twin:** about 0.5 ms to copy the game, plus one extra game step and the pairing. That comes
  to roughly 2 ms per game step in Node: about 4 % of one core at 20 steps a second. Only Smooth makes
  a twin.
* **Presented frames:** building one takes about 0.05 ms; the drawing itself is the same as before.
* **Pairing:** 0.3–0.8 ms per step.
* **Power:** drawing at the display's rate costs more battery than 20 Hz, so 20 Hz stays available
  on F9.

## Deterministic equivalence

`tests/m7-present.test.mjs` (11 tests, in `node --test tests/`):

* Presenting never changes the game. Levels 1, 6, 9, 17 and 33 run through the intro, play, deaths,
  fly-throughs and the end in every presentation, with frames built at five fractions of every step and
  the twin stepping. After every step:
  * the game's full snapshot and display list are byte-identical to before presenting;
  * the state hash equals that of the same game run with nobody presenting it.
* The twin is a true copy. It shares only the read-only level data, a demo's recording and the field's
  geometry tables. Its step is exactly the real next step (state hash and display list) on every step of
  levels 1, 4, 9, 22 and 33 and of a demo.
* The mouse preview equals the game's next ship position on every steered step (> 5,000 checks). That
  covers all five mouse modes, three sensitivities and the wheel. There is no preview with a key held,
  in a demo, or outside play. The previewed ship is drawn with the game's own outline and rim lines.
* Presented frames keep the current step's structure:
  * same lines, same colours, explosion pixels unmoved;
  * a paired line ends exactly where the next step draws it, and an unpaired one stays put;
  * in Smooth the ship is never slid between lanes.
* Pairing follows objects: shots outwards in their own lane, the entrance field line for line, stars
  only outwards along their rays.
* The step timing is the page's unchanged accumulator: the same step count and the same game at 60 to
  240 Hz, with and without jitter.
* The cadence:
  * draws every frame when it can, and every second frame evenly when it cannot;
  * falls back to one picture per step when even that is too slow, so never fewer than 20 Hz;
  * recovers when drawing is cheap again.
* Drawing a presented frame leaves the Redux history (debris, glows, zap, trail) exactly as it was, in
  Classic and in the appearances. A menu demo is presented through its demo.
* In the browser (`tests/m7-browser.mjs`), the replay recorded during each presentation replays in Node
  to the live game's exact state.

Unchanged by M7, byte for byte against `main`: `src/core/`, `src/shell/`, `src/audio/`,
`src/render/fx/`, `display.mjs`, `canvas.mjs`, `scene.mjs` and the other render modules the labs
bundle. The lab pages' builds are therefore identical.

## Regression results

All on the candidate build (`f77e2cd9…`):

| Suite | Result |
|---|---|
| `node tools/build.mjs --check` | every page matches its sources; lab pages unchanged |
| `node --test tests/` with `ARASHI_UPSTREAM` = pulkomandy/Arashi `9478ac6` | 332 / 332 (321 before M7, plus the 11 in `tests/m7-present.test.mjs`) |
| `tests/m7-browser.mjs` | Chrome 85, Firefox 67, WebKit 83 checks passed |
| `tests/browser-smoke.mjs` (default presentation: Smooth) | Chrome 441, Firefox 439, WebKit 439 checks passed; no console problems; navigation retries 0 |
| `tests/release-qa.mjs` | 16 pass / 0 fail in Chrome, Firefox and WebKit, including the M4B suspended run resuming to the same state |

## Files

* `src/render/present.mjs` (new): the twin, the mouse preview, pairing, presented frames, the cadence,
  the measurements.
* `src/render/production.mjs`: draws a presented frame when given one. The Redux decoration ages move by
  the frame's fraction and are put back exactly.
* `src/app/main.mjs`: the presenter in the page loop, F9 / F10, `?present=`, the stats overlay, the
  test handle `__arashi.present`. The step accumulator is untouched.
* `src/app/input.mjs`: `InputState.peek()` (what the next step would take, taking nothing).
* `tests/m7-present.test.mjs`, `tests/m7-browser.mjs` (new); `tests/m5.test.mjs` reads this record;
  `tools/page.html`, `tools/build.mjs` (M7 label); `README.md`.

## Remaining risks and owner decisions

1. **The default.** Smooth is the default on this branch, so every playtest starts in it. Whether it
   stays the default, becomes a stored setting, or 20 Hz stays default is the owner's call. Making it a
   stored setting would change the settings record, which M7 deliberately does not touch.
2. **Real high-refresh hardware is untested.** The 120/144/240 Hz figures come from a display clock
   driven at those rates in Chrome. The real cost of compositing on the GPU at those rates on the
   owner's display may be higher. The cadence then halves the drawing evenly. F10 shows what is
   happening on the owner's own screen.
3. **Mouse preview edge case.** When a flipper holds the ship's lane at the moment of a step, the game
   keeps the ship where it was. The preview cannot know that in advance, so the ship can show one lane
   further for less than one step. Rare, and corrected at the step.
4. **New input during a step.** Anything the player starts after a step, such as a new shot, a zap, or
   firing, appears at the next step, exactly as in 20 Hz, not earlier. Only steering is previewed.
5. **Logo, lightning and REDUX sizzle stay at 20 Hz** by design (step events of the original title).
   Smoothing them would need new in-between drawing, which is a design change for the owner.
6. **Keys and gamepad steer per step** as in the original, and are not previewed, for the reason above.
7. **Browsers.** Chrome, Firefox and WebKit 17.4 (automation build) only; Safari is not tested (owner
   ruling). Headless Firefox draws Redux slowly in software and under machine load. There the cadence
   steps down, as designed (see the Firefox figures).
8. **Battery.** Drawing at the display rate costs more power than 20 Hz (see Cost).
