import { describe, expect, it } from 'vitest';
import { BALL, heartPoints, Show } from '../src/show/show';
import { Spring } from '../src/show/spring';
import { TUNE } from '../src/show/tuning';
import { tree } from './load';

const make = () => { const s = new Show(tree, 0.35); s.resize(1254, 784); s.update(0); return s; };
const run = (s: Show, sec: number, each?: () => void, dt = 1 / 60) => { for (let t = 0; t < sec; t += dt) { s.update(dt); each?.(); } };
const finite = (s: Show) => {
  const d = s.drive, n = [d.spin, ...Object.values(d.cam), ...Object.values(d.lamps), ...Object.values(d.star), ...Object.values(d.hand), d.ribbon.head, d.ribbon.tail, ...Object.values(d.snow)];
  return n.every(Number.isFinite) && d.balls.every(Number.isFinite) && d.bend.every(Number.isFinite);
};

describe('สปริง', () => {
  it('ให้ผลเท่ากันไม่ว่าเฟรมถี่หรือห่าง', () => {
    for (const z of [1, 0.4]) {
      const a = new Spring(0, 8, z), b = new Spring(0, 8, z);
      a.to = b.to = 1;
      for (let i = 0; i < 60; i++) a.step(1 / 60);
      for (let i = 0; i < 10; i++) b.step(0.1);
      expect(a.x).toBeCloseTo(b.x, 6);
    }
  });
});

describe('ไฟมือ', () => {
  it('หลบให้ช่วงไฟไล่ขึ้นยอด แล้วค่อยกลับมา', () => {
    const s = make(); s.setLamps(false); run(s, 0.5); s.light(0.3, 0.2); run(s, 1);
    const full = s.drive.hand.power; let least = Infinity, jump = 0, was = full;
    s.lamps(true);
    run(s, 1.6, () => { const p = s.drive.hand.power; if (s.drive.lamps.line > 0.8 && s.drive.lamps.line < 1.8) least = Math.min(least, p); jump = Math.max(jump, Math.abs(p - was)); was = p; });
    expect(least).toBeLessThan(full * 0.2); expect(jump).toBeLessThan(full * 0.16);
    run(s, 4); expect(s.drive.hand.power).toBeGreaterThan(full * 0.95);
  });
});

describe('หมุน', () => {
  it('หมุนเองช้า ๆ และหยุดเมื่อขอลดการเคลื่อนไหว', () => {
    const s = make(), a = s.drive.spin;
    run(s, 4);
    expect(s.drive.spin - a).toBeCloseTo(4 * TUNE.turn.idle, 2);
    s.calm = true; run(s, 12);
    const b = s.drive.spin; run(s, 2);
    expect(Math.abs(s.drive.spin - b)).toBeLessThan(0.001);
  });
  it('ลากแล้วปล่อยมีแรงเฉื่อยทิศเดิม แล้วกลับมาช้า', () => {
    const s = make();
    s.grab();
    run(s, 0.4, () => s.turn(0.03));
    const a = s.drive.spin;
    s.release();
    run(s, 0.5);
    expect(s.drive.spin - a).toBeGreaterThan(0.25);
    run(s, 9);
    const b = s.drive.spin; run(s, 1);
    expect(s.drive.spin - b).toBeCloseTo(TUNE.turn.idle, 2);
  });
});

describe('ไฟประดับ', () => {
  const at = (s: Show, y: number) => (y < s.drive.lamps.line ? 1 : 0);
  it('ดับจากยอดลงโคน ติดจากโคนขึ้นยอด จบที่ดาววาบ', () => {
    const s = make();
    s.lamps(false);
    run(s, 0.9);
    expect([at(s, 2.0), at(s, 0.4)]).toEqual([0, 1]);
    run(s, 3);
    expect(at(s, 0.1)).toBe(0);
    s.lamps(true);
    run(s, 1.2);
    expect([at(s, 0.4), at(s, 2.0)]).toEqual([1, 0]);
    let peak = 0;
    run(s, 3, () => { peak = Math.max(peak, s.drive.star.gain); });
    expect(peak).toBeGreaterThan(1.8);
    expect(s.drive.lamps.line).toBe(TUNE.lamps.top);
    expect(s.drive.star.gain).toBeCloseTo(1, 1);
  });
  it('เปลี่ยนใจกลางทางได้โดยไม่กระโดด', () => {
    const s = make();
    let last = s.drive.lamps.line, jump = 0;
    for (let k = 0; k < 9; k++) { s.lamps(); run(s, 0.35, () => { jump = Math.max(jump, Math.abs(s.drive.lamps.line - last)); last = s.drive.lamps.line; }); }
    expect(jump).toBeLessThan(0.05);
  });
});

