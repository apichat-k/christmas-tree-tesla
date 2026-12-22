import type { Delegate, HandSample } from './recognizer';
import { HANDS } from './tuning';
import type { FromWorker, ToWorker } from './worker';

/** สิ่งที่รับภาพหนึ่งภาพแล้วคืนมือที่เห็น ทำงานใน worker หรือบนหน้าเว็บก็ได้ */
interface Engine { where: 'worker' | 'หน้าเว็บ'; delegate: Delegate; run(video: HTMLVideoElement, t: number): Promise<{ hands: HandSample[]; ms: number }>; close(): void }

async function inWorker(base: string, delegate: Delegate): Promise<Engine> {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const ask = (m: ToWorker, move: Transferable[], limit: number) => new Promise<FromWorker>((ok, no) => {
    const timer = setTimeout(() => no(new Error('worker ไม่ตอบ')), limit);
    w.onmessage = (e: MessageEvent<FromWorker>) => { clearTimeout(timer); if (e.data.type === 'error') no(new Error(e.data.message)); else ok(e.data); };
    w.onerror = (e) => { clearTimeout(timer); no(new Error(e.message || 'worker error')); };
    w.postMessage(m, move);
  });
  try { await ask({ type: 'init', base, delegate }, [], 120000); } catch (e) { w.terminate(); throw e; }
  return {
    where: 'worker', delegate,
    async run(video, t) {
      const bitmap = await createImageBitmap(video), r = await ask({ type: 'frame', bitmap, t }, [bitmap], 8000);
      return r.type === 'result' ? { hands: r.hands, ms: r.ms } : { hands: [], ms: 0 };
    },
    close: () => w.terminate(),
  };
}

async function inPage(base: string, delegate: Delegate): Promise<Engine> {
  const { createRecognizer, toSamples } = await import('./recognizer'), rec = await createRecognizer(base, delegate);
  return {
    where: 'หน้าเว็บ', delegate,
    async run(video, t) { const a = performance.now(), hands = toSamples(rec.recognizeForVideo(video, t)); return { hands, ms: performance.now() - a }; },
    close: () => rec.close(),
  };
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;

/**
 * ตัวจับมือ: ลอง worker+GPU ก่อน แล้วถอยทีละขั้น
 * ถ้า GPU ช้าเพราะแย่งกับการวาดต้นไม้ จะเตรียมตัว CPU ไว้ข้าง ๆ แล้วสลับไปตัวที่เร็วกว่าโดยไม่หยุด
 */
export class Tracker {
  private times: number[] = [];
  private tried = false; private stamp = 0; private closed = false;
  private constructor(private engine: Engine, private readonly base: string) {}

  static async open(base: string): Promise<Tracker> {
    let last: unknown;
    for (const make of [() => inWorker(base, 'GPU'), () => inWorker(base, 'CPU'), () => inPage(base, 'GPU'), () => inPage(base, 'CPU')]) {
      try { return new Tracker(await make(), base); } catch (e) { last = e; }
    }
    throw last;
  }

  get label() { return `${this.engine.where} ${this.engine.delegate}`; }
  /** เวลาต่อภาพ ค่ากลางของ 15 ภาพล่าสุด */
  get ms() { return median(this.times); }

  async detect(video: HTMLVideoElement): Promise<HandSample[]> {
    // ไลบรารีต้องการเวลาเพิ่มขึ้นเสมอ
    this.stamp = Math.max(this.stamp + 1, Math.round(performance.now()));
    const r = await this.engine.run(video, this.stamp);
    this.times.push(r.ms);
    if (this.times.length > 15) this.times.shift();
    // ช้ามากก็ไม่ต้องรอครบ 15 ภาพ ผู้ใช้จะรอนานเกินไป
    const enough = this.times.length >= (this.ms > 150 ? 3 : 15);
    if (!this.tried && enough && this.engine.delegate === 'GPU' && this.ms > HANDS.rate.tooSlow) { this.tried = true; void this.tryCpu(video, this.ms); }
    return r.hands;
  }

  private async tryCpu(video: HTMLVideoElement, gpuMs: number) {
    let cpu: Engine | undefined;
    try {
      cpu = await inWorker(this.base, 'CPU');
      const ms: number[] = [];
      for (let i = 0; i < 8 && !this.closed && video.readyState >= 2; i++) ms.push((await cpu.run(video, i * 100 + 1)).ms);
      if (this.closed || ms.length < 8 || median(ms.slice(2)) > gpuMs * 0.85) { cpu.close(); return; }
      const old = this.engine;
      this.engine = cpu; this.times = ms.slice(2);
      setTimeout(() => old.close(), 1000);
    } catch { cpu?.close(); }
  }

  close() { this.closed = true; this.engine.close(); }
}
