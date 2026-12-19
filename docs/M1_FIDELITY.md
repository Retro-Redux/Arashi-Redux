# M1 — classic vertical slice: what it is, what it is not

> Later milestone: docs/M2A_FIDELITY.md adds Tankers, Spikers and spikes, and replaces uncertain rule 1 below with evidence from the shipped binary. This file describes the M1 build (`dist/m1-index.html` on later branches).

Branch `feature/m1-classic-vertical-slice`, built on the validated M0 head. Runnable build: open `dist/index.html` in a desktop browser (no server, no network). Rebuild with `node tools/build.mjs`.

**Archived M1 rebuild:** export commit `8be016b6814604ffddb66b7b69d90f63647e5c54` into a separate directory, update only the project repository URL and its link label in that revision's `tools/page.html` to `https://github.com/Retro-Redux/Arashi-Redux` and `Retro-Redux/Arashi-Redux`, run `node tools/build.mjs` there, and copy the generated `dist/index.html` to `dist/m1-index.html` in the current checkout. Before that URL-only change, the archived sources rebuilt the original artifact byte-for-byte. The updated artifact SHA-256 is pinned in `tests/m1-regression.test.mjs`.

The slice is a translation of the original C, not a new design. Each JavaScript method keeps the name of the C function it comes from so a rule can be checked against the source. Baseline data is the shipped 1.1.1 data (docs/M0_VALIDATION.md). Baseline code is the 1.1d2 source archive; whether that source matches the shipped binary is still unproven.

## Implemented from source
| Area | Original source | Module |
|---|---|---|
| Field geometry, perspective tables, lane selection tables, fly-in | `GridTest.c` CreateFit / MakeSpots / FieldRide, `VASins.c` | `src/core/grid.mjs` |
| Level script compiler and evaluator; level record | `Parser.c`, `STResource.c` STLoadLevel, TEXT 2128 + 2129 | `src/core/script.mjs`, `src/core/level.mjs` |
| Random numbers | `VARandom.c` (16807 Lehmer generator) | `src/core/rng.mjs` |
| Ship: movement in 8 substeps per lane, 12-substep cap with carried excess, wrap/clamp, twist by substep, capture, fall, burst | `STPlayer.c` UpdatePlayer / PlayerCapture, `Shapes.c` DrawPlayer / BlowUpPlayer | `src/core/game.mjs` |
| Shots: 9 at most, fire on odd steps or on a lane change, buffered press, 4 depth units per step, hit window of 4 | `STShots.c`, `STPlayer.c` WannaShoot | same |
| Flippers: wait as stars, 20-step approach, grow on the far rim, climb, flip vertex to vertex, turn back at open ends, sit on the rim, capture, break in two when shot | `STFlipper.c`, `STStars.c`, `STCrack.c` | same |
| Superzapper: all enemies on the first use, one on the second, white field for one step | `STPlayer.c`, `STShots.c` ShotHitTest | same |
| Score, spare ships, extra ship every 20000, level and start bonuses | `STPlayer.c` IncreaseScore, `GameLoop.c` | same |
| Level flow: end timer once every remaining enemy is destroyed or on the rim, 70-step fly-through with recoloured field, next level; ship lost keeps the level; game over fly-out | `GameLoop.c`, `STFlyThru.c` | same |
| Pixel explosions | `VAExplode.c`, GNRL 1000–1003 | same |
| Score, level number, spare ships, "Superzapper Recharge" | `VA7Segment.c` metrics, `STPlayer.c` DisplayLives, tables via ArashiJS | `src/render/segments.mjs`, `src/render/canvas.mjs` |

Timing: one `Game.step()` is one original `VAStep` (3 ticks, 49.875 ms, 20.05 per second). The simulation never reads the clock. The page runs whole steps from a clock that drops paused time and any backlog over 4 steps. Nothing is interpolated between steps, so the picture updates 20 times a second, as the original did at full speed.

## Uncertain rules (kept apart from the verified ones)
1. **NaN tanker count.** `FlipTankCount = (SubLevel - 1) ^ 0.7 …` is `pow(-1, 0.7)` on levels 1, 17, 33 and so on. Taken as 0. No effect in this slice (no Tankers), but it must be settled before Tankers arrive.
2. **Source versus shipped binary.** `STPlayer.c` in the archive is dated 25 Nov 1994, after the 1 Sep 1994 shipped build. Rules translated here may differ in detail from what the 1.1.1 application actually does. Not compared against the running original or footage.
3. **Starting state of the ship.** `Hero.rawpos`, `lane` and `oldlane` are never initialised in the source; they start at 0 as C globals and carry over between levels and ships. Translated that way.
4. **Mouse scale.** The original reads Macintosh mouse pixels (with system acceleration) once per step. The browser's `movementX/Y` is used as that pixel count. Whether "Medium" feels like the original is an owner assessment.
5. **Segment text placement.** Digits follow the exact pixel metrics of `VADrawSegments`. The 14-segment message uses the original character advance but its height is estimated.
6. **Extra-ship flash length.** Translated literally (12 steps through colour tables 1–6); not checked against the running game.
7. **Star fallback path.** When all ten centre stars are busy the source picks an arrival value that can only grow a Flipper at vertices 0–3. Kept as written; it looks like an original quirk.

