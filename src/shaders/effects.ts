import { studioGlsl } from './studio';

/** ทางเดินริบบิ้นรอบต้น ใช้ทั้งวาดตัวริบบิ้นและคำนวณแสงที่ตกบนใบ (พิกัดต้นไม้) */
export const ribbonGlsl = /* glsl */ `
uniform vec4 uRibbon;   // หัว, หาง, มุมเริ่ม, เปิด
const float RIB_TURNS = 3.6;
const float RIB_Y0 = 0.36, RIB_Y1 = 1.98;
float ribRadius(float u){ float y = mix(RIB_Y0, RIB_Y1, u); return max(0.74 - 0.30 * y, 0.03) + 0.055 + 0.014 * sin(u * 31.0 + uTime * 1.1); }
vec3 ribbonAt(float u){
  float a = uRibbon.z + 6.2831853 * RIB_TURNS * u, r = ribRadius(u);
  return vec3(sin(a) * r, mix(RIB_Y0, RIB_Y1, u) + 0.014 * sin(u * 61.0 - uTime * 2.1), cos(a) * r);
}
float ribbonOn(float u){ return ss(uRibbon.y - 0.03, uRibbon.y + 0.09, u) * ss(uRibbon.x + 0.004, uRibbon.x - 0.02, u); }
`;

/** แสงชั่วคราวที่ตกบนใบ: ริบบิ้นกับดาวยอด คืนค่าด้านหน้าและด้านหลังใบ */
export const showLightGlsl = /* glsl */ `
${ribbonGlsl}
uniform vec4 uStarLight; // ตำแหน่งดาว, ความแรง
vec2 facing(float e, float c){ return e * vec2(max(c, 0.0) * 0.85 + 0.15 * max(c + 0.5, 0.0), max(-c, 0.0) * 0.85 + 0.15 * max(0.5 - c, 0.0)); }
vec2 showLight(vec3 p, vec3 n, vec4 v, float c0){
  vec2 e = vec2(0.0);
  if (uStarLight.w > 0.001){
    vec3 d = uStarLight.xyz - p; float r2 = dot(d, d); vec3 w = d * inversesqrt(r2);
    e += facing(uStarLight.w / (r2 + 0.12) * ss(-0.05, 0.75, c0 + dot(v.xyz, w)), dot(n, w));
  }
  if (uRibbon.w > 0.5){
    float at = (p.y - RIB_Y0) / (RIB_Y1 - RIB_Y0), th = (atan(p.x, p.z) - uRibbon.z) / 6.2831853;
    float u = (th + floor(RIB_TURNS * at - th + 0.5)) / RIB_TURNS;
    if (u > 0.0 && u < 1.0){
      vec3 d = ribbonAt(u) - p; float r2 = dot(d, d) + 0.0012; vec3 w = d * inversesqrt(r2);
      float head = 1.0 + 1.6 * ss(0.10, 0.0, uRibbon.x - u);
      e += facing(0.085 * head * ribbonOn(u) / (r2 * (1.0 + r2 * 30.0)) * mix(0.35, 1.0, ss(0.0, 0.6, c0 + dot(v.xyz, w))), dot(n, w));
    }
  }
  return e;
}
`;

