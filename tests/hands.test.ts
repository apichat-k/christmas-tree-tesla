import { describe, expect, it } from 'vitest';
import { HandControl } from '../src/hands/control';
import { OneEuro } from '../src/hands/filter';
import { classify, readHand } from '../src/hands/pose';
import { HANDS } from '../src/hands/tuning';
import type { Commands, Hits } from '../src/show/commands';
import { Show } from '../src/show/show';
import { scene, type Shot } from './hands-load';
import { tree } from './load';

const QUIET = new Set(['light', 'aim', 'turn', 'zoom', 'onTree']);
interface Out { log: string[]; at: Record<string, number>; turn: number; zoom: number; lights: [number, number][]; show: Show; hand: HandControl; step: number }

/** เล่นผลจับมือผ่าน HandControl ต่อเข้า Show ตัวจริง เดินภาพ 60 เฟรม/วิ คั่นระหว่างผลแต่ละครั้ง */
function play(shots: Shot[], opt: { mirrored?: boolean; each?: (o: Out, t: number) => void } = {}): Out {
  const show = new Show(tree, 0.35); show.resize(1254, 784); show.update(0);
  const o = { log: [], at: {}, turn: 0, zoom: 1, lights: [], show, step: 0 } as unknown as Out;
  let now = 0;
  const cmd = new Proxy(show, { get(s, k: string) {
    const v = (s as unknown as Record<string, unknown>)[k];
    if (typeof v !== 'function') return v;
    return (...a: number[]) => {
      const r = v.apply(s, a);
      if (k === 'turn') o.turn += a[0]!; if (k === 'zoom') o.zoom *= a[0]!; if (k === 'light') o.lights.push([a[0]!, a[1]!]);
      if (!QUIET.has(k)) { const n = k + (k === 'lamps' ? `:${a[0]}` : k === 'pick' ? `:${r}` : k === 'release' && a[0] ? ':flick' : k === 'wind' ? `:${Math.sign(Math.round(a[0]! * 1.4))}` : ''); o.log.push(n); o.at[n] ??= now; }
      return r;
    };
  } }) as unknown as Commands & Hits;
  const c = (o.hand = new HandControl(cmd));
  c.mirrored = !!opt.mirrored; c.resize(1254, 784);
  let i = 0, spin = show.drive.spin, dist = show.drive.cam.distance;
  const end = shots.at(-1)!.t + 200;
  for (now = 0; now <= end; now += 1000 / 60) {
    while (i < shots.length && shots[i]!.t <= now) { c.frame(now + 1, shots[i]!.hands, 4 / 3); i++; }
    c.tick(now + 1); show.update(1 / 60);
    o.step = Math.max(o.step, Math.abs(show.drive.spin - spin), Math.abs(show.drive.cam.distance - dist) / dist);
    spin = show.drive.spin; dist = show.drive.cam.distance;
    opt.each?.(o, now);
  }
  return o;
}
const map = (shots: Shot[], f: (p: { x: number; y: number }) => { x: number; y: number }, label = (l: string) => l): Shot[] =>
  shots.map((s) => ({ t: s.t, hands: s.hands.map((h) => ({ ...h, label: label(h.label), lm: h.lm.map(f) })) }));
const lose = (shots: Shot[], a: number, b: number) => shots.map((s) => (s.t >= a && s.t < b ? { t: s.t, hands: [] } : s));
/** ต่อท้าย: ยืดเวลาหลังจุด at ออกไป add ms โดยไม่มีมือในช่วงนั้น */
const pause = (shots: Shot[], at: number, add: number) => {
  const gap = Array.from({ length: Math.round(add / 66.7) }, (_, i) => ({ t: at + i * 66.7, hands: [] }));
  return [...shots.filter((s) => s.t < at), ...gap, ...shots.filter((s) => s.t >= at).map((s) => ({ t: s.t + add, hands: s.hands }))];
};
/** วิดีโอซูมหยุดนิ่งหลังจีบ 0.6 วิ ซึ่งตอนนี้แปลว่าหยิบ จึงตัดช่วงนิ่งออกให้เหมือนคนที่จีบแล้วยกเลย */
const prompt = (shots: Shot[]) => [...shots.filter((s) => s.t < 1560), ...shots.filter((s) => s.t >= 1900).map((s) => ({ t: s.t - 340, hands: s.hands }))];
const script = (n: string) => (n === 'zoom' ? prompt(scene(n)) : scene(n));
const count = (o: Out, n: string) => o.log.filter((x) => x === n).length;

