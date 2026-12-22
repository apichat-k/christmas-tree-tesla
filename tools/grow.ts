import { add, clamp, cross, len, mix, mul, norm, ortho, rad, rng, smooth, type Rng, type V3 } from './vec.ts';

/**
 * ต้นนอร์ดมันน์เฟอร์แบบโตตามปี
 * แกนหนึ่งยาวขึ้นปีละหนึ่งปล้อง ที่ข้อระหว่างปล้องแตกกิ่งข้างเป็นคู่ในระนาบเดียวกัน
 * จึงได้แผงกิ่งแบนเป็นชั้น ๆ และปลายสามแฉกแบบเฟอร์จริงโดยไม่ต้องวาดเอง
 */
export interface Shoot {
  p: V3; d: V3; u: V3;
  len: number; curv: number;
  r0: number; r1: number;
  order: number; branch: number;
  /** ระยะตามกิ่งจากลำต้น 0–1 */
  f0: number; f1: number;
  /** อายุปล้อง 1 = ปีนี้ */
  age: number;
  density: number;
  tint: number;
  kids: number;
  parent: number;
}
export interface Branch { p: V3; h: V3; len: number; stiff: number; phase: number }
export interface Tree { shoots: Shoot[]; branches: Branch[]; trunk: { p: V3; r: number }[]; height: number; top: V3 }

export const HEIGHT = 1.98;
const BASE = 0.075;

export function trunkAt(y: number): { p: V3; r: number } {
  const t = clamp((y - BASE) / (HEIGHT - BASE));
  return {
    p: [0.011 * Math.sin(y * 2.3 + 0.4), y, 0.009 * Math.sin(y * 1.7 + 2.1)],
    r: mix(0.031, 0.0042, Math.pow(t, 0.82)) + 0.007 * Math.exp(-(y - BASE) / 0.035),
  };
}

/** รัศมีพุ่มที่ความสูง y */
function crown(y: number) {
  const t = clamp((HEIGHT - 0.1 - y) / (HEIGHT - 0.1 - 0.28));
  return 0.1 + 0.54 * Math.pow(t, 0.88) - 0.055 * smooth(0.86, 1.05, t);
}

export function endOf(s: Shoot, t = 1): V3 {
  return add(add(s.p, s.d, s.len * t), s.u, s.curv * s.len * t * t);
}
export function tangent(s: Shoot, t: number): V3 {
  return norm(add(s.d, s.u, 2 * s.curv * t));
}

