import { SHOOT_TEXELS } from '../tree/format';
import { showLightGlsl } from './effects';
import { studioGlsl, swayGlsl } from './studio';

/** อ่านข้อมูลยอดกิ่ง ลำดับ texel ตรงกับ tools/bake.ts */
export const shootGlsl = /* glsl */ `
uniform highp sampler2D uShoot;
in vec2 aId;     // ลำดับยอด, ความกว้างใบชดเชยตามจำนวนใบ
vec4 T(int k){ int i = int(aId.x + 0.5) * ${SHOOT_TEXELS} + k; return texelFetch(uShoot, ivec2(i & 1023, i >> 10), 0); }
`;

/** แสงจากดวงไฟใกล้เคียง แยกเป็นด้านหน้าและด้านหลังใบ เพื่อให้ใบโปร่งแสงได้ */
export const lampLightGlsl = /* glsl */ `
vec2 lampOne(vec4 l, vec3 p, vec3 n, inout vec3 domDir, inout float dom){
  vec3 d = l.xyz - p; float r2 = dot(d, d) + 0.00035;
  // แสงตกเร็วกว่ากำลังสองเล็กน้อยเพราะใบรอบ ๆ บังกันเอง
  float e = l.w * lampLevel(l.y) / (r2 * (1.0 + r2 * 130.0)); vec3 w = d * inversesqrt(r2);
  float c = dot(n, w);
  if (e > dom){ dom = e; domDir = w; }
  return e * vec2(max(c, 0.0) * 0.85 + 0.15 * max(c + 0.5, 0.0), max(-c, 0.0) * 0.85 + 0.15 * max(0.5 - c, 0.0));
}
`;

export const needleVert = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
${swayGlsl}
${shootGlsl}
${lampLightGlsl}
${showLightGlsl}
uniform float uCover;      // หิมะบนกิ่ง 0–1
in vec4 aN;     // ตำแหน่งตามยอด, มุมรอบยอด, ความยาว, สุ่ม
in vec2 aV;     // ตามความยาวใบ, ซ้ายขวา
uniform float uPixel;      // ขนาดหนึ่งพิกเซลที่ระยะ 1 เมตร
uniform mat4 uShadowMatV;
out vec3 vP, vN, vSide;
out vec4 vUv;     // ตามใบ, ซ้ายขวา, ไฟมือที่ส่องถึง, หิมะ
out vec4 vVis;    // key, rimR, rimL, แสงรอบ
out vec4 vLamp;   // หน้า, หลัง, ความแรงดวงเด่น, สีอ่อนแก่
out vec3 vLampDir;
#ifdef USE_KEY_SHADOW
out vec4 vShadow;
#endif

float visTo(vec4 v, float c0, vec3 w){ return ss(0.02, 0.62, c0 + dot(v.xyz, w)); }

