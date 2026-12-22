import type { GestureRecognizer } from '@mediapipe/tasks-vision';
import { createRecognizer, toSamples, type Delegate, type HandSample } from './recognizer';

export type ToWorker =
  | { type: 'init'; base: string; delegate: Delegate }
  | { type: 'frame'; bitmap: ImageBitmap; t: number };
export type FromWorker =
  | { type: 'ready'; loadMs: number }
  | { type: 'result'; ms: number; hands: HandSample[] }
  | { type: 'error'; message: string };

let rec: GestureRecognizer | undefined;
const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      const t0 = performance.now();
      rec = await createRecognizer(m.base, m.delegate);
      post({ type: 'ready', loadMs: performance.now() - t0 });
    } else if (rec) {
      const t0 = performance.now();
      const r = rec.recognizeForVideo(m.bitmap, m.t);
      const ms = performance.now() - t0;
      m.bitmap.close();
      post({ type: 'result', ms, hands: toSamples(r) });
    }
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
};
