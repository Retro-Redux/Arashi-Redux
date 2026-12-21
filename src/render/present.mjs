// SPDX-License-Identifier: GPL-2.0-only
// M7 presentation: what is drawn between two simulation steps. The game still steps at 20.05 Hz from
// the page's fixed-step accumulator; nothing here changes a game rule, the step timing, the input a
// step receives, a sound, a score or a stored record. This module only decides where the lines of the
// picture are drawn on display frames that fall between steps.
//
// Three presentations, switchable at any moment (F9 on the page, or ?present=step|smooth|interp):
//   step    the original: the picture changes only when the game steps (20 times a second). The page
//           draws exactly as before M7.
//   smooth  every display frame. Right after a real step, a render-only twin of the game (a deep copy)
//           takes the next step with the input held at that moment, and the picture moves from the
//           real step towards the twin's step as time passes. The motion is the game's own next step,
//           not a guess, and no frame is held back, so nothing is shown later than in step.
//           The ship follows the mouse at once: from the movement the next step has not yet taken,
//           with the game's own steering arithmetic (previewRawpos).
//   interp  the textbook method, for comparison: the picture moves from the previous step to the
//           current one. Smooth, but always one step (about 50 ms) late.
// Objects keep the structure of the current step: a shape that appears in a step appears when that
// step is taken, and one that is gone is gone then, in every presentation. Only coordinates move, and
// only between shapes that are clearly the same object in both steps (same kind, same line count,
// close enough); anything else is drawn exactly where the step put it. Explosion pixels, lightning,
// text and numbers never move between steps.
import { HeroPlaying } from '../core/game.mjs';
import { DEPTH, ANGLES } from '../core/grid.mjs';
import { studyStep } from './fx/redux-study.mjs';

export const PRESENT_MODES = ['step', 'smooth', 'interp'];
export const PRESENT_NAMES = { step: '20 Hz (original)', smooth: 'Smooth', interp: 'Interpolated (+1 step)' };
export const presentMode = (m) => (PRESENT_MODES.includes(m) ? m : 'smooth');

// game.mjs's ship twist per substep (not exported there); tests/m7-present.test.mjs checks the preview
// against the game itself.
const SHIP_TWIST = [1, 2, 3, 4, 4, 5, 6, 7];

// ---- the render-only twin ------------------------------------------------------------------------
// A deep copy of a game that shares only what the game never writes: the level data, a demo's
// recording and the field's geometry tables (createGrid builds them once per field; nothing in
// src/core changes them, and tests/m7-present.test.mjs checks the real game is untouched by its twin).
// Every other object is copied with its prototype, so the twin steps with the game's own methods and
// nothing it does can reach the real game.
export function cloneGame(game) {
  const memo = new Map([[game.data, game.data]]);
  if (game.playback) memo.set(game.playback, game.playback);
  if (game.grid) memo.set(game.grid, game.grid);
  return deepClone(game, memo);
}
function deepClone(v, memo) {
  if (v === null || typeof v !== 'object') return v;
  const seen = memo.get(v);
  if (seen !== undefined) return seen;
  if (ArrayBuffer.isView(v)) { const c = v.slice(); memo.set(v, c); return c; }
  if (Array.isArray(v)) {
    const c = v.slice(); memo.set(v, c);
    for (let i = 0; i < c.length; i++) { const x = c[i]; if (x !== null && typeof x === 'object') c[i] = deepClone(x, memo); }
    return c;
  }
  if (v instanceof Map) { const c = new Map(); memo.set(v, c); for (const [k, x] of v) c.set(deepClone(k, memo), deepClone(x, memo)); return c; }
  if (v instanceof Set) { const c = new Set(); memo.set(v, c); for (const x of v) c.add(deepClone(x, memo)); return c; }
  const c = Object.create(Object.getPrototypeOf(v)); memo.set(v, c);
  for (const k of Object.keys(v)) c[k] = deepClone(v[k], memo);
  return c;
}

