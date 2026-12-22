/** สปริงแบบคำตอบแม่นยำ ไม่ระเบิดไม่ว่าเฟรมจะช้าแค่ไหน และเปลี่ยนเป้าหมายกลางทางได้โดยความเร็วต่อเนื่อง */
export class Spring {
  v = 0;
  to: number;
  constructor(public x: number, public omega: number, public zeta = 1) { this.to = x; }

  step(dt: number): number {
    const w = this.omega, d = this.x - this.to;
    if (this.zeta >= 1) {
      const e = Math.exp(-w * dt), k = (this.v + w * d) * dt;
      this.x = this.to + (d + k) * e;
      this.v = (this.v - w * k) * e;
    } else {
      const wd = w * Math.sqrt(1 - this.zeta * this.zeta), zw = this.zeta * w;
      const e = Math.exp(-zw * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt), B = (this.v + zw * d) / wd;
      this.x = this.to + e * (d * c + B * s);
      this.v = e * ((B * wd - zw * d) * c - (d * wd + zw * B) * s);
    }
    return this.x;
  }
  set(x: number) { this.x = this.to = x; this.v = 0; }
}

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
