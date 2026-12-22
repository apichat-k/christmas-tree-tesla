/** สร้าง public/tree.bin รันด้วย `npm run bake` ผลเหมือนเดิมทุกครั้งเพราะใช้ seed คงที่ */
import { mkdirSync, writeFileSync } from 'node:fs';
import { FLOOR_HALF, FLOOR_RES, KIND, LAMPS_PER_ORNAMENT, MAGIC, SHOOT_TEXELS, type OrnamentKind, type Section } from '../src/tree/format.ts';
import { endOf, grow, HEIGHT, tangent, trunkAt } from './grow.ts';
import { add, dot, len, mix, mul, norm, ortho, rng, smooth, sub, type V3 } from './vec.ts';

const SEED = 7;
const R = rng(SEED * 101 + 5);
const tree = grow(SEED);
let shoots = tree.shoots;
const { branches } = tree;
const crownRadius = (y: number) => Math.max(...shoots.filter((s) => Math.abs(s.p[1] - y) < 0.09).map((s) => Math.hypot(s.p[0], s.p[2])), 0.05);

// ---------------------------------------------------------------- ความหนาแน่นใบ
const CELL = 0.024, NX = 64, NY = 92, X0 = (-NX * CELL) / 2;
const grid = new Float32Array(NX * NX * NY);
const splat = (p: V3, w: number) => {
  const fx = (p[0] - X0) / CELL - 0.5, fy = p[1] / CELL - 0.5, fz = (p[2] - X0) / CELL - 0.5;
  const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
  for (let k = 0; k < 8; k++) {
    const x = ix + (k & 1), y = iy + ((k >> 1) & 1), z = iz + (k >> 2);
    if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NX) continue;
    const wx = k & 1 ? fx - ix : 1 - fx + ix, wy = (k >> 1) & 1 ? fy - iy : 1 - fy + iy, wz = k >> 2 ? fz - iz : 1 - fz + iz;
    grid[(y * NX + z) * NX + x]! += w * wx * wy * wz;
  }
};
/** พื้นที่บังแสงเฉลี่ยต่อความยาวกิ่งหนึ่งเมตร หารด้วยปริมาตรช่อง = ค่าการดูดกลืนต่อเมตร */
const SIGMA = 0.034 / CELL ** 3;
const buildGrid = () => {
  grid.fill(0);
  for (const s of shoots) {
    const n = Math.max(2, Math.ceil(s.len / 0.014));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, c = endOf(s, t), a = R.next() * 6.283, side = norm([Math.cos(a), 0.4 * R.jit(1), Math.sin(a)]);
      for (const k of [-0.014, 0, 0.014]) splat(add(c, side, k), (SIGMA * s.len * (0.12 + s.density * 0.88)) / n / 3);
    }
  }
  for (let i = 0; i < 90; i++) { const t = trunkAt(mix(0.05, HEIGHT, i / 89)); splat(t.p, (t.r * 2 * 0.021) / CELL ** 3); }
};
buildGrid();
const density = (x: number, y: number, z: number) => {
  const ix = Math.floor((x - X0) / CELL), iy = Math.floor(y / CELL), iz = Math.floor((z - X0) / CELL);
  return ix < 0 || iy < 0 || iz < 0 || ix >= NX || iy >= NY || iz >= NX ? 0 : grid[(iy * NX + iz) * NX + ix]!;
};
const transmit = (p: V3, d: V3, dist: number, start: number) => {
  let tau = 0;
  const step = CELL * 0.8;
  for (let t = start + step / 2; t < dist; t += step) {
    const x = p[0] + d[0] * t, y = p[1] + d[1] * t, z = p[2] + d[2] * t;
    if (y < 0 || y > NY * CELL || Math.abs(x) > -X0 || Math.abs(z) > -X0) { if (dist > 5) break; else continue; }
    tau += density(x, y, z) * step;
    if (tau > 7) return 0;
  }
  return Math.exp(-tau);
};

