import type { TreeData } from '../tree/format';
import type { Commands, Hits } from './commands';
import { clamp, lerp, smooth, Spring } from './spring';
import { Sway } from './sway';
import { TUNE } from './tuning';

const TAN = Math.tan((TUNE.view.fov * Math.PI) / 360);
const TAU = Math.PI * 2;

/** รัศมีทรงต้นโดยประมาณ วัดจากปลายยอดจริงใน tree.bin */
export const treeRadius = (y: number) => clamp(0.74 - 0.3 * y, 0.03, 0.6);

/** ค่าต่อลูกแก้วใน Drive.balls */
export const BALL = 9; // จุดแขวน xyz, มุมแกว่ง x z, หมุนรอบลวด, ลอยออก 0–1, เรืองใน, -

/** ทุกอย่างที่ฉากต้องรู้เพื่อวาดหนึ่งเฟรม ไม่มีอะไรผูกกับ WebGL */
export interface Drive {
  time: number;
  spin: number;
  /** ไฟสตูดิโอถอยให้เอฟเฟกต์ 1 = ปกติ */
  room: number;
  /** ไฟสตูดิโอทั้งชุด 0 = มืด เหลือแค่แสงขอบ, 1 = ปกติ */
  studio: number;
  /** เยื้องภาพ เป็นสัดส่วนของความกว้างและความสูงจอ ขวาและขึ้นเป็นบวก */
  shift: { x: number; y: number };
  cam: { y: number; distance: number; pitch: number; focus: number };
  /** แนวไฟประดับ: ความสูงของแนว, ระดับใต้แนว, ความเร็วที่กำลังไต่ 0–1 */
  lamps: { line: number; level: number; front: number };
  /** ความสว่างดาวเทียบปกติ, ลำแสง 0–1 */
  star: { gain: number; beam: number };
  /** ไฟมือในพิกัดโลก */
  hand: { x: number; y: number; z: number; aimY: number; power: number; w: number; h: number };
  ribbon: { head: number; tail: number; phase: number; on: boolean };
  snow: { fall: number; cover: number; driftX: number; driftZ: number };
  balls: Float32Array;
  /** ลูกที่อยู่ในมือ −1 คือไม่มี และจุดศูนย์กลางการเรียงหัวใจ (พิกัดต้นไม้) สำหรับถ่ายภาพสะท้อน */
  hero: number;
  mirrorAt: { x: number; y: number; z: number } | null;
  bend: Float32Array;
}

export type ShowCue = 'lamp' | 'dark' | 'starlit' | 'wind' | 'snow' | 'star' | 'ribbon' | 'heart' | 'beat' | 'pick' | 'drop' | 'turn' | 'zoom';
/** จำนวนขั้นเสียงของไฟที่ไล่ขึ้นทั้งต้น ของการซูมจนสุด และมุมหมุนต่อหนึ่งเสียง (เรเดียน) */
const STEPS = { lamps: 12, zoom: 8, turn: 0.42 };

/** จุดบนเส้นรูปหัวใจ เรียงห่างเท่ากันตามความยาวเส้น เริ่มจากรอยเว้าบน วนตามเข็ม */
export function heartPoints(n: number): [number, number][] {
  const at = (t: number): [number, number] => [16 * Math.sin(t) ** 3 / 17, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.5) / 17];
  const M = 720, len = [0];
  let p = at(0);
  for (let i = 1; i <= M; i++) { const q = at((i / M) * TAU); len.push(len[i - 1]! + Math.hypot(q[0] - p[0], q[1] - p[1])); p = q; }
  const out: [number, number][] = [];
  for (let k = 0, i = 0; k < n; k++) { const L = (k / n) * len[M]!; while (len[i + 1]! < L) i++; out.push(at(((i + (L - len[i]!) / (len[i + 1]! - len[i]!)) / M) * TAU)); }
  return out;
}

/**
 * ตัวกำกับการแสดง: รับคำสั่ง เดินเวลา และเก็บสถานะทุกเอฟเฟกต์
 * ทุกค่าเคลื่อนด้วยสปริงหรือความเร็ว สั่งซ้อนหรือกลับทิศกลางทางได้เสมอ
 */
export class Show implements Commands, Hits {
  readonly drive: Drive;
  sway!: Sway;
  tree!: TreeData;
  /** ผู้ใช้ขอให้ลดการเคลื่อนไหว: ไม่หมุนเอง ลมเบาลง */
  calm = false;
  /** ยังโหลดต้นไม้สามมิติไม่เสร็จ: ไม่หมุนเอง ภาพนิ่งกับของจริงจะได้ซ้อนกันพอดี */
  waiting = false;
  /** จังหวะที่ควรมีเสียง เรียกตรงเวลาที่ภาพเกิดขึ้นจริง ฉากไม่รู้จักตัวสร้างเสียง */
  cue: (name: ShowCue, v?: number) => void = () => {};
  private turned = 0; private step = 0;
  private aspect = 1.6; private half = 392;
  private fit = 1;

