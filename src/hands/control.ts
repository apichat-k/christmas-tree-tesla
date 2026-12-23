import type { Commands, Hits } from '../show/commands';
import { CircleTrace } from '../input/circle';
import { OneEuro } from './filter';
import { classify, isHeart, others, readHand, type Hand, type Pose } from './pose';
import type { HandSample } from './recognizer';
import { HANDS } from './tuning';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const { time: T, zone: Z, move: M, pick: P, zoom: Z2 } = HANDS;
const HOLD: Record<Exclude<Pose, 'none'>, number> = { open: T.open, fist: T.fist, pinch: T.pinch, two: T.two, point: T.point };

interface Move { x: number; y: number; dx: number; speed: number; span: number }

/**
 * เดินค่าที่มาเป็นขั้นราว 12 ครั้ง/วิ ให้ต่อเนื่องทุกเฟรมภาพ
 * เดาล่วงหน้าตามความเร็วล่าสุด ค่าจึงไม่หยุดรอผลครั้งถัดไป และตามมือเกือบทัน
 */
class Glide {
  to = 0;
  private s = 0; private v = 0; private speed = 0; private age = 0; private span = 80;
  /** ผลใหม่ เลื่อนจากเดิม d ในเวลา span ms */
  next(d: number, span: number) { this.to += d; this.speed += (d / (span / 1000) - this.speed) * 0.35; this.age = 0; this.span = span; }
  stop() { this.s = this.to; this.v = this.speed = 0; }
  /** เริ่มเดินจากจุดนี้ */
  from(at: number) { this.s = at; this.v = 0; }
  step(ms: number, most: number) {
    const was = this.s, W = M.glide;
    for (let left = ms; left > 0; left -= 8) {
      const dt = Math.min(8, left) / 1000;
      this.age += dt * 1000;
      const late = this.age > this.span * 1.5, ahead = (this.speed * Math.min(this.age, this.span * 1.2) * M.lead) / 1000;
      if (late) this.speed *= 1 - 9 * dt;
      this.v += (W * W * (this.to + ahead - this.s) + 2 * W * (this.speed * M.lead - this.v)) * dt;
      this.v = clamp(this.v, -most, most);
      this.s += this.v * dt;
    }
    return this.s - was;
  }
}

interface Past { t: number; hand: Hand; x: number; y: number }

/**
 * แปลมือเป็นชุดคำสั่งกลาง ไม่รู้จักกล้องและไม่รู้จักการเรนเดอร์
 * frame() เรียกเมื่อมีผลจับมือใหม่ (12–20 ครั้ง/วิ)  tick() เรียกทุกเฟรมภาพเพื่อเดินค่าให้ลื่น
 */
export class HandControl {
  mirrored: boolean = HANDS.camera.mirrored;
  private aspect = 1.6;
  private last = 0;

  // การเริ่มรับและเลิกรับ
  private on = false;
  private cand: { hand: Hand; held: number; misses: number } | null = null;
  private seen = 0; private startY = 0; private lowT = 0; private blockedTill = 0;

  // ท่าปัจจุบัน และท่าที่กำลังรอให้ค้างครบ
  private state: Pose = 'none'; private next: Pose = 'none'; private nextT = 0; private awayT = 0;
  private past: Past[] = [];
  private dark = false; private early = false;
  private ball = false;
  /** จีบแล้วยังไม่รู้ว่าจะหยิบหรือซูม */
  private pinch: 'wait' | 'zoom' | 'ball' = 'wait'; private pinchAt = { x: 0, y: 0, g: 0 }; private gain = { up: 1, down: 1 };

  // การเคลื่อน
  private fx = new OneEuro(HANDS.filter.minCutoff, HANDS.filter.beta, HANDS.filter.dCutoff);
  private fy = new OneEuro(HANDS.filter.minCutoff, HANDS.filter.beta, HANDS.filter.dCutoff);
  private tx = 0; private ty = 0; private span = 60; private ticked = 0;
  /** ระยะที่มือเดินมาแล้ว หน่วยฝ่ามือ ขวาและขึ้นเป็นบวก */
  private gx = new Glide(); private gy = new Glide(); private size = 0.15; private fine = { x: 0, y: 0, t: 0 };
  private anchor = 0; private grabbed = false; private restT = 0; private quietTill = 0; private swept = { t: -1e9, x: 0 }; private zoomY = 0; private wave = 0;