## Kept on purpose although they look odd
- `(pixels * sensitivity) >> 3` floors toward minus infinity: a 1-pixel move left counts as one substep, a 1-pixel move right as none.
- A Flipper that grows at the last vertex of an open field with counter-clockwise spin starts from the `-999` marker angle and whips through several lanes on its first step.
- Both Flipper halves are drawn with the same half-shape and in fixed colour 2.
- During the fly-through, colour 2 is reassigned to the field colour, so Flipper debris turns blue.
- The level also ends if every remaining Flipper is sitting on the rim for the whole end timer.

## Browser adaptations (not in the original)
- Wheel: one notch = one lane (8 substeps), added before the per-step cap.
- Mouse capture (pointer lock) on Start and Resume; without it, hold the left button and drag.
- Controls follow the README proposal: Space fires, E or right button zaps, P / Escape / middle button pauses. Original defaults were Z and Shift to move, comma to fire, Space to zap.
- Pause on window blur, hidden tab or lost capture; resume is always manual; held input and elapsed time are dropped.
- The original 640 × 480 frame is scaled to fit; lines are drawn as vectors at that scale instead of 1-pixel Bresenham lines.
- A start level can be forced with `?level=N` and the seed with `?seed=N` for review. The original only offered odd start levels it had unlocked.

## Not in this slice
- Tankers (from level 3), Spikers and spikes (from level 5), Fuseballs (level 11), Pulsars (level 17). Levels still load their original field, colours, Flipper counts and speeds, and the page says what is missing on each level. **Only levels 1 and 2 have the original enemy roster.**
- Sound. The format is decoded (M0) but nothing is imported; see the provenance question in docs/M0_VALIDATION.md.
- Starfield before the field rides in (about 2 seconds in the original), title, level select, high scores and the score-to-beat display, practice-mode counters, saved games, demo playback, doomsday levels (97+), "Avoid Spikes" message.
- Pulsar lane blanking, spike collisions in the fly-through, ship deaths other than capture by a Flipper.
- Late-frame skipping (`VA.Late`): the browser always draws.
- Settings beyond mouse mode and sensitivity, gamepad, key remapping, saves, enhanced visuals.

## Tests
`node --test tests/` — 52 tests, 52 pass with `ARASHI_UPSTREAM` set to the pinned upstream clone (51 pass and the byte-identity test is skipped without it).

| Handoff item | Where |
|---|---|
| Source extraction identity | `tests/data.test.mjs` |
| Deterministic state replay | `tests/replay.test.mjs` (3000-step runs hashed every step; recorded log replayed) |
| Open / closed rims | `tests/rng-grid.test.mjs`, `tests/player-shots.test.mjs`, `tests/flipper.test.mjs` |
| Movement cap / backlog | `tests/player-shots.test.mjs` |
| Projectile limits | `tests/player-shots.test.mjs` |
| Enemy state transitions | `tests/flipper.test.mjs` (all 16 fields, 3 seeds, 600 steps each) |
| Collisions | `tests/flipper.test.mjs` |
| Score / life events | `tests/flow.test.mjs` |
| Pause / input clearing | `tests/app.test.mjs`, `tests/browser-smoke.mjs` |
| Wave transition | `tests/flow.test.mjs` |
| Standalone build consistency | `tests/app.test.mjs`, `node tools/build.mjs --check` |

Browser: `NODE_PATH="$(npm root -g)" node tests/browser-smoke.mjs chrome|firefox <screenshot-dir>` (needs Playwright; not a project dependency).

| Browser | Result on 2026-12-14 |
|---|---|
| Google Chrome 150.0.7871.125, headless | 26 checks passed, no console errors. Pointer lock is not granted headless, so drag mode was exercised instead. |
| Firefox 148.0.2, headless | 24 checks passed, no console errors, pointer lock granted and used. |

The browser run starts a game, measures the step rate (18.5–21.5 per second accepted), moves and fires by keyboard, mouse and wheel, pauses by P, Escape and blur, checks that nothing advances while paused and that a held key does not survive the pause, uses the superzapper on the right button, changes options, clears level 1 by play, reaches level 2 with the bonus, and goes through game over to a new game. Screenshots: `docs/evidence/m1/`.

What automation cannot tell: how it feels. Nobody has played this build by hand yet.

## Owner assessment requested
1. Does ship movement with the mouse feel right at "Medium"? Try Low and High, and "Follow the rim".
2. Does the 20-per-second update look acceptable as the classic baseline, or should a later milestone draw in-between frames while keeping 20 Hz rules?
3. Fire rate, shot speed and Flipper speed on levels 1 and 2 against your memory of the original.
4. Are the proposed controls (Space fire, E / right button zap) the ones to lock, or the original layout?
