/** ค่าทั้งหมดที่กำหนดหน้าตา รวมไว้ที่เดียวเพื่อปรับง่าย หน่วยเป็นเมตร */
export interface RectLight { at: [number, number, number]; aim: [number, number, number]; w: number; h: number; power: number; color: [number, number, number] }

export const LOOK = {
  exposure: 1.3,
  bloom: 0.085,
  grain: 0.011,
  /** ความแรงของระยะชัดตื้นตอนซูมใกล้ */
  aperture: 0.028,
  /** ลำดับตายตัว: key, rim ขวา, rim ซ้าย, ไฟมือ (ปิดไว้จนเฟส 3) */
  lights: [
    { at: [-2.95, 2.6, 2.0], aim: [0, 1.0, 0], w: 1.5, h: 2.1, power: 25.5, color: [1.0, 0.965, 0.92] },
    { at: [2.55, 1.7, -2.1], aim: [0, 1.0, 0], w: 0.42, h: 2.5, power: 150, color: [0.93, 0.965, 1.0] },
    { at: [-2.2, 1.9, -2.5], aim: [0, 1.0, 0], w: 0.3, h: 2.3, power: 128, color: [0.96, 0.98, 1.0] },
    { at: [0, 1.2, 2.5], aim: [0, 1.0, 0], w: 0.5, h: 0.5, power: 0, color: [1, 0.97, 0.93] },
  ] satisfies RectLight[],
  ambientTop: [0.116, 0.113, 0.109],
  ambientLow: [0.0155, 0.014, 0.0125],
  lampPower: 0.018,
  lampFloor: 0.55,
  bead: 5.5,
  starGlow: 0.9,
  /** แสงที่ดาวทอดลงบนกิ่งเมื่อลำแสงเต็มที่ */
  starLight: 8,
} as const;

export interface Shot {
  target: [number, number, number]; yaw: number; pitch: number; distance: number; fov: number; spin: number;
  /** จัดเฟรมเทียบกับลูกแก้วหมายเลขนี้ แทนพิกัดโลก */
  ornament?: number;
  focus?: number;
  /** หมุนช้า ๆ เรเดียนต่อวินาที */
  turn: number;
}
export const SHOTS = {
  full: { target: [0, 1.0, 0], yaw: 0, pitch: 0.055, distance: 6.35, fov: 26, spin: 0.35, turn: 0.055 },
  near: { target: [-0.1, 0.03, 0], yaw: 0.62, pitch: 0.04, distance: 0.72, fov: 28, spin: 0.35, ornament: 16, focus: 0.7, turn: 0 },
  star: { target: [0, 2.06, 0], yaw: 0.1, pitch: 0, distance: 1.3, fov: 26, spin: 0.35, turn: 0.055 },
  base: { target: [0, 0.2, 0], yaw: 0, pitch: 0.12, distance: 2.6, fov: 26, spin: 0.35, turn: 0.055 },
} satisfies Record<string, Shot>;