describe('ท่าหลัก', () => {
  it('แบมือครบเวลาจึงเริ่มรับ แล้วเลื่อนช้าหมุนต้น หยุดนิ่งแล้วปล่อย', () => {
    const o = play(scene('turn'));
    expect(o.log).toEqual(['grab', 'release', 'lightOff'].slice(0, o.log.length)); expect(o.log.length).toBeGreaterThan(1);
    // ผู้ใช้เลื่อนมือขวาออกไปทางขวาของตัวเอง ต้นต้องหมุนตามไปทางขวา
    expect(o.turn).toBeGreaterThan(0.4);
    expect(o.lights.at(-1)![0]).toBeGreaterThan(o.lights[0]![0] + 0.3);
  });
  it('กำแล้วแบ: ไฟดับ แล้วติด อย่างละครั้ง ตอบสนองทันมือ', () => {
    const o = play(scene('lamps'));
    expect(o.log).toEqual(['lightOff', 'lamps:false', 'lamps:true']);
    // ในบท: กำสนิทที่ 1.75 วิ แบสุดที่ 3.55 วิ
    expect(o.at['lamps:false']!).toBeLessThan(2050);
    expect(o.at['lamps:true']!).toBeLessThan(3800);
    expect(o.show.lampsOn).toBe(true);
  });
  it('ปัดเร็วเกิดลมตามทิศครั้งเดียว แม้ภาพเบลอจนมือหลุดบางเฟรม และดึงมือกลับไม่เกิดลมย้อน', () => {
    const o = play(scene('swipe'));
    expect(o.log.filter((x) => x.startsWith('wind'))).toEqual(['wind:-1']);
    expect(o.log).toContain('release:flick');
  });
  it('เครื่องช้าจนตรวจได้แค่ 7–10 ครั้งต่อวินาที การปัดยังเป็นลมครั้งเดียว', () => {
    const s = scene('swipe');
    for (const keep of [(i: number) => i % 2 === 0, (i: number) => i % 2 === 1, (i: number) => i % 3 !== 0, (i: number) => i % 3 !== 1, (i: number) => i % 3 !== 2])
      expect(play(s.filter((_, i) => keep(i))).log.filter((x) => x.startsWith('wind'))).toEqual(['wind:-1']);
  });
  it('ปัดออกนอกเฟรมก็เกิดลม', () => {
    expect(play(scene('swipeout')).log.filter((x) => x.startsWith('wind'))).toEqual(['wind:1']);
  });
  it('จีบบนที่ว่างแล้วเลื่อนขึ้นซูมเข้า เลื่อนลงซูมออก ทั้งจีบแบบนิ้วเหยียดและนิ้วงอ', () => {
    const up = play(prompt(scene('zoom'))), down = play(prompt(scene('zoom2')));
    expect(up.log).toEqual([]); expect(up.zoom).toBeGreaterThan(2);
    expect(down.log).toEqual([]); expect(down.zoom).toBeLessThan(0.6);
  });
  it('จีบตรงลูกแก้วหยิบขึ้นมา คลายนิ้วแล้วปล่อย', () => {
    const o = play(scene('hold'), { each: (s, t) => { if (t > 2200 && t < 3800) expect(s.show.holding).toBe(true); } });
    expect(o.log).toEqual(['pick:true', 'drop']); expect(o.zoom).toBe(1);
  });
  it('ชูสองนิ้วค้างหิมะตกครั้งเดียว ชี้ขึ้นค้างดาวสว่างครั้งเดียว', () => {
    const a = play(scene('snow')), b = play(scene('star'));
    expect(a.log).toEqual(['snow']); expect(b.log).toEqual(['star']);
    // ทำท่าเสร็จที่ 1.35 วิ ค้าง 0.6 และ 0.8 วิ บวกเวลาอ่านท่าเล็กน้อย
    for (const [t, hold] of [[a.at.snow!, 600], [b.at.star!, 800]] as const) { expect(t).toBeGreaterThan(1150 + hold); expect(t).toBeLessThan(1600 + hold); }
  });
  it('ชี้วาดวงกลมได้ริบบิ้น ไม่ใช่ดาว', () => {
    const o = play(scene('circle'));
    expect(count(o, 'ribbon')).toBe(1); expect(o.log).not.toContain('star');
  });
  it('สองมือเป็นหัวใจ ไม่ถูกอ่านเป็นจีบหรือกำ', () => {
    expect(play(scene('heart')).log).toEqual(['heart']);
  });
});

