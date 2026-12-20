// SPDX-License-Identifier: GPL-2.0-only
// Control bindings (M4A): which keys, mouse buttons and gamepad buttons do what. Pure data and
// functions, no DOM. Keys are KeyboardEvent.code values (the physical key, whatever the layout).
//
// Actions: right (clockwise, as the original's "right" key), left (counter-clockwise), fire, zap,
// pause. The original keyboard (KEYS 128 of the shipped game, PlayKeyCodes right, left, fire, zap):
// Mac key codes 6, 56, 43, 49 = Z, Shift, comma, Space. Escape always pauses (it also releases the
// mouse in browsers), Tab moves between controls, and - / + are the original volume keys, so none of
// them can be bound. Ctrl, Alt / Option and Cmd are left to the browser's shortcuts (M4A reliability
// pass): a key pressed with one of them never reaches the game, so they cannot be bound either. Shift
// can (the original keyboard turns counter-clockwise with it).
//
// toggleRenderer (M6B) is a shell action, not a game control: it switches the picture between Classic
// and the chosen Redux appearance and never reaches the game's input, so it cannot change a run. It has
// no mouse or gamepad button.

export const ACTIONS = ['right', 'left', 'fire', 'zap', 'pause', 'toggleRenderer'];
export const ACTION_LABELS = { right: 'Turn clockwise ("right")', left: 'Turn counter-clockwise ("left")', fire: 'Fire', zap: 'Superzapper', pause: 'Pause', toggleRenderer: 'Toggle Classic / Redux' };
export const SLOTS = 2;                                      // keys per action
export const MOUSE_ACTIONS = ['fire', 'zap', 'pause', 'none'];
export const PAD_ACTIONS = ['fire', 'zap', 'pause'];

export const RESERVED_KEYS = ['Escape', 'Tab', 'Minus', 'Equal', 'NumpadSubtract', 'NumpadAdd', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight', 'ContextMenu',
  'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'AltGraph', 'Fn', 'FnLock',
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'CapsLock', 'NumLock', 'ScrollLock', 'PrintScreen'];

export const PRESETS = {
  // The browser defaults since M1 (README "proposed initial controls").
  modern: {
    keys: { right: ['ArrowRight', 'KeyD'], left: ['ArrowLeft', 'KeyA'], fire: ['Space'], zap: ['KeyE'], pause: ['KeyP'], toggleRenderer: ['KeyR'] },
    mouse: { 0: 'fire', 1: 'pause', 2: 'zap' },
  },
  // The shipped game's keys (KEYS 128). The original had no mouse zap; the right button is kept as
  // zap here only because browsers have one; the original pause key was P.
  original: {
    keys: { right: ['KeyZ'], left: ['ShiftLeft', 'ShiftRight'], fire: ['Comma'], zap: ['Space'], pause: ['KeyP'], toggleRenderer: ['KeyR'] },
    mouse: { 0: 'fire', 1: 'pause', 2: 'zap' },
  },
};
export const DEFAULT_PRESET = 'modern';

// Standard-mapping gamepad buttons (https://w3c.github.io/gamepad/#remapping): 0 A/Cross,
// 1 B/Circle, 2 X/Square, 3 Y/Triangle, 9 Start/Options, 14 D-pad left, 15 D-pad right.
export const PAD_BUTTON_NAMES = { 0: 'A / Cross', 1: 'B / Circle', 2: 'X / Square', 3: 'Y / Triangle', 4: 'LB / L1', 5: 'RB / R1', 6: 'LT / L2', 7: 'RT / R2', 8: 'Back / Share', 9: 'Start / Options' };
export const DEFAULT_PAD = { enabled: true, deadZone: 0.3, buttons: { fire: 0, zap: 2, pause: 9 } };

export function presetBindings(name = DEFAULT_PRESET) {
  const p = PRESETS[name] || PRESETS[DEFAULT_PRESET];
  return { keys: Object.fromEntries(ACTIONS.map((a) => [a, [...p.keys[a]]])), mouse: { ...p.mouse } };
}

// Which action a key is bound to, or null.
export function actionForKey(keys, code) {
  for (const a of ACTIONS) if (keys[a].includes(code)) return a;
  return null;
}

// Bind a key to an action (in slot 0 or 1). A key can do only one thing: if it was bound elsewhere it
// is taken away from there, and the result says so. Reserved keys are refused.
// Returns { keys, refused?, moved?: { from } }.
export function assignKey(keys, action, code, slot = 0) {
  if (!ACTIONS.includes(action)) return { keys, refused: 'unknown action' };
  if (RESERVED_KEYS.includes(code)) return { keys, refused: `${keyLabel(code)} is reserved` };
  const next = Object.fromEntries(ACTIONS.map((a) => [a, [...keys[a]]]));
  const from = actionForKey(next, code);
  if (from) next[from] = next[from].filter((c) => c !== code);
  const list = next[action].filter((c) => c !== code);
  list.splice(Math.min(slot, list.length), 0, code);
  next[action] = list.slice(0, SLOTS);
  return { keys: next, moved: from && from !== action ? { from } : undefined };
}

export function clearKey(keys, action, slot) {
  const next = Object.fromEntries(ACTIONS.map((a) => [a, [...keys[a]]]));
  next[action].splice(slot, 1);
  return next;
}

// Actions left without any way to perform them (no key, and no mouse or pad button): reported so the
// settings can warn. Pause always has Escape, so it is never stranded; the renderer toggle is optional
// (the Display settings choose the look too).
export function unboundActions(keys, mouse, pad = null) {
  return ACTIONS.filter((a) => a !== 'pause' && a !== 'toggleRenderer' && !keys[a].length && !Object.values(mouse).includes(a) && !(pad && pad.enabled && (a === 'left' || a === 'right' || pad.buttons[a] !== undefined)));
}

export function validKeys(keys) {
  if (!keys || typeof keys !== 'object') return false;
  const seen = new Set();
  for (const a of ACTIONS) {
    const list = keys[a];
    if (!Array.isArray(list) || list.length > SLOTS) return false;
    for (const c of list) {
      if (typeof c !== 'string' || !/^[A-Za-z0-9]{1,24}$/.test(c) || RESERVED_KEYS.includes(c) || seen.has(c)) return false;
      seen.add(c);
    }
  }
  return true;
}

export function validMouse(mouse) {
  return !!mouse && typeof mouse === 'object' && [0, 1, 2].every((b) => MOUSE_ACTIONS.includes(mouse[b]));
}

export function validPad(pad) {
  return !!pad && typeof pad.enabled === 'boolean' && typeof pad.deadZone === 'number' && pad.deadZone >= 0.05 && pad.deadZone <= 0.9 &&
    !!pad.buttons && PAD_ACTIONS.every((a) => Number.isInteger(pad.buttons[a]) && pad.buttons[a] >= 0 && pad.buttons[a] <= 13) &&
    new Set(PAD_ACTIONS.map((a) => pad.buttons[a])).size === PAD_ACTIONS.length;
}

// A readable name for a key code.
export function keyLabel(code) {
  if (!code) return '—';
  const names = { Space: 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt / Option', AltRight: 'Right Alt / Option', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`', Enter: 'Return', Backspace: 'Backspace' };
  if (names[code]) return names[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return 'Keypad ' + code.slice(6);
  return code;
}
