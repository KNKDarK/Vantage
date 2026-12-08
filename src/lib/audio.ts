// Zero-asset Web Audio synth for HUD feedback. All calls are no-ops when muted
// or when the browser has not unlocked audio yet.
class TacticalAudio {
  enabled = true;
  private ctx: AudioContext | null = null;

  private init() {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) this.ctx = new Ctor();
    }
    if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume();
  }

  private tone(freq: number, type: OscillatorType, duration: number, gainValue: number, slideTo?: number) {
    if (!this.enabled) return;
    this.init();
    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);

    gain.gain.setValueAtTime(gainValue, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  click() {
    this.tone(920, "triangle", 0.045, 0.06, 420);
  }

  comboHit() {
    this.tone(580, "sine", 0.09, 0.09, 880);
    window.setTimeout(() => this.tone(980, "triangle", 0.12, 0.08, 1320), 55);
  }

  ignite() {
    this.tone(180, "sawtooth", 0.28, 0.08, 640);
    window.setTimeout(() => this.tone(520, "sine", 0.22, 0.09, 780), 110);
  }

  synthSweep() {
    [330, 440, 554.37, 659.25, 880].forEach((freq, idx) => {
      window.setTimeout(() => this.tone(freq, "triangle", 0.18, 0.07, freq * 1.15), idx * 55);
    });
  }
}

export const audio = new TacticalAudio();
