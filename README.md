# Arashi Redux

A browser modernization of Juri Munkki's classic Macintosh Arashi (1992), preserving its gameplay and vector identity.

## Status: v0.9.0-beta.1 (beta)

The owner declared the project **beta complete** on 2026-12-21. The tag `v0.9.0-beta.1` is the accepted build:
- Release record, with identity, checks, known limitations and deferred work: [docs/RELEASE_v0.9.0-beta.1.md](docs/RELEASE_v0.9.0-beta.1.md).
- What changed, by milestone: [CHANGELOG.md](CHANGELOG.md).

This is a beta, not a 1.0 release, and nothing is deployed from it. The public preview (GitHub Pages, `preview` branch) serves an older build.

**Play:** open `dist/index.html` in a desktop browser (Chrome, Firefox or another current browser). It is one self-contained file and needs no server or network. Click or press a key at the start prompt, then choose Start game.
- **Controls:** steer with the mouse (click the playfield to capture it; Escape releases it and pauses), fire with the left button, superzap with the right. Keys and gamepad are in Settings → Controls.
- **Looks:** R switches Classic and Redux.
- **Diagnostics:** F9 and F10 are development diagnostics (presentation comparison, frame pacing).

**Build and test:**
- `node tools/build.mjs` writes `dist/`; `--check` confirms it matches the sources byte for byte.
- `node --test tests/` runs the Node tests; set `ARASHI_UPSTREAM` to a clone of pulkomandy/Arashi at `9478ac6` for the byte-identity test.
- Browser checks: `tests/browser-smoke.mjs`, `tests/release-qa.mjs` and `tests/m7-browser.mjs`, which need Playwright.

## Credits

- **Original Arashi** (Project STORM): Juri Munkki, with Mike Zimmerman, Chris Yaryan, Janne Frösén, Hannu Aronsson and Sampo Kellomäki. MIT licence; upstream pulkomandy/Arashi at `9478ac6`.
- **Segment character tables:** adapted from ArashiJS, © 2010 Stéphan Kochen, GNU GPL v2.
- **Arashi Redux:** product owner Nate; PMO ChatGPT; implementation Claude Code.
- **Licence:** GNU GPL version 2 only.
- **Third-party sources:** every one, with provenance, in [THIRD_PARTY.md](THIRD_PARTY.md); the in-game "Credits and licences" panel carries the full notices.

## Project authority
Nate is product owner. ChatGPT is project PMO: architecture, design, source research, task delegation, integration review, QA and releases. Claude Code in VS Code or separate ChatGPT chats may implement scoped work orders. GitHub is the canonical project record. Owner approvals override proposals. Keep approved, experimental, deferred and unverified items distinct. Use review branches for substantial changes; report commits, tests, gaps and blockers. Do not publish builds without owner authorization.

## Approved direction
- Original Arashi is the gameplay authority, not generic Tempest or Geometry Wars. Preserve mechanics, geometry, enemy behavior, progression and scoring where recoverable.
- Browser-first, dependency-free standalone build is the initial architectural target, subject to evidence.
- Hard classic Mac/Vectrex vector rendering remains selectable in settings. Restrained Geometry Wars-inspired enhancements are an exploratory visual direction: crisp lines, optional glow, particles, trails, shockwaves; no visual overload. Independent black, subtle generic and dynamic level-specific backgrounds. Fullscreen, line thickness, CRT/phosphor options, reduced flashing, responsive display approved.
- Mouse-first, standard three-button mouse assumed; wheel input approved for exploration. Keyboard, gamepad, spinner, sensitivity, remapping, optional autofire approved. Exact mappings not locked.
- Auto-pause on hidden tab or loss of window/application focus. Return remains paused by default; optional auto-resume. Clear held input and discard elapsed background simulation time. Local saves, restored runs, high scores, unlocked level selection and stats approved.
- Gameplay clarity: zap availability, enemy introductions, extra-life feedback, optional enemy count, quick restart.
- Audio: recover original effects where licensed/possible, volume controls, optional electronic soundtrack and positional effects.
- Classic, Enhanced, Practice, Endless modes approved in principle; exact new mechanics not locked. Keep gameplay modifiers separate from classic scoring and record rulesets.
- Level editor approved but deferred until main engine development is complete.

## Proposed initial controls (test before locking)
Mouse horizontal movement; wheel alternative movement; left fire; right zap; middle pause. Keyboard A/D or arrows, Space fire, E zap, P/Escape pause. Gamepad stick/D-pad, A fire, X zap, Start pause. Pointer lock only on intentional interaction; support escape and context-menu suppression within play.

