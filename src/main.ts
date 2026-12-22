import { Vector3 } from 'three';
import { bindInput } from './input/bind';
import { SHOTS, type Shot } from './scene/look';
import { Governor, pickTier, QUALITY, type Tier } from './scene/quality';
import { Stage } from './scene/stage';
import { Show } from './show/show';
import { parseTree } from './tree/format';

/**
 * เฟส 2: แตะ เมาส์ และคีย์บอร์ด สั่งผ่านชุดคำสั่งกลางใน show/commands.ts ยังไม่มี UI
 * ?q=high|mid|low ล็อกคุณภาพ  ?stats แสดงตัวเลข  ?lamps=0 เริ่มแบบไฟดับ
 * สำหรับถ่ายภาพ: ?still ภาพนิ่ง  ?view=near|star|base ตรึงมุมกล้อง  ?spin= มุมต้น
 */
const params = new URLSearchParams(location.search);
const pick = <T extends object>(table: T, key: string | null): keyof T | undefined => (key && key in table ? (key as keyof T) : undefined);

async function start() {
  const canvas = document.querySelector('canvas')!;
  const tree = parseTree(await (await fetch(`${import.meta.env.BASE_URL}tree.bin`)).arrayBuffer());
  const view = pick(SHOTS, params.get('view')) ?? 'full', shot: Shot = SHOTS[view];
  const locked = pick(QUALITY, params.get('q'));
  const still = params.has('still');

  const stage = new Stage(canvas, tree, QUALITY[locked ?? 'mid']);
  const show = new Show(tree, Number(params.get('spin') ?? shot.spin));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  show.calm = still || reduce.matches;
  reduce.addEventListener('change', () => { show.calm = still || reduce.matches; });
  if (params.get('lamps') === '0') show.setLamps(false);
  if (view !== 'full') {
    const target = new Vector3(...shot.target);
    if (shot.ornament !== undefined) target.add(stage.ornament(shot.ornament, show.drive.spin));
    stage.aim(target, shot.yaw, shot.pitch, shot.distance, shot.fov, shot.focus);
  }
  const resize = () => show.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight);
  addEventListener('resize', resize);
  resize();
  show.update(0);

  // วัดเฟรมจริงขณะจอยังมืด: สองเฟรมแรกเป็นการคอมไพล์ shader จึงไม่นับ
  let tier: Tier = locked ?? 'mid';
  let measured = 0;
  if (!locked && !still) {
    stage.fade = 0;
    stage.timeFrame(show.drive);
    stage.timeFrame(show.drive);
    const ms: number[] = [];
    for (let i = 0; i < 6; i++) { ms.push(stage.timeFrame(show.drive)); if (ms[0]! > 60) break; }
    measured = ms.sort((a, b) => a - b)[ms.length >> 1]!;
    tier = pickTier(measured);
    if (tier !== 'mid') stage.setQuality(QUALITY[tier]);
  }

  // เปลี่ยนระดับเฉพาะตอนภาพสงบ จะได้ไม่สะดุดกลางเอฟเฟกต์
  let next: Tier | undefined;
  const governor = new Governor(tier, (t, scale) => { next = t; stage.pixelScale = scale; });
  const settle = () => {
    if (!next || next === tier || show.busy) return;
    tier = next;
    stage.setQuality(QUALITY[tier]);
    stage.warm();
  };

  if (!still) stage.warm();

  let alive = true;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); alive = false; stage.suspend(); });
  canvas.addEventListener('webglcontextrestored', () => { stage.resume(); stage.warm(); alive = true; last = 0; requestAnimationFrame(loop); });

  const tick = bindInput(canvas, show);

  let stats: HTMLElement | undefined;
  if (params.has('stats')) {
    stats = document.body.appendChild(document.createElement('pre'));
    stats.style.cssText = 'position:fixed;left:16px;top:12px;margin:0;font:600 22px/1.45 ui-monospace,monospace;color:#f4f2ec;background:#101110;padding:8px 14px;pointer-events:none';
  }

  let last = 0, born = 0, statAt = 0;
  const loop = (now: number) => {
    if (!alive) return;
    const dt = last ? now - last : 16.7;
    last = now;
    born ||= now;
    tick(now);
    show.update(still ? 0 : dt / 1000);
    stage.fade = still ? 1 : Math.min(1, (now - born) / 1600) ** 2;
    stage.render(show.drive);
    if (!locked && !still) { governor.frame(dt); settle(); } else governor.measure(dt);
    if (stats && now - statAt > 500) {
      statAt = now;
      stats.textContent = `${governor.fps.toFixed(0)} fps  ${tier}${locked ? ' (ล็อก)' : ''}\n${stage.info.width}×${stage.info.height}  สเกล ${governor.scale.toFixed(2)}\n${(stage.info.triangles / 1e6).toFixed(2)} ล้านสามเหลี่ยม\nวัดตอนเปิด ${measured.toFixed(1)} ms`;
    }
    document.documentElement.dataset.ready = '1';
    if (!still) requestAnimationFrame(loop);
  };
  if (still) loop(performance.now()); else requestAnimationFrame(loop);
  if (import.meta.env.DEV || params.has('debug')) {
    // เดินเวลาแบบแน่นอนแล้ววาดเฟรมเดียว ใช้ตรวจภาพเอฟเฟกต์ ณ เวลาที่ต้องการ
    const step = (sec: number, each?: () => void) => { for (let t = 0; t < sec - 1e-6; t += 1 / 60) { each?.(); show.update(1 / 60); } };
    Object.assign(window, { __stage: stage, __show: show, __step: step, __draw: () => stage.render(show.drive) });
  }
}

void start();
