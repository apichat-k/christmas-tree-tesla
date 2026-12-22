import { studioGlsl } from './studio';

/** พื้นและฉากหลัง (พิกัดโลก แต่ค่าไฟส่งมาเป็นพิกัดต้นไม้ จึงแปลงจุดเข้าไปก่อน) */
export const floorVert = /* glsl */ `
out vec3 vT; out vec4 vClip;
void main(){ vT = position; vClip = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = vClip; }`;

export const floorFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
uniform sampler2D uReflect; uniform sampler2D uFloorMap;
uniform float uFloorHalf, uLampFloor; uniform mat4 uShadowMatV; uniform vec2 uReflectTexel;
uniform float uSpin, uReflectLod, uCover; uniform vec4 uStarLight;
#ifdef HAND_SHADOW
uniform highp sampler2DShadow uShadow2; uniform mat4 uShadowMat2;
#endif
in vec3 vT; in vec4 vClip;
layout(location = 0) out vec4 outColor;
void main(){
  vec3 p = vT; float r = length(p.xz);
  vec3 V = normalize(uCam - p);
  vec2 uv = p.xz / (uFloorHalf * 2.0) + 0.5;
  vec2 m = texture(uFloorMap, uv).rg;
  float inside = ss(1.0, 0.72, max(abs(uv.x - 0.5), abs(uv.y - 0.5)) * 2.0);
  float sky = mix(1.0, m.x, inside), lamp = m.y * inside;
  // เงาสัมผัสรอบฐาน
  float contact = ss(0.0, 0.10, r - 0.150);
  sky *= mix(0.08, 1.0, contact * contact);

  float sh = 1.0;
#ifdef USE_KEY_SHADOW
  sh = keyShadow(uShadowMatV * vec4(p, 1.0), gl_FragCoord.xy);
#endif
  // พิกัดคงที่กับพื้น ลายพื้นไม่หมุนตามต้น
  float cs = cos(uSpin), sn = sin(uSpin);
  vec2 w = vec2(cs * p.x + sn * p.z, -sn * p.x + cs * p.z);
  float wear = noise2(w * 3.1) * 0.55 + noise2(w * 9.7 + 3.0) * 0.3 + noise2(w * 31.0) * 0.15;
  vec3 alb = vec3(0.0270, 0.0258, 0.0244) * mix(0.8, 1.15, wear);
  vec3 lk = uLC[0] - p; float d2 = dot(lk, lk);
  vec3 c = alb * uLI[0] * (dot(uLC[0], uLC[0]) / d2) * (lk.y / sqrt(d2)) * sh * 0.3183 * ss(3.8, 0.4, r);
  // หิมะบาง ๆ บนพื้น เว้นใต้พุ่ม
  float dust = uCover > 0.0 ? ss(0.35, 0.95, uCover * mix(0.72, 1.12, wear)) * ss(0.35, 0.9, sky) * 0.55 : 0.0;
  alb = mix(alb, vec3(0.15, 0.155, 0.16), dust);
  c = mix(c, c * 5.0, dust);
  if (uLI[3].x > 0.0){
    vec3 h = uLC[3] - p; float h2 = dot(h, h), s2 = 1.0;
#ifdef HAND_SHADOW
    vec4 q = uShadowMat2 * vec4(p, 1.0); vec3 t = q.xyz / q.w;
    if (q.w > 0.0 && all(greaterThan(t.xy, vec2(0.0))) && all(lessThan(t.xy, vec2(1.0)))){
      float a2 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853; s2 = 0.0;
      for (int i = 0; i < 6; i++){ float f = (float(i) + 0.5) / 6.0, b = a2 + float(i) * 2.39996; s2 += texture(uShadow2, vec3(t.xy + vec2(cos(b), sin(b)) * sqrt(f) * 0.013, t.z - 0.0006)); }
      s2 /= 6.0;
    }
#endif
    c += alb * uLI[3] * dot(uLC[3], uLC[3]) / h2 * max(h.y, 0.0) / sqrt(h2) * s2 * 0.3183 * ss(3.4, 0.4, r);
  }
  if (uStarLight.w > 0.001) c += alb * vec3(0.80, 0.50, 0.255) * uStarLight.w * 0.9 / (r * r + 4.4) * mix(0.25, 1.0, sky * sky) * ss(1.35, 0.5, r);
  c += alb * uAmbTop * sky * 0.8;
  c += alb * LAMP * lamp * uLampPower * uLampFloor * 0.3183 * lampLevel(0.55) * mix(0.2, 1.0, contact);

  // เงาสะท้อน: พร่ามากขึ้นเมื่อสิ่งที่สะท้อนอยู่สูงจากพื้น
  vec2 suv = vClip.xy / vClip.w * 0.5 + 0.5;
  float a = ignF(gl_FragCoord.xy) * 6.28318;
  vec3 refl = vec3(0.0);
  for (int i = 0; i < REFLECT_TAPS; i++){
    float f = (float(i) + 0.5) / float(REFLECT_TAPS), an = a + float(i) * 2.39996;
    vec2 o = vec2(cos(an), sin(an) * 2.6) * sqrt(f) * uReflectTexel * mix(1.5, 6.0, wear);
    vec3 s = textureLod(uReflect, suv + o, max(uReflectLod + 1.2 * wear, 0.0)).rgb;
    refl += s * min(1.0, 1.8 / max(max(s.r, s.g), 1e-4)); // จำกัดความสว่างโดยไม่ทำให้สีเพี้ยน
  }
  refl /= float(REFLECT_TAPS);
  float F = fres(0.035, V.y);
  float polish = mix(1.7, 1.0, wear);
  c += refl * F * polish * (1.0 - dust);
  c += backdrop(reflect(-V, vec3(0, 1, 0))) * F * 0.8 * sky;

  // พื้นกลืนเข้ากับฉากหลังโดยไม่มีเส้นขอบฟ้า
  vec3 bd = backdrop(normalize(p - uCam));
  c = mix(c, bd, ss(0.7, 3.3, r));
  outColor = vec4(c, 1.0);
}`.replace('void main(){', 'float ignF(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }\nvoid main(){');

export const backdropVert = /* glsl */ `
out vec2 vNdc;
void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 0.99999, 1.0); }`;
export const backdropFrag = /* glsl */ `
precision highp float;
precision highp int;
${studioGlsl}
uniform mat4 uInvViewProj;
in vec2 vNdc;
layout(location = 0) out vec4 outColor;
void main(){
  vec4 f = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  outColor = vec4(backdrop(normalize(f.xyz / f.w - uCam)), 1.0);
}`;

// ------------------------------------------------------------------ หลังการเรนเดอร์
export const quadVert = /* glsl */ `
out vec2 vUv;
void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** ย่อแบบ 13 จุด ขั้นแรกถ่วงน้ำหนักตามความสว่างกันหลอดไฟกระพริบ */
export const downFrag = /* glsl */ `
precision highp float;
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uFirst;
in vec2 vUv; layout(location = 0) out vec4 outColor;
vec4 s(vec2 o){ vec3 c = min(texture(uSrc, vUv + o * uTexel).rgb, vec3(60.0)); float w = mix(1.0, 1.0 / (1.0 + max(c.r, c.g)), uFirst); return vec4(c * w, w); }
void main(){
  vec4 c = s(vec2(0)) * 0.125;
  c += (s(vec2(-1,-1)) + s(vec2(1,-1)) + s(vec2(-1,1)) + s(vec2(1,1))) * 0.125;
  c += (s(vec2(-2,-2)) + s(vec2(2,-2)) + s(vec2(-2,2)) + s(vec2(2,2))) * 0.03125;
  c += (s(vec2(-2,0)) + s(vec2(2,0)) + s(vec2(0,-2)) + s(vec2(0,2))) * 0.0625;
  outColor = vec4(c.rgb / c.w, 1.0);
}`;
export const upFrag = /* glsl */ `
precision highp float;
uniform sampler2D uSrc, uAdd; uniform vec2 uTexel; uniform float uMix;
in vec2 vUv; layout(location = 0) out vec4 outColor;
void main(){
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
    c += texture(uSrc, vUv + vec2(x, y) * uTexel).rgb * float((2 - abs(x)) * (2 - abs(y))) / 16.0;
  outColor = vec4(texture(uAdd, vUv).rgb * uMix + c, 1.0);
}`;

