# M7 — Presentation and responsiveness

Branch `feature/m7-presentation`, from `main` at `98f4bdc`. Draft; not merged, not deployed. `main` and
`preview` are unchanged.

The game still takes 20.05 steps a second with the same rules, collisions, movement, timing, scores,
sounds, replays and saved runs. M7 changes only **when and where the picture is drawn**: on every display
frame instead of only on the frames where the game stepped, and the ship's position follows the mouse
from the next display frame on.

## PMO decisions (2026-12-21)

* Smooth stays the default presentation.
* There is no new stored presentation setting: the settings record is unchanged.
* F9 and F10 stay, as development diagnostics.
* The ARASHI sweep, its lightning and the REDUX sizzle keep their timing (20 Hz step events). The owner
  later moved REDUX's start to the moment ARASHI is complete (see *Owner playtest*); the sizzle itself is
  unchanged.

The follow-up review (below, *Follow-up: the ship, destruction, spawning and level changes*) found and
fixed three things. No approved visual and no game rule changed.
1. The mouse preview ignored enemies that stop the ship.
2. Look-alike shots and enemies could be paired with the wrong object.
3. A shot that shrinks with distance stood still for a step.

## Candidate identity

| File | Identity |
|---|---|
| `dist/index.html` (the game) | 911,557 bytes, SHA-256 `78acde99d6c2cfb304cd4cb1276fb0a3972c6e7a0a85246fb38e4331eeeaa804` (follow-up `5adcbca`: `168ec357…`; first M7 draft `d1bbcb3`: `f77e2cd9…`; M6C on `main` `98f4bdc`: `a86c679f…`) |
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
  carried remainder, per-step cap, wrapping). That includes where an enemy holding a lane or a lane edge
  stops the ship. The ship is drawn there. When the step comes, the game puts it in the same place, so
  it never snaps.
* **Interpolated (+1 step), for comparison.** The textbook method: every frame draws the picture
  between the previous step and the current one. Smooth too, but everything, the ship included, is
  shown one step (about 50 ms) late. This is the extra step of latency the brief rules out. It is kept
  only so the owner can feel the difference.

### What moves between steps, and what does not

