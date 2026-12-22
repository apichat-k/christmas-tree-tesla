import type { Commands, Hits } from '../show/commands';
import { HandControl } from './control';
import { Tracker } from './tracker';
import { HANDS } from './tuning';

/**
 * off = ปิดอยู่  asking = รอผู้ใช้อนุญาต  loading = กล้องเปิดแล้ว กำลังโหลดตัวจับมือ  on = ใช้ได้
 * paused = กล้องหยุดส่งภาพชั่วคราว  lost = กล้องถูกตัด  blocked = ไม่ได้รับอนุญาต  none = ไม่มีกล้อง  failed = โหลดตัวจับมือไม่ได้
 */
export type HandsState = 'off' | 'asking' | 'loading' | 'on' | 'paused' | 'lost' | 'blocked' | 'none' | 'failed';

/** กล้องตั้งแต่เปิดจนปิด ภาพอยู่ในหน่วยความจำของเครื่องนี้เท่านั้น ไม่มีการบันทึกหรือส่งออก */
export class HandSession {
  readonly control: HandControl;
  state: HandsState = 'off';
  onchange: (s: HandsState) => void = () => {};
  hz = 0;
  private video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
  private stream: MediaStream | undefined;
  private tracker: Tracker | undefined;
  /** กำลังโหลดอยู่ ปิดแล้วเปิดใหม่ระหว่างโหลดจะรอตัวเดิม ไม่โหลดซ้อน */
  private opening: Promise<Tracker> | undefined;
  /** เปลี่ยนทุกครั้งที่เปิดหรือปิด งานค้างจากรอบก่อนจึงรู้ตัวว่าต้องเลิก */
  private run = 0;
  private fedAt = 0; private sawHand = 0;

