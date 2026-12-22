/**
 * ถ่ายภาพต้นไม้จากฉากจริงไว้เป็นเวทีสำรอง (public/photo) ใช้เมื่อยังโหลดไม่เสร็จ ไม่มี WebGL2 หรือ GPU หลุด
 * เฉลี่ยหลายเฟรมให้เกรนหายไป แล้วเก็บเป็น AVIF 10 บิต ไล่เฉดมืดจึงไม่เป็นชั้น  WebP ไว้ให้เบราว์เซอร์เก่า
 * ใช้: เปิด `npx vite` ไว้ แล้วรัน `node tools/photo.cjs` (ต้องมี playwright และ ffmpeg ในเครื่อง)
 */
const { chromium } = require('playwright'), { spawnSync } = require('node:child_process'), { writeFileSync } = require('node:fs'), path = require('node:path');
const W = 2640, H = 1200, FRAMES = 10, OUT = path.join(__dirname, '../public/photo');
const STATES = { dark: [0, false], off: [1, false], lit: [1, true] }, only = process.argv.slice(2);

const shoot = async (browser, name) => {
  const [studio, lamps] = STATES[name], page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${process.env.BASE || 'http://localhost:5173/christmas-tree-tesla/'}?still&debug&q=high`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 120000 });
  const b64 = await page.evaluate(async ([W, H, N, studio, lamps]) => {
    const { __stage: stage, __show: show, __step: step } = window;
    stage.pixelScale = 2;
    show.studio(studio, true); show.setLamps(lamps); step(2);
    const flat = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = flat.getContext('2d', { willReadFrequently: true }), sum = new Float64Array(W * H * 3);
    for (let n = 0; n < N; n++) {
      show.drive.time += 0.0137; stage.render(show.drive); g.drawImage(document.querySelector('body > canvas'), 0, 0, W, H);
      const d = g.getImageData(0, 0, W, H).data;
      for (let i = 0, k = 0; i < d.length; i += 4) { sum[k++] += d[i]; sum[k++] += d[i + 1]; sum[k++] += d[i + 2]; }
      await new Promise((r) => setTimeout(r));
    }
    const out = new Uint16Array(sum.length);
    for (let i = 0; i < out.length; i++) out[i] = Math.round((sum[i] / N) * 257);
    const blob = new Blob([out]);
    return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
  }, [W, H, FRAMES, studio, lamps]);
  await page.close();
  return Buffer.from(b64, 'base64');
};
const encode = (raw, args) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb48le', '-s', `${W}x${H}`, '-i', '-', '-frames:v', '1', ...args], { input: raw, maxBuffer: 1e9 });
  if (r.status) throw new Error(String(r.stderr));
};

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const name of only.length ? only : Object.keys(STATES)) {
    const raw = await shoot(browser, name), f = path.join(OUT, name);
    if (process.env.RAW) writeFileSync(`${process.env.RAW}/${name}.rgb48`, raw);
    const to709 = 'scale=out_color_matrix=bt709:out_range=pc:flags=accurate_rnd+full_chroma_int';
    const tag = ['-color_range', 'pc', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1'];
    encode(raw, ['-vf', `${to709},format=yuv420p10le`, ...tag, '-c:v', 'libaom-av1', '-still-picture', '1', '-crf', name === 'dark' ? '26' : '28', '-b:v', '0', '-cpu-used', '4', `${f}.avif`]);
    // 8 บิต: ใส่เกรนกลับเล็กน้อยก่อนปัดเศษ
    encode(raw, ['-vf', 'scale=1980:-2,noise=alls=2:allf=u', '-c:v', 'libwebp', '-quality', '82', '-compression_level', '6', `${f}.webp`]);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
