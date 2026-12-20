# M3C — Classic and Redux looks, backgrounds, effects, title (issue #14)

> **M6B note (2026-12-19):** the M3C Redux look and its sliders (glow, lines, particles, trails) are no longer offered in the game; it now offers the M6 Redux appearances instead (docs/M6B_PRODUCTION_REDUX.md). The Classic renderer, the Classic backgrounds, the title choices, reduced flashing and the Original look described here are unchanged. The M3C visual lab still shows the old Redux look.

Branch `feature/m3c-visuals`, based on `feature/m3b-audio` at 8f6aeb8. Builds:
- `dist/index.html`: the game.
- `dist/visual-lab.html`: the visual lab. It is standalone and makes no requests.

**Status: final, implementing the owner's approval of 2026-12-15.** Nate chose title B, the Classic renderer and the Dynamic background as defaults, with trails available. The PMO's implementation notes on PR #15 are applied. Rules, the random generator, scoring, movement, sound and step timing are untouched.

## Approved defaults
| Setting | Default | Still selectable |
|---|---|---|
| Look (renderer) | **Classic**: the original hard-vector renderer, unchanged | Redux |
| Background | **Dynamic**: level colour tint and rim echoes | Subtle, Black (original) |
| Title | **Arashi Redux (B)**: the original logo, then an outlined slanted "REDUX" mark beneath, with every renderer | Original Arashi title; alternatives A and C |
| Redux values | glow **40**, lines **125 %**, particles **40**, trails **off** (available, up to 60 %) | all adjustable |
| Reduce flashing | **Auto**: no full-screen flashes when the system asks for reduced motion, otherwise as the original | Off, Gentle, No full-screen flashes |

**Original look** (a button in the options): Classic renderer, black background, original title. This is the exact original presentation. Tested: it makes exactly the same canvas calls as the M3B renderer, title screen included. **Default look** (a button) returns every display setting to the defaults.

## Your settings across updates
- **What is recorded.** Settings are now version 5. They record which display settings the player has actually chosen (`explicit`). Every display setting not chosen follows the current defaults, so a later change of default reaches players who never changed it, and never overrides a choice.
- **From M3C review candidate builds (settings v4).** Those builds saved every value, so a choice cannot be told apart from an untouched default. A v4 value is therefore kept, and marked as chosen, only when it differs from the candidate's defaults (Classic, black, glow 50, lines 150 %, particles 40, trails off, Auto, original title). A value equal to the candidate default takes today's default. This affects anyone who opened the preview's `/candidate.html`. The one case it gets wrong: a player who deliberately picked something that happened to equal the old default. For example, black chosen in the candidate becomes Dynamic; Original look restores it in one click.
- **Earlier versions (v3, v2, v1).** No display settings existed, so all display settings take the defaults. Sound, controls and mode are kept as before.
- **Older builds keep working.** The older keys (`…settings.v4`, `.v3`, `.v2`) are read once and left in place, so an older build on the same site keeps its own settings.

## What was built
| Part | What it does | Where |
|---|---|---|
| Shared scene collection | gathers what any screen asks to have drawn, grouped by colour in drawing order; read-only | `src/render/scene.mjs` |
| Classic renderer | the original renderer on the shared collection. With no options it makes exactly the M3B canvas calls; the background, title mark and reduced flashing are optional layers | `src/render/canvas.mjs` |
| Redux renderer | the same lines from the same display lists, with adjustable thickness, glow, particle emphasis and trails | `src/render/redux.mjs` |
| Backgrounds | black, subtle or dynamic, independent of the look | `src/render/backgrounds.mjs` |
| Reduced flashing | gentle and no-full-screen-flash modes, in the renderer only | `src/render/flash.mjs` |
| Display | picks the renderer and the flash mode from the settings; drawing-only state | `src/render/display.mjs` |
| Title mark | B by default; the original title and alternatives A and C selectable | `src/shell/brand.mjs` |
| Visual lab | real seeded scenes, every setting, side-by-side views, settings in the address, luminance measurement | `src/lab/lab.mjs`, `src/lab/scenes.mjs`, `tools/lab.html` |
| Settings v5 | defaults, explicit choices, migration from v4 to v1 | `src/shell/records.mjs`, `src/app/storage.mjs` |
| Page | a Display row (look, background, glow, lines, particles, trails, reduce flashing, title, Original look, Default look) and a Display line in the help | `tools/page.html`, `src/app/main.mjs` |

