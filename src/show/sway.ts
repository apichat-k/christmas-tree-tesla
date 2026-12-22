import type { TreeData } from '../tree/format';
import { clamp } from './spring';
import { TUNE } from './tuning';

const H = 1 / 120;
interface Gust { x: number; z: number; s: number; t: number }

/**
 * กิ่งไหวและลูกแก้วแกว่ง
 * ปลายกิ่งเป็นสปริงเร็ว กลางกิ่งเป็นสปริงช้าที่ตามปลาย การไหวจึงไล่จากปลายเข้าโคน
 * ลมเป็นแนวปะทะที่กวาดผ่านต้น กิ่งด้านรับลมขยับก่อน
 */
export class Sway {
  /** สองแถวต่อกัน: ปลายกิ่ง xyz + การสั่น, กลางกิ่ง xyz + 0 */
  readonly bend: Float32Array;
  /** มุมแกว่งของลูกแก้ว x z */
  readonly swing: Float32Array;
  private readonly swingV: Float32Array;
  private readonly tip: Float32Array; private readonly tipV: Float32Array;
  private readonly mid: Float32Array; private readonly midV: Float32Array;
  private readonly pivot: Float32Array; private readonly pivotV: Float32Array;
  private gusts: Gust[] = [];
  private left = 0;
  /** ความเร็วอากาศรวม (พิกัดโลก) ใช้พัดหิมะ */
  readonly air = { x: 0, z: 0 };

  constructor(private readonly tree: TreeData) {
    const n = tree.branches, m = tree.ornaments;
    this.bend = new Float32Array(n * 8);
    [this.tip, this.tipV, this.mid, this.midV] = [0, 0, 0, 0].map(() => new Float32Array(n * 3)) as [Float32Array, Float32Array, Float32Array, Float32Array];
    this.swing = new Float32Array(m * 2); this.swingV = new Float32Array(m * 2);
    this.pivot = new Float32Array(m * 3); this.pivotV = new Float32Array(m * 3);
    this.pivot.fill(NaN);
  }

  /** ทิศในพิกัดโลก */
  gust(x: number, z: number, strength: number) {
    const l = Math.hypot(x, z) || 1;
    if (this.gusts.length > 3) this.gusts.shift();
    this.gusts.push({ x: x / l, z: z / l, s: strength, t: 0 });
  }

  private flow(g: Gust, x: number, z: number, t: number, ph: number) {
    const p = t - (x * g.x + z * g.z + 0.7) / TUNE.wind.front;
    if (p <= 0) return 0;
    return g.s * Math.min(1, p / TUNE.wind.rise) * Math.exp(-p / TUNE.wind.decay) * (1 + 0.38 * Math.sin(p * 12 + ph));
  }

  /** out[i] = 1 เมื่อลูกแก้วลอยออกจากกิ่งแล้ว pivots คือจุดแขวนของลูกที่ลอย (พิกัดต้นไม้) */
  update(dt: number, time: number, spin: number, spinV: number, spinA: number, out: (i: number) => { x: number; y: number; z: number } | null) {
    const { branch, branches, ornaments } = this.tree;
    const cs = Math.cos(spin), sn = Math.sin(spin), a = clamp(spinA, -14, 14);
    this.left = Math.min(this.left + dt, 0.1);
    const calm = this.gusts.length === 0;
    while (this.left >= H) {
      this.left -= H;
      for (const g of this.gusts) g.t += H;
      for (let i = 0; i < branches; i++) {
        const o = i * 8, k = i * 3, len = branch[o + 3]!, soft = branch[o + 6]!, ph = branch[o + 7]! * 6.28;
        const reach = soft * (len / 0.35), w = 8.6 / Math.sqrt(Math.max(0.35, soft * len / 0.42));
        const px = branch[o]! + branch[o + 4]! * len, pz = branch[o + 2]! + branch[o + 5]! * len;
        let fx = 0, fy = 0, fz = 0;
        if (!calm) {
          const wx = cs * px + sn * pz, wz = -sn * px + cs * pz;
          for (const g of this.gusts) {
            const f = this.flow(g, wx, wz, g.t, ph);
            fx += f * (cs * g.x - sn * g.z); fz += f * (sn * g.x + cs * g.z);
            fy += Math.abs(f) * (-0.3 + 0.3 * Math.sin(g.t * 9 + ph));
          }
        }
        // แรงเฉื่อยจากการหมุนต้น: ปลายกิ่งตามไม่ทันเล็กน้อย
        const T = this.tip, TV = this.tipV, M = this.mid, MV = this.midV;
        const F = [fx * TUNE.wind.bend * reach * w * w - a * pz * 0.22, fy * TUNE.wind.bend * reach * w * w, fz * TUNE.wind.bend * reach * w * w + a * px * 0.22];
        for (let c = 0; c < 3; c++) {
          TV[k + c]! += (F[c]! - w * w * T[k + c]! - 2 * 0.15 * w * TV[k + c]!) * H;
          T[k + c]! += TV[k + c]! * H;
          MV[k + c]! += (17 * (0.55 * T[k + c]! - M[k + c]!) - 1.7 * MV[k + c]!) * H;
          M[k + c]! += MV[k + c]! * H;
        }
      }
      for (let i = 0; i < ornaments; i++) this.pendulum(i, cs, sn, spinV, a, calm, out(i), dt);
    }
    this.gusts = this.gusts.filter((g) => g.t < 4);

    this.air.x = this.air.z = 0;
    for (const g of this.gusts) { const f = this.flow(g, 0, 0, g.t, 0); this.air.x += g.x * f; this.air.z += g.z * f; }

    // ลมเบา ๆ ในสตูดิโอ ขยับไม่กี่มิลลิเมตร ซ้อนกับการไหวจากลม
    const B = this.bend;
    for (let i = 0; i < branches; i++) {
      const o = i * 4, k = i * 3, m = (branches + i) * 4, ph = branch[i * 8 + 7]! * 6.28, soft = branch[i * 8 + 6]!;
      const hx = branch[i * 8 + 4]!, hz = branch[i * 8 + 5]!;
      const T = this.tip, M = this.mid;
      // กิ่งยืดหดไม่ได้ จึงตัดส่วนที่ชี้ตามแนวกิ่งออกเกือบหมด
      const ta = (T[k]! * hx + T[k + 2]! * hz) * 0.8, ma = (M[k]! * hx + M[k + 2]! * hz) * 0.8;
      const stir = Math.hypot(this.tipV[k]!, this.tipV[k + 1]!, this.tipV[k + 2]!);
      B[o] = T[k]! - hx * ta + Math.sin(time * 0.7 + ph) * 0.0009 * soft;
      B[o + 1] = T[k + 1]! - (T[k]! ** 2 + T[k + 2]! ** 2) * 0.9 + Math.sin(time * 0.93 + ph * 2.1) * 0.0016 * soft;
      B[o + 2] = T[k + 2]! - hz * ta + Math.cos(time * 0.61 + ph * 1.4) * 0.0009 * soft;
      B[o + 3] = 0.0003 + Math.min(0.0045, stir * 0.007);
      B[m] = M[k]! - hx * ma; B[m + 1] = M[k + 1]!; B[m + 2] = M[k + 2]! - hz * ma;
    }
  }

