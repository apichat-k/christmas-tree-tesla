import * as THREE from 'three';
import { SHOOT_TEXELS, type TreeData } from '../tree/format';
import type { Quality } from './quality';

const MAX = 128;
/** จำนวนใบต่อยอดที่มีให้เลือก ลำดับใบเป็น low-discrepancy จึงตัดท้ายได้โดยใบยังกระจายสม่ำเสมอ */
const COUNTS = [12, 18, 26, 38, 54, 76, 104, MAX];

function template(tris: 2 | 3 | 5) {
  const rows = tris === 5 ? [0, 0.48, 0.85, 1] : tris === 3 ? [0, 0.66, 1] : [0, 0.45, 1];
  const n: number[] = [], v: number[] = [], idx: number[] = [];
  const vdc = (i: number) => { let r = 0, f = 0.5; for (let k = i; k; k >>= 1, f /= 2) if (k & 1) r += f; return r; };
  for (let i = 0; i < MAX; i++) {
    const s = 0.02 + 0.97 * vdc(i + 1);
    const u = ((i * 0.61803398875 + 0.13) % 1) * 2 - 1;
    const phi = Math.sign(u) * Math.pow(Math.abs(u), 0.82) * 2.2;
    const L = 0.86 + 0.26 * ((i * 0.7548776662) % 1);
    const first = n.length / 4;
    const push = (t: number, side: number) => { n.push(s, phi, L, (i + 0.5) / MAX); v.push(t, side); };
    let prev: number[] = [];
    for (const t of rows) {
      const pointed = t === 1 || (tris === 2 && t === 0);
      const at = n.length / 4;
      if (pointed) push(t, 0); else { push(t, -1); push(t, 1); }
      const cur = pointed ? [at] : [at, at + 1];
      if (prev.length === 1) idx.push(prev[0]!, cur[1]!, cur[0]!);
      else if (prev.length === 2 && cur.length === 2) idx.push(prev[0]!, prev[1]!, cur[1]!, prev[0]!, cur[1]!, cur[0]!);
      else if (prev.length === 2) idx.push(prev[0]!, prev[1]!, cur[0]!);
      prev = cur;
    }
    void first;
  }
  return {
    aN: new THREE.BufferAttribute(new Float32Array(n), 4),
    aV: new THREE.BufferAttribute(new Float32Array(v), 2),
    index: new THREE.BufferAttribute(new Uint16Array(idx), 1),
    perNeedle: tris * 3,
  };
}

function geometry(tp: ReturnType<typeof template>, count: number, capacity: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('aN', tp.aN);
  g.setAttribute('aV', tp.aV);
  g.setIndex(tp.index);
  g.setDrawRange(0, count * tp.perNeedle);
  const ids = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  ids.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aId', ids);
  g.instanceCount = 0;
  return { g, ids };
}

