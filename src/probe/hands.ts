import { GestureRecognizer, type GestureRecognizerResult, type NormalizedLandmark } from '@mediapipe/tasks-vision';

export type Delegate = 'GPU' | 'CPU';

/** ใช้ได้ทั้งใน main thread และ worker */
export async function createRecognizer(base: string, delegate: Delegate): Promise<GestureRecognizer> {
  // ตัวโหลดของไลบรารีใส่ไฟล์แบบ ES module ผ่าน <script> ธรรมดา ซึ่งพังบนหน้าเว็บหลัก
  // จึง import เองแล้วส่งต่อผ่าน ModuleFactory ใช้ wasm ชุดเดียวได้ทั้งหน้าเว็บและ worker
  const loader = (await import(/* @vite-ignore */ `${base}mediapipe/vision_wasm_module_internal.js`)) as { default: unknown };
  (self as unknown as { ModuleFactory: unknown }).ModuleFactory = loader.default;
  const files = { wasmLoaderPath: '', wasmBinaryPath: `${base}mediapipe/vision_wasm_module_internal.wasm` };
  return GestureRecognizer.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base}mediapipe/gesture_recognizer.task`, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
  });
}

export interface HandSample {
  gesture: string;
  score: number;
  label: string;
  lm: { x: number; y: number }[];
}

export function toSamples(r: GestureRecognizerResult): HandSample[] {
  return r.landmarks.map((lm: NormalizedLandmark[], i: number) => ({
    gesture: r.gestures[i]?.[0]?.categoryName ?? 'None',
    score: r.gestures[i]?.[0]?.score ?? 0,
    label: r.handedness[i]?.[0]?.categoryName ?? '?',
    lm: lm.map(({ x, y }) => ({ x, y })),
  }));
}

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
