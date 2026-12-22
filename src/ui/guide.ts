/**
 * การสอนด้วยการทำจริง ทีละท่า ไม่รู้จัก DOM: รับสิ่งที่เกิดขึ้นในฉาก แล้วบอกว่าตอนนี้ควรแสดงอะไร
 * ทำได้แล้วจึงไปท่าถัดไป ท่าที่ทำเองเป็นแล้วไม่สอนซ้ำ ไม่สนใจก็หายไปเอง
 */
export type Mode = 'hand' | 'touch' | 'mouse';
export type Lesson = 'hello' | 'light' | 'turn' | 'wind' | 'zoom' | 'ball' | 'snow';
export type Step = 'allow' | 'raise' | 'fist' | 'open' | 'hold' | 'toggle' | 'do';
export interface View { lesson: Lesson; step: Step; progress: number; done: boolean }

/** เวลาเป็น ms */
export const GUIDE = {
  order: ['light', 'turn', 'wind', 'zoom', 'ball', 'snow'] as Lesson[],
  /** ท่าที่ใช้กับภาพถ่ายได้ เมื่อไม่มีฉากสามมิติ */
  flat: ['light', 'zoom', 'snow'] as Lesson[],
  /** ไม่มีความคืบหน้านานเท่านี้ถือว่าไม่สนใจ ท่าแรกรอนานกว่า แล้วจุดไฟให้เลย */
  patience: 15000, gift: 22000,
  /** ค้างให้เห็นว่าทำได้แล้ว ก่อนหายไป */
  linger: 1000,
  /** เว้นให้ชมก่อนบอกท่าถัดไป หลังไฟติดเว้นนานกว่า */
  gap: 1600, afterLight: 2800,
  /** ไม่สนใจติดกันเท่านี้ เลิกสอน */
  misses: 2,
  /** ระยะหมุน (ครึ่งความสูงจอ) และการซูม (ลอการิทึม) ที่นับว่าทำเป็นแล้ว */
  need: { turn: 0.5, zoom: 0.28 },
} as const;

/** สิ่งที่ต้องรู้จากฉากและตัวรับคำสั่งทุกเฟรม */
export interface Scene {
  /** กำลังรอผู้ใช้อนุญาตกล้อง */ asking: boolean;
  /** รับคำสั่งจากมืออยู่ */ engaged: boolean;
  /** กำมืออยู่ */ fist: boolean;
  /** ความคืบหน้าของการแบมือเริ่ม การแตะค้างที่ต้น และท่าที่ต้องค้าง */ starting: number; pressing: number; dwelling: number;
  /** ไฟบนต้นถูกสั่งให้ติด และไล่ขึ้นไปแล้วกี่ส่วน 1 = ถึงดาว */ lit: boolean; climb: number;
  /** มีเอฟเฟกต์ใหญ่เล่นอยู่ อย่าเพิ่งขึ้นข้อความ */ busy: boolean;
  /** ตอนนี้เห็นแค่ภาพถ่าย สอนได้เฉพาะท่าใน GUIDE.flat ที่เหลือรอฉากสามมิติ */ flat: boolean;
}

export class Guide {
  mode: Mode = 'touch';
  /** จุดไฟให้เมื่อผู้ใช้ไม่ทำท่าแรก */
  ongift: () => void = () => {};
  /** จบการสอนโดยผู้ใช้เรียนครบ ข้าม หรือไม่สนใจ */
  onend: () => void = () => {};
  private queue: Lesson[] = [];
  private now: Lesson | null = null;
  private amount = 0; private wasLit = false; private sawDark = false;
  private since = 0; private best = 0; private nextAt = 0; private doneAt = 0; private misses = 0;
  private paused = false; private resumed = false; private clock = 0;

  get active() { return this.now !== null || this.queue.length > 0; }
  /** ท่าแรกยังไม่จบ */
  get first() { return this.now === 'light' || this.queue[0] === 'light'; }

  start(mode: Mode, lessons: readonly Lesson[] = GUIDE.order, delay = 0) {
    this.mode = mode; this.queue = [...lessons]; this.now = null; this.misses = 0; this.doneAt = 0;
    this.nextAt = this.clock + delay; this.paused = false;
  }
  setMode(mode: Mode) { if (mode === this.mode) return; this.mode = mode; this.since = this.clock; this.best = 0; this.amount = 0; }
  /** เหลือเฉพาะท่าเหล่านี้ ท่าที่กำลังสอนอยู่แต่ใช้ไม่ได้แล้วข้ามไป */
  keep(lessons: readonly Lesson[]) {
    this.queue = this.queue.filter((l) => l === 'hello' || lessons.includes(l));
    if (this.now && this.now !== 'hello' && !lessons.includes(this.now)) { this.now = null; this.nextAt = this.clock + GUIDE.gap; }
  }
  /** หยุดเงียบ ๆ เช่น กล้องถูกตัด ไม่นับว่าเรียนจบ */
  stop() { this.queue = []; this.now = null; }
  skip() { if (!this.active) return; this.stop(); this.onend(); }
  /** กลับมาจากพัก ไฟอาจถูกจุดให้ระหว่างนั้น จึงไม่นับว่าผู้ใช้ทำเอง */
  pause(on: boolean) { if (this.paused === on) return; this.paused = on; this.since = this.clock; this.resumed = !on; }

