import type { Lesson, Mode, Step } from './guide';

/** สองบรรทัดเสมอ: ทำอะไร แล้วเกิดอะไร */
type Say = readonly [string, string];
export interface Words {
  lang: 'th' | 'en'; title: string; canvas: string;
  invite: Say; go: string; touch: string; mouse: string; why: string;
  allow: Say; raise: Say; light: Say;
  off: string; on: string; helpHand: string; help: string; skip: string; music: string; effects: string;
  key: (k: string) => string;
  /** ฉากสามมิติ: กำลังโหลด (ร้อยละ), โหลดพลาด, แสดงไม่ได้ */
  fetching: (p: number) => string; retry: string; photo: string;
  loading: string; blocked: string; none: string; failed: string;
  does: Record<Mode, Record<Exclude<Lesson, 'hello' | 'light'>, Say>>;
  press: Record<'touch' | 'mouse', Say>; toggle: Record<'touch' | 'mouse', Say>;
}

const th: Words = {
  lang: 'th', title: 'ต้นคริสต์มาส', canvas: 'ต้นเฟอร์ประดับไฟและลูกแก้วในสตูดิโอมืด',
  invite: ['ยกมือขึ้น', 'แล้วจุดไฟให้ต้นนี้'], go: 'ใช้มือ', touch: 'แตะจอแทน', mouse: 'ใช้เมาส์แทน', why: 'กล้องดูแค่ท่ามือ ภาพไม่ออกจากเครื่องนี้',
  allow: ['กดอนุญาต', 'ให้ใช้กล้อง'], raise: ['แบมือ', 'หันเข้ากล้อง'], light: ['กำมือ', 'แล้วแบ'],
  off: 'ปิดกล้อง', on: 'ใช้มือ', helpHand: 'ดูท่ามือ', help: 'ดูวิธีเล่น', skip: 'ข้าม', music: 'เพลง', effects: 'เอฟเฟกต์',
  key: (k) => `หรือกด ${k}`,
  fetching: (p) => `กำลังโหลดภาพสามมิติ ${p}%`, retry: 'เน็ตมีปัญหา กำลังลองโหลดใหม่', photo: 'แสดงภาพสามมิติไม่ได้ จึงใช้ภาพถ่ายแทน',
  loading: 'กำลังเตรียมกล้อง', blocked: 'ไม่ได้เปิดกล้อง ทุกอย่างเล่นได้โดยไม่ใช้กล้อง', none: 'ไม่พบกล้อง ทุกอย่างเล่นได้โดยไม่ใช้กล้อง', failed: 'ตัวจับมือไม่พร้อม ทุกอย่างเล่นได้โดยไม่ใช้กล้อง',
  press: { touch: ['แตะค้างที่ต้น', 'แล้วไฟจะติด'], mouse: ['กดค้างที่ต้น', 'แล้วไฟจะติด'] },
  toggle: { touch: ['แตะค้างที่ต้น', 'ดับหรือจุดไฟ'], mouse: ['กดค้างที่ต้น', 'ดับหรือจุดไฟ'] },
  does: {
    hand: { turn: ['เลื่อนมือช้า ๆ', 'ต้นจะหมุนตาม'], wind: ['ปัดมือเร็ว ๆ', 'เรียกลม'], zoom: ['จีบนิ้วแล้วยกขึ้น', 'กดลงถอยออก'], ball: ['จีบนิ้วค้างนิ่ง ๆ', 'หยิบลูกแก้ว'], snow: ['ชูสองนิ้วค้างไว้', 'ให้หิมะตก'] },
    touch: { turn: ['ลากช้า ๆ', 'ต้นจะหมุนตาม'], wind: ['ปัดเร็ว ๆ', 'เรียกลม'], zoom: ['ถ่างสองนิ้ว', 'เข้าไปใกล้'], ball: ['แตะลูกแก้ว', 'หยิบมาดู'], snow: ['แตะค้างสองนิ้ว', 'ให้หิมะตก'] },
    mouse: { turn: ['ลากช้า ๆ', 'ต้นจะหมุนตาม'], wind: ['ลากแล้วสะบัด', 'เรียกลม'], zoom: ['หมุนล้อเมาส์', 'เข้าไปใกล้'], ball: ['คลิกลูกแก้ว', 'หยิบมาดู'], snow: ['กด S', 'ให้หิมะตก'] },
  },
};