  private spinV: number = TUNE.turn.idle; private held = false; private follow = 0; private lastV = 0;
  private zoomS = new Spring(0, TUNE.view.omega); private heightS = new Spring(1.0, TUNE.view.omega);
  private lit = true; private lineV = 0;
  private starS = new Spring(1, TUNE.star.omega, TUNE.star.zeta); private beamS = new Spring(0, TUNE.star.beamOmega); private beamLeft = 0;
  private handX = new Spring(0, TUNE.hand.omega); private handY = new Spring(0, TUNE.hand.omega); private handP = new Spring(0, TUNE.hand.fadeIn); private handOn = false; private modest = 0;
  private studioS = new Spring(1, TUNE.open.studio); private shiftX = new Spring(0, TUNE.open.shift); private shiftY = new Spring(0, TUNE.open.shift);
  private lampS = new Spring(0, TUNE.open.lantern); private lampP = new Spring(0, 7); private lampAt = { x: 0, y: 0, w: 1, h: 1 };
  private fallS = new Spring(0, 1.3); private fallLeft = 0; private restLeft = 0;
  private ribbonT = -1; private heartT = -1;
  /** ระยะจริงจากกล้องถึงลูกที่กำลังลอย โฟกัสตามลูกไปตลอดทาง */
  private heroDepth = 1;
  private aimed = -1; private aimLeft = 0; private glow!: Float32Array;
  private heroId = -1; private wanted = -1; private holdS = new Spring(0, TUNE.hold.omega);
  private out!: Spring[]; private slot!: Int32Array; private spots!: [number, number][]; private role!: Uint8Array; private was!: Uint8Array; private last!: Float32Array; private slip!: Float32Array; private slipT!: Float32Array; private center = { x: 0, y: 0, z: 0 };

  constructor(tree: TreeData, spin: number, waiting = false) {
    if (waiting) { this.waiting = true; this.spinV = 0; }
    this.drive = {
      time: 0, spin, room: 1, studio: 1, shift: { x: 0, y: 0 },
      cam: { y: 1, distance: TUNE.view.distance, pitch: TUNE.view.pitch, focus: TUNE.view.distance },
      lamps: { line: TUNE.lamps.top, level: 1, front: 0 }, star: { gain: 1, beam: 0 },
      hand: { x: 0, y: 1, z: 2, aimY: 1, power: 0, w: TUNE.hand.size, h: TUNE.hand.size }, ribbon: { head: 0, tail: 0, phase: 0, on: false },
      snow: { fall: 0, cover: 0, driftX: 0, driftZ: 0 },
      balls: new Float32Array(0), hero: -1, mirrorAt: null, bend: new Float32Array(0),
    };
    this.plant(tree);
  }

  /** ใส่ต้นไม้ เรียกซ้ำได้เมื่อต้นจริงโหลดเสร็จทีหลัง สถานะไฟ มุมกล้อง และหิมะเดินต่อไม่สะดุด */
  plant(tree: TreeData) {
    const n = tree.ornaments;
    this.tree = tree;
    this.sway = new Sway(tree);
    this.out = Array.from({ length: n }, () => new Spring(0, TUNE.hold.omega));
    this.slot = new Int32Array(n);
    this.spots = heartPoints(n);
    this.glow = new Float32Array(n);
    this.role = new Uint8Array(n);
    this.was = new Uint8Array(n);
    this.last = new Float32Array(n * 3); this.slip = new Float32Array(n * 3); this.slipT = new Float32Array(n);
    this.heroId = this.wanted = this.aimed = -1;
    this.drive.balls = new Float32Array(n * BALL); this.drive.bend = this.sway.bend;
  }

  /** ขนาดจอเป็น CSS px */
  resize(w: number, h: number) { this.aspect = w / h; this.half = h / 2; this.fit = Math.max(1, 0.82 / this.aspect); }

  // ------------------------------------------------------------ คำสั่ง
  light(x: number, y: number) {
    this.handX.to = x; this.handY.to = y;
    if (!this.handOn && this.handP.x < 0.04) { this.handX.set(x); this.handY.set(y); }
    this.handOn = true;
  }
  lightOff() { this.handOn = false; }

