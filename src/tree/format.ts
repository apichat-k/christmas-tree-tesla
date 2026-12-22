/**
 * รูปแบบไฟล์ tree.bin ที่ tools/bake.ts สร้างและหน้าเว็บอ่าน
 * [u32 magic][u32 ความยาว JSON][JSON เติมช่องว่างให้ลงตัว 4 ไบต์][Float32 ต่อกันตาม sections]
 */
export const MAGIC = 0x46495231;

/** จำนวน texel (vec4) ต่อหนึ่งยอดกิ่ง ลำดับต้องตรงกับ shaders/shoot.glsl */
export const SHOOT_TEXELS = 10;
export const LAMPS_PER_ORNAMENT = 10;
export const FLOOR_RES = 96;
/** พื้นที่ของแผนที่พื้น (เมตร จากกึ่งกลางถึงขอบ) */
export const FLOOR_HALF = 1.5;

export type OrnamentKind = 0 | 1 | 2 | 3;
export const KIND = { clear: 0, smoked: 1, brass: 2, red: 3 } as const;

export interface Section { name: string; offset: number; length: number }
export interface TreeHeader {
  shoots: number;
  branches: number;
  lamps: number;
  ornaments: number;
  height: number;
  star: [number, number, number];
  sections: Section[];
}

export interface TreeData extends TreeHeader {
  /** SHOOT_TEXELS × 4 ต่อยอด */
  shoot: Float32Array;
  /** x y z ความยาวกิ่ง | แกนนอน x z, ความอ่อน, เฟส */
  branch: Float32Array;
  /** x y z ความสว่าง | ทิศหลอด xyz, กิ่ง | เฟล็กซ์, อุณหภูมิสี 0–1, 0, 0 */
  lamp: Float32Array;
  /** จุดแขวน xyz, รัศมี | ชนิด, ความยาวลวด, กิ่ง, เฟล็กซ์ | การมองเห็นท้องฟ้า L1 xyz, L0 */
  ornament: Float32Array;
  /** ดวงไฟใกล้ลูกแก้วแต่ละลูก: x y z ความสว่าง */
  ornamentLamp: Float32Array;
  /** จุดบนลำต้น: x y z รัศมี */
  trunk: Float32Array;
  /** จุดบนสายไฟ: x y z, กิ่ง+เฟล็กซ์ (กิ่ง + 0.999*เฟล็กซ์) คั่นเส้นด้วย NaN */
  wire: Float32Array;
  /** FLOOR_RES² × (ท้องฟ้าที่เห็น, แสงจากดวงไฟ) */
  floor: Float32Array;
}

/** ต้นไม้เปล่าที่มีแค่ขนาด ใช้กำกับการแสดงบนภาพนิ่งระหว่างที่ยังไม่มีต้นจริง */
export const BARE: TreeData = {
  shoots: 0, branches: 0, lamps: 0, ornaments: 0, height: 1.98, star: [0, 1.98, 0], sections: [],
  shoot: new Float32Array(0), branch: new Float32Array(0), lamp: new Float32Array(0), ornament: new Float32Array(0), ornamentLamp: new Float32Array(0), trunk: new Float32Array(0), wire: new Float32Array(0), floor: new Float32Array(0),
};

export function parseTree(buf: ArrayBuffer): TreeData {
  const head = new Uint32Array(buf, 0, 2);
  if (head[0] !== MAGIC) throw new Error('tree.bin: ไฟล์ไม่ถูกต้อง');
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, head[1]!))) as TreeHeader;
  const base = 8 + head[1]!;
  const out = { ...h } as unknown as Record<string, unknown>;
  for (const s of h.sections) out[s.name] = new Float32Array(buf, base + s.offset * 4, s.length);
  return out as unknown as TreeData;
}
