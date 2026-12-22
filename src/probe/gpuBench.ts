/**
 * วัดความเร็ววาด "ใบเข็ม" แบบใกล้เคียงงานจริง: สามเหลี่ยมเล็กจำนวนมาก, render target 16-bit, MSAA 4×
 * ตัวเลขนี้ใช้เลือกจำนวนใบเข็มของแต่ละระดับคุณภาพ
 */
export interface BenchRow { tris: number; ms: number }

const VS = `#version 300 es
precision highp float;
uniform float uT; uniform vec2 uAspect;
out vec3 vC;
float h(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  float id = float(gl_InstanceID);
  int k = gl_VertexID % 6;
  float needle = float(gl_VertexID / 6);
  float a = h(id * 1.31) * 6.2831 + uT, y = h(id * 2.17);
  float r = (1.0 - y) * 0.62 * sqrt(h(id * 3.71));
  vec3 base = vec3(cos(a) * r, y * 1.7 - 0.85, sin(a) * r);
  float na = needle * 2.399 + id, s = (h(needle + id * 0.7) - 0.5) * 0.09;
  vec3 dir = normalize(vec3(cos(na), 0.6, sin(na)));
  vec3 side = normalize(cross(dir, vec3(0.2, 1.0, 0.1))) * 0.0013;
  float u = (k == 0 || k == 1 || k == 3) ? 0.0 : 1.0;
  float v = (k == 0 || k == 2 || k == 5) ? -1.0 : 1.0;
  vec3 p = base + vec3(s, 0.0, s * 0.5) + dir * u * 0.028 + side * v;
  vec3 n = normalize(cross(dir, side));
  vC = vec3(0.05, 0.12, 0.06) * (0.4 + 0.6 * abs(n.y)) + 0.02 / (0.01 + dot(p, p));
  gl_Position = vec4(p.xy * uAspect, p.z * 0.4, 1.0);
}`;
const FS = `#version 300 es
precision highp float; in vec3 vC; out vec4 o;
void main(){ vec3 c = vC; for (int i = 0; i < 6; i++) c = c * 0.98 + 0.002 * sin(c.yzx * 9.0); o = vec4(c, 1.0); }`;

export async function gpuBench(onStep: (msg: string) => void): Promise<BenchRow[]> {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' });
  if (!gl) return [];
  const hdr = gl.getExtension('EXT_color_buffer_float') !== null;
  const dpr = window.devicePixelRatio;
  const k = Math.min(1, Math.sqrt(2.3e6 / (innerWidth * innerHeight * dpr * dpr)));
  const w = Math.round(innerWidth * dpr * k), h = Math.round(innerHeight * dpr * k);

  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
  gl.useProgram(prog);

  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
  const fmt = hdr ? gl.RGBA16F : gl.RGBA8;
  const ms = gl.createFramebuffer(), rs = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
  const color = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, color);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, rs);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

  gl.enable(gl.DEPTH_TEST);
  gl.uniform2f(gl.getUniformLocation(prog, 'uAspect'), h / w, 1);
  const uT = gl.getUniformLocation(prog, 'uT');
  const px = new Float32Array(4), px8 = new Uint8Array(4);

  const NEEDLES = 64;
  const frame = (instances: number, t: number) => {
    const t0 = performance.now();
    gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(uT, t);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, NEEDLES * 6, instances);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, rs);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    // อ่านกลับหนึ่งพิกเซลเพื่อบังคับให้ GPU ทำงานเสร็จก่อนจับเวลา
    gl.bindFramebuffer(gl.FRAMEBUFFER, rs);
    if (hdr) gl.readPixels(w >> 1, h >> 1, 1, 1, gl.RGBA, gl.FLOAT, px);
    else gl.readPixels(w >> 1, h >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px8);
    return performance.now() - t0;
  };

  const rows: BenchRow[] = [];
  for (const tris of [400_000, 1_400_000, 2_600_000]) {
    onStep(`วัดความเร็ววาดภาพ ${(tris / 1e6).toFixed(1)} ล้านสามเหลี่ยม`);
    const inst = Math.round(tris / (NEEDLES * 2));
    const times: number[] = [];
    for (let i = 0; i < 26; i++) {
      const ms1 = frame(inst, i * 0.02);
      if (i > 3 || ms1 > 400) times.push(ms1);
      if (ms1 > 400 && times.length >= 2) break;
      await new Promise((r) => setTimeout(r, 0));
    }
    times.sort((a, b) => a - b);
    rows.push({ tris, ms: times[times.length >> 1]! });
    if (rows.at(-1)!.ms > 400) break;
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return rows;
}
