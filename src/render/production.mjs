// SPDX-License-Identifier: GPL-2.0-only
// The game's display (M6B): Classic, or one of the three owner-approved Redux appearances drawn by the
// M6 study renderer (src/render/fx/redux-study.mjs). It reads screens and never changes them.
//
// Classic is exactly the existing Display (M3C/M5): the same calls, the same options. The Redux
// appearances watch every step of every game (the run and the title demos) whichever renderer is shown,
// so switching at any moment, in play, in a fly-through or between levels, finds the trail, the debris
// and the travel layers already in place: nothing is reset and no frame falls back to Classic.
//
// Watching a step (studyStep) wraps the game's drawing methods for the length of that step only and
// records what they emit; the game's state, display list, sounds and events are unchanged
// (tests/m6b.test.mjs checks them step by step, across switches).
import { Display } from './display.mjs';
import { screenPalette } from './scene.mjs';
import { Game } from '../core/game.mjs';
import { ReduxStudyRenderer, studyInitialTrace, studyStep, drawStudyShell } from './fx/redux-study.mjs';

export const REDUX_APPEARANCES = [['A', 'Spectral'], ['B', 'Glass'], ['C', 'Rails']];
export const appearanceName = (key) => (REDUX_APPEARANCES.find(([k]) => k === key) || REDUX_APPEARANCES[0])[1];
// The backdrops the owner kept (the study's Atmospheric horizon and variant D are retired).
export const REDUX_BACKDROPS = [['black', 'Black'], ['stars', 'Deep-space starfield'], ['nebula', 'Nebula clouds'], ['aurora', 'Ion aurora']];

// The approved Intense configuration, locked. These are the M6 study's starting values at its approved
// head (2b8b74d, unchanged through bea9240): Intense = effect intensity 95, line weight 125, surfaces
// 135, halo 50, with every surface switch, the redesigned enemies, tapered fire, fine debris, the
// subtle short trail, particle ship destruction and the lane cascade. The owner approved the same
// Intense values for all three appearances; A, B and C differ by their material (redux-materials.mjs).
// Written out here, not imported, so later experiments in the study cannot move the game.
const INTENSE = Object.freeze({
  energy: 95, lines: 125, surfaces: 135, halo: 50, activity: 70,
  palette: 'spectrum', surfaceMode: 'reactive', lane: true, object: true, details: true, motion: true,
  depthWeight: true, rimAlerts: true, enemyAnim: true, hitFeedback: true, evolve: true,
  shot: 'streak', debris: 'spray', trails: 'subtle', enemyDesign: 'redux', enemyStyle: 'class', enemyAccent: 70,
  particleDepth: 'screen', particleSpeed: 100, particleLife: 100, particleSize: 100, particleSpin: 100,
  playerDesign: 'wing', projectileDesign: 'dart', spikeDesign: 'needle', zapDesign: 'cascade', deathDesign: 'shards', shellDesign: 'material',
  background: 'black', backgroundStrength: 45, backgroundMotion: 35, backgroundDetail: 65, transitionStars: 'streaks', starStreak: 65, hud: 'original', scoreFeedback: 'off', reduced: false,
});
export const REDUX_PRESETS = Object.freeze({ A: INTENSE, B: INTENSE, C: INTENSE });

// Decorative-effects fallback: what is dropped when the frame rate stays low. Decoration only: the
// halo strokes, backdrop animation (the backdrop stays, still) and the ship trail. Fields, enemies,
// shots, spikes, debris and the HUD are untouched, and the game's speed never depends on drawing.
export const DECOR_LITE = Object.freeze({ halo: 0, backgroundMotion: 0, trails: 'off' });

// Steps of a rebuilt (resumed) run watched before it is shown, so a resumed run's first frame has the
// same trail and debris as if it had never been suspended. The longest-lived decoration (debris) lasts
// under 50 steps.
export const REDUX_HISTORY_STEPS = 64;