void main(){
  vec4 t0 = T(0), t1 = T(1), t2 = T(2), t4 = T(4), t9 = T(9);
  float seed = t4.w;
  float h1 = hash12(vec2(aN.w * 91.7, seed * 57.3)), h2 = hash12(vec2(seed * 83.1, aN.w * 37.9)), h3 = fract(h1 * 7.13 + h2 * 3.7);
  if (h3 > t9.w){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  float s = aN.x, L = t0.w;
  vec3 dir = t1.xyz, up = t2.xyz, right = cross(dir, up);
  vec3 axis = t0.xyz + dir * s * L + up * t2.w * s * s * L;
  vec3 tan_ = normalize(dir + up * 2.0 * t2.w * s);
  vec3 u2 = normalize(up - tan_ * dot(up, tan_));

  // ใบเรียงรอบยอดแต่แหวกด้านล่าง ใบบนลู่ไปข้างหน้า ใบข้างกางออก แบบนอร์ดมันน์
  float young = 1.0 - ss(1.0, 2.0, t9.z);
  float phi = aN.y + (h1 - 0.5) * 0.5;
  float top = cos(phi) * 0.5 + 0.5;
  float tip = ss(0.72, 1.0, s) * mix(0.55, 1.0, young);
  float pitch = mix(mix(1.16, 0.74, top), 0.36, tip) + (h2 - 0.5) * 0.42;
  vec3 radial = cos(phi) * u2 + sin(phi) * right;
  vec3 nd = normalize(tan_ * cos(pitch) + radial * sin(pitch));
  float ln = 0.0245 * aN.z * mix(0.82, 1.12, h1) * mix(1.0, 0.66, tip) * mix(0.72, 1.0, ss(0.0, 0.16, s)) * mix(1.0, 0.86, top);

  // ผิวบนของใบหันขึ้น บิดเล็กน้อยต่างกันทุกใบ
  vec3 face = normalize(mix(u2, radial, 0.35) + right * (h3 - 0.5) * 0.7);
  face = normalize(face - nd * dot(face, nd));
  vec3 side = cross(nd, face);

  float r0 = mix(t9.x, t9.y, s);
  vec3 base = axis + radial * r0 * 0.8;
  float t = aV.x;
  vec3 p = base + nd * ln * t + (face * 0.10 + up * 0.07) * ln * t * t;
  vec3 pc = p;
  float prof = t < 0.99 ? mix(0.62, 1.0, ss(0.0, 0.3, t)) * (1.0 - 0.32 * ss(0.6, 1.0, t)) : 0.0;
  float w = 0.00108 * aId.y * mix(0.9, 1.1, h2);
  float dist = length(uCam - p);
  w = max(w, uPixel * dist * 0.42);
  vec4 v = T(3);
  float c0 = mix(v.w, t4.x, clamp(s * 1.1 - 0.1, 0.0, 1.0));
  float snow = 0.0;
  if (uCover > 0.0){
    // เกาะเฉพาะด้านที่เห็นฟ้า เริ่มเป็นหย่อม ๆ แล้วค่อยเต็ม และไม่เกาะใกล้หลอดไฟที่อุ่น
    vec4 hot = T(5); vec3 hd = hot.xyz - p;
    float sky = ss(0.12, 0.72, c0 + dot(v.xyz, vec3(0.0, 1.0, 0.0))) * ss(0.30, 0.72, top);
    float patchy = 0.34 * noise2(p.xz * 13.0 + p.y * 5.0) + 0.22 * fract(seed * 5.7) + 0.44 * h1;
    float warm = 0.45 * lampLevel(hot.y) * exp(-dot(hd, hd) * 900.0);
    snow = ss(patchy - 0.10, patchy + 0.16, uCover * 1.22 * sky - warm);
    w *= 1.0 + 0.55 * snow; p += vec3(0.0, 0.0010 * snow, 0.0);
    face = normalize(mix(face, vec3(0.0, 1.0, 0.0), snow * 0.65)); prof = mix(prof, max(prof, t < 0.99 ? 0.95 : 0.0), snow);
  }
  p += side * aV.y * w * prof;
  vec3 n = normalize(face - nd * (0.20 * t));

  float br = t1.w, f = mix(t4.y, t4.z, s);
  vec3 moved = sway(p, br, f);

  // การบังแสงรอบทิศที่คำนวณไว้ ไล่จากโคนยอดถึงปลาย และจากโคนใบถึงปลายใบ
  float local = mix(0.42, 1.0, ss(0.0, 0.85, t)) * mix(0.72, 1.0, top);
  vec3 lk = normalize(uLC[0] - p), lr = normalize(uLC[1] - p), ll = normalize(uLC[2] - p);
  vVis = vec4(visTo(v, c0, lk), visTo(v, c0, lr), visTo(v, c0, ll), (c0 + 0.45 * dot(v.xyz, n)) ) * vec4(vec3(mix(0.6, 1.0, local)), local);
  vVis.w = max(vVis.w, 0.0);

  vec4 rest = T(8);
  float dom = 0.0; vec3 dd = n;
  vec2 e = lampOne(T(5), pc, n, dd, dom) + lampOne(T(6), pc, n, dd, dom);
#ifndef LOW
  e += lampOne(T(7), pc, n, dd, dom);
#endif
  float rl = lampLevel(pc.y) * 0.8;
  float rn = dot(rest.xyz, n) * 0.5;
  e += rl * vec2(max(rest.w * 0.25 + rn, 0.0), max(rest.w * 0.25 - rn, 0.0)) * local;
  float tint = clamp(0.55 * fract(t9.z) + 0.45 * h1 + young * 0.35 * ss(0.35, 1.0, s) - 0.1, 0.0, 1.0);
  vLamp = vec4(e * uLampPower + showLight(pc, n, v, c0) * local, dom * uLampPower, tint);
  vLampDir = dd;

  vP = moved; vN = n; vSide = side; vUv = vec4(t, aV.y, uLI[3].x > 0.0 ? visTo(v, c0, normalize(uLC[3] - p)) * mix(0.6, 1.0, local) : 0.0, snow);
#ifdef USE_KEY_SHADOW
  vShadow = uShadowMatV * vec4(moved + n * 0.002 + lk * 0.006, 1.0);
#endif
#ifdef MIRROR
  moved.y = -moved.y;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(moved, 1.0);
#ifdef MIRROR
  if (moved.y > 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
#endif
}`;

export const needleFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
in vec3 vP, vN, vSide;
in vec4 vUv, vVis, vLamp;
in vec3 vLampDir;
#ifdef USE_KEY_SHADOW
in vec4 vShadow;
#endif
layout(location = 0) out vec4 outColor;

// ใบอ่อน–ใบแก่, ท้องใบมีแถบขาวนวลของนอร์ดมันน์
const vec3 TOP_OLD = vec3(0.0150, 0.0365, 0.0175);
const vec3 TOP_NEW = vec3(0.0420, 0.0760, 0.0250);
const vec3 UNDER   = vec3(0.0560, 0.0900, 0.0660);
const vec3 THROUGH = vec3(0.0400, 0.0620, 0.0130);

float lobe(vec3 n, vec3 h, float g){ return pow(max(dot(n, h), 0.0), g) * (g + 8.0) * 0.0398; }

void main(){
  vec3 V = normalize(uCam - vP);
  vec3 N0 = normalize(vN), S = normalize(vSide);
  float up = dot(N0, V) >= 0.0 ? 1.0 : -1.0;
  float x = clamp(vUv.y, -1.0, 1.0);
  // ร่องกลางใบ: ผิวสองซีกเอียงเข้าหากัน
  vec3 N = normalize(N0 * up + S * x * 0.42 * up);
  vec3 top = mix(TOP_OLD, TOP_NEW, vLamp.w) * mix(1.14, 0.86, ss(0.25, 0.0, abs(x)));
  float band = ss(0.12, 0.3, abs(x)) * ss(0.95, 0.7, abs(x));
  vec3 under = mix(top * 1.7, UNDER, band * 0.75);
  vec3 alb = up > 0.0 ? top : under;
  alb *= mix(0.55, 1.0, ss(0.0, 0.22, vUv.x));
  vec3 thr = THROUGH * mix(0.55, 1.35, vLamp.w) * mix(0.4, 1.0, ss(0.1, 1.0, vUv.x));
  float gloss = up > 0.0 ? 1.0 : 0.35;
  alb = mix(alb, vec3(0.27, 0.315, 0.37) * mix(0.62, 1.05, ss(0.1, 0.8, vUv.x)), vUv.w * ss(1.0, 0.35, abs(x) * 0.8)); thr *= 1.0 - vUv.w; gloss *= 1.0 - 0.8 * vUv.w;

  float sh = 1.0;
#ifdef USE_KEY_SHADOW
  sh = keyShadow(vShadow, gl_FragCoord.xy);
#endif
  vec3 c = vec3(0.0);
  float vis[3] = float[3](vVis.x * mix(0.12, 1.0, sh), vVis.y, vVis.z);
  for (int i = 0; i < 3; i++){
    vec3 l = uLC[i] - vP; float r2 = dot(l, l); l *= inversesqrt(r2);
    float a = dot(N, l);
    vec3 E = uLI[i] * vis[i] * dot(uLC[i], uLC[i]) / r2;
    float wrap = i == 0 ? 0.25 : 0.1;
    c += E * (alb * max((a + wrap) / (1.0 + wrap), 0.0) + thr * max(-a, 0.0)) * 0.3183;
    vec3 h = normalize(l + V);
    c += E * lobe(N, h, i == 0 ? 26.0 : 40.0) * fres(0.045, dot(V, h)) * gloss * max(a, 0.0) * 1.15;
  }
  // แสงจากมือหรือไฟดวงที่สี่
  if (uLI[3].x > 0.0){
    vec3 l = uLC[3] - vP; float r2 = dot(l, l); l *= inversesqrt(r2);
    float a = dot(N, l); vec3 h = normalize(l + V);
    vec3 E = uLI[3] * vUv.z * dot(uLC[3], uLC[3]) / r2;
    c += E * (alb * max((a + 0.2) / 1.2, 0.0) + thr * max(-a, 0.0)) * 0.3183 + E * lobe(N, h, 26.0) * fres(0.045, dot(V, h)) * gloss * max(a, 0.0) * 1.15;
  }
  c += alb * mix(uAmbLow, uAmbTop, N.y * 0.5 + 0.5) * vVis.w;
  float edge = fres(0.04, dot(N, V));
  c += edge * gloss * uAmbTop * vVis.w * 0.22;

  // ไฟประดับส่องลงบนใบ: ด้านที่เรามองเห็น กับแสงที่ทะลุมาจากอีกด้าน
  vec2 e = up > 0.0 ? vLamp.xy : vLamp.yx;
  e = min(e, vec2(mix(60.0, 1.2, vUv.w))); // หิมะไม่ขาวโพลนข้างหลอดไฟ
  vec3 lampc = (alb * e.x + thr * e.y) * 0.3183;
  vec3 h = normalize(vLampDir + V);
  lampc += vLamp.z * lobe(N, h, 30.0) * fres(0.045, dot(V, h)) * gloss * 1.5 * max(dot(N, vLampDir), 0.0);
#ifdef CAPTURE
  const vec3 W = vec3(0.2, 0.7, 0.1);
  outColor = vec4(dot(lampc * LAMP, W), dot(c, W), 0.0, 1.0);
#else
  outColor = vec4(c + lampc * LAMP, 1.0);
#endif
}`;

/** เงา: เฉพาะรูปทรง */
export const depthFrag = /* glsl */ `
precision mediump float;
layout(location = 0) out vec4 outColor;
void main(){ outColor = vec4(1.0); }`;

/** เนื้อไม้ของกิ่ง ใช้ข้อมูลยอดชุดเดียวกับใบ */
export const twigVert = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
${swayGlsl}
${shootGlsl}
${lampLightGlsl}
in vec3 aRing;  // cos, sin, ตามความยาว
uniform mat4 uShadowMatV;
out vec3 vP, vN;
out vec4 vVis;
out vec3 vLampE;
out vec2 vBark;
#ifdef USE_KEY_SHADOW
out vec4 vShadow;
#endif
void main(){
  vec4 t0 = T(0), t1 = T(1), t2 = T(2), t4 = T(4), t9 = T(9), v = T(3);
  float s = aRing.z, L = t0.w;
  vec3 dir = t1.xyz, up = t2.xyz, right = cross(dir, up);
  vec3 tan_ = normalize(dir + up * 2.0 * t2.w * s), u2 = normalize(up - tan_ * dot(up, tan_));
  vec3 n = u2 * aRing.x + right * aRing.y;
  float r = mix(t9.x, t9.y, s) * (s > 0.99 && t9.z < 2.0 ? 1.25 : 1.0);
  vec3 p = t0.xyz + dir * s * L * 1.01 + up * t2.w * s * s * L + n * r;
  float c0 = mix(v.w, t4.x, s);
  vec3 lk = normalize(uLC[0] - p);
  vVis = vec4(ss(0.02, 0.6, c0 + dot(v.xyz, lk)), ss(0.02, 0.6, c0 + dot(v.xyz, normalize(uLC[1] - p))),
              ss(0.02, 0.6, c0 + dot(v.xyz, normalize(uLC[2] - p))), max(c0 + 0.4 * dot(v.xyz, n), 0.0) * 0.6);
  float dom = 0.0; vec3 dd = n; vec4 rest = T(8);
  float e = lampOne(T(5), p, n, dd, dom).x + lampOne(T(6), p, n, dd, dom).x + lampLevel(p.y) * max(rest.w * 0.25 + dot(rest.xyz, n) * 0.5, 0.0) * 0.6;
  vLampE = LAMP * e * uLampPower;
  vBark = vec2(t9.z, s * L * 260.0 + t4.w * 40.0);
  p = sway(p, t1.w, mix(t4.y, t4.z, s));
  vP = p; vN = n;
#ifdef USE_KEY_SHADOW
  vShadow = uShadowMatV * vec4(p + n * 0.002 + lk * 0.008, 1.0);
#endif
#ifdef MIRROR
  p.y = -p.y;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

export const twigFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
uniform float uCover;
in vec3 vP, vN; in vec4 vVis; in vec3 vLampE; in vec2 vBark;
#ifdef USE_KEY_SHADOW
in vec4 vShadow;
#endif
layout(location = 0) out vec4 outColor;
void main(){
  vec3 N = normalize(vN);
  float old = ss(1.0, 4.0, vBark.x);
  vec3 alb = mix(vec3(0.080, 0.056, 0.026), vec3(0.046, 0.037, 0.030), old) * (0.72 + 0.5 * noise1(vBark.y));
  if (uCover > 0.0) alb = mix(alb, vec3(0.50, 0.53, 0.56), ss(0.15, 0.7, N.y) * ss(0.25, 0.8, uCover * ss(0.15, 0.45, vVis.w)));
  float sh = 1.0;
#ifdef USE_KEY_SHADOW
  sh = keyShadow(vShadow, gl_FragCoord.xy);
#endif
  vec3 c = vec3(0.0);
  float vis[3] = float[3](vVis.x * mix(0.12, 1.0, sh), vVis.y, vVis.z);
  for (int i = 0; i < 3; i++) c += uLI[i] * vis[i] * max(dot(N, normalize(uLC[i] - vP)), 0.0);
  c += uLI[3] * vVis.w * 1.3 * max(dot(N, normalize(uLC[3] - vP)), 0.0);
  c = alb * (c * 0.3183 + mix(uAmbLow, uAmbTop, N.y * 0.5 + 0.5) * vVis.w);
  vec3 l = alb * vLampE * 0.3183;
#ifdef CAPTURE
  outColor = vec4(dot(l, vec3(0.2, 0.7, 0.1)), dot(c, vec3(0.2, 0.7, 0.1)), 0.0, 1.0);
#else
  outColor = vec4(c + l, 1.0);
#endif
}`;
