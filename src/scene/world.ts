import type { Show } from '../show/show';
import { parseTree, type TreeData } from '../tree/format';
import { download, persist } from './load';
import { Governor, pickTier, QUALITY, type Tier, tooSlow } from './quality';
import type { Stage } from './stage';

/** loading = กำลังโหลดหรือสร้าง  retry = โหลดพลาด กำลังลองใหม่เอง  ready = แสดงอยู่  lost = GPU หลุดชั่วคราว  none = เครื่องนี้แสดงสามมิติไม่ได้ ใช้ภาพถ่ายไปตลอด */
export type WorldState = 'loading' | 'retry' | 'ready' | 'lost' | 'none';

declare const __TREE_BYTES__: number;

/** GPU หลุดเกินนี้ภายในช่วงเวลา (ms) ถือว่าเครื่องรับไม่ไหว ลดระดับก่อน แล้วจึงเลิก */
const LOSS = { window: 120000, drop: 2, quit: 4 };

const memory = {
  get tier(): Tier | undefined { try { const t = localStorage.getItem('tree.tier'); return t && t in QUALITY ? (t as Tier) : undefined; } catch { return undefined; } },
  set tier(t: Tier | undefined) { try { if (t) localStorage.setItem('tree.tier', t); } catch { /* โหมดส่วนตัว: วัดใหม่คราวหน้า */ } },
};

/** ลองขอ context จริง แล้วคืนทันที เพราะเบราว์เซอร์จำกัดจำนวน */
function webgl2() {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!gl;
}

interface Options { locked?: Tier | undefined; still: boolean; /** ภาพถ่ายล้วน ใช้ตรวจงาน */ photo: boolean; /** จัดมุมกล้องก่อนวาดครั้งแรก */ setup?: (s: Stage) => void }

/**
 * วงจรชีวิตของฉากสามมิติ: โหลดทีหลังภาพถ่าย สร้างเงียบ ๆ วัดความเร็วจริงแล้วเลือกระดับ และถอยให้ภาพถ่ายเมื่อมีปัญหา
 * ส่วนอื่นของหน้าไม่ต้องรอ และไม่ต้องรู้ว่าตอนนี้ฉากอยู่หรือไม่
 */
export class World {
  state: WorldState = 'loading';
  /** ส่วนของไฟล์ต้นไม้ที่โหลดแล้ว 0–1 */
  progress = 0;
  stage: Stage | undefined;
  tier: Tier;
  measured = 0;
  governor: Governor;
  onchange: (s: WorldState) => void = () => {};
  private next: Tier | undefined;
  private losses: number[] = [];
  private down = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly show: Show, private readonly base: string, private readonly o: Options) {
    this.tier = o.locked ?? memory.tier ?? 'mid';
    this.governor = this.govern(this.tier);
  }

  private set(s: WorldState) { if (s === this.state) return; this.state = s; this.onchange(s); }
  private govern(t: Tier) { return new Governor(t, (tier, scale) => { this.next = tier; if (this.stage) this.stage.pixelScale = scale; }); }

  async start() {
    if (this.o.photo || !webgl2()) { this.quit(); return; }
    const failed = () => { if (this.state !== 'none') this.set('retry'); };
    const code = persist(() => import('./stage'), failed);
    const data = persist(async (n) => parseTree(await download(`${this.base}tree.bin`, (b) => { this.progress = Math.min(1, b / __TREE_BYTES__); if (this.state === 'retry') this.set('loading'); }, n > 0)), failed);
    const [{ Stage: Make }, tree] = await Promise.all([code, data]);
    this.set('loading');
    try { await this.build(Make, tree); } catch (e) { console.warn('ใช้ภาพถ่ายแทนฉากสามมิติ:', (e as Error).message); this.quit(); }
  }

  private async build(Make: typeof Stage, tree: TreeData) {
    const { canvas, show, o } = this;
    const stage = (this.stage = new Make(canvas, tree, QUALITY[this.tier]));
    // ลงทะเบียนหลัง three.js เพื่อให้มันตั้งตัวใหม่เสร็จก่อนเรา
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lose(); });
    canvas.addEventListener('webglcontextrestored', () => void this.back());
    o.setup?.(stage);
    show.plant(tree);
    show.update(0);
    await stage.prepare(show.drive);
    if (!this.usable(stage)) return;
    if (!o.locked && !o.still) {
      this.measured = this.time(stage);
      const tier = pickTier(this.measured, this.tier);
      if (tier !== this.tier) { this.tier = tier; stage.setQuality(QUALITY[tier]); await stage.prepare(show.drive); if (!this.usable(stage)) return; }
      if (tier === 'low') {
        const ms = this.time(stage);
        if (tooSlow(ms)) throw new Error(`วาดหนึ่งเฟรมใช้ ${ms.toFixed(0)} ms`);
      }
      memory.tier = tier;
      this.governor = this.govern(tier);
    }
    show.waiting = false;
    this.set('ready');
  }

  private usable(stage: Stage) {
    if (stage.broken) throw new Error(stage.broken);
    return !this.down && this.state !== 'none';
  }

  /** ค่ากลางของเวลาวาดจริง สองเฟรมแรกยังอุ่นเครื่องจึงไม่นับ เครื่องช้ามากไม่ต้องวัดหลายรอบ */
  private time(stage: Stage) {
    stage.timeFrame(this.show.drive); stage.timeFrame(this.show.drive);
    const ms: number[] = [];
    for (let i = 0; i < 6; i++) { ms.push(stage.timeFrame(this.show.drive)); if (ms[i]! > 60 && i) break; }
    return ms.sort((a, b) => a - b)[ms.length >> 1]!;
  }

  /** วาดหนึ่งเฟรม dt คือช่วงห่างจากเฟรมก่อน (ms) */
  frame(dt: number) {
    const { stage, show, governor: g, o } = this;
    if (!stage || this.state !== 'ready') return;
    try { stage.render(show.drive); } catch (e) { console.warn('วาดฉากไม่ได้:', (e as Error).message); this.quit(); return; }
    if (o.locked || o.still) { g.measure(dt); return; }
    g.frame(dt);
    if (g.stuck) { this.quit(); return; }
    // เปลี่ยนระดับเฉพาะตอนภาพสงบ จะได้ไม่สะดุดกลางเอฟเฟกต์
    if (!this.next || this.next === this.tier || show.busy) return;
    this.tier = memory.tier = this.next;
    stage.setQuality(QUALITY[this.tier]);
    stage.warm();
  }

  private lose() {
    const now = performance.now();
    this.down = true;
    this.stage?.suspend();
    this.losses = [...this.losses.filter((t) => now - t < LOSS.window), now];
    if (this.losses.length >= LOSS.quit) this.quit(); else if (this.state === 'ready') this.set('lost');
  }

  private async back() {
    const s = this.stage;
    if (!s || this.state === 'none') return;
    this.down = false;
    if (this.losses.length >= LOSS.drop && !this.o.locked) { this.tier = 'low'; this.governor = this.govern('low'); }
    try {
      s.resume(QUALITY[this.tier]);
      await s.prepare(this.show.drive);
      if (!this.usable(s)) return;
    } catch { this.quit(); return; }
    this.show.waiting = false;
    this.set('ready');
  }

  /** เลิกใช้สามมิติในรอบนี้ */
  private quit() {
    if (this.state === 'none') return;
    this.set('none');
    this.stage?.dispose();
    this.stage = undefined;
  }
}
