import type { Commands, Hits } from '../show/commands';

/** อ้างตำแหน่งปุ่ม (code) ไม่ใช่ตัวอักษร จึงใช้ได้ทั้งแป้นไทยและอังกฤษ */
const KEYS: Record<string, (c: Commands & Hits) => void> = {
  ArrowLeft: (c) => c.push(-1),
  ArrowRight: (c) => c.push(1),
  ArrowUp: (c) => c.zoom(1.22, 0),
  ArrowDown: (c) => c.zoom(1 / 1.22, 0),
  PageUp: (c) => c.lift(0.4),
  PageDown: (c) => c.lift(-0.4),
  Space: (c) => c.lamps(),
  KeyW: (c) => c.wind(1, 0, 0.8),
  KeyQ: (c) => c.wind(-1, 0, 0.8),
  KeyG: (c) => c.pickNext(),
  Escape: (c) => (c.holding ? c.drop() : c.home()),
  KeyS: (c) => c.snow(),
  KeyD: (c) => c.star(),
  KeyR: (c) => c.ribbon(),
  KeyH: (c) => c.heart(),
};
export const isCommand = (code: string) => code in KEYS;
/** ปุ่มที่กดค้างแล้วทำซ้ำได้ */
const REPEAT = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']);

export function press(cmd: Commands & Hits, code: string, repeat: boolean): boolean {
  const run = KEYS[code];
  if (!run) return false;
  if (!repeat || REPEAT.has(code)) run(cmd);
  return true;
}
