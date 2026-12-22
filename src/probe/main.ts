import type { GestureRecognizer } from '@mediapipe/tasks-vision';
import { cameraPermission, luma, measureFps, openCamera, type CameraFacts } from './camera';
import { readDevice, readViewport, type DeviceFacts } from './device';
import { gpuBench, type BenchRow } from './gpuBench';
import { createRecognizer, toSamples, type Delegate, type HandSample } from '../hands/recognizer';
import type { FromWorker, ToWorker } from '../hands/worker';
import { isHeart, measure } from './hands';

const BASE = new URL(import.meta.env.BASE_URL, location.href).href;
/** ?quick ย่อเวลาทุกขั้น ใช้กับการทดสอบอัตโนมัติเท่านั้น */
const PACE = new URLSearchParams(location.search).has('quick') ? 0.3 : 1;
const app = document.getElementById('app')!;
const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
const overlay = document.createElement('canvas');

// ---------- ผลที่เก็บ ----------
interface TrackBench { where: 'หน้าเว็บ' | 'worker'; delegate: Delegate; loadMs?: number; ms?: number; p95?: number; found?: number; error?: string }
interface StepResult { name: string; frames: number; found: number; correct: number; palm: number[]; pinch: number[]; cy: number[]; cx: number[]; seen: Record<string, number> }

const state = {
  device: undefined as DeviceFacts | undefined,
  gpu: [] as BenchRow[],
  gpuError: '',
  cam: undefined as CameraFacts | undefined,
  track: [] as TrackBench[],
  steps: [] as StepResult[],
  mirror: '',
  mpLabel: '',
  events: [] as string[],
  startedAt: '',
};
let stream: MediaStream | undefined;
let runId = 0;

// ---------- ตัวช่วยวาด DOM ----------
type Child = Node | string | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: Child[]) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k): k is Node | string => !!k));
  return e;
}
function facts(rows: [string, string, ('ok' | 'bad')?][]) {
  const dl = el('dl');
  for (const [k, v, cls] of rows) dl.append(el('dt', {}, k), el('dd', { className: cls ?? '' }, v));
  return dl;
}
const button = (label: string, onclick: () => void, quiet = false) =>
  el('button', { type: 'button', onclick, className: quiet ? 'quiet' : '' }, label);
const yes = (b: boolean) => (b ? 'ได้' : 'ไม่ได้');
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1]! : NaN);
const num = (v: number, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '–');

function deviceRows(): [string, string, ('ok' | 'bad')?][] {
  const d = state.device!;
  const v = readViewport();
  return [
    ['ขนาดหน้าเว็บ', `${v.viewport} CSS px, DPR ${v.dpr}`],
    ['พิกเซลจริง', `${v.physical} (จอแจ้ง ${v.screen})`],
    ['Chromium', d.chromium],
    ['รีเฟรชจอ', `${d.refreshHz} Hz, ${d.cores}`],
    ['GPU', d.gl.gpu],
    ['WebGL2', d.gl.webgl2 ? `ได้ (MSAA ${d.gl.samples}×, texture ${d.gl.maxTexture})` : 'ไม่ได้', d.gl.webgl2 ? 'ok' : 'bad'],
    ['HDR / worker', `${yes(d.gl.floatTarget)} / ${yes(d.gl.workerWebgl2)}`],
  ];
}

// ---------- หน้าเปิด ----------
async function home() {
  document.body.className = '';
  state.device ??= await readDevice();
  const perm = await cameraPermission();
  app.replaceChildren(
    el('div', { className: 'cols' },
      el('div', {},
        el('h1', {}, 'หน้าทดสอบเครื่อง'),
        el('p', { className: 'lede' }, 'ถ่ายรูปหน้านี้ไว้หนึ่งรูป แล้วกดเริ่มทดสอบ ใช้เวลาราวสองนาที จบแล้วจะมีหน้าสรุปให้ถ่ายอีกรูป'),
        facts([...deviceRows(), ['สิทธิ์กล้องตอนนี้', perm]]),
      ),
      el('div', {},
        el('div', { className: 'actions' }, button('เริ่มทดสอบกล้องและมือ', () => void run())),
        el('p', { className: 'lede' }, 'ภาพจากกล้องประมวลผลในเครื่องนี้เท่านั้น ไม่มีการบันทึกหรือส่งออก'),
        el('div', { className: 'actions' }, button('ไม่ใช้กล้อง วัดเฉพาะเครื่อง', () => void run(false), true)),
        el('h2', {}, 'User agent'),
        el('p', { style: 'overflow-wrap:anywhere;font-size:18px' } as never, state.device.ua),
      ),
    ),
  );
}

