// SPDX-License-Identifier: GPL-2.0-only
// Where a key press or a gamepad press goes (M4A reliability pass). Pure: the page asks, these answer,
// so the order of the rules can be tested without a browser. Nothing here touches the game rules; it
// only decides which of the existing shell actions a press triggers.

// Keyboard, in this order:
//   1. Ctrl, Alt / Option or Cmd held: the browser's shortcut, always (zoom, new tab, select all...).
//      Not the game, not the volume keys, not pause, not the menus, and not the key-change prompt.
//   2. The key-change prompt takes the key.
//   3. Escape while an automatic resume is counting down: stay paused.
//   4. - and + (the original volume keys), unless typing into a number field.
//   5. Escape, or the pause action, pauses a screen that is running (on the name entry only Escape:
//      every letter types there, Highscores.c GetInitials).
//   6. Nothing else while the options panel or a pause is up.
//   7. The renderer toggle key (M6B, R by default) on a running title, level select or game, never on
//      the name entry (every letter types there). Not a game input: it never reaches the run.
//   8. The game: bound keys; the screens around it: name entry, Q / Return back, the level select's
//      scroll, any other key starts.
// ev: { code, key, ctrl, alt, meta, repeat, inField }. ctx: { capturing, resumePending, screen
// ('none' | 'title' | 'select' | 'game' | 'gameover'), active (a screen running, no panel up),
// bound (the key's action or null), reverseKeys }.
// Returns { route, prevent, ... }: route is one of browser, capture, stay-paused, volume, pause,
// ignore, toggle-renderer, game, type, quit, scroll (with dir), start.
const VOLUME_STEP = { '-': -1, '_': -1, '=': 1, '+': 1 };   // GameEvent.c: SKVolume(volume -/+ 1)
// M6B (PMO review): keys that always work a menu, whatever is bound to them, so a custom binding can
// never make a menu unusable. Bindings may take the secondary menu keys (W A S D, Space) instead.
export const MENU_PRIMARY_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'NumpadEnter', 'Escape'];
const MENU_PRIMARY = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'choose', NumpadEnter: 'choose' };
const MENU_SECONDARY = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', Space: 'choose' };

export function keyRoute(ev, ctx) {
  if (ev.ctrl || ev.alt || ev.meta) return { route: 'browser', prevent: false };
  if (ctx.capturing) return { route: 'capture', prevent: true };
  if (ctx.resumePending && ev.code === 'Escape') return ev.repeat ? { route: 'ignore', prevent: true } : { route: 'stay-paused', prevent: true };
  if (Object.hasOwn(VOLUME_STEP, ev.key) && !ev.inField) return { route: 'volume', dir: VOLUME_STEP[ev.key], prevent: true };
  const typing = ctx.screen === 'gameover' && ctx.active;
  // Off the game, the arrows and Enter keep working the screen even if Pause or the renderer toggle is
  // bound to one of them (Escape always pauses, below). In play every bound key does its action.
  if ((ctx.bound === 'pause' || ctx.bound === 'toggleRenderer') && ctx.screen !== 'game' && MENU_PRIMARY_KEYS.includes(ev.code)) ctx = { ...ctx, bound: null };
  // A held Escape or pause key acts once: each pause needs a fresh press (M6B, PMO review).
  if (ev.code === 'Escape' || (ctx.bound === 'pause' && !typing)) return !ctx.active ? { route: 'ignore', prevent: false } : ev.repeat ? { route: 'ignore', prevent: true } : { route: 'pause', prevent: true };
  if (!ctx.active) return { route: 'ignore', prevent: false };
  if (ctx.bound === 'toggleRenderer' && !typing) return ev.repeat ? { route: 'ignore', prevent: true } : { route: 'toggle-renderer', prevent: true };
  if (ctx.screen === 'game') return { route: 'game', prevent: !!ctx.bound };
  if (ctx.screen === 'gameover') return { route: 'type', prevent: true };
  if (ev.code === 'KeyQ' || ev.code === 'Enter' || ev.code === 'NumpadEnter') return { route: 'quit', prevent: true };
  if (ctx.screen === 'select') {
    const dir = selectScroll(ctx.bound, ev.code, ctx.reverseKeys);
    if (dir) return { route: 'scroll', dir, prevent: true };
  }
  return ev.repeat ? { route: 'ignore', prevent: true } : { route: 'start', prevent: true };
}

