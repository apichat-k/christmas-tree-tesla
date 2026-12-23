import { describe, expect, it } from 'vitest';
import { HandControl } from '../src/hands/control';
import type { HandSample } from '../src/hands/recognizer';
import type { Commands, Hits } from '../src/show/commands';
import { Show } from '../src/show/show';
import { scene } from './hands-load';
import { tree } from './load';

/**
 * สภาพที่อ่านได้จาก Model 3 จริง: ฝ่ามือ 0.26 ของความสูงภาพ มืออยู่ที่ความสูง 0.71 ตรวจได้ราว 12 ครั้ง/วิ
 * ใช้รูปมือจริงหนึ่งภาพต่อท่า แล้วเลื่อนไปตามเส้นทางที่กำหนด ตำแหน่งเป็นหน่วยฝ่ามือจากจุดเริ่ม ขวาจอและขึ้นเป็นบวก
 */
/** ความสูงที่หน้า ?stats แสดงวัดเหนือกลางฝ่ามือเท่านี้ */
const LOW = 0.062;
const PALM = 0.26, AT = { x: 0.5, y: 0.71 }, EVERY = 83;
const still = (name: string, t: number) => scene(name).find((f) => f.t >= t)!.hands[0]!;
const POSE = { open: still('lamps', 1300), fist: still('lamps', 2500), pinch: still('zoom', 2000), two: still('snow', 2000), point: still('star', 2000) };
type P = keyof typeof POSE;
const blend = (a: HandSample, b: HandSample, k: number): HandSample => ({
  ...a,
  lm: a.lm.map((p, i) => ({ x: p.x - a.lm[0]!.x + (b.lm[i]!.x - b.lm[0]!.x - p.x + a.lm[0]!.x) * k, y: p.y - a.lm[0]!.y + (b.lm[i]!.y - b.lm[0]!.y - p.y + a.lm[0]!.y) * k })),
  world: a.world.map((p, i) => { const q = b.world[i]!, o = a.world[0]!, u = b.world[0]!; return { x: p.x - o.x + (q.x - u.x - p.x + o.x) * k, y: p.y - o.y + (q.y - u.y - p.y + o.y) * k, z: (p.z ?? 0) - (o.z ?? 0) + ((q.z ?? 0) - (u.z ?? 0) - (p.z ?? 0) + (o.z ?? 0)) * k }; }),
});
interface Leg { ms: number; pose: P | HandSample | null; to?: (k: number, s: number) => [number, number] }

let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function drive(legs: Leg[], opt: { blur?: number; noise?: number; y?: number; phase?: number } = {}) {
  seed = 5;
  const show = new Show(tree, 0.35); show.resize(1254, 705); show.update(0);
  const log: string[] = [], spins: number[] = [], zooms: number[] = [];
  let now = 0;
  const cmd = new Proxy(show, { get(s, k: string) {
    const v = (s as unknown as Record<string, unknown>)[k];
    if (typeof v !== 'function') return v;
    return (...a: number[]) => { const r = v.apply(s, a); if (!['light', 'aim', 'turn', 'zoom', 'onTree', 'grab', 'release', 'lightOff'].includes(k)) log.push(k === 'lamps' || k === 'pick' ? `${k}:${k === 'pick' ? r : a[0]}` : k); return r; };
  } }) as unknown as Commands & Hits;
  const c = new HandControl(cmd); c.resize(1254, 705);
  const end = legs.reduce((s, l) => s + l.ms, 0);
  const where = (t: number) => {
    let x = 0, y = 0;
    for (const l of legs) { const k = Math.min(1, t / l.ms), [dx, dy] = l.to?.(k, Math.min(t, l.ms) / 1000) ?? [0, 0]; if (t <= l.ms) return { x: x + dx, y: y + dy, pose: l.pose }; x += dx; y += dy; t -= l.ms; }
    return { x, y, pose: null };
  };
  let next = opt.phase ?? 0;
  for (now = 0; now <= end; now += 1000 / 60) {
    if (now >= next) {
      next += EVERY + (rnd() - 0.5) * 24;
      const a = where(now), b = where(Math.max(0, now - 33)), speed = Math.hypot(a.x - b.x, a.y - b.y) / 0.033;
      const src = a.pose && (typeof a.pose === 'string' ? POSE[a.pose] : a.pose);
      // ภาพเบลอจากความเร็ว ตัวจับมือมองไม่เห็นมือ
      if (!src || (opt.blur && speed > opt.blur)) c.frame(now + 1, [], 4 / 3);
      else {
        const p0 = src.lm[0]!, p9 = src.lm[9]!, size = PALM / Math.hypot((p9.x - p0.x) * (4 / 3), p9.y - p0.y), n = (opt.noise ?? 0.004);
        const cx = (p0.x + p9.x) / 2, cy = (p0.y + p9.y) / 2;
        c.frame(now + 1, [{ ...src, lm: src.lm.map((p) => ({ x: AT.x - (a.x * PALM) / (4 / 3) + (p.x - cx) * size + (rnd() - 0.5) * n, y: (opt.y ?? AT.y) + LOW - a.y * PALM + (p.y - cy) * size + (rnd() - 0.5) * n })) }], 4 / 3);
      }
    }
    c.tick(now + 1); show.update(1 / 60);
    spins.push(show.drive.spin); zooms.push(show.drive.cam.distance);
  }
  return { log, show, spins, zooms, hand: c, n: (k: string) => log.filter((x) => x === k).length };
}
const hello: Leg = { ms: 900, pose: 'open' };
const ease = (k: number) => k * k * (3 - 2 * k);