// What one step of a game drew: its display list (a fresh object every step, never changed after), the
// Redux trace of the step (redux-study.mjs studyStep) and the static lines (field, spikes, spare ships).
export function stepRecord(game, trace) {
  const scene = game.staticScene();
  return { game, frame: game.frameCounter, dl: game.dl, trace, scene, statics: scene.lines };
}

// The twin's next step. input: the record the next real step would get if nothing else happened first.
export function speculate(game, input) {
  if (!game || game.phase === 'over') return null;
  const twin = cloneGame(game);
  const trace = studyStep({ game: twin, step: () => twin.step(input) });
  return stepRecord(twin, trace);
}

// ---- the ship under the mouse --------------------------------------------------------------------
// Where the next step will put the ship (rawpos, in substeps) with this input, by updatePlayer's own
// arithmetic (sensitivity, carried remainder, the per-step cap, wrapping). null: no preview (the ship
// is not being steered: not in play, a demo, or a key or pad direction held, which the game samples at
// the step, so a preview could show a move the game never makes).
export function previewRawpos(g, input) {
  if (!g || g.phase !== 'play' || g.playback) return null;
  const H = g.hero, grid = g.grid, L = g.level, O = g.options;
  if (H.state !== HeroPlaying || input.left || input.right) return null;
  const steps = grid.numsegs * 8, S = O.sensitivity;
  let delta;
  if (O.absMove) {
    delta = O.rotationType < 2 ? input.mx : -input.my;
    if (O.rotationType & 1) delta = -delta;
    delta = ((delta * S) >> 3) + g.cumulativerr;
  } else {
    let lane1 = H.lane - 1, lane2 = H.lane + 2;
    if (grid.wraps) {
      if (lane1 < 0) lane1 += grid.numsegs;
      if (lane2 > grid.numsegs) lane2 -= grid.numsegs;
    } else {
      if (lane1 < 0) lane1 = 0;
      if (lane2 > grid.numsegs) lane2 = grid.numsegs;
    }
    const hort = (grid.x[lane2][0] - grid.x[lane1][0]) * input.mx;
    const vort = (grid.y[lane2][0] - grid.y[lane1][0]) * input.my;
    delta = (input.mx < 0 ? input.mx : -input.mx) + (input.my < 0 ? input.my : -input.my);
    if (hort + vort > 0) delta = -delta;
    delta = (delta * S) >> 3;
  }
  delta += input.wheel;
  if (delta > L.plMaxMove) delta = L.plMaxMove;
  if (delta < -L.plMaxMove) delta = -L.plMaxMove;
  let raw = H.rawpos + delta;
  if (raw < 0) { if (grid.wraps) { while (raw < 0) raw += steps; } else raw = 0; }
  else if (raw >= steps) { if (grid.wraps) { while (raw >= steps) raw -= steps; } else raw = steps - 1; }
  return raw;
}

// The ship's lines at a rawpos, as updatePlayer draws them: the outline (drawPlayer) and, while it sits
// on the rim, the two lane lines down to the far end. [x1, y1, x2, y2, color, ...].
export function shipLines(g, raw, color) {
  const grid = g.grid, lane = raw >> 3, d = g.hero.dropdepth;
  const cx = grid.x[lane][d], cy = grid.y[lane][d];
  const p = g.playerOutline(cx, cy, grid.x[lane + 1][d] - cx, grid.y[lane + 1][d] - cy, SHIP_TWIST[raw & 7]);
  const out = [], rim = [];
  for (let i = 2; i < p.length; i += 2) out.push(p[i - 2], p[i - 1], p[i], p[i + 1], color);
  if (g.hero.flydepth === 0) rim.push(cx, cy, grid.x[lane][DEPTH], grid.y[lane][DEPTH], color, grid.x[lane + 1][d], grid.y[lane + 1][d], grid.x[lane + 1][DEPTH], grid.y[lane + 1][DEPTH], color);
  return { lane, args: [cx, cy, grid.x[lane + 1][d] - cx, grid.y[lane + 1][d] - cy, SHIP_TWIST[raw & 7]], outline: out, rim };
}

