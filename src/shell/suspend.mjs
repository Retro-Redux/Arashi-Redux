// SPDX-License-Identifier: GPL-2.0-only
// Suspended runs (M4B): a whole game in progress, kept so it can be continued later exactly where it
// was left. Pure: building, checking and rebuilding the record; storage is src/app/storage.mjs and the
// page flow src/app/main.mjs. Separate from the original Save Game (loadsave.c), which is unchanged:
// that keeps only the level, score, ships and superzappers to start a new game from, in
// arashi-redux.records.v1; this keeps the run itself, in arashi-redux.suspend.v1.<mode>.
//
// How: deterministic reconstruction, not a copy of the game's memory. A game is fully decided by how
// it started (seed, level, saved game, mode, options, the score table it was given) and by the input
// of every step since (the replay log the page already keeps), so the record holds those and the
// game is rebuilt by stepping a new one through the same inputs. Nothing else is involved: the game
// reads no clock, no settings and no storage while it steps, and sounds and drawing only listen.
// To be sure, the record also holds a check value (fingerprint, below) of the full game state (Game.snapshot and the display
// list) at the moment it was suspended; a rebuilt game must match it, or it is refused and the record
// kept. The hash is checked twice: before the record is written (so nothing that cannot be resumed
// is ever stored) and when it is resumed (so a record from a build with different rules, or a damaged
// one, is never resumed into a different game).
//
// Every pause is between two steps, so any pause is a safe boundary. Only a game that has ended or is
// ending (the last ship lost, flying out) cannot be suspended, nor a review start or a demo.
import { Game } from '../core/game.mjs';
import { unpackInput } from '../app/input.mjs';
import { validTable, validSaved } from './records.mjs';

export const SUSPEND_FORMAT = 2;              // 2: FNV-1a 64 check values and a record checksum (format 1 was the first review build)
export const SUSPEND_MODES = ['arcade', 'practice'];
const SENSITIVITIES = [2, 3, 4, 7];
const isWholeIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// The check value: 64-bit FNV-1a (offset basis 0xcbf29ce484222325, prime 0x100000001b3) over the
// UTF-8 bytes of the text, as 16 lowercase hex digits. Not for security: it only notices a different
// state, damaged data or another build. Each byte step (xor, then multiply by an odd prime modulo
// 2^64) is one-to-one, so two texts that differ early and share a long identical tail still differ at
// the end. Computed in four 16-bit limbs so it is exact in JavaScript numbers.
const UTF8 = new TextEncoder();
export function fingerprint(text) {
  const bytes = UTF8.encode(text);
  let h0 = 0x2325, h1 = 0x8422, h2 = 0x9ce4, h3 = 0xcbf2;
  for (let i = 0; i < bytes.length; i++) {
    h0 ^= bytes[i];
    // h * (2^40 + 0x1b3) mod 2^64
    let t0 = h0 * 0x1b3, t1 = h1 * 0x1b3, t2 = h2 * 0x1b3 + h0 * 0x100, t3 = h3 * 0x1b3 + h1 * 0x100;
    t1 += t0 >>> 16; t2 += t1 >>> 16; t3 += t2 >>> 16;
    h0 = t0 & 0xffff; h1 = t1 & 0xffff; h2 = t2 & 0xffff; h3 = t3 & 0xffff;
  }
  return [h3, h2, h1, h0].map((x) => x.toString(16).padStart(4, '0')).join('');
}

export function stateHash(game) { return fingerprint(JSON.stringify(game.snapshot()) + '|' + JSON.stringify(game.dl)); }

// Input log, run-length coded: [count, mx, my, wheel, bits] for each run of identical steps
// (packInput's form). Key and pad play repeats a lot; mouse play less.
export function encodeSteps(steps) {
  const out = [];
  for (const s of steps) {
    const last = out[out.length - 1];
    if (last && last[1] === s[0] && last[2] === s[1] && last[3] === s[2] && last[4] === s[3]) last[0]++;
    else out.push([1, s[0], s[1], s[2], s[3]]);
  }
  return out;
}
export function decodeSteps(runs, max = 5e6) {
  if (!Array.isArray(runs)) return null;
  const out = [];
  for (const r of runs) {
    if (!Array.isArray(r) || r.length !== 5 || !isWholeIn(r[0], 1, max) || !isWholeIn(r[1], -1e6, 1e6) || !isWholeIn(r[2], -1e6, 1e6) || !isWholeIn(r[3], -1e6, 1e6) || !isWholeIn(r[4], 0, 63)) return null;
    if (out.length + r[0] > max) return null;
    for (let i = 0; i < r[0]; i++) out.push([r[1], r[2], r[3], r[4]]);
  }
  return out;
}