  constructor(private readonly cmd: Commands & Hits, private readonly base: string) {
    this.control = new HandControl(cmd);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.stop(); });
    addEventListener('pagehide', () => this.stop());
  }

  static get supported() { return !!navigator.mediaDevices?.getUserMedia; }
  /** มีกล้องอยู่จริงไหม ถามได้โดยไม่ต้องขอสิทธิ์ ถ้าเบราว์เซอร์ไม่บอกให้ถือว่ามี */
  static async camera(): Promise<boolean> {
    if (!HandSession.supported) return false;
    try { const all = await navigator.mediaDevices.enumerateDevices(); return !all.length || all.some((d) => d.kind === 'videoinput'); } catch { return true; }
  }
  get active() { return this.state === 'asking' || this.state === 'loading' || this.state === 'on' || this.state === 'paused'; }
  get tracking() { return this.tracker ? `${this.tracker.label} ${this.tracker.ms.toFixed(0)} ms ${this.hz.toFixed(0)}/วิ` : ''; }

  private set(s: HandsState) { if (s !== this.state) { this.state = s; this.onchange(s); } }

  /** เรียกจากการกดของผู้ใช้เท่านั้น ไม่มีที่ใดในโค้ดเรียกซ้ำเอง */
  async start() {
    if (this.active) return;
    if (!HandSession.supported) { this.set('none'); return; }
    const id = ++this.run, C = HANDS.camera;
    this.set('asking');
    // โหลดตัวจับมือไปพร้อมกับที่รอผู้ใช้อนุญาต จะได้ไม่ต้องรอซ้ำอีกรอบ
    const opening = this.tracker ? undefined : (this.opening ??= Tracker.open(this.base));
    opening?.catch(() => { if (this.opening === opening) this.opening = undefined; });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: C.width }, height: { ideal: C.height }, frameRate: { ideal: C.fps } } });
    } catch (e) {
      if (id === this.run) this.set((e as Error).name === 'NotAllowedError' || (e as Error).name === 'SecurityError' ? 'blocked' : 'none');
      // ไม่ได้ใช้กล้องแล้ว ไม่ต้องถือตัวจับมือไว้
      if (id === this.run) void opening?.then((t) => { if (this.opening === opening && !this.active && !this.tracker) { t.close(); this.opening = undefined; } }, () => {});
      return;
    }
    // ผู้ใช้เปลี่ยนใจหรือซ่อนแท็บระหว่างรอ
    if (id !== this.run) { stream.getTracks().forEach((t) => t.stop()); return; }
    this.stream = stream;
    const track = stream.getVideoTracks()[0]!;
    track.addEventListener('ended', () => { if (id === this.run) this.lose(); });
    track.addEventListener('mute', () => { if (id === this.run && this.state === 'on') { this.set('paused'); this.calm(); } });
    track.addEventListener('unmute', () => { if (id === this.run && this.state === 'paused') this.set('on'); });
    this.set('loading');
    this.video.srcObject = stream;
    try {
      await this.video.play();
      this.tracker ??= await (this.opening ??= Tracker.open(this.base));
    } catch {
      this.opening = undefined;
      if (id === this.run) { this.close(); this.set('failed'); }
      return;
    }
    if (id !== this.run) return;
    this.set(track.muted ? 'paused' : 'on');
    void this.loop(id);
  }

  /** ปิดกล้องทันที */
  stop() { if (!this.active) return; this.close(); this.set('off'); }

  /** กล้องถูกตัดจากภายนอก เช่น เข้าเกียร์: กลับไปเป็นภาพที่เคลื่อนช้า ๆ เงียบ ๆ */
  private lose() { this.close(); this.calm(); this.set('lost'); }
  private calm() { this.control.rest(); this.cmd.home(); }

  private close() {
    this.run++;
    this.control.rest();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
    this.video.srcObject = null;
    this.hz = 0;
  }

  private async loop(id: number) {
    const R = HANDS.rate;
    let began = 0, errors = 0;
    this.sawHand = this.fedAt = performance.now();
    while (id === this.run && this.tracker) {
      const now = performance.now(), T = this.tracker;
      const every = now - this.sawHand > R.idleAfter ? R.idle : Math.min(R.slow, Math.max(R.fast, T.ms / R.load));
      // เผื่อเวลาไว้ให้ทันภาพถัดไปของกล้องพอดี ไม่ต้องรอข้ามอีกภาพ
      const rest = every * 0.72 - (now - began);
      if (rest > 0) await new Promise((r) => setTimeout(r, rest));
      await this.nextImage();
      if (id !== this.run) return;
      if (this.state !== 'on' || !this.video.videoWidth) { await new Promise((r) => setTimeout(r, 120)); continue; }
      const start = performance.now();
      if (began) this.hz += (1000 / Math.max(1, start - began) - this.hz) * 0.15;
      began = start;
      try {
        const hands = await T.detect(this.video);
        if (id !== this.run) return;
        errors = 0;
        // ใช้เวลาที่ถ่ายภาพ ไม่ใช่เวลาที่คำนวณเสร็จ ความเร็วมือจึงไม่เพี้ยนตามภาระเครื่อง
        if (this.state === 'on') { this.fedAt = performance.now(); this.control.frame(start, hands, this.video.videoWidth / this.video.videoHeight); }
        if (hands.length) this.sawHand = start;
      } catch {
        if (id !== this.run) return;
        if (++errors > 4) { this.tracker?.close(); this.tracker = this.opening = undefined; this.close(); this.set('failed'); return; }
      }
    }
  }

  private nextImage() {
    return new Promise<void>((done) => {
      const timer = setTimeout(done, 250);
      if ('requestVideoFrameCallback' in this.video) this.video.requestVideoFrameCallback(() => { clearTimeout(timer); done(); });
    });
  }

  /** ทุกเฟรมภาพ */
  tick(now: number) {
    // ภาพค้างหรือ worker เงียบไป โดยที่กล้องไม่ได้แจ้ง
    if (this.control.engaged && now - this.fedAt > HANDS.time.gone) this.control.rest();
    this.control.tick(now);
  }
}