### Redux
| Setting | Range | Default | What it changes |
|---|---|---|---|
| Lines | 50–300 % of one original pixel | 125 % | line width; rounded ends and joins |
| Glow | 0–100 | 40 | two faint, wide halos under each line. Static lines (field, score, text) get 60 % of it, so shots, spikes, enemies and Pulsar charges stand out above the field |
| Particles | 0–100 | 40 | explosion spots and debris drawn larger with a small halo. No new particles are created |
| Trails | 0–60 % | 0 (off) | a fading after-image of this step's moving vectors, drawn under the current step, which is always crisp at full strength. Off with reduced motion |

There is no screen shake, no bloom beyond the capped glow, and no replaced shapes: every line is the display list's own.

### Backgrounds
| Background | What it is |
|---|---|
| Dynamic (default) | a faint tint of the level's field colour, plus slow echoes of the level's own rim spreading outward (one every 8 seconds, paced by the game's step counter). Other screens get the subtle backdrop. With reduced motion it stands still |
| Subtle | a faint dark-blue centre glow and a still dust of dim points (fixed seed, its own generator) |
| Black | nothing: the original |

Every background colour stays at or below about 12 % of white once its alpha is applied (tested). The backgrounds never use the game's random numbers.

### Title B
- **The original is untouched.** The PICT 131 lettering, the lightning and the sweep are drawn exactly as before.
- **The reveal.** Once the sweep has lit every logo segment, the REDUX strokes light left to right over about 10 steps. Each sizzles for 5 steps in the sweep's colour (the logo's own treatment), then turns solid cyan.
- **It disappears with ARASHI.** The mark is removed in the same step as the logo, about 56 steps after appearing.
- **No extra title time.** It only reads the title's state and has its own random generator, so the title's steps, stages and random numbers are identical with or without it (tested).
- **As presented.** B is kept at the size the owner approved; the PMO's earlier suggestion of about 15 % smaller was superseded by the approval of B as presented. It appears with the Classic hard-line renderer by default, and with glow when Redux is chosen.
- **Alternatives** A (rule and small capitals) and C (segment-style capitals), and the original title, stay selectable. The capitals are drawn for this project on a 6 × 10 grid; they are not a font.

## Flashing and accessibility
- **The flashes are palette changes.** The title lightning lights the whole background (entry 9). The superzapper turns the field (entry 8) white for one step. An extra ship runs every colour through six colour tables for about 12 steps.
- **The two reduced modes limit only the two large areas,** the field (entry 8) and the background (entry 9):
  - **Gentle:** the field moves at most 18 % of full scale per step, and the background is at most a quarter bright.
  - **No full-screen flashes:** the field moves at most 6 % per step, and the background is never lit.
- **Hazards are never held back.** Enemies, shots, spikes, the ship and explosions (entries 0–7) always show their true colours. No line, spot or pixel is ever left out.
- **Why only those two entries.** A first version limited every colour. A test caught that at each level start it held enemy colours dim for about 17 steps, at 6 % per step (contrast 1.97 instead of 19.56 on level 1). Hazard information comes first, so the limit now applies only to the field and background.
- **Known limit:** the extra ship's colour run still changes enemy colours at full speed. Those are small shapes, not full-screen.
- **Auto** chooses No full-screen flashes when the system asks for reduced motion. Reduced motion also stops trails and the dynamic background's movement.
- **This is not a photosensitivity guarantee.** The modes remove the full-screen flashes the game has, and the report below measures them. Nothing has been tested with people, and no per-step cap alone proves safety.

### Temporal luminance report
`tools/flash-report.mjs` draws real scenes step by step in headless Chrome and measures every step. Full table: [docs/evidence/m3c/flash-report.md](evidence/m3c/flash-report.md). In summary:

| Sequence | Off (original) | Gentle | No full-screen flashes |
|---|---|---|---|
| Title loop, two lightning strikes | whole picture changes (100 %), mean jumps 0.268, 2 flash pairs, at most 1 a second | at most 3 % of the picture changes, mean 0.015, no flash pairs | at most 3 %, mean 0.015, none |
| Superzapper | 4 %, mean 0.017, none | 1 %, 0.001, none | 1 %, 0.000, none |
| Extra ship colour run | 3 %, 0.009, none | 1 %, 0.002, none | 1 %, 0.003, none |
| Ordinary play, level 40 | 1 %, 0.002, none | the same | the same |

The only full-screen flash in the original is the title lightning, and both modes remove it. Even as is, it stays at one flash pair a second at most, under WCAG's three. The superzap and extra-ship flashes affect lines, not areas.

