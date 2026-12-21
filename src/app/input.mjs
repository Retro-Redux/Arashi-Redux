// SPDX-License-Identifier: GPL-2.0-only
// Collects browser input between simulation steps. No DOM access here, so it can be tested in Node.
import { emptyInput } from '../core/game.mjs';
import { presetBindings } from './bindings.mjs';

export const WHEEL_SUBSTEPS_PER_NOTCH = 8;   // one lane per wheel notch (browser addition)

export const DEFAULT_KEYS = presetBindings().keys;
export const AUTOFIRE_MODES = ['off', 'toggle', 'always'];

// The mouse settings of the original options dialog. Its default is the "rotary controller":
// one mouse axis turns the ship around the field like an arcade spinner, so "right = clockwise"
// moves the ship leftward wherever the rim runs along the bottom of the screen (where the ship
// starts). The manual suggests the directional setting for casual players.
export const MOUSE_MODES = {
  'right-clockwise': { absMove: true, rotationType: 0 },    // original default
  'left-clockwise': { absMove: true, rotationType: 1 },
  'up-clockwise': { absMove: true, rotationType: 2 },
  'down-clockwise': { absMove: true, rotationType: 3 },
  directional: { absMove: false, rotationType: 0 },         // the ship follows the mouse along the rim
};

// Everything held or pressed between two steps, from keys, mouse, wheel and gamepad, turned into the
// game's input record. Bindings decide which key or button means what (bindings.mjs).
export class InputState {
  constructor(keys = DEFAULT_KEYS) {
    this.keys = keys;
    this.mouse = { ...presetBindings().mouse };
    // Browser additions: swap the left and right keys (and gamepad directions), and reverse the wheel.
    // In the original the "right" key always means clockwise, whatever the mouse setting.
    this.reverseKeys = false;
    this.reverseWheel = false;
    // Autofire (M4A, off by default): 'toggle' turns continuous fire on and off with a fire press
    // (key, mouse button or gamepad button alike: while it is on, the fire controls only switch it);
    // 'always' fires whenever it can. Either only does what holding fire does in the original
    // (STPlayer.c sets pendingshot every step a fire key is held, and a held mouse button shoots
    // whenever it can), so it cannot fire faster.
    this.autofire = 'off';
    this.clear();
  }

  configure({ keys, mouse, reverseKeys, reverseWheel, autofire } = {}) {
    if (keys) this.keys = keys;
    if (mouse) this.mouse = { ...mouse };
    if (reverseKeys !== undefined) this.reverseKeys = !!reverseKeys;
    if (reverseWheel !== undefined) this.reverseWheel = !!reverseWheel;
    if (autofire !== undefined) { this.autofire = AUTOFIRE_MODES.includes(autofire) ? autofire : 'off'; this.autofireOn = false; }
  }

  // Drop everything held or pending. Called on pause, focus loss and resume.
  clear() {
    this.mx = 0; this.my = 0; this.wheel = 0;
    this.held = new Set();
    this.mouseFire = new Set();                   // mouse buttons bound to fire and held down, each on its own
    this.buttonDown = false; this.zap = false;
    this.autofireOn = false;
    this.pad = { left: false, right: false, fire: false };
  }

  mouseMove(dx, dy) { this.mx += dx; this.my += dy; }
  wheelNotches(notches) { this.wheel += notches * WHEEL_SUBSTEPS_PER_NOTCH; }

  // Returns the action of the key (or null), so the page can handle pause.
  keyDown(code) {
    const k = this.keys;
    if (k.zap.includes(code) && !this.held.has(code)) this.zap = true;
    if (k.fire.includes(code) && !this.held.has(code) && this.autofire === 'toggle') this.autofireOn = !this.autofireOn;
    this.held.add(code);
    for (const a of ['right', 'left', 'fire', 'zap', 'pause']) if (k[a] && k[a].includes(code)) return a;
    return null;
  }
  keyUp(code) { this.held.delete(code); }
  // Let go of every held key (not the mouse or the pad). macOS browsers send no key-up for keys let go
  // while Cmd is down, so the page calls this when Cmd goes down.
  releaseKeys() { this.held.clear(); }