// ------------------------------------------------------------------ ริบบิ้นแสง: ผ้าซาตินบางเรืองจากใน
export const ribbonVert = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
${ribbonGlsl}
in vec2 aRib;    // ตามยาว 0–1, ขวาง −1..1
out vec3 vP, vN; out vec2 vUv;
void main(){
  float u = mix(max(uRibbon.y - 0.03, 0.0), min(uRibbon.x, 1.0), aRib.x);
  vec3 c = ribbonAt(u), t = normalize(ribbonAt(u + 0.0012) - ribbonAt(u - 0.0012));
  vec3 outw = normalize(vec3(c.x, 0.0, c.z)), up = normalize(cross(t, outw));
  if (up.y < 0.0) up = -up;
  // ผ้าพลิ้วพลิกตัวไปตามทาง ปลายหัวเรียวแหลม
  float tw = 0.75 * sin(u * 39.0 - uTime * 1.3) + 0.35 * sin(u * 83.0 + uTime * 2.2);
  vec3 across = up * cos(tw) + outw * sin(tw);
  float w = 0.0165 * ss(-0.001, 0.07, uRibbon.x - u) * ss(-0.03, 0.05, u - uRibbon.y) * ss(0.0, 0.05, u);
  vec3 p = c + across * aRib.y * w;
  vP = p; vN = normalize(cross(t, across)); vUv = vec2(u, aRib.y);
#ifdef MIRROR
  p.y = -p.y;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
export const ribbonFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
${ribbonGlsl}
in vec3 vP, vN; in vec2 vUv;
layout(location = 0) out vec4 outColor;
void main(){
  vec3 V = normalize(uCam - vP); float nv = abs(dot(normalize(vN), V));
  float on = ribbonOn(vUv.x), head = ss(0.09, 0.0, uRibbon.x - vUv.x), y = vUv.y, px = max(fwidth(y), 1e-3);
  // หางสลายเป็นเส้นด้าย ไม่จางทั้งแผ่น
  float fray = ss(0.0, 0.16, vUv.x - uRibbon.y + 0.02), thread = noise2(vec2(y * 9.0 + 3.0, vUv.x * 55.0));
  on *= ss(thread * 0.95 - 0.12, thread * 0.95 + 0.12, fray);
  // เส้นใยนำแสงทอในผ้าโปร่ง แสงวิ่งไปตามเส้นไม่พร้อมกัน เฉลี่ยพลังงานเมื่อเส้นเล็กกว่าพิกเซล
  float fib = 0.0;
  for (int k = 0; k < 5; k++){
    float at = -0.88 + float(k) * 0.44, edge = k == 0 || k == 4 ? 1.0 : 0.34, wd = 0.075;
    float line = ss(wd + px, max(wd - px, 0.0), abs(y - at)) * min(1.0, 2.0 * wd / px + 0.35);
    float run = pow(0.5 + 0.5 * sin(vUv.x * 42.0 - uTime * 5.0 + float(k) * 1.9), 6.0);
    fib += line * edge * (0.55 + 1.5 * run);
  }
  vec3 silk = vec3(1.0, 0.34, 0.075) * (0.16 + 0.55 * pow(nv, 2.0));
  vec3 col = silk + LAMP * vec3(1.0, 1.08, 1.25) * fib * 3.4 + vec3(1.0, 0.56, 0.24) * head * head * 9.0;
  outColor = vec4(col * on, on * 0.42);
}`;

// ------------------------------------------------------------------ ลำแสงจากดาว
export const beamVert = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
uniform vec4 uStarLight; uniform vec2 uStar;
out vec3 vP; out vec3 vSide;
void main(){
  // แผ่นตั้งผ่านแกนต้น หันหาผู้ชมเสมอ กว้างขึ้นตามกรวยแสง
  vec3 toCam = normalize(vec3(uCam.x, 0.0, uCam.z)); vSide = vec3(toCam.z, 0.0, -toCam.x);
  float t = 0.5 - position.y * 0.5, h = uStarLight.y;
  vP = vec3(uStarLight.x, mix(h + 0.45, 0.0, t), uStarLight.z) + vSide * position.x * (0.42 + h * t * 0.55);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
}`;
export const beamFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
uniform vec4 uStarLight; uniform vec2 uStar;
in vec3 vP; in vec3 vSide;
layout(location = 0) out vec4 outColor;
void main(){
  vec3 rd = normalize(vP - uCam), ax = vec3(-vSide.z, 0.0, vSide.x);
  float drop = max(uStarLight.y - vP.y, 0.0), R = 0.05 + drop * 0.60, sum = 0.0;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < 14; i++){
    float s = ((float(i) + jit) / 14.0 * 2.0 - 1.0) * R;
    vec3 q = vP + rd * s, d = q - uStarLight.xyz; float r2 = dot(d, d), r = sqrt(r2);
    float c = -d.y / r;
    // เหลี่ยมของดาวแบ่งแสงเป็นลำ ๆ หมุนช้ามาก
    float az = atan(d.x, d.z) + uTime * 0.10;
    float shaft = 0.16 + 1.7 * pow(0.5 + 0.5 * sin(az * 8.0 + 1.3 * sin(az * 3.0)), 5.0);
    float cone = ss(0.856, 0.955, c);
    // ส่วนที่อยู่หลังหรือในพุ่มไม้มองไม่เห็น
    float tree = max(0.74 - 0.30 * q.y, 0.05) * 0.86, rad = length(q.xz);
    float seen = mix(1.0, ss(-0.05, 0.12, s < 0.0 ? rad - tree * 0.4 : rad - tree), step(q.y, 2.0));
    sum += cone * shaft * seen / (r2 + 0.05) * exp(-r * 0.35);
  }
  float a = uStar.y * sum / 14.0 * R * 2.0 * 0.26 * ss(0.0, 0.35, vP.y);
  // แสงฟุ้งรอบดาวจากฝ้าของเลนส์ จางเร็ว
  vec3 q0 = vP - uStarLight.xyz; float g = length(vec2(dot(q0, vSide), q0.y));
  a += uStar.y * (0.0016 / (g * g + 0.0010) + 0.10 * exp(-g * 9.0)) * ss(0.42, 0.12, g);
  outColor = vec4(vec3(1.0, 0.66, 0.34) * a, 0.0);
}`;

// ------------------------------------------------------------------ หิมะที่กำลังตก (พิกัดโลก)
export const flakeVert = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
in vec4 aSeed;
uniform vec4 uFlake;     // ปริมาณ, ลอยตามลม x z, เวลา
uniform vec3 uFlakeLens; // ระยะโฟกัส, ความเบลอ (px), พิกเซลที่ระยะ 1 เมตร
uniform vec3 uFwd;
out vec2 vQ; out vec4 vC;
void main(){
  vQ = position.xy; vC = vec4(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (aSeed.w > uFlake.x) return;
  float t = uFlake.w, h = fract(aSeed.w * 97.0 + aSeed.x * 13.0), h2 = fract(aSeed.y * 71.0 + aSeed.z * 29.0);
  vec3 box = vec3(4.6, 3.4, 5.6);
  vec3 p = aSeed.xyz * box;
  p.y -= t * mix(0.26, 0.62, h);
  p.xz += uFlake.yz * mix(0.7, 1.2, h2) + vec2(sin(t * mix(0.5, 1.1, h2) + h * 40.0), cos(t * mix(0.4, 0.9, h) + h2 * 40.0)) * 0.10;
  // กล่องหิมะตามกล้องไป วนกลับมาเรื่อย ๆ จำนวนเกล็ดจึงคงที่
  vec3 c = cameraPosition + uFwd * 3.0;
  p = mod(p - c + box * 0.5, box) + c - box * 0.5;
  float d = dot(p - cameraPosition, uFwd);
  if (d < 0.22 || p.y < 0.0) return;
  float r = mix(0.0016, 0.0042, h * h), px = uFlakeLens.z * d;
  float blur = min(uFlakeLens.y * abs(1.0 - uFlakeLens.x / d) , 26.0) * px;
  float R = max(r, px * 0.8) + blur, a = min(1.0, r * r / (R * R) * 1.5) * mix(0.35, 0.9, h2);
  // แสงข้างนุ่ม แสงหลังทะลุเกล็ด และแสงอุ่นเมื่อผ่านใกล้ต้น
  float rad = length(p.xz), tree = max(0.74 - 0.30 * p.y, 0.05);
  vec3 light = uLI[0] * 0.085 + (uLI[1] + uLI[2]) * 0.055 + uLI[3] * 0.09 + uAmbTop * 0.5;
  light += LAMP * lampLevel(p.y) * 0.55 * exp(-max(rad - tree, 0.0) * 7.0) * step(p.y, 2.1);
  a *= ss(0.4, 1.7, d) * ss(0.0, 0.06, p.y) * ss(uFlake.x, uFlake.x - 0.12, aSeed.w);
  vC = vec4(light * a, a);
  vec3 vp = (viewMatrix * vec4(p, 1.0)).xyz; vp.xy += position.xy * R * vec2(1.0, 1.35); // เบลอตามทางที่ตกเล็กน้อย
  gl_Position = projectionMatrix * vec4(vp, 1.0);
}`;
export const flakeFrag = /* glsl */ `
precision highp float;
in vec2 vQ; in vec4 vC;
layout(location = 0) out vec4 outColor;
void main(){ float r = length(vQ); outColor = vC * (1.0 - smoothstep(0.1, 1.0, r)); }`;

