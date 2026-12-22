export interface CameraFacts {
  ok: boolean;
  error?: string;
  hint?: string;
  label?: string;
  settings?: string;
  size?: string;
  fps?: number;
  luma?: number;
  devices: string[];
  permission: string;
}

const HINTS: Record<string, string> = {
  NotAllowedError: 'ไม่ได้รับอนุญาต หรือเครื่องไม่เปิดกล้องให้เว็บ',
  NotFoundError: 'ไม่พบกล้อง',
  NotReadableError: 'มีกล้องแต่เปิดไม่ได้ อาจถูกใช้งานอยู่',
  OverconstrainedError: 'กล้องไม่รองรับค่าที่ขอ',
  SecurityError: 'เบราว์เซอร์บล็อกการใช้กล้อง',
  NotSupportedError: 'เบราว์เซอร์นี้ไม่รองรับการขอกล้อง',
  NoApi: 'เบราว์เซอร์นี้ไม่มีคำสั่งใช้กล้อง',
};

export async function cameraPermission(): Promise<string> {
  try {
    return (await navigator.permissions.query({ name: 'camera' as PermissionName })).state;
  } catch {
    return 'อ่านไม่ได้';
  }
}

export async function openCamera(video: HTMLVideoElement): Promise<{ stream?: MediaStream; facts: CameraFacts }> {
  const facts: CameraFacts = { ok: false, devices: [], permission: await cameraPermission() };
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('mediaDevices unavailable'), { name: 'NoApi' });
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    });
    video.srcObject = stream;
    await video.play();
    const track = stream.getVideoTracks()[0]!;
    const s = track.getSettings();
    facts.ok = true;
    facts.label = track.label || 'ไม่มีชื่อ';
    facts.settings = `${s.width}×${s.height} @${Math.round(s.frameRate ?? 0)} ${s.facingMode ?? ''}`.trim();
    facts.size = `${video.videoWidth}×${video.videoHeight}`;
    facts.permission = await cameraPermission();
    facts.devices = (await navigator.mediaDevices.enumerateDevices())
      .filter((d) => d.kind === 'videoinput')
      .map((d) => d.label || 'ไม่มีชื่อ');
    return { stream, facts };
  } catch (e) {
    const err = e as Error;
    facts.error = `${err.name}: ${err.message}`;
    facts.hint = HINTS[err.name] ?? 'ข้อผิดพลาดที่ไม่รู้จัก';
    try {
      facts.devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').map((d) => d.label || 'ไม่มีชื่อ');
    } catch { /* ไม่มี API */ }
    return { facts };
  }
}

export function measureFps(video: HTMLVideoElement, ms: number): Promise<number> {
  return new Promise((resolve) => {
    let n = 0, first = 0, last = 0, done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve(n > 1 ? ((n - 1) * 1000) / (last - first) : 0);
    };
    setTimeout(finish, ms);
    const tick = (now: number) => {
      if (done) return;
      if (!n) first = now;
      n++; last = now;
      video.requestVideoFrameCallback(tick);
    };
    if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(tick);
    else finish();
  });
}

/** ความสว่างเฉลี่ย 0–255 ใช้เทียบกลางวันกับกลางคืน */
export function luma(video: HTMLVideoElement): number {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 24;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(video, 0, 0, 32, 24);
  const d = g.getImageData(0, 0, 32, 24).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
  return Math.round(s / (d.length / 4));
}
