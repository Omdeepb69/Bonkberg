// Bonkberg's soundtrack: an original bouncy oom-pah tune, synthesized live with Web Audio (no files).
// 16 bars (A A' B A''), swung 8ths at 126 bpm. Menu mode = marimba/flute/bass, game mode adds toy drums,
// and intensity (fewer penguins left) adds busier hats and a glockenspiel double.

type Mode = 'off' | 'menu' | 'game';

const BPM = 126;
const BEAT = 60 / BPM;
const SWING = 0.6; // share of a beat taken by the on-beat 8th
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// note names -> midi
const N: Record<string, number> = {};
['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].forEach((n, i) => { for (let o = 1; o <= 7; o++) N[n + o] = 12 * (o + 1) + i; });

// chords per bar: [root midi (octave 2), triad (midi, octave 4)]
const CH: Record<string, [number, number[]]> = {
  C: [N.C2, [N.C4, N.E4, N.G4]],
  Am: [N.A1, [N.A3, N.C4, N.E4]],
  F: [N.F2, [N.F3, N.A3, N.C4]],
  G: [N.G2, [N.G3, N.B3, N.D4]],
  Em: [N.E2, [N.G3, N.B3, N.E4]],
};
const PROG = ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G', 'F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C'];

// melody: per bar, [step (8th), note, length in 8ths]
const M = (s: string): [number, number, number][] => s.trim().split(/\s+/).map((t) => { const [st, n, l] = t.split(':'); return [+st, N[n], +l]; });
const MEL = [
  M('0:E5:1 1:G5:1 2:C6:2 4:G5:1 5:E5:1 6:G5:2'),
  M('0:A5:2 2:G5:1 3:E5:1 4:C5:2 6:D5:1 7:E5:1'),
  M('0:F5:1 1:A5:1 2:C6:2 4:A5:1 5:F5:1 6:A5:2'),
  M('0:G5:2 2:F5:1 3:E5:1 4:D5:3 7:G4:1'),
  M('0:E5:1 1:G5:1 2:C6:2 4:G5:1 5:E5:1 6:G5:2'),
  M('0:A5:1 1:C6:1 2:B5:1 3:A5:1 4:G5:2 6:E5:2'),
  M('0:F5:1 1:E5:1 2:D5:1 3:F5:1 4:A5:2 6:G5:2'),
  M('0:D5:1 1:E5:1 2:F5:1 3:D5:1 4:C5:4'),
  M('0:A5:3 3:G5:1 4:A5:2 6:C6:2'),
  M('0:B5:3 3:A5:1 4:G5:4'),
  M('0:G5:1 1:B5:1 2:E6:2 4:D6:1 5:B5:1 6:G5:2'),
  M('0:A5:2 2:C6:2 4:E6:4'),
  M('0:F6:1 1:E6:1 2:D6:1 3:C6:1 4:A5:2 6:C6:2'),
  M('0:B5:1 1:A5:1 2:G5:1 3:F5:1 4:D5:2 6:G5:2'),
  M('0:E5:1 1:G5:1 2:C6:1 3:E6:1 4:D6:2 6:B5:2'),
  M('0:C6:3 4:G5:1 5:A5:1 6:B5:2'),
];

export class Music {
  private ctx: AudioContext;
  private bus: GainNode;
  private noise: AudioBuffer;
  private mode: Mode = 'off';
  private timer = 0;
  private step = 0; // 8th-note index within the 16-bar song
  private nextTime = 0;
  private intensity = 0;
  private ducked = false;
  enabled = localStorage.getItem('bonk_music') !== '0';

  constructor(ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
    this.ctx = ctx;
    this.noise = noise;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    // a touch of slap-back echo gives the toy instruments some room
    const delay = ctx.createDelay(1);
    delay.delayTime.value = BEAT * 0.75;
    const fb = ctx.createGain();
    fb.gain.value = 0.18;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    this.bus.connect(out);
    this.bus.connect(delay);
    delay.connect(lp).connect(fb).connect(delay);
    lp.connect(wet).connect(out);
    document.addEventListener('visibilitychange', () => this.applyLevel());
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    localStorage.setItem('bonk_music', on ? '1' : '0');
    this.applyLevel();
    if (on && this.mode !== 'off') this.run();
  }

  /** Called every frame; cheap when nothing changes. */
  want(mode: Mode, ducked: boolean, intensity: number): void {
    this.intensity += (intensity - this.intensity) * 0.02;
    if (mode === this.mode && ducked === this.ducked) return;
    const wasOff = this.mode === 'off';
    this.mode = mode;
    this.ducked = ducked;
    this.applyLevel();
    if (mode !== 'off' && wasOff) this.run();
  }

  private level(): number {
    if (!this.enabled || this.mode === 'off' || document.hidden) return 0;
    const base = this.mode === 'menu' ? 0.42 : 0.34;
    return this.ducked ? base * 0.45 : base;
  }

  private applyLevel(): void {
    const t = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(this.level(), t, this.ducked ? 0.08 : 0.35);
  }

  private run(): void {
    if (this.timer) return;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 50);
  }

  private schedule(): void {
    if (this.mode === 'off' || !this.enabled) { clearInterval(this.timer); this.timer = 0; return; }
    const ahead = this.ctx.currentTime + 0.35;
    if (this.nextTime < this.ctx.currentTime - 0.5) this.nextTime = this.ctx.currentTime + 0.05; // tab was asleep
    while (this.nextTime < ahead) {
      this.play(this.step, this.nextTime);
      const onBeat = this.step % 2 === 0;
      this.nextTime += BEAT * (onBeat ? SWING : 1 - SWING);
      this.step = (this.step + 1) % (PROG.length * 8);
    }
  }

  /** Test/preview helper: render the tune offline (no timers). Returns interleaved-free mono samples. */
  static async render(mode: 'menu' | 'game', seconds: number, intensity: number): Promise<Float32Array> {
    const sr = 44100;
    const ctx = new OfflineAudioContext(1, Math.ceil(sr * seconds), sr);
    const noise = ctx.createBuffer(1, sr, sr);
    const d = noise.getChannelData(0);
    for (let i = 0; i < sr; i++) d[i] = Math.random() * 2 - 1;
    const master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    const m = new Music(ctx as unknown as AudioContext, master, noise);
    m.enabled = true;
    m.mode = mode;
    m.intensity = intensity;
    m.bus.gain.value = m.level();
    let t = 0.05, step = 0;
    while (t < seconds - 0.5) {
      m.play(step, t);
      t += BEAT * (step % 2 === 0 ? SWING : 1 - SWING);
      step = (step + 1) % (PROG.length * 8);
    }
    const buf = await ctx.startRendering();
    return buf.getChannelData(0);
  }

  // ---------- arrangement ----------
  private play(step: number, t: number): void {
    const bar = Math.floor(step / 8), s = step % 8;
    const [root, triad] = CH[PROG[bar]];
    const game = this.mode === 'game';
    const hot = game ? this.intensity : 0;
    const bSection = bar >= 8 && bar < 12;
    // oom: bass on the beats (root / fifth), pah: short chord on the off-beats
    if (s === 0 || s === 4) this.bass(mtof(root + (s === 4 ? 7 : 0)), t);
    if (s === 6 && bar % 2 === 1) this.bass(mtof(root + 12), t, 0.5);
    if (s % 2 === 1) for (const n of triad) this.marimba(mtof(n), t, 0.05, 0.16);
    // melody
    for (const [st, note, len] of MEL[bar]) {
      if (st !== s) continue;
      const dur = len * BEAT * 0.5;
      if (game) this.marimba(mtof(note), t, 0.13, Math.min(0.5, dur + 0.15));
      else this.flute(mtof(note), t, dur, bSection ? 0.07 : 0.09);
      if (hot > 0.55 || (!game && bSection)) this.glock(mtof(note + 12), t, 0.035);
    }
    // sparkle at phrase starts
    if (s === 0 && bar % 4 === 0) this.glock(mtof(triad[2] + 24), t, 0.05);
    if (!game) return;
    // toy drum kit
    if (s === 0 || s === 4 || (s === 7 && bar % 2 === 1)) this.kick(t, s === 7 ? 0.35 : 0.55);
    if (s === 2 || s === 6) this.snare(t, 0.22);
    this.hat(t, s % 2 === 1 ? 0.045 : 0.022);
    if (hot > 0.35) this.hat(t + BEAT * 0.25, 0.018);
    if (s === 3 && bar % 4 === 2) this.block(t);
    if (bar === 15 && s >= 4) this.snare(t + BEAT * 0.25, 0.12); // fill into the top
  }

  // ---------- instruments ----------
  private env(t: number, peak: number, attack: number, decay: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(this.bus);
    return g;
  }
  private osc(type: OscillatorType, f: number, t: number, dur: number, to: AudioNode): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.connect(to);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  private marimba(f: number, t: number, vol: number, dec: number): void {
    const g = this.env(t, vol, 0.004, dec);
    this.osc('sine', f, t, dec, g);
    const g2 = this.env(t, vol * 0.35, 0.002, dec * 0.25);
    this.osc('sine', f * 4, t, dec * 0.3, g2);
  }
  private glock(f: number, t: number, vol: number): void {
    const g = this.env(t, vol, 0.002, 0.9);
    this.osc('sine', f, t, 0.9, g);
    const g2 = this.env(t, vol * 0.3, 0.002, 0.3);
    this.osc('sine', f * 2.76, t, 0.3, g2);
  }
  private flute(f: number, t: number, dur: number, vol: number): void {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.04);
    g.gain.setValueAtTime(vol, t + Math.max(0.05, dur - 0.06));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
    g.connect(this.bus);
    const o = this.osc('triangle', f, t, dur + 0.15, g);
    const vib = this.ctx.createOscillator();
    const vg = this.ctx.createGain();
    vib.frequency.value = 5.5;
    vg.gain.value = f * 0.006;
    vib.connect(vg).connect(o.frequency);
    vib.start(t);
    vib.stop(t + dur + 0.2);
  }
  private bass(f: number, t: number, vol = 1): void {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(220, t + 0.2);
    const g = this.env(t, 0.2 * vol, 0.006, 0.26);
    lp.connect(g);
    const o = this.osc('square', f, t, 0.3, lp);
    o.frequency.exponentialRampToValueAtTime(f * 0.985, t + 0.25);
    this.osc('triangle', f, t, 0.3, g);
  }
  private kick(t: number, vol: number): void {
    const g = this.env(t, vol, 0.003, 0.16);
    const o = this.osc('sine', 150, t, 0.18, g);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  }
  private noiseHit(t: number, vol: number, type: BiquadFilterType, freq: number, dec: number, q = 1): void {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.env(t, vol, 0.002, dec);
    s.connect(f).connect(g);
    s.start(t, Math.random() * 0.8);
    s.stop(t + dec + 0.05);
  }
  private snare(t: number, vol: number): void {
    this.noiseHit(t, vol, 'bandpass', 1900, 0.11, 0.8);
    const g = this.env(t, vol * 0.5, 0.002, 0.07);
    const o = this.osc('triangle', 240, t, 0.08, g);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.07);
  }
  private hat(t: number, vol: number): void { this.noiseHit(t, vol, 'highpass', 7500, 0.035); }
  private block(t: number): void {
    const g = this.env(t, 0.09, 0.002, 0.06);
    this.osc('sine', 1180, t, 0.07, g);
  }
}
