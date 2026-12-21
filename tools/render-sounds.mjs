// SPDX-License-Identifier: GPL-2.0-only
// Write every authored sound effect as a WAV file, for listening outside the game.
// Usage: node tools/render-sounds.mjs <output-folder> [sample-rate]     the new effects (synth.mjs)
//        node tools/render-sounds.mjs <output-folder> --original        the original sounds (arashi-sounds.json)
//        node tools/render-sounds.mjs <output-folder> --ui              the M6C menu and start-up sounds (uicues.mjs),
//                                                                       at the level the game plays them
// Default rate: the original's 11127 Hz (what the game plays); pass 44100 to hear a recipe
// rendered at a higher rate. Nothing is downloaded.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SOUND_IDS, UNREACHED, CALLS, originalSeconds } from '../src/audio/sounds.mjs';
import { SYNTH_RATE, renderSound, wavBytes } from '../src/audio/synth.mjs';
import { originalSounds } from '../src/audio/originals.mjs';
import { UI_RECIPES, UI_LEVELS, crackFrom, renderCue } from '../src/audio/uicues.mjs';

const out = process.argv[2];
if (!out) { console.error('Usage: node tools/render-sounds.mjs <output-folder> [sample-rate | --original]'); process.exit(2); }
const original = process.argv.includes('--original');
const rate = original ? SYNTH_RATE : Number(process.argv[3]) || SYNTH_RATE;
const originals = original ? originalSounds(JSON.parse(readFileSync(new URL('../src/data/arashi-sounds.json', import.meta.url), 'utf8'))) : null;
mkdirSync(out, { recursive: true });
if (process.argv.includes('--ui')) {
  // Each at its voice level (UI_LEVELS) times the gameplay voices' 0.5 headroom undone: what reaches the
  // effects volume, relative to a game sound at full scale. The crack from both sound sets.
  const pack = originalSounds(JSON.parse(readFileSync(new URL('../src/data/arashi-sounds.json', import.meta.url), 'utf8')));
  const scaled = (d, level) => d.map((v) => v * level / 0.5);
  const items = [...Object.keys(UI_RECIPES).map((n) => [n, scaled(renderCue(n), UI_LEVELS[n.startsWith('entrance') ? 'entrance' : n])]),
    ['crack-original', scaled(crackFrom(pack('Blast')), UI_LEVELS.crack)], ['crack-new-effects', scaled(crackFrom(renderSound('Blast')), UI_LEVELS.crack)]];
  items.forEach(([n, d], i) => {
    const file = `ui-${String(i).padStart(2, '0')}-${n}.wav`;
    writeFileSync(join(out, file), wavBytes(d, SYNTH_RATE));
    console.log(`${file}  ${(d.length / SYNTH_RATE).toFixed(2)} s`);
  });
  process.exit(0);
}
SOUND_IDS.forEach((id, n) => {
  if (UNREACHED.includes(id)) return;
  const file = `${String(n).padStart(2, '0')}-${id}.wav`;
  writeFileSync(join(out, file), wavBytes(original ? originals(id) : renderSound(id, rate), rate));
  const uses = CALLS.filter((c) => c.id === id).map((c) => `${c.calls.join('+')} ${c.where}`).join('; ');
  console.log(`${file}  ${originalSeconds(id).toFixed(2)} s  ${uses}`);
});