// ---------------------------------------------------------------- ลูกแก้ว
interface Orn { hang: V3; r: number; kind: OrnamentKind; wire: number; branch: number; f: number; c: V3 }
const orns: Orn[] = [];
/** น้อยชิ้น: ใส 8 รมควัน 7 ทองเหลือง 7 แดง 4 เรียงสลับไม่ให้ชนิดเดียวกันติดกัน */
const { clear: C, smoked: S, brass: B, red: D } = KIND;
const PLAN: [OrnamentKind, number][] = [
  [B, 0.8], [C, 1.0], [S, 0.82], [D, 0.86], [C, 0.8], [B, 0.95], [S, 1.05], [C, 1.12], [B, 0.72], [S, 0.9], [D, 0.96], [C, 0.86], [B, 1.0],
  [S, 1.14], [C, 1.18], [B, 0.78], [D, 1.02], [S, 0.86], [C, 1.06], [B, 1.08], [S, 1.0], [C, 0.9], [B, 0.84], [D, 1.1], [S, 1.16], [C, 1.2],
];
PLAN.forEach(([kind, size], i) => {
  const q = (i + 0.6) / PLAN.length;
  const y = mix(HEIGHT - 0.3, 0.46, Math.pow(q, 0.78));
  const az = i * 2.39996 + 0.55;
  const r = mix(0.030, 0.052, Math.pow(q, 0.7)) * size;
  let best: Orn | undefined, bestScore = Infinity;
  for (const s of shoots) {
    if (s.order < 1 || s.order > 3 || s.age > 3) continue;
    const hang = endOf(s, 0.72);
    if (Math.abs(hang[1] - y) > 0.14) continue;
    const turn = Math.atan2(hang[2], hang[0]) - az;
    const da = Math.abs(turn - Math.round(turn / (2 * Math.PI)) * 2 * Math.PI);
    if (da > 0.7) continue;
    const rel = Math.hypot(hang[0], hang[2]) / crownRadius(hang[1]);
    if (rel < 0.66) continue;
    const wire = r * 0.35 + 0.012 + 0.012 * R.next();
    const c = add(hang, [0, -(wire + r * 1.16), 0]);
    let hits = 0;
    for (const o of shoots) {
      const m = endOf(o, 0.5), dd = len(sub(m, c));
      if (dd > r + 0.08) continue;
      for (const t of [0, 0.5, 1]) if (len(sub(endOf(o, t), c)) < r + 0.017) { hits += o.kids > 1 ? 7 + o.kids : 1; break; }
    }
    if (orns.some((o) => len(sub(o.c, c)) < 0.17)) continue;
    // เลือกตำแหน่งที่มองจากด้านนอกแล้วไม่มีกิ่งบัง
    const out: V3 = norm([c[0], 0.05, c[2]]);
    const open = transmit(c, out, 1.2, r);
    const score = hits + (1 - open) * 14 + da * 5 + Math.abs(hang[1] - y) * 28 + Math.abs(rel - 0.84) * 10;
    if (score < bestScore) { bestScore = score; best = { hang, r, kind, wire, branch: s.branch, f: mix(s.f0, s.f1, 0.72), c }; }
  }
  if (best) orns.push(best);
});

// น้ำหนักลูกแก้วถ่วงกิ่งลง สนามการยุบต่อเนื่องในที่ว่าง ข้อกิ่งจึงไม่หลุดจากกัน
const sagAt = (p: V3, branch: number, f: number) => {
  let y = 0;
  for (const o of orns) {
    if (o.branch !== branch) continue;
    const h2 = (p[0] - o.hang[0]) ** 2 + (p[2] - o.hang[2]) ** 2;
    y -= 0.45 * o.r * Math.min(1, (f / o.f) ** 2) * Math.exp(-h2 / 0.0225);
  }
  return y;
};
for (const s of shoots) {
  const a = s.p, m = endOf(s, 0.5), e = endOf(s);
  const dy = (p: V3, f: number): V3 => add(p, [0, sagAt(p, s.branch, f), 0]);
  const A = dy(a, s.f0), M = dy(m, (s.f0 + s.f1) / 2), E = dy(e, s.f1);
  // พาราโบลาผ่านสามจุด: p(t) = A + v t + w t²
  const w = mul(add(add(A, E), M, -2), 2), v = add(sub(E, A), w, -1);
  s.p = A; s.len = len(v); s.d = norm(v);
  s.u = ortho(s.u, s.d);
  s.curv = dot(w, s.u) / s.len;
}
for (const o of orns) { const y = sagAt(o.hang, o.branch, o.f); o.hang[1] += y; o.c[1] += y; }

// ตัดยอดเล็กที่จะทะลุลูกแก้ว
const before = shoots.length;
shoots = shoots.filter((s) => s.kids > 1 || s.order === 0 || !orns.some((o) => [0.25, 0.6, 1].some((t) => len(sub(endOf(s, t), o.c)) < o.r + 0.02)));

buildGrid();