// ---- pairing two steps ---------------------------------------------------------------------------
// How far one object may plausibly move in one step, in 640 x 480 pixels (more: a different object).
const ACTOR_REACH = { Flipper: 90, Tanker: 90, Pulsar: 90, Spiker: 60, Fuseball: 90, Player: 70 };
const LEVEL_REACH = 40;                          // shots and enemy plasma, in depth units
const LINE_REACH = 48;                           // loose lines (debris, the fly-through spikes)
const STAR_REACH = 80;
const GREEDY_LIMIT = 40000;                      // candidate pairs; past it, loose lines pair in order

function actorCentre(a) {
  let x = 0, y = 0, n = 0;
  for (let i = 0; i < a.lines.length; i += 5) { x += a.lines[i] + a.lines[i + 2]; y += a.lines[i + 1] + a.lines[i + 3]; n += 2; }
  return n ? [x / n, y / n] : [a.args[0], a.args[1]];
}

// Greedy assignment by ascending cost (candidates: [cost, i, j]).
function assign(candidates, nA, nB) {
  candidates.sort((p, q) => p[0] - q[0]);
  const toB = new Int32Array(nA).fill(-1), usedB = new Uint8Array(nB);
  for (const [, i, j] of candidates) if (toB[i] < 0 && !usedB[j]) { toB[i] = j; usedB[j] = 1; }
  return toB;
}

// The player's two rim lines follow its outline in the display list (updatePlayer).
function rimAfter(rec, a) {
  const l = rec.dl.lines, e = a.end;
  if (a.kind !== 'Player' || e + 10 > l.length) return 0;
  const cx = a.args[0], cy = a.args[1], ex = a.args[0] + a.args[2], ey = a.args[1] + a.args[3];
  return l[e] === cx && l[e + 1] === cy && l[e + 5] === ex && l[e + 6] === ey ? 2 : 0;
}