  // ------------------------------------------------------------ ฉากเปิด
  /** หรี่ไฟสตูดิโอเหลือแค่แสงขอบ now = ไม่ต้องไล่ */
  studio(level: number, now = false) { this.studioS.to = level; if (now) this.studioS.set(level); }
  /** เยื้องต้นไม้ไปข้าง ๆ เพื่อเปิดที่ให้ข้อความ */
  shift(x: number, y: number, now = false) { this.shiftX.to = x; this.shiftY.to = y; if (now) { this.shiftX.set(x); this.shiftY.set(y); } }
  /** แสงจากปุ่มบนจอ: x, y คือจุดกลางปุ่ม w, h คือขนาด หน่วยครึ่งความสูงจอ power 0 = ดับ */
  lantern(power: number, at?: { x: number; y: number; w: number; h: number }) { this.lampP.to = power; if (at) this.lampAt = at; }

  grab() { if (this.held) return; this.held = true; this.follow = this.drive.spin; }
  turn(dx: number) {
    if (!this.held) this.grab();
    // ผิวต้นไม้ขยับไปพร้อมนิ้ว เหมือนจับต้นไว้จริง
    const c = this.drive.cam, R = Math.max(0.42, treeRadius(c.y));
    this.follow += (dx * TAN * (c.distance - R * 0.6)) / lerp(0.8, R, smooth(0, 0.6, this.zoomS.x));
  }
  release(flick = false) {
    if (!this.held) return;
    this.held = false;
    this.spinV = clamp(this.spinV, -TUNE.turn.max, TUNE.turn.max) * (flick ? TUNE.turn.afterFlick : 1);
  }
  push(d: number) { this.release(); this.spinV = clamp(this.spinV + d * TUNE.turn.push, -TUNE.turn.max, TUNE.turn.max); }

  private distanceAt(z: number, y: number) {
    const far = TUNE.view.distance * this.fit;
    return Math.exp(lerp(Math.log(far), Math.log(treeRadius(y) + TUNE.view.nearGap), z));
  }
  zoom(ratio: number, y: number) {
    if (!(ratio > 0)) return;
    const z0 = this.zoomS.to, s0 = smooth(0, 1, z0), h0 = this.heightS.to, y0 = lerp(TUNE.view.y, h0, s0);
    const range = Math.log((TUNE.view.distance * this.fit) / 0.86), z1 = clamp(z0 + Math.log(ratio) / range, 0, 1), s1 = smooth(0, 1, z1);
    // จุดที่ชี้อยู่ต้องไม่เลื่อนหนีขณะซูม
    const surface = (z: number, h: number) => this.distanceAt(z, h) - treeRadius(h) * 0.7;
    const at = y0 + y * TAN * surface(z0, y0), y1 = at - y * TAN * surface(z1, y0);
    this.zoomS.to = z1;
    if (z1 > z0 || s1 > 0.3) this.heightS.to = clamp((y1 - TUNE.view.y * (1 - s1)) / Math.max(s1, 0.2), TUNE.view.low, TUNE.view.high);
  }
  lift(dy: number) {
    const s = smooth(0, 1, this.zoomS.to);
    if (s < 0.05) return;
    const c = this.drive.cam;
    this.heightS.to = clamp(this.heightS.to + (dy * TAN * (c.distance - treeRadius(c.y) * 0.6)) / Math.max(s, 0.35), TUNE.view.low, TUNE.view.high);
  }
  home() { this.drop(); this.zoomS.to = 0; }
  private stepBack() { if (this.zoomS.to > 0.15) this.zoomS.to = 0; }

  wind(x: number, y: number, strength: number) {
    const s = clamp(strength, 0, 1) * (this.calm ? 0.45 : 1);
    if (s > 0.02) { this.sway.gust(x, -y * 0.7, s); this.cue('wind', x < 0 ? -s : s); }
  }

  lamps(on = !this.lit) { this.lit = on; }
  get lampsOn() { return this.lit; }
  /** ตั้งไฟทันทีโดยไม่ไล่ ใช้ตอนเปิดหน้า */
  setLamps(on: boolean) { this.lit = on; this.lineV = 0; this.drive.lamps.line = on ? TUNE.lamps.top : TUNE.lamps.bottom; }

  snow() { this.fallLeft = TUNE.snow.fall; this.cue('snow'); }
  star() { this.cue('star'); this.beamLeft = TUNE.star.beamHold; this.stepBack(); }
  ribbon() {
    if (!this.tree.branches) return;
    if (this.ribbonT >= 0 && this.ribbonT < TUNE.ribbon.head) return;
    this.cue('ribbon');
    this.ribbonT = 0; this.drive.ribbon.phase = -this.drive.spin; this.stepBack();
  }
  heart() {
    if (this.heartT >= 0 || !this.tree.ornaments) return;
    this.drop(); this.stepBack();
    this.heartT = 0; this.cue('heart');
    // จับคู่ลูกแก้วกับตำแหน่งตามมุมรอบจุดกลาง ทางลอยจึงไม่ไขว้กัน
    const n = this.tree.ornaments, ang = (x: number, y: number) => Math.atan2(x, y);
    const balls = Array.from({ length: n }, (_, i) => { const [x, y] = this.toWorld(...this.sway.hang(i)); return { i, a: ang(x, y - 0.95) }; }).sort((a, b) => a.a - b.a);
    const spots = this.spots.map(([x, y], i) => ({ i, a: ang(x, y) })).sort((a, b) => a.a - b.a);
    balls.forEach((b, k) => { this.slot[b.i] = spots[k]!.i; });
  }

