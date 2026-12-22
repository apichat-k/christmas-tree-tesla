import { describe, expect, it } from 'vitest';
import { GUIDE, Guide, type Mode, type Scene, type View } from '../src/ui/guide';

const calm: Scene = { asking: false, engaged: false, fist: false, starting: 0, pressing: 0, dwelling: 0, lit: false, climb: 0, busy: false, flat: false };
/** เดินเวลาทีละ 50 ms โดยให้ฉากเปลี่ยนตามบท */
function stage(mode: Mode, lessons = GUIDE.order) {
  const g = new Guide(), s = { ...calm }, seen: string[] = []; let t = 0, view: View | null = null, ended = 0, gifts = 0;
  g.onend = () => { ended++; }; g.ongift = () => { gifts++; };
  g.tick(0, s); g.start(mode, lessons);
  const run = (ms: number, each?: (k: number) => void) => { for (let k = 0; k < ms; k += 50) { t += 50; each?.(k / ms); view = g.tick(t, s); const n = view ? `${view.lesson}:${view.step}${view.done ? '!' : ''}` : '-'; if (seen.at(-1) !== n) seen.push(n); } };
  return { g, s, seen, run, get view() { return view; }, get ended() { return ended; }, get gifts() { return gifts; } };
}
const light = (x: ReturnType<typeof stage>) => {
  const { s, run } = x;
  run(300); s.engaged = true; run(500); s.fist = true; run(400); s.fist = false; s.lit = true; run(1400, (k) => { s.climb = k; }); s.climb = 1; run(100);
};