// For every line, spot, actor and static line of base: its counterpart in other, or -1.
// dir: +1 when other is the next step (smooth), -1 when it is the previous one (interp).
// player: pair the ship too (interp); smooth leaves it where the game or the mouse preview puts it.
export function pairRecords(base, other, { dir = 1, player = false } = {}) {
  const bl = base.dl.lines, ol = other.dl.lines, bs = base.dl.spots, os = other.dl.spots;
  const lines = new Int32Array(bl.length / 5).fill(-1), spots = new Int32Array(bs.length / 3).fill(-1);
  const bOwned = new Uint8Array(bl.length / 5), oOwned = new Uint8Array(ol.length / 5);
  const bA = base.trace ? base.trace.actors : [], oA = other.trace ? other.trace.actors : [];
  const actors = new Int32Array(bA.length).fill(-1);
  const own = (owned, a, rec) => { for (let i = a.start / 5; i < a.end / 5 + rimAfter(rec, a); i++) owned[i] = 1; };
  for (const a of bA) own(bOwned, a, base);
  for (const a of oA) own(oOwned, a, other);

  // Actors: same kind, same number of lines and spots, nearest first.
  const cand = [];
  const centres = oA.map(actorCentre);
  bA.forEach((a, i) => {
    if (a.kind === 'Player' && !player) return;
    const ca = actorCentre(a), nl = a.end - a.start, ns = a.spotEnd - a.spot;
    oA.forEach((b, j) => {
      if (b.kind !== a.kind || b.end - b.start !== nl || b.spotEnd - b.spot !== ns) return;
      if (a.kind === 'Shot' || a.kind === 'Plasma') {
        if (b.args[0] !== a.args[0]) return;
        const dl = (b.args[1] - a.args[1]) * dir * (a.kind === 'Shot' ? 1 : -1);
        if (dl < 0 || dl > LEVEL_REACH) return;
        cand.push([dl, i, j]);
        return;
      }
      const cb = centres[j], cost = Math.hypot(cb[0] - ca[0], cb[1] - ca[1]);
      if (cost <= (ACTOR_REACH[a.kind] ?? 60)) cand.push([cost, i, j]);
    });
  });
  const toB = assign(cand, bA.length, oA.length);
  toB.forEach((j, i) => {
    if (j < 0) return;
    actors[i] = j;
    const a = bA[i], b = oA[j], n = (a.end - a.start) / 5 + Math.min(rimAfter(base, a), rimAfter(other, b));
    for (let k = 0; k < n; k++) lines[a.start / 5 + k] = b.start / 5 + k;
    for (let k = 0; k < (a.spotEnd - a.spot) / 3; k++) spots[a.spot / 3 + k] = b.spot / 3 + k;
  });

  // The moving field (the entrance ride, the fly-through, the fly-out): the same lines, in order.
  const bf = base.trace && base.trace.fields ? base.trace.fields.at(-1) : null, of = other.trace && other.trace.fields ? other.trace.fields.at(-1) : null;
  let field = false;
  if (bf) for (let i = bf.start / 5; i < bf.end / 5; i++) bOwned[i] = 1;
  if (of) for (let i = of.start / 5; i < of.end / 5; i++) oOwned[i] = 1;
  if (bf && of && bf.method === of.method && bf.end - bf.start === of.end - of.start && bf.n === of.n) {
    field = true;
    for (let k = 0; k < (bf.end - bf.start) / 5; k++) lines[bf.start / 5 + k] = of.start / 5 + k;
  }

  // Travel stars: each spot to the nearest one further out (smooth) or further in (interp) along its ray.
  const bStars = [], oStars = [];
  for (const s of (base.trace && base.trace.starfields) || []) for (let j = s.start; j < s.end; j += 3) bStars.push([j / 3, s.center]);
  for (const s of (other.trace && other.trace.starfields) || []) for (let j = s.start; j < s.end; j += 3) oStars.push(j / 3);
  if (bStars.length && oStars.length && bStars.length * oStars.length <= GREEDY_LIMIT * 2) {
    const sc = [];
    bStars.forEach(([i, c], bi) => {
      const x = bs[i * 3], y = bs[i * 3 + 1], r = Math.hypot(x - c[0], y - c[1]);
      oStars.forEach((j, oj) => {
        const ox = os[j * 3], oy = os[j * 3 + 1], d = Math.hypot(ox - x, oy - y);
        if (d > STAR_REACH) return;
        const or = Math.hypot(ox - c[0], oy - c[1]);
        if ((or - r) * dir < -0.75) return;                         // stars only ever travel outwards
        const cross = Math.abs((x - c[0]) * (oy - c[1]) - (y - c[1]) * (ox - c[0])) / Math.max(1, r, or);
        if (cross > 3 + d * 0.15) return;                           // and stay on their ray
        sc.push([d + cross * 2, bi, oj]);
      });
    });
    assign(sc, bStars.length, oStars.length).forEach((oj, bi) => { if (oj >= 0) spots[bStars[bi][0]] = oStars[oj]; });
  }

  // Loose lines (debris, fly-through spikes, anything not drawn by a traced method): same colour,
  // nearest, within reach.
  const byColor = (l, owned) => {
    const m = new Map();
    for (let i = 0; i < l.length / 5; i++) if (!owned[i]) { const c = l[i * 5 + 4]; if (!m.has(c)) m.set(c, []); m.get(c).push(i); }
    return m;
  };
  const bLoose = byColor(bl, bOwned), oLoose = byColor(ol, oOwned);
  for (const [color, bi] of bLoose) {
    const oi = oLoose.get(color);
    if (!oi) continue;
    const reach = (i, j) => Math.max(Math.abs(bl[i * 5] - ol[j * 5]), Math.abs(bl[i * 5 + 1] - ol[j * 5 + 1]), Math.abs(bl[i * 5 + 2] - ol[j * 5 + 2]), Math.abs(bl[i * 5 + 3] - ol[j * 5 + 3]));
    if (bi.length * oi.length > GREEDY_LIMIT) {
      for (let k = 0; k < Math.min(bi.length, oi.length); k++) if (reach(bi[k], oi[k]) <= LINE_REACH) lines[bi[k]] = oi[k];
      continue;
    }
    const lc = [];
    bi.forEach((i, x) => oi.forEach((j, y) => { const c = reach(i, j); if (c <= LINE_REACH) lc.push([c, x, y]); }));
    assign(lc, bi.length, oi.length).forEach((y, x) => { if (y >= 0) lines[bi[x]] = oi[y]; });
  }

  // Static lines: a field line stays put; a spike keeps its far end, so it pairs by that end.
  const bt = base.statics, ot = other.statics, statics = new Int32Array(bt.length / 5).fill(-1), far = new Map();
  for (let j = 0; j < ot.length; j += 5) far.set(ot[j + 2] + ',' + ot[j + 3] + ',' + ot[j + 4], j / 5);
  for (let i = 0; i < bt.length; i += 5) { const j = far.get(bt[i + 2] + ',' + bt[i + 3] + ',' + bt[i + 4]); if (j !== undefined) statics[i / 5] = j; }

  return { lines, spots, actors, statics, field };
}