// ---------- หน้าระหว่างทดสอบ ----------
const promptEl = el('p', { className: 'prompt' });
const countEl = el('p', { className: 'count' });
const liveEl = el('p', { className: 'live' });
const barEl = el('i');
function camBox() {
  return el('div', {},
    el('div', { className: 'cam' }, video, overlay),
    el('div', { className: 'cap' }, el('span', {}, 'ซ้ายของภาพดิบ'), el('span', {}, 'ขวาของภาพดิบ')),
  );
}
function running() {
  document.body.className = '';
  app.replaceChildren(
    el('div', { className: 'cols' },
      el('div', {}, countEl, promptEl, el('div', { className: 'bar' }, barEl), liveEl,
        el('div', { className: 'actions' }, button('หยุดและปิดกล้อง', () => { runId++; closeCamera(); summary(); }, true))),
      camBox(),
    ),
  );
}
const say = (msg: string, sub = '') => { promptEl.textContent = msg; countEl.textContent = sub; };

function drawHands(hands: HandSample[]) {
  const w = (overlay.width = video.videoWidth || 640), h = (overlay.height = video.videoHeight || 480);
  const g = overlay.getContext('2d')!;
  g.lineWidth = 3;
  hands.forEach((hand, i) => {
    g.fillStyle = g.strokeStyle = i ? '#a9d6a0' : '#e9b872';
    for (const c of [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]]) {
      g.beginPath();
      c.forEach((k, j) => g[j ? 'lineTo' : 'moveTo'](hand.lm[k]!.x * w, hand.lm[k]!.y * h));
      g.stroke();
    }
  });
}

// ---------- กล้อง ----------
const t0 = performance.now();
const log = (msg: string) => state.events.push(`${((performance.now() - t0) / 1000).toFixed(0)}s ${msg}`);
function closeCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = undefined;
  video.srcObject = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && stream) { runId++; log('แท็บถูกซ่อน ปิดกล้อง'); closeCamera(); summary(); }
});

// ---------- วัดความเร็วจับมือ ----------
const nextFrame = () => new Promise<void>((r) => {
  if (!('requestVideoFrameCallback' in video)) return void setTimeout(r, 33);
  const timer = setTimeout(r, 250);
  (video as HTMLVideoElement).requestVideoFrameCallback(() => { clearTimeout(timer); r(); });
});
let ts = 0;
const stamp = () => (ts = Math.max(ts + 1, Math.round(performance.now())));

async function benchMain(delegate: Delegate, alive: () => boolean): Promise<GestureRecognizer | undefined> {
  const row: TrackBench = { where: 'หน้าเว็บ', delegate };
  state.track.push(row);
  let rec: GestureRecognizer | undefined;
  try {
    const t = performance.now();
    rec = await createRecognizer(BASE, delegate);
    row.loadMs = performance.now() - t;
    const times: number[] = [];
    let found = 0, n = 0;
    const until = performance.now() + 9000 * PACE;
    for (let i = 0; i < 45 && alive() && performance.now() < until; i++) {
      await nextFrame();
      const a = performance.now();
      const hands = toSamples(rec.recognizeForVideo(video, stamp()));
      if (i === 5) { times.length = 0; found = n = 0; }
      times.push(performance.now() - a); n++; if (hands.length) found++;
      drawHands(hands);
    }
    row.ms = med(times);
    row.p95 = [...times].sort((x, y) => x - y)[Math.floor(times.length * 0.95)] ?? NaN;
    row.found = n ? found / n : 0;
    return rec;
  } catch (e) {
    row.error = String(e).slice(0, 90);
    rec?.close();
    return undefined;
  }
}