// Why this run cannot be suspended now, or null. game: the Game; run, replay: the page's records of it.
export function suspendBlock({ game, run, replay, review, persistent = true }) {
  if (review) return 'Review starts are never recorded, so they cannot be suspended.';
  if (!game || game.playback) return 'Only a game in progress can be suspended.';
  if (game.phase === 'over') return 'This game has ended.';
  if (game.phase === 'flyout') return 'This game is ending (the last ship is lost).';
  if (!run || run.ended || !replay || replay.steps.length !== run.steps) return 'This run has no complete record, so it cannot be suspended.';
  if (!persistent) return 'This browser is not keeping data for this page, so a suspended run would be lost.';
  return null;
}

// The record. id: the run's identity; now: an ISO time; dataHash: fingerprint of the game data.
export function makeRecord({ id, game, run, replay, dataHash, now }) {
  return sealRecord({
    format: SUSPEND_FORMAT,
    mode: run.restart ? 'practice' : 'arcade',
    id,
    suspended: now,
    dataHash,
    start: { seed: replay.seed, startLevel: replay.startLevel, saved: replay.saved ? { ...replay.saved } : null, restart: replay.restart, options: { ...replay.options }, scoreTable: replay.scoreTable.map((e) => ({ ...e })) },
    optionChanges: replay.optionChanges.map((c) => ({ step: c.step, options: { ...c.options } })),
    stepCount: replay.steps.length,
    steps: encodeSteps(replay.steps),
    run: { startLevel: run.startLevel, level: run.level, saved: !!run.saved, assisted: !!run.assisted },
    assists: { ...(replay.assists || {}) },
    summary: { level: game.level.lvNumber, score: game.hero.score, lives: game.hero.lives, phase: game.phase },
    check: stateHash(game),
  });
}

// The record checksum: fingerprint of the record's JSON without its "sum" field, which is written
// last. It notices accidental damage to any field, the bookkeeping (start level, saved and assisted
// flags, phase, summary) included, before anything else is trusted. Not a security measure.
export function sealRecord(record) {
  const { sum, ...rest } = record;
  return { ...rest, sum: fingerprint(JSON.stringify(rest)) };
}
const sealed = (raw) => { const { sum, ...rest } = raw; return typeof sum === 'string' && sum === fingerprint(JSON.stringify(rest)); };
const PHASES = ['intro', 'play', 'spikemsg', 'fly', 'flywait'];
const AUTOFIRE = ['off', 'toggle', 'always'];

function validOptions(o, full) {
  return !!o && typeof o === 'object' && typeof o.absMove === 'boolean' && isWholeIn(o.rotationType, 0, 3) && SENSITIVITIES.includes(o.sensitivity)
    && (!full || typeof o.showFuseScores === 'boolean');
}