// The level select moves one level per press (browser addition). A key bound to turning moves the way
// it is bound; the arrow keys move only when they are not bound to something else.
export function selectScroll(bound, code, reverseKeys = false) {
  let dir = 0;
  if (bound === 'right') dir = 1;
  else if (bound === 'left') dir = -1;
  else if (!bound && code === 'ArrowRight') dir = 1;
  else if (!bound && code === 'ArrowLeft') dir = -1;
  return reverseKeys ? -dir : dir;
}

// Gamepad presses (edges from GamepadInput.read) by screen. ctx: { screen, paused, panel (the options
// panel or a pause is up), focused (the page has focus and is visible), reverseKeys }.
// Returns a list of shell actions: resume-or-start (the panel's main button), pause, start, quit,
// scroll (with dir), ring (with dx: the name-entry letter ring, as the mouse turns it), click, key.
//   Start (the pause button) pauses the title, the level select and the game, resumes from a pause
//   and starts from the options panel; on the name entry it finishes the entry instead (Return).
//   A accepts (as a click), B goes back (or deletes a letter), the D-pad or stick moves.
//   Nothing happens while the page is not focused.
export function padRoute(p, ctx) {
  if (!ctx.focused) return [];
  if (ctx.panel) return p.pause && (ctx.paused || ctx.screen === 'none') ? [{ action: 'resume-or-start' }] : [];
  if (ctx.screen === 'none' || ctx.paused) return [];
  const out = [], sign = ctx.reverseKeys ? -1 : 1;
  if (ctx.screen === 'gameover') {
    if (p.left) out.push({ action: 'ring', dx: 20 });
    if (p.right) out.push({ action: 'ring', dx: -20 });
    if (p.accept || p.fire) out.push({ action: 'click' });
    if (p.back) out.push({ action: 'key', key: 'Backspace' });
    if (p.pause) out.push({ action: 'key', key: 'Enter' });
    return out;
  }
  if (p.pause) return [{ action: 'pause' }];
  if (ctx.screen === 'game') return [];          // the game reads held controls itself
  if (ctx.screen === 'select') {
    if (p.right) out.push({ action: 'scroll', dir: sign });
    if (p.left) out.push({ action: 'scroll', dir: -sign });
  }
  if (p.accept || p.fire) out.push({ action: 'start' });
  if (p.back) out.push({ action: 'quit' });
  return out;
}

// The vector menus (main menu, pause menu, high scores): what a key does. ev as for keyRoute; bound: the
// key's action. Returns { action, prevent } with action one of browser, ignore, stay (cancel an automatic
// resume), back, up, down, left, right, choose, toggle, volume (with dir), other.
//   Browser shortcuts first. Escape: back (or stay paused while an automatic resume counts down); the
//   arrows, Enter and Escape always work the menu; a key bound to pause or to the renderer toggle does
//   that unless it is one of them, so such a binding may take W A S D or Space but never the menu.
//   Escape, pause, toggle and choose need a fresh press; the arrows (and W A S D) repeat.
export function menuKeyAction(ev, bound, { resumePending = false } = {}) {
  if (ev.ctrl || ev.alt || ev.meta) return { action: 'browser', prevent: false };
  const fresh = (action) => (ev.repeat ? { action: 'ignore', prevent: true } : { action, prevent: true });
  if (ev.code === 'Escape') return fresh(resumePending ? 'stay' : 'back');
  if (Object.hasOwn(MENU_PRIMARY, ev.code)) { const a = MENU_PRIMARY[ev.code]; return a === 'choose' ? fresh(a) : { action: a, prevent: true }; }
  if (bound === 'pause') return fresh('back');
  if (bound === 'toggleRenderer') return fresh('toggle');
  if (Object.hasOwn(MENU_SECONDARY, ev.code)) { const a = MENU_SECONDARY[ev.code]; return a === 'choose' ? fresh(a) : { action: a, prevent: true }; }
  if (Object.hasOwn(VOLUME_STEP, ev.key)) return { action: 'volume', dir: VOLUME_STEP[ev.key], prevent: true };
  return { action: 'other', prevent: false };
}