export function shootTexture(tree: TreeData) {
  const texels = tree.shoots * SHOOT_TEXELS, h = Math.ceil(texels / 1024);
  const data = new Float32Array(1024 * h * 4);
  data.set(tree.shoot);
  const t = new THREE.DataTexture(data, 1024, h, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}

/** กลุ่มยอดกิ่งที่เลือกจำนวนใบต่อยอดตามระยะและคุณภาพ วาดด้วยไม่กี่ draw call */
export class NeedleField {
  readonly group = new THREE.Group();
  private buckets: { g: THREE.InstancedBufferGeometry; ids: THREE.InstancedBufferAttribute; n: number }[] = [];
  private mid: Float32Array;
  private bins = new Int32Array(65);
  private order: Int32Array;
  private depth: Uint8Array;
  private frustum = new THREE.Frustum();
  private sphere = new THREE.Sphere(new THREE.Vector3(), 0.06);
  needlesDrawn = 0;
  trianglesDrawn = 0;

  constructor(private tree: TreeData, private tris: 2 | 3 | 5, material: THREE.Material, capacity = tree.shoots) {
    const tp = template(tris);
    for (const c of COUNTS) {
      const { g, ids } = geometry(tp, c, capacity);
      const m = new THREE.Mesh(g, material);
      m.frustumCulled = false;
      this.group.add(m);
      this.buckets.push({ g, ids, n: 0 });
    }
    this.mid = new Float32Array(tree.shoots * 4);
    for (let i = 0; i < tree.shoots; i++) {
      const o = i * SHOOT_TEXELS * 4, s = tree.shoot;
      const L = s[o + 3]!;
      for (let k = 0; k < 3; k++) this.mid[i * 4 + k] = s[o + k]! + s[o + 4 + k]! * L * 0.5;
      this.mid[i * 4 + 3] = L;
    }
    this.order = new Int32Array(tree.shoots);
    this.depth = new Uint8Array(tree.shoots);
  }

  private put(i: number, want: number, width: number) {
    let b = 0;
    while (b < COUNTS.length - 1 && COUNTS[b]! < want * 0.86) b++;
    const k = this.buckets[b]!;
    const w = width * Math.min(1.5, Math.max(0.85, Math.sqrt(want / COUNTS[b]!)));
    k.ids.array[k.n * 2] = i;
    k.ids.array[k.n * 2 + 1] = w;
    k.n++;
    this.needlesDrawn += COUNTS[b]!;
  }
  private begin() { for (const b of this.buckets) b.n = 0; this.needlesDrawn = 0; }
  private end() {
    for (const b of this.buckets) {
      b.g.instanceCount = b.n;
      b.ids.clearUpdateRanges();
      b.ids.addUpdateRange(0, b.n * 2);
      b.ids.needsUpdate = true;
    }
    this.trianglesDrawn = this.needlesDrawn * this.tris;
  }

  /** ทุกยอด จำนวนใบคงที่ต่อความยาว ใช้กับเงาและเงาสะท้อน */
  fillAll(perMetre: number, width: number, within?: { c: THREE.Vector3; r: number }) {
    this.begin();
    for (let i = 0; i < this.tree.shoots; i++) {
      if (within) {
        const o = i * 4, dx = this.mid[o]! - within.c.x, dy = this.mid[o + 1]! - within.c.y, dz = this.mid[o + 2]! - within.c.z;
        if (dx * dx + dy * dy + dz * dz > within.r * within.r) continue;
      }
      this.put(i, this.mid[i * 4 + 3]! * perMetre, width);
    }
    this.end();
  }

  /** ตัดยอดนอกจอ เรียงหน้าไปหลัง และเพิ่มใบเมื่อเข้าใกล้ (ทุกค่าเป็นพิกัดต้นไม้) */
  fillView(viewProj: THREE.Matrix4, cam: THREE.Vector3, pixel: number, q: Quality) {
    this.frustum.setFromProjectionMatrix(viewProj);
    this.bins.fill(0);
    let vis = 0;
    const near = Math.max(0, cam.length() - 1.6), span = 3.2;
    for (let i = 0; i < this.tree.shoots; i++) {
      const o = i * 4;
      this.sphere.center.set(this.mid[o]!, this.mid[o + 1]!, this.mid[o + 2]!);
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      const d = this.sphere.center.distanceTo(cam);
      const b = Math.max(0, Math.min(63, Math.floor(((d - near) / span) * 64)));
      this.depth[i] = b;
      this.bins[b + 1]!++;
      this.order[vis++] = i;
    }
    for (let b = 0; b < 64; b++) this.bins[b + 1]! += this.bins[b]!;
    const sorted = new Int32Array(vis);
    for (let k = 0; k < vis; k++) { const i = this.order[k]!; sorted[this.bins[this.depth[i]!]!++] = i; }
    this.begin();
    for (let k = 0; k < vis; k++) {
      const i = sorted[k]!, o = i * 4;
      const d = Math.hypot(this.mid[o]! - cam.x, this.mid[o + 1]! - cam.y, this.mid[o + 2]! - cam.z);
      const px = 0.0022 / (pixel * d);
      const detail = Math.min(1.7, Math.max(0.62, Math.pow(px, 0.4)));
      this.put(i, this.mid[o + 3]! * q.needles * detail, q.width);
    }
    this.end();
  }

  dispose() { for (const b of this.buckets) b.g.dispose(); }
}

/** เนื้อไม้ของทุกยอด: ท่อเรียวห้าเหลี่ยม */
export function twigGeometry(tree: TreeData, sides: number, rows: number) {
  const g = new THREE.InstancedBufferGeometry();
  const v: number[] = [], idx: number[] = [];
  for (let r = 0; r <= rows; r++) for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2;
    v.push(Math.cos(a), Math.sin(a), r / rows);
  }
  for (let r = 0; r < rows; r++) for (let s = 0; s < sides; s++) {
    const a = r * sides + s, b = r * sides + ((s + 1) % sides);
    idx.push(a, b, a + sides, b, b + sides, a + sides);
  }
  g.setAttribute('aRing', new THREE.BufferAttribute(new Float32Array(v), 3));
  g.setIndex(idx);
  const ids = new Float32Array(tree.shoots * 2);
  for (let i = 0; i < tree.shoots; i++) ids[i * 2] = i;
  g.setAttribute('aId', new THREE.InstancedBufferAttribute(ids, 2));
  g.instanceCount = tree.shoots;
  return g;
}
