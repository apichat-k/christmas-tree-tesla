import { early } from './hands/early';
import { HandSession } from './hands/session';
import { bindInput } from './input/bind';
import './photo/photo.css';
import { Photo } from './photo/photo';
import { SHOTS, type Shot } from './scene/look';
import { QUALITY } from './scene/quality';
import { World } from './scene/world';
import { Show } from './show/show';
import { Sound } from './sound/sound';
import { BARE } from './tree/format';
import { Face } from './ui/face';

/**
 * หน้าเปิดเล่นได้ทันทีบนภาพถ่าย แล้วฉากสามมิติค่อยเข้ามาแทนเมื่อพร้อม (scene/world.ts)
 * การแตะ เมาส์ คีย์บอร์ด และมือหน้ากล้อง สั่งผ่านชุดคำสั่งกลางใน show/commands.ts
 * ?q=high|mid|low ล็อกคุณภาพ  ?photo ใช้ภาพถ่ายล้วน  ?stats แสดงตัวเลขรวมค่าการจับมือ  ?lamps=0 เริ่มแบบไฟดับ
 * ?flip สลับซ้ายขวาของกล้อง ใช้ถ้ามือไปคนละทางกับแสง
 * ?play ข้ามหน้าเปิด ไฟติดอยู่แล้ว  ?lang=th|en
 * สำหรับถ่ายภาพ: ?still ภาพนิ่ง  ?view=near|star|base ตรึงมุมกล้อง  ?spin= มุมต้น
 */
const params = new URLSearchParams(location.search);
const pick = <T extends object>(table: T, key: string | null): keyof T | undefined => (key && key in table ? (key as keyof T) : undefined);
/** จอ 120 Hz ขึ้นไปวาดเฟรมเว้นเฟรมพอ ที่เหลือเป็นงบของการจับมือและไม่ทำให้เครื่องร้อน */
const MIN_FRAME = 9;

