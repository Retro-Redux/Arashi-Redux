// SPDX-License-Identifier: GPL-2.0-only
// Suspended-run slot operations (M4B, after the PMO review of 923d994). Every change to a slot
// (suspend, resume, discard) runs under one lock and acts only on the exact record the player was
// shown: if the slot holds anything else by the time the lock is held, nothing is done and the caller
// is told. Results say what is actually known (storage.mjs commit states), so the page never claims
// more than it can confirm and never leaves two playable copies of one run.
//
// The lock: a queue inside the page, and a Web Lock (navigator.locks) across tabs and windows of the
// same browser profile where the browser has one. Without Web Locks, the expected-text checks still
// stop most races, but a change made by another tab between this tab's check and its write is not
// excluded (docs/M4B_SUSPEND_RESUME.md).
import { checkRecord, rebuilder } from '../shell/suspend.mjs';

export const SUSPEND_LOCK_NAME = 'arashi-redux.suspend';
const REBUILD_SLICE = 4000;                        // steps rebuilt between two paints

export function slotLock(nav) {
  const locks = nav && nav.locks && typeof nav.locks.request === 'function' ? nav.locks : null;
  let queue = Promise.resolve();
  const lock = (fn) => {
    const run = async () => {
      if (locks) {
        let ran = false;
        try { return await locks.request(SUSPEND_LOCK_NAME, () => { ran = true; return fn(); }); } catch (e) { if (ran) throw e; }
      }
      return fn();
    };
    const p = queue.then(run, run);
    queue = p.then(() => {}, () => {});
    return p;
  };
  lock.shared = !!locks;
  return lock;
}

const noTick = () => Promise.resolve();

// Rebuild a checked record in slices; true if it matches its check values.
async function rebuildChecked(data, record, steps, tick, progress, watch = null) {
  const rb = rebuilder(data, record, steps, watch || {});
  while (!rb.step(REBUILD_SLICE)) { if (progress) progress(rb.position / steps.length); await tick(); }
  return rb.verify() ? rb.game : null;
}

// Store record in the slot of mode, if the slot still holds expectText (null: empty). The record is
// first rebuilt from its own JSON and must match. Returns { state }: changed, unavailable, unverified
// (with problem), or a commit state: stored, refused, rolled-back, uncertain.
export function suspendToSlot({ storage, lock, data, dataHash, mode, record, expectText, tick = noTick, progress = null }) {
  return lock(async () => {
    const cur = storage.loadSuspended(mode);
    if (cur.unavailable) return { state: 'unavailable' };
    if (cur.text !== expectText) return { state: 'changed' };
    const copy = JSON.parse(JSON.stringify(record)), chk = checkRecord(copy, mode, dataHash);
    if (!chk.record) return { state: 'unverified', problem: chk.problem };
    if (!(await rebuildChecked(data, copy, chk.steps, tick, progress))) return { state: 'unverified', problem: 'it would not resume exactly' };
    // Nothing else may have changed the slot while this tab held the lock, but check again for a
    // browser without Web Locks.
    if (storage.loadSuspended(mode).text !== expectText) return { state: 'changed' };
    return storage.saveSuspended(mode, record, expectText);
  });
}

// Take the run shown as presentedText out of the slot of mode, rebuilt. Returns { state: 'resumed',
// record, steps, game } or { state, problem? }: none (empty now), changed (not what was shown),
// unavailable, invalid, mismatch (did not rebuild exactly), kept (could not be taken out; still
// stored), uncertain (whether it was taken out is unknown). Only 'resumed' may be played.
// watch: optional { watch, watchSteps } for the rebuild (suspend.mjs rebuilder).
export function resumeFromSlot({ storage, lock, data, dataHash, mode, presentedText, tick = noTick, progress = null, watch = null }) {
  return lock(async () => {
    const got = storage.loadSuspended(mode);
    if (got.unavailable) return { state: 'unavailable' };
    if (got.text === null) return { state: 'none' };
    if (got.text !== presentedText) return { state: 'changed' };
    if (got.unreadable) return { state: 'invalid', problem: 'The suspended run is unreadable.' };
    const chk = checkRecord(got.value, mode, dataHash);
    if (!chk.record) return { state: 'invalid', problem: chk.problem };
    const game = await rebuildChecked(data, chk.record, chk.steps, tick, progress, watch);
    if (!game) return { state: 'mismatch' };
    const rm = storage.removeSuspended(mode, got.text);
    if (rm.state === 'removed') return { state: 'resumed', record: chk.record, steps: chk.steps, game };
    // Not confirmed gone: put it back if possible, and do not play it either way.
    if (rm.state === 'uncertain') return storage.restoreSuspended(mode, got.text) ? { state: 'kept' } : { state: 'uncertain' };
    return { state: rm.state === 'changed' ? 'changed' : rm.state };
  });
}

// Remove the run shown as presentedText. Returns { state }: removed, none (already gone), changed,
// kept, unavailable, uncertain.
export function discardFromSlot({ storage, lock, mode, presentedText }) {
  return lock(async () => {
    const rm = storage.removeSuspended(mode, presentedText);
    if (rm.state === 'changed') return { state: storage.loadSuspended(mode).text === null ? 'none' : 'changed' };
    return rm;
  });
}
