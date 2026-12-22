import { LAMPS_PER_ORNAMENT } from '../tree/format';
import { studioGlsl, swayGlsl } from './studio';

const shadowOut = /* glsl */ `
uniform mat4 uShadowMatV;
#ifdef USE_KEY_SHADOW
out vec4 vShadow;
#endif`;
const finish = /* glsl */ `
#ifdef USE_KEY_SHADOW
  vShadow = uShadowMatV * vec4(p + n * 0.004, 1.0);
#endif
  vP = p; vN = n;
#ifdef MIRROR
  p.y = -p.y;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);`;

/** โลหะทองเหลืองปัดลาย: ไฮไลต์ยืดตั้งฉากกับรอยปัด */
const brassGlsl = /* glsl */ `
#ifndef BRUSH
#define BRUSH 3
#endif
const vec3 BRASS = vec3(0.80, 0.565, 0.275);
/** m = ทิศตั้งฉากรอยปัด, line = พิกัดข้ามรอยปัด (เมตร) */
vec3 brushed(vec3 p, vec3 N, vec3 V, vec3 m, float line, float spread, float rough){
  float px = fwidth(line);
  float fine = (noise1(line * 5200.0) - 0.5) * ss(0.00022, 0.00005, px) + (noise1(line * 1300.0) - 0.5) * 0.8 * ss(0.0009, 0.0002, px);
#if BRUSH > 3
  fine *= 0.35; // ดูใกล้ รอยปัดละเอียดลง ขอบแสงสะท้อนจึงไม่เป็นขั้น
#endif
  vec3 c = vec3(0.0); float W = 0.0;
  for (int i = -BRUSH; i <= BRUSH; i++){
    float x = float(i) / float(BRUSH), w = exp(-x * x * 1.6);
    vec3 n = normalize(N + m * (x * spread + fine * spread * 0.55));
    c += w * ENV(p, reflect(-V, n), rough); W += w;
  }
  return c / W * fres(BRASS, dot(N, V));
}
`;

