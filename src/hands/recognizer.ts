import { GestureRecognizer, type GestureRecognizerResult } from '@mediapipe/tasks-vision';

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

/** ผลดิบของมือหนึ่งข้าง */
export interface HandSample {
  gesture: string;
  score: number;
  label: string;
  /** 21 จุดบนภาพ 0–1 */
  lm: { x: number; y: number }[];
  /** 21 จุดในพื้นที่จริง หน่วยเมตร จุดกำเนิดกลางมือ */
  world: { x: number; y: number; z: number }[];
}

export function toSamples(r: GestureRecognizerResult): HandSample[] {
  return r.landmarks.map((lm, i) => ({
    gesture: r.gestures[i]?.[0]?.categoryName ?? 'None',
    score: r.gestures[i]?.[0]?.score ?? 0,
    label: r.handedness[i]?.[0]?.categoryName ?? '?',
    lm: lm.map(({ x, y }) => ({ x, y })),
    world: (r.worldLandmarks[i] ?? []).map(({ x, y, z }) => ({ x, y, z })),
  }));
}
