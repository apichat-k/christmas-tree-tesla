import '../fonts/anuphan.css';
import './camera-button.css';
import { HandSession, type HandsState } from '../hands/session';

/** ปุ่มชั่วคราวของเฟส 3 ให้เปิดและปิดกล้องได้ในแตะเดียว หน้าตาจริงทำในเฟส 4 */
const TEXT: Record<HandsState, [string, string]> = {
  off: ['ใช้มือสั่ง', 'ภาพจากกล้องอยู่ในเครื่องนี้ ไม่บันทึก ไม่ส่งออก'],
  asking: ['ยกเลิก', 'กดอนุญาตให้ใช้กล้อง'],
  loading: ['ปิดกล้อง', 'กำลังเตรียมตัวจับมือ'],
  on: ['ปิดกล้อง', 'แบมือหันเข้ากล้อง'],
  paused: ['ปิดกล้อง', ''],
  lost: ['ใช้มือสั่ง', ''],
  blocked: ['ใช้มือสั่ง', 'เปิดกล้องไม่ได้ แตะจอสั่งได้เหมือนกัน'],
  none: ['ใช้มือสั่ง', 'ไม่พบกล้อง แตะจอสั่งได้เหมือนกัน'],
  failed: ['ใช้มือสั่ง', 'ตัวจับมือยังไม่พร้อม แตะจอสั่งได้เหมือนกัน'],
};

export function cameraButton(hands: HandSession) {
  const box = document.createElement('div'), button = document.createElement('button'), note = document.createElement('p');
  box.className = 'camera'; button.type = 'button'; note.setAttribute('role', 'status');
  box.append(button, note);
  document.body.append(box);
  const toggle = () => { if (hands.active) hands.stop(); else void hands.start(); };
  // กดด้วยนิ้วหรือเมาส์แล้วไม่เก็บโฟกัสไว้ ไม่อย่างนั้น Space จะปิดกล้องแทนการสั่งไฟ
  button.addEventListener('click', (e) => { if (e.detail > 0) button.blur(); toggle(); });
  addEventListener('keydown', (e) => { if (e.code === 'KeyC' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggle(); });

  let until = 0, greeted = false;
  const wake = () => { until = performance.now() + 5000; };
  for (const ev of ['pointerdown', 'pointermove', 'keydown'] as const) addEventListener(ev, wake, { passive: true });
  const draw = (s: HandsState) => { [button.textContent, note.textContent] = TEXT[s]; box.dataset.state = s; greeted = false; };
  hands.onchange = (s) => { draw(s); if (s !== 'lost' && s !== 'paused') wake(); };
  draw(hands.state);

  return (now: number) => {
    // เริ่มนับเมื่อภาพแรกขึ้นแล้ว เครื่องช้าจึงยังทันเห็นปุ่ม
    until ||= now + 9000;
    if (hands.state === 'on' && !greeted && hands.control.engaged) { greeted = true; note.textContent = ''; }
    // ขณะกล้องเปิด ปุ่มปิดอยู่ให้เห็นเสมอ นอกนั้นจางหายเอง
    box.classList.toggle('away', now > until && !hands.active && !box.contains(document.activeElement));
    box.classList.toggle('dim', now > until && hands.active);
  };
}
