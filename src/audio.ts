// Synthesized sound effects and music (Web Audio, no files).
import { Music } from './music';
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  muted = localStorage.getItem('bonk_muted') === '1';
  music: Music | null = null;
  get musicOn(): boolean { return this.music ? this.music.enabled : localStorage.getItem('bonk_music') !== '0'; }
  setMusic(on: boolean): void {
    if (this.music) this.music.setEnabled(on);
    else localStorage.setItem('bonk_music', on ? '1' : '0');
  }

  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.ambience();
      this.music = new Music(this.ctx, this.master, this.noiseBuf);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem('bonk_muted', m ? '1' : '0');
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.05);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
    const c = this.ctx, m = this.master;
    if (!c || !m) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(m);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q = 1, delay = 0): void {
    const c = this.ctx, m = this.master;
    if (!c || !m || !this.noiseBuf) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(m);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  private ambience(): void {
    const c = this.ctx, m = this.master;
    if (!c || !m || !this.noiseBuf) return;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 420;
    const g = c.createGain();
    g.gain.value = 0.05;
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = 0.12;
    lg.gain.value = 0.03;
    lfo.connect(lg).connect(g.gain);
    s.connect(f).connect(g).connect(m);
    s.start();
    lfo.start();
  }

  click(): void { this.tone('triangle', 880, 660, 0.06, 0.15); }
  tick(urgent: boolean): void { this.tone('sine', urgent ? 1320 : 990, urgent ? 1250 : 940, 0.05, urgent ? 0.18 : 0.08); }
  stretch(power: number): void { this.tone('sine', 300 + power * 500, 320 + power * 520, 0.04, 0.05); }
  lock(): void {
    this.tone('square', 520, 780, 0.08, 0.09);
    this.tone('sine', 1040, 1560, 0.12, 0.12, 0.05);
  }
  reveal(): void {
    // quick drumroll + "ta-da"
    for (let i = 0; i < 7; i++) this.noise(0.05, 0.12, 'bandpass', 1800, 1400, 2, i * 0.06);
    this.tone('triangle', 523, 523, 0.18, 0.12, 0.46);
    this.tone('triangle', 784, 784, 0.25, 0.12, 0.52);
  }
  launch(n: number): void {
    this.noise(0.45, 0.16 + Math.min(0.15, n * 0.02), 'bandpass', 600, 2600, 1.2);
  }
  bonk(power: number): void {
    const p = Math.min(1, power / 6);
    this.tone('sine', 420 + p * 200, 90, 0.18 + p * 0.1, 0.28 + p * 0.25);
    this.tone('square', 1200 + Math.random() * 300, 300, 0.05, 0.06);
    this.noise(0.06, 0.18, 'highpass', 2500, 1500, 0.7);
  }
  splash(power: number): void {
    const p = Math.min(1, power / 6);
    this.noise(0.6 + p * 0.3, 0.35 + p * 0.2, 'lowpass', 3500, 300, 0.8);
    this.noise(0.25, 0.2, 'bandpass', 900, 400, 1.5, 0.05);
    for (let i = 0; i < 4; i++) this.tone('sine', 500 + Math.random() * 600, 1400 + Math.random() * 600, 0.07, 0.06, 0.15 + i * 0.07 + Math.random() * 0.05);
  }
  crack(): void {
    for (let i = 0; i < 6; i++) this.noise(0.06, 0.25, 'highpass', 3000, 1200, 1, i * 0.035 + Math.random() * 0.02);
    this.tone('sine', 140, 50, 0.5, 0.3, 0.05);
  }
  fish(): void {
    this.tone('sine', 300, 900, 0.1, 0.2);
    this.tone('sine', 600, 1500, 0.12, 0.14, 0.08);
  }
  snowThrow(): void { this.noise(0.22, 0.15, 'bandpass', 900, 2200, 1.5); }
  snowHit(): void {
    this.noise(0.18, 0.3, 'lowpass', 2400, 500, 0.7);
    this.tone('sine', 300, 120, 0.12, 0.2);
  }
  slap(): void {
    this.noise(0.12, 0.35, 'bandpass', 1500, 600, 0.9);
    this.tone('sine', 180, 60, 0.3, 0.35);
  }
  rejoin(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.12, 0.12, i * 0.07));
  }
  win(): void {
    [392, 523, 659, 784, 1046, 1318].forEach((f, i) => this.tone('triangle', f, f * 1.01, 0.22, 0.13, i * 0.09));
  }
  lose(): void {
    [392, 370, 349, 262].forEach((f, i) => this.tone('triangle', f, f * 0.98, 0.25, 0.1, i * 0.14));
  }
}

export const sfx = new Sfx();
