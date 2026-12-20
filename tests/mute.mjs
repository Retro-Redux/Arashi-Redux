// SPDX-License-Identifier: GPL-2.0-only
// Silence for automated browser runs (owner request 2026-12-19: the test browsers must not play the
// game's sounds). Chrome: --mute-audio. Firefox: a zero volume preference. Every engine, WebKit
// included (it has no mute switch): an init script that routes whatever the page connects to the
// speakers through a gain of zero. The page's audio graph, its state and the game's sound calls are
// unchanged, so the sound checks still see what they saw; only the speakers stay quiet.
export function muteLaunch(engine, options = {}) {
  if (engine === 'chrome' || engine === 'chromium') return { ...options, args: [...(options.args || []), '--mute-audio'] };
  if (engine === 'firefox') return { ...options, firefoxUserPrefs: { ...(options.firefoxUserPrefs || {}), 'media.volume_scale': '0.0' } };
  return options;
}
export function muteScript() {
  if (typeof AudioNode === 'undefined' || typeof AudioDestinationNode === 'undefined') return;
  const connect = AudioNode.prototype.connect, silent = new WeakMap();
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioDestinationNode) {
      let g = silent.get(dest.context);
      if (!g) { g = dest.context.createGain(); g.gain.value = 0; connect.call(g, dest); silent.set(dest.context, g); }
      connect.call(this, g, ...rest);
      return dest;
    }
    return connect.call(this, dest, ...rest);
  };
}
