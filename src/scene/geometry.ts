import * as THREE from 'three';
import type { TreeData } from '../tree/format';

/** รวม position, normal, aMetal (ทิศตั้งฉากรอยปัด + พิกัดข้ามรอยปัด) */
class Soup {
  p: number[] = []; n: number[] = []; m: number[] = []; i: number[] = [];
  vert(p: THREE.Vector3, n: THREE.Vector3, m: THREE.Vector3, line: number) {
    this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.m.push(m.x, m.y, m.z, line);
    return this.p.length / 3 - 1;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aMetal', new THREE.Float32BufferAttribute(this.m, 4));
    g.setIndex(this.i);
    return g;
  }
}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** กลึงรอบแกน Y จุดที่มุมหักให้ใส่ซ้ำเพื่อได้ขอบคม; ripple = จีบรอบฝาครอบ */
function lathe(s: Soup, pts: [number, number][], seg: number, ripple = 0, waves = 0) {
  let line = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const [r0, y0] = pts[k]!, [r1, y1] = pts[k + 1]!;
    const L = Math.hypot(r1 - r0, y1 - y0);
    if (L < 1e-6) continue;
    const base = s.p.length / 3;
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2, c = Math.cos(a), z = Math.sin(a);
      const n = V(((y1 - y0) / L) * c, -(r1 - r0) / L, ((y1 - y0) / L) * z);
      const m = V(((r1 - r0) / L) * c, (y1 - y0) / L, ((r1 - r0) / L) * z);
      const w = 1 + ripple * Math.cos(a * waves);
      if (ripple) n.add(V(-z, 0, c).multiplyScalar(ripple * waves * Math.sin(a * waves))).normalize();
      s.vert(V(r0 * w * c, y0, r0 * w * z), n, m, line);
      s.vert(V(r1 * w * c, y1, r1 * w * z), n, m, line + L);
    }
    for (let j = 0; j < seg; j++) { const a = base + j * 2; s.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    line += L;
  }
}

function tube(s: Soup, path: THREE.Vector3[], r: number | ((t: number) => number), sides: number, extra?: (i: number) => void) {
  const nrm = V(0.123, 0.456, 0.789);
  const base = s.p.length / 3;
  let line = 0;
  path.forEach((p, i) => {
    const t = V().subVectors(path[Math.min(i + 1, path.length - 1)]!, path[Math.max(i - 1, 0)]!).normalize();
    nrm.addScaledVector(t, -nrm.dot(t)).normalize();
    const b = V().crossVectors(t, nrm), rad = typeof r === 'number' ? r : r(i / (path.length - 1));
    if (i) line += p.distanceTo(path[i - 1]!);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const n = V().addScaledVector(nrm, Math.cos(a)).addScaledVector(b, Math.sin(a));
      s.vert(V().copy(p).addScaledVector(n, rad), n, t, line);
      extra?.(i);
    }
  });
  for (let i = 0; i < path.length - 1; i++) for (let k = 0; k < sides; k++) {
    const a = base + i * sides + k, b2 = base + i * sides + ((k + 1) % sides);
    s.i.push(a, b2, a + sides, b2, b2 + sides, a + sides);
  }
}

/** ฐาน: แท่นกลึงเตี้ย ขอบลบมุม มีร่องรับลำต้น */
export function standGeometry() {
  const s = new Soup();
  // ผนังลาดเอนขึ้นราว 19 องศา เพื่อให้รับ softbox เป็นแถบแสงตั้ง
  lathe(s, [[0.163, 0], [0.167, 0.004], [0.1415, 0.0785], [0.1375, 0.0815], [0.060, 0.0815], [0.0575, 0.079], [0.0575, 0.070], [0.0, 0.070]], 128);
  return s.build();
}
/** ปลอกทองเหลืองรัดโคนลำต้น */
export function collarGeometry() {
  const s = new Soup();
  lathe(s, [[0.0455, 0.070], [0.0455, 0.1005], [0.0440, 0.1020], [0.0405, 0.1020], [0.0390, 0.1005], [0.0390, 0.078]], 72);
  return s.build();
}

