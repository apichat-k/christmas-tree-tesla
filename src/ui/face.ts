import '../fonts/anuphan.css';
import './face.css';
import { HandSession, type HandsState } from '../hands/session';
import type { Touch } from '../input/touch';
import { isCommand } from '../input/keys';
import type { Commands, Hits } from '../show/commands';
import type { WorldState } from '../scene/world';
import type { Show } from '../show/show';
import type { Sound } from '../sound/sound';
import { TUNE } from '../show/tuning';
import { GUIDE, Guide, type Lesson, type Mode, type View } from './guide';
import { shape, Wire } from './wire';
import { KEY, lines, say, words } from './words';

/** จังหวะเปิดหน้า นับจากภาพแรก (ms) */
const OPENING = { invite: 1200, buttons: 1800 };
const AWAKE = 4200;

type Name = keyof Commands;
/** ห่อชุดคำสั่งไว้ดูว่าผู้ใช้ทำอะไร และปิดไฟที่ตามเมาส์ระหว่างหน้าเปิด โดยตัวส่งคำสั่งไม่ต้องรู้เรื่อง */
export function watch(show: Show, see: (name: Name, args: unknown[], result: unknown) => void, block: (name: Name) => boolean): Commands & Hits {
  return new Proxy(show, {
    get(s, k) {
      const v = Reflect.get(s, k, s) as unknown;
      if (typeof v !== 'function') return v;
      return (...a: unknown[]) => { if (block(k as Name)) return undefined; const r = (v as (...x: unknown[]) => unknown).apply(s, a); see(k as Name, a, r); return r; };
    },
  });
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: (Node | string)[]) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const press = (cls: string, ...kids: (Node | string)[]) => { const b = make('button', cls, ...kids); b.type = 'button'; return b; };
const two = (at: HTMLElement, [a, b]: readonly [string, string]) => at.replaceChildren(make('span', '', a), make('span', '', b));