describe('ซูม', () => {
  it('อยู่ในช่วง ไม่ทะลุเข้ากิ่ง และกลับมุมเต็มได้', () => {
    const s = make();
    for (let i = 0; i < 40; i++) s.zoom(1.3, -0.4);
    run(s, 3);
    const near = s.drive.cam.distance;
    expect(near).toBeGreaterThan(0.6); expect(near).toBeLessThan(1.2);
    s.home(); run(s, 3);
    expect(s.drive.cam.distance).toBeCloseTo(TUNE.view.distance, 1);
    expect(s.drive.cam.y).toBeCloseTo(1, 1);
  });
});

describe('ลูกแก้ว', () => {
  const pos = (s: Show, i: number) => [...s.drive.balls.subarray(i * BALL, i * BALL + 3)];
  const home = (s: Show, i: number) => s.sway.hang(i);
  const far = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

  it('หยิบมาใกล้กล้อง โฟกัสตาม แล้วกลับที่เดิม', () => {
    const s = make();
    s.pickNext();
    expect(s.holding).toBe(true);
    run(s, 3);
    const id = s.drive.hero;
    expect(id).toBeGreaterThanOrEqual(0);
    expect(far(pos(s, id), home(s, id))).toBeGreaterThan(1.5);
    expect(s.drive.cam.focus).toBeLessThan(0.8);
    s.drop(); run(s, 5);
    expect(s.drive.hero).toBe(-1);
    expect(far(pos(s, id), home(s, id))).toBeLessThan(0.002);
  });
  it('ลูกที่หยิบอยู่ในจอตลอดทางทั้งไปและกลับ', () => {
    for (let skip = 1; skip < 9; skip++) {
      const s = make();
      for (let k = 0; k < skip; k++) s.pickNext();
      const id = s['heroId'] as number, o = tree.ornament;
      let out = 0;
      const watch = () => {
        const [x, y, z] = pos(s, id) as [number, number, number], w = s['toWorld'](x, y - o[id * 12 + 5]! - o[id * 12 + 3]! * 1.225, z), p = s['project'](...w);
        out = Math.max(out, Math.abs(p.x), Math.abs(p.y));
      };
      run(s, 3, watch); s.drop(); run(s, 4, watch);
      expect(out).toBeLessThan(0.95);
    }
  });
  it('แตะตรงลูกแก้วได้ลูกนั้น แตะที่ว่างไม่ได้อะไร', () => {
    const s = make();
    expect(s.pick(1.4, 0.8)).toBe(false);
    expect(s.pick(0.23, -0.17)).toBe(true);
  });
  it('หัวใจ: ทุกลูกออกไปแล้วกลับครบ ไม่กระโดด แม้หยิบกลางทาง', () => {
    const s = make(), n = tree.ornaments;
    let jump = 0, prev = Array.from({ length: n }, (_, i) => pos(s, i));
    const watch = () => { const now = Array.from({ length: n }, (_, i) => pos(s, i)); now.forEach((p, i) => { jump = Math.max(jump, far(p, prev[i]!)); }); prev = now; };
    s.heart(); run(s, 3.4, watch);
    const out = prev.filter((p, i) => far(p, home(s, i)) > 0.3).length;
    expect(out).toBeGreaterThan(n - 3);
    s.pickNext(); run(s, 2, watch);
    s.drop(); run(s, 9, watch);
    expect(prev.every((p, i) => far(p, home(s, i)) < 0.003)).toBe(true);
    expect(jump).toBeLessThan(0.28);
  });
  it('จุดบนหัวใจห่างเท่า ๆ กัน', () => {
    const p = heartPoints(26), d = p.map((a, i) => { const b = p[(i + 1) % 26]!; return Math.hypot(a[0] - b[0], a[1] - b[1]); });
    expect(Math.max(...d) / Math.min(...d)).toBeLessThan(1.5);
  });
});

