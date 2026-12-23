import { describe, expect, it } from 'vitest';
import { Governor, pickTier, tooSlow, type Tier } from '../src/scene/quality';

const run = (tier: Tier, ms: number, seconds: number) => {
  const seen: string[] = [];
  const g = new Governor(tier, (t, s) => seen.push(`${t} ${s.toFixed(2)}`));
  for (let t = 0; t < seconds * 1000; t += ms) g.frame(ms);
  return { g, seen };
};

describe('เลือกระดับคุณภาพ', () => {
  it('เลือกจากเวลาวาดจริง', () => expect([3, 12, 40].map((ms) => pickTier(ms))).toEqual(['high', 'mid', 'low']));
  it('เฟรมลื่นไม่เปลี่ยนอะไร', () => expect(run('high', 16.7, 60).seen).toEqual([]));
  it('ลดความละเอียดก่อนแล้วค่อยลดระดับ และไม่ลงต่ำกว่าระดับล่างสุด', () => {
    const { g, seen } = run('high', 40, 60);
    expect(seen[0]).toBe('high 0.86');
    expect(seen).toContain('mid 0.90');
    expect(g.tier).toBe('low');
    expect(g.scale).toBeGreaterThan(0.38);
  });
  it('จำระดับจากคราวก่อนได้ แต่วัดซ้ำแล้วเลื่อนขึ้นหรือลงได้', () => {
    expect(pickTier(3, 'low')).toBe('mid'); expect(pickTier(20, 'low')).toBe('low');
    expect(pickTier(10, 'high')).toBe('high'); expect(pickTier(20, 'high')).toBe('mid'); expect(pickTier(70, 'high')).toBe('low');
  });
  it('ค่าที่วัดจาก Model 3 จริงได้ระดับกลางเสมอ ไม่ว่าคราวก่อนจะจบที่ระดับไหน', () => {
    expect(pickTier(15.2, 'mid')).toBe('mid'); expect(pickTier(11.3, 'low')).toBe('mid');
  });
  it('ลดสุดแล้วยังกระตุกจึงยอมใช้ภาพถ่าย แต่ 15 fps ยังไม่ถือว่ากระตุก', () => {
    expect(run('low', 200, 40).g.stuck).toBe(true); expect(run('low', 66, 60).g.stuck).toBe(false);
    expect(tooSlow(60)).toBe(false); expect(tooSlow(400)).toBe(true);
  });
  it('ระดับล่างยอมรับ 30 fps', () => expect(run('low', 33.3, 60).seen).toEqual([]));
  it('เครื่องช้ามาก (300 ms ต่อเฟรม) ยังปรับลงได้', () => expect(run('mid', 300, 60).g.tier).toBe('low'));
  it('สลับแท็บกลับมาไม่ทำให้คุณภาพตก', () => {
    const { g, seen } = run('high', 16.7, 5);
    g.frame(60000);
    for (let i = 0; i < 300; i++) g.frame(16.7);
    expect(seen).toEqual([]);
  });
  it('ไม่แกว่งขึ้นลงไม่รู้จบ', () => {
    const seen: number[] = [];
    let slow = true;
    const g = new Governor('mid', (_t, s) => { seen.push(s); slow = s > 0.9; });
    for (let t = 0; t < 600000; t += 16.7) g.frame(slow ? 30 : 16.7);
    expect(seen.length).toBeLessThan(8);
  });
});
