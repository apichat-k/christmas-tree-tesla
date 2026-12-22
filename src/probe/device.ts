/** ข้อมูลเครื่องและเบราว์เซอร์ อ่านอย่างเดียว ไม่ส่งออกไปไหน */

export interface DeviceFacts {
  viewport: string;
  dpr: number;
  physical: string;
  screen: string;
  chromium: string;
  ua: string;
  cores: string;
  refreshHz: number;
  gl: GlFacts;
}

export interface GlFacts {
  webgl2: boolean;
  gpu: string;
  maxTexture: number;
  samples: number;
  floatTarget: boolean;
  timerQuery: boolean;
  workerWebgl2: boolean;
}

export function readGl(): GlFacts {
  const none: GlFacts = {
    webgl2: false, gpu: 'ไม่ทราบ', maxTexture: 0, samples: 0, floatTarget: false, timerQuery: false, workerWebgl2: false,
  };
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return none;
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const facts: GlFacts = {
    webgl2: true,
    gpu: String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    samples: gl.getParameter(gl.MAX_SAMPLES),
    floatTarget: !!gl.getExtension('EXT_color_buffer_float'),
    timerQuery: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
    workerWebgl2: typeof OffscreenCanvas !== 'undefined' && !!new OffscreenCanvas(1, 1).getContext('webgl2'),
  };
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return facts;
}

async function chromiumVersion(): Promise<string> {
  const uaData = (navigator as { userAgentData?: { getHighEntropyValues(h: string[]): Promise<{ fullVersionList?: { brand: string; version: string }[] }> } }).userAgentData;
  if (uaData) {
    try {
      const { fullVersionList } = await uaData.getHighEntropyValues(['fullVersionList']);
      const c = fullVersionList?.find((b) => b.brand === 'Chromium');
      if (c) return c.version;
    } catch { /* ใช้ UA แทน */ }
  }
  return /Chrom(?:e|ium)\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? 'ไม่ใช่ Chromium';
}

function refreshRate(): Promise<number> {
  return new Promise((resolve) => {
    const t: number[] = [];
    const tick = (now: number) => {
      t.push(now);
      if (t.length < 50) return requestAnimationFrame(tick);
      const d = t.slice(1).map((v, i) => v - t[i]!).sort((a, b) => a - b);
      resolve(Math.round(1000 / d[d.length >> 1]!));
    };
    requestAnimationFrame(tick);
  });
}

export function readViewport() {
  const dpr = window.devicePixelRatio;
  return {
    viewport: `${innerWidth}×${innerHeight}`,
    dpr: Math.round(dpr * 1000) / 1000,
    physical: `${Math.round(innerWidth * dpr)}×${Math.round(innerHeight * dpr)}`,
    screen: `${screen.width}×${screen.height}`,
  };
}

export async function readDevice(): Promise<DeviceFacts> {
  const mem = (navigator as { deviceMemory?: number }).deviceMemory;
  return {
    ...readViewport(),
    chromium: await chromiumVersion(),
    ua: navigator.userAgent,
    cores: `${navigator.hardwareConcurrency} คอร์${mem ? `, RAM ≥ ${mem} GB` : ''}`,
    refreshHz: await refreshRate(),
    gl: readGl(),
  };
}
