import { afterEach, describe, expect, it, vi } from 'vitest';
import { download, persist, RETRY } from '../src/scene/load';

afterEach(() => { vi.unstubAllGlobals(); });
/** เซิร์ฟเวอร์จำลองที่ส่งทีละก้อน แล้วจะจบหรือค้างไว้ก็ได้ */
const serve = (chunks: number[][], end: boolean) => vi.stubGlobal('fetch', async (_u: string, o: { signal: AbortSignal }) => new Response(new ReadableStream({
  start(c) { for (const k of chunks) c.enqueue(new Uint8Array(k)); if (end) c.close(); else o.signal.addEventListener('abort', () => c.error(new Error('ตัดสาย'))); },
})));

describe('โหลดไฟล์ต้นไม้', () => {
  it('ต่อข้อมูลครบและบอกความคืบหน้า', async () => {
    serve([[1, 2], [3], [4, 5, 6]], true);
    const seen: number[] = [];
    expect([...new Uint8Array(await download('x', (n) => seen.push(n)))]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(seen).toEqual([2, 3, 6]);
  });
  it('สายค้างกลางทางถือว่าพลาด ไม่รอไม่รู้จบ', async () => { serve([[1, 2]], false); await expect(download('x', () => {}, false, 40)).rejects.toThrow(); });
  it('หน้าไม่พบถือว่าพลาด', async () => { vi.stubGlobal('fetch', async () => new Response('', { status: 404 })); await expect(download('x', () => {})).rejects.toThrow('404'); });
  it('ลองใหม่จนสำเร็จ รอนานขึ้นทีละขั้นแต่ไม่เกินเพดาน', async () => {
    const waits: number[] = []; let left = 8;
    const got = await persist(async (n) => { if (left-- > 0) throw new Error(); return n; }, () => {}, async (s) => { waits.push(s); });
    expect(got).toBe(8); expect(waits).toEqual([1, 2, 4, 8, 15, 30, 30, 30]); expect(RETRY.waits.at(-1)).toBe(30);
  });
});