  /** ครึ่งความกว้างของต้นบนจอเมื่อมองเต็มต้น หน่วยครึ่งความสูงจอ */
  get footprint() { return 0.78 / (TAN * TUNE.view.distance * this.fit); }
  /** ซูมเข้าไปใกล้กว่ามุมเต็มต้น */
  get close() { return this.zoomS.to > 0.12; }

  get holding() { return this.wanted >= 0; }
  drop() { if (this.wanted >= 0) this.cue('drop'); this.wanted = -1; }
  aim(x: number, y: number, reach?: number) { this.aimed = this.holding || this.heartT >= 0 ? -1 : this.ballAt(x, y, reach, reach ? this.aimed : -1); this.aimLeft = 0.25; }
  pick(x: number, y: number, reach?: number): boolean {
    // ลูกที่เรืองอยู่คือลูกที่ผู้ใช้เห็นว่าจะได้
    const id = reach && this.aimed >= 0 ? this.aimed : this.ballAt(x, y, reach);
    if (id < 0 || id === this.wanted) return false;
    this.take(id);
    return true;
  }
  pickNext() {
    // ลูกที่หันมาทางผู้ชม ไล่จากซ้ายไปขวา
    const seen = this.frontBalls().sort((a, b) => a.x - b.x);
    if (!seen.length) return;
    const k = seen.findIndex((b) => b.id === this.wanted);
    this.take(seen[(k + 1) % seen.length]!.id);
  }
  private take(id: number) { this.endHeart(); this.wanted = id; this.heroId = id; this.release(); this.cue('pick'); }
  private endHeart() { if (this.heartT >= 0 && this.heartT < TUNE.heart.hold) this.heartT = TUNE.heart.hold; }

