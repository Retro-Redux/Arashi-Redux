// SPDX-License-Identifier: GPL-2.0-only
// The browser side of sound: Web Audio, volume, mute, unlock on a user gesture, pause and resume.
// It only receives the sound calls each step produced and never touches the game: the simulation,
// its random numbers and its replays are the same with sound on, off or unavailable.
//
// Graph: one source per voice -> voice gain (0.5: the original pre-halves each channel) -> effects
// gain (effects volume) -> master gain (master volume, mute) -> speakers.
// A browser without Web Audio, or one that refuses to start it, simply stays silent.
//
// Menu and start-up sounds (M6C, uicues.mjs) have two voices of their own, 'ui' and 'stinger', at
// their own lower levels into the same effects gain: they never take a gameplay channel, never count
// in `played`, and follow the same mute and volumes. One that cannot play when it is due (sound not
// started yet, the page in the background, muted) is dropped, never kept for later.

import { SoundKit } from './channels.mjs';
import { SYNTH_RATE, renderSound } from './synth.mjs';
import { UI_LEVELS, UiCuePolicy, crackFrom, pickEntrance, renderCue } from './uicues.mjs';

const VOICE_LEVEL = 0.5;

function defaultContext() {
  const Ctx = typeof globalThis.AudioContext === 'function' ? globalThis.AudioContext
    : typeof globalThis.webkitAudioContext === 'function' ? globalThis.webkitAudioContext : null;
  return Ctx ? () => new Ctx() : null;
}