// Checks a stored record for the slot of mode. Returns { record, steps } (the decoded input log) or
// { problem } with a sentence for the page. Never throws; never changes anything.
export function checkRecord(raw, mode, dataHash) {
  if (raw === null || raw === undefined) return { problem: 'none' };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'The suspended run is unreadable.' };
  if (raw.format !== SUSPEND_FORMAT) return { problem: `The suspended run was made by another version of Arashi Redux (format ${JSON.stringify(raw.format)}), so it cannot be resumed here.` };
  if (raw.mode !== mode || !SUSPEND_MODES.includes(mode)) return { problem: 'The suspended run is filed under the wrong mode.' };
  if (!sealed(raw)) return { problem: 'The suspended run is damaged (its checksum does not match).' };
  const s = raw.start, restart = mode === 'practice' ? 1 : 0;
  if (!s || typeof s !== 'object' || !isWholeIn(s.seed, -2147483648, 4294967295) || !isWholeIn(s.startLevel, 1, 32000) || s.restart !== restart
    || !(s.saved === null || validSaved(s.saved, restart)) || !validOptions(s.options, true) || !validTable(s.scoreTable)) {
    return { problem: s && s.restart !== undefined && s.restart !== restart ? 'The suspended run does not match its mode.' : 'The suspended run is damaged (its start is invalid).' };
  }
  if (typeof raw.id !== 'string' || !/^[a-z0-9-]{4,40}$/.test(raw.id)) return { problem: 'The suspended run is damaged (no identity).' };
  if (!isWholeIn(raw.stepCount, 0, 5e6)) return { problem: 'The suspended run is damaged (step count).' };
  const steps = decodeSteps(raw.steps, raw.stepCount);
  if (!steps || steps.length !== raw.stepCount) return { problem: 'The suspended run is damaged (its input log is incomplete).' };
  if (!Array.isArray(raw.optionChanges) || !raw.optionChanges.every((c, i, a) => c && isWholeIn(c.step, 0, raw.stepCount) && (i === 0 || c.step >= a[i - 1].step) && validOptions(c.options, false))) {
    return { problem: 'The suspended run is damaged (option changes).' };
  }
  const r = raw.run;
  // The run's bookkeeping must agree with how it started (main.mjs toGame) and with its assists.
  if (!r || !isWholeIn(r.startLevel, 1, 32000) || !isWholeIn(r.level, 1, 32000) || typeof r.saved !== 'boolean' || typeof r.assisted !== 'boolean'
    || r.level !== s.startLevel || r.saved !== (s.saved !== null) || r.startLevel !== (s.saved ? s.saved.lvnum : s.startLevel)
    || !raw.assists || !AUTOFIRE.includes(raw.assists.autofire) || r.assisted !== (raw.assists.autofire !== 'off')) return { problem: 'The suspended run is damaged (run details).' };
  const m = raw.summary;
  if (!m || !isWholeIn(m.level, 1, 32000) || !isWholeIn(m.score, 0, 2147483647) || !isWholeIn(m.lives, 0, 99) || !PHASES.includes(m.phase)) return { problem: 'The suspended run is damaged (summary).' };
  if (typeof raw.check !== 'string' || !/^[0-9a-f]{16}$/.test(raw.check)) return { problem: 'The suspended run is damaged (no state check).' };
  if (raw.dataHash !== dataHash) return { problem: 'The suspended run was made with different game data (another build), so it cannot be resumed exactly.' };
  return { record: raw, steps };
}

// Rebuild: a new game from the record's start, stepped through its inputs, in slices so a page can
// show progress. Returns an object with step(n) (advance up to n steps; returns true when done),
// done, game, and verify() (the state hash matches the record's).
// watch (M6B, optional): watch(game, stepIt) is called for each of the last watchSteps steps instead of
// stepping directly; it must call stepIt() exactly once. The display uses it to see the last moments of
// a resumed run, as it would have in play. It cannot change the game: verify() still decides.
export function rebuilder(data, record, steps, { watch = null, watchSteps = 0 } = {}) {
  const s = record.start;
  const game = new Game(data, { seed: s.seed, startLevel: s.startLevel, options: { ...s.options }, restart: s.restart, scoreTable: s.scoreTable, savedGame: s.saved ? { ...s.saved } : null });
  const changes = record.optionChanges;
  let i = 0, c = 0;
  const applyChanges = () => { while (c < changes.length && changes[c].step === i) Object.assign(game.options, changes[c++].options); };
  return {
    game,
    get done() { return i >= steps.length; },
    get position() { return i; },
    step(n = Infinity) {
      const end = Math.min(steps.length, i + n);
      for (; i < end; i++) {
        applyChanges();
        if (game.phase === 'over') return true;           // cannot happen for a sound record; verify() fails
        const input = unpackInput(steps[i]);
        if (watch && i >= steps.length - watchSteps) watch(game, () => game.step(input));
        else game.step(input);
      }
      if (i >= steps.length) applyChanges();
      return i >= steps.length;
    },
    // The state hash, and the summary shown to the player, must both match the rebuilt game.
    verify() {
      const m = record.summary;
      return i >= steps.length && game.phase !== 'over' && stateHash(game) === record.check
        && m.level === game.level.lvNumber && m.score === game.hero.score && m.lives === game.hero.lives && m.phase === game.phase;
    },
  };
}

// One-shot rebuild (tests, small records).
export function rebuild(data, record, steps) {
  const r = rebuilder(data, record, steps);
  r.step();
  return { game: r.game, ok: r.verify() };
}

// A line for the page: "Arcade, level 7, score 12340, 3 ships, suspended 2026-12-15 14:02".
export function describeRecord(record) {
  const m = record.summary, when = typeof record.suspended === 'string' ? record.suspended.replace('T', ' ').slice(0, 16) : '';
  return `${record.mode === 'practice' ? 'Practice' : 'Arcade'}, level ${m.level}, score ${m.score}, ships ${m.lives}${when ? ', suspended ' + when : ''}`;
}
