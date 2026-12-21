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
import { screenPalette, screenFrame, viewport } from './scene.mjs';
import { STUDY_MATERIALS, studyHUDInk, studyReadable } from './fx/redux-materials.mjs';
import { fxCss, fxHot } from './fx/fxcore.mjs';
import { Game } from '../core/game.mjs';
import { FRAME } from '../core/grid.mjs';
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
  // draw (the settings preview), appearance: likewise. view (M7, render/present.mjs): the screen as
  // presented between two steps ({ screen, game, trace, offset }), or none: the screen as it is.
  // A view only moves coordinates (and the decoration clock); the watched history stays the real one.
  draw(ctx, screen, details = {}) {
    const view = details.view || null;
    const shown = details.as || this.renderer;
    if (shown !== 'redux') return super.draw(ctx, view ? view.screen : screen, details);
    const appearance = details.appearance || this.appearance;
    const o = this.reduxOptions(appearance), game = ProductionDisplay.gameOf(screen);
    if (!game) { drawStudyShell(ctx, view ? view.screen : screen, o, appearance, details.overlay || null); return; }
    this.ensureStudy(game);
    this.studyRenderer.studyStyle = appearance;
    if (this.reducingFlashes) { this.flash.setMode(this.flashMode); o.displayPalette = this.flash.apply(screenPalette(game), game, details.advanced !== false); }
    else this.flash.shown = null;
    if (!view || !view.game) { this.studyRenderer.drawStudy(ctx, game, this.studyTrace, o); return; }
    // Debris, hit glows and the zap cascade age by the same fraction of a step as the picture; their
    // ages are put back exactly after the frame.
    const r = this.studyRenderer, aged = [...r.particles, ...r.recent], ages = aged.map((p) => p.age), zapAge = r.zapAge;
    for (const p of aged) p.age = Math.max(0, p.age + view.offset);
    r.zapAge = Math.max(0, zapAge + view.offset);
    try { r.drawStudy(ctx, view.game, view.trace, o); }
    finally { aged.forEach((p, i) => { p.age = ages[i]; }); r.zapAge = zapAge; }
  }

  // The pause menu (shell/pausemenu.mjs) over the frame just drawn: the field dimmed, then the menu's
  // vector lettering in the renderer shown (Classic: plain hard lines; Redux: the appearance's ink with
  // a tight halo, none under reduced motion). byRole: { role: [x1, y1, x2, y2, ...] } in the 640 x 480
  // game frame.
  // dim false: the menu is the screen's own (the main menu), drawn over it as it is.
  // as / appearance: draw as that renderer (evidence and the settings preview), else the one shown.
  drawPauseMenu(ctx, screen, byRole, { dim = true, as = this.renderer, appearance = this.appearance } = {}) {
    const v = viewport(ctx.canvas.width, ctx.canvas.height, screen ? screenFrame(screen) : FRAME), redux = as === 'redux';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (dim) { ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillRect(v.ox, v.oy, v.w * v.scale, v.h * v.scale); }
    ctx.setTransform(v.scale, 0, 0, v.scale, v.ox, v.oy);
    const ink = redux ? menuInk(appearance) : MENU_CLASSIC, halo = redux && !this.reduxOptions().reduced;
    ctx.lineCap = redux ? 'round' : 'square'; ctx.lineJoin = redux ? 'round' : 'miter';
    for (const [role, l] of Object.entries(byRole)) {
      const passes = halo && role !== 'disabled' && role !== 'hint' && role !== 'help' && role !== 'body' ? [[fxCss(ink[role], 0.16), 4.2], [fxCss(ink[role]), 1.5]] : [[fxCss(ink[role]), redux ? 1.4 : Math.max(1 / v.scale, 1)]];
      for (const [color, width] of passes) {
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
        for (let i = 0; i < l.length; i += 4) { ctx.moveTo(l[i], l[i + 1]); ctx.lineTo(l[i + 2], l[i + 3]); }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

// Menu colours. Classic: the original menus' plain hues (yellow heads, cyan entries, white for the
// choice). Redux: the appearance's material, kept readable on black (redux-materials.mjs).
const MENU_CLASSIC = { title: [255, 221, 0], selected: [255, 255, 255], label: [0, 204, 255], value: [140, 230, 255], arrow: [255, 221, 0], disabled: [80, 88, 104], message: [255, 136, 0], hint: [110, 120, 140], help: [150, 160, 180], body: [200, 208, 220] };
function menuInk(style) {
  const m = STUDY_MATERIALS[style] || STUDY_MATERIALS.A;
  return { title: studyReadable(m.edge, 0.6), selected: fxHot(m.edge, 0.7), label: studyHUDInk(style, m.near), value: studyHUDInk(style, m.third), arrow: studyReadable(m.third, 0.6),
    disabled: [80, 88, 104], message: studyReadable(m.far, 0.5), hint: [110, 120, 140], help: studyHUDInk(style, m.third), body: studyHUDInk(style, m.near) };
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