async function benchWorker(delegate: Delegate, alive: () => boolean) {
  const row: TrackBench = { where: 'worker', delegate };
  state.track.push(row);
  let w: Worker | undefined;
  try {
    w = new Worker(new URL('../hands/worker.ts', import.meta.url), { type: 'module' });
    const ask = (m: ToWorker, transfer: Transferable[] = [], limit = 20000) => new Promise<FromWorker>((res, rej) => {
      const timer = setTimeout(() => rej(new Error('หมดเวลา')), limit);
      w!.onmessage = (e: MessageEvent<FromWorker>) => { clearTimeout(timer); e.data.type === 'error' ? rej(new Error(e.data.message)) : res(e.data); };
      w!.onerror = (e) => { clearTimeout(timer); rej(new Error(e.message || 'worker error')); };
      w!.postMessage(m, transfer);
    });
    const ready = await ask({ type: 'init', base: BASE, delegate });
    if (ready.type === 'ready') row.loadMs = ready.loadMs;
    const times: number[] = [];
    let found = 0, n = 0;
    const until = performance.now() + 9000 * PACE;
    for (let i = 0; i < 45 && alive() && performance.now() < until; i++) {
      await nextFrame();
      const bitmap = await createImageBitmap(video);
      const r = await ask({ type: 'frame', bitmap, t: stamp() }, [bitmap]);
      if (r.type !== 'result') continue;
      if (i === 5) { times.length = 0; found = n = 0; }
      times.push(r.ms); n++; if (r.hands.length) found++;
      drawHands(r.hands);
    }
    row.ms = med(times);
    row.p95 = [...times].sort((x, y) => x - y)[Math.floor(times.length * 0.95)] ?? NaN;
    row.found = n ? found / n : 0;
  } catch (e) {
    row.error = String(e).slice(0, 90);
  } finally {
    w?.terminate();
  }
}

// ---------- ทดสอบท่าตามบท ----------
interface Step { name: string; say: string; ok: (hs: HandSample[], aspect: number) => boolean }
const has = (g: string) => (hs: HandSample[]) => hs.some((h) => h.gesture === g);
const STEPS: Step[] = [
  { name: 'แบมือขวา', say: 'ยกมือขวา แบมือหันเข้ากล้อง', ok: has('Open_Palm') },
  { name: 'กำมือ', say: 'กำมือค้างไว้', ok: has('Closed_Fist') },
  { name: 'จีบนิ้ว', say: 'จีบนิ้วโป้งกับนิ้วชี้', ok: (hs, a) => hs.some((h) => measure(h, a).pinch < 0.35) },
  { name: 'สองนิ้ว', say: 'ชูสองนิ้ว', ok: has('Victory') },
  { name: 'ชี้ขึ้น', say: 'ชี้นิ้วชี้ขึ้น', ok: has('Pointing_Up') },
  { name: 'หัวใจ', say: 'สองมือประกบเป็นรูปหัวใจ', ok: isHeart },
  { name: 'พวงมาลัย', say: 'วางสองมือบนพวงมาลัยตามปกติ', ok: (hs) => hs.length === 0 },
];