describe('ลม', () => {
  it('ปลายกิ่งไหวก่อนโคน ลูกแก้วแกว่ง แล้วสงบ', () => {
    const s = make(), n = tree.branches;
    s.wind(1, 0, 1);
    let tip = 0, mid = 0, tipAt = 0, midAt = 0, swing = 0, t = 0;
    run(s, 2.5, () => {
      t += 1 / 60;
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) { a += Math.hypot(s.drive.bend[i * 4]!, s.drive.bend[i * 4 + 2]!); b += Math.hypot(s.drive.bend[(n + i) * 4]!, s.drive.bend[(n + i) * 4 + 2]!); }
      if (a / n > tip) { tip = a / n; tipAt = t; } if (b / n > mid) { mid = b / n; midAt = t; }
      swing = Math.max(swing, ...s.sway.swing.map(Math.abs));
    });
    expect(tip).toBeGreaterThan(0.012); expect(tip).toBeLessThan(0.09);
    expect(midAt).toBeGreaterThan(tipAt);
    expect(swing).toBeGreaterThan(0.15);
    run(s, 12);
    expect(Math.max(...s.sway.swing.map(Math.abs))).toBeLessThan(0.03);
  });
});

describe('หิมะและเอฟเฟกต์ยาว', () => {
  it('ตก สะสม แล้วละลายหมดเอง', () => {
    const s = make();
    s.snow(); run(s, 13);
    expect(s.drive.snow.fall).toBeGreaterThan(0.9); expect(s.drive.snow.cover).toBeGreaterThan(0.6);
    run(s, 45);
    expect(s.drive.snow.fall).toBeLessThan(0.001); expect(s.drive.snow.cover).toBe(0);
  });
  it('ริบบิ้นและลำแสงจบเอง', () => {
    const s = make();
    s.ribbon(); s.star(); run(s, 2);
    expect(s.drive.ribbon.on).toBe(true); expect(s.drive.star.beam).toBeGreaterThan(0.8);
    run(s, 8);
    expect(s.drive.ribbon.on).toBe(false); expect(s.drive.star.beam).toBeLessThan(0.001);
    expect(s.busy).toBe(false);
  });
});

it('สั่งมั่วต่อเนื่อง 3 นาทีด้วยเฟรมเรตไม่คงที่ ค่าไม่พัง และจบแล้วกลับสภาพเดิม', () => {
  const s = make();
  let seed = 7;
  const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const acts = [
    () => s.light(R() * 3 - 1.5, R() * 2 - 1), () => s.lightOff(), () => s.grab(), () => s.turn(R() - 0.5), () => s.release(R() > 0.5), () => s.push(R() > 0.5 ? 1 : -1),
    () => s.lift(R() - 0.5), () => s.zoom(0.6 + R(), R() * 2 - 1), () => s.home(), () => s.wind(R() - 0.5, R() - 0.5, R()), () => s.lamps(), () => s.pick(R() - 0.5, R() * 2 - 1),
    () => s.pickNext(), () => s.drop(), () => s.snow(), () => s.star(), () => s.ribbon(), () => s.heart(),
  ];
  let ok = true;
  for (let t = 0; t < 180;) { const dt = 0.004 + R() * 0.12; t += dt; if (R() < 0.3) acts[Math.floor(R() * acts.length)]!(); s.update(dt); ok &&= finite(s); }
  expect(ok).toBe(true);
  s.release(); s.home(); s.lamps(true); s.lightOff(); run(s, 70);
  expect(s.busy).toBe(false);
  expect(s.drive.snow.cover).toBe(0);
  expect(Math.max(...Array.from({ length: tree.ornaments }, (_, i) => s.drive.balls[i * BALL + 6]!))).toBe(0);
}, 20000);
