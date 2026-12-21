// SPDX-License-Identifier: GPL-2.0-only
// Newly authored sound effects, made from the recipes below. No sample of the original game is
// used or imitated sample by sample. Each recipe aims only at the original's broad character
// (noisy or tonal, pitch rising or falling, where it is loud) and has exactly the original's length,
// so channels stay busy as long as in the original. Rendered at the original's playback rate
// (11127.27 Hz) and rounded to 7 bits like the Sound Kit's data, which gives the same lo-fi grain.
//
// A layer is: { wave, from, to, curve, start, end, env, duty, vibrato, lowpass, gain }
//   wave     'square' | 'saw' | 'tri' | 'sine' | 'noise' (noise: a new random level `from`..`to` times a second)
//   from/to  frequency in Hz at the layer's start and end; curve 'exp' (default) or 'lin'
//   start/end seconds within the sound (default: the whole sound)
//   env      [[seconds from the layer's start, level 0..1], ...], straight lines between points
//   duty     square-wave duty cycle (default 0.5)
//   vibrato  [rate Hz, depth as a fraction of the frequency]
//   lowpass  [cutoff Hz at start, at end] (one-pole)
//   gain     layer level (default 1)
// Rendering is deterministic: noise comes from a small generator seeded by the sound's name.

import { LENGTHS, ORIGINAL_RATE } from './sounds.mjs';

export const SYNTH_RATE = ORIGINAL_RATE;