/** ระยะชัดตื้นแบบเลนส์ ใช้เฉพาะตอนเข้าใกล้ คำนวณครึ่งความละเอียด */
const cocGlsl = /* glsl */ `
uniform sampler2D uDepth; uniform vec4 uLens; // ระยะโฟกัส, ค่ารูรับแสง (พิกเซล), near, far
float viewDepth(vec2 uv){ float z = texture(uDepth, uv).r * 2.0 - 1.0; return 2.0 * uLens.z * uLens.w / (uLens.w + uLens.z - z * (uLens.w - uLens.z)); }
float maxCoc(){ return min(uLens.y * 1.1, 26.0); } // ฉากหลังไกลสุดเบลอไม่เกินนี้ จุดสุ่มจึงไม่เสียเปล่า
float cocOf(float d){ return min(uLens.y * abs(1.0 / uLens.x - 1.0 / d) * uLens.x, maxCoc()); }
`;
/** เตรียมภาพครึ่งความละเอียดที่มีเฉพาะส่วนนอกโฟกัส (คูณน้ำหนักไว้แล้ว) ของที่ชัดจึงไม่ฟุ้งเป็นขอบเรือง */
export const dofPreFrag = /* glsl */ `
precision highp float;
uniform sampler2D uSrc; uniform vec2 uTexel;
${cocGlsl}
in vec2 vUv; layout(location = 0) out vec4 outColor;
void main(){
  vec4 sum = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec2 uv = vUv + vec2(x, y) * 1.8 * uTexel;
    float q = cocOf(viewDepth(uv)), w = smoothstep(0.8, 4.0, q) * float((2 - abs(x)) * (2 - abs(y))) / 16.0;
    // ขอบแก้วที่เกือบอยู่ในโฟกัสสว่างจัด ถ้าไม่จำกัดจะฟุ้งเป็นวงรอบลูก
    vec3 s = texture(uSrc, uv).rgb; s *= min(1.0, mix(2.0, 40.0, smoothstep(5.0, 16.0, q)) / max(max(s.r, s.g), max(s.b, 1e-4)));
    // ดวงไฟนอกโฟกัสคงสีอุ่นไว้ ไม่ซีดเป็นขาว
    float l = dot(s, vec3(0.2126, 0.7152, 0.0722)); s = max(mix(vec3(l), s, 1.0 + 0.45 * smoothstep(0.6, 3.0, l)), 0.0);
    sum += vec4(s, 1.0) * w;
  }
  outColor = sum;
}`;
export const dofFrag = /* glsl */ `
precision highp float;
uniform sampler2D uSrc, uSoft; uniform vec2 uTexel;
${cocGlsl}
in vec2 vUv; layout(location = 0) out vec4 outColor;
void main(){
  float d0 = viewDepth(vUv), c0 = cocOf(d0);
  vec4 own = texture(uSoft, vUv);
  vec3 col = own.a > 0.05 ? own.rgb / own.a : min(texture(uSrc, vUv).rgb, vec3(4.0));
  float tot = 1.0, spread = c0, R = max(c0, 1.5);
  // หารัศมีที่ต้องใช้จริงตรงนี้ก่อน (ของตัวเอง หรือของข้างหน้าที่ฟุ้งมาทับ) จุดสุ่มจึงถี่พอ ไม่เห็นเป็นวงซ้อน
  for (int j = 0; j < 14; j++){
    float r = maxCoc() * sqrt((float(j) + 0.5) / 14.0), a = float(j) * 2.39996323 + 1.0;
    float d = viewDepth(vUv + vec2(cos(a), sin(a)) * r * uTexel), c = cocOf(d);
    if (d < d0) R = max(R, min(c, c * smoothstep(0.7, 1.0, c / r) + 1.5));
  }
  float lod = clamp(log2(R * 1.77 / sqrt(float(DOF_TAPS))) + 0.2, 0.0, 2.6);
  for (int i = 1; i <= DOF_TAPS; i++){
    float r = R * sqrt(float(i) / float(DOF_TAPS)), a = float(i) * 2.39996323;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uTexel;
    float d = viewDepth(uv), c = cocOf(d);
    if (d > d0) c = min(c, c0 * 2.0);
    // เบลอกว้าง จุดสุ่มจะห่างกัน จึงอ่านจาก mip ที่หยาบกว่า ดวงไฟนอกโฟกัสเป็นวงเรียบ
    vec4 s = textureLod(uSoft, uv, lod);
    float m = clamp(c - r + 1.5, 0.0, 1.0) * step(0.05, s.a);
    col += mix(col / tot, s.rgb / max(s.a, 0.05), m); tot += 1.0;
    if (d < d0) spread = max(spread, c * m);
  }
  outColor = vec4(col / tot, spread);
}`;