describe('มือในรถจริง: ใหญ่ อยู่ต่ำ ตรวจได้ 12 ครั้งต่อวินาที', () => {
  it('หมุน: ต้นตามมือตลอดทาง ไม่กระตุก และกลับที่เดิมเมื่อมือกลับ', () => {
    for (const ms of [900, 1600, 2600]) {
      const o = drive([hello, { ms, pose: 'open', to: (k) => [1.5 * ease(k), 0] }, { ms: 300, pose: 'open' }]), a = Math.round((900 / 1000) * 60), s = o.spins.slice(a);
      const moved = s.at(-1)! - s[0]!;
      expect(moved, `${ms}`).toBeGreaterThan(0.95); expect(moved, `${ms}`).toBeLessThan(1.7);
      const v = s.slice(1).map((x, i) => x - s[i]!), jerk = Math.max(...v.slice(1).map((x, i) => Math.abs(x - v[i]!)));
      expect(jerk / Math.max(...v), `กระตุก ${ms}`).toBeLessThan(0.17);
      expect(o.log).toEqual([]);
    }
  });
  it('ปัดครั้งเดียวได้ลม ทั้งเร็วปานกลางและเร็วจนมือหายจากภาพ', () => {
    for (const ms of [170, 230, 300, 380]) for (const phase of [0, 20, 40, 60]) for (const dir of [1, -1]) {
      const o = drive([hello, { ms, pose: 'open', to: (k) => [2.4 * dir * ease(k), 0] }, { ms: 700, pose: 'open' }], { blur: 9, phase });
      expect(`${ms} ${phase} ${dir} ${o.n('wind')}`).toBe(`${ms} ${phase} ${dir} 1`);
    }
  });
  it('โบกไปมาเรื่อย ๆ ลมมาเรื่อย ๆ', () => {
    for (const hz of [1.5, 2, 2.6]) expect(drive([hello, { ms: 3000, pose: 'open', to: (_k, s) => [1.1 * Math.sin(s * hz * 6.283), 0] }], { blur: 12 }).n('wind'), `${hz}`).toBeGreaterThanOrEqual(2);
  });
  it('ซูมเข้าแล้วซูมออกได้สุด แม้มืออยู่ต่ำ', () => {
    const inn = drive([hello, { ms: 300, pose: 'pinch' }, { ms: 900, pose: 'pinch', to: (k) => [0, 1.6 * ease(k)] }, { ms: 600, pose: 'open' }]);
    expect(inn.zooms.at(-1)! / inn.zooms[0]!).toBeLessThan(0.45); expect(inn.log).not.toContain('pick:true');
    const out = drive([hello, { ms: 120, pose: 'pinch' }, { ms: 800, pose: 'pinch', to: (k) => [0, 1.6 * ease(k)] }, { ms: 500, pose: 'open' }, { ms: 800, pose: 'open', to: (k) => [0, -1.6 * ease(k)] }, { ms: 500, pose: 'open' }, { ms: 120, pose: 'pinch' }, { ms: 700, pose: 'pinch', to: (k) => [0, -0.55 * ease(k)] }, { ms: 900, pose: 'open' }]);
    expect(Math.min(...out.zooms) / out.zooms[0]!).toBeLessThan(0.45);
    expect(out.zooms.at(-1)! / out.zooms[0]!).toBeGreaterThan(0.9);
  });
  it('จีบค้างนิ่งหยิบลูกแก้วใกล้สุดเสมอ ไม่ต้องเล็งตรง และไม่ซูม', () => {
    for (const x of [-1, -0.5, 0, 0.4, 0.9]) for (const y of [0, 0.8, 1.4]) {
      const o = drive([hello, { ms: 700, pose: 'open', to: (k) => [x * ease(k), y * ease(k)] }, { ms: 300, pose: 'open' }, { ms: 1300, pose: 'pinch', to: (k) => [0.1 * k, -0.12 * k] }, { ms: 500, pose: 'open' }]);
      expect(`${x},${y} ${o.log.join()}`).toBe(`${x},${y} pick:true,drop`);
    }
  });
  it('ชูสองนิ้วแบบนิ้วนางก้อยงอไม่สนิท หรือมือขยับเล็กน้อย ยังได้หิมะ', () => {
    for (const k of [0, 0.15, 0.3]) for (const wob of [0, 0.12]) {
      const o = drive([hello, { ms: 1600, pose: blend(POSE.two, POSE.open, k), to: (_k, s) => [wob * Math.sin(s * 9), wob * Math.cos(s * 7)] }, { ms: 300, pose: 'open' }], { noise: 0.008 });
      expect(`${k} ${wob} ${o.log.join()}`).toBe(`${k} ${wob} snow`);
    }
  });
  it('ชี้วาดวงกลมหนึ่งรอบ เล็กหรือใหญ่ ช้าหรือเร็ว ได้ริบบิ้น', () => {
    for (const r of [0.35, 0.5, 0.8]) for (const ms of [800, 1300, 2200]) for (const way of [1, -1]) {
      const round = (k: number): [number, number] => [r * Math.sin(k * 6.6) * way, r * (1 - Math.cos(k * 6.6))];
      const o = drive([hello, { ms: 350, pose: 'point' }, { ms, pose: blend(POSE.point, POSE.fist, 0.12), to: round }, { ms: 300, pose: 'point' }], { y: 0.6 });
      expect(`${r} ${ms} ${way} ${o.n('ribbon')}`).toBe(`${r} ${ms} ${way} 1`);
    }
  });
  it('วางมือลง ยกมือค้าง หรือจีบแล้วเอามือลง ไม่เกิดคำสั่งแถม', () => {
    for (const ms of [250, 400, 700]) {
      expect(drive([hello, { ms, pose: 'open', to: (k) => [0.3 * ease(k), -1.3 * ease(k)] }, { ms: 1500, pose: 'fist' }], { y: 0.6 }).log, `วาง ${ms}`).toEqual([]);
      expect(drive([hello, { ms, pose: 'open', to: (k) => [0.3 * ease(k), -1.3 * ease(k)] }, { ms: 1500, pose: 'fist' }], { y: 0.54 }).log, `วางไม่สุด ${ms}`).toEqual([]);
      expect(drive([hello, { ms: 1000, pose: 'fist', to: (k) => [0, -1.4 * Math.min(1, k * 2)] }, { ms: 700, pose: null }], { y: 0.5 }).n('wind')).toBe(0);
    }
    expect(drive([{ ms: 6000, pose: 'open', to: (_k, s) => [0.06 * Math.sin(s * 5), 0.05 * Math.sin(s * 3)] }], { noise: 0.008 }).log).toEqual([]);
    // มือแบวางอยู่ต่ำมาก เช่น บนตัก
    const low = drive([{ ms: 3000, pose: 'open' }], { y: 0.86 }); expect(low.log).toEqual([]); expect(low.hand.engaged).toBe(false);
  });
  it('กำแล้วแบ ชี้ค้าง ในสภาพเดียวกันยังได้ผลเหมือนเดิม', () => {
    expect(drive([hello, { ms: 900, pose: 'fist' }, { ms: 900, pose: 'open' }], { noise: 0.008 }).log).toEqual(['lamps:false', 'lamps:true']);
    expect(drive([hello, { ms: 1500, pose: 'point' }], { noise: 0.008 }).log).toEqual(['star']);
  });
});
