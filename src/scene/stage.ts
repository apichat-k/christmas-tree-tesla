import * as THREE from 'three';
import { ballFrag, ballVert, beadFrag, lampFrag, lampVert, metalFrag, metalVert, wireFrag, wireVert } from '../shaders/objects';
import { depthFrag, needleFrag, needleVert, twigFrag, twigVert, lampLightGlsl, shootGlsl } from '../shaders/needles';
import { showLightGlsl, beamFrag, beamVert, flakeFrag, flakeVert, pillowFrag, pillowVert, ribbonFrag, ribbonVert } from '../shaders/effects';
import { backdropFrag, backdropVert, composeFrag, dofFrag, dofPreFrag, downFrag, finalFrag, floorFrag, floorVert, octFrag, quadVert, upFrag } from '../shaders/stage';
import { LIGHTS } from '../shaders/studio';
import { FLOOR_HALF, FLOOR_RES, KIND, LAMPS_PER_ORNAMENT, type TreeData } from '../tree/format';
import { swayGlsl } from '../shaders/studio';
import { BALL, type Drive } from '../show/show';
import { TUNE } from '../show/tuning';
import { flakeGeometry, LIGHT_BLEND, pillowGeometry, ribbonGeometry } from './effects';
import { capGeometry, collarGeometry, hookGeometry, lampGeometry, standGeometry, starGeometry, trunkGeometry, wireGeometry } from './geometry';
import { LOOK, type RectLight, type Shot } from './look';
import { NeedleField, shootTexture, twigGeometry } from './needles';
import type { Quality } from './quality';

type Uniforms = Record<string, THREE.IUniform>;
const Y = new THREE.Vector3(0, 1, 0);

