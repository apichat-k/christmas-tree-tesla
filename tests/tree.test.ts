import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LAMPS_PER_ORNAMENT, parseTree, SHOOT_TEXELS } from '../src/tree/format';

const raw = readFileSync(new URL('../public/tree.bin', import.meta.url));
const tree = parseTree(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) as ArrayBuffer);

describe('tree.bin', () => {
  it('ขนาดข้อมูลตรงกับหัวไฟล์', () => {
    expect(tree.shoot.length).toBe(tree.shoots * SHOOT_TEXELS * 4);
    expect(tree.lamp.length).toBe(tree.lamps * 12);
    expect(tree.ornament.length).toBe(tree.ornaments * 12);
    expect(tree.ornamentLamp.length).toBe(tree.ornaments * LAMPS_PER_ORNAMENT * 4);
  });
  it('ไม่มีค่าเสียในข้อมูลที่ส่งเข้า GPU', () => {
    for (const a of [tree.shoot, tree.lamp, tree.ornament, tree.ornamentLamp, tree.branch, tree.trunk, tree.floor]) expect(a.every(Number.isFinite)).toBe(true);
  });
  it('ลูกแก้วไม่ซ้อนกันและไม่จมพื้น', () => {
    const c = Array.from({ length: tree.ornaments }, (_, i) => { const o = tree.ornament.subarray(i * 12, i * 12 + 12); return [o[0]!, o[1]! - o[5]! - o[3]! * 1.225, o[2]!, o[3]!] as const; });
    c.forEach((a, i) => {
      expect(a[1] - a[3]).toBeGreaterThan(0.12);
      for (const b of c.slice(i + 1)) expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeGreaterThan(a[3] + b[3]);
    });
  });
  it('ไฟล์เล็กพอสำหรับภาพแรก', () => expect(raw.length).toBeLessThan(1.5e6));
});
