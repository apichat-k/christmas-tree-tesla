import { describe, expect, it } from 'vitest';
import { press } from '../src/input/keys';
import { Touch } from '../src/input/touch';
import type { Commands, Hits } from '../src/show/commands';

function rig(opt: { ball?: boolean; star?: boolean; holding?: boolean } = {}) {
  const log: string[] = [], state = { holding: !!opt.holding };
  const say = (n: string) => (...a: unknown[]) => { if (n !== 'light' && n !== 'aim' && n !== 'turn' && n !== 'lift') log.push(n + (n === 'lamps' || !a.length ? '' : `:${a.map((x) => (typeof x === 'number' ? Math.sign(x) : x)).join()}`)); };
  const cmd = {
    get holding() { return state.holding; }, onTree: (x: number) => Math.abs(x) < 0.5, onStar: () => !!opt.star,
    pick: () => { if (opt.ball) { log.push('pick'); state.holding = true; return true; } return false; }, drop: () => { log.push('drop'); state.holding = false; },
    ...Object.fromEntries(['light', 'aim', 'lightOff', 'grab', 'turn', 'release', 'push', 'lift', 'zoom', 'home', 'wind', 'lamps', 'pickNext', 'snow', 'star', 'ribbon', 'heart'].map((n) => [n, say(n)])),
  };
  Object.defineProperty(cmd, 'holding', { get: () => state.holding });
  const t = new Touch(cmd as unknown as Commands & Hits);
  t.resize(1254, 784);
  return { t, log, cmd: cmd as unknown as Commands & Hits };
}
const C: [number, number] = [627, 400];
/** ลากผ่านจุดต่าง ๆ จุดละ 16 ms */
const drag = (t: Touch, pts: [number, number][], t0 = 0) => {
  t.down(1, ...pts[0]!, t0);
  pts.forEach((p, i) => { t.tick(t0 + i * 16); t.move(1, ...p, t0 + i * 16); });
  const end = t0 + pts.length * 16;
  t.up(1, ...pts.at(-1)!, end);
  return end;
};
const line = (dx: number, n: number, dy = 0): [number, number][] => Array.from({ length: n }, (_, i) => [C[0] + (dx * i) / (n - 1), C[1] + (dy * i) / (n - 1)]);

describe('แตะ', () => {
  it('แตะลูกแก้วหยิบ แตะอีกทีวาง', () => {
    const { t, log } = rig({ ball: true });
    t.down(1, ...C, 0); t.up(1, ...C, 90);
    expect(log).toEqual(['pick', 'lightOff']);
    const h = rig({ holding: true });
    h.t.down(1, 900, 200, 0); h.t.up(1, 900, 200, 90);
    expect(h.log).toEqual(['drop', 'lightOff']);
  });
  it('แตะดาว และแตะสองครั้งที่ต้น', () => {
    const a = rig({ star: true });
    a.t.down(1, ...C, 0); a.t.up(1, ...C, 80);
    expect(a.log).toContain('star');
    const b = rig();
    b.t.down(1, ...C, 0); b.t.up(1, ...C, 80); b.t.down(1, 630, 404, 220); b.t.up(1, 630, 404, 290);
    expect(b.log.filter((x) => x === 'heart')).toHaveLength(1);
  });
  it('แตะค้างที่ต้นสลับไฟครั้งเดียว ค้างนอกต้นไม่เกิดอะไร มือสั่นเล็กน้อยก็ยังนับ', () => {
    const { t, log } = rig();
    t.down(1, ...C, 0);
    for (let i = 0; i < 90; i++) { t.move(1, C[0] + (i % 3), C[1] - (i % 2), i * 16); t.tick(i * 16); }
    t.up(1, ...C, 1440);
    expect(log.filter((x) => x === 'lamps')).toHaveLength(1);
    const b = rig();
    b.t.down(1, 60, 400, 0); for (let i = 1; i < 57; i++) b.t.tick(i * 16); b.t.up(1, 60, 400, 950);
    expect(b.log).toEqual(['lightOff']);
  });
});