// ---------------------------------------------------------------- ดวงไฟ
interface Lamp { p: V3; d: V3; i: number; branch: number; f: number; warm: number }
const lamps: Lamp[] = [];
{
  const cand: Lamp[] = [];
  for (const s of shoots) {
    if (s.order < 1 || s.order > 3) continue;
    for (const t of [0.25, 0.75]) {
      const base = endOf(s, t);
      const out: V3 = norm([base[0], 0.25, base[2]]);
      const d = norm(add(add(mul(s.u, 0.9), out, 0.7), [R.jit(0.8), R.jit(0.6), R.jit(0.8)]));
      cand.push({
        p: add(base, s.u, 0.009 + 0.004 * R.next()), d, i: Math.exp(R.jit(0.42)), branch: s.branch, f: mix(s.f0, s.f1, t), warm: R.next(),
      });
    }
  }
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(R.next() * (i + 1)); [cand[i], cand[j]] = [cand[j]!, cand[i]!]; }
  for (const c of cand) {
    const rel = Math.hypot(c.p[0], c.p[2]) / crownRadius(c.p[1]);
    if (rel < 0.45 && !R.chance(0.3)) continue;
    const gap = mix(0.074, 0.108, smooth(1.9, 1.1, c.p[1])) * mix(1.25, 1, smooth(0.4, 0.8, rel));
    if (lamps.some((l) => len(sub(l.p, c.p)) < gap)) continue;
    if (orns.some((o) => len(sub(o.c, c.p)) < o.r + 0.012)) continue;
    lamps.push(c);
  }
}

const DIRS: V3[] = Array.from({ length: 144 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 144, r = Math.sqrt(1 - y * y), a = i * 2.39996;
  return [r * Math.cos(a), y, r * Math.sin(a)];
});
/** การมองเห็นรอบทิศแบบ SH L1: V(w) ≈ c0 + dot(c1, w) */
const visibility = (p: V3, start: number): [number, number, number, number] => {
  let c0 = 0; const c1: V3 = [0, 0, 0];
  for (const d of DIRS) {
    const T = transmit(p, d, 9, start);
    c0 += T; c1[0] += T * d[0]; c1[1] += T * d[1]; c1[2] += T * d[2];
  }
  const n = DIRS.length;
  return [(3 * c1[0]) / n, (3 * c1[1]) / n, (3 * c1[2]) / n, c0 / n];
};

// ---------------------------------------------------------------- เขียนข้อมูลยอด
const shoot = new Float32Array(shoots.length * SHOOT_TEXELS * 4);
const LAMP_R0 = 0.018;
let visSum = 0;
shoots.forEach((s, i) => {
  const o = i * SHOOT_TEXELS * 4;
  const mid = endOf(s, 0.55), tip = endOf(s);
  const v = visibility(mid, 0.012), vt = visibility(add(tip, tangent(s, 1), 0.012), 0.012);
  visSum += v[3];
  // สามดวงที่มีผลมากสุดคิดละเอียดรายใบ ที่เหลือรวมเป็นแสงฟุ้งมีทิศ
  const near = lamps
    .map((l) => {
      let d = Infinity;
      for (const t of [0, 0.5, 1]) d = Math.min(d, len(sub(l.p, endOf(s, t))));
      const dm = sub(l.p, mid), L = len(dm);
      if (L > 0.85) return { l, e: 0, T: 0, dm, L };
      const T = L < 0.05 ? 1 : transmit(mid, mul(dm, 1 / L), L - 0.02, 0.02);
      return { l, e: (l.i * T) / (d * d + LAMP_R0 ** 2), T, dm, L };
    })
    .sort((a, b) => b.e - a.e);
  const rest: V3 = [0, 0, 0]; let rest0 = 0;
  for (const n of near.slice(3)) {
    if (n.e <= 0) continue;
    const e = (n.l.i * n.T) / (n.L * n.L + LAMP_R0 ** 2);
    rest0 += e; for (let k = 0; k < 3; k++) rest[k]! += (e * n.dm[k]!) / n.L;
  }
  shoot.set([
    ...s.p, s.len,
    ...s.d, s.branch,
    ...s.u, s.curv,
    ...v,
    vt[3], s.f0, s.f1, R.next(),
    ...near.slice(0, 3).flatMap((n) => [...n.l.p, n.l.i * n.T]),
    ...rest, rest0,
    s.r0, s.r1, s.age + s.tint * 0.99, s.density,
  ], o);
});

// ---------------------------------------------------------------- ข้อมูลอื่น
const branch = new Float32Array(branches.flatMap((b) => [...b.p, b.len, b.h[0], b.h[2], 1 / b.stiff, b.phase]));
const lamp = new Float32Array(lamps.flatMap((l) => [...l.p, l.i, ...l.d, l.branch, l.f, l.warm, 0, 0]));
const ornament = new Float32Array(orns.flatMap((o) => [...o.hang, o.r, o.kind, o.wire, o.branch, o.f, ...visibility(o.c, o.r + 0.02)]));
const ornamentLamp = new Float32Array(orns.flatMap((o) =>
  lamps
    .map((l) => { const d = sub(l.p, o.c), L = len(d); return { l, w: (l.i * (L > 0.6 ? 0 : transmit(o.c, mul(d, 1 / L), L, o.r + 0.01))) / (L * L) }; })
    .sort((a, b) => b.w - a.w).slice(0, LAMPS_PER_ORNAMENT)
    .flatMap(({ l, w }) => [...l.p, w > 0 ? l.i : 0])));