/** ฝาครอบลูกแก้ว หน่วยเป็นรัศมีลูก */
/** lean = จำนวนเหลี่ยมพอสำหรับลูกที่แขวนอยู่บนต้น ลูกที่หยิบมาดูใกล้ใช้แบบละเอียดเสมอ */
export function capGeometry(lean = false) {
  const s = new Soup();
  lathe(s, [[0.205, 0.955], [0.215, 0.975], [0.212, 1.085], [0.185, 1.112], [0.05, 1.118], [0.0, 1.118]], lean ? 14 : 48, lean ? 0 : 0.035, 14);
  const ring: THREE.Vector3[] = [];
  const N = lean ? 9 : 20;
  for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (i / N) * Math.PI * 2; ring.push(V(Math.cos(a) * 0.062, 1.165 + Math.sin(a) * 0.062, 0)); }
  tube(s, ring, 0.014, lean ? 3 : 6);
  return s.build();
}

/** ลวดแขวน: y 0–1 คือช่วงตรง (ยืดตามความยาวลวด) เกิน 1 คือห่วงคล้องกิ่ง หน่วยเมตร */
export function hookGeometry(lean = false) {
  const s = new Soup(), path: THREE.Vector3[] = [], A = lean ? 1 : 5, B = lean ? 6 : 10;
  for (let i = 0; i <= A; i++) { const t = i / A; path.push(V(0.0011 * Math.sin(t * 5), t, 0.0008 * Math.sin(t * 7))); }
  for (let i = 1; i <= B; i++) { const a = -Math.PI * 0.45 + (i / B) * Math.PI * 1.65; path.push(V(0.0042 - 0.0042 * Math.cos(a + Math.PI * 0.45), 1 + 0.0042 * (Math.sin(a) + 1), 0)); }
  tube(s, path, 0.00048, lean ? 3 : 5);
  return s.build();
}

/**
 * ดาวยอด: ซี่ทองเหลืองทรงลิ่มสี่หน้าแตกออกจากแกนแก้วฝ้า ยาวไม่เท่ากัน แกนตั้งเด่นที่สุด
 * มองจากมุมไหนก็ครบทรงเพราะเป็นสามมิติจริง
 */
export function starGeometry() {
  const s = new Soup();
  const ray = (dir: THREE.Vector3, L: number, w: number, start = 0.0165) => {
    const d = dir.clone().normalize();
    const a = Math.abs(d.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0);
    const u = a.addScaledVector(d, -a.dot(d)).normalize(), v = V().crossVectors(d, u);
    const p0 = d.clone().multiplyScalar(start), p2 = d.clone().multiplyScalar(L), mid = start + (L - start) * 0.2;
    const ring = [u, v, u.clone().negate(), v.clone().negate()].map((e, i) => d.clone().multiplyScalar(mid).addScaledVector(e, i % 2 ? w * 0.72 : w));
    for (let k = 0; k < 4; k++) {
      const A = ring[k]!, B = ring[(k + 1) % 4]!;
      for (const tip of [p2, p0]) {
        const n = V().crossVectors(V().subVectors(B, A), V().subVectors(tip, A)).normalize();
        if (n.dot(V().addVectors(A, B).multiplyScalar(0.5).addScaledVector(d, -mid)) < 0) n.negate();
        // ปัดลายตามยาวซี่ แสงจึงยืดขวาง
        const m = V().crossVectors(n, d).normalize();
        // หน้าโค้งนูนเล็กน้อย แสงจึงไล่เฉดบนหน้าตัดแทนที่จะแบนสีเดียว
        const mid2 = A.clone().add(B).multiplyScalar(0.5);
        const id = [A, B, tip].map((q) => {
          const k = V().subVectors(q, mid2).dot(m) / w;
          return s.vert(q, n.clone().addScaledVector(m, k * 0.42).addScaledVector(d, q === tip ? 0.16 : -0.10).normalize(), m, q.dot(m));
        });
        // เรียงจุดให้หน้าสามเหลี่ยมหันออกตรงกับ normal
        const face = V().crossVectors(V().subVectors(B, A), V().subVectors(tip, A));
        if (face.dot(n) > 0) s.i.push(id[0]!, id[1]!, id[2]!); else s.i.push(id[0]!, id[2]!, id[1]!);
      }
    }
  };
  ray(V(0, 1, 0), 0.215, 0.0158);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    ray(V(Math.cos(a), 0, Math.sin(a)), 0.142, 0.0127);
    const b = a + Math.PI / 4;
    ray(V(Math.cos(b), 0.92, Math.sin(b)), 0.106, 0.0100);
    ray(V(Math.cos(b), -0.92, Math.sin(b)), 0.092, 0.0100);
    ray(V(Math.cos(b), 0, Math.sin(b)), 0.074, 0.0074);
    ray(V(Math.cos(a), 1.9, Math.sin(a)), 0.080, 0.0071);
    ray(V(Math.cos(a), -1.9, Math.sin(a)), 0.070, 0.0071);
  }
  // ก้านและปลอกเสียบยอด
  lathe(s, [[0.0052, -0.112], [0.0062, -0.110], [0.0062, -0.072], [0.0046, -0.066], [0.0026, -0.062], [0.0026, -0.010]], 24);
  return s.build();
}

