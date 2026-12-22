import type { Lesson, Mode, Step } from './guide';
import { BAUBLE, WIRES } from './wires';

export type Pose = keyof typeof WIRES;
const NS = 'http://www.w3.org/2000/svg';
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

/** ลวดทองเหลืองดัดเป็นท่ามือ ส่วนที่ทำไปแล้วร้อนจนสว่าง ไล่จากข้อมือขึ้นปลายนิ้ว เหมือนไฟบนต้นที่ไล่จากโคนขึ้นยอด */
export class Wire {
  readonly svg = el('svg', { viewBox: '0 0 92 128', 'aria-hidden': 'true' });
  private hand = el('g', { class: 'hand' });
  private cold = [el('path'), el('path')]; private hot = [el('path', { pathLength: '100', class: 'hot' }), el('path', { pathLength: '100', class: 'hot' })];
  private inner = el('g', { class: 'inner' }); private bauble = el('g', { class: 'bauble' });
  private pose: Pose | undefined;

  constructor(pose?: Pose) {
    for (const d of BAUBLE) this.bauble.append(el('path', { d }));
    this.hand.append(this.bauble, ...this.cold, this.inner, ...this.hot);
    this.svg.append(this.hand);
    this.svg.classList.add('wire');
    if (pose) this.bend(pose);
    this.heat(0);
  }

  /** ดัดเป็นอีกท่า เส้นรอบมือมีจำนวนจุดเท่ากันทุกท่า CSS จึงเดินระหว่างกันได้ */
  bend(pose: Pose) {
    if (pose === this.pose) return;
    this.pose = pose;
    const w = WIRES[pose];
    for (const set of [this.cold, this.hot]) set.forEach((p, i) => { p.setAttribute('d', w.edge[i]!); p.style.setProperty('d', `path("${w.edge[i]!}")`); });
    this.inner.replaceChildren(...w.inner.map((d) => el('path', { d })));
    // เส้นด้านในโผล่มาหลังนิ้วพับเสร็จ
    this.inner.style.animation = 'none'; void this.inner.getBoundingClientRect(); this.inner.style.animation = '';
  }

  /** 0 = เย็น 1 = สว่างทั้งเส้น */
  heat(p: number) {
    for (const h of this.hot) { h.style.strokeDasharray = `${(p * 100).toFixed(1)} 200`; h.style.opacity = p > 0.004 ? '1' : '0'; }
    this.svg.classList.toggle('lit', p > 0.985);
  }

  /** ท่าทางประกอบ: เลื่อน ปัด ยกขึ้น แตะ หรือมีลูกแก้วห้อยอยู่ */
  act(name: string) { this.svg.dataset.act = name; }
}

/** ท่าของลวดและการขยับ สำหรับแต่ละบทเรียน */
export function shape(mode: Mode, lesson: Lesson, step: Step): [Pose, string] {
  if (step === 'fist') return ['fist', ''];
  if (step === 'open' || step === 'raise' || step === 'allow') return ['open', ''];
  if (mode === 'hand') return ({ turn: ['open', 'slide'], wind: ['open', 'swipe'], zoom: ['pinch', 'lift'], ball: ['pinch', 'hang'], snow: ['two', ''] } as Record<string, [Pose, string]>)[lesson]!;
  if (mode === 'touch') return ({ light: ['tap', 'press'], turn: ['tap', 'slide'], wind: ['tap', 'swipe'], zoom: ['spread', 'spread'], ball: ['tap', 'press'], snow: ['two', 'press'] } as Record<string, [Pose, string]>)[lesson]!;
  return ({ light: ['mouse', 'press'], turn: ['mouse', 'slide'], wind: ['mouse', 'swipe'], zoom: ['mouse', 'wheel'], ball: ['mouse', 'press'], snow: ['key', 'press'] } as Record<string, [Pose, string]>)[lesson]!;
}
