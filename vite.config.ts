import { statSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * GitHub Pages ตั้ง HTTP header เองไม่ได้ จึงใส่ CSP ผ่าน <meta>
 * connect-src 'self' คือหลักประกันว่าไม่มีโค้ดส่วนใด (รวมไลบรารีจับมือ) ส่งข้อมูลออกนอกเว็บนี้ได้
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const cspPlugin = (): Plugin => ({
  name: 'csp-meta',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
  ],
});

export default defineConfig({
  base: '/christmas-tree-tesla/',
  plugins: [cspPlugin()],
  // ใช้บอกความคืบหน้าของการโหลด (GitHub Pages บีบอัดไฟล์ Content-Length จึงใช้ไม่ได้)
  define: { __TREE_BYTES__: statSync('public/tree.bin').size },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: { input: { main: 'index.html', probe: 'probe.html' } },
  },
});
