// M7 pairing audit: across levels 1-40, every step of a scripted game and its twin's next step are paired as
// Smooth pairs them; each pair is checked against the objects that really drew the shapes (Identity), and
// the mouse preview against the ship the next step draws. --nearest pairs by look-alike shapes only (the
// pairing before the 2026-12-21 follow-up), for comparison.
// Usage: node tools/m7-pairing-audit.mjs [--nearest]
import { Game, emptyInput } from '../src/core/game.mjs';
import { stateHash } from '../src/shell/suspend.mjs';
import { studyStep } from '../src/render/fx/redux-study.mjs';
import { Identity, cloneGame, stepRecord, pairRecords, actorKey, previewShip, previewRawpos } from '../src/render/present.mjs';
import { data } from '../tests/helpers.mjs';
const scripted = (t) => ({ ...emptyInput(), mx: Math.round(Math.sin(t / 7) * 9), right: t % 97 < 6, fire: t % 3 !== 1, zap: t % 400 === 150 });
const tot = {}, bump = (k, f) => { tot[k] ??= { pairs: 0, mis: 0, missed: 0, untagged: 0, actors: 0 }; tot[k][f]++; };
let hashOk = true; const prev = { n: 0, newWrong: 0, oldWrong: 0, blocked: 0 };
for (const level of [1, 3, 6, 9, 13, 17, 22, 28, 33, 40]) for (const seed of [3, 8]) {
  const g = new Game(data, { seed, startLevel: level }), plain = new Game(data, { seed, startLevel: level }), id = new Identity();
  for (let t = 0; t < 1500 && g.phase !== 'over'; t++) {
    const inp = scripted(t);
    const pv = previewShip(g, inp), old = previewRawpos(g, inp);
    let trace; const { ids } = id.step(g, () => { trace = studyStep({ game: g, step: () => g.step(inp) }); });
    if (pv) { prev.n++; if (pv.lane !== g.hero.lane || pv.raw !== g.hero.rawpos) prev.newWrong++; if ((old >> 3) !== g.hero.lane) prev.oldWrong++; if ((old >> 3) !== pv.lane) prev.blocked++; }
    plain.step(inp); if (stateHash(g) !== stateHash(plain)) hashOk = false;
    const cur = stepRecord(g, trace, ids);
    const twin = cloneGame(g); id.transfer(g, twin); let tt; const r2 = id.step(twin, () => { tt = studyStep({ game: twin, step: () => twin.step(scripted(t + 1)) }); });
    const next = stepRecord(twin, tt, r2.ids);
    const nearest = process.argv.includes('--nearest');
    const p = pairRecords(nearest ? { ...cur, ids: null } : cur, nearest ? { ...next, ids: null } : next, { dir: 1, player: false });
    trace.actors.forEach((a, i) => {
      if (a.kind === 'Player') return;
      bump(a.kind, 'actors');
      const ia = ids.get(actorKey(a)); if (ia === undefined) { bump(a.kind, 'untagged'); return; }
      const twinHas = tt.actors.findIndex((b) => r2.ids.get(actorKey(b)) === ia);
      if (p.actors[i] >= 0) { bump(a.kind, 'pairs'); const ib = r2.ids.get(actorKey(tt.actors[p.actors[i]])); if (ib !== ia) bump(a.kind, 'mis'); }
      else if (twinHas >= 0 && tt.actors[twinHas].end - tt.actors[twinHas].start === a.end - a.start) bump(a.kind, 'missed');
    });
  }
}
console.log('state unchanged with identity watching:', hashOk); console.log('ship preview', JSON.stringify(prev));
for (const [k, v] of Object.entries(tot)) console.log(k.padEnd(9), JSON.stringify(v));
