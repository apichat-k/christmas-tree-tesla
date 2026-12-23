import { hertz, scale, type Note } from './score';

/** เสียงทุกชนิดสร้างจากคลื่นพื้นฐานตอนเล่น ไม่มีไฟล์เสียง ใช้ได้กับทั้งเสียงสดและ OfflineAudioContext ตอนตรวจงาน */
export class Synth {
  readonly music: GainNode; readonly effects: GainNode;
  private duck: GainNode; private hall: GainNode; private noise: AudioBuffer;

  constructor(private readonly ctx: BaseAudioContext) {
    const c = ctx, out = c.createDynamicsCompressor();
    out.threshold.value = -10; out.knee.value = 8; out.ratio.value = 8; out.attack.value = 0.004; out.release.value = 0.2;
    out.connect(c.destination);
    this.music = c.createGain(); this.effects = c.createGain(); this.duck = c.createGain(); this.hall = c.createGain();
    this.music.gain.value = this.effects.gain.value = 0;
    const room = c.createConvolver(); room.buffer = this.room(2.3);
    this.music.connect(this.duck);
    for (const b of [this.duck, this.effects]) { b.connect(out); b.connect(this.hall); }
    this.hall.gain.value = 0.42; this.hall.connect(room); room.connect(out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  /** เสียงก้องของห้องสตูดิโอ: เสียงซ่าที่จางลง และทุ้มลงเรื่อย ๆ */
  private room(seconds: number) {
    const rate = this.ctx.sampleRate, n = Math.floor(rate * seconds), b = this.ctx.createBuffer(2, n, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let low = 0;
      for (let i = 0; i < n; i++) { const t = i / n, k = 0.55 * (1 - t) ** 2 + 0.04; low += (Math.random() * 2 - 1 - low) * k; d[i] = low * Math.exp(-6.2 * t) * Math.min(1, i / (rate * 0.012)); }
    }
    return b;
  }

  private pan(at: number, to: AudioNode) { const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, at)); p.connect(to); return p; }
  /** เสียงเดียวที่ดังแล้วจาง */
  private tone(type: OscillatorType, f: number, t: number, level: number, attack: number, decay: number, to: AudioNode) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + attack); g.gain.exponentialRampToValueAtTime(level * 0.001, t + attack + decay);
    o.connect(g); g.connect(to); o.start(t); o.stop(t + attack + decay + 0.02);
    return o;
  }

  // ------------------------------------------------------------ เครื่องดนตรี
  /** กล่องดนตรี: เสียงนุ่ม มีประกายโลหะสั้น ๆ ตอนตี */
  private box(m: number, t: number, level: number, to: AudioNode) {
    const f = hertz(m), long = 2.3 * Math.min(1.3, 520 / f + 0.45);
    this.tone('sine', f, t, level, 0.004, long, to); this.tone('sine', f * 2.003, t, level * 0.16, 0.003, long * 0.45, to); this.tone('sine', f * 5.4, t, level * 0.07, 0.002, 0.16, to);
  }
  /** แก้ว: ฮาร์มอนิกไม่ลงตัวเหมือนเคาะลูกแก้วบาง */
  private glass(m: number, t: number, level: number, pan = 0, long = 1.5) {
    const f = hertz(m), to = this.pan(pan, this.effects);
    ([[1, 1, 1], [2.32, 0.3, 0.55], [4.25, 0.12, 0.28], [6.63, 0.05, 0.12]] as const).forEach(([k, a, d]) => { if (f * k < 15000) this.tone('sine', f * k, t, level * a, 0.003, long * d, to); });
  }
  private pluck(m: number, t: number, level: number, to: AudioNode) {
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(500, t + 0.5); f.connect(to);
    this.tone('triangle', hertz(m), t, level, 0.006, 1.2, f);
  }
  private pad(m: number, t: number, length: number, level: number, to: AudioNode) {
    const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 820; f.connect(g); g.connect(to);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + Math.min(0.9, length * 0.45)); g.gain.setValueAtTime(level, t + length); g.gain.linearRampToValueAtTime(0, t + length + 1.1);
    for (const cents of [-5, 5]) { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = hertz(m); o.detune.value = cents; o.connect(f); o.start(t); o.stop(t + length + 1.15); }
  }
  /** เสียงลม: เสียงซ่าผ่านตัวกรองที่กวาดขึ้นแล้วลง */
  private air(t: number, long: number, level: number, low: number, high: number, q: number, from = 0, to = 0) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = this.pan(from, this.effects), peak = t + long * 0.32;
    s.buffer = this.noise; s.loop = true;
    f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(low, t); f.frequency.exponentialRampToValueAtTime(high, peak); f.frequency.exponentialRampToValueAtTime(low * 0.8, t + long);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, peak); g.gain.exponentialRampToValueAtTime(level * 0.002, t + long);
    p.pan.setValueAtTime(from, t); p.pan.linearRampToValueAtTime(to, t + long * 0.8);
    s.connect(f); f.connect(g); g.connect(p); s.start(t, Math.random()); s.stop(t + long + 0.02);
  }

  play(n: Note, t: number) {
    const to = this.music;
    if (n.kind === 'tune') this.box(n.note, t, 0.17 * n.level, to);
    else if (n.kind === 'pluck') this.pluck(n.note, t, 0.05 * n.level, to);
    else if (n.kind === 'bass') this.tone('sine', hertz(n.note), t, 0.12 * n.level, 0.05, Math.min(3, n.length * 1.3), to);
    else this.pad(n.note, t, n.length, 0.02 * n.level, to);
  }

  /** เพลงหลบให้เอฟเฟกต์ใหญ่ แล้วกลับมาเอง */
  private step(t: number, long: number, level = 0.45) {
    const g = this.duck.gain;
    g.cancelScheduledValues(t); g.setTargetAtTime(level, t, 0.15); g.setTargetAtTime(1, t + long, 0.7);
  }

  // ------------------------------------------------------------ เสียงของแต่ละท่า v คือค่าที่ฉากส่งมา
  readonly cues = {
    /** ระบบเห็นมือแล้ว */
    hello: (t: number) => { this.glass(scale(3), t, 0.06, -0.1, 1); this.glass(scale(5), t + 0.11, 0.08, 0.1, 1.3); },
    /** ไฟไล่ขึ้นหรือลงถึงขั้นที่ v จากโคน */
    lamp: (t: number, v: number) => this.glass(scale(v), t, 0.1 + v * 0.004, v % 2 ? 0.3 : -0.3, 1.5),
    dark: (t: number, v: number) => this.pluck(scale(v) - 12, t, 0.16, this.effects),
    /** ไฟถึงดาว */
    starlit: (t: number) => [10, 12, 13, 15].forEach((k, i) => this.glass(scale(k), t + i * 0.045, 0.11, (i - 1.5) * 0.3, 2.8)),
    /** v = ความแรง เครื่องหมายคือทิศ */
    wind: (t: number, v: number) => {
      const s = Math.min(1, Math.abs(v)), d = Math.sign(v) || 1;
      this.air(t, 1.5 + s, 0.7 * s + 0.2, 260, 620 + 500 * s, 0.8, -0.7 * d, 0.7 * d); this.air(t + 0.1, 1.3 + s, 0.12 * s, 2600, 5200, 0.6, -0.5 * d, 0.6 * d);
      for (let i = 0; i < 4; i++) this.glass(scale(10 + Math.floor(Math.random() * 6)), t + 0.25 + Math.random() * 0.9, 0.022 * s, Math.random() * 1.4 - 0.7, 0.7);
    },
    snow: (t: number) => {
      this.air(t, 5, 0.05, 1800, 3200, 0.5, -0.4, 0.4);
      for (let i = 0; i < 18; i++) this.glass(scale(17 - Math.floor(i / 3) + Math.floor(Math.random() * 3)), t + i * 0.27 + Math.random() * 0.12, 0.11 * (1 - i / 26), Math.random() * 1.6 - 0.8, 1.4);
    },
    star: (t: number) => {
      this.step(t, 4.2);
      const c = this.ctx, g = c.createGain(), wob = c.createOscillator(), deep = c.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.9); g.gain.setValueAtTime(1, t + 3.4); g.gain.linearRampToValueAtTime(0, t + 5.6); g.connect(this.effects);
      // ประกายสั่นเบา ๆ เหมือนลำแสงระยิบ
      const shimmer = c.createGain(); shimmer.gain.value = 0.8; wob.frequency.value = 5.2; deep.gain.value = 0.2; wob.connect(deep); deep.connect(shimmer.gain); shimmer.connect(g); wob.start(t); wob.stop(t + 5.7);
      ([[53, 0.07], [65, 0.05], [72, 0.045], [77, 0.04], [81, 0.03], [84, 0.022], [89, 0.014]] as const).forEach(([m, a], i) => { const o = c.createOscillator(); o.frequency.value = hertz(m); o.detune.value = i % 2 ? 4 : -4; const k = c.createGain(); k.gain.value = a; o.connect(k); k.connect(shimmer); o.start(t); o.stop(t + 5.7); });
      for (let i = 0; i < 10; i++) this.glass(scale(5 + i), t + 0.07 * i, 0.06, i * 0.12 - 0.55, 1.8);
    },
    ribbon: (t: number) => {
      this.step(t, 3.4);
      for (let i = 0; i < 24; i++) { const k = i / 23; this.glass(scale(2 + Math.round(k * 13) + (i % 3 === 1 ? 2 : 0)), t + 2.6 * k, 0.055 + 0.025 * k, Math.sin(k * 15) * 0.8, 1.1); }
      this.cues.starlit(t + 2.62);
    },
    heart: (t: number) => {
      this.step(t, 4.4);
      [53, 60, 65, 69, 72].forEach((m) => this.pad(m, t + 0.2, 3.6, 0.05, this.effects));
      [0, 2, 3, 5, 7, 8, 10].forEach((k, i) => this.glass(scale(k + 3), t + 0.3 + i * 0.16, 0.075, Math.cos(i * 0.9) * 0.6, 1.7));
    },
    /** หัวใจเต้นหนึ่งครั้ง ตึก–ตัก */
    beat: (t: number) => [[0, 0.5], [0.17, 0.34]].forEach(([d, a]) => { const o = this.tone('sine', 92, t + d!, a!, 0.012, 0.34, this.effects); o.frequency.exponentialRampToValueAtTime(48, t + d! + 0.16); }),
    pick: (t: number) => { this.glass(scale(9), t, 0.16, 0, 2.6); this.glass(scale(12), t + 0.06, 0.05, 0.1, 1.6); },
    drop: (t: number) => { this.glass(scale(7), t, 0.08, 0, 1.4); this.glass(scale(5), t + 0.09, 0.06, 0, 1.2); },
    /** ต้นหมุนไปอีกช่วง: ของแขวนกระทบกันแผ่ว ๆ */
    turn: (t: number, v: number) => this.glass(scale(11 + Math.floor(Math.random() * 5)), t, 0.026, Math.sign(v) * 0.4, 0.6),
    /** ซูมผ่านขั้นที่ v */
    zoom: (t: number, v: number) => this.pluck(scale(3 + v), t, 0.13, this.effects),
  };
}
export type Cue = keyof Synth['cues'];