describe('การสอน', () => {
  it('ท่าแรกคือแบมือ กำ แล้วแบ จบเมื่อไฟถึงดาว ภายใน 10 วินาที', () => {
    const x = stage('hand'); light(x);
    expect(x.seen).toEqual(['light:raise', 'light:fist', 'light:open', 'light:open!']);
    expect(x.view!.progress).toBe(1);
  });
  it('เส้นสว่างตามไฟบนต้น ไม่ถอยหลังระหว่างไต่', () => {
    const x = stage('hand'); x.run(100); x.s.engaged = true; x.s.fist = true; x.run(200); x.s.fist = false; x.s.lit = true;
    let was = -1; x.run(1000, (k) => { x.s.climb = k; if (x.view) { expect(x.view.progress).toBeGreaterThanOrEqual(was); was = x.view.progress; } });
  });
  it('มือหลุดก่อนกำ กลับไปขอให้แบมือใหม่ แล้วทำต่อได้', () => {
    const x = stage('hand'); x.run(200); x.s.engaged = true; x.run(300); x.s.engaged = false; x.run(300); light(x);
    expect(x.seen).toEqual(['light:raise', 'light:fist', 'light:raise', 'light:fist', 'light:open', 'light:open!']);
  });
  it('ฉากสามมิติหายไประหว่างสอน เหลือเฉพาะท่าที่ภาพถ่ายทำได้', () => {
    const x = stage('touch'); x.g.keep(GUIDE.flat); x.run(200); expect(x.view!.lesson).toBe('light'); x.g.stop();
    x.g.start('touch', ['turn', 'zoom']); x.run(200); expect(x.view!.lesson).toBe('turn');
    x.g.keep(GUIDE.flat); x.run(100); expect(x.view).toBeNull(); x.run(3000); expect(x.view!.lesson).toBe('zoom');
  });
  it('ฉากสามมิติยังไม่มา สอนท่าที่ทำได้ก่อน แล้วค่อยสอนที่เหลือเมื่อมาถึง', () => {
    const x = stage('touch'); x.s.flat = true; x.g.start('touch', ['turn', 'wind', 'zoom']);
    x.run(200); expect(x.view!.lesson).toBe('zoom'); x.g.did('zoom'); x.run(6000); expect(x.view).toBeNull(); expect(x.g.active).toBe(true);
    x.s.flat = false; x.run(100); expect(x.view!.lesson).toBe('turn');
  });
  it('บอกทีละท่า ท่าถัดไปมาหลังทำท่าก่อนได้เท่านั้น จบแล้วบอกว่าจบครั้งเดียว', () => {
    const x = stage('hand'); light(x);
    for (const l of ['turn', 'wind', 'zoom', 'ball', 'snow'] as const) { x.run(5000); expect(x.view!.lesson).toBe(l); x.g.did(l, 0.6); x.run(200); expect(x.view!.done).toBe(false); x.g.did(l, 0.6); x.run(100); expect(x.view!.done).toBe(true); }
    x.run(20000); expect(x.view).toBeNull(); expect(x.ended).toBe(1); expect(x.g.active).toBe(false);
  });
  it('ท่าที่ทำเป็นเองแล้วไม่สอนซ้ำ แต่ไม่นับการขยับมือระหว่างท่าแรก', () => {
    const x = stage('hand'); x.run(200); x.g.did('turn'); light(x); x.run(1500); x.g.did('wind');
    x.run(4000); expect(x.view!.lesson).toBe('turn'); x.g.did('turn'); x.run(4000); expect(x.view!.lesson).toBe('zoom');
  });
  it('ไม่ทำท่าแรก ก็จุดไฟให้เอง', () => {
    const x = stage('hand'); x.run(GUIDE.gift + 200); expect(x.gifts).toBe(1); expect(x.view).toBeNull();
  });
  it('ไม่สนใจสองท่าติดกัน เลิกสอนเงียบ ๆ', () => {
    const x = stage('touch'); x.s.lit = false; x.run(200); x.s.lit = true; x.s.climb = 1; x.run(100);
    x.run(GUIDE.patience * 2 + 12000); expect(x.ended).toBe(1); expect(x.g.active).toBe(false); expect(x.gifts).toBe(0);
  });
  it('รอผู้ใช้กดอนุญาตกล้องนานแค่ไหนก็ได้', () => {
    const x = stage('hand'); x.s.asking = true; x.run(60000); expect(x.view!.step).toBe('allow'); expect(x.gifts).toBe(0);
  });
  it('เปิดกล้องไม่ได้ ท่าเดิมเปลี่ยนเป็นการแตะทันที', () => {
    const x = stage('hand'); x.s.asking = true; x.run(500); x.s.asking = false; x.g.setMode('touch'); x.run(100);
    expect(x.view!.step).toBe('hold'); x.s.pressing = 1; x.run(50); x.s.pressing = 0; x.s.lit = true; x.s.climb = 1; x.run(50); expect(x.view!.done).toBe(true);
  });
  it('กล้องหยุดชั่วคราว ข้อความหายไป กลับมาแล้วทำต่อที่เดิม', () => {
    const x = stage('hand'); light(x); x.run(5000); expect(x.view!.lesson).toBe('turn');
    x.g.pause(true); x.run(30000); expect(x.view).toBeNull(); x.g.pause(false); x.run(100); expect(x.view!.lesson).toBe('turn');
  });
  it('ไม่ขึ้นข้อความทับเอฟเฟกต์ใหญ่', () => {
    const x = stage('hand'); light(x); x.s.busy = true; x.run(9000); expect(x.view).toBeNull(); x.s.busy = false; x.run(100); expect(x.view!.lesson).toBe('turn');
  });
  it('ดูวิธีเล่นซ้ำขณะไฟติดอยู่ แตะค้างครั้งเดียวผ่าน ส่วนมือต้องกำแล้วแบ', () => {
    const a = stage('touch'); a.s.lit = true; a.s.climb = 1; a.g.start('touch'); a.run(300); expect(a.view!.step).toBe('toggle'); a.s.lit = false; a.run(100); expect(a.view!.done).toBe(true);
    const b = stage('hand'); b.s.lit = true; b.s.climb = 1; b.s.engaged = true; b.g.start('hand'); b.run(300); expect(b.view!.step).toBe('fist'); expect(b.view!.done).toBe(false);
    b.s.fist = true; b.s.lit = false; b.s.climb = 0; b.run(300); b.s.fist = false; b.s.lit = true; b.s.climb = 1; b.run(100); expect(b.view!.done).toBe(true);
  });
  it('จุดไฟเองก่อนถูกสอน ไม่สอนจุดไฟซ้ำ รอให้ไฟไล่ถึงยอดแล้วไปท่าถัดไป', () => {
    const x = stage('mouse'); x.g.start('mouse', GUIDE.order, 350); x.g.did('light'); x.s.lit = true; x.s.busy = true; x.run(3500); expect(x.view).toBeNull();
    x.s.busy = false; x.run(100); expect(x.view!.lesson).toBe('turn');
  });
  it('คำสั่งจุดไฟระหว่างสอนไม่ใช่จุดจบ ต้องรอไฟถึงดาว', () => {
    const x = stage('touch'); x.run(200); x.s.lit = true; x.g.did('light'); x.s.climb = 0.4; x.run(100); expect(x.view!.done).toBe(false); x.s.climb = 1; x.run(50); expect(x.view!.done).toBe(true);
  });
  it('ไฟที่ติดให้ระหว่างกล้องหยุด ไม่นับว่าผู้ใช้ทำท่าแรกได้', () => {
    const x = stage('hand'); x.run(300); x.g.pause(true); x.s.lit = true; x.s.climb = 1; x.run(3000); x.g.pause(false); x.s.engaged = true; x.run(200);
    expect(x.view!.step).toBe('fist'); expect(x.view!.done).toBe(false);
    x.s.fist = true; x.s.lit = false; x.run(200); x.s.fist = false; x.s.lit = true; x.run(100); expect(x.view!.done).toBe(true);
  });
});
