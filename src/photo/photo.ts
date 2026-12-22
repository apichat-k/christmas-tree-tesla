import type { Drive } from '../show/show';
import { clamp, smooth } from '../show/spring';
import { TUNE } from '../show/tuning';

const TAN = Math.tan((TUNE.view.fov * Math.PI) / 360), V = TUNE.view;
/** ครึ่งความสูงของภาพเทียบเป็นเมตรที่ระนาบกลางต้น */
const HALF = TAN * V.distance;
/** ซูมภาพนิ่งได้ไม่เกินนี้ก่อนจะเห็นเม็ดภาพ */
const MAX_ZOOM = 2.3;
const FLAKES = 130;

const div = (cls: string, to: HTMLElement) => { const e = document.createElement('div'); e.className = cls; to.append(e); return e; };

/**
 * เวทีสำรอง: ภาพถ่ายของต้นไม้ต้นเดียวกันจากมุมเดียวกัน (tools/photo.cjs) ซ้อนกันสามสภาพ มืด สตูดิโอ และไฟติด
 * อ่าน Drive ชุดเดียวกับฉากสามมิติ การจุดไฟ ซูม หิมะ และแสงตามมือจึงใช้ได้โดยส่วนอื่นไม่ต้องรู้
 * ใช้ระหว่างรอโหลด เมื่อเครื่องไม่มี WebGL2 หรือเมื่อ GPU หลุด
 */
export class Photo {
  private readonly shot: HTMLElement;
  private off: HTMLElement | undefined; private lit: HTMLElement | undefined;
  private readonly glow: HTMLElement; private readonly pool: HTMLElement; private readonly star: HTMLElement; private readonly beam: HTMLElement; private readonly snow: HTMLCanvasElement;
  private loading: Promise<void> | undefined;
  private flakes: { x: number; y: number; z: number; p: number }[] = []; private dot: HTMLCanvasElement | undefined; private clean = true; private last = 0;
  on = true;

  constructor(private readonly root: HTMLElement) {
    this.shot = root.querySelector('.shot')!;
    this.glow = div('glow', this.shot); this.star = div('spark', this.shot); this.beam = div('beam', this.shot);
    this.pool = div('pool', root); root.insertBefore(this.pool, this.shot);
    this.snow = root.appendChild(document.createElement('canvas'));
  }

  /** โหลดภาพอีกสองสภาพ เรียกซ้ำได้ ถ้าเน็ตหลุดจะลองใหม่ในครั้งถัดไป */
  load(): Promise<void> {
    return (this.loading ??= (async () => {
      const one = async (name: string) => {
        const box = document.createElement('div'), pic = document.createElement('picture'), src = document.createElement('source'), img = new Image();
        const url = (ext: string) => `${import.meta.env.BASE_URL}photo/${name}.${ext}`;
        box.className = name; src.type = 'image/avif'; src.srcset = url('avif'); img.alt = ''; img.draggable = false;
        pic.append(src, img); box.append(pic); img.src = url('webp');
        await img.decode();
        return box;
      };
      const [off, lit] = await Promise.all([one('off'), one('lit')]);
      this.shot.insertBefore(off, this.glow); this.shot.insertBefore(lit, this.glow);
      this.off = off; this.lit = lit;
    })().catch(() => { this.loading = undefined; }));
  }

  /** ภาพค่อย ๆ สว่างเฉพาะตอนเปิดหน้าครั้งแรก กลับมาอีกต้องเห็นทันที */
  show(on: boolean) { this.on = on; this.root.hidden = !on; this.root.style.animation = 'none'; }