  /** ตำแหน่งจุดแขวนตอนนี้ สูตรเดียวกับ sway() ใน shader (ไม่รวมการสั่นละเอียด) */
  hang(i: number, live = false): [number, number, number] {
    const o = this.tree.ornament, b = o[i * 12 + 6]!, f = o[i * 12 + 7]!, n = this.tree.branches;
    const k = f * f * (1.6 - 0.6 * f), h = 2.2 * f * f * (1 - f);
    const at = (c: number) => live ? this.tip[b * 3 + c]! * k + this.mid[b * 3 + c]! * h : this.bend[b * 4 + c]! * k + this.bend[(n + b) * 4 + c]! * h;
    return [o[i * 12]! + at(0), o[i * 12 + 1]! + at(1), o[i * 12 + 2]! + at(2)];
  }

  private pendulum(i: number, cs: number, sn: number, wv: number, wa: number, calm: boolean, free: { x: number; y: number; z: number } | null, dt: number) {
    const o = this.tree.ornament, L = o[i * 12 + 5]! + o[i * 12 + 3]! * 1.225;
    let [x, y, z] = this.hang(i, true);
    const P = this.pivot, PV = this.pivotV, k = i * 3, s = i * 2;
    let step = H;
    if (free) { x = free.x; y = free.y; z = free.z; step = dt; }
    let ax = 0, az = 0;
    const jump = Number.isNaN(P[k]!) || Math.hypot(x - P[k]!, y - P[k + 1]!, z - P[k + 2]!) > 0.5;
    if (!jump && (x !== P[k] || z !== P[k + 2])) {
      const vx = (x - P[k]!) / step, vz = (z - P[k + 2]!) / step, u = free ? 0.12 : 0.5;
      ax = (vx - PV[k]!) * u; az = (vz - PV[k + 2]!) * u;
      PV[k]! += ax; PV[k + 2]! += az;
      ax = clamp(ax / H, -14, 14); az = clamp(az / H, -14, 14);
    }
    P[k] = x; P[k + 1] = y; P[k + 2] = z;
    let wx = 0, wz = 0;
    if (!calm) {
      const X = cs * x + sn * z, Z = -sn * x + cs * z;
      for (const g of this.gusts) {
        const f = this.flow(g, X, Z, g.t, i * 1.7) * TUNE.wind.air;
        wx += f * (cs * g.x - sn * g.z); wz += f * (sn * g.x + cs * g.z);
      }
    }
    // แรงเทียมในกรอบที่หมุนไปกับต้น: หนีศูนย์กลางและแรงต้านการเร่ง
    const fx = free ? 0 : wv * wv * x - wa * z, fz = free ? 0 : wv * wv * z + wa * x;
    const S = this.swing, V = this.swingV, damp = free ? 3.2 : 1.05;
    V[s]! += ((-9.8 * Math.sin(S[s]!) + wx - ax + fx) / L - damp * V[s]!) * H;
    V[s + 1]! += ((-9.8 * Math.sin(S[s + 1]!) + wz - az + fz) / L - damp * V[s + 1]!) * H;
    for (const c of [s, s + 1]) {
      S[c]! += V[c]! * H;
      if (Math.abs(S[c]!) > 0.85) { S[c] = Math.sign(S[c]!) * 0.85; V[c]! *= -0.2; }
    }
  }
}