  // ------------------------------------------------------------ จอ ↔ ฉาก
  private toWorld(x: number, y: number, z: number): [number, number, number] {
    const c = Math.cos(this.drive.spin), s = Math.sin(this.drive.spin);
    return [c * x + s * z, y, -s * x + c * z];
  }
  private toTree(x: number, y: number, z: number): [number, number, number] {
    const c = Math.cos(this.drive.spin), s = Math.sin(this.drive.spin);
    return [c * x - s * z, y, s * x + c * z];
  }
  private camera() {
    const c = this.drive.cam, cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    return { y: Math.max(0.12, c.y + sp * c.distance), z: cp * c.distance, cp, sp };
  }
  private get ox() { return this.drive.shift.x * 2 * this.aspect; }
  private get oy() { return this.drive.shift.y * 2; }
  /** พิกัดโลก → จอ (หน่วยครึ่งความสูง) กับระยะลึก ก่อนเยื้องภาพ */
  private project(x: number, y: number, z: number) {
    const k = this.camera(), dy = y - k.y, dz = z - k.z, depth = -(dy * k.sp + dz * k.cp);
    return { x: x / (depth * TAN), y: (dy * k.cp - dz * k.sp) / (depth * TAN), depth };
  }
  private frontBalls() {
    const o = this.tree.ornament, list: { id: number; x: number; y: number; r: number }[] = [];
    for (let i = 0; i < this.tree.ornaments; i++) {
      const [hx, hy, hz] = this.sway.hang(i), r = o[i * 12 + 3]!, [x, y, z] = this.toWorld(hx, hy - o[i * 12 + 5]! - r * 1.225, hz);
      if (z < 0.35 * Math.hypot(x, z) - 0.12) continue;
      const p = this.project(x, y, z); p.x += this.ox; p.y += this.oy;
      if (p.depth < 0.15 || Math.abs(p.y) > 1.02 || Math.abs(p.x) > this.aspect * 1.02) continue;
      list.push({ id: i, x: p.x, y: p.y, r: r / (p.depth * TAN) });
    }
    return list;
  }
  /** keep คือลูกที่เล็งอยู่ ต้องมีลูกอื่นใกล้กว่าชัดเจนจึงเปลี่ยน ไม่อย่างนั้นแสงจะกระโดดไปมา */
  private ballAt(x: number, y: number, reach = 32 / this.half, keep = -1) {
    let best = -1, score = Infinity;
    // จุดแตะอย่างน้อย 64 px แม้ลูกแก้วบนจอจะเล็กกว่านั้น
    for (const b of this.frontBalls()) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d > Math.max(b.r * 1.15, reach)) continue;
      const s = d - b.r - (b.id === keep ? 0.05 : 0);
      if (s < score) { score = s; best = b.id; }
    }
    return best;
  }
  onStar(x: number, y: number) {
    const s = this.tree.star, p = this.project(s[0], s[1] + 0.108, s[2]);
    return p.depth > 0 && Math.hypot(p.x + this.ox - x, p.y + this.oy - y) < Math.max(0.1 / (p.depth * TAN), 36 / this.half);
  }
  onTree(x: number, y: number) {
    const c = this.drive.cam, wy = c.y + (y - this.oy) * TAN * c.distance, wx = Math.abs(x - this.ox) * TAN * c.distance;
    return wy > 0.28 && wy < 2.25 && wx < treeRadius(wy) + 0.06;
  }

  // ------------------------------------------------------------ เดินเวลา
  update(dt: number) {
    const d = this.drive;
    dt = clamp(dt, 0, 0.1);
    if (dt === 0) { this.place(0); return; }
    d.time += dt;
    this.moveTree(dt);
    this.moveLamps(dt);
    this.moveStar(dt);
    this.moveCamera(dt);
    d.studio = clamp(this.studioS.step(dt), 0, 1); d.shift.x = this.shiftX.step(dt); d.shift.y = this.shiftY.step(dt);
    this.moveHand(dt);
    this.moveSnow(dt);
    this.moveRibbon(dt);
    this.place(dt);
  }

  private moveTree(dt: number) {
    const d = this.drive;
    if (this.held) {
      const x = d.spin, w = TUNE.turn.follow, e = Math.exp(-w * dt), p = x - this.follow, k = (this.spinV + w * p) * dt;
      d.spin = this.follow + (p + k) * e;
      this.spinV = (this.spinV - w * k) * e;
    } else {
      const idle = this.calm || this.waiting || this.holding || this.heartT >= 0 ? 0 : TUNE.turn.idle * lerp(1, 0.2, this.zoomS.x), T = TUNE.turn.coast, e = Math.exp(-dt / T);
      d.spin += idle * dt + (this.spinV - idle) * T * (1 - e);
      this.spinV = idle + (this.spinV - idle) * e;
    }
    // หมุนเองช้า ๆ ไม่มีเสียง
    if (Math.abs(this.spinV) > 0.3 && (this.turned += Math.abs(this.spinV) * dt) > STEPS.turn) { this.turned = 0; this.cue('turn', this.spinV); }
  }

  private moveLamps(dt: number) {
    const L = this.drive.lamps, T = TUNE.lamps;
    const p = smooth(0, 2.1, L.line), want = this.lit ? T.up * (0.6 + 0.9 * p) : -T.down;
    this.lineV += (want - this.lineV) * (1 - Math.exp(-dt * T.ease));
    const was = L.line, top = this.tree.star[1] + 0.05;
    L.line = clamp(L.line + this.lineV * dt, T.bottom, T.top);
    if (L.line === T.top || L.line === T.bottom) this.lineV = 0;
    const at = (y: number) => Math.floor(clamp((y - T.bottom) / (top - T.bottom), 0, 0.999) * STEPS.lamps), k = at(L.line);
    if (k !== at(was) || (this.lit && was === T.bottom && L.line > was)) this.cue(L.line > was ? 'lamp' : 'dark', k);
    // แนวไฟไปถึงดาว: ดาววาบแล้วสงบลง
    if (was < top && L.line >= top && this.lit) { this.starS.v += TUNE.star.finale; this.cue('starlit'); }
    L.front = clamp(this.lineV / T.up, 0, 1);
    L.level = 1 - Math.max(0.55 * this.heartAmount(), 0.6 * this.drive.star.beam, 0.45 * this.ribbonGlow());
  }

  private moveStar(dt: number) {
    this.beamLeft = Math.max(0, this.beamLeft - dt);
    this.beamS.to = this.beamLeft > 0 ? 1 : 0;
    this.drive.star.beam = Math.max(0, this.beamS.step(dt));
    this.drive.star.gain = Math.max(0.6, this.starS.step(dt));
  }

  private moveCamera(dt: number) {
    const c = this.drive.cam, V = TUNE.view;
    const hold = this.holdS;
    hold.to = this.holding ? 1 : 0;
    const h = hold.step(dt), user = this.zoomS.step(dt), z = Math.max(user, lerp(user, Math.max(user, TUNE.hold.zoom), h)), s = smooth(0, 1, z);
    const at = Math.round(user * STEPS.zoom);
    if (at !== this.step) { this.step = at; this.cue('zoom', at); }
    c.y = lerp(V.y, this.heightS.step(dt), s);
    c.pitch = lerp(V.pitch, V.nearPitch, s);
    c.distance = this.distanceAt(z, c.y);
    const surface = lerp(c.distance, c.distance - treeRadius(c.y) * 0.72, s);
    c.focus = this.heroId >= 0 ? Math.exp(lerp(Math.log(surface), Math.log(this.heroDepth), smooth(0, 0.3, h))) : surface;
  }

  private moveHand(dt: number) {
    const H = this.drive.hand, c = this.drive.cam, near = smooth(0, 1, this.zoomS.x);
    this.handP.to = this.handOn ? 1 : 0;
    this.handP.omega = this.handOn ? TUNE.hand.fadeIn : TUNE.hand.fadeOut;
    // ไฟมือหลบให้ช่วงที่ไฟกำลังไล่ขึ้นยอด และให้ลำแสงดาว หัวใจ ริบบิ้น เป็นตัวเอก
    const L = this.drive.lamps, rising = this.lit && L.line < this.tree.star[1] + 0.1 ? 0.9 : 0;
    this.modest += (Math.max(rising, 0.8 * this.drive.star.beam, 0.62 * this.heartAmount(), 0.7 * this.ribbonGlow()) - this.modest) * (1 - Math.exp(-dt * (rising ? 9 : 2.6)));
    const x = this.handX.step(dt) - this.ox, y = this.handY.step(dt) - this.oy, p = Math.max(0, this.handP.step(dt)) * (1 - this.modest);
    // มุมเต็ม: ไฟเดินบนโดมรอบต้น เลื่อนไปข้างจอแสงจึงมาจากข้างจริง  ซูมใกล้: ไฟลอยหน้ากิ่งใต้นิ้ว
    const D = TUNE.hand.dome, far = clamp(x * TAN * c.distance, -D * 0.985, D * 0.985);
    const z = lerp(Math.sqrt(D * D - far * far) * 0.95, treeRadius(c.y) + 0.42, near), reach = TAN * (c.distance - z);
    const k = this.camera(), h = this.holdS.x;
    // ตอนถือลูกแก้ว ไฟเลื่อนมาอยู่ข้างกล้อง แสงสะท้อนจึงไล้ไปบนผิวแก้ว
    H.x = lerp(lerp(far, x * reach, near), x * 0.6, h); H.y = lerp(Math.max(0.15, c.y + y * lerp(TAN * c.distance, reach, near)), k.y + 0.24 + y * 0.42, h); H.z = lerp(z, k.z - 0.12, h);
    // กล่องแสงเล็กทรงตั้ง วางเหนือกล้อง เงาสะท้อนจึงไม่บังกลางลูก
    H.w = lerp(TUNE.hand.size, 0.2, h); H.h = lerp(TUNE.hand.size, 0.3, h);
    H.aimY = lerp(c.y * 0.5 + H.y * 0.5, c.y, h);
    H.power = TUNE.hand.power * p * lerp(lerp(1, 0.035, near), 0.09, h);
    const big = Math.max(this.drive.star.beam * 0.62, this.heartAmount() * 0.5, this.ribbonGlow() * 0.55);
    const want = 1 - Math.max(big, 0.68 * p * lerp(lerp(1, 0.6, near), 0.45, h));
    this.drive.room += (want - this.drive.room) * (1 - Math.exp(-dt * 5));
    // แสงจากปุ่มและไฟมือเป็นไฟดวงเดียวกัน ยกมือเมื่อไร ไฟเลื่อนจากปุ่มไปอยู่ที่มือ
    const lamp = Math.max(0, this.lampP.step(dt)), O = TUNE.open, A = this.lampAt;
    this.lampS.to = lamp > 0.4 && !this.handOn ? 1 : 0;
    const q = clamp(this.lampS.step(dt), 0, 1);
    if (q > 0.001) {
      const R = TAN * (c.distance - O.z), size = Math.max(0.2, A.h * R);
      H.x = lerp(H.x, (A.x - this.ox) * R, q); H.y = lerp(H.y, Math.max(size / 2 + 0.05, c.y + (A.y - this.oy) * R) + O.lift, q); H.z = lerp(H.z, O.z, q);
      H.w = lerp(H.w, Math.max(0.2, A.w * R), q); H.h = lerp(H.h, size, q); H.aimY = lerp(H.aimY, 0.75, q);
      H.power = lerp(H.power, lamp, q);
    }
  }

  private moveSnow(dt: number) {
    const S = this.drive.snow, T = TUNE.snow;
    this.fallLeft = Math.max(0, this.fallLeft - dt);
    this.fallS.to = this.fallLeft > 0 ? 1 : 0;
    S.fall = clamp(this.fallS.step(dt), 0, 1);
    if (S.fall > 0.25) { S.cover = Math.min(1, S.cover + (dt / T.build) * S.fall); this.restLeft = T.rest; }
    else if (this.restLeft > 0) this.restLeft -= dt;
    else S.cover = Math.max(0, S.cover - dt / T.melt);
    S.driftX += this.sway.air.x * 2.4 * dt; S.driftZ += this.sway.air.z * 2.4 * dt;
  }

  private moveRibbon(dt: number) {
    const R = this.drive.ribbon, T = TUNE.ribbon;
    R.on = this.ribbonT >= 0;
    if (!R.on) return;
    const was = R.head;
    this.ribbonT += dt;
    const ease = (t: number) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) * 0.6 + x * 0.4; };
    R.head = ease(this.ribbonT / T.head) * 1.06;
    R.tail = ease((this.ribbonT - T.tailAfter) / T.tail) * 1.2 - 0.12;
    if (was < 1 && R.head >= 1) this.starS.v += TUNE.star.finale * 0.6;
    if (this.ribbonT > T.tailAfter + T.tail) { this.ribbonT = -1; R.on = false; R.head = R.tail = 0; }
  }

  private ribbonGlow() { const t = this.ribbonT, T = TUNE.ribbon; return t < 0 ? 0 : smooth(0, 0.8, t) * (1 - smooth(T.tailAfter + T.tail - 1, T.tailAfter + T.tail, t)); }
  private heroDistance(i: number) { return this.tree.ornament[i * 12 + 3]! / (TUNE.hold.screen * TAN * 2 * Math.min(1, this.aspect / 1.1)); }
  private heartAmount() { return this.heartT < 0 ? 0 : smooth(0.2, 1.3, this.heartT) * (1 - smooth(TUNE.heart.hold, TUNE.heart.hold + 1.2, this.heartT)); }

  /** วางลูกแก้วทุกลูก: อยู่บนกิ่ง ลอยไปหัวใจ หรืออยู่ในมือ */
  private place(dt: number) {
    const d = this.drive, n = this.tree.ornaments, o = this.tree.ornament, B = d.balls;
    const spinA = dt ? (this.spinV - this.lastV) / dt : 0;
    this.lastV = this.spinV;
    const beatAt = this.heartT;
    if (this.heartT >= 0 && (this.heartT += dt) > TUNE.heart.hold + 3.4) this.heartT = -1;
    // ตรงกับยอดคลื่นของ beat ด้านล่าง
    for (const b of [2.4, 3.41]) if (beatAt >= 0 && beatAt < b && this.heartT >= b) this.cue('beat');
    const inHeart = (i: number) => this.heartT >= 0 && this.heartT > this.slot[i]! * TUNE.heart.stagger && this.heartT < TUNE.heart.hold + (n - 1 - this.slot[i]!) * TUNE.heart.stagger;
    const k = this.camera(), beat = this.heartT < 0 ? 0 : Math.max(0, Math.sin((this.heartT - 2.2) * 6.2)) ** 6 * smooth(2.1, 2.3, this.heartT) * (1 - smooth(4.0, 4.2, this.heartT));

    if ((this.aimLeft -= dt) < 0) this.aimed = -1;
    const free: ({ x: number; y: number; z: number } | null)[] = [];
    let any = false;
    for (let i = 0; i < n; i++) {
      const s = this.out[i]!, mine = i === this.wanted, heart = !mine && inHeart(i);
      if (mine) this.role[i] = 1; else if (heart) this.role[i] = 2;
      const inHand = this.role[i] === 1;
      s.omega = inHand ? TUNE.hold.omega : TUNE.heart.omega;
      s.to = mine || heart ? 1 : 0;
      const e = dt ? s.step(dt) : s.x;
      if (e < 0.0015 && s.to === 0) { s.set(0); this.role[i] = this.was[i] = 0; free.push(null); if (i === this.heroId && !mine) this.heroId = -1; continue; }
      const r = o[i * 12 + 3]!, drop = o[i * 12 + 5]! + r * 1.225;
      let tx: number, ty: number, tz: number;
      if (inHand) {
        const D = this.heroDistance(i), fy = -k.sp, fz = -k.cp;
        [tx, ty, tz] = [0, k.y + fy * D + drop - r * 0.1, k.z + fz * D];
      } else {
        const [hx, hy] = this.spots[this.slot[i]!]!, g = TUNE.heart.size * (1 + 0.05 * beat);
        [tx, ty, tz] = [hx * g, TUNE.heart.y + hy * g + drop, TUNE.heart.z];
      }
      const [ax, ay, az] = this.toWorld(...this.sway.hang(i)), u = clamp(e, 0, 1.05);
      let P: [number, number, number];
      if (inHand) {
        // ลูกที่หยิบได้คือลูกที่มองเห็นอยู่แล้ว ทางตรงเข้าหาตาจึงไม่มีกิ่งขวาง และลูกไม่หลุดจอ
        const p = this.project(ax, ay, az), t = this.project(tx, ty, tz), D = Math.exp(lerp(Math.log(Math.max(0.05, p.depth)), Math.log(t.depth), u));
        const X = lerp(p.x, t.x, u) * D * TAN, Y = (lerp(p.y, t.y, u) + 0.07 * Math.sin(Math.PI * Math.min(1, u))) * D * TAN;
        P = [X, k.y - k.sp * D + k.cp * Y, k.z - k.cp * D - k.sp * Y];
      } else {
        // เดินทางในพิกัดทรงกระบอก อ้อมรอบต้น ไม่ทะลุกิ่ง
        const ra = Math.hypot(ax, az), rb = Math.hypot(tx, tz), ta = Math.atan2(ax, az);
        let td = Math.atan2(tx, tz) - ta; td -= Math.round(td / TAU) * TAU;
        const y = lerp(ay, ty, u) + 0.05 * Math.sin(Math.PI * Math.min(1, u)), clear = treeRadius(y) + 0.13;
        const rad = Math.max(lerp(ra, rb, u), Math.min(clear, ra + (clear - ra) * smooth(0, 0.2, u))), a = ta + td * smooth(0.12, 1, u);
        P = [Math.sin(a) * rad, y, Math.cos(a) * rad];
      }
      // เปลี่ยนทางกลางคัน (จากหัวใจมาอยู่ในมือ): เก็บส่วนต่างไว้แล้วค่อย ๆ คลาย ไม่กระโดด
      const Q = this.last, W = this.slip, q = i * 3, jump = e > 0.01 && this.role[i] !== this.was[i];
      this.was[i] = this.role[i]!;
      const a0 = jump ? 0 : this.slipT[i]!, wt = 6 * (a0 + dt), fall = (1 + wt) * Math.exp(-wt) / ((1 + 6 * a0) * Math.exp(-6 * a0));
      this.slipT[i] = Math.min(4, a0 + dt);
      for (let c = 0; c < 3; c++) {
        W[q + c] = e <= 0.01 ? 0 : jump ? Q[q + c]! - P[c]! : W[q + c]! * fall;
        Q[q + c] = P[c]! + W[q + c]!;
      }
      const [x, yy, z] = this.toTree(Q[q]!, Q[q + 1]!, Q[q + 2]!);
      if (inHand && i === this.heroId) this.heroDepth = Math.max(0.2, this.project(Q[q]!, Q[q + 1]! - drop, Q[q + 2]!).depth);
      free.push({ x, y: yy, z });
      any = true;
    }
    if (dt) this.sway.update(dt, d.time, d.spin, this.spinV, spinA, (i) => free[i] ?? null);

    for (let i = 0; i < n; i++) {
      const f = free[i], q = i * BALL, e = clamp(this.out[i]!.x, 0, 1);
      const [x, y, z] = f ? [f.x, f.y, f.z] : this.sway.hang(i);
      B[q] = x; B[q + 1] = y; B[q + 2] = z;
      B[q + 3] = this.sway.swing[i * 2]!; B[q + 4] = this.sway.swing[i * 2 + 1]!;
      B[q + 5] = i === this.heroId ? smooth(0, 1, e) * (0.5 + this.handX.x * 0.5) : 0;
      B[q + 6] = smooth(0.15, 0.75, e);
      this.glow[i]! += ((i === this.aimed ? TUNE.aim.glow : 0) - this.glow[i]!) * (1 - Math.exp(-dt * TUNE.aim.ease));
      B[q + 7] = Math.max(this.glow[i]! * (1 - e), i === this.heroId ? 0 : e * this.heartAmount() * (0.85 + 0.5 * beat));
    }
    d.hero = this.heroId >= 0 && this.out[this.heroId]!.x > 0.22 ? this.heroId : -1;
    d.mirrorAt = null;
    if (this.heroId >= 0) { const f = free[this.heroId]; if (f) d.mirrorAt = { x: f.x, y: f.y - o[this.heroId * 12 + 5]! - o[this.heroId * 12 + 3]! * 1.225, z: f.z }; }
    else if (any) { const [x, y, z] = this.toTree(0, TUNE.heart.y, TUNE.heart.z); d.mirrorAt = Object.assign(this.center, { x, y, z }); }
  }

  /** มีเอฟเฟกต์ใหญ่กำลังเล่นอยู่ อย่าเพิ่งเปลี่ยนระดับคุณภาพ */
  get busy() {
    const L = this.drive.lamps;
    return this.held || Math.abs(this.shiftX.v) > 0.01 || this.heartT >= 0 || this.ribbonT >= 0 || this.holdS.x > 0.01 || this.beamS.x > 0.01 || (L.line > TUNE.lamps.bottom && L.line < TUNE.lamps.top);
  }
}