  // ท่าที่ต้องค้าง
  private dwell = 0; private fired = false; private tip = { x: 0, y: 0 }; private circle = new CircleTrace(M.circle, 3000, 7, 5); private circleTill = 0; private pointAt = -1e9;
  private heartT = 0; private heartDone = false;

  constructor(private readonly cmd: Commands & Hits) {}

  resize(w: number, h: number) { this.aspect = w / h; }
  get engaged() { return this.on; }
  get pose(): Pose { return this.on ? this.state : 'none'; }
  /** ความคืบหน้า 0–1 ของการแบมือเพื่อเริ่ม และของท่าที่ต้องค้าง ให้ภาพสอนสว่างตาม */
  get starting() { return this.on ? 1 : clamp((this.cand?.held ?? 0) / T.start, 0, 1); }
  get dwelling() { return this.state !== 'two' ? 0 : this.fired ? 1 : clamp(this.dwell / (T.dwellTwo - T.two), 0, 1); }
  /** ฝ่ามือและความสูงของมือล่าสุด ใช้แสดงใน ?stats เท่านั้น */
  get latest(): Hand | undefined { return this.past.at(-1)?.hand ?? this.cand?.hand; }

  /** ผู้ใช้แตะจออยู่ ให้การแตะมาก่อน */
  yield(t: number, ms = 1200) { this.blockedTill = t + ms; if (this.on) this.leave(); this.cand = null; }
  /** กล้องหยุด: วางทุกอย่างลงทันที ที่เหลือสปริงพากลับเอง */
  rest() { if (this.on) this.leave(); this.cand = null; this.last = 0; }

  // ------------------------------------------------------------ ผลจับมือใหม่หนึ่งครั้ง
  frame(t: number, samples: HandSample[], cameraAspect: number) {
    const gap = this.last ? t - this.last : 0, dt = clamp(gap, 0, T.frame);
    this.last = t;
    if (gap > 0) this.span += (clamp(gap, 40, 130) - this.span) * 0.3;
    if (t < this.blockedTill) return;
    const hands = samples.map((s) => readHand(s, cameraAspect, this.mirrored)).filter((h): h is Hand =>
      !!h && h.palm > Z.keepPalm && h.x > Z.edge && h.x < cameraAspect - Z.edge && h.y > Z.edge && h.y < 1 - Z.edge);
    if (!this.on) { this.seek(t, hands, dt, cameraAspect); return; }

    const h = this.match(t, hands);
    this.watchHeart(hands, dt);
    if (!h) { this.missing(t, hands, dt, cameraAspect); return; }
    const back = t - this.seen > T.letGo;
    this.seen = t;
    // หายไปนานแล้วโผล่ใหม่: ความเร็วเดิมใช้ไม่ได้แล้ว
    const old = back ? this.past.at(-1) : undefined;
    if (back) { this.past.length = 0; this.fx.reset(); this.fy.reset(); }
    const raw = classify(h, this.state, this.ball, this.closing(t));
    if (h.y > Z.leaveBelow || h.y > this.startY + Z.drop || (raw !== 'open' && h.y > this.startY + h.palm * (raw === 'fist' ? Z.fistDrop : Z.restDrop) && !this.working)) {
      // มือกลับไปที่พวงมาลัยหรือตัก ไม่ใช่กำลังสั่ง
      this.letGo(); this.settle();
      if ((this.lowT += dt) >= T.low) this.leave();
      return;
    }
    this.lowT = 0;
    this.follow(t, h, cameraAspect, back);
    this.past.push({ t, hand: h, x: this.tx, y: this.ty });
    while (this.past.length > 2 && t - this.past[0]!.t > 500) this.past.shift();

    // สองมือชิดกัน: กำลังจะทำหัวใจ อย่าตีความเป็นท่ามือเดียว
    const mate = Math.min(...hands.filter((o) => o !== h && o.y < Z.startBelow).map((o) => Math.hypot(o.x - h.x, o.y - h.y) / h.palm));
    if (mate < HANDS.heart.near) { this.letGo(); this.settle(); return; }

    const v = this.velocity(t);
    if (this.waving(t, gap, v, old && old.hand.side === h.side ? this.between(old, M.leap) : undefined)) return;
    // ภาพเบลอจากความเร็ว และมือที่กำลังลดลง อ่านท่าไม่ได้ความ จึงยังไม่เปลี่ยนท่า
    if (v.speed < M.blur && !this.sinking(t)) this.advance(t, raw, dt);
    if (this.trace(t, h, raw)) return;
    this.act(t, h, v, dt, mate > HANDS.heart.apart);
  }