  /** ผู้ใช้ทำท่านี้ amount ใช้กับท่าที่ต้องสะสม */
  did(lesson: Lesson, amount = 1) {
    if (lesson === 'light') {
      // จุดไฟเองก่อนถูกสอน ปล่อยให้ดูไฟไล่ขึ้น แล้วไปท่าถัดไป ส่วนระหว่างสอนรอให้ไฟไล่ถึงดาวก่อน
      if (!this.now && this.queue[0] === 'light') { this.queue.shift(); this.nextAt = this.clock + GUIDE.afterLight; }
      return;
    }
    if (this.doneAt && this.now === lesson) return;
    if (this.now === lesson) { this.amount += amount; if (this.amount >= 1) this.finish(); return; }
    // ทำเป็นเองแล้วก่อนถึงคิว ไม่ต้องสอน แต่ยังไม่นับระหว่างท่าแรก เพราะมือมักขยับไปมา
    if (!this.first && amount >= 1) this.queue = this.queue.filter((l) => l !== lesson);
  }

  private finish() { this.doneAt = this.clock; this.best = 1; this.misses = 0; }

  tick(now: number, s: Scene): View | null {
    this.clock = now;
    if (this.paused) return null;
    if (!this.now) {
      if (!this.queue.length || now < this.nextAt || (s.busy && this.queue[0] !== 'light')) return null;
      const k = this.queue.findIndex((l) => !s.flat || l === 'hello' || GUIDE.flat.includes(l));
      if (k < 0) return null;
      this.now = this.queue.splice(k, 1)[0]!;
      this.since = now; this.best = 0; this.amount = 0; this.doneAt = 0; this.wasLit = s.lit; this.sawDark = !s.lit;
    }
    if (this.resumed) { this.resumed = false; this.wasLit = s.lit; this.sawDark = !s.lit; }
    const lesson = this.now, view = this.look(lesson, s);
    if (this.doneAt) {
      if (now - this.doneAt > GUIDE.linger) {
        this.now = null; this.nextAt = now + (lesson === 'light' ? GUIDE.afterLight : GUIDE.gap);
        if (!this.queue.length) this.onend();
        return null;
      }
      return { ...view, progress: 1, done: true };
    }
    if (view.progress > this.best + 0.02) { this.best = view.progress; this.since = now; }
    if (s.asking) this.since = now;
    if (now - this.since > (lesson === 'light' ? GUIDE.gift : GUIDE.patience)) { this.give(lesson, now); return null; }
    return view;
  }

  private give(lesson: Lesson, now: number) {
    this.now = null; this.nextAt = now + GUIDE.afterLight;
    if (lesson === 'light') this.ongift();
    if (++this.misses >= GUIDE.misses || !this.queue.length) { this.queue = []; this.onend(); }
  }

  private look(lesson: Lesson, s: Scene): View {
    const at = (step: Step, progress: number): View => ({ lesson, step, progress: Math.min(1, Math.max(0, progress)), done: false });
    if (!s.lit) this.sawDark = true;
    const hand = this.mode === 'hand';
    if (lesson === 'hello') {
      if (!this.doneAt && s.engaged) this.finish();
      return at(s.asking ? 'allow' : 'raise', s.starting);
    }
    if (lesson === 'light') {
      const rising = this.sawDark && s.lit;
      if (!this.doneAt && rising && s.climb >= 1) this.finish();
      if (hand) {
        if (s.asking) return at('allow', 0);
        if (rising) return at('open', s.climb);
        if (s.fist) return at('open', 0);
        return s.engaged ? at('fist', 0) : at('raise', s.starting);
      }
      // เปิดดูวิธีเล่นซ้ำขณะไฟติดอยู่: แตะค้างครั้งเดียวก็ถือว่าทำเป็น
      if (this.wasLit) { if (!this.doneAt && !s.lit) this.finish(); return at('toggle', s.pressing); }
      return at('hold', rising ? 0.35 + 0.65 * s.climb : 0.35 * s.pressing);
    }
    if (hand && s.asking) return at('allow', 0);
    return at('do', lesson === 'snow' ? Math.max(this.amount, s.dwelling) : this.amount);
  }
}
