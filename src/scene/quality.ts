export type Tier = 'high' | 'mid' | 'low';

export interface Quality {
  /** ใบต่อความยาวกิ่งหนึ่งเมตร */
  needles: number;
  /** ความกว้างใบเทียบของจริง ชดเชยเมื่อใบน้อยลง */
  width: number;
  /** สามเหลี่ยมต่อใบ */
  tris: 5 | 3 | 2;
  /** เพดานพิกเซลที่เรนเดอร์จริง ไม่อิง DPR */
  maxPixels: number;
  samples: number;
  shadow: number;
  shadowTaps: number;
  reflect: number;
  reflectTaps: number;
  bloomLevels: number;
  tile: number;
  lamps3: boolean;
  /** เงาของไฟมือบนพื้น */
  handShadow: boolean;
  flakes: number;
  /** ความละเอียดของหิมะบนกิ่ง: ตามยาว, ตามขวาง */
  pillow: [number, number];
  /** ภาพสะท้อนของลูกแก้วในมือ ต่อหนึ่งด้านของ cube */
  hero: number;
  /** ลดงานรูปทรงที่ตาไม่เห็นความต่าง: กิ่ง ฝาและลวดแขวนหยาบลง เงากับภาพสะท้อนสลับกันวาดคนละเฟรม */
  lean: boolean;
}

export const QUALITY: Record<Tier, Quality> = {
  high: { needles: 1080, width: 1, tris: 5, maxPixels: 2.6e6, samples: 4, shadow: 2048, shadowTaps: 10, reflect: 0.5, reflectTaps: 10, bloomLevels: 6, tile: 128, lamps3: true, handShadow: true, flakes: 2600, pillow: [13, 6], hero: 320, lean: false },
  mid: { needles: 720, width: 1.2, tris: 3, maxPixels: 1.7e6, samples: 4, shadow: 1536, shadowTaps: 6, reflect: 0.4, reflectTaps: 7, bloomLevels: 5, tile: 96, lamps3: true, handShadow: true, flakes: 1700, pillow: [10, 5], hero: 224, lean: false },
  low: { needles: 400, width: 1.6, tris: 2, maxPixels: 0.85e6, samples: 2, shadow: 1024, shadowTaps: 3, reflect: 0.3, reflectTaps: 4, bloomLevels: 4, tile: 64, lamps3: false, handShadow: false, flakes: 800, pillow: [6, 4], hero: 128, lean: true },
};

export const TIERS: Tier[] = ['low', 'mid', 'high'];

/** ลดจำนวนพิกเซลได้ถึงสัดส่วนนี้ก่อนลดระดับ ระดับล่างสุดไม่มีที่ให้ลดต่อจึงยอมลงลึกกว่า */
const FLOOR: Record<Tier, number> = { high: 0.62, mid: 0.62, low: 0.45 };
/** ช้ากว่านี้ต่อเนื่อง (ms ต่อเฟรม) ภาพถ่ายดูดีกว่าภาพกระตุก */
const STUCK = { ms: 125, after: 5000 };
/**
 * เวลาวาดเทียบกับระดับกลาง ใช้แปลงผลวัดของระดับหนึ่งเป็นอีกระดับ
 * low มาจาก Model 3 (Ryzen): low 11.3 ms, mid 15.2 ms ส่วน high ประเมินจากตัววาดซอฟต์แวร์
 */
const COST: Record<Tier, number> = { high: 1.9, mid: 1, low: 0.74 };

/**
 * ปรับคุณภาพระหว่างใช้งานจากช่วงห่างของเฟรมจริง
 * ลดความละเอียดทีละนิดก่อน (แทบมองไม่ออก) แล้วจึงลดระดับ และไม่ไต่กลับขึ้นถี่ ๆ
 */
export class Governor {
  private ema = 16.7;
  private slow = 0;
  private fast = 0;
  private climbs = 0;
  private hitch = false;
  private crawl = 0;
  /** ลดสุดแล้วยังช้าจนเคลื่อนไหวไม่เป็นภาพต่อเนื่อง */
  stuck = false;
  scale = 1;
  constructor(public tier: Tier, private readonly apply: (tier: Tier, scale: number) => void) {}
  get fps() { return 1000 / this.ema; }

  /** สะดุดครั้งเดียวหรือสลับแท็บไม่นับ แต่ถ้าช้าติดกันสองเฟรมคือเครื่องช้าจริง */
  measure(dt: number): boolean {
    if (dt > 250 && !this.hitch) { this.hitch = true; return false; }
    this.hitch = dt > 250;
    this.ema += (dt - this.ema) * (1 - Math.exp(-dt / 280));
    return true;
  }

  frame(dt: number) {
    if (!this.measure(dt)) return;
    const target = this.tier === 'low' ? 1000 / 30 : 1000 / 52;
    if (this.ema > target * 1.12) { this.slow += dt; this.fast = 0; } else { this.slow = 0; this.fast += dt; }
    this.crawl = this.tier === 'low' && this.scale <= FLOOR.low && this.ema > STUCK.ms ? this.crawl + dt : 0;
    if (this.crawl > STUCK.after) this.stuck = true;
    if (this.slow > 1200) {
      this.slow = 0;
      if (this.scale > FLOOR[this.tier]) this.scale *= 0.86;
      else if (this.tier !== 'low') { this.tier = TIERS[TIERS.indexOf(this.tier) - 1]!; this.scale = 0.9; } else return;
      this.apply(this.tier, this.scale);
      this.ema = target;
    } else if (this.fast > 9000 && this.scale < 1 && this.climbs < 2) {
      this.fast = 0; this.climbs++;
      this.scale = Math.min(1, this.scale * 1.12);
      this.apply(this.tier, this.scale);
    }
  }
}

/** เลือกระดับแรกจากเวลาที่ GPU ใช้วาดจริง from คือระดับที่ใช้ตอนวัด ขึ้นได้ทีละระดับเพราะค่าที่แปลงมาเป็นแค่การประเมิน */
export function pickTier(measured: number, from: Tier = 'mid'): Tier {
  const ms = measured / COST[from];
  const fit = ms < 6.5 ? 2 : ms < 19 ? 1 : 0;
  return TIERS[Math.min(fit, TIERS.indexOf(from) + 1)]!;
}

/** ระดับล่างยังลดพิกเซลได้อีกราวครึ่ง ถ้าเกินนี้ถึงลดก็ยังกระตุก */
export const tooSlow = (lowMs: number) => lowMs > 200;