  // ------------------------------------------------------------ เริ่มและเลิก
  private seek(t: number, hands: Hand[], dt: number, aspect: number) {
    const ready = (h: Hand) => h.palm > Z.startPalm && h.y < Z.startBelow && h.facing && h.tilt < HANDS.upright.start && classify(h, 'none', false, false) === 'open';
    const c = this.cand;
    if (!c) {
      const h = hands.filter(ready).sort((a, b) => b.palm - a.palm)[0];
      if (h) this.cand = { hand: h, held: dt / 2, misses: 0 };
      return;
    }
    const h = hands.map((o) => ({ o, d: Math.hypot(o.x - c.hand.x, o.y - c.hand.y) })).sort((a, b) => a.d - b.d)[0];
    const calm = !!h && h.d / h.o.palm / Math.max(0.03, dt / 1000) < M.calmStart;
    if (h && calm && ready(h.o)) { c.held += dt; c.misses = 0; c.hand = h.o; }
    else {
      if (h) c.hand = h.o;
      c.held = Math.max(0, c.held - dt);
      if (++c.misses > 3) { this.cand = null; return; }
    }
    if (c.held >= T.start) this.start(t, c.hand, aspect);
  }

  private start(t: number, h: Hand, aspect: number) {
    this.on = true; this.cand = null;
    this.seen = t; this.startY = h.y; this.lowT = 0;
    this.fx.reset(); this.fy.reset(); this.past.length = 0; this.wave = 0; this.size = h.palm;
    this.follow(t, h, aspect, true);
    this.state = 'none'; this.settle();
    this.heartT = 0; this.quietTill = 0;
    this.enter(t, 'open');
  }

  private leave() {
    this.letGo(); this.dropBall();
    if (this.early) { this.early = false; this.dark = true; this.cmd.lamps(false); }
    this.on = false; this.state = 'none'; this.settle(); this.past.length = 0;
    this.cmd.lightOff();
  }

  private match(t: number, hands: Hand[]): Hand | undefined {
    const p = this.past.at(-1)?.hand;
    if (!hands.length) return undefined;
    if (!p) return hands[0];
    const gone = (t - this.seen) / 1000, near = hands.map((h) => ({ h, d: Math.hypot(h.x - p.x, h.y - p.y) })).sort((a, b) => a.d - b.d)[0]!;
    // มือที่กลับมาหลังหายไปครู่หนึ่ง จะโผล่ตรงไหนก็ได้ แต่ต้องไม่ใช่มือที่วางอยู่ต่ำ
    if (near.d < 0.22 + p.palm * 1.5 + gone * 1.6) return near.h;
    return gone > 0.25 && near.h.y < this.startY + Z.drop * 0.6 && near.h.palm > Z.startPalm ? near.h : undefined;
  }

  private missing(t: number, hands: Hand[], dt: number, aspect: number) {
    const gone = t - this.seen;
    // ภาพเบลอจนมือหลุดกลางการปัด: ความเร็วสุดท้ายบอกได้แล้วว่าเป็นลม
    if (gone > this.span * 1.4 && gone < this.span * 3.6 && this.wave > M.lostWave) this.gust(t, this.step(), M.lost);
    if (gone > T.letGo) { this.letGo(); this.settle(); }
    if (gone > T.gone) { this.leave(); this.seek(t, hands, dt, aspect); }
  }

  // ------------------------------------------------------------ เปลี่ยนท่า
  /** ล้างสิ่งที่กำลังรอ แต่ท่าปัจจุบันยังอยู่ */
  private settle() { this.next = this.state; this.nextT = this.awayT = 0; this.dwell = 0; }