export const RECIPES = {
  Blast: [   // title lightning: a crack, a second swell, a long rumbling tail
    { wave: 'noise', from: 2600, to: 350, lowpass: [3500, 900], gain: 0.9, env: [[0, 0], [0.015, 0.7], [0.12, 0.45], [0.25, 1], [0.45, 0.5], [0.8, 0.6], [1.2, 0.3], [2.0, 0.35], [3.06, 0]] },
    { wave: 'noise', from: 90, to: 40, gain: 0.5, env: [[0, 0], [0.2, 0.5], [1.5, 0.3], [3.06, 0]] },
  ],
  Blow: [    // explosion: loud noise falling in pitch, with a low thump
    { wave: 'noise', from: 1400, to: 250, lowpass: [3000, 600], env: [[0, 1], [0.2, 0.85], [0.3, 0.45], [0.55, 0.25], [0.678, 0]] },
    { wave: 'square', from: 90, to: 45, gain: 0.4, env: [[0, 0.5], [0.3, 0]] },
  ],
  Bonk: [    // ship changes lane: a short dull knock
    { wave: 'sine', from: 160, to: 65, gain: 0.6, env: [[0, 1], [0.03, 0.6], [0.39, 0]] },
    { wave: 'noise', from: 3000, to: 3000, gain: 0.3, env: [[0, 0.5], [0.015, 0]] },
  ],
  Dziung: [  // Spiker or plasma destroyed: a metallic twang that drops, then a low wobble
    { wave: 'square', from: 640, to: 300, duty: 0.3, end: 0.55, gain: 0.8, env: [[0, 1], [0.15, 0.9], [0.25, 0.45], [0.55, 0]] },
    { wave: 'tri', from: 130, to: 95, start: 0.5, vibrato: [7, 0.05], env: [[0, 0], [0.08, 0.6], [0.2, 0.5], [0.5, 0]] },
  ],
  PhazerIn: [   // shot: a quick falling zap
    { wave: 'square', from: 2200, to: 700, vibrato: [45, 0.08], lowpass: [4000, 2500], gain: 0.8, env: [[0, 0.6], [0.2, 0.55], [0.27, 0]] },
    { wave: 'noise', from: 3000, to: 1500, gain: 0.3, env: [[0, 0.5], [0.27, 0]] },
  ],
  PhazerOut: [  // zoom box, death by plasma: a bright tone sliding down
    { wave: 'saw', from: 1500, to: 220, lowpass: [4000, 1200], env: [[0, 0.7], [0.05, 0.9], [0.25, 0.6], [0.345, 0]] },
  ],
  FallYell: [   // caught by a Flipper: a falling, wavering whistle (deliberately not a voice)
    { wave: 'square', from: 1000, to: 140, duty: 0.35, vibrato: [6, 0.06], lowpass: [3000, 700], env: [[0, 0.3], [0.1, 0.9], [0.9, 0.7], [1.15, 0.4], [1.5, 0]] },
    { wave: 'noise', from: 2500, to: 600, gain: 0.25, env: [[0, 0.25], [1.5, 0]] },
  ],
  FallZap: [    // Pulsar, Fuseball or spike death: crackling noise with a falling buzz
    { wave: 'noise', from: 5000, to: 1400, gain: 0.7, env: [[0, 0.7], [0.1, 0.9], [0.15, 0.55], [0.45, 0.35], [0.553, 0]] },
    { wave: 'square', from: 1900, to: 500, vibrato: [30, 0.15], gain: 0.35, env: [[0, 0.4], [0.5, 0]] },
  ],
  FlyThru: [    // level cleared: a long rising rush
    { wave: 'noise', from: 300, to: 2600, lowpass: [800, 4000], gain: 0.6, env: [[0, 0.6], [0.3, 0.8], [3.5, 0.8], [3.9, 0.25], [4.371, 0]] },
    { wave: 'saw', from: 70, to: 700, vibrato: [9, 0.04], gain: 0.35, env: [[0, 0.5], [3.6, 0.5], [4.37, 0]] },
  ],
  Phazer2: [    // Pulsar pulse: a short rising buzz
    { wave: 'square', from: 500, to: 2600, duty: 0.4, gain: 0.6, env: [[0, 0.5], [0.1, 0.65], [0.22, 0.5], [0.286, 0]] },
  ],
  Splitter: [   // Pulsar destroyed: bright buzzing noise in two bursts
    { wave: 'noise', from: 4200, to: 4200, gain: 0.6, env: [[0, 0.3], [0.05, 0.8], [0.3, 0.45], [0.35, 0.95], [0.45, 0.6], [0.687, 0]] },
    { wave: 'square', from: 1900, to: 1600, vibrato: [23, 0.1], gain: 0.3, env: [[0, 0.35], [0.687, 0]] },
  ],
  Springy: [    // letter taken: a boing
    { wave: 'sine', from: 1250, to: 300, end: 0.12, env: [[0, 1], [0.12, 0.6]] },
    { wave: 'tri', from: 820, to: 800, start: 0.1, vibrato: [14, 0.35], env: [[0, 0.6], [0.2, 0.5], [0.536, 0]] },
  ],
  Swoosh: [     // Flipper destroyed: a high hiss
    { wave: 'noise', from: 5200, to: 2600, lowpass: [5000, 2500], gain: 0.7, env: [[0, 0.55], [0.1, 0.65], [0.3, 0.6], [0.4, 0.35], [0.77, 0]] },
  ],
  Whiz: [       // plasma at the rim, letter deleted: a hiss that swells and fades
    { wave: 'noise', from: 4000, to: 4000, lowpass: [1500, 3500], gain: 0.7, env: [[0, 0.15], [0.15, 0.95], [0.3, 0.25], [0.494, 0]] },
    { wave: 'sine', from: 1900, to: 2300, gain: 0.25, env: [[0, 0.1], [0.15, 0.3], [0.494, 0]] },
  ],
  Zroom: [      // Tanker splits: a hum, a burst, a falling growl
    { wave: 'saw', from: 460, to: 560, curve: 'lin', end: 0.2, env: [[0, 0.5], [0.1, 1], [0.2, 0.6]] },
    { wave: 'noise', from: 2000, to: 400, start: 0.15, end: 0.6, gain: 0.6, env: [[0, 0.6], [0.45, 0.3]] },
    { wave: 'square', from: 160, to: 60, duty: 0.4, start: 0.5, gain: 0.4, env: [[0, 0.4], [0.6, 0]] },
  ],
  ZZFreeLife: [ // extra ship: a soft three-note chime (the original is quiet too)
    { wave: 'sine', from: 880, to: 880, end: 0.18, gain: 0.5, env: [[0, 0], [0.005, 1], [0.18, 0]] },
    { wave: 'sine', from: 1175, to: 1175, start: 0.13, end: 0.33, gain: 0.5, env: [[0, 0], [0.005, 1], [0.2, 0]] },
    { wave: 'sine', from: 1760, to: 1760, start: 0.28, gain: 0.5, env: [[0, 0], [0.005, 1], [0.256, 0]] },
  ],
  ZZSuperZap: [ // superzapper: an electric blast and a crackling tail
    { wave: 'noise', from: 6000, to: 1500, end: 0.6, env: [[0, 0.4], [0.15, 0.9], [0.45, 0.8], [0.6, 0.3]] },
    { wave: 'square', from: 2700, to: 450, end: 0.6, gain: 0.5, env: [[0, 0.3], [0.3, 0.5], [0.6, 0]] },
    { wave: 'noise', from: 1800, to: 3200, start: 0.6, vibrato: [17, 0.5], env: [[0, 0.2], [0.8, 0.15], [1.114, 0]] },
  ],
};

function seedOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0 || 1;
}

function envelope(points, t) {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t1, v1] = points[i];
    if (t <= t1) { const [t0, v0] = points[i - 1]; return t1 === t0 ? v1 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0); }
  }
  return points[points.length - 1][1];
}

// The sound as numbers -1..1 at `rate` (default the original's rate), 7-bit steps.
export function renderSound(id, rate = SYNTH_RATE) {
  const recipe = RECIPES[id];
  if (!recipe) return null;
  return renderLayers(id, recipe, Math.round((LENGTHS[id] / SYNTH_RATE) * rate), rate);
}

// Any recipe (layers as above) as `length` samples at `rate`; `name` seeds its noise. Also used for the
// menu sounds (uicues.mjs).
export function renderLayers(name, recipe, length, rate = SYNTH_RATE) {
  const seconds = length / rate;
  const out = new Float32Array(length);
  recipe.forEach((layer, n) => {
    let rng = seedOf(name + ':' + n);
    const random = () => { rng ^= rng << 13; rng >>>= 0; rng ^= rng >>> 17; rng ^= rng << 5; rng >>>= 0; return rng / 2147483648 - 1; };
    const start = layer.start || 0, end = Math.min(layer.end ?? seconds, seconds), span = end - start;
    const duty = layer.duty ?? 0.5, gain = layer.gain ?? 1, lin = layer.curve === 'lin';
    let phase = 0, held = random(), low = 0;
    for (let i = Math.floor(start * rate); i < length && i / rate < end; i++) {
      const t = i / rate - start, u = span > 0 ? t / span : 0;
      let f = lin ? layer.from + (layer.to - layer.from) * u : layer.from * Math.pow(layer.to / layer.from, u);
      if (layer.vibrato) f *= 1 + layer.vibrato[1] * Math.sin(2 * Math.PI * layer.vibrato[0] * t);
      const before = phase;
      phase += f / rate;
      const p = phase - Math.floor(phase);
      let v;
      switch (layer.wave) {
        case 'square': v = p < duty ? 1 : -1; break;
        case 'saw': v = 2 * p - 1; break;
        case 'tri': v = p < 0.5 ? 4 * p - 1 : 3 - 4 * p; break;
        case 'sine': v = Math.sin(2 * Math.PI * p); break;
        default: if (Math.floor(phase) !== Math.floor(before)) held = random(); v = held;
      }
      if (layer.lowpass) {
        const fc = layer.lowpass[0] * Math.pow(layer.lowpass[1] / layer.lowpass[0], u);
        low += (1 - Math.exp((-2 * Math.PI * fc) / rate)) * (v - low);
        v = low;
      }
      out[i] += v * envelope(layer.env, t) * gain;
    }
  });
  for (let i = 0; i < length; i++) out[i] = Math.max(-64, Math.min(63, Math.round(out[i] * 64))) / 64;
  return out;
}

// A 16-bit mono WAV of a rendered sound, for listening outside the game (tools/render-sounds.mjs).
export function wavBytes(samples, rate) {
  const n = samples.length, buf = new ArrayBuffer(44 + 2 * n), v = new DataView(buf);
  const text = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); v.setUint32(4, 36 + 2 * n, true); text(8, 'WAVE'); text(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, Math.round(rate), true); v.setUint32(28, Math.round(rate) * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, 2 * n, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + 2 * i, Math.round(samples[i] * 32767), true);
  return new Uint8Array(buf);
}