// ------------------------------------------------------------------ หิมะที่กองบนกิ่ง: หมอนหิมะนูนตามแนวยอดกิ่ง
export const pillowVert = (shoot: string, lampLight: string, sway: string) => /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
${sway}
${shoot}
${lampLight}
uniform float uCover; uniform mat4 uShadowMatV;
in vec2 aP;      // ตามยอด 0–1, ขวาง −1..1
out vec3 vP, vN, vL; out vec4 vV; out vec4 vS; out vec4 vShadow;
float lump(vec2 q){ return noise2(q) * 0.62 + noise2(q * 2.3 + 7.0) * 0.38; }
void main(){
  vec4 t0 = T(0), t1 = T(1), t2 = T(2), v = T(3), t4 = T(4), t9 = T(9);
  float seed = t4.w, L = t0.w, s = mix(0.02, 1.06, aP.x), y = aP.y;
  vec3 dir = t1.xyz, up = t2.xyz, right = cross(dir, up);
  vec3 axis = t0.xyz + dir * s * L + up * t2.w * s * s * L;
  vec3 tan_ = normalize(dir + up * 2.0 * t2.w * s);
  vec3 U = normalize(mix(up, vec3(0.0, 1.0, 0.0), 0.62)); U = normalize(U - tan_ * dot(U, tan_));
  vec3 R = cross(tan_, U);
  float c0 = mix(v.w, t4.x, clamp(s, 0.0, 1.0)), sky = ss(0.10, 0.72, c0 + v.y) * ss(0.25, 0.7, U.y);
  vec2 q = vec2(s * L * 95.0 + seed * 61.0, y * 1.7 + seed * 17.0);
  float patchy = 0.70 * noise2(vec2(s * L * 38.0 + seed * 91.0, seed * 7.0)) + 0.30 * fract(seed * 5.7);
  vec4 hot = T(5); vec3 hd = hot.xyz - axis;
  float warm = 0.5 * lampLevel(hot.y) * exp(-dot(hd, hd) * 1100.0);
  float amt = ss(patchy * 0.62, patchy * 0.62 + 0.42, uCover * 1.25 * sky - warm);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vP = vN = vL = vec3(0.0); vV = vec4(0.0); vS = vec4(0.0); vShadow = vec4(0.0);
  if (uCover * sky < 0.02) return;
  // ปลายมน ขอบยุบหายเข้าไประหว่างใบ
  float ends = sqrt(max(ss(0.0, 0.22, aP.x) * ss(1.0, 0.80, aP.x), 0.0)), g = sqrt(amt) * ends;
  float W = 0.0155 * mix(1.0, 0.62, s) * g * mix(0.72, 1.22, lump(vec2(q.x * 0.6, y > 0.0 ? 1.0 : 5.0)));
  float H = 0.0125 * g * mix(0.45, 1.35, lump(q * vec2(0.8, 1.0)));
  float dome = sqrt(max(1.0 - y * y, 0.0));
  // ขอบล่างไม่เท่ากัน ย้อยลงตามซอกใบ
  float hem = (1.0 - dome) * (0.0015 + 0.0085 * lump(vec2(q.x * 2.1, y > 0.0 ? 3.0 : 9.0)));
  vec3 off = R * y * W + U * (0.0035 + H * dome - hem - 0.0045 * (1.0 - g));
  vec3 p = axis + off, moved = sway(p, t1.w, mix(t4.y, t4.z, clamp(s, 0.0, 1.0)));
  float dx = lump(q * vec2(0.8, 1.0) + vec2(0.25, 0.0)) - lump(q * vec2(0.8, 1.0) - vec2(0.25, 0.0));
  vec3 n = normalize(U * (dome + 0.25) + R * y * 1.1 - tan_ * dx * 1.1);
  vP = moved; vN = n; vS = vec4(amt * ends, y, s * L, seed);
  vec3 lk = normalize(uLC[0] - p);
  vV = vec4(ss(0.02, 0.62, c0 + dot(v.xyz, lk)), ss(0.02, 0.62, c0 + dot(v.xyz, normalize(uLC[1] - p))), ss(0.02, 0.62, c0 + dot(v.xyz, normalize(uLC[2] - p))), max(c0 + 0.45 * dot(v.xyz, n), 0.0));
  float dom = 0.0; vec3 dd = n;
  vec2 e = lampOne(T(5), p, n, dd, dom) + lampOne(T(6), p, n, dd, dom);
  vL = LAMP * min((e.x + e.y * 0.5) * uLampPower, 1.6) + LAMP * showLight(p, n, v, c0).x + uLI[3] * ss(0.02, 0.62, c0 + dot(v.xyz, normalize(uLC[3] - p))) * dot(uLC[3], uLC[3]) / dot(uLC[3] - p, uLC[3] - p) * max(dot(n, normalize(uLC[3] - p)) * 0.8 + 0.2, 0.0);
  vShadow = uShadowMatV * vec4(moved + n * 0.004 + lk * 0.006, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(moved, 1.0);
}`;
export const pillowFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
in vec3 vP, vN, vL; in vec4 vV; in vec4 vS; in vec4 vShadow;
layout(location = 0) out vec4 outColor;
void main(){
  // เนื้อหิมะเป็นเม็ดละเอียด ขอบขาดเป็นก้อนเล็ก ๆ ไม่เรียบเหมือนผ้า
  vec3 g = vP * 420.0; float px = length(fwidth(g));
  float grain = noise2(g.xz + g.y * 0.7) - 0.5, fine = noise2(g.zy * 2.3 + g.x) - 0.5, keep = ss(2.2, 0.5, px);
  vec2 m = vec2(vS.z * 270.0 + vS.w * 91.0, vS.y * 2.6 + vS.w * 37.0); float mx = length(fwidth(m));
  float clump = mix(0.5, noise2(m) * 0.65 + noise2(m * 2.7 + 5.0) * 0.35, ss(1.6, 0.4, mx));
  float body = min(vS.x * 1.5, (1.0 - abs(vS.y)) * 1.6);
  if (body < 0.02 + 0.52 * clump + 0.20 * grain * keep) discard;
  vec3 V = normalize(uCam - vP), N = normalize(normalize(vN) + vec3(grain, fine, -grain) * 0.9 * keep + (clump - 0.5) * vec3(1.1, 0.3, -0.9));
  float sh = keyShadow(vShadow, gl_FragCoord.xy);
  vec3 c = vec3(0.0);
  float vis[3] = float[3](vV.x * mix(0.15, 1.0, sh), vV.y, vV.z);
  for (int i = 0; i < 3; i++){
    vec3 l = uLC[i] - vP; float r2 = dot(l, l); l *= inversesqrt(r2);
    // แสงซึมในเนื้อหิมะ ขอบเงาจึงนุ่มและอมฟ้าเล็กน้อย
    vec3 w = max((vec3(dot(N, l)) + vec3(0.22, 0.27, 0.36)) / 1.3, 0.0);
    c += uLI[i] * vis[i] * dot(uLC[i], uLC[i]) / r2 * w * 0.3183 * (i == 0 ? 1.0 : 0.55);
  }
  c += mix(uAmbLow * 2.5, uAmbTop * vec3(0.95, 1.0, 1.1), N.y * 0.5 + 0.5) * vV.w + vL * 0.3183;
  c *= mix(0.5, 1.0, ss(0.15, 0.9, body)) * (0.86 + 0.28 * clump); // ขอบกับซอกมืดกว่า เห็นเป็นก้อนมีความหนา
  outColor = vec4(c * vec3(0.43, 0.445, 0.46), 1.0);
}`;