  private advance(t: number, raw: Pose, dt: number) {
    if (raw === this.state) {
      this.next = raw; this.nextT = this.awayT = 0;
      if (this.early) { this.early = false; this.dark = true; this.cmd.lamps(false); }
      return;
    }
    // ท่าใหม่น่าจะเริ่มกลางช่วงระหว่างสองภาพ จึงนับให้ครึ่งช่วง
    if (raw !== this.next) { this.next = raw; this.nextT = dt / 2; } else this.nextT += dt;
    this.awayT += this.awayT ? dt : dt / 2;
    if (this.state === 'fist' && raw === 'open' && this.dark && !this.early && this.nextT >= T.openEarly) { this.early = true; this.dark = false; this.cmd.lamps(true); }
    if (raw !== 'none' && this.nextT >= HOLD[raw]) { this.enter(t, raw); return; }
    // ระหว่างคลายกำปั้น ท่าผ่านรูปอื่นได้ จึงยังถือว่ากำอยู่จนกว่าจะได้ท่าใหม่จริง ๆ
    const most = this.state === 'pinch' ? T.unpinch : this.state === 'two' || this.state === 'point' ? T.waver : T.leave;
    if (this.state !== 'none' && this.state !== 'fist' && this.awayT >= most) this.enter(t, 'none');
  }

  private enter(t: number, to: Pose) {
    const from = this.state;
    this.state = to; if (to !== 'none') this.settle(); else this.awayT = 0;
    this.early = false; this.fired = false; this.restT = 0; this.dwell = 0;
    if (from === 'pinch') { this.dropBall(); this.anchor = this.gx.to; }
    if (to !== 'open' && to !== 'none') this.letGo();
    if (to === 'fist') { this.dark = true; this.cmd.lightOff(); this.cmd.lamps(false); return; }
    if (to === 'open') {
      this.anchor = this.gx.to;
      if (this.dark) { this.dark = false; this.cmd.lamps(true); }
    }
    if (to === 'pinch') {
      // การจีบทำให้มือขยับ จึงใช้ตำแหน่งก่อนเริ่มจีบ ซึ่งเป็นจุดที่แสงส่องอยู่ตอนผู้ใช้เล็ง
      const at = [...this.past].reverse().find((p) => t - p.t >= P.before) ?? this.past[0];
      this.pinch = 'wait';
      this.pinchAt = { x: at?.x ?? this.tx, y: at?.y ?? this.ty, g: this.gy.to };
      this.zoomY = clamp(this.ty, -0.4, 0.6);
      const y = this.fine.y, gain = (room: number) => clamp(Z2.full / Math.max(0.05, room / this.size), Z2.gain, Z2.most);
      this.gain = { up: gain(y - Z2.top), down: gain(Z2.bottom - y) };
    }
  }

  // ------------------------------------------------------------ สิ่งที่ทำระหว่างค้างท่า
  private act(t: number, h: Hand, v: { x: number; y: number; speed: number }, dt: number, alone: boolean) {
    const speed = v.speed;
    if (this.state === 'open') {
      // กำลังลดมือลง หรืออีกมือยกขึ้นมาใกล้: ไม่ใช่การหมุน
      const idle = !alone || (v.y > Math.abs(v.x) && v.y > M.still) || this.returning(t, v.x, M.backTurn);
      if (idle) this.letGo();
      if (idle || t < this.quietTill) { this.anchor = this.gx.to; return; }
      if (!this.grabbed) {
        if (Math.abs(this.gx.to - this.anchor) > M.slop) { this.grabbed = true; this.restT = 0; this.gx.from(this.anchor); this.cmd.grab(); }
      } else if (speed < M.rest) { if ((this.restT += dt) > M.restAfter) this.letGo(); } else this.restT = 0;
      return;
    }
    if (this.state === 'pinch' && this.pinch === 'wait') {
      if (Math.abs(this.gy.to - this.pinchAt.g) > Z2.start) { this.pinch = 'zoom'; this.gy.from(this.pinchAt.g); return; }
      this.dwell = Math.max(0, this.dwell + (speed < P.still ? dt : -dt));
      if (this.dwell < P.hold) return;
      this.ball = this.cmd.pick(this.pinchAt.x, this.pinchAt.y, P.reach);
      this.pinch = this.ball ? 'ball' : 'zoom'; this.gy.from(this.gy.to);
      return;
    }
    if (this.state === 'two' && !this.fired) {
      // มือสั่นหนึ่งภาพไม่ทำให้เริ่มนับใหม่ แค่ถอยลงเล็กน้อย
      this.dwell = Math.max(0, this.dwell + (speed < M.still ? dt : -dt));
      if (this.dwell >= T.dwellTwo - T.two) { this.fired = true; this.cmd.snow(); }
      return;
    }
    if (this.state === 'point') {
      if (this.fired) return;
      const moved = Math.hypot(h.index.x - this.tip.x, h.index.y - this.tip.y) > h.palm * M.pointStill;
      if (!this.dwell || moved || h.pointTilt > HANDS.upright.point) { this.tip = h.index; this.dwell = moved || h.pointTilt <= HANDS.upright.point ? 1 : 0; return; }
      this.dwell += dt;
      if (this.dwell >= T.dwell - T.point) { this.fired = true; this.cmd.star(); }
    }
  }