const trunk = new Float32Array(tree.trunk.flatMap((t) => [...t.p, t.r]));

// สายไฟ: เริ่มจากลำต้น ไล่ไปดวงใกล้สุดถัดไปในกิ่งเดียวกัน หย่อนเล็กน้อย
const wire: number[] = [];
branches.forEach((b, id) => {
  const left = lamps.filter((l) => l.branch === id);
  if (!left.length) return;
  let p = add(b.p, [0, 0.006, 0]), f = 0;
  const pts: [V3, number][] = [[p, 0]];
  while (left.length) {
    left.sort((x, y) => len(sub(x.p, p)) - len(sub(y.p, p)));
    const n = left.shift()!;
    const q = add(n.p, n.d, -0.008), L = len(sub(q, p));
    if (L > 0.3) continue;
    for (let i = 1; i <= 4; i++) {
      const t = i / 4, c = add(p, sub(q, p), t);
      const sag = Math.sin(Math.PI * t) * L;
      pts.push([add(c, [R.jit(0.05) * sag, -0.1 * sag, R.jit(0.05) * sag]), mix(f, n.f, t)]);
    }
    p = q; f = n.f;
  }
  for (const [q, ff] of pts) wire.push(...q, id + 0.999 * ff);
  wire.push(NaN, NaN, NaN, NaN);
});

// พื้น: ท้องฟ้าที่เห็น (เงาสัมผัส) และแสงอุ่นที่ดวงไฟทอดลงมา
const floor = new Float32Array(FLOOR_RES * FLOOR_RES * 2);
const UP = DIRS.filter((d) => d[1] > 0.05);
for (let j = 0; j < FLOOR_RES; j++) for (let i = 0; i < FLOOR_RES; i++) {
  const p: V3 = [mix(-FLOOR_HALF, FLOOR_HALF, (i + 0.5) / FLOOR_RES), 0.004, mix(-FLOOR_HALF, FLOOR_HALF, (j + 0.5) / FLOOR_RES)];
  let sky = 0, W = 0;
  for (const d of UP) { sky += transmit(p, d, 9, 0) * d[1]; W += d[1]; }
  let e = 0;
  for (let k = 0; k < lamps.length; k += 2) {
    const l = lamps[k]!, d = sub(l.p, p), L = len(d);
    e += (2 * l.i * (d[1] / L) * transmit(p, mul(d, 1 / L), L - 0.02, 0)) / (L * L);
  }
  floor.set([sky / W, e], (j * FLOOR_RES + i) * 2);
}

// ---------------------------------------------------------------- เขียนไฟล์
const parts: Record<string, Float32Array> = { shoot, branch, lamp, ornament, ornamentLamp, trunk, wire: new Float32Array(wire), floor };
const sections: Section[] = [];
let offset = 0;
for (const [name, a] of Object.entries(parts)) { sections.push({ name, offset, length: a.length }); offset += a.length; }
const header = {
  shoots: shoots.length, branches: branches.length, lamps: lamps.length, ornaments: orns.length, height: HEIGHT,
  star: tree.top, sections,
};
let json = JSON.stringify(header);
while (new TextEncoder().encode(json).length % 4) json += ' ';
const jb = new TextEncoder().encode(json);
const out = new Uint8Array(8 + jb.length + offset * 4);
new Uint32Array(out.buffer, 0, 2).set([MAGIC, jb.length]);
out.set(jb, 8);
for (const s of sections) out.set(new Uint8Array(parts[s.name]!.buffer), 8 + jb.length + s.offset * 4);
mkdirSync('public', { recursive: true });
writeFileSync('public/tree.bin', out);

const kinds = ['ใส', 'รมควัน', 'ทองเหลือง', 'แดง'].map((k, i) => `${k} ${orns.filter((o) => o.kind === i).length}`).join(', ');
console.log(`ยอด ${shoots.length} (ตัดออก ${before - shoots.length}), ดวงไฟ ${lamps.length}, ลูกแก้ว ${orns.length} (${kinds}), สายไฟ ${wire.length / 4} จุด`);
console.log(`ท้องฟ้าเฉลี่ยที่ยอดเห็น ${(visSum / shoots.length).toFixed(3)}, ไฟล์ ${(out.length / 1024).toFixed(0)} KB`);
if (shoot.some(Number.isNaN)) throw new Error('มี NaN ในข้อมูลยอด');