## Development sequence
1. Source archaeology and fidelity matrix; pin upstream revisions; recover resource forks, shape data, scripts and audio. Establish original executable/footage reference where possible.
2. Small deterministic playable prototype, original geometry and player movement; original timing validated before tuning.
3. Full recoverable classic parity, tests of enemy behavior, scoring, life/zap rules, transitions, progression.
4. QoL, settings, input, accessibility, persistence, audio, restrained enhanced renderer.
5. Enhanced/Practice/Endless refinements; editor last.

## Source policy
See docs/SOURCES.md. Use other projects for browser-conversion convenience, never silently replace original Arashi behavior. Prefer licensed reuse over redundant implementation, including GPLv2-compatible code from ArashiJS. Project software uses GPL v2; original MIT notices and separate asset terms remain intact. No unlicensed third-party code/assets. See docs/LICENSING.md and THIRD_PARTY.md.

## Engineering / QA
Proposed modular JS source with reproducible single-file index.html distribution, Canvas 2D initially, fixed-step seeded simulation with timestep validated against original, renderer separate from state, versioned save schema, local test runner and tuning/reference docs. Test deterministic replay, frame-rate independence, focus pause, held input, open vs closed rims, lane boundaries, collision, score/life rules, settings and save migration. Test browser play manually before release.

## Milestone history (how the beta was built)
Open `dist/index.html` in a desktop browser. It runs the original program flow: title loop with demo games, level select (Arcade or Practice), the game, game over with the score tables and name entry, and saved games (M3A, docs/M3A_FIDELITY.md), with sound: the original Arashi sounds, events and two-channel rules (M3B, docs/M3B_AUDIO.md). The Display options offer the Classic (default) and Redux looks, Dynamic (default), subtle and black backgrounds, reduced flashing, and the Arashi Redux title (default) or the original one; "Original look" restores the exact original presentation (M3C, docs/M3C_VISUALS.md). `dist/visual-lab.html` shows them all on real game scenes. M4A adds remembered Arcade progress (or the original session rule), remappable keys and mouse buttons with Modern and Original presets, gamepad support, optional autofire, quick restart, optional auto-resume and an information line (docs/M4A_INPUT_PROGRESSION.md). M4B adds Suspend run in the pause menu: the whole game in progress, one per mode, continued later exactly where it was, separate from Save game (docs/M4B_SUSPEND_RESUME.md). M5 is the release-readiness pass and owner playtest candidate, not a release: test matrix, owner checklist, integration plan and build identity in docs/M5_RELEASE_READINESS.md. `?level=N` / `?seed=N` start a marked review game that is never recorded. The game has every original enemy (Flippers, Tankers, Spikers, Fuseballs, Pulsars) on every level, including doomsday levels (M2B, docs/M2B_FIDELITY.md; earlier steps in docs/M2A_FIDELITY.md). `dist/m1-index.html` is the unchanged M1 build (Flippers only, docs/M1_FIDELITY.md), kept for play assessment. Source in `src/`, build with `node tools/build.mjs` (`--check` confirms `dist/` is what the sources produce), tests with `node --test tests/*.test.mjs`; browser checks in `tests/browser-smoke.mjs`, `tests/release-qa.mjs` and `tests/safari-check.mjs` (docs/M5_RELEASE_READINESS.md).

M6B (docs/M6B_PRODUCTION_REDUX.md): the game opens on a vector main menu (Start game, Mode, Resume suspended run, Settings; a demo after 10 idle seconds) and pauses to a short vector pause menu; it now offers the three owner-approved Redux appearances (Spectral, Glass, Rails) beside Classic, which stays the first-launch default. R (rebindable: Toggle Classic / Redux) switches at any moment without touching the game; the Display settings, in the start dialog and the pause menu, choose the appearance, its backdrop, reduced motion and flashing. The M6 replay study (`dist/redux-study.html`) keeps its development controls for further experiments.

M6C (docs/M6C_AUDIO_POLISH.md): short, quiet arcade sounds for the vector menus (move, value change, confirm, back, disabled), a lightning crack as REDUX first appears on the main menu, and one of four sounds as the first field of a game rides in. Nothing else changes.

M7 (docs/M7_PRESENTATION.md): the picture is drawn on every display frame instead of only when the game steps, so motion is smooth at 60 Hz and higher refresh rates, and the ship answers the mouse on the next display frame. The game still steps 20.05 times a second with the same rules, timing, scores and replays. F9 switches between the original 20 Hz presentation, Smooth and Interpolated for comparison (or `?present=step|smooth|interp`); F10 shows the measured frame pacing and input latency.

## PMO operating cadence (owner-approved)
Continue routine research, implementation, testing, documentation and review without requesting permission at each checkpoint. Stop for owner decisions, visual/play-feel acceptance where human judgment is required, or genuine blockers. Never imply unattended/background execution. Keep review branches and evidence current; no release/deployment without authorization.