  /** สะสมพลังจากการกวาดมือไปทางข้าง คืน true ถ้าเพิ่งเป็นลม old = ตำแหน่งก่อนมือหายจากภาพ */
  private waving(t: number, gap: number, v: Move, old: Move | undefined): boolean {
    this.wave = this.wave * Math.exp(-gap / M.fade) + (old ? 0 : Math.abs(this.step(M.leap).dx));
    // โผล่ห่างจากเดิมหลังมือหายไปครู่เดียว: ระหว่างนั้นปัดเร็วจนภาพเบลอ
    if (old && old.span > M.leapSpan) return this.gust(t, old, M.leapSpeed);
    return this.wave > M.wave && this.gust(t, v, M.swipe);
  }

  private gust(t: number, v: Move, least: number): boolean {
    if (t < this.quietTill || (this.state !== 'open' && this.state !== 'none') || Math.abs(v.x) < least) return false;
    // มือที่ตกลงตรง ๆ คือวางมือ ไม่ใช่เรียกลม
    if (v.y > Math.abs(v.x) * 1.2) return false;
    if (this.grabbed) { this.grabbed = false; this.cmd.release(true); }
    if (this.returning(t, v.x)) return false;
    const s = v.speed || 1;
    this.cmd.wind(v.x / s, -v.y / s, 0.5 + 0.5 * clamp((s - M.swipe) / (M.swipeMax - M.swipe), 0, 1));
    this.quietTill = t + M.quiet; this.swept = { t, x: v.x }; this.wave = 0; this.settle(); this.anchor = this.gx.to;
    return true;
  }

  /** ตามปลายนิ้วชี้หาวงกลม รูปมือเพี้ยนเป็นช่วง ๆ ระหว่างวาดเป็นเรื่องปกติ จึงไม่ทิ้งเส้นทันที */
  private trace(t: number, h: Hand, raw: Pose): boolean {
    if (this.state === 'point') this.pointAt = t;
    if (t - this.pointAt > M.trace || raw === 'open' || t < this.circleTill) { this.circle.reset(); return false; }
    if (!this.circle.add(h.index.x / this.size, h.index.y / this.size, t)) return false;
    this.fired = true; this.dwell = 0; this.circleTill = t + M.circleAgain; this.cmd.ribbon();
    return true;
  }

  /** กำลังดึงมือกลับหลังปัด */
  private returning(t: number, x: number, ms: number = M.back) { return t - this.swept.t < ms && x * this.swept.x < 0 && Math.abs(x) > 1; }

  private watchHeart(hands: Hand[], dt: number) {
    const [a, b] = [...hands].sort((p, q) => q.palm - p.palm);
    const yes = !!a && !!b && isHeart(a, b);
    // มือบังกันแล้วจับหลุดเป็นช่วง ๆ เป็นเรื่องปกติของท่านี้ จึงลดช้ากว่าเพิ่ม
    this.heartT = clamp(this.heartT + (yes ? dt : -dt * 0.4), 0, T.heart * 1.5);
    if (yes && this.heartT >= T.heart && !this.heartDone) { this.heartDone = true; this.letGo(); this.dropBall(); this.settle(); this.cmd.heart(); }
    if (this.heartT === 0) this.heartDone = false;
  }

  private letGo() { if (!this.grabbed) return; this.grabbed = false; this.restT = 0; this.anchor = this.gx.to; this.cmd.release(); }
  private dropBall() { if (!this.ball) return; this.ball = false; this.cmd.drop(); }

