import type { Commands, Hits } from '../show/commands';
import { CircleTrace } from './circle';

/** ค่าทั้งหมดของการแตะ ระยะเป็น CSS px เวลาเป็น ms ความเร็วเป็น px/ms */
export const TOUCH = {
  /** ขยับเกินนี้คือลาก ไม่ใช่แตะ */
  slop: 10,
  /** ครบเวลาค้างแล้วขยับเกินนี้ คือกำลังลากช้า ๆ ไม่ใช่แตะค้าง */
  still: 5,
  hold: 450,
  tap: 320,
  double: 340, doubleSlop: 44,
  /** ความเร็วปลายการปัดที่ถือว่าเรียกลม และที่ลมแรงสุด */
  flick: 1.15, flickMax: 4.2, window: 90,
  /** เวลาค้างที่นับได้มากสุดต่อหนึ่งเฟรม */
  frame: 80,
  twoHold: 800, twoSlop: 14, twoScale: 0.06,
  circle: 90,
} as const;

interface Finger { x: number; y: number; x0: number; y0: number; t0: number }
type Mode = 'idle' | 'press' | 'drag' | 'hero' | 'two' | 'spent';

/**
 * ตีความนิ้วและเมาส์เป็นคำสั่ง ไม่ผูกกับ DOM: รับพิกัด CSS px กับเวลา แล้วเรียก Commands
 * ต้องเรียก tick() ทุกเฟรมเพื่อจับเวลาการแตะค้าง
 */
export class Touch {
  private fingers = new Map<number, Finger>();
  private mode: Mode = 'idle';
  private trail: { x: number; y: number; t: number }[] = [];
  private circle = new CircleTrace(TOUCH.circle);
  private lastTap = { x: 0, y: 0, t: -1e9 };
  private pinch = { d: 1, y: 0, d0: 1, x0: 0, y0: 0, still: false };
  private held = 0; private ticked = 0;
  private w = 1; private h = 1;

  constructor(private readonly cmd: Commands & Hits) {}
  resize(w: number, h: number) { this.w = w; this.h = h; }

  /** ความคืบหน้า 0–1 ของการแตะค้างที่ต้น และของการแตะค้างสองนิ้ว */
  get pressing() {
    const f = this.mode === 'press' && !this.cmd.holding ? this.fingers.values().next().value : undefined;
    return f && this.cmd.onTree(this.sx(f.x), this.sy(f.y)) ? Math.min(1, this.held / TOUCH.hold) : 0;
  }
  get dwelling() { return this.mode === 'two' && this.pinch.still ? Math.min(1, this.held / TOUCH.twoHold) : 0; }

  private sx(x: number) { return (x - this.w / 2) / (this.h / 2); }
  private sy(y: number) { return (this.h / 2 - y) / (this.h / 2); }
  private light(x: number, y: number) { this.cmd.light(this.sx(x), this.sy(y)); }

  down(id: number, x: number, y: number, t: number) {
    this.held = 0;
    this.fingers.set(id, { x, y, x0: x, y0: y, t0: t });
    if (this.fingers.size === 1) {
      this.mode = 'press';
      this.trail = [{ x, y, t }];
      this.circle.reset();
      this.light(x, y);
    } else if (this.fingers.size === 2 && this.mode !== 'spent') {
      if (this.mode === 'drag') this.cmd.release();
      this.mode = 'two';
      const [a, b] = this.pair(), d = Math.hypot(a.x - b.x, a.y - b.y) || 1, x0 = (a.x + b.x) / 2, y0 = (a.y + b.y) / 2;
      this.pinch = { d, d0: d, y: y0, x0, y0, still: true };
    }
  }

  move(id: number, x: number, y: number, t: number) {
    const f = this.fingers.get(id);
    if (!f) return;
    const dx = x - f.x, dy = y - f.y;
    f.x = x; f.y = y;
    if (this.mode === 'two') return this.moveTwo();
    if (this.fingers.size !== 1) return;
    this.light(x, y);
    this.trail.push({ x, y, t });
    while (this.trail.length > 2 && t - this.trail[0]!.t > TOUCH.window) this.trail.shift();
    if (this.mode === 'press' && Math.hypot(x - f.x0, y - f.y0) > TOUCH.slop) {
      this.startDrag(f);
    }
    if (this.mode === 'drag') {
      this.cmd.turn(dx / (this.h / 2));
      this.cmd.lift(dy / (this.h / 2));
      if (this.circle.add(x, y, t)) { this.cmd.release(true); this.cmd.ribbon(); this.mode = 'spent'; }
    }
  }

