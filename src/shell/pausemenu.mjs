// SPDX-License-Identifier: GPL-2.0-only
// The vector menus (M6B, owner direction 2026-12-19/20): short arcade-style menus drawn on the playfield
// in the game's own 14-segment vector lettering, like the title and the level select. One class serves
// the pause menu, the main menu, every settings menu, confirmations and status screens. Pure: rows,
// selection and layout only; the page supplies what each row shows and does, and draws the layout
// (render/production.mjs drawPauseMenu).
//
// Rows: { id, label, values? (list of [value, text]), get?() -> value, set?(value), show?() -> text,
//         act?(), disabled?() -> reason or '', help? (text, or a function of nothing giving it),
//         slots?() -> [text, text] (a key row: two key slots, left / right choose one) }.
// A row with values changes with left / right (or a click on its arrows); a row with act runs on
// Enter, Space, A or a click (a row with both changes with left / right and acts on Enter). Disabled
// rows stay selectable and say why when chosen.
// Options: title (or null; drawn 36 above top), body (lines of small text from top down, rows after
// them; an array or a function giving one), top, labelX, valueX, visible (rows shown at once; more
// scroll), slotX (the two key-slot columns).
import { textLines } from '../render/segments.mjs';

export const MENU_SCALE = 3;                        // segment scale: characters 12 px apart, 16 px tall
const STEP = MENU_SCALE * 3 + 3, ROW = 24, SMALL = MENU_SCALE - 1, BODY_ROW = 15;
export const MESSAGE_CHARS = 66;                    // small lettering across the frame (9 px a character)
export const HELP_Y = 446, HINT_Y = 470;