// ---- one presented frame -------------------------------------------------------------------------
const lerp = (a, b, u) => a + (b - a) * u;
function lerpAngle(a, b, u) {
  let d = (b - a) % ANGLES;
  if (d > ANGLES / 2) d -= ANGLES; else if (d < -ANGLES / 2) d += ANGLES;
  return a + d * u;
}
function actorArgs(a, b, u) {
  const x = a.args.slice();
  if (!b) return x;
  switch (a.kind) {
    case 'Shot': case 'Plasma': x[1] = Math.round(lerp(a.args[1], b.args[1], u)); break;      // depth indices stay whole
    case 'Spiker': case 'Fuseball': for (let i = 0; i < 3; i++) x[i] = lerp(a.args[i], b.args[i], u); x[3] = lerpAngle(a.args[3], b.args[3], u); break;
    default: for (let i = 0; i < 4; i++) x[i] = lerp(a.args[i], b.args[i], u);
  }
  return x;
}

// base moved a fraction u of the way to other (pairing from pairRecords), with the ship at
// ship (shipLines) when the mouse preview moves it. Returns { dl, statics, trace, heroLane }.
export function blend(base, other, pairing, u, ship = null) {
  const bl = base.dl.lines, bs = base.dl.spots, lines = bl.slice(), spots = bs.slice();
  if (other && pairing && u !== 0) {
    const ol = other.dl.lines, os = other.dl.spots;
    for (let i = 0; i < pairing.lines.length; i++) {
      const j = pairing.lines[i];
      if (j < 0) continue;
      for (let k = 0; k < 4; k++) lines[i * 5 + k] = lerp(bl[i * 5 + k], ol[j * 5 + k], u);
    }
    for (let i = 0; i < pairing.spots.length; i++) {
      const j = pairing.spots[i];
      if (j < 0) continue;
      spots[i * 3] = lerp(bs[i * 3], os[j * 3], u); spots[i * 3 + 1] = lerp(bs[i * 3 + 1], os[j * 3 + 1], u);
    }
  }
  let statics = base.statics;
  if (other && pairing && u !== 0) {
    const ot = other.statics;
    statics = base.statics.slice();
    for (let i = 0; i < pairing.statics.length; i++) {
      const j = pairing.statics[i];
      if (j >= 0) { statics[i * 5] = lerp(statics[i * 5], ot[j * 5], u); statics[i * 5 + 1] = lerp(statics[i * 5 + 1], ot[j * 5 + 1], u); }
    }
  }
  let heroLane = null;
  const t = base.trace;
  const actors = t ? t.actors.map((a, i) => {
    const b = other && pairing && u !== 0 && pairing.actors[i] >= 0 ? other.trace.actors[pairing.actors[i]] : null;
    const view = { ...a, args: actorArgs(a, b, u) };
    if (a.kind === 'Player' && ship && ship.outline.length === a.end - a.start) {
      for (let k = 0; k < ship.outline.length; k++) lines[a.start + k] = ship.outline[k];
      if (ship.rim.length && rimAfter(base, a)) for (let k = 0; k < ship.rim.length; k++) lines[a.end + k] = ship.rim[k];
      view.args = ship.args; heroLane = ship.lane;
    }
    view.lines = lines.slice(a.start, a.end);
    return view;
  }) : [];
  let trace = t;
  if (t) {
    const fields = t.fields.map((f, i) => {
      if (i !== t.fields.length - 1) return f;
      const fl = lines.slice(f.start, f.end), fly = f.method === 'flyGrid', n = f.n;
      const of = pairing && pairing.field && u !== 0 ? other.trace.fields.at(-1) : null;
      const borderCount = fly ? n + (f.wraps ? 0 : 1) : n + 1, borders = [];
      for (let k = 0; k < borderCount; k++) {
        const j = fly ? borderCount - 1 - k : k, m = j * 5;
        borders.push({ near: fl.slice(m, m + 2), far: fl.slice(m + 2, m + 4), color: fl[m + 4] });
      }
      if (fly && f.wraps) borders.push(borders[0]);
      return { ...f, lines: fl, borders, nearDepth: of ? lerp(f.nearDepth, of.nearDepth, u) : f.nearDepth, farDepth: of ? lerp(f.farDepth, of.farDepth, u) : f.farDepth };
    });
    const starfields = t.starfields.map((s) => ({ ...s, spots: spots.slice(s.start, s.end) }));
    const spikeLines = t.spikeLines.map((s) => ({ ...s, base: lines.slice(s.start, s.start + 2), tip: lines.slice(s.start + 2, s.start + 4) }));
    trace = { ...t, actors, fields, starfields, spikeLines };
  }
  return { dl: { lines, spots, pixels: base.dl.pixels }, statics, trace, heroLane };
}

