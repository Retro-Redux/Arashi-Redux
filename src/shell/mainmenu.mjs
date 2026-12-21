// SPDX-License-Identifier: GPL-2.0-only
// The main menu (M6B, owner direction 2026-12-19): the game opens here instead of the original's
// start-up options dialog and title loop. The original ARASHI logo sweeps in (logo.mjs, as on the
// title) and stays. The Redux mark starts to appear on the step ARASHI has finished sweeping in (owner
// rulings 2026-12-21: never while ARASHI is still writing out, and then at once, no half-second wait).
// The menu rows
// are drawn below it by the page (shell/pausemenu.mjs layout); the settings menus and High Scores
// replace the logo while they are up (views 'settings' and 'scores').
// Sound (M6C): no Blast as the sweep starts any more; the page plays a short lightning crack on the
// step REDUX first appears (src/audio/uicues.mjs), once per visit to the menu. A demo still starts with
// the original's Blast, as on the title.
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
import { brandSegments } from './brand.mjs';
import { parseCall } from '../audio/sounds.mjs';

export const MENU_IDLE_STEPS = 200;              // 10 s at the title's 20.05 steps a second
export const REDUX_DELAY_STEPS = 0;              // REDUX shows on the step ARASHI is complete (owner 2026-12-21: no wait)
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
    // The mark (TitleBrand 'outline') reveals itself left to right across the whole logo's width, and REDUX
    // sits at the logo's right, so its first stroke shows `markLead` steps after the mark starts. Those
    // steps draw nothing; stepMark takes them at once when the mark starts, so REDUX is visible exactly
    // REDUX_DELAY_STEPS after ARASHI is complete.
    this.markLead = markLead(this.brandLogo.segs);
    this.swept = false;
    this.sinceLogo = -1;                         // steps since the logo was first drawn (-1: not yet)
    this.sinceSwept = -1;                        // steps since the logo was complete: the sweep's end, or the menu's return (-1: not yet)
    this.idle = 0;
    this.demo = null;
    this.demoId = null;
    this.view = 'menu';                          // or 'scores' (High Scores) or 'settings' (the settings menus): no logo, no demo countdown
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
  get brandSource() { return !this.demo && this.view === 'menu' && this.sinceSwept >= REDUX_DELAY_STEPS ? { logo: this.brandLogo } : null; }
  // The page's mark (brand.mjs TitleBrand), after each step of this menu. The mark's first markLead steps
  // draw nothing and use no random numbers; they are taken together on the step it starts.
  stepMark(brand) {
    const source = this.brandSource;
    if (source && brand.age < 0) for (let k = 0; k < this.markLead; k++) brand.step(source);
    brand.step(source);
  }
  // High Scores or the settings, and back. Back on the menu, the logo and the mark are there at once
  // (the mark sizzles in again), the idle count from zero.
  showScores() { this.view = 'scores'; this.idle = 0; this.dlist.clear(); }
  showSettings() { this.view = 'settings'; this.idle = 0; this.dlist.clear(); }
  showMenu() { this.view = 'menu'; this.idle = 0; this.sinceLogo = this.swept ? 0 : this.sinceLogo; this.sinceSwept = this.swept ? 0 : this.sinceSwept; }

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
    if (this.view !== 'menu') { this.idle = 0; return null; }   // reading the tables or the settings is not idling
    if (!this.swept) {
      const from = this.dlist.lines.length;
      if (!this.logo.step(this.dlist)) { this.swept = true; this.justSwept = this.stepCount; }
      const l = this.dlist.lines;
      for (let i = from; i < l.length; i += 5) { l[i + 1] -= LOGO_LIFT; l[i + 3] -= LOGO_LIFT; }
      for (let i = 0; i < this.dlist.pixels.length; i += 3) this.dlist.pixels[i + 1] -= LOGO_LIFT;
      if (this.sinceLogo >= 0 || l.length > from) this.sinceLogo++;   // counts from the first step that draws the logo
    }
    if (this.swept) {
      this.dlist.color = 0;
      for (const [x1, y1, x2, y2] of this.final) this.dlist.line(x1, y1, x2, y2);
      if (this.sinceLogo >= 0 && this.justSwept !== this.stepCount) this.sinceLogo++;
      this.sinceSwept = this.justSwept === this.stepCount ? 0 : this.sinceSwept + 1;   // 0 on the step the sweep completes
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

  // Back to the menu: the logo and the mark at once, the idle count from zero.
  stopDemo() {
    this.demo = null;
    this.idle = 0;
    this.sinceLogo = this.swept ? 0 : this.sinceLogo;
    this.sinceSwept = this.swept ? 0 : this.sinceSwept;
    this.dlist.clear();
  }

  sound(id, ...calls) { this.events.push(id); for (const c of calls) this.sounds.push(parseCall(id, c)); }
  hitBlast() { this.sound('Blast', 'A999', 'B999!'); }
}

// Steps from the start of TitleBrand's reveal to its first visible stroke (brand.mjs: a stroke shows once
// the mark's age passes its delay, round((x - left) / width * 10) across the logo).
const MARK_REVEAL_STEPS = 10;
function markLead(segs) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const s of segs) {
    left = Math.min(left, s.x, s.x + s.sx); right = Math.max(right, s.x, s.x + s.sx);
    top = Math.min(top, s.y, s.y + s.sy); bottom = Math.max(bottom, s.y, s.y + s.sy);
  }
  const box = { left, right, top, bottom, width: right - left, height: bottom - top };
  return Math.min(...brandSegments('outline', box).map((s) => Math.round(((s.x - box.left) / Math.max(1, box.width)) * MARK_REVEAL_STEPS)));
}