export function grow(seed: number): Tree {
  const R = rng(seed);
  const shoots: Shoot[] = [];
  const branches: Branch[] = [];

  interface Axis {
    p: V3; d: V3; u: V3; years: number; seg: number; order: number; branch: number;
    /** ระยะสะสมจากลำต้น */
    dist: number; reach: number; parent: number;
    elevation?: (s: number) => number;
    az?: V3;
  }

  const axis = (a: Axis, r: Rng) => {
    let { p, d, u, dist, parent } = a;
    for (let i = 0; i < a.years; i++) {
      const age = a.years - i;
      // กิ่งแก่โตช้าลง ปล้องปลายจึงสั้นกว่าปล้องโคน
      const slow = a.order === 1 ? mix(1.24, 0.7, a.years > 1 ? i / (a.years - 1) : 0.5) : 1;
      const L = a.seg * slow * r.range(0.86, 1.14);
      let bend: number;
      if (a.elevation && a.az) {
        // แกนหลัก: ทิศตามโปรไฟล์ที่กำหนด หนักแล้วแอ่น ปลายเชิดหาแสง
        const s1 = (i + 1) / a.years;
        const e1 = a.elevation(s1);
        const want: V3 = norm(add(mul(a.az, Math.cos(e1)), [0, 1, 0], Math.sin(e1)));
        u = ortho([0, 1, 0], d);
        bend = Math.asin(clamp(want[1] * 1, -1, 1)) - Math.asin(clamp(d[1], -1, 1)) + r.jit(0.05);
        a.az = norm(add(a.az, cross([0, 1, 0], a.az), r.jit(0.09)));
        d = norm(add(d, add(a.az, d, -1), 0.35));
        u = ortho([0, 1, 0], d);
      } else {
        bend = r.jit(0.1) + (age <= 1 ? 0.1 : 0.03) - 0.05 * d[1];
      }
      const curv = Math.tan(clamp(bend, -0.6, 0.6)) / 2;
      const rel = clamp(dist / a.reach);
      // ใบด้านในกิ่งแก่ร่วงไปบ้าง ให้เห็นเนื้อไม้และความลึก
      const inner = smooth(0.02, 0.2, dist);
      const s: Shoot = {
        p, d, u, len: L, curv, r0: 0, r1: 0, order: a.order, branch: a.branch,
        f0: rel, f1: clamp((dist + L) / a.reach), age,
        density: clamp(inner * mix(1, 0.62, clamp((age - 2) / 6)) + 0.04),
        tint: r.next(), kids: 1, parent,
      };
      const id = shoots.push(s) - 1;
      const q = endOf(s), t = tangent(s, 1);
      const side = norm(cross(t, u));
      const next = a.years - 1 - i;

      // กิ่งข้างที่ข้อ
      if (next >= 1 && a.order < 4) {
        const maxYears = a.order === 1 ? 5 : a.order === 2 ? 3 : 1;
        for (const sg of [-1, 1]) {
          const shade = smooth(0.0, 0.17, dist + L);
          const keep = a.order === 1 ? 0.55 + 0.45 * shade : a.order === 2 ? 0.86 * shade : 0.55 * shade;
          if (!r.chance(keep)) continue;
          const ang = rad(r.range(46, 60));
          const lift = rad(r.jit(24) + (a.order === 1 ? 3 : 4));
          let ld = norm(add(mul(t, Math.cos(ang)), side, sg * Math.sin(ang)));
          ld = norm(add(ld, u, Math.tan(lift)));
          const y = Math.min(next, maxYears) - (r.chance(0.18) ? 1 : 0);
          if (y < 1) continue;
          axis({
            p: q, d: ld, u: ortho(add(u, [r.jit(0.25), 0.35, r.jit(0.25)]), ld), years: y,
            seg: a.seg * (a.order === 1 ? mix(1.02, 0.82, i / a.years) : 0.84) * r.range(0.88, 1.12), order: a.order + 1, branch: a.branch,
            dist: dist + L, reach: a.reach, parent: id,
          }, r);
        }
        // ยอดแทรกระหว่างข้อ ทำให้แผงกิ่งไม่เป็นก้างปลาเกินไป
        if (a.order <= 2 && r.chance(a.order === 1 ? 0.75 : 0.3) && dist > 0.08) {
          const at = r.range(0.35, 0.75), tt = tangent(s, at), ss = norm(cross(tt, u));
          const phi = r.jit(1.9), rd = norm(add(mul(u, Math.cos(phi) * 0.8), ss, Math.sin(phi) * (r.chance(0.5) ? 1 : -1) || 0.5));
          const ld = norm(add(mul(tt, 0.72), rd, 0.7));
          axis({
            p: endOf(s, at), d: ld, u: ortho([0, 1, 0], ld), years: 1, seg: a.seg * r.range(0.6, 0.9),
            order: 4, branch: a.branch, dist: dist + L * at, reach: a.reach, parent: id,
          }, r);
        }
      }
      p = q; d = t; u = ortho(u, d); dist += L; parent = id;
    }
  };

  const limb = (y: number, azimuth: number, scale: number, years: number) => {
    const q = clamp((HEIGHT - 0.1 - y) / (HEIGHT - 0.4));
    const { p, r } = trunkAt(y);
    const az: V3 = [Math.cos(azimuth), 0, Math.sin(azimuth)];
    const e0 = rad(mix(60, 17, Math.pow(q, 0.6)) + R.jit(15));
    const sag = rad(mix(6, 36, q)) * R.range(0.7, 1.3);
    const lift = rad(mix(10, 27, q)) * R.range(0.7, 1.3);
    const elevation = (s: number) => e0 - sag * smooth(0, 0.62, s) + lift * smooth(0.5, 1, s);
    const reach = (crown(y) * scale) / Math.cos(e0 - sag * 0.6);
    const d = norm(add(mul(az, Math.cos(e0)), [0, 1, 0], Math.sin(e0)));
    const id = branches.push({ p, h: az, len: reach, stiff: mix(0.55, 1, 1 - q) * R.range(0.85, 1.15), phase: R.next() }) - 1;
    axis({
      p: add(p, d, r * 0.6), d, u: ortho([0, 1, 0], d), years, seg: reach / years, order: 1, branch: id,
      dist: 0, reach: reach * 1.12, parent: -1, elevation, az,
    }, R);
  };

  // วงกิ่งรายปี
  const gaps = [0.115, 0.15, 0.178, 0.192, 0.2, 0.208, 0.205, 0.2];
  let y = HEIGHT - 0.125, twist = 0.7;
  for (let w = 0; w <= gaps.length; w++) {
    const n = w === 0 ? 4 : w < 3 ? 5 : R.chance(0.5) ? 6 : 5;
    twist += 1.1 + R.jit(0.5);
    for (let k = 0; k < n; k++) {
      // เว้นบางตำแหน่งให้มีช่องเห็นลำต้น
      if (w > 2 && w < 8 && R.chance(0.07)) continue;
      limb(y + R.jit(0.04), twist + (k / n) * Math.PI * 2 + R.jit(0.26), R.range(0.86, 1.09), Math.min(8, w + 2));
    }
    if (w < gaps.length) {
      const g = gaps[w]!;
      // กิ่งเล็กระหว่างวง
      const m = w < 2 ? 3 : 5;
      for (let k = 0; k < m; k++) {
        limb(y - g * R.range(0.22, 0.82), twist + 0.6 + (k / m) * Math.PI * 2 + R.jit(0.7), R.range(0.5, 0.86), Math.max(2, Math.min(5, w + 1)));
      }
      y -= g;
    }
  }

  // ยอดกลาง
  const leader = branches.push({ p: trunkAt(HEIGHT - 0.12).p, h: [1, 0, 0], len: 0.15, stiff: 1.4, phase: 0.3 }) - 1;
  for (let k = 0; k < 2; k++) {
    const a = trunkAt(HEIGHT - 0.12 + k * 0.06).p;
    shoots.push({
      p: a, d: [0, 1, 0], u: [1, 0, 0], len: 0.062, curv: 0, r0: 0.004, r1: 0.0034, order: 0, branch: leader,
      f0: k * 0.1, f1: k * 0.1 + 0.1, age: 1, density: 1, tint: 0.7, kids: 1, parent: -1,
    });
  }

  // ความหนากิ่งตามจำนวนยอดที่เลี้ยง
  for (let i = shoots.length - 1; i >= 0; i--) {
    const s = shoots[i]!;
    if (s.parent >= 0) shoots[s.parent]!.kids += s.kids;
  }
  for (const s of shoots) {
    if (s.order === 0) continue;
    s.r0 = 0.00115 * Math.pow(s.kids, 0.4);
    s.r1 = s.r0 * (s.kids > 1 ? 0.88 : 0.8);
  }

  const trunk = Array.from({ length: 40 }, (_, i) => trunkAt(mix(BASE - 0.03, HEIGHT - 0.02, i / 39)));
  return { shoots, branches, trunk, height: HEIGHT, top: trunkAt(HEIGHT).p };
}

export const shootLength = (t: Tree) => t.shoots.reduce((a, s) => a + s.len, 0);
export { len };