async function guided(rec: GestureRecognizer, alive: () => boolean) {
  const PREP = 2200 * PACE, HOLD = 4200 * PACE;
  for (const [i, step] of STEPS.entries()) {
    const res: StepResult = { name: step.name, frames: 0, found: 0, correct: 0, palm: [], pinch: [], cx: [], cy: [], seen: {} };
    state.steps.push(res);
    const chir: number[] = [];
    const labels: Record<string, number> = {};
    const start = performance.now();
    while (alive()) {
      const t = performance.now() - start;
      if (t > PREP + HOLD) break;
      say(step.say, `ท่าที่ ${i + 1} จาก ${STEPS.length} ${t < PREP ? 'เตรียมตัว' : 'ค้างไว้'}`);
      barEl.style.width = `${Math.max(0, ((t - PREP) / HOLD) * 100)}%`;
      await nextFrame();
      if (!video.videoWidth) break;
      const hands = toSamples(rec.recognizeForVideo(video, stamp()));
      drawHands(hands);
      const aspect = video.videoWidth / video.videoHeight;
      liveEl.textContent = hands.length
        ? hands.map((h) => `${h.gesture} ${Math.round(h.score * 100)}%  จีบ ${num(measure(h, aspect).pinch)}`).join('   ')
        : 'ยังไม่เห็นมือ';
      if (t < PREP) continue;
      res.frames++;
      if (hands.length) res.found++;
      if (step.ok(hands, aspect)) res.correct++;
      for (const h of hands) {
        const m = measure(h, aspect);
        res.palm.push(m.palm); res.pinch.push(m.pinch); res.cx.push(m.cx); res.cy.push(m.cy);
        res.seen[h.gesture] = (res.seen[h.gesture] ?? 0) + 1;
        if (i === 0) { chir.push(m.chirality); labels[h.label] = (labels[h.label] ?? 0) + 1; }
      }
    }
    if (i === 0 && chir.length > 4) {
      state.mirror = med(chir) < 0 ? 'ไม่กลับ (เหมือนคนอื่นมองเรา)' : 'กลับแล้ว (เหมือนส่องกระจก)';
      state.mpLabel = Object.entries(labels).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    }
    if (!alive()) return;
  }
}

// ---------- ลำดับทั้งหมด ----------
async function run(withCamera = true) {
  const id = ++runId;
  const alive = () => id === runId;
  Object.assign(state, { gpu: [], gpuError: '', cam: undefined, track: [], steps: [], mirror: '', mpLabel: '', events: [] });
  state.startedAt = new Date().toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
  liveEl.textContent = '';
  barEl.style.width = '0';
  running();

  // ขอกล้องก่อน ขณะยังอยู่ในจังหวะที่ผู้ใช้เพิ่งแตะ
  if (withCamera) {
    say('กดอนุญาตให้ใช้กล้อง', 'ขั้นที่ 1 กล้อง');
    const cam = await openCamera(video);
    state.cam = cam.facts;
    stream = cam.stream;
    if (!alive()) return closeCamera();
    if (cam.stream) {
      const track = cam.stream.getVideoTracks()[0]!;
      for (const ev of ['mute', 'unmute', 'ended'] as const) track.addEventListener(ev, () => log(`กล้อง ${ev}`));
      say('นั่งท่าปกติ มองจอ', 'ขั้นที่ 1 กล้อง');
      state.cam.fps = await measureFps(video, 3000 * PACE);
      state.cam.luma = luma(video);
    }
  }
  if (!alive()) return;

  say('กำลังวัดความเร็ววาดภาพ', 'ขั้นที่ 2 GPU จออาจกระตุก');
  await new Promise((r) => setTimeout(r, 60));
  try {
    state.gpu = await gpuBench((m) => { liveEl.textContent = m; });
  } catch (e) {
    state.gpuError = String(e).slice(0, 80);
  }
  liveEl.textContent = '';
  if (!alive()) return;

  if (stream) {
    say('ยกมือข้างหนึ่งค้างไว้หน้ากล้อง', 'ขั้นที่ 3 ความเร็วจับมือ');
    const recs: Partial<Record<Delegate, GestureRecognizer>> = {};
    for (const d of ['GPU', 'CPU'] as const) {
      if (!alive()) return;
      liveEl.textContent = `หน้าเว็บ ${d}`;
      recs[d] = await benchMain(d, alive);
    }
    for (const d of ['GPU', 'CPU'] as const) {
      if (!alive()) return;
      liveEl.textContent = `worker ${d}`;
      await benchWorker(d, alive);
    }
    const mainRows = state.track.filter((t) => t.where === 'หน้าเว็บ' && t.ms !== undefined);
    const best = mainRows.sort((a, b) => a.ms! - b.ms!)[0]?.delegate;
    if (best && alive()) await guided(recs[best]!, alive);
    recs.GPU?.close();
    recs.CPU?.close();
  }
  if (alive()) summary();
}

