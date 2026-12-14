/**
 * Procedural sound with the Web Audio API: no audio files, everything is synthesised
 * from oscillators and filtered noise (fits the "assets from code" rule of the demo).
 * The context starts on the first user gesture, as browsers require.
 */

type Sfx =
  | 'shot'
  | 'enemyShot'
  | 'hit'
  | 'kill'
  | 'vent'
  | 'burst'
  | 'blast'
  | 'click'
  | 'coin'
  | 'gather'
  | 'alarm'
  | 'death'
  | 'victory';

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private noiseBuf!: AudioBuffer;
  private engine: { osc: OscillatorNode; gain: GainNode; lfo: OscillatorNode; lfoGain: GainNode; filter: BiquadFilterNode } | null = null;
  private hiss: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private wind: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private lastPlayed = new Map<Sfx, number>();
  muted = false;

  constructor(muted: boolean) {
    this.muted = muted;
    const unlock = () => {
      this.start();
      if (this.ctx?.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      }
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  private start(): void {
    if (this.ctx) {
      void this.ctx.resume().catch(() => undefined);
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.8;
    this.sfxBus.connect(this.master);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Engine: a low sawtooth chugging through a lowpass, pulsed by an LFO (the piston beat).
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 42;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 2;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.05;
    lfo.connect(lfoGain).connect(gain.gain);
    osc.connect(filter).connect(gain).connect(this.master);
    osc.start();
    lfo.start();
    this.engine = { osc, gain, lfo, lfoGain, filter };

    // Steady steam hiss (louder near the red zone) and desert wind.
    this.hiss = this.loopNoise(3000, 'highpass', 0);
    const w = this.loopNoise(400, 'bandpass', 0.05);
    this.wind = { ...w, filter: w.filter };
  }

  private loopNoise(freq: number, type: BiquadFilterType, vol: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    return { src, gain, filter };
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }

  /** Continuous layers, called every frame. */
  update(speed: number, pressure: number, paused: boolean, night: number): void {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const e = this.engine;
    const running = paused ? 0 : 1;
    e.gain.gain.setTargetAtTime(running * (0.05 + Math.min(speed, 10) * 0.012), t, 0.2);
    e.osc.frequency.setTargetAtTime(38 + speed * 3, t, 0.3);
    e.lfo.frequency.setTargetAtTime(1.2 + speed * 0.45, t, 0.3);
    e.filter.frequency.setTargetAtTime(200 + speed * 30, t, 0.3);
    this.hiss!.gain.gain.setTargetAtTime(running * Math.max(0, (pressure - 70) / 30) * 0.06, t, 0.2);
    this.wind!.gain.gain.setTargetAtTime(running * (0.03 + night * 0.03), t, 0.5);
    this.wind!.filter.frequency.setTargetAtTime(300 + Math.sin(t * 0.3) * 120, t, 0.5);
  }

  play(name: Sfx): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    // Rate-limit very frequent sounds so a swarm doesn't turn into noise.
    const now = this.ctx.currentTime;
    const minGap = name === 'shot' || name === 'hit' ? 0.06 : name === 'gather' ? 0.2 : 0.02;
    if (now - (this.lastPlayed.get(name) ?? -1) < minGap) return;
    this.lastPlayed.set(name, now);
    switch (name) {
      case 'shot':
        this.noiseBurst(1800, 'bandpass', 0.18, 0.09, 1.5);
        this.tone(140, 60, 'square', 0.06, 0.08);
        break;
      case 'enemyShot':
        this.noiseBurst(900, 'bandpass', 0.15, 0.12, 2);
        break;
      case 'hit':
        this.tone(90, 40, 'triangle', 0.25, 0.18);
        this.noiseBurst(500, 'lowpass', 0.2, 0.15, 1);
        break;
      case 'kill':
        this.tone(320, 120, 'square', 0.05, 0.12);
        this.noiseBurst(2500, 'highpass', 0.06, 0.1, 1);
        break;
      case 'vent':
        this.noiseBurst(4000, 'highpass', 0.22, 1.1, 0.7);
        break;
      case 'blast':
        this.noiseBurst(2500, 'bandpass', 0.35, 1.3, 0.5);
        break;
      case 'burst':
        this.tone(60, 25, 'sine', 0.6, 0.9);
        this.noiseBurst(300, 'lowpass', 0.6, 1.2, 0.8);
        this.noiseBurst(3500, 'highpass', 0.25, 1.8, 0.6);
        break;
      case 'click':
        this.tone(900, 700, 'square', 0.04, 0.04);
        break;
      case 'coin':
        this.tone(1300, 1300, 'triangle', 0.08, 0.08);
        this.tone(1750, 1750, 'triangle', 0.07, 0.14, 0.06);
        break;
      case 'gather':
        this.tone(520, 380, 'triangle', 0.08, 0.1);
        break;
      case 'alarm':
        for (let i = 0; i < 3; i++) this.tone(660, 520, 'square', 0.06, 0.18, i * 0.24);
        break;
      case 'death':
        this.tone(330, 110, 'sawtooth', 0.08, 0.9);
        break;
      case 'victory':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 'triangle', 0.1, 0.35, i * 0.14));
        break;
    }
  }

  private tone(f0: number, f1: number, type: OscillatorType, vol: number, dur: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noiseBurst(freq: number, type: BiquadFilterType, vol: number, dur: number, q: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }
}