/** หลอดไฟจิ๋วทรงแคปซูลกับขั้ว แกน +Y คือปลายหลอด หน่วยเมตร */
export function lampGeometry() {
  const p: number[] = [], n: number[] = [], part: number[] = [], idx: number[] = [];
  const rings: [number, number, number, number][] = [ // r, y, ny, part
    [0.0021, 0.0, -0.1, 0], [0.0026, 0.0035, 0, 0], [0.0024, 0.0082, 0.25, 0], [0.0016, 0.0112, 0.7, 0], [0.0, 0.0126, 1, 0],
    [0.0021, -0.0068, 0, 1], [0.0025, -0.0062, 0, 1], [0.0025, 0.0002, 0, 1],
  ];
  const S = 10;
  rings.forEach(([r, y, ny, pt]) => {
    for (let k = 0; k < S; k++) {
      const a = (k / S) * Math.PI * 2, c = Math.cos(a), z = Math.sin(a), h = Math.sqrt(1 - ny * ny);
      p.push(r * c, y, r * z); n.push(h * c, ny, h * z); part.push(pt);
    }
  });
  for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 4], [5, 6], [6, 7]] as const)
    for (let k = 0; k < S; k++) { const k2 = (k + 1) % S; idx.push(a * S + k, b * S + k, a * S + k2, a * S + k2, b * S + k, b * S + k2); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  return g;
}

/** แสงจากดวงไฟที่ตกบนจุดหนึ่ง ใช้กับชิ้นเล็กที่ไม่คุ้มคิดราย pixel */
function lampAt(tree: TreeData, x: number, y: number, z: number, nx: number, ny: number, nz: number) {
  let e = 0;
  for (let i = 0; i < tree.lamps; i++) {
    const o = i * 12, dx = tree.lamp[o]! - x, dy = tree.lamp[o + 1]! - y, dz = tree.lamp[o + 2]! - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > 0.12) continue;
    const c = (dx * nx + dy * ny + dz * nz) / Math.sqrt(d2 + 1e-8);
    e += (tree.lamp[o + 3]! * Math.max(c * 0.7 + 0.3, 0) * Math.exp(-Math.sqrt(d2) * 16)) / (d2 + 0.0005);
  }
  return e;
}

function withBase(s: Soup, tree: TreeData, br: number[]) {
  const g = s.build(), base = new Float32Array((s.p.length / 3) * 4);
  for (let i = 0; i < s.p.length / 3; i++) {
    base[i * 4] = br[i * 2]!; base[i * 4 + 1] = br[i * 2 + 1]!;
    base[i * 4 + 2] = lampAt(tree, s.p[i * 3]!, s.p[i * 3 + 1]!, s.p[i * 3 + 2]!, s.n[i * 3]!, s.n[i * 3 + 1]!, s.n[i * 3 + 2]!);
  }
  g.deleteAttribute('aMetal');
  g.setAttribute('aBase', new THREE.BufferAttribute(base, 4));
  return g;
}

export function trunkGeometry(tree: TreeData) {
  const s = new Soup(), n = tree.trunk.length / 4, br: number[] = [];
  const path = Array.from({ length: n }, (_, i) => V(tree.trunk[i * 4]!, tree.trunk[i * 4 + 1]!, tree.trunk[i * 4 + 2]!));
  tube(s, path, (t) => tree.trunk[Math.round(t * (n - 1)) * 4 + 3]!, 14, () => br.push(0, 0));
  return withBase(s, tree, br);
}

export function wireGeometry(tree: TreeData) {
  const s = new Soup(), br: number[] = [];
  let path: THREE.Vector3[] = [], tag: [number, number][] = [];
  for (let i = 0; i < tree.wire.length / 4; i++) {
    const x = tree.wire[i * 4]!;
    if (Number.isNaN(x)) {
      if (path.length > 1) { const tg = tag; tube(s, path, 0.00085, 4, (k) => br.push(...tg[k]!)); }
      path = []; tag = [];
      continue;
    }
    const w = tree.wire[i * 4 + 3]!, b = Math.floor(w);
    path.push(V(x, tree.wire[i * 4 + 1]!, tree.wire[i * 4 + 2]!));
    tag.push([b, (w - b) / 0.999]);
  }
  return withBase(s, tree, br);
}