  render(d: Drive, veil: number) {
    const w = this.root.clientWidth, h = this.root.clientHeight, k = h / 2;
    // ระยะกล้องเทียบกับตอนถ่าย จอตั้งกล้องถอยออกเอง ภาพจึงเล็กลงด้วยสัดส่วนเดียวกัน
    const full = Math.min(h, w / 0.82), scale = Math.min(MAX_ZOOM, V.distance / d.cam.distance / (full / h)), m = k / (TAN * (V.distance / (scale * (full / h))));
    const x = d.shift.x * w, rest = Math.max(0, (scale * full - h) / 2);
    // ซูมแล้วเลื่อนขึ้นลงได้ไม่เกินขอบภาพ
    const y = -d.shift.y * h + clamp((d.cam.y - V.y) * m, -rest, rest);
    this.root.style.opacity = veil.toFixed(3);
    this.shot.style.transform = `translate(calc(-50% + ${x.toFixed(1)}px), calc(-50% + ${y.toFixed(1)}px)) scale(${scale.toFixed(4)})`;
    // ตำแหน่งบนภาพถ่าย 0–100% จากความสูงจริงเป็นเมตร
    const up = (metres: number) => 50 - ((metres - V.y) / HALF) * 50;
    if (this.off) this.off.style.opacity = (d.studio * (0.45 + 0.55 * d.room)).toFixed(3);
    if (this.lit) {
      const L = d.lamps, a = up(L.line + TUNE.lamps.soft), b = up(L.line - TUNE.lamps.soft), dark = L.line <= TUNE.lamps.bottom + 0.01;
      this.lit.style.visibility = dark ? 'hidden' : 'visible';
      this.lit.style.opacity = (L.level * Math.max(0.35, d.studio)).toFixed(3);
      const mask = L.line >= TUNE.lamps.top ? 'none' : `linear-gradient(transparent ${a.toFixed(2)}%, #000 ${b.toFixed(2)}%)`;
      this.lit.style.maskImage = mask; this.lit.style.setProperty('-webkit-mask-image', mask);
    }
    this.light(d, w, k);
    const flash = Math.max(0, d.star.gain - 1);
    this.star.style.opacity = clamp(flash * 0.5 + d.star.beam * 0.85, 0, 1).toFixed(3);
    this.beam.style.opacity = clamp(d.star.beam, 0, 1).toFixed(3);
    this.fall(d, w, h);
  }

  /** ไฟมือ: ส่องต้นให้สว่างขึ้นตามเนื้อภาพ และตกเป็นวงบนพื้น */
  private light(d: Drive, w: number, k: number) {
    const H = d.hand, p = clamp(H.power / TUNE.hand.power, 0, 1.4), away = Math.max(0.6, d.cam.distance - H.z), r = k / (TAN * away);
    this.glow.style.opacity = clamp(p, 0, 1).toFixed(3);
    // ร้อยละของกล่องแสงเอง ซึ่งกว้าง 60% และสูง 132% ของภาพ
    this.glow.style.setProperty('--x', `${((H.x / HALF) * 50 / 2.2 / 0.6).toFixed(2)}%`);
    this.glow.style.setProperty('--y', `${((-(H.y - V.y) / HALF) * 50 / 1.32).toFixed(2)}%`);
    this.pool.style.opacity = clamp(p * 0.8, 0, 1).toFixed(3);
    this.pool.style.transform = `translate(${(w / 2 + d.shift.x * w + H.x * r).toFixed(1)}px, ${(k - d.shift.y * 2 * k + d.cam.y * r).toFixed(1)}px)`;
  }

  private fall(d: Drive, w: number, h: number) {
    const fall = d.snow.fall, dt = Math.min(0.1, Math.max(0, d.time - this.last)), c = this.snow;
    this.last = d.time;
    if (fall < 0.01) { if (!this.clean) { c.width = c.height = 0; this.clean = true; } return; }
    this.clean = false;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    if (!this.dot) {
      this.dot = Object.assign(document.createElement('canvas'), { width: 32, height: 32 });
      const g = this.dot.getContext('2d')!, f = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      f.addColorStop(0, 'rgba(236,236,232,1)'); f.addColorStop(0.4, 'rgba(232,232,228,.55)'); f.addColorStop(1, 'rgba(230,230,226,0)');
      g.fillStyle = f; g.fillRect(0, 0, 32, 32);
      this.flakes = Array.from({ length: FLAKES }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() ** 2, p: Math.random() * 6.28 }));
    }
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    this.flakes.forEach((f, i) => {
      f.y += dt * (0.07 + 0.1 * f.z);
      if (f.y > 1.03) { f.y = -0.03; f.x = Math.random(); }
      const r = h * (0.0022 + 0.006 * f.z), sway = Math.sin(d.time * (0.5 + 0.4 * f.z) + f.p) * 0.012;
      g.globalAlpha = (0.75 - 0.35 * f.z) * smooth(i / FLAKES, i / FLAKES + 0.15, fall * 1.15);
      const x = (((f.x + sway + d.snow.driftX * 0.12 * (0.4 + f.z)) % 1) + 1) % 1;
      g.drawImage(this.dot!, x * w - r, f.y * h - r, r * 2, r * 2);
    });
  }
}
