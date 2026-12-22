import { describe, expect, it } from 'vitest';
import { Show } from '../src/show/show';
import { TUNE } from '../src/show/tuning';
import { BARE } from '../src/tree/format';
import { tree } from './load';

const finite = (s: Show) => { const d = s.drive; return [d.spin, ...Object.values(d.cam), ...Object.values(d.lamps), ...Object.values(d.star), ...Object.values(d.hand), ...Object.values(d.snow)].every(Number.isFinite); };
const run = (s: Show, sec: number) => { for (let t = 0; t < sec; t += 1 / 60) s.update(1 / 60); };

describe('กำกับการแสดงโดยยังไม่มีต้นไม้สามมิติ', () => {
  it('ทุกคำสั่งเรียกได้ ไม่พังและไม่มีค่าที่คำนวณไม่ได้', () => {
    const s = new Show(BARE, 0.35); s.resize(773, 601); s.update(0);
    s.light(0.2, 0.1); s.grab(); s.turn(0.4); s.release(true); s.push(1); s.zoom(2, 0.2); s.lift(0.1); s.wind(1, 0, 1); s.aim(0, 0);
    expect(s.pick(0, 0)).toBe(false); s.pickNext(); s.drop(); s.snow(); s.star(); s.ribbon(); s.heart(); s.lamps(false); run(s, 12);
    expect(finite(s)).toBe(true); expect(s.holding).toBe(false); expect(s.busy).toBe(false);
  });
  it('แตะค้างที่ต้นในภาพนิ่งยังโดนต้น และไฟไล่ถึงดาวเหมือนเดิม', () => {
    const s = new Show(BARE, 0.35); s.resize(1254, 784); s.setLamps(false); s.update(0);
    expect(s.onTree(0, 0)).toBe(true); expect(s.onTree(0.9, 0)).toBe(false);
    s.lamps(true); run(s, 4); expect(s.drive.lamps.line).toBe(TUNE.lamps.top);
  });
  it('ต้นจริงมาทีหลัง ไฟ มุมกล้อง และหิมะเดินต่อจากเดิม', () => {
    const s = new Show(BARE, 0.35, true); s.resize(1254, 784); s.setLamps(false); s.lamps(true); s.zoom(1.5, 0); s.snow(); run(s, 0.8);
    expect(s.drive.spin).toBeCloseTo(0.35, 6);
    const was = { line: s.drive.lamps.line, d: s.drive.cam.distance, fall: s.drive.snow.fall };
    s.plant(tree); s.waiting = false; s.update(1 / 60);
    expect(Math.abs(s.drive.lamps.line - was.line)).toBeLessThan(0.05); expect(Math.abs(s.drive.cam.distance - was.d)).toBeLessThan(0.1); expect(s.drive.snow.fall).toBeGreaterThanOrEqual(was.fall);
    expect(s.drive.balls.length).toBeGreaterThan(0); run(s, 3); expect(s.drive.spin).toBeGreaterThan(0.4); s.pickNext(); expect(s.holding).toBe(true);
  });
});