function start() {
  document.querySelector('.stuck')?.remove();
  const canvas = document.querySelector('canvas')!, root = document.documentElement;
  const view = pick(SHOTS, params.get('view')) ?? 'full', shot: Shot = SHOTS[view];
  const locked = pick(QUALITY, params.get('q')), still = params.has('still');

  const show = new Show(BARE, Number(params.get('spin') ?? shot.spin), true);
  const sound = new Sound();
  let heard = '';
  show.cue = (name, v) => { sound.cue(name, v); if (name !== 'turn' && name !== 'zoom') heard = name; };
  const photo = new Photo(document.querySelector<HTMLElement>('.photo')!);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  show.calm = still || reduce.matches;
  reduce.addEventListener('change', () => { show.calm = still || reduce.matches; });
  if (params.get('lamps') === '0') show.setLamps(false);

  const world = new World(canvas, show, import.meta.env.BASE_URL, {
    locked, still, photo: params.has('photo'),
    setup: (stage) => { if (view !== 'full') stage.frameShot(shot, show.drive.spin); },
  });
  // หน้าเปิดตั้งฉากเป็นห้องมืด
  const face = still || view !== 'full' ? undefined : new Face(show, canvas, () => show.calm, params.has('play'), sound);
  if (!face) sound.start();
  const cmd = face?.cmd ?? show;
  const resize = () => show.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight);
  addEventListener('resize', resize);
  resize();
  show.update(0);

  const { tick, touch } = bindInput(canvas, cmd);
  const hands = new HandSession(cmd, new URL(import.meta.env.BASE_URL, location.href).href);
  if (params.has('flip')) hands.control.mirrored = !hands.control.mirrored;
  const fit = () => hands.control.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight);
  addEventListener('resize', fit);
  fit();
  // แตะจออยู่ การแตะมาก่อนมือ
  for (const ev of ['pointerdown', 'pointermove'] as const) canvas.addEventListener(ev, (e) => { if (e.buttons || e.pointerType !== 'mouse') hands.control.yield(performance.now()); });
  face?.attach(hands, touch);
  let cancel = () => {};
  if (face) { face.progress = () => world.progress; face.onchoose = (mode) => { if (mode !== 'hand') cancel(); cancel = () => {}; }; }

  // ฉากสามมิติซ้อนอยู่บนภาพถ่ายที่ตรงกัน จึงแค่ค่อย ๆ ทึบขึ้น ถ้าหลุดก็หายไปทันทีเห็นภาพถ่ายข้างหลัง
  let cover = 0;
  world.onchange = (s) => {
    face?.world(s);
    if (s === 'ready' && still) { cover = 1; canvas.style.opacity = '1'; photo.show(false); return; }
    if (s === 'ready') { cover = 0; if (face?.inviting) cancel = early(import.meta.env.BASE_URL); return; }
    if (s === 'lost' || s === 'none') { cover = 0; show.waiting = true; canvas.style.opacity = '0'; photo.show(true); void photo.load(); }
  };

  let stats: HTMLElement | undefined;
  if (params.has('stats')) {
    stats = document.body.appendChild(document.createElement('pre'));
    stats.style.cssText = 'position:fixed;left:16px;top:12px;margin:0;font:600 22px/1.45 ui-monospace,monospace;color:#f4f2ec;background:#101110;padding:8px 14px;pointer-events:none';
  }

  let last = 0, statAt = 0, met = false;
  const loop = (now: number) => {
    if (!still || world.state !== 'ready') requestAnimationFrame(loop);
    const dt = last ? now - last : 16.7;
    if (dt < MIN_FRAME) return;
    last = now;
    tick(now);
    hands.tick(performance.now());
    // เสียงตอบรับว่าเห็นมือแล้ว โดยไม่ต้องละสายตาไปอ่านข้อความ
    if (hands.control.engaged !== met) { met = !met; if (met) sound.cue('hello'); }
    face?.tick(now);
    show.update(still ? 0 : dt / 1000);
    world.share(hands.state === 'on' || hands.state === 'paused');
    world.frame(dt);
    if (world.state === 'ready' && cover < 1) { cover = Math.min(1, cover + Math.min(dt, 150) / 900); canvas.style.opacity = cover === 1 ? '1' : (cover * cover * (3 - 2 * cover)).toFixed(3); if (cover === 1) photo.show(false); }
    const veil = face?.veil ?? 1;
    if (world.stage) world.stage.fade = veil;
    if (photo.on) photo.render(show.drive, veil);
    if (stats && now - statAt > 500) {
      statAt = now;
      const g = world.governor, i = world.stage?.info;
      stats.textContent = `${g.fps.toFixed(0)} fps  ${world.state === 'ready' ? world.tier : `ภาพถ่าย (${world.state})`}${locked ? ' (ล็อก)' : ''}`;
      if (i) stats.textContent += `\n${i.width}×${i.height}  สเกล ${g.scale.toFixed(2)}\n${(i.triangles / 1e6).toFixed(2)} ล้านสามเหลี่ยม\nวัดตอนเปิด ${world.measured.toFixed(1)} ms${world.trail && `\nลดระดับ ${world.trail}`}\nล่าสุด ${heard}`;
      if (hands.tracking && hands.active) { const h = hands.control.latest; stats.textContent += `\nมือ ${hands.tracking}\n${hands.control.engaged ? 'รับคำสั่ง' : 'รอแบมือ'} ${hands.control.pose}${h ? `  ฝ่ามือ ${h.palm.toFixed(2)}  สูง ${h.y.toFixed(2)}  จีบ ${h.pinch.toFixed(2)}` : ''}`; }
    }
    if (cover === 1 || world.state === 'none') root.dataset.ready = '1';
  };
  requestAnimationFrame(loop);
  void world.start();
  // โค้ดกับต้นไม้สำคัญกว่า อีกสองภาพจึงมาทีหลัง ยกเว้นเมื่อต้องใช้ภาพถ่ายแน่แล้ว
  setTimeout(() => void photo.load(), 1200);

  if (import.meta.env.DEV || params.has('debug')) {
    // เดินเวลาแบบแน่นอนแล้ววาดเฟรมเดียว ใช้ตรวจภาพเอฟเฟกต์ ณ เวลาที่ต้องการ
    const step = (sec: number, each?: () => void) => { for (let t = 0; t < sec - 1e-6; t += 1 / 60) { each?.(); show.update(1 / 60); } };
    Object.assign(window, { __world: world, __sound: sound, __photo: photo, __show: show, __hands: hands, __face: face, __step: step, __draw: () => world.stage?.render(show.drive) });
    Object.defineProperty(window, '__stage', { get: () => world.stage });
  }
}

start();