/** วางภาพลงอีกผืน พร้อมผสมระยะชัดตื้น ใช้ก่อนวาดลูกแก้วในมือทับ */
export const composeFrag = /* glsl */ `
precision highp float;
uniform sampler2D uScene, uDof; uniform float uDofOn;
in vec2 vUv; layout(location = 0) out vec4 outColor;
void main(){
  vec3 c = texture(uScene, vUv).rgb;
  if (uDofOn > 0.0){
    vec4 d = vec4(0.0); vec2 tx = 1.0 / vec2(textureSize(uDof, 0));
    tx *= clamp(texture(uDof, vUv).a * 0.17, 1.0, 5.0); // วงเบลอกว้าง กรองซ้ำให้ช่องว่างระหว่างจุดสุ่มเรียบ
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) d += texture(uDof, vUv + vec2(x, y) * tx) * float((2 - abs(x)) * (2 - abs(y))) / 16.0;
    c = mix(c, d.rgb, smoothstep(1.4, 4.0, d.a) * uDofOn);
  }
  outColor = vec4(c, 1.0);
}`;

export const finalFrag = /* glsl */ `
precision highp float;
uniform sampler2D uScene, uBloom, uDof;
uniform float uDofOn;
uniform float uExposure, uBloomAmt, uSeed, uGrain, uAspect, uFade;
in vec2 vUv; layout(location = 0) out vec4 outColor;

/** PCG2D: สุ่มคุณภาพดี ไม่เห็นลายทอในโทนมืด */
vec2 rnd(uvec2 v){ v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; return vec2(v) * (1.0 / 4294967296.0); }

/** AgX (Troy Sobotka) สูตรประมาณของ Benjamin Wrensch: ไฮไลต์ไล่สู่ขาวแบบฟิล์ม สีไม่แตก */
vec3 agx(vec3 v){
  const mat3 A = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  v = A * max(v, vec3(1e-9));
  v = clamp((log2(v) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 x2 = v * v, x4 = x2 * x2;
  v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232;
  return v;
}
vec3 look(vec3 v){
  v = pow(max(v, 0.0), vec3(1.30));
  return mix(vec3(dot(v, vec3(0.2126, 0.7152, 0.0722))), v, 1.24);
}
vec3 agxOut(vec3 v){
  const mat3 B = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  return clamp(B * v, 0.0, 1.0); // ค่าที่ได้เข้ารหัสแบบจอแล้ว
}
void main(){
  vec3 c = texture(uScene, vUv).rgb;
  if (uDofOn > 0.0){ vec4 d = vec4(0.0); vec2 tx = 1.0 / vec2(textureSize(uDof, 0));
    tx *= clamp(texture(uDof, vUv).a * 0.17, 1.0, 5.0); // วงเบลอกว้าง กรองซ้ำให้ช่องว่างระหว่างจุดสุ่มเรียบ
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) d += texture(uDof, vUv + vec2(x, y) * tx) * float((2 - abs(x)) * (2 - abs(y))) / 16.0;
    c = mix(c, d.rgb, smoothstep(1.4, 4.0, d.a) * uDofOn); }
  vec3 b = texture(uBloom, vUv).rgb;
  c = mix(c, b, uBloomAmt);
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
  c *= 1.0 - 0.30 * smoothstep(0.35, 1.15, length(q));
  c *= uExposure * uFade;
  vec3 o = agxOut(look(agx(c)));
  // เกรนฟิล์มบางมากในโทนมืด ช่วยกันแถบสีไปพร้อมกัน
  vec2 rn = rnd(uvec2(gl_FragCoord.xy) + uvec2(uSeed * 4096.0, uSeed * 7919.0));
  float tri = rn.x + rn.y - 1.0, l = dot(o, vec3(0.3, 0.6, 0.1));
  o += tri * (uGrain * (1.0 - 0.7 * l) + 1.0 / 255.0);
  outColor = vec4(o, 1.0);
}`;

/** รวมหกด้านของ cube เป็นไทล์ octahedral หนึ่งช่อง */
export const octFrag = /* glsl */ `
precision highp float;
uniform samplerCube uCube;
in vec2 vUv; layout(location = 0) out vec4 outColor;
void main(){
  vec2 e = vUv * 2.0 - 1.0;
  vec3 d = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
  if (d.y < 0.0) d.xz = (1.0 - abs(d.zx)) * vec2(d.x >= 0.0 ? 1.0 : -1.0, d.z >= 0.0 ? 1.0 : -1.0);
  outColor = texture(uCube, normalize(d));
}`;