  // ------------------------------------------------------------ ค่าช่วย
  /** กรองตำแหน่งแล้วแปลงสองแบบ: จุดบนจอสำหรับแสง และระยะเดินเป็นฝ่ามือสำหรับหมุนกับซูม */
  private follow(t: number, h: Hand, aspect: number, jump: boolean) {
    const K = 3.4, was = this.fine;
    if (t - was.t > T.letGo || Math.hypot(h.x - was.x, h.y - was.y) / this.size > (M.teleport * Math.max(1, t - was.t)) / 1000) { jump = true; this.fx.reset(); this.fy.reset(); }
    const x = this.fx.next(h.x * K, t) / K, y = this.fy.next(h.y * K, t) / K;
    this.size += (h.palm - this.size) * 0.15;
    this.fine = { x, y, t };
    if (jump) { this.gx.stop(); this.gy.stop(); this.anchor = this.gx.to; }
    else { this.gx.next((x - was.x) / this.size, this.span); this.gy.next((was.y - y) / this.size, this.span); }
    const R = HANDS.reach, bottom = clamp(this.startY + R.below, R.bottom, 0.94);
    this.tx = clamp(((x / aspect - R.left) / (R.right - R.left)) * 2 - 1, -1.05, 1.05) * this.aspect;
    this.ty = clamp(1 - ((y - R.top) / (bottom - R.top)) * 2, -1.05, 1.05);
  }
  /** ความเร็วช่วงสั้นล่าสุด หน่วยฝ่ามือต่อวินาที y ลงเป็นบวก */
  private velocity(t: number) {
    const a = this.past.find((p) => t - p.t <= 190);
    // การปัดเร็วทำให้บางภาพจับมือไม่ได้ จึงวัดข้ามช่วงที่หายไปด้วย
    return a && a !== this.past.at(-1) ? this.between(a) : this.step();
  }
  private step(most?: number) { return this.between(this.past.at(-2), most); }
  private between(a: Past | undefined, most: number = T.letGo): Move {
    const b = this.past.at(-1);
    if (!a || !b || b.t - a.t > most) return { x: 0, y: 0, dx: 0, speed: 0, span: 0 };
    const s = (b.t - a.t) / 1000, x = (b.hand.x - a.hand.x) / b.hand.palm, y = (b.hand.y - a.hand.y) / b.hand.palm;
    return { x: x / s, y: y / s, dx: x, speed: Math.hypot(x, y) / s, span: Math.hypot(x, y) };
  }
  private sinking(t: number) {
    const b = this.past.at(-1)!;
    return this.past.some((p) => t - p.t <= 450 && (b.hand.y - p.hand.y) / b.hand.palm > Z.sinking) && this.state !== 'pinch';
  }
  /** กำลังทำท่าที่ต้องเลื่อนมือลงได้ */
  private get working() { return this.state === 'pinch' || this.state === 'point' || this.state === 'two'; }
  private closing(t: number) {
    const b = this.past.at(-1), a = this.past.find((p) => t - p.t <= 150);
    return !!a && !!b && a !== b && (others(b.hand) - others(a.hand)) / ((b.t - a.t) / 1000) < HANDS.finger.closing;
  }

  // ------------------------------------------------------------ ทุกเฟรมภาพ
  tick(now: number) {
    const dt = this.ticked ? clamp(now - this.ticked, 0, 100) : 16;
    this.ticked = now;
    if (!this.on) return;
    const dx = this.gx.step(dt, M.turnMax), dy = this.gy.step(dt, 12);
    if (this.state === 'fist') return;
    this.cmd.light(this.tx, this.ty);
    if (this.grabbed) { if (dx) this.cmd.turn(dx * M.turn); }
    else if (this.state === 'pinch' && this.pinch === 'zoom' && dy) this.cmd.zoom(Math.exp(dy * (dy > 0 ? this.gain.up : this.gain.down)), this.zoomY);
    if (this.state === 'open' || this.state === 'none' || (this.state === 'pinch' && this.pinch === 'wait')) {
      const at = this.state === 'pinch' ? this.pinchAt : { x: this.tx, y: this.ty };
      this.cmd.aim(at.x, at.y, P.reach);
    }
  }
}