describe('ลาก', () => {
  it('ลากช้าหมุนอย่างเดียว ไม่เกิดลม', () => {
    const { t, log } = rig();
    drag(t, line(220, 50));
    expect(log).toEqual(['grab', 'release:false', 'lightOff']);
  });
  it('เริ่มลากช้ามากไม่ถูกตีความเป็นแตะค้าง', () => {
    const { t, log } = rig();
    drag(t, line(60, 130));
    expect(log).toEqual(['grab', 'release:false', 'lightOff']);
  });
  it('เครื่องสะดุดยาวระหว่างปัด ไม่กลายเป็นแตะค้าง', () => {
    const { t, log } = rig(), p = line(420, 9);
    t.tick(0); t.down(1, ...p[0]!, 5); t.tick(900);
    p.forEach((q, i) => t.move(1, ...q, 21 + i * 16));
    t.up(1, ...p.at(-1)!, 165); t.tick(1400);
    expect(log).toEqual(['grab', 'release:true', 'wind:1,0,1', 'lightOff']);
  });
  it('ปัดเร็วเกิดลมตามทิศ', () => {
    const r = rig(); drag(r.t, line(420, 9));
    expect(r.log).toEqual(['grab', 'release:true', 'wind:1,0,1', 'lightOff']);
    const l = rig(); drag(l.t, line(-420, 9, -200));
    expect(l.log).toContain('wind:-1,1,1');
  });
  it('ลากแล้วหยุดนิ่งก่อนปล่อย ไม่นับเป็นปัด', () => {
    const { t, log } = rig();
    drag(t, [...line(420, 9), ...Array.from({ length: 14 }, () => [1047, 400] as [number, number])]);
    expect(log.some((x) => x.startsWith('wind'))).toBe(false);
  });
  it('วาดวงกลมเรียกริบบิ้นครั้งเดียว แม้ลากตรงเข้ามาก่อน', () => {
    for (const dir of [1, -1]) {
      const { t, log } = rig();
      const ring = Array.from({ length: 70 }, (_, i) => [C[0] + 130 * Math.cos((dir * i) / 9), C[1] + 110 * Math.sin((dir * i) / 9)] as [number, number]);
      drag(t, [...line(130, 12), ...ring]);
      expect(log.filter((x) => x === 'ribbon')).toHaveLength(1);
      expect(log.some((x) => x.startsWith('wind'))).toBe(false);
    }
  });
  it('ลากไปกลับหรือซิกแซกไม่ใช่วงกลม', () => {
    const { t, log } = rig();
    drag(t, Array.from({ length: 150 }, (_, i) => [C[0] + 200 * Math.sin(i / 8), C[1] + 25 * Math.sin(i / 3)] as [number, number]));
    expect(log).not.toContain('ribbon');
  });
});

describe('สองนิ้ว', () => {
  const two = (t: Touch) => { t.down(1, 527, 400, 0); t.down(2, 727, 400, 20); };
  it('ถ่างนิ้วซูม ไม่ทำให้หิมะตก', () => {
    const { t, log } = rig();
    two(t);
    for (let i = 1; i < 60; i++) { t.move(1, 527 - i * 3, 400, 20 + i * 16); t.move(2, 727 + i * 3, 400, 20 + i * 16); t.tick(20 + i * 16); }
    expect(log.some((x) => x.startsWith('zoom'))).toBe(true); expect(log).not.toContain('snow');
  });
  it('แตะค้างนิ่ง 0.8 วินาทีหิมะตกครั้งเดียว', () => {
    const { t, log } = rig();
    two(t);
    for (let i = 1; i < 90; i++) { t.move(1, 527 + (i % 2), 400, 20 + i * 16); t.tick(20 + i * 16); }
    expect(log.filter((x) => x === 'snow')).toHaveLength(1);
  });
  it('ยกทีละนิ้วไม่ทำให้ต้นกระตุกหรือหยิบลูกแก้ว', () => {
    const { t, log } = rig({ ball: true });
    two(t); t.up(2, 727, 400, 200); t.move(1, 300, 300, 220); t.up(1, 300, 300, 240);
    expect(log).toEqual(['lightOff']);
  });
  it('หน้าต่างเสียโฟกัสกลางการลาก ปล่อยต้นไม้ให้', () => {
    const { t, log } = rig();
    t.down(1, ...C, 0); t.move(1, 700, 400, 16); t.cancel();
    expect(log).toEqual(['grab', 'release', 'lightOff']);
  });
});

it('คีย์บอร์ด: กดค้างไม่สลับไฟรัว แต่หมุนต่อเนื่องได้', () => {
  const { log, cmd } = rig();
  expect(press(cmd, 'Space', false)).toBe(true); press(cmd, 'Space', true); press(cmd, 'ArrowLeft', false); press(cmd, 'ArrowLeft', true);
  expect(press(cmd, 'Tab', false)).toBe(false);
  expect(log).toEqual(['lamps', 'push:-1', 'push:-1']);
});
