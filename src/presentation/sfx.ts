// Procedural WebAudio combat impact & anime HUD foley (zero external assets)

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public enabled = true;

  private ensureCtx(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.35);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private playNoiseBurst(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    filterFreq: number,
    gainLevel: number,
    filterType: BiquadFilterType = 'bandpass'
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, startTime);
    filter.Q.setValueAtTime(1.4, startTime);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gainLevel, startTime);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  public cardSnap(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.055);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
    this.playNoiseBurst(ctx, now, 0.035, 2200, 0.06, 'highpass');
  }

  public targetLock(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.045);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public rowSlide(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.09);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
    this.playNoiseBurst(ctx, now, 0.08, 1200, 0.07, 'bandpass');
  }

  public diceRoll(isHigh: boolean, isFail: boolean): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.04, 0.085].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320 + idx * 95, now + offset);
      osc.frequency.exponentialRampToValueAtTime(125, now + offset + 0.03);
      g.gain.setValueAtTime(0.09, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.035);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.04);
    });

    // Result sting
    const sting = ctx.createOscillator();
    const sg = ctx.createGain();
    sting.type = isFail ? 'sawtooth' : 'triangle';
    const startFreq = isFail ? 175 : isHigh ? 580 : 360;
    const endFreq = isFail ? 78 : isHigh ? 920 : 460;
    sting.frequency.setValueAtTime(startFreq, now + 0.12);
    sting.frequency.exponentialRampToValueAtTime(endFreq, now + 0.27);
    sg.gain.setValueAtTime(isHigh ? 0.18 : 0.14, now + 0.12);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    sting.connect(sg).connect(ctx.destination);
    sting.start(now + 0.12);
    sting.stop(now + 0.31);

    if (isHigh) {
      // Shimmer harmonic for BIG / NAT20
      const chime = ctx.createOscillator();
      const cg = ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(1160, now + 0.14);
      chime.frequency.exponentialRampToValueAtTime(1560, now + 0.32);
      cg.gain.setValueAtTime(0.09, now + 0.14);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      chime.connect(cg).connect(ctx.destination);
      chime.start(now + 0.14);
      chime.stop(now + 0.35);
    }
  }

  public cardWhoosh(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.14, 1600, 0.11, 'bandpass');
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.11);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public diceTumble(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.06, 0.12, 0.19, 0.26].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(300 + idx * 70, now + offset);
      osc.frequency.exponentialRampToValueAtTime(140, now + offset + 0.035);
      g.gain.setValueAtTime(0.085, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.04);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.045);
    });
  }

  public diceLand(isHigh: boolean, isFail: boolean): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const sting = ctx.createOscillator();
    const sg = ctx.createGain();
    sting.type = isFail ? 'sawtooth' : 'triangle';
    sting.frequency.setValueAtTime(isFail ? 165 : isHigh ? 620 : 390, now);
    sting.frequency.exponentialRampToValueAtTime(isFail ? 70 : isHigh ? 1040 : 490, now + 0.22);
    sg.gain.setValueAtTime(isHigh ? 0.2 : 0.14, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    sting.connect(sg).connect(ctx.destination);
    sting.start(now);
    sting.stop(now + 0.26);

    if (isHigh) {
      [1046, 1318, 1568].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.03);
        g.gain.setValueAtTime(0.09, now + i * 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.03 + 0.26);
        osc.connect(g).connect(ctx.destination);
        osc.start(now + i * 0.03);
        osc.stop(now + i * 0.03 + 0.27);
      });
    }
  }

  public turnBannerWhoosh(isEnemy: boolean): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isEnemy ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(isEnemy ? 150 : 330, now);
    osc.frequency.exponentialRampToValueAtTime(isEnemy ? 75 : 520, now + 0.18);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public heavySlam(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Sub-bass punch
    const sub = ctx.createOscillator();
    const subG = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.22);
    subG.gain.setValueAtTime(0.32, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    sub.connect(subG).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.25);

    // Metallic crunch layer
    const crunch = ctx.createOscillator();
    const cg = ctx.createGain();
    crunch.type = 'sawtooth';
    crunch.frequency.setValueAtTime(190, now);
    crunch.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    cg.gain.setValueAtTime(0.16, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    crunch.connect(cg).connect(ctx.destination);
    crunch.start(now);
    crunch.stop(now + 0.18);

    this.playNoiseBurst(ctx, now, 0.14, 650, 0.22, 'lowpass');
  }

  public hookPull(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Metallic chain rattle + yank zip
    [0, 0.045, 0.09].forEach((offset, i) => {
      this.playNoiseBurst(ctx, now + offset, 0.04, 1800 + i * 500, 0.14, 'bandpass');
    });
    const zip = ctx.createOscillator();
    const zg = ctx.createGain();
    zip.type = 'sawtooth';
    zip.frequency.setValueAtTime(160, now + 0.05);
    zip.frequency.exponentialRampToValueAtTime(620, now + 0.19);
    zg.gain.setValueAtTime(0.14, now + 0.05);
    zg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    zip.connect(zg).connect(ctx.destination);
    zip.start(now + 0.05);
    zip.stop(now + 0.23);
  }

  public reactionCounter(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Sharp metallic counter-parry + thud
    [740, 1110].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.03);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.6, now + i * 0.03 + 0.16);
      g.gain.setValueAtTime(0.16, now + i * 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.03 + 0.18);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + i * 0.03);
      osc.stop(now + i * 0.03 + 0.19);
    });
    this.playNoiseBurst(ctx, now, 0.09, 1500, 0.14, 'highpass');
  }

  public snoreWave(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.linearRampToValueAtTime(145, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.3);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.33);
    this.playNoiseBurst(ctx, now + 0.02, 0.2, 420, 0.12, 'bandpass');
  }

  public shieldClang(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [680, 1020].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.55, now + 0.18);
      g.gain.setValueAtTime(idx === 0 ? 0.15 : 0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.21);
    });
  }

  public cutsceneSlash(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.18, 2400, 0.18, 'highpass');
    [293, 440, 587, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.035);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + i * 0.035 + 0.2);
      g.gain.setValueAtTime(0.13, now + i * 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.035 + 0.22);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + i * 0.035);
      osc.stop(now + i * 0.035 + 0.23);
    });
  }

  public cutInStinger(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Sharp air slash whoosh
    this.playNoiseBurst(ctx, now, 0.24, 1900, 0.19, 'bandpass');
    // Sub impact thump
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.24);
    sg.gain.setValueAtTime(0.28, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    sub.connect(sg).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.27);
    // Rising harmonic anime chord
    [330, 494, 659, 988].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      const t = now + 0.06 + i * 0.04;
      osc.frequency.setValueAtTime(freq * 0.92, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, t + 0.36);
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.44);
    });
  }

  public healChime(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523, 659, 784, 1046].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }
}

export const sfx = new SoundEngine();
