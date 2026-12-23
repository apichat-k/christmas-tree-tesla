import { arrange, SONGS } from './score';
import { Synth, type Cue } from './synth';

const LEVEL = { music: 0.62, effects: 0.9 };
/** ตั้งโน้ตล่วงหน้าเท่านี้ (วินาที) หน้าเว็บสะดุดเพลงก็ไม่สะดุด */
const AHEAD = 2.5;
/** เสียงเดียวกันเกิดถี่กว่านี้ (ms) ให้ข้าม */
const APART: Partial<Record<Cue, number>> = { hello: 5000, turn: 110, zoom: 70, wind: 250, drop: 200, snow: 1500 };
type Part = 'music' | 'effects';
const key = (p: Part) => `tree.${p}`;
const saved = (p: Part) => { try { return localStorage.getItem(key(p)) !== '0'; } catch { return true; } };

/**
 * เพลงและเสียงเอฟเฟกต์ เปิดปิดแยกกันและจำไว้คราวหน้า
 * เบราว์เซอร์ให้มีเสียงได้หลังผู้ใช้กดครั้งแรกเท่านั้น ก่อนหน้านั้นทุกอย่างเงียบโดยไม่มีข้อผิดพลาด
 */
export class Sound {
  on: Record<Part, boolean> = { music: saved('music'), effects: saved('effects') };
  onchange: () => void = () => {};
  /** เสียงเริ่มเดินครั้งแรก */
  onstart: () => void = () => {};
  private ctx: AudioContext | undefined; private synth: Synth | undefined;
  private wanted = false; private begun = false;
  private song = 0; private at = 0; private base = 0; private piece = arrange(SONGS[0]!);
  private last: Partial<Record<Cue, number>> = {};

  constructor() {
    for (const e of ['pointerup', 'click', 'keydown'] as const) addEventListener(e, () => this.wake(), { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx?.suspend(); else this.wake(); });
    addEventListener('pagehide', () => void this.ctx?.suspend());
  }

  /** พ้นหน้าเปิดแล้ว มีเสียงได้ */
  start() { this.wanted = true; this.wake(); }
  toggle(p: Part) {
    this.on[p] = !this.on[p];
    try { localStorage.setItem(key(p), this.on[p] ? '1' : '0'); } catch { /* โหมดส่วนตัว */ }
    this.level(p);
    this.wake(); this.onchange();
    if (p === 'effects' && this.on.effects) this.cue('hello');
  }
  get running() { return this.ctx?.state === 'running'; }

  private get any() { return this.on.music || this.on.effects; }
  private wake() {
    if (!this.wanted || !this.any || document.hidden) return;
    if (!this.ctx) {
      // ต้องมีการกดจริงก่อน ไม่อย่างนั้นเบราว์เซอร์จะเตือนใน console
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      try { this.ctx = new AudioContext({ latencyHint: 'interactive' }); this.synth = new Synth(this.ctx); } catch { this.wanted = false; return; }
      this.level('music'); this.level('effects');
      this.ctx.onstatechange = () => { if (this.running && !this.begun) { this.begun = true; this.onstart(); } };
      setInterval(() => this.feed(), 400);
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    this.feed();
  }

  private level(p: Part) {
    const c = this.ctx, s = this.synth;
    if (!c || !s) return;
    s[p].gain.setTargetAtTime(this.on[p] ? LEVEL[p] : 0, c.currentTime, this.on[p] ? 0.25 : 0.06);
    // ปิดทั้งคู่แล้วพักเครื่องเสียง ไม่กินแรงเครื่อง
    if (!this.any) setTimeout(() => { if (!this.any) void this.ctx?.suspend(); }, 500);
  }

  /** ตั้งโน้ตของช่วงถัดไป */
  private feed() {
    const c = this.ctx, s = this.synth;
    if (!c || !s || !this.on.music || !this.wanted) return;
    // เพิ่งเริ่ม หรือปิดเพลงไปนาน: เล่นต่อจากโน้ตที่ค้างไว้
    const next = this.piece.notes[this.at];
    if (next && this.base + next.t < c.currentTime) this.base = c.currentTime + 0.35 - next.t;
    for (;;) {
      const n = this.piece.notes[this.at];
      if (!n) {
        this.base += this.piece.length + 4.5; this.song = (this.song + 1) % SONGS.length; this.at = 0; this.piece = arrange(SONGS[this.song]!);
        continue;
      }
      if (this.base + n.t > c.currentTime + AHEAD) return;
      s.play({ ...n, level: n.level * (0.9 + Math.random() * 0.2) }, this.base + n.t + Math.random() * 0.012);
      this.at++;
    }
  }

  cue(name: Cue, v = 0) {
    const c = this.ctx, s = this.synth;
    if (!c || !s || !this.on.effects || c.state !== 'running') return;
    const now = performance.now();
    if (now - (this.last[name] ?? -1e9) < (APART[name] ?? 0)) return;
    this.last[name] = now;
    s.cues[name](c.currentTime + 0.01, v);
  }
}
