import type { HandSample } from './recognizer';
import { HANDS } from './tuning';

export type Pose = 'none' | 'open' | 'fist' | 'pinch' | 'two' | 'point';

/** มือหนึ่งข้างหลังแปลงเป็นค่าที่ใช้ตัดสินท่า ระยะเทียบความสูงภาพ แกน x ไปทางขวาจอแล้ว */
export interface Hand {
  x: number; y: number;
  side: string;
  /** ท่าที่โมเดลอ่านเอง ว่างถ้าไม่มั่นใจ */
  said: string;
  palm: number;
  /** ความเหยียด: ชี้ กลาง นาง ก้อย */
  finger: [number, number, number, number];
  pinch: number;
  /** มุมของนิ้วจากแนวตั้ง (องศา) ทั้งมือ และเฉพาะนิ้วชี้ */
  tilt: number; pointTilt: number;
  /** ฝ่ามือหันเข้ากล้อง */
  facing: boolean;
  index: { x: number; y: number }; middle: { x: number; y: number }; thumb: { x: number; y: number };
}

type P3 = { x: number; y: number; z?: number };
const dist = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const tilt = (a: P3, b: P3) => Math.abs(Math.atan2(b.x - a.x, a.y - b.y)) * (180 / Math.PI);
const mean = (...v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

export function readHand(s: HandSample, aspect: number, mirrored: boolean): Hand | null {
  if (s.lm.length < 21) return null;
  const p = s.lm.map(({ x, y }) => ({ x: (mirrored ? x : 1 - x) * aspect, y }));
  const w: P3[] = s.world.length === 21 ? s.world : p;
  const palm = dist(p[0]!, p[9]!), palm3 = dist(w[0]!, w[9]!);
  if (!(palm > 1e-4) || !(palm3 > 1e-6)) return null;
  // รวมสองมุมมอง: นิ้วตรงแค่ไหนในสามมิติ และปลายนิ้วไกลข้อมือแค่ไหนบนภาพ แต่ละอย่างพลาดคนละกรณี
  const finger = [5, 9, 13, 17].map((m) => {
    const straight = dist(w[m]!, w[m + 3]!) / Math.max(1e-6, dist(w[m]!, w[m + 1]!) + dist(w[m + 1]!, w[m + 2]!) + dist(w[m + 2]!, w[m + 3]!));
    const reach = dist(p[0]!, p[m + 3]!) / Math.max(1e-6, dist(p[0]!, p[m]!));
    return 0.5 * (straight - 0.6) / 0.32 + 0.5 * (reach - 0.8) / 0.9;
  }) as Hand['finger'];
  const v1 = { x: p[5]!.x - p[0]!.x, y: p[5]!.y - p[0]!.y }, v2 = { x: p[17]!.x - p[0]!.x, y: p[17]!.y - p[0]!.y };
  // ทิศการเรียงนิ้วกับชื่อข้างที่โมเดลบอกกลับพร้อมกันเมื่อภาพกลับซ้ายขวา ผลจึงไม่ขึ้นกับชนิดกล้อง
  const raw = (v1.x * v2.y - v1.y * v2.x) * (mirrored ? 1 : -1);
  return {
    x: mean(p[0]!.x, p[5]!.x, p[9]!.x, p[13]!.x, p[17]!.x), y: mean(p[0]!.y, p[5]!.y, p[9]!.y, p[13]!.y, p[17]!.y),
    side: s.label, said: s.score >= HANDS.finger.vote ? s.gesture : '', palm, finger,
    pinch: (dist(p[4]!, p[8]!) / palm + dist(w[4]!, w[8]!) / palm3) / 2,
    tilt: tilt(p[0]!, p[9]!), pointTilt: tilt(p[5]!, p[8]!),
    facing: (s.label === 'Right') === (raw < 0),
    index: p[8]!, middle: p[12]!, thumb: p[4]!,
  };
}

export const others = (h: Hand) => mean(h.finger[1], h.finger[2], h.finger[3]);

/** ท่าของภาพนี้ภาพเดียว prev ทำให้ขอบเข้ากับขอบออกต่างกัน holding = มีลูกแก้วอยู่ในมือ */
export function classify(h: Hand, prev: Pose, holding: boolean, closing: boolean): Pose {
  const F = HANDS.finger, [i, m, r, l] = h.finger, rest = others(h);
  const pinched = h.pinch < (prev === 'pinch' ? F.pinchKeep : F.pinch);
  // ถือลูกแก้วอยู่ นิ้วที่เหลือจะงอแค่ไหนก็ยังถือว่าจีบ
  if (prev === 'pinch' && holding && pinched) return 'pinch';
  if (mean(i, m, r, l) < (prev === 'fist' ? F.fistKeep : F.fist) && i < 0.4) return 'fist';
  if (pinched && !closing && i < F.pinchIndex && rest > F.pinchOthers) return 'pinch';
  const up = (p: Pose, v: number) => v > (prev === p ? F.straightKeep : F.straight), down = (p: Pose, v: number) => v < (prev === p ? F.bentKeep : F.bent);
  if (up('open', i) && up('open', m) && up('open', r) && up('open', l)) return 'open';
  if (up('two', i) && up('two', m) && down('two', r) && down('two', l)) return 'two';
  if (up('point', i) && down('point', m) && down('point', r) && down('point', l)) return 'point';
  // พับนิ้วไม่สนิท: ดูว่านิ้วที่ชูตรงกว่านิ้วที่เหลือชัดเจนหรือไม่ และให้โมเดลช่วยยืนยันเมื่อก้ำกึ่ง
  const apart = (p: Pose, name: string, raised: number, folded: number) => {
    const keep = prev === p || h.said === name;
    return raised > (keep ? F.raisedKeep : F.raised) && raised - folded > (keep ? F.overKeep : F.over) && folded < F.folded;
  };
  if (apart('two', 'Victory', Math.min(i, m), Math.max(r, l))) return 'two';
  if (apart('point', 'Pointing_Up', i, Math.max(m, r, l))) return 'point';
  return 'none';
}

/** สองมือประกบเป็นหัวใจ: ปลายนิ้วบนชนกัน โป้งชนกัน และส่วนบนอยู่เหนือโป้ง */
export function isHeart(a: Hand, b: Hand): boolean {
  const H = HANDS.heart, size = Math.max(a.palm, b.palm);
  const top = Math.min(dist(a.index, b.index), dist(a.middle, b.middle));
  if (top > size * H.touch || dist(a.thumb, b.thumb) > size * H.touch) return false;
  return (a.thumb.y + b.thumb.y - a.index.y - b.index.y) / 2 > size * H.tall;
}