Only coordinates move, and only between shapes drawn by the same game object in both steps. While a step
runs (real or the twin's), each enemy, shot and plasma bolt's drawing is tagged with the object that drew
it:
* flippers, tankers and pulsars: their slot;
* fuseballs: the slot whose state gives the drawn position;
* spikers and plasma: their lane;
* shots: the shot itself.

A slot that comes alive (a new enemy, a split, an arriving star) starts a new life, so it is never taken
for the enemy that died there. The pairs must also be close enough, and shots and plasma must keep their
lane and direction. Lines nothing tags (debris, fly-through spikes) pair as before, by colour and
nearness, and only within one phase of the game. Nothing pairs across a change of field. An object whose
drawing changes size between steps (a shot shrinks as it travels) keeps its shape and moves as a whole.
The objects keep the **current step's** structure:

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
  movement will put it. Lane changes stay crisp, as in the original. The one exception is a ship that
  has been caught: it falls down its own lane smoothly, like everything else that moves.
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

`tests/m7-present.test.mjs` (17 tests, in `node --test tests/`; the last six are the follow-up's):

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

## Follow-up: the ship, destruction, spawning and level changes (PMO 2026-12-21)

Checked with `tools/m7-pairing-audit.mjs`. It covers levels 1, 3, 6, 9, 13, 17, 22, 28, 33 and 40, with
two seeds each and up to 1,500 steps per game, using a scripted player who turns, fires, zaps, dies and
flies through. Every step and its twin's next step are paired as Smooth pairs them, and checked against
the objects that really drew each shape. `--nearest` repeats the run with the pairing before this
follow-up (look-alike shapes only).

### The ship when enemies stop it

The game steers the ship before anything else moves in a step (`stUpdate`). An enemy at the rim marks
the lane it holds, or the lane edge it holds, after the ship has moved. So between steps, those marks are
already exactly what the next step will read. The old preview ignored them: when a held edge or lane
stopped the ship, it showed the ship one or more lanes further on for up to one step, then snapped
back. The preview now walks lane by lane, as `updatePlayer` does:
* it stops at a held edge;
* it moves into a held lane, where the ship is caught;
* it shows nothing when the ship is caught in the lane it stands in (the mouse cannot move it then).

| Steered steps | Stopped by an enemy | Old preview wrong | New preview wrong |
|---|---|---|---|
| 12,999 | 15 | 15 (each a misleading ship, then a snap back) | **0** |

`tests/m7-present.test.mjs` adds two checks:
* Natural play on seven levels (three seeds each): every steered step's preview is the next step's
  ship, outline included.
* All 40 combinations of hold: flipper, plasma, fuseball, pulsar and spike marks; on an edge or a lane;
  both directions; on a closed and an open field. Each gives exactly the game's ship. A ship caught in
  its own lane gets no preview.

A ship that has been caught and is falling now moves down its lane smoothly. It used to drop in
20 Hz jumps while everything around it moved smoothly. A ship being steered is still never slid.

### Pairing during destruction, spawning and level changes

| Kind | Drawn | Look-alike pairing: wrong object | missed | By object: wrong | missed |
|---|---|---|---|---|---|
| Shot | 112,104 | 14,720 | 4,936 | **0** | **0** |
| Flipper | 16,825 | 145 | 1 | **0** | **0** |
| Pulsar | 8,952 | 16 | 0 | **0** | **0** |
| Fuseball | 12,341 | 5 | 0 | **0** | **0** |
| Spiker | 9,439 | 1 | 0 | **0** | **0** |
| Tanker | 3,826 | 0 | 0 | **0** | **0** |
| Plasma | 2,954 | 0 | 0 | **0** | **0** |

*Wrong object* means a shape slid towards a different object, for example:
* a shot that hit slid into the next shot up the lane;
* a dying flipper slid into its neighbour;
* a new enemy in a reused slot slid from where the old one died.

*Missed* means the same object stood still for a step. Most were shots that change size as they travel
(15 points near the rim, 6 further in).

Every drawn enemy, shot and plasma bolt is now known by its object (none untagged). Each pairs only with
itself, and every object present in both steps is paired. What stays unpaired is created or destroyed
by that step. Each of these cases has its own test:
* **Destruction:** an enemy or shot destroyed by the next step stays exactly where it is drawn until
  that step is taken, then is gone, as in 20 Hz. A superzap is the worst case, and nothing slides.
* **Spawning:** a new enemy appears when its step is taken. A slot reused for a new enemy is a new
  object, never paired with the one that died there.
* **Level changes:** nothing pairs across a new field. The step that finishes a fly-through still
  draws the old field, and is paired by the field it drew, so the fly-through runs smoothly to its end.
  Loose lines (debris, fly-through spikes) never pair across a change of phase (play, fly-through,
  fly-out, intro).

The object tags are recorded outside the game, in the same way as the Redux trace: the instance's
methods are wrapped for the length of a step, record only, and are put back afterwards. The game's state
is identical with and without them, step for step, on every level of the audit and of the tests.
Cost: about 0.015 ms per real step. The twin with tags and pairing comes to about 0.33 ms per step.

## Owner playtest (2026-12-21)

Four notes from the owner's playtest of `5adcbca`:

1. **Classic: field lines not drawn completely (an M7 fault, fixed).** In Smooth, the Classic field's lane
   lines showed only as stubs at the far rim between steps. Classic draws the field, the spikes and the
   spare ships as static lines, and Smooth paired each static line with the next step's line that ended at
   the same point, so it could keep a spike's far end while its top grew. A lane border ends at the same
   corner as a far-rim edge, so the border was blended towards that edge. Now a static line the next step
   draws again exactly stays exactly as it is. Only the lines left over pair by far end and colour, each
   partner once: in practice, the spikes that grow or shrink. Redux was not affected (it draws the field
   from the trace). New test: every static line both steps draw is drawn unchanged on every presented
   frame. Any line that moves keeps its far end and moves along its own lane line (7 levels; over 100,000
   lines checked; spikes seen moving). The old pairing fails it.
2. **HUD margins (the page).** The original draws its score and level number against the top of the
   screen, and the score to beat and Practice counters against its right edge. A digit is 2 × scale + 4
   tall with its bottom at y 34, so its top is y 0, exactly as `VADrawNumber` places it. The page now keeps
   a margin round the picture: the stage is padded by `clamp(6px, 2.2vmin, 22px)` and the canvas fills the
   rest. The keyboard focus ring moved from the canvas to the stage, so the margin lies inside it. The
   game, its frame and every renderer are unchanged; mouse positions are read from the canvas as before.
3. **REDUX without the wait (owner ruling).** REDUX now appears on the step ARASHI is complete
   (`REDUX_DELAY_STEPS` 0, was 10). The mark reveals itself from the logo's left and REDUX sits at its
   right, so its first steps draw nothing. `MainMenu.stepMark` takes those steps together on the step it
   starts: they draw nothing and use no random numbers, so the sizzle is exactly as before, only earlier.
   The crack plays on that step, as it always has with REDUX's first stroke. Coming back to the menu shows
   the logo and REDUX at once.
4. **No shot sound on choosing a level (owner ruling).** The original's level select plays PhazerIn, the
   sound of the player's shot, as a level is chosen. The page no longer plays the level select's sounds.
   The level select still makes the call; `src/shell/levelselect.mjs` is unchanged. The entrance sound
   (M6C) is still heard as the field rides in.

## Regression results

All on the candidate build (`78acde99…`, after the owner playtest fixes):

| Suite | Result |
|---|---|
| `node tools/build.mjs --check` | every page matches its sources; lab pages unchanged |
| `node --test tests/` with `ARASHI_UPSTREAM` = pulkomandy/Arashi `9478ac6` | 339 / 339 (321 before M7, plus the 18 in `tests/m7-present.test.mjs`) |
| `tools/m7-pairing-audit.mjs` | game state unchanged; ship preview 0 wrong in 12,999 steered steps; 0 wrong and 0 missed pairs for every kind |
| `tests/m7-browser.mjs` | Chrome 89, Firefox 72, WebKit 85 checks passed. Smooth drew the ship ahead of the game on the frame after a mouse move on 61–62 of 63 moves in Chrome and Firefox (step: 0). Chrome mouse→ship p50 10.3 ms smooth vs step's 20 Hz |
| `tests/browser-smoke.mjs` (default presentation: Smooth) | Chrome 441, Firefox 439, WebKit 439 checks passed (the level-select check now expects no PhazerIn); no console problems; navigation retries 0 |
| `tests/release-qa.mjs` | 16 pass / 0 fail in Chrome, Firefox and WebKit, including the M4B suspended run resuming to the same state |

**Measuring the preview in Firefox (2026-12-21).** Playwright's Firefox now gives mouse events that
the first-change latency cannot use. Some runs report movement counted from the capture's start (29, 59,
89, … for moves of 30): the ship then turns on every step whatever the mouse does. In others, smooth drew
the ship ahead of the game on 62 of 63 moves yet measured later than step. The previous build `5adcbca`
fails the old comparison on this machine in the same way. `tests/m7-browser.mjs` therefore checks the
preview directly in every browser whose automated moves carry movement: on the first frame after a mouse
move, smooth draws the ship ahead of the game's ship and step never does. It compares latency only in
Chrome and reports it elsewhere (Firefox this run: p50 22–23 ms smooth vs 27 ms step).

The measurement tables above are from the first draft (`d1bbcb3`). The follow-up changed only which
shapes pair and where the previewed ship stops, not when or how often the picture is drawn. Its browser
runs pass the same pacing, step-rate and replay checks.

## Files

* `src/render/present.mjs` (new): the twin, the mouse preview, pairing, presented frames, the cadence,
  the measurements.
* `src/render/production.mjs`: draws a presented frame when given one. The Redux decoration ages move by
  the frame's fraction and are put back exactly.
* `src/app/main.mjs`: the presenter in the page loop, F9 / F10, `?present=`, the stats overlay, the
  test handle `__arashi.present`. The step accumulator is untouched.
* `src/app/input.mjs`: `InputState.peek()` (what the next step would take, taking nothing).
* Owner playtest: `src/shell/mainmenu.mjs` (REDUX at once, `stepMark`), `tools/page.html` (margin, focus
  ring), `src/app/main.mjs` (no level-select sound); tests `m6b`, `m6c-audio`, `browser-smoke`,
  `release-qa` updated to match.
* `tests/m7-present.test.mjs`, `tests/m7-browser.mjs`, `tools/m7-pairing-audit.mjs` (new);
  `tests/m5.test.mjs` reads this record;
  `tools/page.html`, `tools/build.mjs` (M7 label); `README.md`.

## Remaining risks and owner decisions

1. **The default (decided).** Smooth stays the default, with no stored setting. F9 switches for the
   session only.
2. **Real high-refresh hardware is untested.** The 120/144/240 Hz figures come from a display clock
   driven at those rates in Chrome. The real cost of compositing on the GPU at those rates on the
   owner's display may be higher. The cadence then halves the drawing evenly. F10 shows what is
   happening on the owner's own screen.
3. **Mouse preview (fixed in the follow-up).** It now stops where an enemy stops the ship, exactly as
   the game does. It can still differ from the next step in one case: the player moves the mouse
   again after the last frame before that step. The ship then simply goes further, never back.
4. **New input during a step.** Anything the player starts after a step, such as a new shot, a zap, or
   firing, appears at the next step, exactly as in 20 Hz, not earlier. Only steering is previewed.
5. **Logo, lightning and REDUX sizzle stay at 20 Hz** (PMO decision): they are step events of the
   original title, and their timing is preserved.
6. **Keys and gamepad steer per step** as in the original, and are not previewed, for the reason above.
7. **Browsers.** Chrome, Firefox and WebKit 17.4 (automation build) only; Safari is not tested (owner
   ruling). Headless Firefox draws Redux slowly in software and under machine load. There the cadence
   steps down, as designed (see the Firefox figures).
8. **Battery.** Drawing at the display rate costs more power than 20 Hz (see Cost).
