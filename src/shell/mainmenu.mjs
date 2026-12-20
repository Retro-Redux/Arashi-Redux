// SPDX-License-Identifier: GPL-2.0-only
// The main menu (M6B, owner direction 2026-12-19): the game opens here instead of the original's
// start-up options dialog and title loop. The original ARASHI logo sweeps in (logo.mjs, as on the
// title), stays, and the Redux mark follows about half a second after the sweep has finished (owner:
// a little sooner than the first second), so the name
// has landed first. The menu rows are drawn below it by the page (shell/pausemenu.mjs layout).
// After 10 seconds without a choice a recorded demo plays (the original's four demos, chosen as the
// title loop chooses them); any click, key or button ends it and the menu returns. A finished demo
// returns to the menu too.
//
// A screen like the title: frame, dl, screenColors, staticScene, stepTicks, and demo (a Game) while a
// demo plays. Nothing here changes a game rule; the demo Game replays its recording as on the title.
import { VARandomGenerator } from '../core/rng.mjs';
import { Game } from '../core/game.mjs';
import { FRAME } from '../core/grid.mjs';
import { DisplayList, Fractals } from './vector.mjs';
import { LogoSweep, HORIZONTAL } from './logo.mjs';
import { titlePalette } from './title.mjs';
import { parseCall } from '../audio/sounds.mjs';

export const MENU_IDLE_STEPS = 200;              // 10 s at the title's 20.05 steps a second
export const REDUX_DELAY_STEPS = 10;             // about 0.5 s after the logo has finished
export const LOGO_LIFT = 90;                     // the logo and mark sit higher, the rows below them
const LOGO_SOLID = 2;                            // LogoSweep segment state

export class MainMenu {
  constructor(data, { rngSeed = 1, restart = 0, scoreTable = null } = {}) {
    this.data = data;
    this.rng = new VARandomGenerator(rngSeed);
    this.fractals = new Fractals(this.rng);
    this.palette = titlePalette(data);
    this.colors = this.palette.map((c) => c.slice());
    this.dlist = new DisplayList();
    this.restart = restart;
    this.scoreTable = scoreTable || data.scoreTables[restart ? 'practice' : 'arcade'];
    this.logo = new LogoSweep(data.logos.title, HORIZONTAL, this.fractals);
    // The finished logo (segment geometry does not change during the sweep), lifted.
    this.final = this.logo.segs.map((s) => [s.x, s.y - LOGO_LIFT, s.x + s.sx, s.y + s.sy - LOGO_LIFT]);
    // What the title mark (brand.mjs TitleBrand) measures: the lifted logo, every segment lit.
    this.brandLogo = { direction: HORIZONTAL, segs: this.logo.segs.map((s) => ({ x: s.x, y: s.y - LOGO_LIFT, sx: s.sx, sy: s.sy, state: LOGO_SOLID })) };
    this.swept = false;
    this.sinceLogo = 0;
    this.idle = 0;
    this.demo = null;
    this.demoId = null;
    this.view = 'menu';                          // or 'scores' (High Scores: no logo, no demo countdown)
    this.events = [];
    this.sounds = [];
    this.stepCount = 0;
  }

  get frame() { return FRAME; }
  get dl() { return this.demo ? this.demo.dl : this.dlist.frame; }
  get screenColors() { return this.demo ? this.demo.colors : this.colors; }
  stepTicks() { return 3; }
  staticScene() { return this.demo ? this.demo.staticScene() : { lines: [], texts: [], numbers: [] }; }
  // For TitleBrand.step(): the logo once the mark is due, else nothing (no mark).
  get brandSource() { return !this.demo && this.view === 'menu' && this.swept && this.sinceLogo >= REDUX_DELAY_STEPS ? { logo: this.brandLogo } : null; }
  // High Scores and back. Back on the menu, the logo is at once, the mark a second later, the idle count
  // from zero.
  showScores() { this.view = 'scores'; this.idle = 0; this.dlist.clear(); }
  showMenu() { this.view = 'menu'; this.idle = 0; this.sinceLogo = 0; }

  // Any player input on the menu: the idle count starts again.
  wake() { this.idle = 0; }

  // counting false: the page is in the background (unfocused or hidden): the idle count stays at zero,
  // so no demo can start there (PMO review).
  step({ counting = true } = {}) {
    this.events = [];
    this.sounds = [];
    this.stepCount++;
    if (this.demo) {
      this.demo.step();
      this.events = this.demo.events;
      this.sounds = this.demo.sounds;
      if (this.demo.phase === 'over') this.stopDemo();
      return null;
    }
    this.dlist.clear();
    if (this.view === 'scores') { this.idle = 0; return null; }   // reading the tables is not idling
    if (!this.swept) {
      if (this.stepCount === 1) this.hitBlast();
      const from = this.dlist.lines.length;
      if (!this.logo.step(this.dlist)) this.swept = true;
      const l = this.dlist.lines;
      for (let i = from; i < l.length; i += 5) { l[i + 1] -= LOGO_LIFT; l[i + 3] -= LOGO_LIFT; }
      for (let i = 0; i < this.dlist.pixels.length; i += 3) this.dlist.pixels[i + 1] -= LOGO_LIFT;
    }
    if (this.swept) {
      this.dlist.color = 0;
      for (const [x1, y1, x2, y2] of this.final) this.dlist.line(x1, y1, x2, y2);
      this.sinceLogo++;
      if (!counting) this.idle = 0;
      else if (++this.idle >= MENU_IDLE_STEPS) this.startDemo();
    }
    return null;
  }

  // PlayDemoGame, as the title loop picks it: one of the four recordings for levels 16 to 22.
  startDemo() {
    const id = 128 + ((this.rng.posRandom() & 7) >> 1);
    this.demoId = id;
    this.demo = new Game(this.data, { playback: this.data.demos[id], restart: this.restart, scoreTable: this.scoreTable });
    this.hitBlast();
  }

  // Back to the menu: the logo at once, the mark a second later, the idle count from zero.
  stopDemo() {
    this.demo = null;
    this.idle = 0;
    this.sinceLogo = 0;
    this.dlist.clear();
  }

  sound(id, ...calls) { this.events.push(id); for (const c of calls) this.sounds.push(parseCall(id, c)); }
  hitBlast() { this.sound('Blast', 'A999', 'B999!'); }
}
