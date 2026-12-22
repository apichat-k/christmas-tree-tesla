const FILES = ['vision_wasm_module_internal.js', 'gesture_recognizer.task', 'vision_wasm_module_internal.wasm'];

/**
 * ดึงไฟล์จับมือ (ราว 12 MB) มาไว้ในแคชของเบราว์เซอร์ระหว่างที่ผู้ใช้อ่านหน้าเปิด กดใช้มือแล้วจึงแทบไม่ต้องรอ
 * ทำทีละไฟล์แบบความสำคัญต่ำ เน็ตช้าหรือขอประหยัดข้อมูลไม่ทำเลย คืนฟังก์ชันยกเลิกไว้ใช้เมื่อผู้ใช้เลือกเล่นแบบอื่น
 */
export function early(base: string): () => void {
  const net = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection, cut = new AbortController();
  if (net?.saveData || (net?.effectiveType && net.effectiveType !== '4g')) return () => {};
  void (async () => {
    for (const f of FILES) await (await fetch(`${base}mediapipe/${f}`, { signal: cut.signal, priority: 'low' })).body?.pipeTo(new WritableStream());
  })().catch(() => { /* ไม่ทันก็ไม่เป็นไร ตัวจับมือโหลดเองอีกที */ });
  return () => cut.abort();
}
