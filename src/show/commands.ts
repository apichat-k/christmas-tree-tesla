/**
 * ชุดคำสั่งกลาง: การแตะ เมาส์ คีย์บอร์ด และมือ (เฟส 3) เรียกชุดเดียวกันนี้
 * พิกัดจอเป็นหน่วย "ครึ่งความสูงจอ" จุดศูนย์กลางจอคือ 0,0 ขึ้นบนเป็นบวก
 */
export interface Commands {
  /** ไฟมือ: วางแสงนุ่มที่ตำแหน่งนี้ */
  light(x: number, y: number): void;
  lightOff(): void;
  /** จับต้นไม้ไว้หมุน turn ส่งระยะที่ขยับ release ปล่อยให้เฉื่อยต่อ */
  grab(): void;
  turn(dx: number): void;
  release(flick?: boolean): void;
  /** ดันให้หมุนหนึ่งครั้ง (คีย์บอร์ด) */
  push(direction: number): void;
  /** เลื่อนขึ้นลงเมื่อซูมอยู่ */
  lift(dy: number): void;
  /** ratio > 1 คือเข้าใกล้ โดยให้จุดที่ความสูง y บนจออยู่กับที่ */
  zoom(ratio: number, y: number): void;
  home(): void;
  /** ทิศลมบนจอ และความแรง 0–1 */
  wind(x: number, y: number, strength: number): void;
  /** ไม่ระบุ = สลับ */
  lamps(on?: boolean): void;
  /** ชี้ไปแถวลูกแก้ว: ลูกที่จะหยิบได้สว่างขึ้นเล็กน้อย */
  aim(x: number, y: number, reach?: number): void;
  /** reach คือรัศมีรอบจุดที่ยอมให้หยิบ ไม่ระบุ = ขนาดปลายนิ้ว */
  pick(x: number, y: number, reach?: number): boolean;
  pickNext(): void;
  drop(): void;
  snow(): void;
  star(): void;
  ribbon(): void;
  heart(): void;
}

/** สิ่งที่ตัวรับการแตะต้องถามก่อนตัดสินใจ */
export interface Hits {
  readonly holding: boolean;
  onTree(x: number, y: number): boolean;
  onStar(x: number, y: number): boolean;
}