const en: Words = {
  lang: 'en', title: 'Christmas tree', canvas: 'A fir tree with lights and glass ornaments in a dark studio',
  invite: ['Raise your hand', 'and light this tree'], go: 'Use my hand', touch: 'Touch instead', mouse: 'Use the mouse', why: 'The camera only reads your hand. No images leave this device.',
  allow: ['Allow', 'the camera'], raise: ['Open your hand', 'to the camera'], light: ['Make a fist', 'then open it'],
  off: 'Camera off', on: 'Use my hand', helpHand: 'Show gestures', help: 'Show me how', skip: 'Skip', music: 'Music', effects: 'Effects',
  key: (k) => `or press ${k}`,
  fetching: (p) => `Loading the 3D tree ${p}%`, retry: 'Connection trouble. Trying again.', photo: 'This device can’t show the 3D tree, so here is a photo.',
  loading: 'Getting the camera ready', blocked: 'The camera is off. Everything works without it.', none: 'No camera found. Everything works without one.', failed: 'Hand tracking isn’t available. Everything works without it.',
  press: { touch: ['Hold the tree', 'to light it'], mouse: ['Hold the tree', 'to light it'] },
  toggle: { touch: ['Hold the tree', 'lights on or off'], mouse: ['Hold the tree', 'lights on or off'] },
  does: {
    hand: { turn: ['Move your hand', 'to turn the tree'], wind: ['Swipe fast', 'for wind'], zoom: ['Pinch, lift to zoom in,', 'lower to zoom out'], ball: ['Pinch and hold still', 'to pick an ornament'], snow: ['Hold up two fingers', 'for snow'] },
    touch: { turn: ['Drag slowly', 'to turn the tree'], wind: ['Flick', 'for wind'], zoom: ['Spread two fingers', 'to come closer'], ball: ['Tap an ornament', 'to pick it up'], snow: ['Hold two fingers', 'for snow'] },
    mouse: { turn: ['Drag slowly', 'to turn the tree'], wind: ['Drag and flick', 'for wind'], zoom: ['Scroll', 'to come closer'], ball: ['Click an ornament', 'to pick it up'], snow: ['Press S', 'for snow'] },
  },
};

/** ไทยเมื่อเบราว์เซอร์มีภาษาไทยอยู่ในรายการ นอกนั้นอังกฤษ  ?lang=th|en ใช้ตรวจงาน */
export function words(): Words {
  const ask = new URLSearchParams(location.search).get('lang');
  if (ask === 'th' || ask === 'en') return ask === 'th' ? th : en;
  const all = navigator.languages?.length ? navigator.languages : [navigator.language ?? 'th'];
  return all.some((l) => l.toLowerCase().startsWith('th')) ? th : en;
}

export function say(w: Words, mode: Mode, lesson: Lesson, step: Step): Say {
  if (step === 'allow') return w.allow;
  if (step === 'raise') return w.raise;
  if (step === 'fist' || step === 'open') return w.light;
  const by = mode === 'mouse' ? 'mouse' : 'touch';
  if (step === 'hold') return w.press[by];
  if (step === 'toggle') return w.toggle[by];
  return w.does[mode][lesson as 'turn'];
}

/** ข้อความทั้งหมดที่อาจขึ้นในโหมดนี้ ใช้วัดว่าต้องเปิดที่กว้างแค่ไหน */
export const lines = (w: Words, mode: Mode): string[] => [...(mode === 'hand' ? [w.allow, w.raise, w.light] : [w.press[mode]]), ...Object.values(w.does[mode])].flat();

/** ปุ่มลัดของแต่ละท่า บอกเฉพาะคนที่ใช้เมาส์ */
export const KEY: Partial<Record<Lesson, string>> = { light: 'Space', turn: '← →', wind: 'W', zoom: '↑ ↓', ball: 'G' };
