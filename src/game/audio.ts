// Optional local block sounds use the user's own audio pack. If it is absent,
// block sounds fall back to the synthesized WebAudio effects below.
const BLOCK_AUDIO = {
  gravel: "/sounds/gravel-4.mp3",
  stone: "/sounds/stone-6.mp3",
  stoneBreak: "/sounds/stone-1.mp3",
  wood: "/sounds/wood-4.mp3",
  grass: "/sounds/grass-4.mp3",
};

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private rainGain: GainNode | null = null;
  private audioPool = new Map<string, HTMLAudioElement[]>();
  volume = 0.6;

  private ensure() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return this.ctx;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
    } catch {
      return null;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // rain bed
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 3500;
    f.Q.value = 0.4;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    src.connect(f).connect(this.rainGain).connect(this.master);
    src.start();
    return this.ctx;
  }
  unlock() {
    this.ensure();
  }
  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
    for (const pool of this.audioPool.values()) for (const audio of pool) audio.volume = Math.max(0, Math.min(1, v * 0.72));
  }

  private playBlockAudio(kind: keyof typeof BLOCK_AUDIO) {
    let pool = this.audioPool.get(kind);
    if (!pool) {
      pool = Array.from({ length: 3 }, () => {
        const audio = new Audio(BLOCK_AUDIO[kind]);
        audio.preload = "auto";
        audio.volume = Math.max(0, Math.min(1, this.volume * 0.72));
        return audio;
      });
      this.audioPool.set(kind, pool);
    }
    const audio = pool.find((item) => item.paused || item.ended) ?? pool[0];
    audio.currentTime = 0;
    void audio.play().catch(() => this.playBlockSynth(kind));
  }
  private playBlockSynth(kind: keyof typeof BLOCK_AUDIO) {
    switch (kind) {
      case "gravel": this.burst(0.11, "bandpass", 850, 0.36, 1.4); break;
      case "stone": this.burst(0.09, "lowpass", 520, 0.38); this.tone(170, 90, 0.08, "square", 0.06); break;
      case "stoneBreak": this.burst(0.16, "lowpass", 880, 0.52); this.tone(190, 55, 0.12, "square", 0.08); break;
      case "wood": this.burst(0.1, "bandpass", 380, 0.34, 1.8); this.tone(240, 130, 0.08, "triangle", 0.07); break;
      case "grass": this.burst(0.06, "highpass", 1500, 0.16, 0.8); break;
    }
  }
  setRain(level: number) {
    if (this.rainGain && this.ctx) this.rainGain.gain.setTargetAtTime(level * 0.12, this.ctx.currentTime, 0.5);
  }

  private burst(dur: number, type: BiquadFilterType, freq: number, gain: number, q = 1, delay = 0) {
    const c = this.ensure();
    if (!c || !this.master || !this.noise) return;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    const t = c.currentTime + delay;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }
  private tone(f0: number, f1: number, dur: number, type: OscillatorType, gain: number, delay = 0) {
    const c = this.ensure();
    if (!c || !this.master) return;
    const o = c.createOscillator();
    o.type = type;
    const t = c.currentTime + delay;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  play(name: string) {
    switch (name) {
      case "step-gravel": this.playBlockAudio("gravel"); break;
      case "step-stone": this.playBlockAudio("stone"); break;
      case "step-wood": this.playBlockAudio("wood"); break;
      case "step-grass": this.playBlockAudio("grass"); break;
      case "break-gravel": this.playBlockAudio("gravel"); break;
      case "break-stone": this.playBlockAudio("stoneBreak"); break;
      case "break-wood": this.playBlockAudio("wood"); break;
      case "break-grass": this.playBlockAudio("grass"); break;
      case "place-grass": this.playBlockAudio("grass"); break;
      case "break": this.burst(0.14, "lowpass", 1100, 0.7); this.tone(140, 60, 0.1, "square", 0.08); break;
      case "place": this.burst(0.07, "lowpass", 700, 0.5); this.tone(180, 90, 0.08, "sine", 0.3); break;
      case "step": this.burst(0.05, "lowpass", 480, 0.18); break;
      case "hit": this.burst(0.09, "bandpass", 1400, 0.6, 2); this.tone(240, 110, 0.1, "square", 0.12); break;
      case "hurt": this.tone(320, 110, 0.28, "sawtooth", 0.25); this.burst(0.1, "lowpass", 900, 0.3); break;
      case "eat": for (let i = 0; i < 3; i++) this.burst(0.06, "bandpass", 1800, 0.5, 3, i * 0.12); break;
      case "pickup": this.tone(600, 1300, 0.09, "sine", 0.18); break;
      case "explode": this.burst(0.9, "lowpass", 420, 1.2); this.tone(90, 30, 0.7, "sine", 0.7); break;
      case "hiss": this.burst(1.2, "highpass", 2400, 0.35, 0.5); break;
      case "arrow": this.burst(0.12, "highpass", 2200, 0.35); break;
      case "click": this.tone(900, 700, 0.04, "square", 0.08); break;
      case "thunder": this.burst(2.4, "lowpass", 260, 1.0); this.tone(70, 35, 1.5, "sine", 0.4); break;
      case "splash": this.burst(0.25, "bandpass", 1200, 0.5, 0.7); break;
      case "craft": this.tone(500, 800, 0.08, "triangle", 0.2); this.tone(800, 1100, 0.08, "triangle", 0.2, 0.08); break;
      case "die": this.tone(260, 40, 0.9, "sawtooth", 0.3); break;
    }
  }
}
export const sfx = new Sfx();
