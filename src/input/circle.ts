/**
 * ตรวจว่าเส้นที่ลากเป็นวงกลมหรือไม่ ใช้ร่วมกันทั้งนิ้วบนจอและนิ้วชี้หน้ากล้อง
 * นับมุมกวาดรอบจุดกึ่งกลางของเส้นช่วงท้าย ต้องเกือบครบรอบ ไปทางเดียว และไม่แบนเกินไป
 */
export class CircleTrace {
  private pts: { x: number; y: number; t: number }[] = [];
  /** few = จำนวนจุดน้อยสุด  sweep = มุมกวาดน้อยสุด (เรเดียน) กล้องให้จุดห่างกว่านิ้วบนจอ จึงผ่อนกว่า */
  constructor(private readonly minSize: number, private readonly maxAge = 2600, private readonly few = 10, private readonly sweep = 5.5) {}
  reset() { this.pts.length = 0; }

  /** คืน 1 = ตามเข็ม, −1 = ทวนเข็ม, 0 = ยังไม่ใช่วงกลม */
  add(x: number, y: number, t: number): -1 | 0 | 1 {
    const P = this.pts, last = P[P.length - 1];
    if (last && Math.hypot(x - last.x, y - last.y) < this.minSize * 0.04) return 0;
    P.push({ x, y, t });
    while (P.length && t - P[0]!.t > this.maxAge) P.shift();
    if (P.length < this.few) return 0;
    // เริ่มจากทั้งเส้น แล้วลองตัดหัวออก เพราะผู้ใช้มักลากตรงเข้ามาก่อนเริ่มวน
    for (let from = 0; from <= P.length - this.few; from += Math.max(1, P.length >> 3)) {
      const r = this.test(from);
      if (r) { this.reset(); return r; }
    }
    return 0;
  }

  private test(from: number): -1 | 0 | 1 {
    const P = this.pts, n = P.length;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = from; i < n; i++) { const p = P[i]!; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (Math.min(w, h) < this.minSize || Math.max(w, h) > Math.min(w, h) * 2.4) return 0;
    let sum = 0, back = 0, prev = Math.atan2(P[from]!.y - cy, P[from]!.x - cx), rMin = Infinity;
    for (let i = from; i < n; i++) {
      const p = P[i]!, a = Math.atan2(p.y - cy, p.x - cx);
      let d = a - prev; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      prev = a; sum += d; back += Math.abs(d);
      rMin = Math.min(rMin, Math.hypot(p.x - cx, p.y - cy));
    }
    const turn = Math.abs(sum);
    if (turn < this.sweep || back > turn * 1.25 || rMin < Math.min(w, h) * 0.18) return 0;
    return sum < 0 ? 1 : -1;
  }
}
