/** One Euro filter: มือนิ่งกรองหนัก มือเร็วกรองเบา (Casiez, Roussel, Vogel 2012) */
export class OneEuro {
  private x = NaN; private dx = 0; private t = 0;
  constructor(private readonly minCutoff: number, private readonly beta: number, private readonly dCutoff: number) {}
  reset() { this.x = NaN; }
  /** t เป็น ms */
  next(v: number, t: number): number {
    const dt = (t - this.t) / 1000;
    this.t = t;
    if (!Number.isFinite(this.x) || dt <= 0 || dt > 0.6) { this.x = v; this.dx = 0; return v; }
    const a = (fc: number) => 1 / (1 + 1 / (2 * Math.PI * fc * dt));
    this.dx += a(this.dCutoff) * ((v - this.x) / dt - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}
