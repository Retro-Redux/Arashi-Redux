// SPDX-License-Identifier: GPL-2.0-only
// The in-game pause menu (M6B, owner direction 2026-12-19): a short arcade-style menu drawn on the
// playfield in the game's own 14-segment vector lettering, like the title and the level select, instead
// of the full options window. Pure: rows, selection and layout only; the page supplies what each row
// shows and does, and draws the layout (render/production.mjs drawPauseMenu).
//
// Rows: { id, label, values? (list of [value, text]), get?() -> value, set?(value), act?(),
//         disabled?() -> reason or '' }.
// A row with values changes with left / right (or a click on its arrows); a row with act runs on
// Enter, Space, A or a click. Disabled rows stay selectable and say why when chosen.
import { textLines } from '../render/segments.mjs';

export const MENU_SCALE = 3;                        // segment scale: characters 12 px apart, 16 px tall
const STEP = MENU_SCALE * 3 + 3, ROW = 24;

export class PauseMenu {
  // place: { title ('PAUSED', or null for none), top (first row's baseline), labelX, valueX }. The main
  // menu uses the same rows and lettering, lower down under the logo, without a title.
  constructor(rows, { title = 'PAUSED', top = 128, labelX = 130, valueX = 340 } = {}) {
    this.rows = rows; this.index = 0; this.message = ''; this.hint = '';
    this.title = title; this.top = top; this.labelX = labelX; this.valueX = valueX;
  }
  // Replace the rows (a row may come and go), keeping the selected row where it still exists.
  setRows(rows) { const id = this.row && this.row.id; this.rows = rows; const i = rows.findIndex((r) => r.id === id); this.index = i < 0 ? 0 : i; }

  open(message = '') { this.index = 0; this.message = message; }
  get row() { return this.rows[this.index]; }
  move(dir) { const n = this.rows.length; this.index = (this.index + dir + n) % n; this.message = ''; return this.row; }
  select(index) { if (index >= 0 && index < this.rows.length && index !== this.index) { this.index = index; this.message = ''; } return this.row; }

  valueOf(row) {
    if (!row.values) return null;
    const v = row.get(), hit = row.values.find(([k]) => k === v);
    return hit ? hit[1] : String(v);
  }
  // Left / right on a value row: the next value (wrapping). Returns true if something changed.
  change(dir) {
    const row = this.row;
    if (!row.values) return false;
    const why = row.disabled && row.disabled();
    if (why) { this.message = why; return false; }
    const i = row.values.findIndex(([k]) => k === row.get()), n = row.values.length;
    row.set(row.values[((i < 0 ? 0 : i + dir) % n + n) % n][0]);
    return true;
  }
  // Enter / click: run the row's action, or step a value row forward.
  activate() {
    const row = this.row, why = row.disabled && row.disabled();
    if (why) { this.message = why; return false; }
    if (row.act) { row.act(); return true; }
    return this.change(1);
  }

  // What a screen reader hears for the selected row.
  describe() {
    const row = this.row, v = this.valueOf(row), why = row.disabled && row.disabled();
    return row.label + (v !== null ? ': ' + v : '') + (why ? ' (not available)' : '');
  }

  // Layout in the 640 x 480 game frame. Returns { texts: [{ text, x, y, scale, role }], rows: [{ y0, y1,
  // left: [x0, x1], right: [x0, x1] }] } where role is title, label, value, selected, disabled, arrow,
  // message or hint; the text's lines come from textLines (lines()).
  layout() {
    const texts = [], rows = [];
    const TOP = this.top, LABEL_X = this.labelX, VALUE_X = this.valueX;
    if (this.title) texts.push({ text: this.title, x: centred(this.title, MENU_SCALE + 1), y: TOP - 36, scale: MENU_SCALE + 1, role: 'title' });
    this.rows.forEach((row, i) => {
      const y = TOP + i * ROW, sel = i === this.index, off = !!(row.disabled && row.disabled());
      const role = off ? 'disabled' : sel ? 'selected' : 'label';
      if (sel) texts.push({ text: '>', x: LABEL_X - 2 * STEP, y, scale: MENU_SCALE, role: 'arrow' });
      texts.push({ text: row.label, x: LABEL_X, y, scale: MENU_SCALE, role });
      const v = this.valueOf(row);
      let left = null, right = null;
      if (v !== null) {
        const w = v.length * STEP;
        texts.push({ text: '<', x: VALUE_X, y, scale: MENU_SCALE, role: sel ? 'arrow' : off ? 'disabled' : 'value' });
        texts.push({ text: v, x: VALUE_X + 2 * STEP, y, scale: MENU_SCALE, role: off ? 'disabled' : sel ? 'selected' : 'value' });
        texts.push({ text: '>', x: VALUE_X + 3 * STEP + w, y, scale: MENU_SCALE, role: sel ? 'arrow' : off ? 'disabled' : 'value' });
        left = [VALUE_X - 6, VALUE_X + STEP + 4]; right = [VALUE_X + 2 * STEP + w, VALUE_X + 4 * STEP + w + 6];
      }
      rows.push({ y0: y + 6 - ROW, y1: y + 6, left, right });   // contiguous: the text is 16 tall, 6 under it
    });
    const bottom = TOP + this.rows.length * ROW;
    if (this.message) texts.push({ text: this.message.toUpperCase(), x: centred(this.message, MENU_SCALE - 1), y: bottom + 10, scale: MENU_SCALE - 1, role: 'message' });
    if (this.hint) texts.push({ text: this.hint, x: centred(this.hint, MENU_SCALE - 1), y: 470, scale: MENU_SCALE - 1, role: 'hint' });
    return { texts, rows };
  }

  // The layout as line lists by role: { role: [x1, y1, x2, y2, ...] }.
  lines() {
    const out = {};
    for (const t of this.layout().texts) {
      const list = out[t.role] || (out[t.role] = []);
      // The font's < and > are angle marks (VA14Segment); the menu's arrows are drawn as chevrons.
      if (t.text === '<' || t.text === '>') chevron(t.text === '<' ? -1 : 1, t.x, t.y, t.scale, list);
      else textLines(t.text, t.x, t.y, t.scale, list, 636);
    }
    return out;
  }

  // Which row (and which part: 'left', 'right' or 'row') a point in the game frame is on, or null.
  hit(x, y) {
    const { rows } = this.layout();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (y < r.y0 || y > r.y1 || x < 60 || x > 620) continue;
      if (r.left && x >= r.left[0] && x <= r.left[1]) return { index: i, part: 'left' };
      if (r.right && x >= r.right[0] && x <= r.right[1]) return { index: i, part: 'right' };
      return { index: i, part: 'row' };
    }
    return null;
  }
}

function chevron(dir, x, y, scale, out) {
  const u = scale + 1, tip = dir < 0 ? x : x + 2 * u, back = dir < 0 ? x + 2 * u : x;
  out.push(back, y - 4 * u, tip, y - 2 * u, tip, y - 2 * u, back, y);
}

function centred(text, scale) { return Math.max(4, 320 - (text.length * (scale * 3 + 3)) / 2); }
