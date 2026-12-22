import type { Commands, Hits } from '../show/commands';
import { press } from './keys';
import { Touch } from './touch';

/** ต่อเหตุการณ์ของเบราว์เซอร์เข้ากับตัวตีความ ต้องเรียก tick ทุกเฟรม */
export function bindInput(el: HTMLElement, cmd: Commands & Hits) {
  const touch = new Touch(cmd);
  let hoverAt = 0;
  const at = (e: PointerEvent | WheelEvent): [number, number] => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const resize = () => touch.resize(el.clientWidth || innerWidth, el.clientHeight || innerHeight);
  resize();
  addEventListener('resize', resize);

  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { el.setPointerCapture(e.pointerId); } catch { /* นิ้วยกไปก่อนแล้ว */ }
    touch.down(e.pointerId, ...at(e), e.timeStamp);
  });
  el.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    if (e.pointerType === 'mouse' && !(e.buttons & 1)) {
      // เมาส์ลอยผ่าน = ถือไฟดวงหนึ่งไว้ วางนิ่งแล้วไฟค่อย ๆ หรี่
      const h = (el.clientHeight || innerHeight) / 2, w = (el.clientWidth || innerWidth) / 2;
      cmd.light((x - w) / h, (h - y) / h);
      cmd.aim((x - w) / h, (h - y) / h);
      hoverAt = e.timeStamp;
      return;
    }
    // เก็บทุกจุดที่เบราว์เซอร์รวบไว้ วงกลมที่ลากเร็วจึงไม่เหลี่ยม
    const all = e.getCoalescedEvents?.() ?? [];
    if (all.length > 1) for (const c of all) touch.move(e.pointerId, ...at(c), c.timeStamp); else touch.move(e.pointerId, x, y, e.timeStamp);
  });
  el.addEventListener('pointerup', (e) => { hoverAt = 0; touch.up(e.pointerId, ...at(e), e.timeStamp); });
  el.addEventListener('pointercancel', () => touch.cancel());
  el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !(e.buttons & 1)) { hoverAt = 0; cmd.lightOff(); } });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const h = (el.clientHeight || innerHeight) / 2, unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? h * 2 : 1;
    // จีบนิ้วบน trackpad มาเป็น wheel + ctrlKey และตัวเลขเล็กกว่าล้อเมาส์มาก
    cmd.zoom(Math.exp(-Math.max(-160, Math.min(160, e.deltaY * unit)) * (e.ctrlKey ? 0.012 : 0.0024)), (h - at(e)[1]) / h);
  }, { passive: false });
  addEventListener('blur', () => touch.cancel());
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // ปุ่มบนจอที่โฟกัสอยู่ใช้ Space เอง
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
    if (press(cmd, e.code, e.repeat)) e.preventDefault();
  });

  const tick = (now: number) => {
    touch.tick(now);
    if (hoverAt && now - hoverAt > 2600) { hoverAt = 0; cmd.lightOff(); }
  };
  return { tick, touch };
}