describe('สิ่งที่ต้องไม่ทำอะไรเลย', () => {
  it('จับพวงมาลัยและหมุนพวงมาลัย', () => {
    for (const n of ['wheel', 'wheel2']) { const o = play(scene(n)); expect(o.log).toEqual([]); expect(o.lights).toHaveLength(0); }
  });
  it('แบมือผ่านหน้ากล้อง', () => {
    const o = play(scene('pass'));
    expect(o.log).toEqual([]); expect(o.lights).toHaveLength(0);
  });
  it('เริ่มรับแล้วเอามือกลับไปจับพวงมาลัย: เลิกรับเงียบ ๆ ไฟไม่ดับ', () => {
    const o = play(scene('towheel'));
    expect(o.log.filter((x) => x !== 'lightOff')).toEqual([]);
    expect(o.hand.engaged).toBe(false); expect(o.show.lampsOn).toBe(true);
  });
  it('มือเล็กเกินไป ต่ำเกินไป หรือหันหลังมือ', () => {
    const s = scene('lamps');
    expect(play(map(s, (p) => ({ x: 0.5 + (p.x - 0.5) * 0.4, y: 0.4 + (p.y - 0.4) * 0.4 }))).log).toEqual([]);
    expect(play(map(s, (p) => ({ x: p.x, y: p.y + 0.36 }))).log).toEqual([]);
    expect(play(map(s, (p) => p, (l) => (l === 'Right' ? 'Left' : 'Right'))).log).toEqual([]);
  });
});

describe('มือหลุดเฟรมกลางท่า', () => {
  it('ถือลูกแก้วอยู่แล้วหลุดไป 0.8 วินาที ยังถือต่อ', () => {
    const o = play(lose(scene('hold'), 2300, 3100));
    expect(o.log).toEqual(['pick:true', 'drop']); expect(o.at.drop!).toBeGreaterThan(3800);
  });
  it('หลุดเกิน 1.5 วินาที ปล่อยลูกแก้วและเลิกรับ', () => {
    const o = play(pause(scene('hold'), 2300, 2600));
    expect(o.log.slice(0, 3)).toEqual(['pick:true', 'drop', 'lightOff']);
    expect(o.at.drop! - 2300).toBeGreaterThan(1300); expect(o.at.drop! - 2300).toBeLessThan(1750);
  });
  it('หลุดตอนกำมือ ไฟยังดับ และติดเมื่อกลับมาแบมือ', () => {
    const o = play(pause(scene('lamps'), 2600, 2500), { each: (s, t) => { if (t > 2300 && t < 5800) expect(s.show.lampsOn).toBe(false); } });
    expect(count(o, 'lamps:false')).toBe(1); expect(count(o, 'lamps:true')).toBe(1); expect(o.show.lampsOn).toBe(true);
  });
  it('หลุดขณะหมุน ต้นถูกปล่อยให้เฉื่อยต่อ ไม่ค้างอยู่ในมือ', () => {
    const o = play(lose(scene('turn'), 2600, 9000));
    expect(count(o, 'grab')).toBe(1); expect(count(o, 'release')).toBe(1); expect(o.at.release! - 2600).toBeLessThan(400);
    expect(o.step).toBeLessThan(0.04);
  });
  it('มือโผล่กลับมาคนละที่ ต้นไม่กระโดด', () => {
    const s = scene('lamps').filter((f) => f.t < 1500), jump = map(s, (p) => ({ x: p.x - 0.18, y: p.y })).map((f) => ({ ...f, t: f.t + 2000 })).filter((f) => f.t > 2300);
    const o = play([...s, ...jump]);
    expect(Math.abs(o.turn)).toBeLessThan(0.02);
  });
  it('กล้องหยุดกลางท่า ทุกอย่างถูกวางลง', () => {
    const o = play(scene('hold').filter((f) => f.t < 2300));
    o.hand.rest();
    expect(o.log).toEqual(['pick:true', 'drop', 'lightOff']); expect(o.hand.engaged).toBe(false);
  });
});