// A game as drawn on a presented frame: reads through to the real game for everything else.
export function gameView(game, rec, b, offset) {
  const v = Object.create(game);
  v.dl = b.dl;
  v.frameCounter = game.frameCounter + offset;
  const scene = { ...rec.scene, lines: b.statics };
  v.staticScene = () => scene;
  if (b.heroLane !== null && b.heroLane !== game.hero.lane) v.hero = { ...game.hero, lane: b.heroLane };
  return v;
}

// ---- the presenter -------------------------------------------------------------------------------
// Keeps the records of the last steps of the game on screen and builds presented frames.
export class Presenter {
  constructor() {
    this.mode = 'smooth';
    this.reset();
  }
  reset() { this.game = null; this.prev = null; this.cur = null; this.next = null; this.pairNext = null; this.pairPrev = null; }

  // After a step of game (its Redux trace from the display). nextInput: the record the next real step
  // would get now (smooth only), so the twin can take it.
  stepped(game, trace, nextInput = null) {
    if (game !== this.game) { this.reset(); this.game = game; }
    this.prev = this.cur;
    this.cur = stepRecord(game, trace);
    this.next = null; this.pairNext = null; this.pairPrev = null;
    if (this.mode === 'smooth' && nextInput) this.speculate(nextInput);
  }
  speculate(nextInput) {
    if (!this.cur || this.next || this.cur.game.phase === 'over') return;
    this.next = speculate(this.cur.game, nextInput);
    this.pairNext = this.next ? pairRecords(this.cur, this.next, { dir: 1, player: false }) : null;
  }
  // The current record is still the game's state (nothing has changed it outside a step).
  live(game) { return !!this.cur && this.cur.game === game && this.cur.frame === game.frameCounter && this.cur.dl === game.dl; }

