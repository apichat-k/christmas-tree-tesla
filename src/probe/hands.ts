import type { HandSample } from '../hands/recognizer';

export interface HandMeasure {
  /** ระยะข้อมือถึงโคนนิ้วกลาง เทียบความสูงภาพ */
  palm: number;
  /** ความสูงมือทั้งหมดเทียบความสูงภาพ */
  height: number;
  /** ปลายโป้งถึงปลายชี้ หารด้วยขนาดฝ่ามือ */
  pinch: number;
  cx: number;
  cy: number;
  /** < 0 คือเห็นฝ่ามือขวาในภาพที่ไม่กลับซ้ายขวา */
  chirality: number;
}

export function measure(h: HandSample, aspect: number): HandMeasure {
  const p = h.lm.map(({ x, y }) => ({ x: x * aspect, y }));
  const d = (a: number, b: number) => Math.hypot(p[a]!.x - p[b]!.x, p[a]!.y - p[b]!.y);
  const ys = h.lm.map((q) => q.y);
  const palm = d(0, 9);
  const v1 = { x: p[5]!.x - p[0]!.x, y: p[5]!.y - p[0]!.y };
  const v2 = { x: p[17]!.x - p[0]!.x, y: p[17]!.y - p[0]!.y };
  return {
    palm,
    height: Math.max(...ys) - Math.min(...ys),
    pinch: d(4, 8) / Math.max(palm, 1e-4),
    cx: h.lm[9]!.x,
    cy: h.lm[9]!.y,
    chirality: (v1.x * v2.y - v1.y * v2.x) / Math.max(palm * palm, 1e-6),
  };
}

export function isHeart(hs: HandSample[], aspect: number): boolean {
  if (hs.length < 2) return false;
  const [a, b] = hs as [HandSample, HandSample];
  const size = Math.max(measure(a, aspect).palm, measure(b, aspect).palm);
  const d = (i: number) => Math.hypot((a.lm[i]!.x - b.lm[i]!.x) * aspect, a.lm[i]!.y - b.lm[i]!.y);
  return d(8) < size * 0.7 && d(4) < size * 0.7;
}
