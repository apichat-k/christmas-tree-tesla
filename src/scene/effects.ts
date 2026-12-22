import * as THREE from 'three';
import { SHOOT_TEXELS, type TreeData } from '../tree/format';

/** ริบบิ้น: แถบยาวที่ vertex shader ดัดรอบต้นเอง */
export function ribbonGeometry(segments: number) {
  const v: number[] = [], idx: number[] = [], A = 4;
  for (let i = 0; i <= segments; i++) for (let k = 0; k <= A; k++) v.push(i / segments, (k / A) * 2 - 1);
  for (let i = 0; i < segments; i++) for (let k = 0; k < A; k++) { const a = i * (A + 1) + k, b = a + A + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('aRib', new THREE.Float32BufferAttribute(v, 2));
  g.setIndex(idx);
  return g;
}

/** หมอนหิมะ: แผ่นนูนหนึ่งแผ่นต่อยอดกิ่งที่เห็นฟ้า */
export function pillowGeometry(tree: TreeData, rows: number, cols: number) {
  const g = new THREE.InstancedBufferGeometry(), v: number[] = [], idx: number[] = [], ids: number[] = [];
  for (let i = 0; i <= rows; i++) for (let k = 0; k <= cols; k++) v.push(i / rows, Math.sin(((k / cols) - 0.5) * Math.PI));
  for (let i = 0; i < rows; i++) for (let k = 0; k < cols; k++) { const a = i * (cols + 1) + k, b = a + cols + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  for (let i = 0; i < tree.shoots; i++) {
    const o = i * SHOOT_TEXELS * 4, s = tree.shoot, sky = Math.max(s[o + 15]!, s[o + 16]!) + s[o + 13]!;
    if (sky > 0.3) ids.push(i, 1);
  }
  g.setAttribute('aP', new THREE.Float32BufferAttribute(v, 2));
  g.setAttribute('aId', new THREE.InstancedBufferAttribute(new Float32Array(ids), 2));
  g.setIndex(idx);
  g.instanceCount = ids.length / 2;
  return g;
}

/** เกล็ดหิมะ: สี่เหลี่ยมหันหากล้อง ตำแหน่งสุ่มคงที่ใน aSeed */
export function flakeGeometry(count: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const s = new Float32Array(count * 4);
  let r = 20261224;
  for (let i = 0; i < s.length; i++) { r = (r * 16807) % 2147483647; s[i] = r / 2147483647; }
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = count;
  return g;
}

/** ริบบิ้นหลายคาบ ลำแสง และหิมะ ใช้การผสมแบบคูณ alpha ไว้แล้ว: alpha 0 คือบวกแสงล้วน */
export const LIGHT_BLEND: THREE.ShaderMaterialParameters = {
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
};