  // A presented game for alpha (0: just stepped, towards 1: the next step is due). ship: the mouse
  // preview rawpos, or null. Returns null when the real game should be drawn as it is.
  frame(game, alpha, mouseRaw = null) {
    if (this.mode === 'step' || !this.live(game)) return null;
    const cur = this.cur;
    if (this.mode === 'smooth') {
      let ship = null;
      if (mouseRaw !== null && mouseRaw !== game.hero.rawpos) {
        const pa = cur.trace && cur.trace.actors.find((a) => a.kind === 'Player');
        if (pa && pa.lines.length) ship = shipLines(game, mouseRaw, pa.lines[4]);
      }
      const b = blend(cur, this.next, this.pairNext, this.next ? alpha : 0, ship);
      return { game: gameView(game, cur, b, alpha), trace: b.trace, offset: alpha, ship: ship ? mouseRaw : game.hero.rawpos };
    }
    // interp: from the previous step to this one.
    if (this.prev && !this.pairPrev && this.prev.game === game) this.pairPrev = pairRecords(cur, this.prev, { dir: -1, player: true });
    const u = this.pairPrev ? 1 - alpha : 0;
    const b = blend(cur, this.pairPrev ? this.prev : null, this.pairPrev, u);
    return { game: gameView(game, cur, b, -u), trace: b.trace, offset: -u, ship: game.hero.rawpos };
  }
}

// ---- cadence and measurement ---------------------------------------------------------------------
// Which display frames to draw. Every one, unless the browser cannot keep up: then every second (or
// third...) one, evenly, so motion stays even instead of skipping at random, as long as that still gives
// at least MIN_RATE pictures a second. Past that, only the frames that took a step are drawn, which is
// exactly the original 20 Hz presentation: smooth is never shown with fewer pictures than step.
// Two signs that the browser cannot keep up: drawing costs most of the display's frame time, or frames
// keep arriving late (display frames were skipped) while drawing is a real share of the frame time.
// Late frames while drawing is cheap are the browser busy elsewhere (a page loading, another tab):
// drawing less would not help, so they are ignored. The display's own frame time is the short end of
// the measured intervals (a skipped frame only ever makes an interval longer).
export const MIN_RATE = 24;
export class Cadence {
  constructor() { this.dts = []; this.reset(); }
  get refreshMs() {
    if (this.dts.length < 8) return 1000 / 60;
    const s = this.dts.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length * 0.2)];
  }
  get maxDivisor() { return Math.max(1, Math.floor(1000 / this.refreshMs / MIN_RATE)); }
  // Every animation frame: dt since the last one. Returns true if this frame is due (never while
  // stepLocked: then the page draws only the frames that took a step).
  tick(dt) {
    if (dt > 0 && dt < 100) { this.dts.push(dt); if (this.dts.length > 90) this.dts.shift(); }
    if (dt > 0 && dt < 250) { this.late.push(dt > 1.5 * this.refreshMs ? 1 : 0); if (this.late.length > 30) this.late.shift(); }
    this.index++;
    return !this.stepLocked && this.index % this.divisor === 0;
  }
  // After a frame was drawn: what it cost (ms).
  drew(cost) {
    this.cost = this.cost ? this.cost * 0.8 + cost * 0.2 : cost;
    const r = this.refreshMs, lateShare = this.late.length >= 30 ? this.late.reduce((a, b) => a + b, 0) / this.late.length : 0;
    const back = this.stepLocked ? this.maxDivisor : this.divisor - 1;
    if (!this.stepLocked && (this.cost > 0.7 * r * this.divisor || (lateShare > 0.25 && this.cost > 0.35 * r * this.divisor))) {
      this.fast = 0;
      if (++this.slow >= 6) { if (this.divisor < this.maxDivisor) this.divisor++; else this.stepLocked = true; this.slow = 0; this.index = 0; this.late = []; }
    } else if (back >= 1 && (this.stepLocked || this.divisor > 1) && this.cost < 0.4 * r * back && lateShare < 0.05) {
      this.slow = 0;
      if (++this.fast >= 60) { if (this.stepLocked) this.stepLocked = false; else this.divisor--; this.fast = 0; this.index = 0; this.late = []; }
    } else { this.slow = 0; this.fast = 0; }
  }
  reset() { this.divisor = 1; this.stepLocked = false; this.index = 0; this.slow = 0; this.fast = 0; this.cost = 0; this.late = []; }
}

