/**
 * แสงสตูดิโอที่ทุกพื้นผิวใช้ร่วมกัน คำนวณในพิกัดของต้นไม้ (หมุนไฟกลับแทนการหมุนใบเข็มทุกใบ)
 * softbox เป็นสี่เหลี่ยมจริงในฉาก แสงสะท้อนบนแก้วจึงคมที่ทุกความละเอียดโดยไม่ต้องมี HDRI
 */
export const LIGHTS = 4;

export const studioGlsl = /* glsl */ `
#define LIGHTS ${LIGHTS}
#define PI 3.14159265
uniform vec3 uLC[LIGHTS];   // กึ่งกลาง softbox
uniform vec3 uLU[LIGHTS];   // ครึ่งความกว้าง
uniform vec3 uLV[LIGHTS];   // ครึ่งความสูง
uniform vec3 uLE[LIGHTS];   // ความสว่างผิว softbox
uniform vec3 uLI[LIGHTS];   // แสงที่ตกถึงกลางต้น
uniform vec3 uCam;
uniform vec3 uBackDir;      // ทิศฉากหลังที่สว่างสุด
uniform vec3 uAmbTop, uAmbLow;
uniform float uTime;
uniform vec4 uWave;         // แนวไล่ไฟ: ความสูง, ความนุ่ม, ค่าใต้แนว, ค่าเหนือแนว
uniform float uLampPower;
uniform float uFront;        // แนวไฟกำลังไต่ขึ้น 0–1
uniform float uStudio;       // ไฟสตูดิโอทั้งชุด 0 = เหลือแค่แสงขอบ
uniform float uRoom;         // ไฟสตูดิโอหรี่ลงเมื่อมีแสงอื่นเป็นตัวเอก

// smoothstep มาตรฐานไม่รับประกันผลเมื่อ a > b จึงนิยามเอง
float ss(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
vec2 ss(vec2 a, vec2 b, vec2 x){ vec2 t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float sat(float x){ return clamp(x, 0.0, 1.0); }
float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash11(i), hash11(i + 1.0), f); }
float noise2(vec2 x){ vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }

/** ระดับไฟประดับ 0–1 ตามความสูง */
float lampLevel(float y){
  float l = mix(uWave.z, uWave.w, ss(uWave.x - uWave.y, uWave.x + uWave.y, y));
  // หัวแนวไฟสว่างเกินชั่วครู่ เหมือนไส้หลอดเพิ่งร้อน
  float d = (y - uWave.x + 0.17) * 4.2;
  return l * (1.0 + uFront * 1.15 * max(1.0 - d * d, 0.0));
}
/** 2200–2700K ในพื้นที่สี linear sRGB */
vec3 lampColor(float w){ return mix(vec3(1.0, 0.39, 0.075), vec3(1.0, 0.49, 0.155), w); }
const vec3 LAMP = vec3(1.0, 0.415, 0.095);

/** ฉากหลังไร้รอยต่อ: มืด มีแสงวงกว้างจาง ๆ หลังต้น */
vec3 backdrop(vec3 d){
  float side = dot(d.xz, uBackDir.xz) / max(length(d.xz), 1e-3);
  float a = acos(clamp(side, -1.0, 1.0));
  float glow = exp(-a * a * 13.0) * exp(-pow(d.y - 0.02, 2.0) * 20.0);
  return vec3(0.0030, 0.0029, 0.0028) + vec3(0.0300, 0.0283, 0.0258) * glow * (0.35 + 0.65 * uRoom) * (0.55 + 0.45 * uStudio);
}

/** ภาพสตูดิโอที่มองจากจุด p ไปทิศ d ใช้กับผิวสะท้อนทุกชนิด */
vec3 studioEnv(vec3 p, vec3 d, float rough){
  vec3 c = backdrop(d) * (d.y < 0.0 ? 0.55 : 1.0);
  // ผ้ากรองแสงเหนือฉาก สว่างนุ่มเฉพาะด้านบน
  c += uAmbTop * 1.5 * ss(0.45 - rough, 0.95, d.y);
  for (int i = 0; i < LIGHTS; i++){
    if (uLE[i].x <= 0.0) continue;
    vec3 n = cross(uLU[i], uLV[i]);
    float t = dot(uLC[i] - p, n) / dot(d, n);
    if (t <= 0.0) continue;
    vec3 q = p + d * t - uLC[i];
    float lu = length(uLU[i]), lv = length(uLV[i]);
    vec2 uv = vec2(dot(q, uLU[i]) / (lu * lu), dot(q, uLV[i]) / (lv * lv));
    vec2 soft = vec2(0.035) + rough * t * vec2(1.0 / lu, 1.0 / lv);
    vec2 e = ss(vec2(1.0) + soft, vec2(1.0) - min(soft, vec2(0.98)), abs(uv));
    // ผ้ากระจายแสงจริงสว่างกลางกว่าขอบ
    float hot = mix(1.0, 0.5, sat(dot(uv, uv) * 0.6));
    c += uLE[i] * e.x * e.y * hot / ((1.0 + soft.x * 0.55) * (1.0 + soft.y * 0.55));
  }
  return c;
}

vec3 fres(vec3 f0, float c){ float k = 1.0 - sat(c); float k2 = k * k; return f0 + (1.0 - f0) * k2 * k2 * k; }
float fres(float f0, float c){ float k = 1.0 - sat(c); float k2 = k * k; return f0 + (1.0 - f0) * k2 * k2 * k; }

/** เงา key light แบบขอบนุ่ม */
#ifdef USE_KEY_SHADOW
uniform highp sampler2DShadow uShadow;
uniform mat4 uShadowMat;
uniform float uShadowRadius;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float keyShadow(vec4 sc, vec2 frag){
  vec3 s = sc.xyz / sc.w;
  if (any(lessThan(s.xy, vec2(0.0))) || any(greaterThan(s.xy, vec2(1.0)))) return 1.0;
  float a0 = ign(frag) * 6.2831853, r = 0.0;
  for (int i = 0; i < SHADOW_TAPS; i++){
    float f = (float(i) + 0.5) / float(SHADOW_TAPS);
    float a = a0 + float(i) * 2.3999632;
    r += texture(uShadow, vec3(s.xy + vec2(cos(a), sin(a)) * sqrt(f) * uShadowRadius, s.z));
  }
  return r / float(SHADOW_TAPS);
}
#endif
`;