const NS = 'http://www.w3.org/2000/svg';
/** ลายเส้นวาดเอง เส้นสุดท้ายคือขีดฆ่า เห็นเฉพาะตอนปิด */
const NOTE = ['M11 25V8.5L25 6v16.5', 'M11 25a4 3.4 0 1 1-8 0a4 3.4 0 1 1 8 0', 'M25 22.5a4 3.4 0 1 1-8 0a4 3.4 0 1 1 8 0', 'M4 4L28 29'];
const BELL = ['M6 23c3-2.6 3-6 3-10a7 7 0 0 1 14 0c0 4 0 7.4 3 10Z', 'M13.5 26.5a2.6 2.6 0 0 0 5 0', 'M16 6V3.5', 'M4 4L28 29'];
const icon = (paths: string[]) => {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 32 32'); s.setAttribute('aria-hidden', 'true');
  for (const d of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
};

const memory = {
  get learned() { try { return localStorage.getItem('tree.learned') === '1'; } catch { return false; } },
  learn() { try { localStorage.setItem('tree.learned', '1'); } catch { /* โหมดส่วนตัว: สอนใหม่คราวหน้า */ } },
};

/**
 * หน้าตาทั้งหมดที่ไม่ใช่ต้นไม้: คำเชิญ การสอน และตัวควบคุม
 * play = ข้ามหน้าเปิด ไฟติดอยู่แล้ว
 */
export class Face {
  readonly cmd: Commands & Hits;
  readonly guide = new Guide();
  /** ม่านมืดตอนย้ายต้นไม้ สำหรับผู้ที่ขอลดการเคลื่อนไหว 1 = ไม่มีม่าน */
  veil = 1;
  hands: HandSession | undefined;
  touch: Touch | undefined;
  private w = words();
  private scene: 'open' | 'play' = 'open';
  /** ยังไม่เคยจุดไฟครบถึงดาว ไฟสตูดิโอจึงยังตามไฟบนต้น */
  private virgin = true;
  private camera = HandSession.supported;
  private pointer: Mode;
  private born = 0; private awake = 0; private noteTill = 0; private loadingAt = 0; private last = 0; private veiled = 0; private goal = { x: 0, y: 0 }; private room = '';
  private pressed: Node | null = null; private hot = false; private u = 1; private heat = 0; private shown = '';

  private root = make('div', 'face');
  private go = press('go', new Wire('open').svg, make('span', '', this.w.go));
  private alt = press('alt', make('span'));
  private invite = make('section', 'invite', make('h1'), make('div', 'row', this.go, this.alt), make('p', 'why', this.w.why));
  private wire = new Wire('open'); private text = make('p'); private key = make('p', 'key');
  private lesson = make('section', 'lesson', this.wire.svg, make('div', '', this.text, this.key));
  private note = make('p', 'note'); private load = make('p', 'load');
  private worldIs: WorldState = 'loading'; private flat = false;
  /** ส่วนที่โหลดแล้ว 0–1 */
  progress: () => number = () => 0;
  onchoose: (mode: Mode) => void = () => {};
  /** หน้าเปิดกำลังชวนให้ใช้มืออยู่ */
  get inviting() { return this.scene === 'open' && this.camera; }
  private camWire = new Wire('open'); private camText = make('span');
  private cam = press('cam', this.camWire.svg, this.camText); private help = press('help');
  private music = press('part', icon(NOTE)); private effects = press('part', icon(BELL));
  private bar = make('div', 'bar', this.cam, make('div', 'side', this.help, this.music, this.effects));
  private heardAt = 0;

  constructor(private readonly show: Show, canvas: HTMLElement, private readonly calm: () => boolean, play: boolean, private readonly sound: Sound) {
    const w = this.w, coarse = matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    this.pointer = coarse ? 'touch' : 'mouse';
    document.documentElement.lang = w.lang; document.title = w.title; canvas.setAttribute('aria-label', w.canvas);
    this.cmd = watch(show, (n, a, r) => this.see(n, a, r), (n) => this.scene === 'open' && (n === 'light' || n === 'aim' || n === 'lightOff'));

    two(this.invite.querySelector('h1')!, w.invite);
    this.alt.firstElementChild!.textContent = coarse ? w.touch : w.mouse;
    this.text.setAttribute('role', 'status'); this.note.setAttribute('role', 'status');
    this.load.setAttribute('role', 'status');
    this.root.append(this.invite, this.lesson, this.note, this.bar, this.load);
    document.body.append(this.root);

    this.guide.onend = () => memory.learn();
    this.guide.ongift = () => show.lamps(true);

    this.go.addEventListener('click', () => this.choose('hand'));
    this.alt.addEventListener('click', (e) => this.choose(this.kind(e)));
    for (const [on, off] of [['pointerenter', 'pointerleave'], ['focus', 'blur']] as const) { this.go.addEventListener(on, () => { this.hot = true; }); this.go.addEventListener(off, () => { this.hot = false; }); }
    // การแตะที่ปลุกปุ่มขึ้นมาต้องไม่กดปุ่มนั้นไปด้วย ไม่อย่างนั้นกล้องจะเปิดเองโดยผู้ใช้ไม่ได้ตั้งใจ จึงรับเฉพาะการกดที่เริ่มบนปุ่ม
    // กดด้วยนิ้วหรือเมาส์แล้วไม่เก็บโฟกัสไว้ ไม่อย่างนั้น Space จะกดปุ่มแทนการสั่งไฟ
    const tapped = (b: HTMLButtonElement, run: (e: MouseEvent) => void) => b.addEventListener('click', (e) => { if (e.detail > 0) { b.blur(); if (!this.pressed || !b.contains(this.pressed)) return; } run(e); });
    tapped(this.cam, () => this.toggleCamera());
    this.music.append(make('span', '', w.music)); this.effects.append(make('span', '', w.effects));
    tapped(this.music, () => sound.toggle('music')); tapped(this.effects, () => sound.toggle('effects'));
    sound.onchange = () => this.volume(); this.volume();
    // เสียงเริ่มเดินแล้ว โชว์ปุ่มปิดเสียงให้รู้ว่าอยู่ตรงไหน
    sound.onstart = () => { this.heardAt = performance.now(); };
    tapped(this.help, (e) => { if (this.guide.active) { this.guide.skip(); if (this.virgin) this.show.lamps(true); } else this.guide.start(this.hands?.active ? 'hand' : this.kind(e), this.order); });

    // ฟังก่อนตัวรับการแตะของฉาก: แตะที่ต้นตรง ๆ ก็คือเลือกเล่นด้วยการแตะ และการแตะนั้นใช้ได้เลย
    addEventListener('pointerdown', (e) => { this.pressed = e.target as Node; this.wake(); if (this.scene === 'open' && e.target === canvas) this.choose(e.pointerType === 'mouse' ? 'mouse' : 'touch'); }, { capture: true });
    addEventListener('pointermove', () => this.wake(), { passive: true });
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.wake();
      if (e.code === 'KeyM' && !e.repeat) sound.toggle('music');
      else if (e.code === 'KeyN' && !e.repeat) sound.toggle('effects');
      else if (e.code === 'KeyC' && !e.repeat) { if (this.scene === 'open') this.choose('hand'); else this.toggleCamera(); }
      else if (this.scene === 'open' && isCommand(e.code) && !(e.target instanceof HTMLButtonElement)) this.choose('mouse');
    }, { capture: true });
    if (play) { this.sound.start(); this.scene = 'play'; this.virgin = false; this.invite.hidden = true; } else { show.setLamps(false); show.studio(0, true); }
    addEventListener('resize', () => this.fit());
    this.fit();
    // ความกว้างข้อความเปลี่ยนเมื่อฟอนต์มาถึง
    void document.fonts.load('400 40px Anuphan', 'กa').then(() => this.fit());
    void HandSession.camera().then((yes) => { this.camera = yes && !this.flat; this.label(); });
    this.label();
  }

  /** ต่อกับกล้องหลังสร้างเสร็จ เพราะกล้องสั่งผ่าน cmd ของหน้านี้ */
  attach(hands: HandSession, touch: Touch) {
    this.hands = hands; this.touch = touch;
    hands.onchange = (s) => this.changed(s);
  }

  /** ฉากสามมิติเปลี่ยนสถานะ ถ้าไม่มีแน่แล้วให้เหลือเฉพาะสิ่งที่ภาพถ่ายทำได้ */
  world(s: WorldState) {
    this.worldIs = s;
    if (s !== 'none' || this.flat) return;
    this.flat = true;
    this.tell(this.w.photo, 9000);
    this.guide.keep(GUIDE.flat);
    if (!this.hands?.active) { this.camera = false; this.label(); }
  }

  private wake() { this.awake = performance.now(); }
  private kind(e: Event): Mode { const t = (e as PointerEvent).pointerType; return t === 'mouse' ? 'mouse' : t === 'touch' || t === 'pen' ? 'touch' : this.pointer; }

  // ------------------------------------------------------------ ตำแหน่ง
  private fit() {
    const w = innerWidth, h = innerHeight, root = document.documentElement;
    this.u = Math.min(1.6, Math.max(1, Math.min(w / 1254, h / 784)));
    root.style.setProperty('--u', String(this.u));
    root.classList.toggle('tight', w < 900 || h < 620);
    this.root.classList.toggle('wide', w >= 1180);
    this.room = ''; this.settle(true);
  }
  /** ขอบขวาของข้อความที่กว้างที่สุดเท่าที่จะขึ้นในช่วงนี้ (px) */
  private widest(): number {
    const probe = this.root.appendChild(make('span', 'measure')), wide = (t: string) => { probe.textContent = t; return probe.getBoundingClientRect().width; };
    const x = parseFloat(getComputedStyle(this.lesson).left), tight = document.documentElement.classList.contains('tight');
    let right: number;
    if (this.scene === 'open') {
      const h1 = this.root.classList.contains('wide') ? wide(this.w.invite.join(' ')) : Math.max(...this.w.invite.map(wide));
      right = x + Math.max(h1, this.go.offsetWidth + 12 * this.u + this.alt.offsetWidth);
    } else right = x + (tight ? 0 : this.wire.svg.getBoundingClientRect().width + 26 * this.u) + Math.max(...lines(this.w, this.guide.mode).map(wide));
    probe.remove();
    return right;
  }
  /** ต้นไม้หลีกทางให้ข้อความเท่าที่จำเป็น ไม่มีข้อความก็กลับมากลางจอ จอตั้งไม่มีที่ด้านข้าง จึงยกต้นขึ้นแทน */
  private settle(now = false) {
    const w = innerWidth, h = innerHeight, id = this.scene === 'open' || this.guide.active ? `${this.scene}:${this.guide.mode}` : 'free';
    if (id === this.room) return;
    this.room = id;
    let x = 0, y = 0;
    if (id !== 'free') {
      if (w / h < 0.95) y = 0.15;
      else {
        const half = (this.show.footprint * h) / 2, need = (this.widest() + 24 - (w / 2 - half)) / w;
        x = Math.min((w / 2 - half) / w - 0.012, Math.max(this.scene === 'open' ? 0.17 : 0, need));
      }
    }
    if (Math.abs(x - this.goal.x) + Math.abs(y - this.goal.y) < 0.004) return;
    this.goal = { x, y };
    if (this.calm() && !now) this.veiled = performance.now(); else this.show.shift(x, y, now);
  }
  /** กรอบของชิ้นบนจอ เป็นหน่วยครึ่งความสูงจอ */
  private place(e: Element) {
    const r = e.getBoundingClientRect(), k = innerHeight / 2;
    return { x: (r.left + r.width / 2 - innerWidth / 2) / k, y: (k - r.top - r.height / 2) / k, w: r.width / k, h: r.height / k };
  }

  // ------------------------------------------------------------ เลือกวิธีเล่น
  private choose(mode: Mode) {
    if (this.scene !== 'open') return;
    this.scene = 'play';
    this.sound.start();
    this.onchoose(mode);
    this.invite.classList.add('gone');
    setTimeout(() => { this.invite.hidden = true; }, 220);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.pointer = mode === 'hand' ? this.pointer : mode;
    const known = memory.learned;
    if (mode === 'hand') void this.hands?.start();
    else this.show.lantern(0);
    // เคยเล่นแล้ว ไฟติดให้เลย ไม่สอนซ้ำ
    if (known) { if (mode === 'hand') this.guide.start('hand', ['hello'], 500); this.show.lamps(true); } else this.guide.start(mode, this.order, 350);
    this.awake = 0;
  }

  private toggleCamera() { const h = this.hands; if (!h) return; if (h.active) h.stop(); else { void h.start(); if (!this.guide.active) this.guide.start('hand', ['hello']); else this.guide.setMode('hand'); } }

  private changed(s: HandsState) {
    const w = this.w, g = this.guide, teach = g.active;
    this.loadingAt = s === 'loading' ? performance.now() : 0;
    if (s === 'blocked' || s === 'none' || s === 'failed') {
      this.tell(s === 'blocked' ? w.blocked : s === 'none' ? w.none : w.failed);
      if (s === 'none') this.camera = false;
      if (teach && g.first) g.setMode(this.pointer); else g.stop();
      this.show.lantern(0);
    } else if (s === 'off' && !document.hidden) { if (teach && g.first) g.setMode(this.pointer); else g.stop(); this.show.lantern(0); }
    // กล้องถูกตัดหรือซ่อนแท็บ: ไม่บอกอะไร ปล่อยให้ต้นไม้ติดไฟอยู่นิ่ง ๆ
    else if (s === 'lost' || s === 'off') { g.stop(); this.quiet(); this.show.lantern(0); if (this.virgin) this.show.lamps(true); }
    else if (s === 'paused') { this.quiet(); if (this.virgin) this.show.lamps(true); }
    g.pause(s === 'paused');
    this.label();
  }
  private volume() {
    for (const [b, p] of [[this.music, 'music'], [this.effects, 'effects']] as const) b.setAttribute('aria-pressed', String(this.sound.on[p]));
  }
  private get order() { return this.flat ? GUIDE.flat : GUIDE.order; }
  private quiet() { this.noteTill = 0; }
  private tell(text: string, ms = 7000) { this.note.textContent = text; this.noteTill = performance.now() + ms; }

  private label() {
    const h = this.hands, on = !!h?.active, w = this.w;
    this.camText.textContent = on ? w.off : w.on;
    this.camWire.heat(on ? 1 : 0);
    this.cam.hidden = !this.camera;
    this.bar.classList.toggle('filming', on);
  }

  // ------------------------------------------------------------ สิ่งที่ผู้ใช้ทำ
  private see(name: Name, args: unknown[], result: unknown) {
    const g = this.guide, need = GUIDE.need;
    if (name === 'turn') g.did('turn', Math.abs(args[0] as number) / need.turn);
    else if (name === 'push') g.did('turn');
    else if (name === 'zoom') g.did('zoom', Math.abs(Math.log(args[0] as number)) / need.zoom);
    else if (name === 'wind') g.did('wind');
    else if (name === 'snow') g.did('snow');
    else if (name === 'lamps' && this.show.lampsOn) g.did('light');
    else if ((name === 'pick' && result) || name === 'pickNext') g.did('ball');
  }

  // ------------------------------------------------------------ ทุกเฟรม
  tick(now: number) {
    const dt = this.last ? Math.min(100, now - this.last) : 16, t = performance.now(), show = this.show, L = show.drive.lamps;
    this.last = now; this.born ||= now;
    const climb = Math.min(1, Math.max(0, (L.line - TUNE.lamps.bottom) / (show.tree.star[1] + 0.05 - TUNE.lamps.bottom)));
    if (this.virgin) { show.studio(show.lampsOn ? 1 : 0); if (show.lampsOn && climb >= 1) { this.virgin = false; show.lantern(0); } }
    this.settle();

    if (this.scene === 'open') this.opening(now);
    if (this.veiled) {
      // ลดการเคลื่อนไหว: หรี่จอ ย้ายต้นขณะมืด แล้วเปิดใหม่ แทนการเลื่อนให้เห็น
      const k = (t - this.veiled) / 260;
      if (k >= 1) show.shift(this.goal.x, this.goal.y, true);
      this.veil = Math.min(1, Math.abs(1 - k));
      if (k >= 2) { this.veiled = 0; this.veil = 1; }
    }

    const h = this.hands, c = h?.control, view = this.guide.tick(t, {
      asking: h?.state === 'asking', engaged: !!c?.engaged, fist: c?.pose === 'fist', starting: c?.starting ?? 0,
      pressing: this.touch?.pressing ?? 0, dwelling: Math.max(c?.dwelling ?? 0, this.touch?.dwelling ?? 0), lit: show.lampsOn, climb, busy: show.busy, flat: this.worldIs !== 'ready',
    });
    this.draw(view, dt);

    if (this.loadingAt && t - this.loadingAt > 2500) { this.tell(this.w.loading, 3000); this.loadingAt = 0; }
    if (h?.state === 'on' && this.note.textContent === this.w.loading) this.quiet();
    this.note.classList.toggle('shown', t < this.noteTill);
    this.report(now);
    const awake = this.scene === 'play' && (t - this.awake < AWAKE || this.bar.contains(document.activeElement));
    this.bar.classList.toggle('awake', awake);
    this.bar.classList.toggle('heard', this.scene === 'play' && t - this.heardAt < 6500 && this.heardAt > 0);
    this.help.textContent = this.guide.active ? this.w.skip : h?.active ? this.w.helpHand : this.w.help;
  }

  /** บอกความคืบหน้าเฉพาะเมื่อช้าจนสังเกตได้ ต้นไม้ในภาพถ่ายเล่นได้อยู่แล้วระหว่างนั้น */
  private report(now: number) {
    const s = this.worldIs, slow = now - this.born > 3500 && (s === 'loading' || s === 'retry');
    this.load.classList.toggle('shown', slow);
    if (!slow) return;
    const text = s === 'retry' ? this.w.retry : this.w.fetching(Math.round(this.progress() * 100));
    if (this.load.textContent !== text) this.load.textContent = text;
  }

  private opening(now: number) {
    const t = now - this.born, on = t > OPENING.buttons;
    if (t < OPENING.invite) return;
    // ไม่มีกล้องก็ไม่มีอะไรให้เลือก สอนท่าแรกด้วยการแตะได้เลย
    if (!this.camera) {
      this.scene = 'play'; this.invite.hidden = true; this.sound.start();
      if (memory.learned) this.show.lamps(true); else this.guide.start(this.pointer, this.order);
      return;
    }
    this.invite.classList.add('said');
    this.invite.classList.toggle('on', on);
    if (!on) return;
    // จอแคบ แสงบนพื้นตกหลังตัวหนังสือพอดี จึงหรี่ลงให้ยังอ่านออก
    const dim = document.documentElement.classList.contains('tight') ? 0.24 : 1;
    this.show.lantern((this.hot ? TUNE.open.hover : TUNE.open.idle) * dim, this.place(this.go));
  }

  private draw(v: View | null, dt: number) {
    this.lesson.classList.toggle('shown', !!v);
    if (!v) this.shown = '';
    this.lesson.classList.toggle('over', this.show.close || this.show.holding);
    if (!v) return;
    const g = this.guide, id = `${g.mode}:${v.lesson}:${v.step}`;
    if (id !== this.shown) {
      this.shown = id;
      // ขึ้นท่าใหม่ขณะซูมอยู่ ถอยกลับมาเห็นทั้งต้นก่อน ข้อความจะได้ไม่ทับกิ่ง
      if (this.show.close && !this.show.holding) this.show.home();
      const [pose, act] = shape(g.mode, v.lesson, v.step), key = g.mode === 'mouse' ? KEY[v.lesson as Lesson] : undefined;
      const said = say(this.w, g.mode, v.lesson, v.step);
      // กำแล้วแบเป็นข้อความเดียวกัน เปลี่ยนแค่ท่าของลวด
      if (this.text.textContent !== said.join('')) two(this.text, said);
      this.key.hidden = !key;
      if (key) { const [a, b] = this.w.key('|').split('|') as [string, string]; this.key.replaceChildren(a, make('b', '', key), b); }
      this.wire.bend(pose); this.wire.act(act);
      if (v.progress === 0) this.heat = 0;
      // ไฟจากปุ่มย้ายมารออยู่ที่ลวด จนกว่ามือจริงจะมารับไป
      if (g.mode === 'hand' && this.virgin && this.hands?.active) this.show.lantern(TUNE.open.idle * 0.65, this.place(this.wire.svg));
    }
    this.heat += (v.progress - this.heat) * (1 - Math.exp(-dt / 70));
    this.wire.heat(v.progress - this.heat < 0.01 ? v.progress : this.heat);
  }
}