export class AudioEngine {
  // createContext: () => AudioContext, or null when there is none (tests pass a fake).
  // sounds: id -> Float32Array at SYNTH_RATE, 11127.27 Hz: the original recordings
  // (originals.mjs) or the authored effects (synth.mjs, the default here).
  // random: picks the entrance sound (never the game's generators). clock: seconds, for the menu sounds' pacing.
  constructor({ createContext = defaultContext(), sounds = renderSound, settings = {}, random = Math.random, clock = null } = {}) {
    this.createContext = createContext;
    this.sounds = sounds;
    this.ctx = null;
    this.state = createContext ? 'locked' : 'unavailable';   // locked until a user gesture starts it
    this.kit = new SoundKit();
    this.sources = {};
    this.buffers = new Map();
    this.played = 0;
    this.uiBuffers = new Map();
    this.uiPolicy = new UiCuePolicy();
    this.uiTrace = [];
    this.uiPlayed = 0;
    this.lastEntrance = null;
    this.random = random;
    this.clock = clock || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000);
    this.apply(settings);
  }

  apply(settings) {
    this.settings = {
      masterVolume: settings.masterVolume ?? 70, sfxVolume: settings.sfxVolume ?? 100, muted: !!settings.muted,
      loudSounds: settings.loudSounds ?? true, audioMixing: settings.audioMixing || 'classic',
    };
    if (this.kit.mode !== this.settings.audioMixing) { this.stopAll(); this.kit = new SoundKit({ mode: this.settings.audioMixing }); }
    this.setGains();
  }

  setGains() {
    if (!this.master) return;
    const s = this.settings, t = this.ctx.currentTime;
    this.master.gain.setValueAtTime(s.muted ? 0 : s.masterVolume / 100, t);
    this.effects.gain.setValueAtTime(s.sfxVolume / 100, t);
  }

  // Call from a user gesture (click, key). Creates the context the first time and starts it.
  unlock() {
    if (this.state === 'unavailable' || this.state === 'failed') return;
    if (this.ctx && this.state === 'running' && this.ctx.state === 'running') return;
    try {
      if (!this.ctx) {
        this.ctx = this.createContext();
        this.master = this.ctx.createGain();
        this.effects = this.ctx.createGain();
        this.effects.connect(this.master);
        this.master.connect(this.ctx.destination);
        this.setGains();
      }
      const p = this.ctx.resume && this.ctx.resume();
      this.state = this.ctx.state === 'running' ? 'running' : 'starting';
      if (p && p.then) p.then(() => { if (this.state === 'starting') this.state = 'running'; }, () => { this.state = 'locked'; });
    } catch (e) {
      this.state = 'failed';
      this.ctx = null;
    }
  }

  // Pause, hidden tab, lost focus: stop every sound now and suspend the context. Nothing is queued
  // meanwhile, so nothing plays late when the game resumes.
  suspend() {
    this.stopAll();
    this.kit.reset();
    if (this.ctx && this.ctx.state === 'running') {
      try { const p = this.ctx.suspend(); if (p && p.catch) p.catch(() => {}); } catch { /* ignore */ }   // rejects if the page is leaving
    }
    if (this.state === 'running' || this.state === 'starting') this.state = 'suspended';
  }

  resume() {
    this.stopAll();
    this.kit.reset();
    if (this.ctx) this.unlock();
  }

  stopAll() {
    for (const k of Object.keys(this.sources)) this.stopVoice(k);
  }

  stopVoice(voice) {
    const src = this.sources[voice];
    if (!src) return;
    try { src.stop(); } catch { /* already ended */ }
    try { src.disconnect(); } catch { /* ignore */ }
    delete this.sources[voice];
  }

  buffer(id) {
    if (this.buffers.has(id)) return this.buffers.get(id);
    const data = this.sounds(id);
    let buf = null;
    if (data && data.length) {
      buf = this.ctx.createBuffer(1, data.length, SYNTH_RATE);
      if (buf.copyToChannel) buf.copyToChannel(data, 0); else buf.getChannelData(0).set(data);
    }
    this.buffers.set(id, buf);
    return buf;
  }

  // calls: the sound calls of one step; now: game time in seconds (from the step clock).
  // The channel decisions are made even while silent, so they never depend on the browser.
  handle(calls, now) {
    if (!calls || !calls.length) return;
    for (const call of calls) {
      const action = this.kit.play(call, now, { loudSounds: this.settings.loudSounds });
      if (!action || !this.ctx || (this.state !== 'running' && this.state !== 'starting')) continue;
      if (this.settings.muted || this.settings.masterVolume === 0 || this.settings.sfxVolume === 0) continue;
      try {
        const buf = this.buffer(action.id);
        if (!buf) continue;
        this.stopVoice(action.voice);
        const src = this.ctx.createBufferSource(), level = this.ctx.createGain();
        src.buffer = buf;
        level.gain.value = VOICE_LEVEL;
        src.connect(level);
        level.connect(this.effects);
        src.onended = () => { if (this.sources[action.voice] === src) delete this.sources[action.voice]; try { level.disconnect(); } catch { /* ignore */ } };
        src.start();
        this.sources[action.voice] = src;
        this.played++;
      } catch (e) {
        this.state = 'failed';
      }
    }
  }

  // For the sound check on the page: play one effect on its own, ignoring the channel rules.
  preview(id) {
    this.unlock();
    if (!this.ctx) return false;
    this.stopVoice('preview');
    const buf = this.buffer(id);
    if (!buf) return false;
    const src = this.ctx.createBufferSource(), level = this.ctx.createGain();
    src.buffer = buf;
    level.gain.value = VOICE_LEVEL;
    src.connect(level);
    level.connect(this.effects);
    src.start();
    this.sources.preview = src;
    return true;
  }

  // Switch sound sets (original recordings or authored effects): what is playing stops.
  useSounds(sounds) {
    if (sounds === this.sounds) return;
    this.stopAll();
    this.sounds = sounds;
    this.buffers.clear();
    this.uiBuffers.delete('crack');                // made from the set's Blast
  }

  // A menu or start-up sound (uicues.mjs). name: move, change, confirm, back, denied, crack, entrance.
  // via: how the action came (UiCuePolicy); startup: true for crack and entrance, which play only if
  // sound is already running at that moment (a menu sound may start the context it comes with, as the
  // key or click that caused it is the gesture). note: kept in the trace (browser checks).
  // Returns true if it started.
  cue(name, { via = 'key', startup = false, note = null } = {}) {
    const now = this.clock();
    const result = this.cueResult(name, now, via, startup);
    let shown = result;
    if (result === 'played') {
      const variant = name === 'entrance' ? pickEntrance(this.random, this.lastEntrance) : name;
      try {
        const buf = this.uiBuffer(variant);
        if (!buf) shown = 'no sound';
        else {
          const voice = startup ? 'stinger' : 'ui';
          this.stopVoice(voice);
          const src = this.ctx.createBufferSource(), level = this.ctx.createGain();
          src.buffer = buf;
          level.gain.value = UI_LEVELS[name];
          src.connect(level);
          level.connect(this.effects);
          src.onended = () => { if (this.sources[voice] === src) delete this.sources[voice]; try { level.disconnect(); } catch { /* ignore */ } };
          src.start();
          this.sources[voice] = src;
          this.uiPlayed++;
          if (name === 'entrance') { this.lastEntrance = variant; shown = 'played ' + variant; }
        }
      } catch (e) { shown = 'failed'; }
    }
    this.uiTrace.push({ t: Math.round(now * 1000) / 1000, cue: name, via, result: shown, ...(note ? { note } : {}) });
    if (this.uiTrace.length > 200) this.uiTrace.shift();
    return shown.startsWith('played');
  }

  cueResult(name, now, via, startup) {
    if (!Object.hasOwn(UI_LEVELS, name)) return 'unknown';
    if (startup) {
      // Due now or never: not started yet, suspended (pause, background) or still starting = missed.
      if (!this.ctx || this.state !== 'running' || this.ctx.state !== 'running') return 'missed (' + (this.ctx ? this.ctx.state === 'running' ? this.state : this.ctx.state : this.state) + ')';
    } else {
      const why = this.uiPolicy.decide(name, now, via);
      if (why) return 'skipped (' + why + ')';
      if (!this.ctx || (this.state !== 'running' && this.state !== 'starting')) return 'silent (' + this.state + ')';
    }
    const s = this.settings;
    if (s.muted || s.masterVolume === 0 || s.sfxVolume === 0) return 'muted';
    return 'played';
  }

  uiBuffer(name) {
    if (this.uiBuffers.has(name)) return this.uiBuffers.get(name);
    const data = name === 'crack' ? crackFrom(this.sounds('Blast')) : renderCue(name);
    let buf = null;
    if (data && data.length) {
      buf = this.ctx.createBuffer(1, data.length, SYNTH_RATE);
      if (buf.copyToChannel) buf.copyToChannel(data, 0); else buf.getChannelData(0).set(data);
    }
    this.uiBuffers.set(name, buf);
    return buf;
  }

  get trace() { return this.kit.trace; }
}
