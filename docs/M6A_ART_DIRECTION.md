# M6A — Reactive vector art direction: Redux design lab (issue #22)

Branch `feature/m6a-reactive-vector-lab`, based on the M5 candidate `e537c0a5fa203991b929989d04de7aa5df7cb206`. **A design gate, not an implementation.** Three new art directions for a future Redux, built as a prototype renderer and shown in a new design lab next to Classic and the current Redux. Nothing here is in the game.

## What to look at first
1. **The motion reels** (normal speed, about 14 s each, real replays): [`docs/evidence/m6a/motion/`](evidence/m6a/motion/). Start with `reel-abc.mp4` (A, B and C side by side, same frames), then `reel-A.mp4`, `reel-B.mp4`, `reel-C.mp4` and the recommended combination `reel-CA.mp4` at 960 × 720. `reel-classic-redux.mp4` is the same footage in Classic and the current Redux; `reel-classic-CA.mp4` puts Classic beside the recommendation. `reel-*-reduced.mp4` show a treatment as is (left) and with reduced motion and no full-screen flashes (right).
2. **The lab itself**: `dist/m6a-lab.html` (one standalone file, no requests). Looks: Original, Classic (default), Redux (current), A, B, C, C+A. Open it from a checkout or download, or have it published beside `/visual-lab.html` on the preview. Play, pause, single-step, step back, single tick, ½ and ¼ speed, jump to moments, intensity, reduced motion and flashing, canvas size and high DPI. Every setting and the exact step are in the address.
3. **Before / peak / after stills** at 1280 × 960 (2× the game's 640 × 480): [`docs/evidence/m6a/stills/`](evidence/m6a/stills/), lossless WebP.

Each reel joins four clips: level 1 first shots and kills, then level 8 dense fire and a superzap, then a Flipper capturing the ship on level 20, then a superzap and the fly-through from level 18 to 19. All four are real play (see Sequences).

## Unchanged on purpose
- **The game** (`dist/index.html`) and **the M3C lab** (`dist/visual-lab.html`) were byte-for-byte the original M5 candidate's; the organization rename later changed only the project source link and label. The rebuilt SHA-256s are pinned in `docs/M5_RELEASE_READINESS.md` and checked by `tests/m5.test.mjs`. The prototype is not in either; a test checks that too.
- **Classic, Original look and the approved defaults** (Classic + Dynamic + title B): untouched. **Settings schema** (v6), production Redux, input, persistence, suspended runs, scoring, rules and timing: untouched. No existing source module was edited; the only changed existing file is `tools/build.mjs` (one more page).
- **M5 preview, `main`, PR #21:** untouched. Nothing merged or deployed.

## Why the current Redux falls short
It draws Classic's lines thicker, adds two wide halos to every line, enlarges the original explosion pixels and keeps a generic fading copy of moving vectors; its Dynamic background is a tint plus rim echoes on a timer. Everything brightens together, so nothing is *earned*: hazards, field and decoration share one glow, contrast goes down (see Measurements: its median local contrast around hazards is the lowest of all looks), and events have no signature of their own. More glow would make it worse.

## The design language: Reactive Vector Field
Rules shared by all three treatments:
- **Black stays black. Brightness is earned by events.** At rest the screen is the field and the game's objects; decorations appear only when something real happens and decay within a fraction of a second: most within 4 to 20 ticks (70 to 330 ms); the slowest embers last up to 34 ticks (about 0.6 s) and the field's recovery after a loss about a second.
- **A fixed layer order.** Black, then (palette entry 9 if the game lights it), underlay, field, field energy, fronts, sparks and ribbons; then **the authoritative drawing on top**: spikes and every display-list line with a thin dark keyline under it and its own palette colour at full strength; shots and explosion pixels; score, lives and texts last. No decoration is ever drawn over a hazard.
- **Exact original drawing.** Every line, spot and pixel the game asks for is drawn, in its colour, at its position, at the latest step. Nothing authoritative is interpolated, moved, bent, blurred, ghosted or replaced. The field is *restrained* (drawn at a share of its colour), never moved; dark field colours (deep blue) are held back less, so lanes stay readable on every level.
- **Selective emission.** Only energetic things get a tight core or halo: the player's ship and lane, the player's shots (a hot centre pixel and a small halo), and events. No scene-wide bloom.
- **Geometry from the field itself.** Fronts and pulses run along the field's own lane borders and cross-sections (the game's perspective tables, at any depth), so effects belong to the tube instead of floating over it.
- **Never counterfeit a hazard.** Nothing bright travels towards the player along a lane centre (where shots, plasma and spikes travel). Pulses that run towards the viewer exist only during the fly-through and only on lane borders. Enemies and hazards get no trails.
- **Colour.** Level and hazard colours are kept. Decoration uses the event's own colour with a neutral-white hot core that cools into that colour, or the field colour. No rainbow gradients, chromatic aberration, scanlines, noise or screen shake. No camera moves.
- **Smooth, without touching timing.** Effects run on a renderer clock of three ticks per game step (60.15 a second, the original's Macintosh tick rate) and can be drawn between ticks; the game still steps at 20.05 a second and its objects stay put between steps.

## The three treatments
Not three glow levels: they put the light in different places. Each is fully animated in the lab and reels.

| | **A · Vector Current** | **B · Deep Field** | **C · Pulse / Impact** |
|---|---|---|---|
| Idea | Light runs **in the lines** | Light lives **in space** | Light lives **in events** |
| At rest | The near rim is a lit rail with a faint underglow and a bright node and tick at every lane border; borders held back to about half | A dark echo lattice of the field's own cross-sections drifts slowly into the depth; borders fade from full at the rim to dim at the far end (atmospheric depth); three deeper echoes continue the tunnel | Near-black: the field held back most, black space between peaks; the field brightens a little with recent activity and settles |
| Fire | The lane's rim segment glints; a short current runs a little way down the lane's borders; a fine energy ribbon trails each shot | A faint glow in the lattice at the rim | A tiny muzzle spark into the lane; a sharper ribbon trails each shot |
| Kill | The hit registers on your rim, runs down the lane's borders to the kill (away from you), then a segmented front spreads along that cross-section; a few disciplined straight sparks | A piece of the cross-section implodes into the depth; debris is simulated in field space, so it recedes or flies at the viewer with the field's perspective; the lattice lights locally | A brief hot core; directional micro-fragments thrown on in the shot's direction; the shape depends on what died: chevron shards (Flippers and others), zigzags (Pulsars), a five-colour radial burst (Fuseballs), streaks along the lane (spikes); a few embers linger |
| Superzap | A current sweeps down every border into the depth; the whole rim lights and decays | The space surges: the whole lattice lights and rushes into the depth; one soft cross-section rises from the far end | A segmented radial shockfront of the field's shape overshoots the rim, a thinner echo follows; the field kicks up |
| Ship lost | Two currents run round the whole rim from the ship and meet opposite; the lane's borders flare; then a brief brownout of the field | The field inhales (four cross-sections collapse into the depth), then the ship's debris flies out at the viewer | A bounded local core, two segmented ring shockfronts, heavy fragments and embers; then the field goes quiet and recovers over about a second |
| Capture | The captured lane's borders stay lit while the ship is dragged | The lattice glows where the ship is | Sparks trail the ship down the lane |
| Fly-through | Current streams along alternate borders towards the viewer: speed | The lattice streams past, clearly lit | Sparse bright segmented gates rush past |
| Arrival | An ignition runs round the new rim both ways | One cross-section rises from the far end | A single front opens to the rim |
| Caps (particles, pulses, fronts) | 240, 140, 10 | 420, 24, 14 (+24 lattice glows) | 560, 40, 12 (+8 cores); C+A the same |

## Recommendation
**C · Pulse / Impact as the base, with A's near-rim rail and hit registration.** This combination is in the lab and the reels as its own look, **C+A** (`reel-CA.mp4`, `reel-classic-CA.mp4`, `reel-CA-reduced.mp4`; key 7 in the lab), so it can be judged moving like the others. It takes nothing else from A (no border currents) and nothing from B. Reasons:
- **C has the strongest contrast between quiet play and peaks**, the clearest event signatures (you can tell a Fuseball from a Flipper kill, and a loss from a zap) and keeps the original's local contrast around hazards (Measurements). It is the most "modern arcade" of the three without filling black space.
- **A's rim rail and hit registration** give the player something C lacks: feedback *at their own position* (the rim) for every hit, and a resting identity that is clearly not Classic. They are cheap and never cross a lane centre.
- **B is not recommended as the default.** Its lattice is the one element that moves all the time and sits behind every hazard; it measurably lowers local contrast (Measurements) and on busy levels reads as texture. Its field-space debris on *big* moments (debris flying at the viewer on a loss) is the best idea in B and could be kept for those moments only.
- **Kept apart on purpose:** A's border currents are not added to C. Both answer the same kill with travelling light, and C's fragments already carry it; adding A's currents would be the "all effects in one preset" the issue warns against. This is a design judgement, not a measured result: the owner can compare A and C+A directly in the lab.

These are hypotheses for the owner to judge moving. A later M6B implements only the chosen direction; this branch does not change Redux.

**Proposed defaults for the amended Redux only** (Classic stays the game's default): treatment C + A rim, effect intensity 100 %, reduced flashing and reduced motion follow the existing settings (Auto), low-effects fallback automatic when frame time is over budget. The current Redux sliders (glow, lines, particles, trails) would be replaced by one intensity control.

## Visual budgets
| Budget | Value |
|---|---|
| Decoration strength | at most 1.0 with flashing as is, 0.7 Gentle, 0.5 No full-screen flashes; effect intensity above 100 % adds sparks, never brightness, and cannot lift the flashing ceiling (tested) |
| Live effects | capped per treatment (table above); oldest go first; low effects halves the caps and drops glows |
| Local cores (C) | kill: radius 7 to 13 game pixels, 4 ticks; loss: radius 70, 10 ticks, alpha at most 0.5 (0.22 Gentle, none in No full-screen flashes) |
| Fronts | segmented; C's superzap front overshoots to at most 1.7 × the rim's size and stops there while it fades; C's loss ring reaches at most about 135 game pixels |
| Full-screen | never: no full-screen fill, flash, strobe, shake or camera transform. The only full-picture colour remains the original's own palette entry 9 (title lightning), limited by the existing reduced-flashing modes |
| Field dimming after a loss | A: the field to about 70 % of its resting strength, C: to about 45 % (the near rim never below 55 %); both recover in about a second; neither in Gentle, No full-screen flashes or reduced motion |
| Additive blending | only for decorations, each draw at most the ceiling above; hazards are drawn after, opaque |

## Reduced motion and reduced flashing
- **Reduced motion:** no ribbons and no afterimages; nothing travels (pulses and fronts appear in place and fade); about a third of the sparks, a quarter of their speed; B's lattice stands still; no field dimming after a loss; no fly-through streams or gates.
- **Reduced flashing:** the same limiter as the game's display on the field and background colours (palette entries 8 and 9), plus the decoration ceiling above; *No full-screen flashes* also removes every radial glow and C's second shockfront.
- The lab's *modes* view shows the same look both ways side by side; so do the `-reduced` reels.

## Deliberately excluded
Scene-wide bloom or blur; screen shake, zoom or any camera move; chromatic aberration, scanlines, noise or film grain; permanent starfields or grids (B's lattice is the one permanent element, and is not recommended as the default); trails or ghosts on enemies or hazards; interpolated or extrapolated game objects; anything bright moving towards the player on a lane centre; new HUD or text in the play area; new sounds; any change to the game, its random numbers, its events or its timing.

## Technical contract (issue #22) and how it is met
| Requirement | How | Checked by |
|---|---|---|
| Read-only observation; no gameplay RNG or state change; no new game events | `src/render/fx/fxcore.mjs` `FxObserver` diffs the state after each step by object identity (explosions, debris, shots) and reads `game.events` (the sound names the game already records) | `tests/m6a.test.mjs`: every sequence, treatment and mode on a **deep read-only proxy** of the game (any write throws); snapshot, display list and RNG seed identical with effects on and off |
| Own seeded visual RNG | mulberry32 per renderer, seeded; reset with the renderer | determinism test (two runs, same canvas calls) |
| Reset on scene switch, restart, restore | a different game object resets everything; the warp to a new field clears field-bound effects; a treatment change resets | test: a restored run (new game object) starts with zero effects |
| Renderer cadence independent of input and steps; no backlog | 3 ticks per step; the lab's clock caps at 6 ticks per frame and drops the rest; effects drawn between ticks | `tests/m6a-browser.mjs` (play runs at ~20 steps a second, pause stops the clock) |
| Bounded, capped, disposable | caps per treatment; low-effects mode halves them | test over the densest sequences at 150 % intensity |
| No dependencies, assets or requests; single HTML | Canvas 2D only; one standalone page | `tests/m5.test.mjs` (no network APIs, notices present) also covers the new page; browser check: no requests |
| Hazards stay hard and visible | layer order, keylines, full-strength colour | test: every display-list line and spot drawn crisp in its own colour; browser measurement of midpoints and local contrast |
| Reduced motion, low effects, reduced flashing | see above | tests for the ceilings, no radial glow in strict, nothing travelling with reduced motion |
| Exact Classic and Original look | not touched | `tests/render-classic.test.mjs` (frozen M3B renderer), M5 hashes |
| Suspension compatibility | the game is never written to, so suspended-run hashes and replays are unaffected | read-only proxy and fingerprint tests; all M4B tests pass |
| Lab and builds reproducible | seek replays tick by tick; address holds step and tick | test: seek equals play; browser: the link and a reload reproduce the picture byte for byte; `node tools/build.mjs --check` |

## Sequences (real play only)
| Name | What | Source |
|---|---|---|
| `l1-early` | level 1: arrival, quiet baseline, first shots and kills | scripted pilot, seed 101, holds fire for 70 steps |
| `l8-zap` | level 8: dense fire, kills, superzap | scripted pilot, seed 108, superzap at pilot step 120 (as the M3C lab) |
| `l40-dense` | level 40, every enemy, two ships lost | scripted pilot, seed 140 |
| `d129-transition` | level 18: superzap, fly-through, arrival on level 19 | **recorded demo 129** (shipped MYGA; replays like footage of a real 1.1.1 Mac) |
| `d130-capture` | level 20: a Flipper drags the ship down | recorded demo 130 |
| `d135-plasma` | level 14: ship lost to a plasma bolt | recorded demo 135 |
| `d131-zap-dense` | level 22: dense play, superzap destroys four Fuseballs | recorded demo 131 |

The demos replay exactly as the title screen replays them. The scripted pilot is the M3C lab's (sweeps and fires; no randomness). Nothing is staged or synthetic; markers (first shot, first kill, densest second, superzap, capture, loss, fly-through, next level, arrival, quiet) come from a dry run with the observer.

## Measurements
Full tables: [`docs/evidence/m6a/measurements.md`](evidence/m6a/measurements.md) (and `.json`), made by `tools/m6a-report.mjs`.

**Hazard integrity** at seven dense moments (1280 × 960, three ticks each):

| Look | Lines intact (own colour at the midpoint) | Local contrast, median | 10th percentile |
|---|---|---|---|
| Classic (default) | 98.5 % of 957 | 4.87 | 1.00 |
| Redux (current) | 90.3 % of 957 | 3.64 | 0.93 |
| A | 97.8 % of 957 | 4.91 | 1.00 |
| B | 97.8 % of 957 | 4.25 | 1.00 |
| C | 97.8 % of 957 | 5.25 | 1.00 |
| C+A | 97.8 % of 957 | 5.25 | 1.00 |

**Light** over all six measured sequences, as is (worst sequence for each figure):

| Look | Median mean luminance | Peak mean luminance | Largest bright area (L ≥ 0.5) | Largest changed area | Flash pairs, most a second |
|---|---|---|---|---|---|
| Classic (default) | 0.0105 | 0.0160 | 1.19 % | 2.1 % | 0, 0 |
| Classic (default), reduced | 0.0105 | 0.0118 | 0.98 % | 1.5 % | 0, 0 |
| Redux (current) | 0.0157 | 0.0215 | 1.72 % | 3.0 % | 0, 0 |
| Redux (current), reduced | 0.0157 | 0.0170 | 1.38 % | 1.8 % | 0, 0 |
| A | 0.0071 | 0.0195 | 1.84 % | 2.6 % | 0, 0 |
| A, reduced | 0.0067 | 0.0078 | 0.63 % | 1.4 % | 0, 0 |
| B | 0.0060 | 0.0123 | 0.88 % | 2.0 % | 0, 0 |
| B, reduced | 0.0059 | 0.0073 | 0.62 % | 1.5 % | 0, 0 |
| C | 0.0049 | 0.0129 | 1.11 % | 2.1 % | 0, 0 |
| C, reduced | 0.0049 | 0.0066 | 0.62 % | 1.5 % | 0, 0 |
| C+A | 0.0063 | 0.0151 | 1.19 % | 2.9 % | 0, 0 |
| C+A, reduced | 0.0058 | 0.0072 | 0.62 % | 1.4 % | 0, 0 |

**Frame time** (render call plus forced rasterisation, headless Chrome on an Intel i7-10700K Mac, worst of the two dense sequences):

| Look | 960 × 720 median / 95th / worst ms | 1920 × 1440 median / 95th / worst ms | Peak sparks | Low effects at 1920: median / worst ms |
|---|---|---|---|---|
| Classic (default) | 2.50 / 2.70 / 4.90 | 8.00 / 8.40 / 21.50 | – | – |
| Redux (current) | 5.80 / 6.80 / 7.40 | 13.70 / 15.20 / 19.40 | – | – |
| A | 1.60 / 2.30 / 5.00 | 2.80 / 3.90 / 16.00 | 41 | 2.80 / 16.00 |
| B | 1.70 / 2.20 / 4.70 | 2.80 / 3.40 / 16.50 | 88 | 2.60 / 16.40 |
| C | 1.30 / 1.80 / 4.70 | 2.20 / 2.80 / 15.80 | 84 | 2.20 / 15.70 |
| C+A | 1.50 / 2.10 / 5.00 | 2.60 / 3.30 / 15.90 | 84 | 2.60 / 16.80 |

What the numbers say:
- **Hazards stay intact.** With effects on, 97.8 % of the hazard lines checked keep their own colour at the midpoint in every prototype (Classic 98.5 %; the current Redux 90.3 %, because its halos and thick strokes blend into neighbours). Median local contrast around hazards: C and C+A 5.25, A 4.91, Classic 4.87, B 4.25, current Redux 3.64. So C keeps hazards as readable as the original presentation, and B's lattice costs some contrast, as expected.
- **Darker at rest, brighter only at events.** Every prototype's median frame is darker than Classic with its Dynamic background (C: about half). Peaks stay below the current Redux's. The largest bright area in any frame is under 2 % of the picture (A's rim rail is the largest), and no frame changes more than 3 % of the picture at once.
- **No flash pairs** in any look, sequence or mode (WCAG's general-flash threshold is 3 a second). Reduced motion with no full-screen flashes lowers every peak further.
- **Cheaper than today's looks.** At 960 × 720 the prototypes take 1.3 to 1.7 ms a frame (median), against 2.5 ms for Classic with the Dynamic background and 5.8 ms for the current Redux; at 1920 × 1440 (DPR 2), 2.2 to 2.8 ms against 8.0 and 13.7. The rare worst frame of about 16 ms at 1920 × 1440 happens with Classic too (21.5 ms), so it is the browser, not the effects. Peak live sparks in the densest replays: 41 (A) to 88 (B), far below the caps; low effects halves the caps but makes no difference at these counts.

## Tests (run 2026-12-16)
- `node --test tests/*.test.mjs` with `ARASHI_UPSTREAM` set: **248 tests, 248 pass** (the 238 of M5, unchanged, plus 10 in `tests/m6a.test.mjs`).
- `node tools/build.mjs --check`: all three pages match the sources; `dist/index.html` and `dist/visual-lab.html` keep the M5 SHA-256s (`tests/m5.test.mjs`).
- `NODE_PATH="$(npm root -g)" node tests/m6a-browser.mjs chrome|firefox`: **40 checks** each, all pass (Google Chrome 150.0.7871.125, Firefox 148.0.2), no page errors, no requests.
- `tests/browser-smoke.mjs` (the game, unchanged): **Chrome 213, Firefox 211 checks**, all pass, the same counts as M5. WebKit was not re-run: the game page is byte-identical to the M5 build checked there (211).
- Stills reproducibility: regenerating all 120 stills from the final build gives byte-identical files.

| `tests/m6a.test.mjs` | What it proves |
|---|---|
| read-only proxy | every sequence, A/B/C/C+A, as is, Gentle, and reduced motion + strict, on a deep read-only proxy of the game: no write anywhere |
| fingerprint | snapshot, display list and game RNG seed identical with all treatments observing and drawing every step, and with none |
| determinism | seeking to a step and tick gives exactly the canvas calls of playing to it |
| caps | live particles, pulses, fronts and glows never over the caps over the densest sequences at 150 % intensity, also in low effects |
| reset | a new game object (a restored run, a restart, a new scene) and a treatment change leave nothing behind |
| hazards on top | every display-list line and spot is drawn crisp (source-over, alpha 1) in its exact palette colour |
| reduced modes | every additive draw at most 0.7 (Gentle) or 0.5 (strict), even at 150 % intensity; no radial glow in strict; reduced motion: no ribbons, nothing travels |
| observer | every moment the lab needs is found in real play; explosions located on the right lane |
| lab settings | views, looks and invalid address values |
| isolation | the game and the M3C lab do not contain the prototype; the game still offers only Classic and Redux |

## Evidence
| Item | Where | Made by |
|---|---|---|
| Motion reels (H.264, 30.075 frames a second = every 2nd tick, normal speed) | `docs/evidence/m6a/motion/` | `NODE_PATH="$(npm root -g)" node tools/m6a-capture.mjs motion docs/evidence/m6a/motion` |
| Before / peak / after stills, Classic, Redux, A, B, C, C+A, 1280 × 960 lossless WebP | `docs/evidence/m6a/stills/` (`<moment>-<before|peak|after>-<look>.webp`) | `… tools/m6a-capture.mjs stills docs/evidence/m6a/stills` |
| Measurements | `docs/evidence/m6a/measurements.md`, `.json` | `… tools/m6a-report.mjs docs/evidence/m6a/measurements.md` |
| Lab | `dist/m6a-lab.html` | `node tools/build.mjs` |

Moments in the stills: `quiet-l1`, `fire-l1`, `kill-l8`, `dense-l40` (one frame each), `zap-l18`, `death-l20`, `plasma-l14`, `transition-l18`, `arrival-l19` (before, peak, after).

Lab addresses (append to `dist/m6a-lab.html`):
- `?seq=d129-transition&view=abc&t=42&play=1`: A, B, C through the superzap and the fly-through.
- `?seq=d130-capture&view=pair&left=classic&right=C&t=55&play=1`: Classic against C through a capture and loss.
- `?seq=l40-dense&view=all&size=640&t=100`: Classic, Redux, A, B, C and C+A at a dense level 40 step.
- `?seq=d129-transition&view=pair&left=classic&right=CA&t=42&play=1`: Classic against the recommendation, superzap and fly-through.
- `?seq=l8-zap&view=modes&left=C&t=58&play=1`: C as is and with reduced motion and no full-screen flashes.
- `?seq=l1-early&left=A&t=40&play=1`: A from a quiet start into first fire.

## Limitations
- **The reels are frame-exact renders of the lab, not screen recordings.** They show what the lab plays at normal speed, every second renderer tick; a 120 Hz display in the lab shows more frames.
- **Frame times are from headless Chrome on one Intel Mac** (render plus a forced one-pixel read, so rasterisation is included); GPU-backed canvases in a desktop browser will differ, and slow machines were not tested. No Safari or mobile testing for the lab (the M5 game build's WebKit checks are unaffected).
- **Kill signatures are chosen from the explosion's colour and the step's sounds.** A wrong guess changes only which decoration is drawn.
- **Not tested with people.** The luminance figures are estimates for review; nothing here certifies photosensitivity safety.
- **A prototype renderer, not production code.** It is not wired to the game's settings, pause, suspend or mode changes; M6B would do that for the chosen direction only, with the same tests moved onto the real game loop.

## Proposed M6B (after the owner chooses)
Implement only the chosen direction as the amended Redux look: wire the observer to the game loop (after every step, including steps run while catching up), reset on pause/resume, restart, mode and screen changes and on restoring a suspended run; replace the Redux sliders with one intensity control and settings v7 (Classic stays the default); automatic low-effects fallback; title and menu screens; keep this lab as the regression and review harness.