  // Returns the button's action ('fire', 'zap', 'pause' or 'none'); the page handles pause.
  // Fire buttons are tracked one by one: with fire on two buttons, letting go of one keeps firing
  // while the other is still down. The original's single button is "down" while any of them is.
  mouseDown(button) {
    const action = this.mouse[button] || 'none';
    if (action === 'fire' && !this.mouseFire.has(button)) {
      if (this.autofire === 'toggle') this.autofireOn = !this.autofireOn;
      else if (this.mouseFire.size === 0) this.buttonDown = true;
      this.mouseFire.add(button);
    }
    if (action === 'zap') this.zap = true;
    return action;
  }
  mouseUp(button) { this.mouseFire.delete(button); }
  get button() { return this.mouseFire.size > 0; }

  // Gamepad (gamepad.mjs): directions and fire held this frame; a zap press.
  setPad({ left = false, right = false, fire = false } = {}) { this.pad = { left, right, fire }; }
  padZap() { this.zap = true; }
  padFirePress() { if (this.autofire === 'toggle') this.autofireOn = !this.autofireOn; }

  // The record take() would return now, without taking anything (M7: the twin's next step and the
  // ship's mouse preview read it; only a real step takes input).
  peek() {
    const kept = [this.mx, this.my, this.wheel, this.buttonDown, this.zap];
    const r = this.take();
    [this.mx, this.my, this.wheel, this.buttonDown, this.zap] = kept;
    return r;
  }

  // The input record for one simulation step. Whole pixels and substeps go to the game; the
  // fractions stay here. Press events are delivered once.
  take() {
    const input = emptyInput(), any = (list) => list.some((code) => this.held.has(code));
    input.mx = Math.trunc(this.mx) + 0; this.mx -= input.mx;   // "+ 0" turns -0 into 0
    input.my = Math.trunc(this.my) + 0; this.my -= input.my;
    const wheel = Math.trunc(this.wheel) + 0;
    this.wheel -= wheel;
    input.wheel = this.reverseWheel ? -wheel + 0 : wheel;
    const left = any(this.keys.left) || this.pad.left, right = any(this.keys.right) || this.pad.right;
    input.left = this.reverseKeys ? right : left;
    input.right = this.reverseKeys ? left : right;
    const heldFire = any(this.keys.fire) || this.pad.fire;
    input.fire = this.autofire === 'always' ? true : this.autofire === 'toggle' ? this.autofireOn : heldFire;
    // With toggle autofire the mouse fire buttons only switch it (as the keys and the pad do), so the
    // button the original reads stays up; otherwise it is down while any fire button is held.
    input.button = this.autofire === 'toggle' ? false : this.button;
    input.buttonDown = this.autofire === 'toggle' ? false : this.buttonDown; this.buttonDown = false;
    input.zap = this.zap; this.zap = false;
    return input;
  }
}

// Turns wall-clock time into whole simulation steps. Time spent paused is never simulated,
// and a long stall is not replayed as a burst.
export class StepClock {
  constructor(stepMs, maxBacklogSteps = 4) {
    this.stepMs = stepMs;
    this.maxBacklogSteps = maxBacklogSteps;
    this.reset();
  }
  reset() { this.last = null; this.acc = 0; }
  advance(nowMs) {
    if (this.last === null) { this.last = nowMs; return 0; }
    this.acc += nowMs - this.last;
    this.last = nowMs;
    let steps = Math.floor(this.acc / this.stepMs);
    this.acc -= steps * this.stepMs;
    if (steps > this.maxBacklogSteps) steps = this.maxBacklogSteps;   // discard the rest
    return steps;
  }
}

// Compact input log for replays: one array per step.
export function packInput(i) {
  return [i.mx, i.my, i.wheel, (i.left ? 1 : 0) | (i.right ? 2 : 0) | (i.fire ? 4 : 0) | (i.button ? 8 : 0) | (i.buttonDown ? 16 : 0) | (i.zap ? 32 : 0)];
}
export function unpackInput(p) {
  const b = p[3];
  return { mx: p[0], my: p[1], wheel: p[2], left: !!(b & 1), right: !!(b & 2), fire: !!(b & 4), button: !!(b & 8), buttonDown: !!(b & 16), zap: !!(b & 32) };
}
