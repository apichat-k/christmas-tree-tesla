/** จังหวะและแรงของทุกเอฟเฟกต์ รวมไว้ที่เดียว หน่วยเป็นเมตร วินาที เรเดียน */
export const TUNE = {
  view: { fov: 26, y: 1.0, distance: 6.35, pitch: 0.055, nearGap: 0.42, nearPitch: 0.045, low: 0.3, high: 2.1, omega: 6.5 },
  turn: {
    idle: 0.055,
    /** เวลาที่แรงเฉื่อยค่อย ๆ หมด */
    coast: 1.15, max: 3.2, afterFlick: 0.35, follow: 26, push: 0.75,
  },
  wind: { front: 2.6, rise: 0.11, decay: 0.55, bend: 0.12, air: 12 },
  lamps: { up: 1.2, down: 1.75, soft: 0.13, top: 2.5, bottom: 0.1, ease: 5 },
  star: { omega: 5.2, zeta: 0.5, finale: 13, beamHold: 4.4, beamOmega: 2.6 },
  hand: { omega: 13, fadeIn: 9, fadeOut: 3.2, power: 165, size: 0.46,
    /** ไฟเดินบนโดมรอบต้น ห่างแกนเท่านี้ (เมตร) */
    dome: 1.3 },
  /** ลูกแก้วที่มือหรือเมาส์ชี้อยู่ */
  aim: { glow: 0.42, ease: 7 },
  hold: { omega: 4.6, screen: 0.17, zoom: 0.36 },
  heart: { hold: 4.2, stagger: 0.035, omega: 3.9, y: 1.14, z: 0.98, size: 0.52 },
  ribbon: { head: 2.7, tailAfter: 1.7, tail: 2.9 },
  /** ฉากเปิดในความมืด: ความเร็วที่ไฟสตูดิโอขึ้น ที่ต้นเลื่อนกลับกลาง และแสงจากปุ่ม (อยู่หลังแนวต้นจึงเป็นแสงขอบ ยกพ้นพื้น กำลังตอนปกติและตอนชี้) */
  open: { studio: 1.7, shift: 2.7, lantern: 4.5, z: -0.75, lift: 0.3, idle: 105, hover: 270 },
  snow: { fall: 14, build: 17, rest: 7, melt: 24 },
} as const;
