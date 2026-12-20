# Control direction — owner playtest feedback, 2026-12-14

**Feedback:** "left/right controls seem backwards?"

**Finding: this is the original's default, not a port error.** The default mouse setting of Arashi is the "rotary controller": one mouse axis turns the ship around the field like an arcade spinner, and right means clockwise.
- Shipped defaults (DFLT 128): rotary mode, rotation type 0. The options dialog calls the four rotary choices RightClockwise, LeftClockwise, UpClockwise and DownClockwise (`PlayOptions.c`).
- `STPlayer.c`: with type 0 the horizontal mouse movement is added to the ship's position, and lane numbers run clockwise on screen (`GridTest.c` geometry; checked in `tests/player-shots.test.mjs`).
- The ship starts in lane 0, which is at the bottom of the field on level 1. Clockwise from the bottom is toward screen-left, so the first thing a player sees is "right moves left". Along the top of the field the same setting moves right. On the open fields (8 to 11, 14, 15) the lanes run right to left, so "right moves left" holds across the whole field.
- The original's own manual says: "If you are casual player, the directional mouse control setting is probably easier than the rotary controller."
- Keys: in the original the "right" key always means clockwise, whatever the mouse setting.

**Added on this branch (no default changed, no tuning changed):**
- All five original mouse settings are selectable: the four rotary directions and Directional (the ship follows the mouse along the rim). M1 offered only two of the rotary ones.
- "Reverse keys and wheel" (browser addition): swaps A/D, the arrow keys and the wheel direction. It is applied before input reaches the simulation, so game rules and replays are untouched.
- The three control choices are remembered in the browser (`localStorage` key `arashi-redux.controls.v1`). Nothing else is stored.

**Owner decision needed:** which setting should be the default for Classic mode?
1. Keep the original default (rotary, right = clockwise). Faithful; feels reversed from the starting position.
2. Rotary, left = clockwise, with keys reversed to match. Feels natural at the bottom of the field, reversed along the top.
3. Directional. Easiest; recommended by the original manual for casual play; the keyboard would still need a rule (it has no directional mode in the original).

**Since M4A (docs/M4A_INPUT_PROGRESSION.md):**
- Keys can be remapped, and there is an Original preset: Z right, Shift left, comma fire, Space zap, from the shipped KEYS 128.
- The wheel has its own reverse option; "Reverse keys" covers keys and gamepad directions.
- A gamepad moves the ship digitally, like keys.
- The default mouse setting is still the original rotary one; the owner's choice above is still open.

**Since M6B (docs/M6B_PRODUCTION_REDUX.md):** the game uses option 2 above, the steering correction the owner reviewed in the M6 playable candidate (cba7b82): rotary "left turns clockwise" for the mouse, and keyboard / gamepad "right moves right at the bottom" (the stored `reverseKeys` is true). Settings v7 applies it once to earlier settings (the original "right turns clockwise" becomes "left turns clockwise"; directional and vertical mouse modes, sensitivity, bindings and the wheel stay; the keys follow the screen). Earlier records did not say whether a choice was deliberate, so a player who had picked the original pair on purpose picks it again once. The level select's direction no longer follows the gameplay steering: Right always raises the level. The original rotary pair remains one choice away (Mouse: "Rotary: right turns clockwise (original)", and untick the keyboard box).