  up(id: number, x: number, y: number, t: number) {
    const f = this.fingers.get(id);
    if (!f) return;
    this.fingers.delete(id);
    if (this.mode === 'press' && t - f.t0 < TOUCH.hold) this.tap(x, y, t);
    else if (this.mode === 'drag' || this.mode === 'hero') this.letGo(x, y, t);
    this.mode = this.fingers.size ? 'spent' : 'idle';
    if (!this.fingers.size) this.cmd.lightOff();
  }

  cancel() {
    if (this.mode === 'drag') this.cmd.release();
    this.fingers.clear();
    this.mode = 'idle';
    this.cmd.lightOff();
  }

  /**
   * ตรวจการแตะค้าง นับเฉพาะเวลาที่เฟรมเดินจริง ไม่ใช้นาฬิกาตรง ๆ
   * เพราะถ้าเครื่องสะดุดครึ่งวินาที การปัดเร็วที่ยังค้างอยู่ในคิวจะถูกเข้าใจผิดเป็นแตะค้าง
   */
  tick(t: number) {
    this.held += Math.max(0, Math.min(t - this.ticked, TOUCH.frame));
    this.ticked = t;
    if (this.mode === 'press') {
      const f = this.fingers.values().next().value;
      if (!f || this.held < TOUCH.hold || this.cmd.holding) return;
      if (Math.hypot(f.x - f.x0, f.y - f.y0) > TOUCH.still) this.startDrag(f);
      else if (this.cmd.onTree(this.sx(f.x), this.sy(f.y))) { this.cmd.lamps(); this.mode = 'spent'; }
    } else if (this.mode === 'two' && this.pinch.still && this.held >= TOUCH.twoHold) { this.cmd.snow(); this.pinch.still = false; }
  }

  private startDrag(f: Finger) {
    this.mode = this.cmd.holding ? 'hero' : 'drag';
    if (this.mode === 'drag') { this.cmd.grab(); this.circle.add(f.x0, f.y0, f.t0); }
  }

  private pair(): [Finger, Finger] { const [a, b] = [...this.fingers.values()]; return [a!, b!]; }

  private moveTwo() {
    const [a, b] = this.pair(), p = this.pinch;
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    if (Math.abs(Math.log(d / p.d0)) > TOUCH.twoScale || Math.hypot(x - p.x0, y - p.y0) > TOUCH.twoSlop) p.still = false;
    if (!p.still) { this.cmd.zoom(d / p.d, this.sy(y)); this.cmd.lift((y - p.y) / (this.h / 2)); }
    p.d = d; p.y = y;
  }

  private tap(x: number, y: number, t: number) {
    const sx = this.sx(x), sy = this.sy(y), again = t - this.lastTap.t < TOUCH.double && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < TOUCH.doubleSlop;
    this.lastTap = { x, y, t: -1e9 };
    if (this.cmd.holding) { if (!this.cmd.pick(sx, sy)) this.cmd.drop(); return; }
    if (this.cmd.pick(sx, sy)) return;
    if (this.cmd.onStar(sx, sy)) { this.cmd.star(); return; }
    if (!this.cmd.onTree(sx, sy)) return;
    if (again) this.cmd.heart(); else this.lastTap.t = t;
  }

  private letGo(x: number, y: number, t: number) {
    const a = this.trail.find((p) => t - p.t <= TOUCH.window) ?? { x, y, t }, dt = Math.max(8, t - a.t);
    const vx = (x - a.x) / dt, vy = (y - a.y) / dt, v = Math.hypot(vx, vy), fast = v > TOUCH.flick;
    if (this.mode === 'drag') this.cmd.release(fast);
    if (fast) this.cmd.wind(vx, -vy, 0.35 + 0.65 * Math.min(1, (v - TOUCH.flick) / (TOUCH.flickMax - TOUCH.flick)));
  }
}