export class ProductionDisplay extends Display {
  constructor(args = {}) {
    super(args);
    this.renderer = 'classic'; this.appearance = 'A'; this.reduxBackground = 'black'; this.lite = false;
    this.studyGame = null; this.studyRenderer = null; this.studyTrace = null;
  }

  // s: the settings record (v7). The Classic part is the M3C Display with its own look fixed to Classic.
  configure(s) {
    super.configure({ look: 'classic', background: s.background, reduceFlashing: s.reduceFlashing });
    this.renderer = s.renderer === 'redux' ? 'redux' : 'classic';
    this.appearance = Object.hasOwn(REDUX_PRESETS, s.appearance) ? s.appearance : 'A';
    this.reduxBackground = REDUX_BACKDROPS.some(([k]) => k === s.reduxBackground) ? s.reduxBackground : 'black';
  }

  get reduxShown() { return this.renderer === 'redux'; }

  // The study options in force for an appearance (default: the selected one).
  reduxOptions(appearance = this.appearance) {
    return { ...REDUX_PRESETS[appearance] || REDUX_PRESETS.A, background: this.reduxBackground, ...(this.lite ? DECOR_LITE : {}),
      reduced: this.prefersReducedMotion || this.reducingFlashes };
  }

  static gameOf(screen) { return screen instanceof Game ? screen : screen && screen.demo instanceof Game ? screen.demo : null; }

  ensureStudy(game) {
    if (game === this.studyGame) return;
    this.studyGame = game; this.studyTrace = studyInitialTrace(game); this.studyRenderer = new ReduxStudyRenderer(this.appearance);
  }

  // Take one step of screen (takeStep does it) and watch what its game draws. Returns takeStep's result.
  track(screen, takeStep) {
    const game = ProductionDisplay.gameOf(screen);
    if (!game) return takeStep();
    this.ensureStudy(game);
    const frame = game.frameCounter;
    let result;
    const trace = studyStep({ game, step: () => { result = takeStep(); } });
    if (game.frameCounter !== frame) { this.studyTrace = trace; this.studyRenderer.observeStudy(game, trace); }
    return result;
  }

  // details: overlay (title branding), advanced (a step was taken), as: force 'classic' or 'redux' for one
  // draw (the settings preview), appearance: likewise.
  draw(ctx, screen, details = {}) {
    const shown = details.as || this.renderer;
    if (shown !== 'redux') return super.draw(ctx, screen, details);
    const appearance = details.appearance || this.appearance;
    const o = this.reduxOptions(appearance), game = ProductionDisplay.gameOf(screen);
    if (!game) { drawStudyShell(ctx, screen, o, appearance, details.overlay || null); return; }
    this.ensureStudy(game);
    this.studyRenderer.studyStyle = appearance;
    if (this.reducingFlashes) { this.flash.setMode(this.flashMode); o.displayPalette = this.flash.apply(screenPalette(game), game, details.advanced !== false); }
    else this.flash.shown = null;
    this.studyRenderer.drawStudy(ctx, game, this.studyTrace, o);
  }
}

// Decorative-effects fallback (M6B): engages once the frame interval has averaged above limitMs for
// `frames` consecutive drawn frames of a Redux appearance. It then stays engaged for the page (no
// flicker between the two). Only frames that ran the game are fed; pauses reset the count.
export class FrameBudget {
  constructor({ limitMs = 1000 / 42, frames = 120 } = {}) { this.limitMs = limitMs; this.frames = frames; this.reset(); this.engaged = false; }
  reset() { this.count = 0; this.total = 0; }
  // dt: milliseconds since the previous frame. Returns true on the frame it engages.
  feed(dt) {
    if (this.engaged) return false;
    if (!(dt > 0) || dt > 250) { this.reset(); return false; }   // a stall or a return from elsewhere
    this.count++; this.total += dt;
    if (this.count < this.frames) return false;
    const slow = this.total / this.count > this.limitMs;
    this.reset();
    if (slow) this.engaged = true;
    return slow;
  }
}