// ------------------------------------------------------------------ ลูกแก้ว
export const ballVert = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
in vec4 iPos;    // ศูนย์กลางลูก, รัศมี
in vec4 iQuat;   // การเอียงจากการแกว่ง
in vec4 iInfo;   // ชนิด, ลำดับ, สุ่ม, -
in vec4 iVis;
${shadowOut}
out vec3 vP, vN, vL;
flat out vec4 vInfo; flat out vec4 vBall; flat out vec4 vVisL;
vec3 qr(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main(){
  vec3 l = position;
  vec3 n = qr(iQuat, normal), p = iPos.xyz + qr(iQuat, l) * iPos.w;
  vL = l; vInfo = iInfo; vBall = iPos; vVisL = iVis;
  ${finish}
}`;

const ornEnvGlsl = /* glsl */ `
uniform sampler2D uTiles;           // ภาพสะท้อนต้นไม้ที่ถ่ายไว้รอบลูกแก้วแต่ละลูก
uniform highp sampler2D uOrnLamp;   // ดวงไฟใกล้เคียง
uniform vec2 uTileGrid;
flat in vec4 vInfo; flat in vec4 vBall; flat in vec4 vVisL;
vec2 octEnc(vec3 d){ d /= abs(d.x) + abs(d.y) + abs(d.z);
  vec2 e = d.y >= 0.0 ? d.xz : (1.0 - abs(d.zx)) * vec2(d.x >= 0.0 ? 1.0 : -1.0, d.z >= 0.0 ? 1.0 : -1.0); return e * 0.5 + 0.5; }
vec4 tile(vec3 d, float rough){
  float id = vInfo.y; vec2 cell = vec2(mod(id, uTileGrid.x), floor(id / uTileGrid.x));
  float res = float(textureSize(uTiles, 0).x) / uTileGrid.x, lod = clamp(log2(rough * res * 0.75), 0.0, 3.0);
  float edge = 0.75 * exp2(lod) / res; // กันภาพช่องข้าง ๆ ซึมเข้ามาเมื่อใช้ mip ต่ำ
  return textureLod(uTiles, (cell + clamp(octEnc(d), edge, 1.0 - edge)) / uTileGrid, lod);
}
float gCard = 0.0; // แผ่นสะท้อนแสงหน้ากล้อง ใช้กับโลหะเท่านั้น
uniform samplerCube uHero;          // ภาพต้นไม้รอบลูกแก้วที่ลอยออกมา (b = ตัวหลอดไฟ)
vec3 ornEnv(vec3 p, vec3 d, float rough){
  vec4 t = vInfo.w < 0.999 ? tile(d, rough) : vec4(0.0);
  if (vInfo.w > 0.0) t = mix(t, textureLod(uHero, d, 0.0), vInfo.w);
  float lit = lampLevel(p.y + d.y * mix(0.2, 0.9, vInfo.w));
  vec3 near = t.r * lit * vec3(1.02, 1.0, 0.22) + t.g * uRoom * vec3(0.62, 1.12, 0.52) + t.b * lit * vec3(1.0, 0.60, 0.27);
  vec3 card = vec3(0.50, 0.49, 0.47) * mix(0.22, 1.0, uStudio) * gCard * ss(-0.35, 1.0, dot(d, normalize(vec3(-uBackDir.x, 0.30, -uBackDir.z))));
  return mix(studioEnv(p, d, rough) + card, near, t.a);
}
/** ภาพดวงไฟใกล้เคียงบนผิวแก้ว เป็นจุดคมมีขนาดจริง */
vec3 lampDots(vec3 p, vec3 d, float px){
  float s = 0.0;
  if (vInfo.w > 0.99) return vec3(0.0);
  for (int k = 0; k < ${LAMPS_PER_ORNAMENT}; k++){
    vec4 l = texelFetch(uOrnLamp, ivec2(k, int(vInfo.y + 0.5)), 0);
    if (l.w <= 0.0) continue;
    vec3 v = l.xyz - p; float D = length(v);
    float a = sqrt(max(2.0 - 2.0 * dot(d, v / D), 0.0));
    float size = 0.0034 / D, w = max(size, px);
    float e = size / w; e *= e;
    s += l.w * lampLevel(l.y) * e * (ss(w * 1.25, w * 0.55, a) * 26.0 + 0.22 * w * w / (a * a + w * w * 0.6));
  }
  return LAMP * s * (1.0 - vInfo.w);
}
`;

export const ballFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
${ornEnvGlsl}
#define ENV ornEnv
${brassGlsl}
in vec3 vP, vN, vL;
#ifdef USE_KEY_SHADOW
in vec4 vShadow;
#endif
layout(location = 0) out vec4 outColor;

void main(){
  vec3 V = normalize(uCam - vP), N = normalize(vN);
  float kind = vInfo.x, R = vBall.w, seed = vInfo.z;
  float lat = asin(clamp(vL.y, -1.0, 1.0)), lon = atan(vL.z, vL.x);
  if (kind < 1.5){
    // แก้วเป่า: ผนังบาง เห็นแสงสะท้อนทั้งผิวนอกและผิวในด้านหลัง ผิวเป็นคลื่นเล็กน้อยเพราะทำมือ
    float wob = 0.022;
    vec3 warp = vec3(sin(lon * 2.0 + seed * 9.0 + lat * 3.0), sin(lat * 4.0 + seed * 5.0), cos(lon * 3.0 - lat * 2.0 + seed * 7.0)) * wob;
    vec3 n1 = normalize(N + warp);
    float c1 = max(dot(n1, V), 0.0);
    vec3 r1 = reflect(-V, n1);
    float f1 = 2.0 * fres(0.043, c1) / (1.0 + fres(0.043, c1));
    float px = clamp(length(fwidth(r1)) * 0.7, 0.001, 0.4);
    vec3 col = f1 * (ornEnv(vP, r1, 0.004) + lampDots(vP, r1, px));

    float chord = 2.0 * R * max(dot(N, V), 0.0);
    vec3 p2 = vP - V * chord, n2 = normalize(vBall.xyz - p2 + warp * R * 1.6);
    vec3 r2 = reflect(-V, n2);
    float c2 = max(dot(n2, V), 0.0), f2 = 2.0 * fres(0.043, c2) / (1.0 + fres(0.043, c2));
    vec3 back = f2 * (ornEnv(p2, r2, 0.006) + lampDots(p2, r2, px * 1.4));

    // แก้วหนาขึ้นที่ขั้วล่างจากการเป่า
    float pole = ss(-1.15, -1.5, lat);
    float path = 1.0 / max(c1, 0.12) + pole * 5.0;
    vec3 T = kind < 0.5 ? exp(-vec3(0.034, 0.024, 0.030) * path) : exp(-vec3(0.62, 0.76, 0.98) * (0.70 + 0.30 * path));
    T *= 1.0 - f1;
    col += back * T * (kind < 0.5 ? 1.0 : 0.8);
    col += pole * f1 * 0.4 * uAmbTop;
    float a = 1.0 - dot(T, vec3(0.3, 0.5, 0.2));
    // ตอนเรียงเป็นหัวใจ: เปลวเล็กกลางลูก กับแสงที่วิ่งในเนื้อแก้วจนขอบสว่าง ตัวแก้วยังใส
    if (vVisL.x > 0.0){
      float k = 1.0 - c1, g = 12.0 * pow(c1, 110.0) + 0.42 * pow(c1, 12.0) + 0.045 + 0.95 * k * k * k;
      col += LAMP * vec3(1.0, 1.1, 1.2) * g * vVisL.x; a = min(1.0, a + vVisL.x * (0.05 + 0.3 * k * k));
    }
    outColor = vec4(col, a);
    return;
  }
  vec3 c;
  if (kind < 2.5){
    vec3 m = normalize(vec3(0, 1, 0) - N * N.y + 1e-4);
    gCard = 0.62;
    c = brushed(vP, N, V, m, lat * R, 0.17, 0.075) * vec3(1.06, 0.92, 0.66); // ทองเหลืองเก่า อุ่นกว่าฝาครอบ
    // ไฟประดับบนรอยปัด: เส้นยาวตามเมริเดียน
    vec3 t = cross(N, m);
    for (int k = 0; k < ${LAMPS_PER_ORNAMENT}; k++){
      vec4 l = texelFetch(uOrnLamp, ivec2(k, int(vInfo.y + 0.5)), 0);
      if (l.w <= 0.0) continue;
      vec3 v = l.xyz - vP; float d2 = dot(v, v); v *= inversesqrt(d2);
      float nl = dot(N, v); if (nl <= 0.0) continue;
      vec3 h = normalize(v + V); float hn = dot(h, N), hm = dot(h, m) / 0.20, ht = dot(h, t) / 0.045;
      c += LAMP * BRASS * (1.0 - vInfo.w) * l.w * lampLevel(l.y) * uLampPower / (d2 + 0.0002) * nl * exp(-(hm * hm + ht * ht) / (hn * hn)) * 5.5;
    }
  } else {
    // แก้วแดงเคลือบเงิน: สะท้อนลึกสีแดง มีผิวใสด้านนอก
    vec3 warp = vec3(sin(lon * 2.0 + seed * 9.0), sin(lat * 3.0 + seed * 5.0), cos(lon * 2.0 + seed * 7.0)) * 0.012;
    vec3 n = normalize(N + warp), r = reflect(-V, n);
    float cv = max(dot(n, V), 0.0), px = clamp(length(fwidth(r)) * 0.7, 0.001, 0.4), f = fres(0.045, cv);
    vec3 env = ornEnv(vP, r, 0.012), dots = lampDots(vP, r, px);
    vec3 red = mix(vec3(0.46, 0.0075, 0.0120), vec3(0.20, 0.002, 0.004), pow(1.0 - cv, 1.5));
    c = (env + dots * 0.5) * red * (1.0 - f) + ornEnv(vP, reflect(-V, N), 0.004) * f + dots * f;
    c += red * 0.030 * (uAmbTop * vVisL.w * 2.0 + LAMP * lampLevel(vP.y) * 0.5);
#ifdef MIRROR
    c = min(c, vec3(0.40, 0.03, 0.035)); // ไฮไลต์ขาวเมื่อพร่าบนพื้นจะกลายเป็นปื้นชมพู
#endif
  }
  // ลูกทึบรับแสงจากลูกแก้วข้าง ๆ
  if (vVisL.x > 0.0){ float k = 1.0 - max(dot(N, V), 0.0); c += vVisL.x * LAMP * (kind < 2.5 ? BRASS * vec3(0.9, 1.15, 1.6) : vec3(0.52, 0.025, 0.03)) * (0.10 + 1.1 * k * k * k); }
  outColor = vec4(c, 1.0);
}`;

// ------------------------------------------------------------------ โลหะชิ้นเล็ก: ฝาครอบ ลวด ขาตั้ง ดาว
export const metalVert = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
${swayGlsl}
${shadowOut}
#ifdef INSTANCED
in vec4 iPos; in vec4 iQuat; in vec4 iInfo;
#endif
in vec4 aMetal;  // ทิศขวางรอยปัด xyz, พิกัดข้ามรอยปัด
out vec3 vP, vN, vM; out vec4 vX;
vec3 qr(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main(){
  vec3 p = position, n = normal, m = aMetal.xyz;
  vX = vec4(aMetal.w, 1.0, 0.0, 0.0);
#ifdef INSTANCED
  p = iPos.xyz + qr(iQuat, p * iPos.w); n = qr(iQuat, n); m = qr(iQuat, m); vX.x *= iPos.w;
#endif
  vM = m;
  ${finish}
}`;

export const metalFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
uniform vec3 uTint;         // เทียบกับทองเหลือง
uniform float uSpread, uRough, uWarm, uFill;
uniform vec4 uGlow;         // จุดกำเนิดแสงใกล้ตัว (แกนดาว), ความแรง
uniform vec2 uStar;         // ความสว่างดาวเทียบปกติ, ลำแสง
uniform vec2 uBaseAO;       // รัศมี, ความสูง ของฐาน
in vec3 vP, vN, vM; in vec4 vX;
#ifdef USE_KEY_SHADOW
in vec4 vShadow;
#endif
layout(location = 0) out vec4 outColor;
vec3 metalEnv(vec3 p, vec3 d, float r){
  vec3 c = studioEnv(p, d, r);
  // เงาสะท้อนมวลต้นไม้และแสงอุ่นรอบตัวแบบประมาณ
  // แผ่นสะท้อนแสงหน้ากล้อง ให้โลหะมีน้ำหนักไล่เฉด ไม่ดำทึบ
  c += vec3(0.50, 0.49, 0.47) * uFill * ss(-0.1, 1.0, dot(d, normalize(vec3(-uBackDir.x, 0.35, -uBackDir.z))));
  return c + LAMP * uWarm * lampLevel(p.y) * (0.5 + 0.5 * noise2(d.xz * 5.0 + d.y * 3.0));
}
#define ENV metalEnv
${brassGlsl}
void main(){
  #ifdef MIRROR
  bool front = !gl_FrontFacing; // ภาพกลับหัวทำให้ด้านหน้าหลังสลับ
#else
  bool front = gl_FrontFacing;
#endif
  vec3 V = normalize(uCam - vP), N = normalize(front ? vN : -vN);
  vec3 m = normalize(vM - N * dot(vM, N) + 1e-5);
  // ชิ้นเล็กกว่าพิกเซล: ผิวโค้งจัดในหนึ่งพิกเซลเท่ากับผิวหยาบขึ้น ลวดจึงไม่เป็นเม็ด
  float curve = min(length(fwidth(N)) * 0.45, 0.55);
  vec3 c = brushed(vP, N, V, m, vX.x, uSpread, uRough + curve) * uTint;
  float sh = 1.0;
#ifdef USE_KEY_SHADOW
  sh = keyShadow(vShadow, gl_FragCoord.xy);
#endif
  if (uBaseAO.x > 0.0) c *= mix(0.35, 1.0, sh) * mix(0.25, 1.0, ss(0.0, uBaseAO.y, vP.y));
  if (uGlow.w > 0.0){
    vec3 g = uGlow.xyz - vP; float d2 = dot(g, g); g *= inversesqrt(d2);
    float nl = max(dot(N, g), 0.0); vec3 h = normalize(g + V);
    float lv = (lampLevel(uGlow.y) * uStar.x + uStar.y * 1.6) * uGlow.w * uLampPower / (d2 + 0.00006);
    c += LAMP * BRASS * uTint * lv * (nl * 0.10 + pow(max(dot(N, h), 0.0), 26.0) * 1.1 * step(0.0, dot(N, g)));
  }
  // จำกัดยอดความสว่างของโลหะ ขอบจึงไม่หยักหลัง tone mapping
  c = c / (1.0 + max(c.r, c.g) * (uGlow.w > 0.0 ? 0.42 : 0.16));
  outColor = vec4(c, 1.0);
}`;

/** ลวดแขวนและสายไฟ */
export const wireVert = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
${swayGlsl}
in vec4 aBase;   // กิ่ง, เฟล็กซ์, แสงดวงไฟที่คำนวณไว้, -
out vec3 vP, vN; out float vE;
void main(){
  vec3 p = sway(position, aBase.x, aBase.y); vP = p; vN = normal; vE = aBase.z * lampLevel(p.y) * uLampPower;
#ifdef MIRROR
  p.y = -p.y;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
export const wireFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
uniform vec3 uAlbedo; uniform float uBark;
in vec3 vP, vN; in float vE;
layout(location = 0) out vec4 outColor;
void main(){
  vec3 N = normalize(vN), V = normalize(uCam - vP), l = normalize(uLC[0] - vP);
  vec3 alb = uAlbedo;
  if (uBark > 0.0){
    float a = atan(N.z, N.x);
    float ring = noise2(vec2(a * 4.0 + 9.0, vP.y * 150.0)), patch_ = noise2(vec2(a * 2.2 + 4.0, vP.y * 26.0)), crack = noise2(vec2(a * 9.0 + 20.0, vP.y * 34.0));
    alb *= (0.35 + 0.5 * ring + 0.6 * patch_) * mix(0.45, 1.0, ss(0.25, 0.5, crack));
    N = normalize(N + vec3(0.0, ring - 0.5, 0.0) * 0.5);
  }
  float under = mix(0.10, 0.55, ss(0.42, 0.14, vP.y));
  vec3 c = alb * (uLI[0] * max(dot(N, l), 0.0) * 0.3183 * under + mix(uAmbLow, uAmbTop, N.y * 0.5 + 0.5) * under * 0.6);
  c += alb * LAMP * vE * 0.3183;
  c += pow(max(dot(N, normalize(l + V)), 0.0), 40.0) * 0.03 * uLI[0] * under * (1.0 - uBark);
#ifdef CAPTURE
  outColor = vec4(dot(alb * LAMP * vE, vec3(0.07, 0.2, 0.03)), 0.0, 0.0, 1.0);
#else
  outColor = vec4(c, 1.0);
#endif
}`;

// ------------------------------------------------------------------ หลอดไฟ
export const lampVert = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
${swayGlsl}
in vec4 iLamp;   // ตำแหน่ง, ความสว่าง
in vec4 iDir;    // ทิศหลอด, กิ่ง
in vec4 iMore;   // เฟล็กซ์, อุณหภูมิสี
in float aPart;  // 0 หลอด, 1 ขั้ว
uniform float uPixel, uBulbMin;
out vec3 vP, vN, vAxis; out vec4 vL;
void main(){
  vec3 y = iDir.xyz, x = normalize(cross(y, vec3(0.31, 0.2, 0.93))), z = cross(x, y);
  vec3 c = sway(iLamp.xyz, iDir.w, iMore.x);
  float d = length(uCam - c);
  // ไกลมากจนเล็กกว่าพิกเซล: ขยายให้พอเห็นแล้วลดความสว่างชดเชย ไฟจึงไม่กระพริบ
  float r = 0.0037, k = max(1.0, uPixel * d * uBulbMin / r);
  vec3 q = position * 1.36 * mix(k, min(k, 1.35), aPart);
  vec3 p = c + x * q.x + y * q.y + z * q.z;
  vN = x * normal.x + y * normal.y + z * normal.z; vP = p; vAxis = y;
  vL = vec4(iLamp.w * lampLevel(iLamp.y) / (k * k), iMore.y, aPart, position.y);
#ifdef MIRROR
  p.y = -p.y;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
export const lampFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
in vec3 vP, vN, vAxis; in vec4 vL;
layout(location = 0) out vec4 outColor;
void main(){
  vec3 V = normalize(uCam - vP), N = normalize(vN);
#ifdef CAPTURE
  outColor = vec4(0.0, 0.0, vL.z > 0.5 ? 0.0 : vL.x * 9.0, 1.0); return;
#endif
  float nv = max(dot(N, V), 0.0);
  vec3 env = studioEnv(vP, reflect(-V, N), 0.05);
  if (vL.z > 0.5){ outColor = vec4(vec3(0.004, 0.008, 0.005) + env * 0.05 + LAMP * vL.x * 0.05, 1.0); return; }
  // ไส้หลอดอยู่กลาง แก้วรอบนอกหรี่กว่า จึงอ่านออกว่าเป็นหลอด ไม่ใช่ก้อนแสง
  float along = ss(0.0008, 0.0030, vL.w) * ss(0.0112, 0.0066, vL.w);
  float core = pow(nv, 5.0) * mix(0.12, 1.0, along);
  vec3 hot = mix(lampColor(vL.y), vec3(1.0, 0.80, 0.50), 0.2 + 0.8 * core);
  vec3 c = hot * vL.x * (1.1 + 9.0 * nv * nv * nv * along + 120.0 * core);
  c += env * fres(0.05, nv) * 1.4 + vec3(0.010, 0.009, 0.007) * (1.0 - nv);
  outColor = vec4(c, 1.0);
}`;

/** แกนแก้วฝ้าของดาวยอด */
export const beadFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
uniform float uBead; uniform vec2 uStar;
in vec3 vP, vN, vM; in vec4 vX;
layout(location = 0) out vec4 outColor;
void main(){
  vec3 V = normalize(uCam - vP), N = normalize(vN); float nv = max(dot(N, V), 0.0);
  float lv = lampLevel(vP.y) * uStar.x + uStar.y * 2.2;
  vec3 c = mix(LAMP, vec3(1.0, 0.62, 0.32), sat(lv * 0.25)) * lv * (1.0 + uStar.y * 1.6) * uBead * mix(0.45, 1.0, nv);
  c += studioEnv(vP, reflect(-V, N), 0.35) * (0.10 + fres(0.04, nv)) + uAmbTop * 0.12;
  outColor = vec4(c, 1.0);
}`;