/** ส่วนที่ขึ้นกับระดับคุณภาพ สร้างใหม่ได้ระหว่างใช้งาน */
interface Pipeline {
  q: Quality;
  main: THREE.Scene; reflect: THREE.Scene; shadow: THREE.Scene;
  field: NeedleField; reflectField: NeedleField; shadowField: NeedleField;
  shadowRT: THREE.WebGLRenderTarget;
  tiles: THREE.WebGLRenderTarget;
  materials: THREE.Material[];
  hand?: { rt: THREE.WebGLRenderTarget };
  hero: { scene: THREE.Scene; field: NeedleField; twig: THREE.BufferGeometry; rt: THREE.WebGLCubeRenderTarget; cube: THREE.CubeCamera; show: THREE.Scene };
  fx: { ribbon: THREE.Mesh[]; beam: THREE.Mesh; flakes: THREE.Mesh; pillow: THREE.Mesh; own: THREE.BufferGeometry[] };
}
interface Targets { w: number; h: number; hdr: THREE.WebGLRenderTarget; reflect: THREE.WebGLRenderTarget; down: THREE.WebGLRenderTarget[]; up: THREE.WebGLRenderTarget[]; dof: THREE.WebGLRenderTarget; dofPre: THREE.WebGLRenderTarget; comp?: THREE.WebGLRenderTarget }

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(26, 1, 0.05, 30);
  private spin = 0;
  /** แนวไล่ไฟ: ความสูง, ความนุ่ม, ค่าใต้แนว, ค่าเหนือแนว */
  private readonly wave = new THREE.Vector4(-1, 0.2, 1, 1);
  fade = 1;
  pixelScale = 1;
  /** ระยะโฟกัส (เมตร) */
  focus = 6;
  /** ข้อความจาก driver ถ้า shader ใช้ไม่ได้บนเครื่องนี้ */
  broken = '';
  readonly info = { triangles: 0, needles: 0, width: 0, height: 0 };

  private readonly U: Uniforms;
  private readonly geo: Record<string, THREE.BufferGeometry>;
  private readonly branchTex: THREE.DataTexture;
  private readonly balls: { hang: THREE.Vector3; r: number; kind: number; wire: number; branch: number; f: number; c: THREE.Vector3; q: THREE.Quaternion; vis: number[]; free: number; glow: number }[] = [];
  private readonly shadowCam = new THREE.PerspectiveCamera(33, 1, 1.5, 7);
  private readonly quadScene = new THREE.Scene();
  private readonly quad: THREE.Mesh;
  private readonly quadCam = new THREE.Camera();
  private readonly post: Record<'down' | 'up' | 'final' | 'oct' | 'dof' | 'dofPre' | 'compose', THREE.ShaderMaterial>;
  private pipe!: Pipeline;
  private targets?: Targets;
  private lastView = '';
  private lastShadow = '';
  /** มุมต้นตอนวาดภาพเงาที่ใช้อยู่ */
  private shadowSpin = 0;
  private count = 0;
  private lastHand = '';
  private readonly handCam = new THREE.PerspectiveCamera(104, 1, 0.12, 9);
  private fixed = false;
  private offset = '';

  constructor(private readonly canvas: HTMLCanvasElement, private readonly tree: TreeData, q: Quality) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(1);
    this.renderer.info.autoReset = false;
    this.renderer.debug.onShaderError = (gl, program) => { this.broken ||= `shader: ${(gl.getProgramInfoLog(program) || 'ใช้ไม่ได้').slice(0, 160)}`; };

    const tex = (data: Float32Array, w: number, h: number, fmt: THREE.PixelFormat = THREE.RGBAFormat, linear = false) => {
      const t = new THREE.DataTexture(data as Float32Array<ArrayBuffer>, w, h, fmt, THREE.FloatType);
      if (linear) t.minFilter = t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    };
    this.branchTex = tex(new Float32Array(tree.branches * 8), tree.branches, 2);
    // แผนที่พื้นเป็น half float เพื่อกรองเชิงเส้นได้บนทุกเครื่อง
    const half = new Uint16Array(FLOOR_RES * FLOOR_RES * 2);
    for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(tree.floor[i]!);
    const floorMap = new THREE.DataTexture(half, FLOOR_RES, FLOOR_RES, THREE.RGFormat, THREE.HalfFloatType);
    floorMap.minFilter = floorMap.magFilter = THREE.LinearFilter;
    floorMap.needsUpdate = true;

    const vec3s = () => Array.from({ length: LIGHTS }, () => new THREE.Vector3());
    this.U = {
      uLC: { value: vec3s() }, uLU: { value: vec3s() }, uLV: { value: vec3s() }, uLE: { value: vec3s() }, uLI: { value: vec3s() },
      uCam: { value: new THREE.Vector3() }, uBackDir: { value: new THREE.Vector3() },
      uAmbTop: { value: new THREE.Vector3(...LOOK.ambientTop) }, uAmbLow: { value: new THREE.Vector3(...LOOK.ambientLow) },
      uTime: { value: 0 }, uWave: { value: this.wave }, uLampPower: { value: LOOK.lampPower }, uPixel: { value: 0.001 }, uBulbMin: { value: 0.85 },
      uShoot: { value: shootTexture(tree) }, uBranch: { value: this.branchTex },
      uOrnLamp: { value: tex(tree.ornamentLamp, LAMPS_PER_ORNAMENT, tree.ornaments) },
      uFloorMap: { value: floorMap }, uFloorHalf: { value: FLOOR_HALF }, uLampFloor: { value: LOOK.lampFloor }, uSpin: { value: 0 },
      uShadow: { value: null }, uShadowMat: { value: new THREE.Matrix4() }, uShadowMatV: { value: new THREE.Matrix4() }, uShadowRadius: { value: 0.0075 },
      uTiles: { value: null }, uTileGrid: { value: new THREE.Vector2(6, 5) },
      uReflect: { value: null }, uReflectLod: { value: 1 }, uReflectTexel: { value: new THREE.Vector2() }, uInvViewProj: { value: new THREE.Matrix4() },
      uFront: { value: 0 }, uRoom: { value: 1 }, uStudio: { value: 1 }, uStar: { value: new THREE.Vector2(1, 0) }, uStarLight: { value: new THREE.Vector4(tree.star[0], tree.star[1] + 0.108, tree.star[2], 0) },
      uRibbon: { value: new THREE.Vector4() }, uCover: { value: 0 }, uHero: { value: null },
      uShadow2: { value: null }, uShadowMat2: { value: new THREE.Matrix4() },
      uFlake: { value: new THREE.Vector4() }, uFlakeLens: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
    };

    this.geo = {
      ball: new THREE.SphereGeometry(1, 64, 40), cap: capGeometry(), hook: hookGeometry(), capLean: capGeometry(true), hookLean: hookGeometry(true), star: starGeometry(), stand: standGeometry(), collar: collarGeometry(),
      trunk: trunkGeometry(tree), wire: wireGeometry(tree), lamp: lampGeometry(), bead: new THREE.SphereGeometry(0.0145, 28, 18),
      floor: new THREE.CircleGeometry(9, 96).rotateX(-Math.PI / 2), quad: new THREE.PlaneGeometry(2, 2),
    };
    this.geo.bead!.setAttribute('aMetal', new THREE.BufferAttribute(new Float32Array(this.geo.bead!.attributes.position!.count * 4), 4));
    this.setupInstances();

    this.quad = new THREE.Mesh(this.geo.quad);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    const pm = (frag: string, u: Uniforms) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: quadVert, fragmentShader: frag, uniforms: u, depthTest: false, depthWrite: false,
    });
    const N = () => ({ value: null }), T2 = () => ({ value: new THREE.Vector2() });
    this.post = {
      down: pm(downFrag, { uSrc: N(), uTexel: T2(), uFirst: { value: 0 } }),
      up: pm(upFrag, { uSrc: N(), uAdd: N(), uTexel: T2(), uMix: { value: 1 } }),
      final: pm(finalFrag, { uScene: N(), uBloom: N(), uExposure: { value: LOOK.exposure }, uBloomAmt: { value: LOOK.bloom }, uSeed: { value: 0 }, uGrain: { value: LOOK.grain }, uAspect: { value: 1 }, uFade: { value: 1 }, uDof: N(), uDofOn: { value: 0 } }),
      dof: pm(dofFrag.replace(/DOF_TAPS/g, '44'), { uSrc: N(), uSoft: N(), uDepth: N(), uTexel: T2(), uLens: { value: new THREE.Vector4() } }),
      dofPre: pm(dofPreFrag, { uSrc: N(), uDepth: N(), uTexel: T2(), uLens: { value: new THREE.Vector4() } }),
      oct: pm(octFrag, { uCube: N() }),
      compose: pm(composeFrag, { uScene: N(), uDof: N(), uDofOn: { value: 0 } }),
    };
    this.applyLights();
    this.setQuality(q);
  }

  // ------------------------------------------------------------ ของตกแต่งแบบ instanced
  private inst: Record<string, THREE.InstancedBufferGeometry> = {};
  private setupInstances() {
    const t = this.tree;
    for (let i = 0; i < t.ornaments; i++) {
      const o = t.ornament.subarray(i * 12, i * 12 + 12);
      this.balls.push({
        hang: new THREE.Vector3(o[0], o[1], o[2]), r: o[3]!, kind: o[4]!, wire: o[5]!, branch: o[6]!, f: o[7]!,
        c: new THREE.Vector3(), q: new THREE.Quaternion(), vis: [o[8]!, o[9]!, o[10]!, o[11]!], free: 0, glow: 0,
      });
    }
    const make = (src: THREE.BufferGeometry, n: number, names: string[]) => {
      const g = new THREE.InstancedBufferGeometry();
      for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
      g.setIndex(src.index);
      for (const k of names) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
      g.instanceCount = n;
      return g;
    };
    const solid = this.balls.filter((b) => b.kind >= KIND.brass).length;
    const I = ['iPos', 'iQuat', 'iInfo', 'iVis'];
    this.inst = {
      solid: make(this.geo.ball!, solid, I), glass: make(this.geo.ball!, this.balls.length - solid, I),
      cap: make(this.geo.cap!, this.balls.length, I), hook: make(this.geo.hook!, this.balls.length, I),
      heroBall: make(this.geo.ball!, 1, I), heroCap: make(this.geo.cap!, 1, I), heroHook: make(this.geo.hook!, 1, I),
    };
    // แบบหยาบใช้ข้อมูลรายลูกชุดเดียวกัน
    for (const k of ['cap', 'hook'] as const) { const g = make(this.geo[`${k}Lean`]!, this.balls.length, []); for (const n of I) g.setAttribute(n, this.inst[k]!.getAttribute(n)); this.inst[`${k}Lean`] = g; }
    const lamp = this.geo.lamp as THREE.InstancedBufferGeometry;
    const a = new Float32Array(t.lamps * 4), b = new Float32Array(t.lamps * 4), c = new Float32Array(t.lamps * 4);
    for (let i = 0; i < t.lamps; i++) for (let k = 0; k < 4; k++) { a[i * 4 + k] = t.lamp[i * 12 + k]!; b[i * 4 + k] = t.lamp[i * 12 + 4 + k]!; c[i * 4 + k] = t.lamp[i * 12 + 8 + k]!; }
    lamp.setAttribute('iLamp', new THREE.InstancedBufferAttribute(a, 4));
    lamp.setAttribute('iDir', new THREE.InstancedBufferAttribute(b, 4));
    lamp.setAttribute('iMore', new THREE.InstancedBufferAttribute(c, 4));
    lamp.instanceCount = t.lamps;
  }

  private updateBalls(camTree: THREE.Vector3, d: Drive) {
    const down = new THREE.Vector3(0, -1, 0), dir = new THREE.Vector3(), roll = new THREE.Quaternion();
    this.balls.forEach((b, i) => {
      const o = i * BALL, B = d.balls, x = Math.sin(B[o + 3]!), z = Math.sin(B[o + 4]!);
      dir.set(x, -Math.sqrt(Math.max(0.05, 1 - x * x - z * z)), z).normalize();
      b.q.setFromUnitVectors(down, dir);
      if (B[o + 5]) b.q.multiply(roll.setFromAxisAngle(Y, B[o + 5]!));
      b.c.set(0, -(b.wire + b.r * 1.225), 0).applyQuaternion(b.q);
      b.c.x += B[o]!; b.c.y += B[o + 1]!; b.c.z += B[o + 2]!;
      b.free = B[o + 6]!; b.glow = B[o + 7]!;
    });
    const write = (g: THREE.InstancedBufferGeometry, list: number[], hook = false) => {
      const [p, q, f, v] = ['iPos', 'iQuat', 'iInfo', 'iVis'].map((n) => g.getAttribute(n) as THREE.InstancedBufferAttribute);
      list.forEach((id, i) => {
        const b = this.balls[id]!;
        if (hook) {
          const top = new THREE.Vector3(0, b.r * 1.222, 0).applyQuaternion(b.q).add(b.c);
          p!.setXYZW(i, top.x, top.y, top.z, b.wire);
        } else p!.setXYZW(i, b.c.x, b.c.y, b.c.z, b.r);
        q!.setXYZW(i, b.q.x, b.q.y, b.q.z, b.q.w);
        f!.setXYZW(i, b.kind, id, (id * 0.618) % 1, b.free);
        v!.setXYZW(i, b.glow, 0, 0, b.vis[3]!);
      });
      for (const a of [p, q, f, v]) a!.needsUpdate = true;
    };
    const ids = this.balls.map((_, i) => i).filter((i) => i !== d.hero);
    const solid = ids.filter((i) => this.balls[i]!.kind >= KIND.brass);
    const glass = ids.filter((i) => this.balls[i]!.kind < KIND.brass);
    glass.sort((a, b) => this.balls[b]!.c.distanceToSquared(camTree) - this.balls[a]!.c.distanceToSquared(camTree));
    const I = this.inst;
    write(I.solid!, solid); I.solid!.instanceCount = solid.length;
    write(I.glass!, glass); I.glass!.instanceCount = glass.length;
    write(I.cap!, ids); I.cap!.instanceCount = I.capLean!.instanceCount = ids.length;
    write(I.hook!, ids, true); I.hook!.instanceCount = I.hookLean!.instanceCount = ids.length;
    if (d.hero >= 0) { write(I.heroBall!, [d.hero]); write(I.heroCap!, [d.hero]); write(I.heroHook!, [d.hero], true); }
  }

  // ------------------------------------------------------------ ไฟ
  readonly lights: RectLight[] = LOOK.lights.map((l) => ({ ...l, at: [...l.at], aim: [...l.aim], color: [...l.color] }) as RectLight);
  /** ไฟสตูดิโอถอยให้แสงที่เป็นตัวเอก 1 = ปกติ */
  private room = 1;
  /** 0 = ฉากเปิด เหลือแค่แสงขอบ */
  private studio = 1;
  private applyLights() {
    const s = this.studio, soft = 0.015 + 0.985 * s;
    this.U.uStudio!.value = s;
    this.U.uRoom!.value = this.room * (0.06 + 0.94 * s);
    (this.U.uAmbTop!.value as THREE.Vector3).set(...LOOK.ambientTop).multiplyScalar((0.35 + 0.65 * this.room) * soft);
    (this.U.uAmbLow!.value as THREE.Vector3).set(...LOOK.ambientLow).multiplyScalar((0.35 + 0.65 * this.room) * soft);
    const { uLC, uLU, uLV, uLE, uLI } = this.U as Record<string, { value: THREE.Vector3[] }>;
    const back = new THREE.Vector3(0.12, 0, -1).applyAxisAngle(Y, -this.spin).normalize();
    (this.U.uBackDir!.value as THREE.Vector3).copy(back);
    this.lights.forEach((l, i) => {
      const at = new THREE.Vector3(...l.at), n = new THREE.Vector3(...l.aim).sub(at).normalize();
      const u = new THREE.Vector3().crossVectors(Y, n).normalize(), v = new THREE.Vector3().crossVectors(n, u);
      // ไฟมืออยู่ใกล้ต้น shader จึงคิดระยะจริงจากจุดกำเนิด ไฟอื่นเทียบที่กลางต้น
      const d2 = i === 3 ? at.lengthSq() : at.clone().sub(new THREE.Vector3(0, 1, 0)).lengthSq();
      const E = (l.power * l.w * l.h) / d2;
      uLC!.value[i]!.copy(at).applyAxisAngle(Y, -this.spin);
      uLU!.value[i]!.copy(u).multiplyScalar(l.w / 2).applyAxisAngle(Y, -this.spin);
      uLV!.value[i]!.copy(v).multiplyScalar(l.h / 2);
      if (this.spin) uLV!.value[i]!.applyAxisAngle(Y, -this.spin);
      const dim = i === 0 ? this.room * s : i === 3 ? 1 : (0.4 + 0.6 * this.room) * (0.46 + 0.54 * s);
      uLE!.value[i]!.set(...l.color).multiplyScalar(l.power * dim);
      uLI!.value[i]!.set(...l.color).multiplyScalar(E * dim);
    });
    const hand = this.lights[3]!;
    if (hand.power > 0) {
      this.handCam.position.set(...hand.at);
      this.handCam.lookAt(0, 0.85, 0);
      this.handCam.updateMatrixWorld();
    }
    const key = this.lights[0]!;
    this.shadowCam.position.set(...key.at);
    this.shadowCam.lookAt(0, 1.02, 0);
    this.shadowCam.updateMatrixWorld();
    this.shadowCam.updateProjectionMatrix();
    const toTex = (cam: THREE.PerspectiveCamera) => new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse).multiply(new THREE.Matrix4().makeRotationY(this.shadowSpin));
    const m = toTex(this.shadowCam);
    if (hand.power > 0) (this.U.uShadowMat2!.value as THREE.Matrix4).copy(toTex(this.handCam));
    (this.U.uShadowMat!.value as THREE.Matrix4).copy(m);
    (this.U.uShadowMatV!.value as THREE.Matrix4).copy(m);
  }

  // ------------------------------------------------------------ สร้างตามคุณภาพ
  setQuality(q: Quality) {
    const old = this.pipe;
    const U = this.U, mats: THREE.Material[] = [];
    const mat = (vs: string, fs: string, defines: Record<string, string | number> = {}, extra: Uniforms = {}, opt: THREE.ShaderMaterialParameters = {}) => {
      const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, defines, uniforms: { ...U, ...extra }, ...opt });
      mats.push(m);
      return m;
    };
    const S = { USE_KEY_SHADOW: 1, SHADOW_TAPS: q.shadowTaps }, low: Record<string, number> = q.lamps3 ? {} : { LOW: 1 };
    const dbl = { side: THREE.DoubleSide };
    const main = new THREE.Scene(), reflect = new THREE.Scene(), shadow = new THREE.Scene();
    const groups = [main, reflect, shadow].map((s) => { const g = new THREE.Group(); s.add(g); return g; });
    const [gm, gr, gs] = groups as [THREE.Group, THREE.Group, THREE.Group];
    const add = (g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, order = 0, at?: THREE.Vector3) => {
      const o = new THREE.Mesh(geo, m);
      o.frustumCulled = false; o.renderOrder = order;
      if (at) o.position.copy(at);
      g.add(o);
      return o;
    };

    const field = new NeedleField(this.tree, q.tris, mat(needleVert, needleFrag, { ...S, ...low }, {}, dbl));
    const reflectField = new NeedleField(this.tree, 2, mat(needleVert, needleFrag, { MIRROR: 1, LOW: 1 }, {}, dbl));
    const shadowField = new NeedleField(this.tree, 2, mat(needleVert, depthFrag, { LOW: 1 }, {}, dbl));
    reflectField.fillAll(q.needles * 0.45, q.width * 1.5);
    shadowField.fillAll(Math.min(q.needles * 0.3, 300), 2.1);
    gm.add(field.group); gr.add(reflectField.group); gs.add(shadowField.group);

    const twigLow = twigGeometry(this.tree, 3, 1), twig = q.lean ? twigLow : twigGeometry(this.tree, 5, 3);
    add(gm, twig, mat(twigVert, twigFrag, S)); add(gr, twigLow, mat(twigVert, twigFrag, { MIRROR: 1 }, {}, dbl)); add(gs, twigLow, mat(twigVert, depthFrag, {}, {}, dbl));

    const bark = { uAlbedo: { value: new THREE.Vector3(0.105, 0.082, 0.064) }, uBark: { value: 1 } }, cord = { uAlbedo: { value: new THREE.Vector3(0.006, 0.015, 0.008) }, uBark: { value: 0 } };
    add(gm, this.geo.trunk!, mat(wireVert, wireFrag, {}, bark)); add(gr, this.geo.trunk!, mat(wireVert, wireFrag, { MIRROR: 1 }, bark, dbl)); add(gs, this.geo.trunk!, mat(wireVert, depthFrag, {}, bark, dbl));
    add(gm, this.geo.wire!, mat(wireVert, wireFrag, {}, cord));
    add(gm, this.geo.lamp!, mat(lampVert, lampFrag)); add(gr, this.geo.lamp!, mat(lampVert, lampFrag, { MIRROR: 1 }, {}, dbl));

    add(gm, this.inst.solid!, mat(ballVert, ballFrag)); add(gr, this.inst.solid!, mat(ballVert, ballFrag, { MIRROR: 1 }, {}, dbl)); add(gs, this.inst.solid!, mat(ballVert, depthFrag, {}, {}, dbl));
    const glass: THREE.ShaderMaterialParameters = {
      transparent: true, depthWrite: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    };
    add(gm, this.inst.glass!, mat(ballVert, ballFrag, {}, {}, glass), 20);

    const metal = (tint: [number, number, number], spread: number, rough: number, warm: number, x: Uniforms = {}, fill = 0.5) => ({
      uFill: { value: fill },
      uTint: { value: new THREE.Vector3(...tint) }, uSpread: { value: spread }, uRough: { value: rough }, uWarm: { value: warm },
      uGlow: { value: new THREE.Vector4() }, uBaseAO: { value: new THREE.Vector2() }, ...x,
    });
    const small = metal([1, 1, 1], 0.12, 0.08, 0.10);
    add(gm, (q.lean ? this.inst.capLean : this.inst.cap)!, mat(metalVert, metalFrag, { INSTANCED: 1 }, small, dbl), 5);
    const hookVert = metalVert.replace('vec3 p = position,', 'vec3 p = vec3(position.x / iPos.w, position.y <= 1.0 ? position.y : 1.0 + (position.y - 1.0) / iPos.w, position.z / iPos.w),'), hookU = metal([0.8, 0.85, 0.95], 0.1, 0.1, 0.06);
    add(gm, (q.lean ? this.inst.hookLean : this.inst.hook)!, mat(hookVert, metalFrag, { INSTANCED: 1 }, hookU), 5);

    const top = new THREE.Vector3(...this.tree.star); top.y += 0.108;
    const starU = metal([1.0, 1.0, 1.0], 0.24, 0.10, 0.02, { uGlow: { value: new THREE.Vector4(top.x, top.y, top.z, LOOK.starGlow) } }, 0.62);
    const lift = (src: string) => src.replace('vec3 p = position,', `vec3 p = position + vec3(${top.x.toFixed(5)}, ${top.y.toFixed(5)}, ${top.z.toFixed(5)}),`);
    // ดาววาดเฉพาะด้านหน้า ไม่งั้นหน้าหลังโผล่เป็นจุดสว่างตามขอบซี่
    add(gm, this.geo.star!, mat(lift(metalVert), metalFrag, {}, starU)); add(gr, this.geo.star!, mat(lift(metalVert), metalFrag, { MIRROR: 1 }, starU, dbl)); add(gs, this.geo.star!, mat(lift(metalVert), depthFrag, {}, starU, dbl));
    add(gm, this.geo.bead!, mat(lift(metalVert), beadFrag, {}, { uBead: { value: LOOK.bead } }));

    const standU = metal([0.17, 0.19, 0.26], 0.10, 0.10, 0.006, { uBaseAO: { value: new THREE.Vector2(0.15, 0.03) } });
    const collarU = metal([0.95, 0.95, 0.95], 0.12, 0.07, 0.012, { uBaseAO: { value: new THREE.Vector2(0.05, 0.01) } });
    for (const [g, u] of [[this.geo.stand!, standU], [this.geo.collar!, collarU]] as const) {
      add(gm, g, mat(metalVert, metalFrag, S, u, dbl)); add(gr, g, mat(metalVert, metalFrag, { MIRROR: 1 }, u, dbl)); add(gs, g, mat(metalVert, depthFrag, {}, u, dbl));
    }
    add(gm, this.geo.floor!, mat(floorVert, floorFrag, { ...S, SHADOW_TAPS: q.shadowTaps + 4, REFLECT_TAPS: q.reflectTaps, ...(q.handShadow ? { HAND_SHADOW: 1 } : {}) }), 8);
    add(gm, this.geo.quad!, mat(backdropVert, backdropFrag, {}, {}, { depthWrite: false }), 10);

    // ริบบิ้น ลำแสง หิมะ: ซ่อนไว้เมื่อไม่ใช้ จึงไม่กินแรงเลย
    const ribbonGeo = ribbonGeometry(q.hero > 200 ? 640 : 360), flakeGeo = flakeGeometry(q.flakes);
    const ribbon = [add(gm, ribbonGeo, mat(ribbonVert, ribbonFrag, {}, {}, LIGHT_BLEND), 21), add(gr, ribbonGeo, mat(ribbonVert, ribbonFrag, { MIRROR: 1 }, {}, LIGHT_BLEND), 21)];
    const beam = add(gm, this.geo.quad!, mat(beamVert, beamFrag, {}, {}, { ...LIGHT_BLEND, depthTest: false }), 23);
    const flakes = add(main, flakeGeo, mat(flakeVert, flakeFrag, {}, {}, LIGHT_BLEND), 24);
    const pillowGeo = pillowGeometry(this.tree, ...q.pillow);
    const pillow = add(gm, pillowGeo, mat(pillowVert(shootGlsl, lampLightGlsl + showLightGlsl, swayGlsl), pillowFrag, S), 2);
    for (const o of [...ribbon, beam, flakes, pillow]) o.visible = false;

    // ลูกแก้วในมือวาดหลังระยะชัดตื้น ฉากหลังที่มองทะลุแก้วจึงเบลอเหมือนภาพถ่ายจริง
    const show = new THREE.Scene(), gh = new THREE.Group();
    show.add(gh);
    add(gh, this.inst.heroCap!, mat(metalVert, metalFrag, { INSTANCED: 1 }, small, dbl), 5);
    add(gh, this.inst.heroHook!, mat(hookVert, metalFrag, { INSTANCED: 1 }, hookU), 5);
    add(gh, this.inst.heroBall!, mat(ballVert, ballFrag, { BRUSH: 12 }, {}, glass), 20);
    const scene = new THREE.Scene(), heroField = new NeedleField(this.tree, 2, mat(needleVert, needleFrag, { CAPTURE: 1, LOW: 1 }, {}, dbl));
    heroField.fillAll(q.needles * 0.2, 2.1);
    const heroTwig = twigGeometry(this.tree, 3, 1);
    scene.add(heroField.group);
    add(scene, heroTwig, mat(twigVert, twigFrag, { CAPTURE: 1 }, {}, dbl)); add(scene, this.geo.trunk!, mat(wireVert, wireFrag, { CAPTURE: 1 }, bark, dbl));
    add(scene, this.geo.lamp!, mat(lampVert, lampFrag, { CAPTURE: 1 }));
    const heroRT = new THREE.WebGLCubeRenderTarget(q.hero, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const cube = new THREE.CubeCamera(0.03, 8, heroRT);
    cube.coordinateSystem = this.renderer.coordinateSystem;
    cube.updateCoordinateSystem();

    const depthTexture = new THREE.DepthTexture(q.shadow, q.shadow, THREE.UnsignedIntType);
    depthTexture.compareFunction = THREE.LessEqualCompare;
    depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
    const shadowRT = new THREE.WebGLRenderTarget(q.shadow, q.shadow, { depthTexture, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    let hand: Pipeline['hand'];
    if (q.handShadow) {
      const size = q.shadow / 2, dt = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      dt.compareFunction = THREE.LessEqualCompare; dt.minFilter = dt.magFilter = THREE.LinearFilter;
      hand = { rt: new THREE.WebGLRenderTarget(size, size, { depthTexture: dt, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }) };
      this.renderer.initRenderTarget(hand.rt); // ผูกไว้ก่อน แม้ไฟมือยังไม่เคยเปิด
    }

    const grid = this.U.uTileGrid!.value as THREE.Vector2;
    const tiles = new THREE.WebGLRenderTarget(grid.x * q.tile, grid.y * q.tile, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });

    this.pipe = { q, main, reflect, shadow, field, reflectField, shadowField, shadowRT, tiles, materials: mats, hand, hero: { scene, field: heroField, twig: heroTwig, rt: heroRT, cube, show }, fx: { ribbon, beam, flakes, pillow, own: [ribbonGeo, flakeGeo, pillowGeo, twig, twigLow] } };
    U.uHero!.value = heroRT.texture; U.uShadow2!.value = hand?.rt.depthTexture ?? null;
    this.heroFaces = 0;
    this.lastView = this.lastShadow = this.lastHand = '';
    this.targets && this.freeTargets();
    if (old && !this.lost) this.disposePipe(old);
    this.lost = false;
    this.captured = false;
  }
  private disposePipe(p: Pipeline) {
    for (const f of [p.field, p.reflectField, p.shadowField]) f.dispose();
    p.materials.forEach((m) => m.dispose());
    p.shadowRT.depthTexture?.dispose(); p.shadowRT.dispose(); p.tiles.dispose();
    p.hand?.rt.depthTexture?.dispose(); p.hand?.rt.dispose();
    p.hero.field.dispose(); p.hero.twig.dispose(); p.hero.rt.dispose(); p.fx.own.forEach((g) => g.dispose());
  }
  private freeTargets() {
    const t = this.targets!;
    t.hdr.depthTexture?.dispose();
    [t.hdr, t.reflect, t.dof, t.dofPre, ...t.down, ...t.up].forEach((r) => r.dispose());
    t.comp?.dispose();
    this.targets = undefined;
  }

  // ------------------------------------------------------------ ภาพสะท้อนต้นไม้รอบลูกแก้ว
  private captured = false;
  private lost = false;
  private capture() { for (const _ of this.captureSteps()) { /* ทำรวดเดียวในเฟรมนี้ */ } }
  /** ถ่ายทีละลูกเพื่อให้หยุดพักระหว่างลูกได้ ค่าที่แก้ไว้ชั่วคราวถูกตั้งใหม่ทุกเฟรมอยู่แล้ว เลิกกลางคันจึงไม่เสียหาย */
  private *captureSteps(): Generator<Set<THREE.Material> | undefined> {
    const { q, tiles } = this.pipe, r = this.renderer, U = this.U;
    const scene = new THREE.Scene(), mats: THREE.Material[] = [];
    const mk = (vs: string, fs: string, x: Uniforms = {}, d: Record<string, number> = {}) => {
      const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, defines: { CAPTURE: 1, ...d }, uniforms: { ...U, ...x }, side: THREE.DoubleSide });
      mats.push(m); return m;
    };
    const field = new NeedleField(this.tree, 2, mk(needleVert, needleFrag, {}, { LOW: 1 }));
    scene.add(field.group);
    const twig = new THREE.Mesh(twigGeometry(this.tree, 3, 1), mk(twigVert, twigFrag));
    const trunk = new THREE.Mesh(this.geo.trunk, mk(wireVert, wireFrag, { uAlbedo: { value: new THREE.Vector3(0.105, 0.082, 0.064) }, uBark: { value: 1 } }));
    twig.frustumCulled = trunk.frustumCulled = false;
    scene.add(twig, trunk);

    const room = this.room, studio = this.studio;
    this.room = this.studio = 1; this.applyLights(); // ภาพสะท้อนเก็บที่แสงสตูดิโอเต็ม แล้วค่อยหรี่ใน shader
    const wave = this.wave.clone(), keepU = { front: U.uFront!.value as number, cover: U.uCover!.value as number, star: (U.uStarLight!.value as THREE.Vector4).w, rib: (U.uRibbon!.value as THREE.Vector4).w };
    const hand = (U.uLI!.value as THREE.Vector3[])[3]!, handWas = hand.clone();
    this.wave.set(-1, 0.1, 1, 1);
    U.uFront!.value = 0; U.uCover!.value = 0; (U.uStarLight!.value as THREE.Vector4).w = 0; (U.uRibbon!.value as THREE.Vector4).w = 0; hand.set(0, 0, 0);
    const rt = new THREE.WebGLCubeRenderTarget(q.tile, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const cam = this.U.uCam!.value as THREE.Vector3, keep = cam.clone(), pixel = U.uPixel!.value as number;
    U.uPixel!.value = 2 / q.tile;
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    const grid = U.uTileGrid!.value as THREE.Vector2;
    r.setRenderTarget(rt); field.fillAll(q.needles * 0.42, q.width * 1.35, { c: this.balls[0]!.c, r: 0.62 });
    yield r.compile(scene, this.camera) as Set<THREE.Material>;
    for (const [i, b] of this.balls.entries()) {
      field.fillAll(q.needles * 0.42, q.width * 1.35, { c: b.c, r: 0.62 });
      const cc = new THREE.CubeCamera(b.r * 1.02, 1.2, rt);
      cc.position.copy(b.c);
      cc.updateMatrixWorld(true);
      cam.copy(b.c);
      cc.update(r, scene);
      this.post.oct.uniforms.uCube!.value = rt.texture;
      const x = (i % grid.x) * q.tile, y = Math.floor(i / grid.x) * q.tile;
      tiles.viewport.set(x, y, q.tile, q.tile);
      tiles.scissor.set(x, y, q.tile, q.tile);
      tiles.scissorTest = true;
      this.blit(this.post.oct, tiles);
      yield undefined;
    }
    tiles.viewport.set(0, 0, tiles.width, tiles.height);
    tiles.scissorTest = false;
    r.autoClear = false;
    cam.copy(keep); U.uPixel!.value = pixel; this.wave.copy(wave);
    U.uFront!.value = keepU.front; U.uCover!.value = keepU.cover; (U.uStarLight!.value as THREE.Vector4).w = keepU.star; (U.uRibbon!.value as THREE.Vector4).w = keepU.rib; hand.copy(handWas);
    rt.dispose(); field.dispose(); twig.geometry.dispose(); mats.forEach((m) => m.dispose());
    U.uTiles!.value = tiles.texture;
    this.captured = true;
    this.room = room; this.studio = studio; this.applyLights();
  }

  // ------------------------------------------------------------ ภาพสะท้อนของลูกที่ลอยออกมา
  private heroFaces = 0;
  /** ถ่ายต้นไม้จากจุดที่ลูกแก้วลอยอยู่ ครั้งแรกครบหกด้าน จากนั้นเฟรมละด้าน */
  private mirror(at: { x: number; y: number; z: number }) {
    const { hero, q } = this.pipe, r = this.renderer, U = this.U;
    const cam = U.uCam!.value as THREE.Vector3, keep = cam.clone(), pixel = U.uPixel!.value as number, wave = this.wave.clone(), front = U.uFront!.value as number;
    cam.set(at.x, at.y, at.z);
    hero.cube.position.copy(cam);
    hero.cube.updateMatrixWorld(true);
    U.uPixel!.value = 2 / q.hero;
    this.wave.set(-1, 0.1, 1, 1); U.uFront!.value = 0;
    r.setClearColor(0x000000, 0);
    const first = this.heroFaces === 0, n = first ? 6 : 1;
    for (let k = 0; k < n; k++) {
      const face = this.heroFaces++ % 6;
      r.setRenderTarget(hero.rt, face);
      r.clear();
      r.render(hero.scene, hero.cube.children[face] as THREE.PerspectiveCamera);
    }
    cam.copy(keep); U.uPixel!.value = pixel; this.wave.copy(wave); U.uFront!.value = front;
  }

  // ------------------------------------------------------------ เฟรม
  private blit(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  /** ขนาดเรนเดอร์จริง: ตามพิกเซลจอแต่ไม่เกินเพดานของระดับคุณภาพ */
  private resize(): Targets {
    const { q } = this.pipe, dpr = window.devicePixelRatio || 1;
    const cw = this.canvas.clientWidth || innerWidth, ch = this.canvas.clientHeight || innerHeight;
    const k = Math.min(1, Math.sqrt((q.maxPixels * this.pixelScale) / (cw * ch * dpr * dpr)));
    const w = Math.max(2, Math.round(cw * dpr * k)), h = Math.max(2, Math.round(ch * dpr * k));
    if (this.targets && this.targets.w === w && this.targets.h === h) return this.targets;
    if (this.targets) this.freeTargets();
    this.renderer.setSize(w, h, false);
    const rt = (a: number, b: number, o: THREE.RenderTargetOptions = {}) =>
      new THREE.WebGLRenderTarget(Math.max(1, Math.round(a)), Math.max(1, Math.round(b)), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
    const down: THREE.WebGLRenderTarget[] = [], up: THREE.WebGLRenderTarget[] = [];
    for (let i = 1; i <= q.bloomLevels; i++) { down.push(rt(w / 2 ** i, h / 2 ** i)); if (i < q.bloomLevels) up.push(rt(w / 2 ** i, h / 2 ** i)); }
    this.lastView = '';
    Object.assign(this.info, { width: w, height: h });
    return (this.targets = {
      w, h, down, up, dof: rt(w / 2, h / 2), dofPre: rt(w / 2, h / 2, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
      hdr: rt(w, h, { samples: q.samples, depthBuffer: true, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }), reflect: rt(w * q.reflect, h * q.reflect, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
    });
  }

  /** คอมไพล์ shader ทุกตัวล่วงหน้า รวมเอฟเฟกต์ที่ยังไม่เคยแสดง ครั้งแรกที่เรียกจึงไม่สะดุด เบราว์เซอร์ที่คอมไพล์ขนานได้จะไม่บล็อกเฟรม */
  warm(): Set<THREE.Material> {
    const r = this.renderer, { main, reflect, hero, shadow } = this.pipe, t = this.resize();
    const jobs: [THREE.WebGLRenderTarget, THREE.Scene, THREE.Camera][] = [
      [t.hdr, main, this.camera], [t.reflect, reflect, this.camera], [t.hdr, hero.show, this.camera], [hero.rt, hero.scene, hero.cube.children[0] as THREE.Camera],
      [this.pipe.shadowRT, shadow, this.shadowCam],
    ];
    const mats = new Set<THREE.Material>();
    const go = (rt: THREE.WebGLRenderTarget | null, scene: THREE.Scene, cam: THREE.Camera) => { r.setRenderTarget(rt); for (const m of r.compile(scene, cam) as Set<THREE.Material>) mats.add(m); };
    for (const j of jobs) go(...j);
    for (const m of Object.values(this.post)) { this.quad.material = m; go(m === this.post.final ? null : t.hdr, this.quadScene, this.quadCam); }
    r.setRenderTarget(null);
    return mats;
  }

  /** เตรียมทุกอย่างให้พร้อมวาดโดยไม่แย่งเฟรมจากส่วนอื่นของหน้า: รอ shader แล้วถ่ายภาพสะท้อนทีละลูก */
  async prepare(d: Drive) {
    const compiled = async (mats: Set<THREE.Material>) => {
      const P = this.renderer.properties as { get(m: THREE.Material): { currentProgram?: { isReady(): boolean } } };
      for (const end = performance.now() + 30000; !this.lost && performance.now() < end; await new Promise((r) => setTimeout(r, 16))) {
        for (const m of mats) if (P.get(m).currentProgram?.isReady() !== false) mats.delete(m);
        if (!mats.size) return;
      }
    };
    this.apply(d);
    this.applyLights();
    this.updateBalls(new THREE.Vector3(0, 1, 6), d);
    await compiled(this.warm());
    if (this.lost || this.captured) return;
    const pipe = this.pipe;
    for (const mats of this.captureSteps()) {
      if (mats) await compiled(mats); else await new Promise((r) => setTimeout(r));
      if (this.lost || this.pipe !== pipe) return;
    }
  }

  /** ส่งสถานะการแสดงเข้า uniform */
  private apply(d: Drive) {
    const U = this.U, { fx } = this.pipe, c = d.cam;
    this.spin = d.spin;
    if (!this.fixed) this.point(0, c.y, 0, 0, c.pitch, c.distance, TUNE.view.fov, c.focus);
    this.wave.set(d.lamps.line, TUNE.lamps.soft, d.lamps.level, 0);
    U.uFront!.value = d.lamps.front;
    (U.uStar!.value as THREE.Vector2).set(d.star.gain, d.star.beam);
    // แสงที่ดาวทอดลงบนกิ่ง: ลำแสงเต็มที่ และวาบสั้น ๆ ตอนไฟไต่ถึงยอด
    const lit = d.lamps.line > this.tree.star[1] ? 1 : 0;
    (U.uStarLight!.value as THREE.Vector4).w = LOOK.starLight * (d.star.beam + Math.max(0, d.star.gain - 1.02) * 0.32 * lit);
    (U.uRibbon!.value as THREE.Vector4).set(d.ribbon.head, d.ribbon.tail, d.ribbon.phase, d.ribbon.on ? 1 : 0);
    U.uCover!.value = d.snow.cover;
    const h = this.lights[3]!;
    h.at = [d.hand.x, d.hand.y, d.hand.z]; h.aim = [0, d.hand.aimY, 0]; h.w = d.hand.w; h.h = d.hand.h; h.power = d.hand.power > 0.05 ? d.hand.power : 0;
    for (const m of fx.ribbon) m.visible = d.ribbon.on;
    const glow = d.star.beam + Math.max(0, d.star.gain - 1.02) * 0.22 * lit;
    fx.beam.visible = glow > 0.004;
    if (fx.beam.visible) (fx.beam.material as THREE.ShaderMaterial).uniforms.uStar = { value: new THREE.Vector2(d.star.gain, glow) };
    fx.flakes.visible = d.snow.fall > 0.004;
    fx.pillow.visible = d.snow.cover > 0.02;
    this.room = d.room; this.studio = d.studio;
    const w = this.canvas.clientWidth || innerWidth, hh = this.canvas.clientHeight || innerHeight, sx = Math.abs(d.shift.x) > 1e-4 ? d.shift.x : 0, sy = Math.abs(d.shift.y) > 1e-4 ? d.shift.y : 0;
    if (sx || sy) this.camera.setViewOffset(w, hh, -sx * w, sy * hh, w, hh); else if (this.camera.view?.enabled) this.camera.clearViewOffset();
    this.offset = `${sx.toFixed(4)},${sy.toFixed(4)}`;
    (U.uFlake!.value as THREE.Vector4).set(d.snow.fall, d.snow.driftX, d.snow.driftZ, d.time);
    (this.branchTex.image.data as unknown as Float32Array).set(d.bend);
    this.branchTex.needsUpdate = true;
  }

  render(d: Drive) {
    this.apply(d);
    const time = d.time;
    const { q, main, reflect, shadow, field, shadowRT } = this.pipe, r = this.renderer, U = this.U;
    const t = this.resize();
    r.info.reset();
    U.uTime!.value = time; U.uSpin!.value = this.spin;
    this.camera.aspect = t.w / t.h;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    // กิ่งไหวแรงเงาต้องไหวตาม นอกนั้นใช้ภาพเงาเดิมต่อได้  ระดับล่างวาดเงากับภาพสะท้อนสลับเฟรมกัน
    let stir = 0;
    for (let i = 0; i < this.tree.branches; i++) stir = Math.max(stir, d.bend[i * 4 + 3]!);
    const fresh = this.lastView === '', even = (this.count++ & 1) === 0, shadowKey = `${this.spin.toFixed(4)}|${stir > 0.0006 ? time : 0}`;
    const shade = shadowKey !== this.lastShadow && (!q.lean || even || fresh), mirror = !q.lean || !even || fresh;
    if (shade) this.shadowSpin = this.spin;
    this.applyLights();
    for (const s of [main, reflect, shadow, this.pipe.hero.show]) s.children[0]!.rotation.y = this.spin;

    const cam = U.uCam!.value as THREE.Vector3;
    cam.copy(this.camera.position).applyAxisAngle(Y, -this.spin);
    U.uPixel!.value = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / t.h;
    this.updateBalls(cam, d);

    const spinM = new THREE.Matrix4().makeRotationY(this.spin);
    const vp = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).multiply(spinM);
    (U.uInvViewProj!.value as THREE.Matrix4).copy(vp).invert();

    r.setClearColor(0x000000, 0);
    if (shade) {
      this.lastShadow = shadowKey;
      r.setRenderTarget(shadowRT); r.clear(); r.render(shadow, this.shadowCam);
    }
    U.uShadow!.value = shadowRT.depthTexture;
    if (this.pipe.hand && this.lights[3]!.power > 0) {
      const at = this.lights[3]!.at, key = `${shadowKey}|${at.map((v) => v.toFixed(3)).join()}`;
      if (key !== this.lastHand) { this.lastHand = key; r.setRenderTarget(this.pipe.hand.rt); r.clear(); r.render(shadow, this.handCam); }
    }
    if (!this.captured) this.capture();
    if (d.mirrorAt) this.mirror(d.mirrorAt); else this.heroFaces = 0;

    const viewKey = `${this.spin.toFixed(4)}|${this.camera.position.toArray().map((v) => v.toFixed(3)).join()}|${this.camera.quaternion.toArray().map((v) => v.toFixed(4)).join()}|${this.camera.fov}|${this.offset}`;
    // คัดกิ่งที่อยู่ในจอใหม่ทุกครั้งที่มุมเปลี่ยน งานนี้อยู่บน CPU ระดับล่างจึงทำเฟรมเว้นเฟรม
    if (viewKey !== this.lastView && (!q.lean || even || fresh)) {
      this.lastView = viewKey;
      field.fillView(vp, cam, U.uPixel!.value as number, q);
      this.info.needles = field.needlesDrawn;
    }

    // เงาสะท้อนบนพื้น: กล้องอยู่ใต้พื้น จึงกลับ y ของตำแหน่งตาให้แสงสะท้อนถูกทิศ
    if (mirror) { cam.y = -cam.y; r.setRenderTarget(t.reflect); r.clear(); r.render(reflect, this.camera); cam.y = -cam.y; }
    U.uReflect!.value = t.reflect.texture;
    U.uReflectLod!.value = 1.9 + Math.log2(t.reflect.height / 600);
    (U.uReflectTexel!.value as THREE.Vector2).set(1.6 / 1000 * (t.h / t.w), 1.6 / 1000);

    // ระยะชัดตื้นค่อย ๆ เข้ามาเมื่อกล้องใกล้กว่า 2.6 เมตร
    const near = Math.min(1, Math.max(0, (2.6 - this.focus) / 1.2));
    (U.uFlakeLens!.value as THREE.Vector3).set(this.focus, LOOK.aperture * near * t.h, U.uPixel!.value as number);
    this.camera.getWorldDirection(U.uFwd!.value as THREE.Vector3);
    r.setRenderTarget(t.hdr); r.clear(); r.render(main, this.camera);
    this.info.triangles = r.info.render.triangles;

    // bloom แบบไล่ระดับ บางมาก
    let src: THREE.Texture = t.hdr.texture, sw = t.w, sh = t.h;
    t.down.forEach((d, i) => {
      const u = this.post.down.uniforms;
      u.uSrc!.value = src; (u.uTexel!.value as THREE.Vector2).set(1 / sw, 1 / sh); u.uFirst!.value = i ? 0 : 1;
      this.blit(this.post.down, d);
      src = d.texture; sw = d.width; sh = d.height;
    });
    for (let i = t.up.length - 1; i >= 0; i--) {
      const u = this.post.up.uniforms;
      u.uSrc!.value = src; u.uAdd!.value = t.down[i]!.texture; (u.uTexel!.value as THREE.Vector2).set(1 / sw, 1 / sh); u.uMix!.value = 1;
      this.blit(this.post.up, t.up[i]!);
      src = t.up[i]!.texture; sw = t.up[i]!.width; sh = t.up[i]!.height;
    }
    const f = this.post.final.uniforms;
    if (near > 0) {
      for (const m of [this.post.dofPre, this.post.dof]) {
        const u = m.uniforms;
        u.uSrc!.value = t.hdr.texture; u.uDepth!.value = t.hdr.depthTexture;
        (u.uTexel!.value as THREE.Vector2).set(1 / t.w, 1 / t.h);
        (u.uLens!.value as THREE.Vector4).set(this.focus, LOOK.aperture * near * t.h, this.camera.near, this.camera.far);
      }
      this.blit(this.post.dofPre, t.dofPre);
      this.post.dof.uniforms.uSoft!.value = t.dofPre.texture;
      this.blit(this.post.dof, t.dof);
    }
    f.uDof!.value = t.dof.texture; f.uDofOn!.value = near;
    if (d.hero >= 0) {
      t.comp ??= new THREE.WebGLRenderTarget(t.w, t.h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      const u = this.post.compose.uniforms;
      u.uScene!.value = t.hdr.texture; u.uDof!.value = t.dof.texture; u.uDofOn!.value = near;
      this.blit(this.post.compose, t.comp);
      u.uScene!.value = t.comp.texture; u.uDofOn!.value = 0;
      r.setRenderTarget(t.hdr); r.clear();
      this.blit(this.post.compose, t.hdr);
      r.render(this.pipe.hero.show, this.camera);
      f.uDofOn!.value = 0;
    }
    f.uScene!.value = t.hdr.texture; f.uBloom!.value = src; f.uSeed!.value = (time * 7.13) % 1; f.uAspect!.value = t.w / t.h; f.uFade!.value = this.fade;
    f.uBloomAmt!.value = LOOK.bloom / t.up.length;
    this.blit(this.post.final, null);
  }

  private point(x: number, y: number, z: number, yaw: number, pitch: number, distance: number, fov: number, focus: number) {
    this.camera.fov = fov;
    this.camera.position.set(x + Math.sin(yaw) * Math.cos(pitch) * distance, y + Math.sin(pitch) * distance, z + Math.cos(yaw) * Math.cos(pitch) * distance);
    this.camera.position.y = Math.max(0.12, this.camera.position.y);
    this.camera.lookAt(x, y, z);
    this.focus = focus;
  }
  /** จัดมุมตามรายการใน look.ts (ใช้กับ ?view=) */
  frameShot(s: Shot, spin: number) {
    const target = new THREE.Vector3(...s.target);
    if (s.ornament !== undefined) target.add(this.ornament(s.ornament, spin));
    this.aim(target, s.yaw, s.pitch, s.distance, s.fov, s.focus);
  }
  /** ตรึงกล้องไว้ที่มุมถ่ายภาพ */
  aim(target: THREE.Vector3, yaw: number, pitch: number, distance: number, fov: number, focus = distance) {
    this.fixed = true;
    this.point(target.x, target.y, target.z, yaw, pitch, distance, fov, focus);
  }

  /** context หลุด: ทิ้งทุกอย่างที่ผูกกับ context เก่าทันที (ลบหลังกลับมาแล้วเบราว์เซอร์จะฟ้องว่าเป็นของคนละ context) */
  suspend() {
    if (this.targets) this.freeTargets();
    this.disposePipe(this.pipe);
    this.lost = true;
  }
  resume(q: Quality) { this.setQuality(q); }
  /** เลิกใช้ถาวร คืนหน่วยความจำให้ GPU */
  dispose() {
    if (!this.lost) { this.suspend(); this.renderer.forceContextLoss(); }
    this.renderer.dispose();
  }

  /** เวลาจริงที่ GPU ใช้ต่อเฟรม (รอจนวาดเสร็จ) ใช้เฉพาะตอนเลือกระดับคุณภาพ */
  timeFrame(d: Drive): number {
    const gl = this.renderer.getContext(), px = new Uint8Array(4), t0 = performance.now();
    this.render(d);
    this.renderer.setRenderTarget(null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return performance.now() - t0;
  }

  /** ตำแหน่งลูกแก้วในพิกัดโลกเมื่อต้นหมุนไป spin */
  ornament(i: number, spin: number) {
    const b = this.balls[i]!;
    return b.hang.clone().add(new THREE.Vector3(0, -(b.wire + b.r * 1.225), 0)).applyAxisAngle(Y, spin);
  }
}
