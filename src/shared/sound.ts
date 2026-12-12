/** Tiny synthesized UI sounds (no audio files): soft, short, quiet — Mac-like. */
let ctx: AudioContext | null = null;

function tone(freqs: number[], dur = 0.09, gain = 0.045, type: OscillatorType = 'sine') {
  try {
    ctx ??= new AudioContext();
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur * freqs.length);
    g.connect(ctx.destination);
    freqs.forEach((f, i) => {
      const o = ctx!.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f, t + i * dur * 0.7);
      o.connect(g);
      o.start(t + i * dur * 0.7);
      o.stop(t + i * dur * 0.7 + dur);
    });
  } catch {
    /* audio unavailable: silently ignore */
  }
}

export const sounds = {
  listen: () => tone([660, 990], 0.07),
  done: () => tone([990, 740], 0.07),
  tick: () => tone([1320], 0.05, 0.03, 'triangle'),
  cancel: () => tone([440, 330], 0.08, 0.035),
};
