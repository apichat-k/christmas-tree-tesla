import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { HandSample } from '../src/hands/recognizer';

/**
 * ผลจับมือจริงจาก MediaPipe 15 ภาพ/วิ บนวิดีโอมือสามมิติที่เรนเดอร์ตามบท (ภาพ 640×480 ไม่กลับซ้ายขวา)
 * ไม่มีภาพคนอยู่ในไฟล์ มีแต่พิกัด 21 จุด: [เวลา ms, [[ข้าง, จุดบนภาพ ×2000, จุดในพื้นที่ ×2000], ...]]
 */
type Raw = [number, [string, number[], number[]][]][];
const raw = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/hands.json.gz', import.meta.url))).toString()) as Record<string, Raw>;
export interface Shot { t: number; hands: HandSample[] }
export const scene = (name: string): Shot[] => raw[name]!.map(([t, hs]) => ({
  t,
  hands: hs.map(([side, lm, w]) => ({
    gesture: 'None', score: 0, label: side === 'R' ? 'Right' : 'Left',
    lm: Array.from({ length: 21 }, (_, i) => ({ x: lm[i * 2]! / 2000, y: lm[i * 2 + 1]! / 2000 })),
    world: Array.from({ length: 21 }, (_, i) => ({ x: w[i * 3]! / 2000, y: w[i * 3 + 1]! / 2000, z: w[i * 3 + 2]! / 2000 })),
  })),
}));