// A number that changes when the picture of a screen does (its lines, spots and static lines, and the
// decoration clock): measurements count distinct pictures with it, not just draws.
export function pictureSignature(screen) {
  if (!screen || !screen.dl) return 0;
  let h = 0;
  const add = (l) => { for (let i = 0; i < l.length; i++) h += l[i] * ((i % 13) + 1); };
  add(screen.dl.lines); add(screen.dl.spots); add(screen.dl.pixels);
  if (typeof screen.staticScene === 'function') add(screen.staticScene().lines);
  return h + (screen.stepCount ?? screen.frameCounter ?? 0) * 0.001;
}

// Frame pacing and input latency, for the stats overlay (F10) and the browser measurements.
export class PresentStats {
  constructor(size = 600) { this.size = size; this.sampling = false; this.lastSig = null; this.clear(); }
  clear() { this.frames = []; this.latency = []; this.inputAt = null; this.lastShip = null; this.lastShipGame = null; }
  // One animation frame: t (ms), drawn, cost (ms of drawing), steps taken in it, the picture's signature.
  frame(t, drawn, cost, steps, sig = null) { this.frames.push({ t, drawn, cost, steps, sig }); if (this.frames.length > this.size) this.frames.shift(); }
  // A mouse movement that should move the ship (event time, ms).
  input(t) { if (this.inputAt === null) this.inputAt = t; }
  // The ship as drawn on a frame (a signature of its lines) at time t: the first change after an input
  // is one latency sample (the first visible movement).
  ship(game, raw, t) {
    if (game !== this.lastShipGame) { this.lastShipGame = game; this.lastShip = raw; this.inputAt = null; return; }
    if (raw !== this.lastShip && this.inputAt !== null) { this.latency.push(t - this.inputAt); if (this.latency.length > 400) this.latency.shift(); this.inputAt = null; }
    this.lastShip = raw;
  }
  summary() {
    const f = this.frames, drawn = f.filter((x) => x.drawn), span = f.length > 1 ? (f.at(-1).t - f[0].t) / 1000 : 0;
    const pct = (list, p) => { if (!list.length) return null; const s = list.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
    const gaps = []; for (let i = 1; i < drawn.length; i++) gaps.push(drawn[i].t - drawn[i - 1].t);
    const mean = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
    const sd = gaps.length ? Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length) : 0;
    const steps = f.reduce((a, x) => a + x.steps, 0);
    let distinct = 0, prevSig = null;
    for (const x of drawn) { if (x.sig !== null && x.sig !== prevSig) distinct++; prevSig = x.sig; }
    return {
      seconds: span, frames: f.length, drawn: drawn.length, fps: span ? drawn.length / span : 0, stepsPerSecond: span ? steps / span : 0,
      distinctPerSecond: span && drawn.some((x) => x.sig !== null) ? distinct / span : null,
      gapMean: mean, gapSd: sd, gapP95: pct(gaps, 0.95), gapMax: gaps.length ? Math.max(...gaps) : null,
      costP50: pct(drawn.map((x) => x.cost), 0.5), costP95: pct(drawn.map((x) => x.cost), 0.95),
      latencyN: this.latency.length, latencyP50: pct(this.latency, 0.5), latencyP95: pct(this.latency, 0.95), latencyMean: this.latency.length ? this.latency.reduce((a, b) => a + b, 0) / this.latency.length : null,
    };
  }
}

