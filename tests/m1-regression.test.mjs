import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Game } from '../src/core/game.mjs';
import { unpackInput } from '../src/app/input.mjs';
import { data } from './helpers.mjs';
import { m1View, digest } from './m1-view.mjs';

// Recorded from the M1 slice (commit 8be016b) by tests/fixtures/make-m1-fixture.mjs.
const fixture = JSON.parse(readFileSync(new URL('./fixtures/m1-levels-1-2.json', import.meta.url), 'utf8'));

// M1 had no Spiker code at all. Two things that code does are felt even on levels without
// Spikers or spikes:
//  1. it rolls one random number per idle lane per step (changes when enemies arrive);
//  2. in the last steps of the ride its shot test discards shots left behind the far end
//     (they are no longer drawn or moved, and the next level clears them anyway).
// With those two taken out again, the current code must reproduce the M1 recordings exactly.
// The starfield between levels (added after M2B) changes the number of steps before play, so it
// is set aside too.
class WithoutSpikerCode extends Game {
  spikerDice() { return 65535; }
  flySpikes() {}
  starfieldPlan() { return []; }
}

function replay(GameClass, run) {
  const game = new GameClass(data, { seed: run.seed }), digests = [];
  let chain = '', beforeLast = '', steps = 0;
  for (const packed of run.inputs) {
    game.step(unpackInput(packed));
    beforeLast = chain;
    chain = digest(m1View(game), chain);
    if (++steps % 25 === 0) digests.push(chain);
  }
  return { game, chain, beforeLast, digests };
}

test('levels 1 and 2 replay exactly as recorded from M1 once the Spiker code is set aside', () => {
  assert.equal(fixture.runs.length, 4);
  for (const run of fixture.runs) {
    const r = replay(WithoutSpikerCode, run);
    // Three recordings stop on the step that loads level 3, whose roster now includes a Tanker;
    // every step before that one must match. The fourth ends on level 2 and must match to the end.
    const stepsCompared = run.endLevel === 3 ? run.digests.slice(0, Math.floor((run.steps - 1) / 25)) : run.digests;
    const firstDifference = stepsCompared.findIndex((d, i) => d !== r.digests[i]);
    assert.equal(firstDifference, -1, `seed ${run.seed}: first difference near step ${(firstDifference + 1) * 25}`);
    assert.equal(r.beforeLast, run.beforeLast, 'seed ' + run.seed + ': all steps before the last');
    if (run.endLevel !== 3) assert.equal(r.chain, run.final, 'seed ' + run.seed);
    assert.deepEqual([r.game.level.lvNumber, r.game.phase, r.game.hero.score, r.game.hero.lives], [run.endLevel, run.endPhase, run.endScore, run.endLives]);
  }
});

test('with the original Spiker dice the same seed gives a different, but rule-identical, game', () => {
  // The original rolls one random number per idle lane per step for Spikers on every level, so
  // enemies arrive at other moments than in M1. This is the intended change; rules are the same.
  const run = fixture.runs[0], r = replay(Game, run);
  assert.notEqual(r.chain, run.final);
  // The discarded ride shots alone change nothing that is drawn or scored.
  class OnlyDiceRemoved extends Game { spikerDice() { return 65535; } starfieldPlan() { return []; } }
  for (const other of fixture.runs) {
    const x = replay(OnlyDiceRemoved, other);
    assert.deepEqual([x.game.level.lvNumber, x.game.phase, x.game.hero.score, x.game.hero.lives], [other.endLevel, other.endPhase, other.endScore, other.endLives], 'seed ' + other.seed);
  }
  const g = new Game(data, { seed: run.seed });
  while (g.phase !== 'play') g.step();
  assert.deepEqual([g.level.flCount, g.level.totalCount, g.level.flProb, g.level.flSpeed, g.level.endTimer], [4, 4, 1000, 67128, 90]);
  assert.ok(g.spikers.slice(0, 16).every((s) => s.top === 120 && s.direction === 0), 'no spikes on level 1');
});

test('the M1 review build is preserved beside the current one, with its current source URL', () => {
  // Rebuilt from the source tree at 8be016b with only the GPL project link and label
  // updated for the organization rename; kept so the owner can play both builds.
  const m1 = readFileSync(new URL('../dist/m1-index.html', import.meta.url));
  assert.equal(createHash('sha256').update(m1).digest('hex'), '126c552ce13fe27fd65917cb693c7d222dc22d2fa66f0e98c651f1eea6785036');
  assert.ok(m1.toString('utf8').includes('M1 review build'));
  assert.ok(m1.toString('utf8').includes('https://github.com/Retro-Redux/Arashi-Redux'));
});
