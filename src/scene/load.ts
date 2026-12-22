/** รอระหว่างลองใหม่แต่ละครั้ง (วินาที) ครั้งหลัง ๆ ใช้ค่าสุดท้าย */
export const RETRY = { waits: [1, 2, 4, 8, 15, 30], /** ไม่มีข้อมูลเข้ามานานเท่านี้ถือว่าสายค้าง */ stall: 15000 } as const;

/** รอเวลา หรือจนเบราว์เซอร์บอกว่าเน็ตกลับมาแล้ว */
const pause = (sec: number) => new Promise<void>((done) => {
  const go = () => { clearTimeout(timer); removeEventListener('online', go); done(); }, timer = setTimeout(go, sec * 1000);
  addEventListener('online', go);
});

/** ทำซ้ำจนสำเร็จ failed ถูกเรียกทุกครั้งที่พลาด */
export async function persist<T>(run: (attempt: number) => Promise<T>, failed: (attempt: number) => void, wait: (sec: number) => Promise<void> = pause): Promise<T> {
  for (let n = 0; ; n++) {
    try { return await run(n); } catch { failed(n); await wait(RETRY.waits[Math.min(n, RETRY.waits.length - 1)]!); }
  }
}

/** ดึงไฟล์พร้อมบอกจำนวนไบต์ที่ได้แล้ว สายค้างจะตัดทิ้งเพื่อให้ลองใหม่ */
export async function download(url: string, got: (bytes: number) => void, fresh = false, stall: number = RETRY.stall): Promise<ArrayBuffer> {
  const cut = new AbortController();
  let timer = setTimeout(() => cut.abort(), stall);
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => cut.abort(), stall); };
  try {
    const r = await fetch(url, { signal: cut.signal, ...(fresh ? { cache: 'reload' as const } : {}) });
    if (!r.ok || !r.body) throw new Error(`${r.status}`);
    const parts: Uint8Array[] = [], reader = r.body.getReader();
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); size += value.length; got(size); alive();
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    return all.buffer;
  } finally { clearTimeout(timer); }
}
