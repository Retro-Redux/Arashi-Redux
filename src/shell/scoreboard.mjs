// SPDX-License-Identifier: GPL-2.0-only
// The High Scores screen of the main menu (M6B, PMO review): the Arcade and Practice tables, ranks 1 to
// 50, in the menus' vector lettering. Pure and read-only: it shows the tables it is given and never
// changes them (they stay exactly as the game over and name entry leave them, records.mjs).
// The original's tables have 51 entries; entry 0 is not a rank (the title's top-10 page shows 1 to 10).
import { textLines } from '../render/segments.mjs';

export const SCORE_TABLES = [['arcade', 'ARCADE'], ['practice', 'PRACTICE']];
export const SCORE_RANKS = 50;
export const SCORES_VISIBLE = 13;
const SB_SCALE = 3, SB_STEP = SB_SCALE * 3 + 3, SB_TOP = 132, SB_ROW = 22;

export class ScoreBoard {
  // tables: { arcade, practice } (records.scores); table: the one shown first.
  constructor(tables, table = 'arcade') {
    this.tables = tables;
    this.table = SCORE_TABLES.some(([k]) => k === table) ? table : 'arcade';
    this.first = 1;                                // the top rank shown
  }

  get ranks() { return Math.min(SCORE_RANKS, Math.max(0, (this.tables[this.table] || []).length - 1)); }
  get last() { return Math.min(this.ranks, this.first + SCORES_VISIBLE - 1); }
  get label() { return SCORE_TABLES.find(([k]) => k === this.table)[1]; }

  // Move the list by n ranks (clamped). Returns true if it moved.
  scroll(n) {
    const top = Math.max(1, this.ranks - SCORES_VISIBLE + 1), next = Math.max(1, Math.min(top, this.first + n));
    const moved = next !== this.first;
    this.first = next;
    return moved;
  }
  // The other table, from its top.
  switchTable(dir = 1) {
    const i = SCORE_TABLES.findIndex(([k]) => k === this.table), n = SCORE_TABLES.length;
    this.table = SCORE_TABLES[((i + dir) % n + n) % n][0];
    this.first = 1;
  }

  // For a screen reader. describe(): the table, the range, then every entry shown (rank, score, name),
  // for opening, switching and jumping. describeStep(dir): after a scroll by one, just the entry that
  // came into view and the range.
  entryText(r) {
    const e = (this.tables[this.table] || [])[r], name = e ? e.name.trim().replace(/^-+$/, '') : '';
    return `${r}: ${e ? e.score : 0}, ${name || 'no name'}`;
  }
  get tableName() { return this.label === 'ARCADE' ? 'Arcade' : 'Practice'; }
  describe() {
    const entries = [];
    for (let r = this.first; r <= this.last; r++) entries.push(this.entryText(r));
    return `High scores, ${this.tableName}: ranks ${this.first} to ${this.last} of ${this.ranks}. ` + entries.join('; ') + '.';
  }
  describeStep(dir) { return `${this.entryText(dir < 0 ? this.first : this.last)}. Ranks ${this.first} to ${this.last} of ${this.ranks}.`; }

  // Layout in the 640 x 480 frame: { texts: [{ text, x, y, scale, role }], header: { left: [x0, x1], right: [x0, x1], y0, y1 } }.
  layout() {
    const texts = [], t = this.tables[this.table] || [];
    const put = (text, x, y, scale, role) => texts.push({ text, x, y, scale, role });
    put('HIGH SCORES', scoreCentred('HIGH SCORES', SB_SCALE + 1), 60, SB_SCALE + 1, 'title');
    const name = this.label, w = name.length * SB_STEP, x0 = 320 - w / 2;
    put('<', x0 - 2 * SB_STEP, 98, SB_SCALE, 'arrow');
    put(name, x0, 98, SB_SCALE, 'selected');
    put('>', x0 + w + SB_STEP, 98, SB_SCALE, 'arrow');
    for (let r = this.first, row = 0; r <= this.last; r++, row++) {
      const e = t[r], y = SB_TOP + row * SB_ROW, rank = String(r), score = String(e ? e.score : 0);
      put(rank, 176 - rank.length * SB_STEP, y, SB_SCALE, 'arrow');
      put(score, 352 - score.length * SB_STEP, y, SB_SCALE, 'label');
      put(e ? e.name.trimEnd() || '-' : '', 392, y, SB_SCALE, 'value');
    }
    const where = `RANKS ${this.first}-${this.last} OF ${this.ranks}`;
    put(where, scoreCentred(where, SB_SCALE - 1), 432, SB_SCALE - 1, 'message');
    const hint = 'UP DOWN SCROLL - LEFT RIGHT TABLE - ESC BACK';
    put(hint, scoreCentred(hint, SB_SCALE - 1), 470, SB_SCALE - 1, 'hint');
    return { texts, header: { left: [x0 - 2 * SB_STEP - 8, x0 - SB_STEP + 8], right: [x0 + w + SB_STEP - 8, x0 + w + 3 * SB_STEP + 8], y0: 98 - 4 * (SB_SCALE + 1) - 8, y1: 98 + 8 } };
  }

  // Line lists by role, as PauseMenu.lines() (drawn by ProductionDisplay.drawPauseMenu).
  lines() {
    const out = {};
    for (const t of this.layout().texts) {
      const list = out[t.role] || (out[t.role] = []);
      if (t.text === '<' || t.text === '>') scoreChevron(t.text === '<' ? -1 : 1, t.x, t.y, t.scale, list);
      else textLines(t.text, t.x, t.y, t.scale, list, 636);
    }
    return out;
  }

  // 'left' / 'right' for a point on the header's arrows, else null.
  hit(x, y) {
    const h = this.layout().header;
    if (y < h.y0 || y > h.y1) return null;
    if (x >= h.left[0] && x <= h.left[1]) return 'left';
    if (x >= h.right[0] && x <= h.right[1]) return 'right';
    return null;
  }
}

function scoreChevron(dir, x, y, scale, out) {
  const u = scale + 1, tip = dir < 0 ? x : x + 2 * u, back = dir < 0 ? x + 2 * u : x;
  out.push(back, y - 4 * u, tip, y - 2 * u, tip, y - 2 * u, back, y);
}
function scoreCentred(text, scale) { return Math.max(4, 320 - (text.length * (scale * 3 + 3)) / 2); }