// ---------- หน้าสรุปหน้าเดียว ----------
function summary() {
  document.body.className = 'sum';
  overlay.width = 0;
  const c = state.cam;
  const camRows: [string, string, ('ok' | 'bad')?][] = !c
    ? [['กล้อง', 'ไม่ได้ทดสอบ']]
    : c.ok
      ? [
          ['กล้อง', `${c.size} ที่ ${num(c.fps ?? NaN, 0)} fps`, 'ok'],
          ['ชื่อกล้อง', c.label!],
          ['ความสว่างภาพ', `${c.luma} จาก 255`],
          ['ภาพดิบ', state.mirror ? `${state.mirror}, โมเดลเรียก ${state.mpLabel}` : 'ยังไม่รู้ ไม่เห็นมือขวา'],
        ]
      : [['กล้อง', c.error!, 'bad'], ['ความหมาย', c.hint!], ['กล้องที่เห็น', c.devices.join(', ') || 'ไม่มี'], ['สิทธิ์', c.permission]];

  const gpu = state.gpuError || state.gpu.map((r) => `${(r.tris / 1e6).toFixed(1)}M ${num(r.ms, 1)} ms`).join(', ') || 'ไม่ได้วัด';
  const table = (head: string[], rows: string[][]) =>
    el('table', {}, el('tr', {}, ...head.map((h) => el('th', {}, h))), ...rows.map((r) => el('tr', {}, ...r.map((v) => el('td', {}, v)))));

  app.replaceChildren(
    el('div', { className: 'cols' },
      el('div', {},
        el('h1', {}, `สรุปผล ${state.startedAt}`),
        facts([...deviceRows(), ['วาดใบเข็ม', gpu], ...camRows, ...(state.events.length ? [['เหตุการณ์', state.events.slice(-3).join(', ')] as [string, string]] : [])]),
        state.track.length > 0 && el('h2', {}, 'ความเร็วจับมือต่อภาพ'),
        state.track.length > 0 && table(['ที่ทำงาน', 'กลาง', 'ช้าสุด 5%', 'โหลด', 'เห็นมือ'],
          state.track.map((t) => t.error
            ? [`${t.where} ${t.delegate}`, t.error.slice(0, 34), '', '', '']
            : [`${t.where} ${t.delegate}`, `${num(t.ms ?? NaN, 0)} ms`, `${num(t.p95 ?? NaN, 0)} ms`, `${num((t.loadMs ?? NaN) / 1000, 1)} s`, pct(t.found ?? 0, 1)])),
      ),
      el('div', {},
        !!stream && camBox(),
        state.steps.length > 0 && el('h2', {}, 'ท่ามือ'),
        state.steps.length > 0 && table(['ท่า', 'เห็นมือ', 'อ่านถูก', 'ฝ่ามือ', 'จีบ', 'ตำแหน่ง', 'อ่านเป็น'],
          state.steps.map((s) => [
            s.name, pct(s.found, s.frames), pct(s.correct, s.frames), num(med(s.palm)), num(med(s.pinch)),
            `${num(med(s.cx), 1)}, ${num(med(s.cy), 1)}`,
            Object.entries(s.seen).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '–',
          ])),
        el('div', { className: 'actions' },
          button('ทดสอบใหม่', () => { closeCamera(); void home(); }),
          !!stream && button('ปิดกล้อง', () => { closeCamera(); summary(); }, true),
          button('คัดลอกผล', () => void navigator.clipboard?.writeText(JSON.stringify(state, null, 1)), true)),
      ),
    ),
  );
}

addEventListener('resize', () => { if (!runId) void home(); });
void home();