/** กิ่งไหว: ทุกอย่างที่ติดกับกิ่ง (ใบ หลอดไฟ สาย ลูกแก้ว) ขยับด้วยฟังก์ชันเดียวกัน */
export const swayGlsl = /* glsl */ `
uniform highp sampler2D uBranch; // แถว 0: ปลายกิ่ง xyz (เมตร) + การสั่น, แถว 1: กลางกิ่ง xyz
vec3 sway(vec3 p, float branch, float f){
  int i = int(branch + 0.5);
  vec4 b = texelFetch(uBranch, ivec2(i, 0), 0);
  vec3 m = texelFetch(uBranch, ivec2(i, 1), 0).xyz;
  float k = f * f * (1.6 - 0.6 * f);
  float ph = branch * 1.7 + f * 7.0;
  vec3 fl = vec3(sin(uTime * 2.3 + ph + p.z * 9.0), sin(uTime * 2.9 + ph * 1.3 + p.x * 11.0), cos(uTime * 2.1 + ph + p.x * 8.0));
  // ลมแรง ใบสั่นถี่ขึ้น
  float gust = ss(0.0006, 0.004, b.w);
  if (gust > 0.0) fl = mix(fl, vec3(sin(uTime * 13.0 + ph * 3.0 + p.z * 31.0), sin(uTime * 17.0 + ph * 2.3 + p.x * 27.0), cos(uTime * 15.0 + ph * 2.7 + p.y * 29.0)), gust * 0.75);
  return p + b.xyz * k + m * (2.2 * f * f * (1.0 - f)) + fl * b.w * k;
}
`;