describe('สภาพจริงที่ไม่สมบูรณ์', () => {
  const MAIN: Record<string, string> = { lamps: 'lightOff,lamps:false,lamps:true', zoom: '', hold: 'pick:true,drop', snow: 'snow', star: 'star', heart: 'heart' };
  it('กล้องที่กลับภาพมาแล้วให้ผลเหมือนกัน เมื่อบอกว่ากลับแล้ว', () => {
    const swap = (l: string) => (l === 'Right' ? 'Left' : 'Right');
    for (const n of ['turn', 'lamps', 'swipe', 'zoom']) {
      const a = play(scene(n)), b = play(map(scene(n), (p) => ({ x: 1 - p.x, y: p.y }), swap), { mirrored: true });
      expect(b.log).toEqual(a.log); expect(b.turn).toBeCloseTo(a.turn, 5);
    }
  });
  it('พิกัดสั่นและบางภาพจับไม่ได้ ท่าหลักยังได้ผลเดิม ไม่มีคำสั่งแถม', () => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let round = 0; round < 6; round++) for (const [n, want] of Object.entries(MAIN)) {
      const s = script(n).map((f) => ({ t: f.t, hands: rnd() < 0.12 ? [] : f.hands.map((h) => ({ ...h, lm: h.lm.map((p) => ({ x: p.x + (rnd() - 0.5) * 0.007, y: p.y + (rnd() - 0.5) * 0.009 })) })) }));
      expect(`${n} ${play(s).log.filter((x) => x !== 'grab' && x !== 'release').join()}`).toBe(`${n} ${want}`);
    }
  });
  it('ตรวจได้เพียงราว 11 ครั้งต่อวินาที ท่าหลักยังใช้ได้', () => {
    for (const [n, want] of Object.entries(MAIN)) expect(`${n} ${play(script(n).filter((_, i) => i % 4 !== 3)).log.join()}`).toBe(`${n} ${want}`);
    expect(play(scene('circle').filter((_, i) => i % 4 !== 3)).log).toContain('ribbon');
  });
  it('แตะจอระหว่างใช้มือ การแตะมาก่อน', () => {
    const s = scene('hold'), show = new Show(tree, 0.35); show.resize(1254, 784); show.update(0);
    const c = new HandControl(show); c.resize(1254, 784);
    for (const f of s.filter((x) => x.t < 2200)) c.frame(f.t + 1, f.hands, 4 / 3);
    expect(show.holding).toBe(true);
    c.yield(2200); expect(show.holding).toBe(false); expect(c.engaged).toBe(false);
    for (const f of s.filter((x) => x.t >= 2200 && x.t < 3300)) c.frame(f.t + 1, f.hands, 4 / 3);
    expect(c.engaged).toBe(false);
  });
  it('สลับท่ามั่ว ๆ ต่อกันสองนาที ภาพไม่กระโดดและค่าไม่พัง', () => {
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const names = ['turn', 'lamps', 'swipe', 'zoom', 'zoom2', 'hold', 'snow', 'star', 'circle', 'heart', 'towheel', 'swipeout'], shots: Shot[] = [];
    let t = 0;
    while (t < 120000) {
      const s = scene(names[Math.floor(rnd() * names.length)]!), a = Math.floor(rnd() * s.length * 0.6), b = a + 6 + Math.floor(rnd() * 40);
      for (const f of s.slice(a, b)) shots.push({ t: (t += 45 + rnd() * 50), hands: f.hands });
      if (rnd() < 0.2) t += rnd() * 2500;
    }
    const o = play(shots), d = o.show.drive;
    expect([d.spin, d.cam.distance, d.cam.y, d.lamps.line].every(Number.isFinite)).toBe(true);
    expect(d.balls.every(Number.isFinite)).toBe(true);
    expect(o.step).toBeLessThan(0.09);
  });
});

describe('ส่วนย่อย', () => {
  it('อ่านท่าจากภาพเดียวได้ตรง และขอบเข้ากับขอบออกต่างกัน', () => {
    const at = (n: string, t: number) => readHand(scene(n).find((f) => f.t >= t)!.hands[0]!, 4 / 3, false)!;
    expect(classify(at('lamps', 1300), 'none', false, false)).toBe('open');
    expect(classify(at('lamps', 2500), 'none', false, false)).toBe('fist');
    expect(classify(at('zoom', 2000), 'none', false, false)).toBe('pinch');
    expect(classify(at('snow', 2000), 'none', false, false)).toBe('two');
    expect(classify(at('star', 2000), 'none', false, false)).toBe('point');
    const h = { ...at('zoom', 2000), pinch: (HANDS.finger.pinch + HANDS.finger.pinchKeep) / 2 };
    expect(classify(h, 'none', false, false)).not.toBe('pinch'); expect(classify(h, 'pinch', false, false)).toBe('pinch');
  });
  it('One Euro: มือนิ่งไม่สั่น มือเร็วตามทัน', () => {
    const F = HANDS.filter, still = new OneEuro(F.minCutoff, F.beta, F.dCutoff), fast = new OneEuro(F.minCutoff, F.beta, F.dCutoff);
    let raw = 0, out = 0, a = 0, b = 0;
    for (let i = 0; i < 60; i++) { const v = (i % 2 ? 1 : -1) * 0.012, x = still.next(v, i * 66); if (i > 10) { raw = Math.max(raw, Math.abs(v - a)); out = Math.max(out, Math.abs(x - b)); } a = v; b = x; }
    expect(out).toBeLessThan(raw * 0.6);
    let y = 0; for (let i = 0; i < 12; i++) y = fast.next(i * 0.2, i * 66);
    expect(11 * 0.2 - y).toBeLessThan(0.15);
  });
});