// Only what the 14-segment font draws: upper-case letters, digits and $()+,-./<=>?@[\]^_ (VA14Segment).
// Anything else becomes the nearest readable form or a space.
export function vectorText(s) {
  return String(s).toUpperCase().replace(/(\d):(\d)/g, '$1.$2').replace(/[:;]/g, ' -').replace(/%/g, ' PCT').replace(/[!]/g, '.').replace(/['"`‘’“”]/g, '')
    .replace(/…/g, '...').replace(/[–—]/g, '-').replace(/·/g, '-').replace(/[^0-9A-Z $()+,\-./<=>?@[\\\]^_]/g, ' ').replace(/ {2,}/g, ' ').trim();
}

// Words into lines of at most n characters.
export function wrapText(text, n = MESSAGE_CHARS) {
  const out = [];
  let line = '';
  for (const w of vectorText(text).split(' ')) {
    if (!w) continue;
    if (line && line.length + 1 + w.length > n) { out.push(line); line = ''; }
    line = line ? line + ' ' + w : w.slice(0, n);
  }
  if (line) out.push(line);
  return out.map((l) => l.replace(/([^.])\.$/, '$1'));   // a closing full stop draws as a stray tick
}

export class PauseMenu {
  // place: { title ('PAUSED', or null for none), top (first row's baseline), labelX, valueX }. The main
  // menu uses the same rows and lettering, lower down under the logo, without a title.
  constructor(rows, { title = 'PAUSED', top = 128, labelX = 130, valueX = 340, body = null, visible = 0, slotX = [300, 470] } = {}) {
    this.rows = rows; this.index = 0; this.slot = 0; this.first = 0; this.message = ''; this.hint = '';
    this.title = title; this.top = top; this.labelX = labelX; this.valueX = valueX; this.body = body; this.visible = visible; this.slotX = slotX;
    this.capture = null;                             // { index, slot } while a key row waits for a key
  }
  // Replace the rows (a row may come and go), keeping the selected row where it still exists.
  setRows(rows) { const id = this.row && this.row.id; this.rows = rows; const i = rows.findIndex((r) => r.id === id); this.index = i < 0 ? 0 : i; this.keepInView(); }

  open(message = '') { this.index = 0; this.slot = 0; this.first = 0; this.message = message; this.capture = null; }
  get row() { return this.rows[this.index]; }
  get bodyLines() { const b = typeof this.body === 'function' ? this.body() : this.body; return (b || []).flatMap((t) => wrapText(t)); }
  move(dir) {
    const n = this.rows.length;
    if (!n) return null;
    this.index = (this.index + dir + n) % n; this.message = ''; this.keepInView();
    return this.row;
  }
  select(index) { if (index >= 0 && index < this.rows.length && index !== this.index) { this.index = index; this.message = ''; this.keepInView(); } return this.row; }
  keepInView() {
    if (!this.visible || this.rows.length <= this.visible) { this.first = 0; return; }
    if (this.index < this.first) this.first = this.index;
    if (this.index >= this.first + this.visible) this.first = this.index - this.visible + 1;
    this.first = Math.max(0, Math.min(this.first, this.rows.length - this.visible));
  }
  // Rows on screen: [from, to).
  get shown() { const to = this.visible ? Math.min(this.rows.length, this.first + this.visible) : this.rows.length; return [this.visible ? this.first : 0, to]; }

  valueOf(row) {
    if (!row) return null;
    if (row.slots) return row.slots().join(', ');
    if (!row.values) return null;
    if (row.show) return row.show();
    const v = row.get(), hit = row.values.find(([k]) => k === v);
    return hit ? hit[1] : String(v);
  }
  helpOf(row) { const h = row && row.help; return h ? (typeof h === 'function' ? h() : h) || '' : ''; }
  // Left / right on a value row: the next value (wrapping); on a key row: the other slot. Returns true
  // if something changed.
  change(dir) {
    const row = this.row;
    if (!row) return false;
    if (row.slots) { const s = dir < 0 ? 0 : 1; if (s === this.slot) return false; this.slot = s; this.message = ''; return true; }
    if (!row.values) return false;
    const why = row.disabled && row.disabled();
    if (why) { this.message = why; return false; }
    const i = row.values.findIndex(([k]) => k === row.get()), n = row.values.length;
    row.set(row.values[((i < 0 ? 0 : i + dir) % n + n) % n][0]);
    return true;
  }
  // Enter / click: run the row's action, or step a value row forward.
  activate() {
    const row = this.row;
    if (!row) return false;
    const why = row.disabled && row.disabled();
    if (why) { this.message = why; return false; }
    if (row.act) { row.act(this.slot); return true; }
    return this.change(1);
  }

  // What a screen reader hears for the selected row.
  describe() {
    const row = this.row;
    if (!row) return this.bodyLines.join(' ');
    const v = this.valueOf(row), why = row.disabled && row.disabled(), help = this.helpOf(row);
    const value = row.slots ? `: key ${this.slot + 1}, ${row.slots()[this.slot]}. Other key: ${row.slots()[1 - this.slot]}` : v !== null ? ': ' + v : '';
    return row.label + value + (why ? ' (not available)' : '') + (help ? '. ' + help : '');
  }
  // Title, body and selected row, for a screen reader when the menu opens.
  announce() { return [this.title, ...this.bodyLines].filter(Boolean).join('. ') + (this.rows.length ? '. ' + this.describe() : ''); }

  // Layout in the 640 x 480 game frame. Returns { texts: [{ text, x, y, scale, role }], rows: [{ index, y0,
  // y1, left: [x0, x1], right: [x0, x1], slots: [[x0, x1], [x0, x1]] }] } where role is title, body, label,
  // value, selected, disabled, arrow, message, help or hint; the text's lines come from textLines (lines()).
  layout() {
    const texts = [], rows = [];
    const body = this.bodyLines, LABEL_X = this.labelX, VALUE_X = this.valueX;
    if (this.title) texts.push({ text: this.title, x: centred(this.title, MENU_SCALE + 1), y: this.top - 36, scale: MENU_SCALE + 1, role: 'title' });
    body.forEach((line, i) => texts.push({ text: line, x: centred(line, SMALL), y: this.top + i * BODY_ROW, scale: SMALL, role: 'body' }));
    const TOP = this.top + (body.length ? body.length * BODY_ROW + 18 : 0);
    const [from, to] = this.shown;
    if (from > 0) texts.push({ text: '^', x: LABEL_X - 2 * STEP, y: TOP - ROW + 4, scale: MENU_SCALE, role: 'arrow' });
    for (let i = from; i < to; i++) {
      const row = this.rows[i], y = TOP + (i - from) * ROW, sel = i === this.index, off = !!(row.disabled && row.disabled());
      const role = off ? 'disabled' : sel ? 'selected' : 'label';
      if (sel) texts.push({ text: '>', x: LABEL_X - 2 * STEP, y, scale: MENU_SCALE, role: 'arrow' });
      texts.push({ text: vectorText(row.label), x: LABEL_X, y, scale: MENU_SCALE, role });
      let left = null, right = null, slots = null;
      if (row.slots) {
        const keys = row.slots();
        slots = this.slotX.map((x, s) => {
          const waiting = this.capture && this.capture.index === i && this.capture.slot === s;
          const t = waiting ? 'PRESS A KEY' : vectorText(keys[s]).slice(0, 13);
          texts.push({ text: t, x, y, scale: MENU_SCALE, role: waiting ? 'message' : sel && this.slot === s ? 'selected' : 'value' });
          if (sel && this.slot === s && !waiting) texts.push({ text: '>', x: x - 2 * STEP, y, scale: MENU_SCALE, role: 'arrow' });
          return [x - 2 * STEP - 4, x + 13 * STEP];
        });
      } else {
        const v = this.valueOf(row);
        if (v !== null) {
          const shownV = vectorText(v), w = shownV.length * STEP;
          texts.push({ text: '<', x: VALUE_X, y, scale: MENU_SCALE, role: sel ? 'arrow' : off ? 'disabled' : 'value' });
          texts.push({ text: shownV, x: VALUE_X + 2 * STEP, y, scale: MENU_SCALE, role: off ? 'disabled' : sel ? 'selected' : 'value' });
          texts.push({ text: '>', x: VALUE_X + 3 * STEP + w, y, scale: MENU_SCALE, role: sel ? 'arrow' : off ? 'disabled' : 'value' });
          left = [VALUE_X - 6, VALUE_X + STEP + 4]; right = [VALUE_X + 2 * STEP + w, VALUE_X + 4 * STEP + w + 6];
        }
      }
      rows.push({ index: i, y0: y + 6 - ROW, y1: y + 6, left, right, slots });   // contiguous: the text is 16 tall, 6 under it
    }
    const bottom = TOP + (to - from) * ROW;
    if (to < this.rows.length) texts.push({ text: 'V', x: LABEL_X - 2 * STEP, y: bottom - 2, scale: MENU_SCALE, role: 'arrow' });
    const help = this.helpOf(this.row);
    const helpLines = help ? wrapText(help).slice(0, 2) : [];
    // The message goes under the rows; if there is no room above the help and hint lines it takes their
    // place.
    let hint = this.hint, helpL = helpLines;
    const msg = this.message ? wrapText(this.message).slice(0, 3) : [];
    let my = bottom + 12;
    const limit = helpL.length ? HELP_Y - helpL.length * 13 : HINT_Y - 13;
    if (msg.length && my + (msg.length - 1) * 13 > limit) { my = HINT_Y - (msg.length - 1) * 13; hint = ''; helpL = []; }
    msg.forEach((l, i) => texts.push({ text: l, x: centred(l, SMALL), y: my + i * 13, scale: SMALL, role: 'message' }));
    helpL.forEach((l, i) => texts.push({ text: l, x: centred(l, SMALL), y: HELP_Y - (helpL.length - 1 - i) * 13, scale: SMALL, role: 'help' }));
    if (hint) texts.push({ text: hint, x: centred(hint, SMALL), y: HINT_Y, scale: SMALL, role: 'hint' });
    return { texts, rows };
  }

  // The layout as line lists by role: { role: [x1, y1, x2, y2, ...] }.
  lines() {
    const out = {};
    for (const t of this.layout().texts) {
      const list = out[t.role] || (out[t.role] = []);
      // The font's < and > are angle marks (VA14Segment); the menu's arrows are drawn as chevrons, and
      // ^ / V mark rows above and below the ones shown.
      if (t.role === 'arrow' && (t.text === '^' || t.text === 'V')) vchevron(t.text === '^' ? -1 : 1, t.x, t.y, t.scale, list);
      else if (t.text === '<' || t.text === '>') chevron(t.text === '<' ? -1 : 1, t.x, t.y, t.scale, list);
      else textLines(t.text, t.x, t.y, t.scale, list, 636);
    }
    return out;
  }

  // Which row (and which part: 'left', 'right', 'slot0', 'slot1' or 'row') a point in the game frame
  // is on, or null. Also 'up' / 'down' on the scroll marks.
  hit(x, y) {
    const { rows } = this.layout();
    for (const r of rows) {
      if (y < r.y0 || y > r.y1 || x < 40 || x > 630) continue;
      if (r.left && x >= r.left[0] && x <= r.left[1]) return { index: r.index, part: 'left' };
      if (r.right && x >= r.right[0] && x <= r.right[1]) return { index: r.index, part: 'right' };
      if (r.slots) for (const s of [0, 1]) if (x >= r.slots[s][0] && x <= r.slots[s][1]) return { index: r.index, part: 'slot' + s };
      return { index: r.index, part: 'row' };
    }
    return null;
  }
}

function chevron(dir, x, y, scale, out) {
  const u = scale + 1, tip = dir < 0 ? x : x + 2 * u, back = dir < 0 ? x + 2 * u : x;
  out.push(back, y - 4 * u, tip, y - 2 * u, tip, y - 2 * u, back, y);
}
function vchevron(dir, x, y, scale, out) {
  const u = scale + 1, tip = dir < 0 ? y - 3 * u : y, back = dir < 0 ? y : y - 3 * u;
  out.push(x, back, x + 1.5 * u, tip, x + 1.5 * u, tip, x + 3 * u, back);
}

function centred(text, scale) { return Math.max(4, 320 - (text.length * (scale * 3 + 3)) / 2); }
