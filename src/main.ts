import { Vector3 } from 'three';
import { SHOTS, type Shot } from './scene/look';
import { Governor, pickTier, QUALITY, type Tier } from './scene/quality';
import { Stage } from './scene/stage';
import { parseTree } from './tree/format';

/**
 * เฟส 1: ต้นไม้และแสง ยังไม่มี UI
 * ?view=full|near|star|base  ?lamps=0 ปิดไฟประดับ  ?q=high|mid|low ล็อกคุณภาพ  ?stats แสดงตัวเลข  ?still ภาพนิ่ง
 */
const params = new URLSearchParams(location.search);
const pick = <T extends object>(table: T, key: string | null): keyof T | undefined => (key && key in table ? (key as keyof T) : undefined);

async function start() {
  const canvas = document.querySelector('canvas')!;
  const tree = parseTree(await (await fetch(`${import.meta.env.BASE_URL}tree.bin`)).arrayBuffer());
  const shot: Shot = SHOTS[pick(SHOTS, params.get('view')) ?? 'full'];
  const locked = pick(QUALITY, params.get('q'));
  const still = params.has('still');
  const calm = still || matchMedia('(prefers-reduced-motion: reduce)').matches;

  const stage = new Stage(canvas, tree, QUALITY[locked ?? 'mid']);
  const lamps = params.get('lamps') === '0' ? 0 : 1;
  stage.wave.set(-1, 0.1, lamps, lamps);
  stage.spin = Number(params.get('spin') ?? shot.spin);
  const target = new Vector3(...shot.target);
  if (shot.ornament !== undefined) target.add(stage.ornament(shot.ornament).at);
  stage.aim(target, shot.yaw, shot.pitch, shot.distance, shot.fov);
  if (shot.focus) stage.focus = shot.focus;

  // วัดเฟรมจริงขณะจอยังมืด: สองเฟรมแรกเป็นการคอมไพล์ shader จึงไม่นับ
  let tier: Tier = locked ?? 'mid';
  let measured = 0;
  if (!locked && !still) {
    stage.fade = 0;
    stage.timeFrame(0);
    stage.timeFrame(0.02);
    const ms: number[] = [];
    for (let i = 0; i < 6; i++) { ms.push(stage.timeFrame(0.04 + i * 0.02)); if (ms[0]! > 60) break; }
    measured = ms.sort((a, b) => a - b)[ms.length >> 1]!;
    tier = pickTier(measured);
    if (tier !== 'mid') stage.setQuality(QUALITY[tier]);
  }

  const governor = new Governor(tier, (t, scale) => {
    if (t !== tier) { tier = t; stage.setQuality(QUALITY[t]); }
    stage.pixelScale = scale;
  });

  let alive = true;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); alive = false; stage.suspend(); });
  canvas.addEventListener('webglcontextrestored', () => { stage.resume(); alive = true; last = 0; requestAnimationFrame(loop); });

  let stats: HTMLElement | undefined;
  if (params.has('stats')) {
    stats = document.body.appendChild(document.createElement('pre'));
    stats.style.cssText = 'position:fixed;left:16px;top:12px;margin:0;font:600 22px/1.45 ui-monospace,monospace;color:#f4f2ec;background:#101110;padding:8px 14px';
  }

  let last = 0, born = 0, statAt = 0;
  const loop = (now: number) => {
    if (!alive) return;
    const dt = last ? now - last : 16.7;
    last = now;
    born ||= now;
    stage.fade = still ? 1 : Math.min(1, (now - born) / 1600) ** 2;
    if (!calm) stage.spin += shot.turn * Math.min(dt, 50) * 0.001;
    stage.render(calm ? 0 : now / 1000);
    if (!locked && !still) governor.frame(dt); else governor.measure(dt);
    if (stats && now - statAt > 500) {
      statAt = now;
      stats.textContent = `${governor.fps.toFixed(0)} fps  ${tier}${locked ? ' (ล็อก)' : ''}\n${stage.info.width}×${stage.info.height}  สเกล ${governor.scale.toFixed(2)}\n${(stage.info.triangles / 1e6).toFixed(2)} ล้านสามเหลี่ยม\nวัดตอนเปิด ${measured.toFixed(1)} ms`;
    }
    document.documentElement.dataset.ready = '1';
    if (!still) requestAnimationFrame(loop);
  };
  if (still) loop(performance.now()); else requestAnimationFrame(loop);
  if (import.meta.env.DEV) Object.assign(window, { __stage: stage });
}

void start();