### Hazard visibility (tested)
- **Levels 1, 8, 17 and 40.** Over 260 steps each, with a superzap, every flash mode draws exactly the same lines as the original.
- **Contrast.** For every colour the moving vectors use, the contrast against the drawn background is never below 75 % of the original's (counting the original as at most 3:1). Since entries 0–7 are now never changed, they are in fact identical.

## Kept unchanged on purpose
- **Cadence.** One redraw per game step (20.05 a second; 10 in the level select), and no interpolation, so hazards are never smeared.
- **High-DPI.** Classic keeps the full device resolution. Redux caps its backing store at 2× the CSS size and about 8.3 million pixels.

## Tests (run 2026-12-15)
- `node --test tests/*.test.mjs` with `ARASHI_UPSTREAM` set: **195 tests, 195 pass**.
- `node tools/build.mjs --check`: both pages match the sources.

| Item | Where |
|---|---|
| Exact Classic reference | `tests/render-classic.test.mjs`: the live Classic path equals the frozen M3B renderer for 12 scenes at 3 sizes. `tests/display.test.mjs`: the Original look preset draws exactly the M3B picture, title screens included |
| Defaults | the approved defaults; title B over the unchanged logo strokes with the Classic renderer; the Dynamic background painted |
| Migration | `tests/records.test.mjs`: v1, v2 and v3 to v5 with the defaults; v4 keeps only values differing from the candidate defaults; v5 keeps chosen values and renews the rest; invalid values fall back one by one; older keys left; corrupt v5 falls back to v4 |
| Title reveal | the title's random state, stages and steps are identical with every treatment; the mark appears after the sweep and goes with the logo |
| Replay determinism, isolation | a game drawn every step with every look, background, effect and flash setting has the same snapshot as one never drawn; all earlier replay, demo, sound and gameplay tests pass |
| Flashing, hazards | gentle at most 18 % and strict at most 6 % per step on the field/background, background capped or never lit, for superzap, lightning and extra ship; hazard colours never held back; identical lines in every mode; contrast kept |
| Redux, backgrounds, trails, lab | as listed in the test names (`tests/display.test.mjs`) |
| Builds | `node tools/build.mjs --check` (both pages) |

Browser (`tests/browser-smoke.mjs`, headless), the earlier checks plus:
- The approved defaults on a fresh profile.
- Title B under the logo with the Classic renderer, gone with the logo.
- Choices stored as chosen (v5); Redux sliders; the backing-store cap.
- Original look and Default look.
- Auto under emulated reduced motion (no full-screen flashes) and without it.
- The lab: Original look beside Redux, stepping the same game, the address, the superzap flash as is and with no full-screen flashes, Play.
- No requests beyond the two pages.

| Browser | Result |
|---|---|
| Google Chrome 150.0.7871.125 | 97 checks passed; no console problems; pointer lock not granted headless (drag mode exercised) |
| Firefox 148.0.2 | 95 checks passed; no console problems |

## Screenshots (actual resolution, 1280 × 960 canvas pixels)
Made by `NODE_PATH="$(npm root -g)" node tools/lab-shots.mjs docs/evidence/m3c` (canvas pixels, not page captures). Each name maps to a lab address in `tools/lab-shots.mjs`, which names its look, background and title explicitly.

| Group | Files |
|---|---|
| Approved defaults | `default-level-1`, `-8`, `-17`, `-40`, `default-title-B`, `default-level-select`, `default-game-over`, `default-title-demo` |
| Original look preset | `original-level-1`, `-8`, `-17`, `-40`, `original-title` |
| Redux (starting values) | `redux-dynamic-level-8`, `-17`, `-40`, `redux-subtle-level-8`, `redux-black-level-8`, `redux-title-B` |
| Effect range | `redux-noglow-thin-level-40`, `redux-strong-level-40`, `redux-trails-level-17` |
| Title alternatives | `alt-title-A`, `alt-title-C` |
| Reduced flashing (left as is, right reduced) | `flash-superzap-strict`, `flash-superzap-gentle`, `flash-lightning-strict`, `flash-lightning-gentle`, `flash-extra-ship-strict` |
| In the game and the lab page | `chrome-30-title-B-default-classic`, `firefox-30-…`, `chrome-31-visual-lab`, `firefox-31-…` |

## Limitations
- **Still images.** Trails, the dynamic background and the flash comparisons are best judged moving, in the lab (Play) or the game.
- **Glow** is drawn as extra wide strokes, not a blur: cheap and deterministic, slightly banded at maximum.
- **The flash report is an estimate.** It measures a 320 × 240 drawing and uses a quarter of the picture as the area threshold.
- **Not tested** with people, by hand, in Safari, or for performance on slow machines.
