// Real-time WebGL2 dual-slice 2D Navier-Stokes combustion fluid solver.
// Tuned for sharp, multi-tongue, chaotic, non-repeating campfire shapes with dark gaps,
// tapered curling tips, detached flame wisps, wind lean, and water/steam cooling.
import * as THREE from "three";

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm2(vec2 p) {
  float s = 0.0;
  float a = 0.55;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = p * 2.07 + vec2(13.1, 7.7);
    a *= 0.5;
  }
  return s;
}
vec2 curlNoise2D(vec2 p) {
  float e = 0.02;
  float n1 = vnoise(p + vec2(0.0, e)) - vnoise(p - vec2(0.0, e));
  float n2 = vnoise(p + vec2(e, 0.0)) - vnoise(p - vec2(e, 0.0));
  return vec2(n1, -n2) / (2.0 * e);
}
`;

const SLICE_HELPER_GLSL = /* glsl */ `
vec2 sliceBounds(vec2 uv) {
  return uv.x < 0.5 ? vec2(0.0, 0.5) : vec2(0.5, 1.0);
}
vec2 clampSliceUv(vec2 uv, vec2 bounds, vec2 texel) {
  return vec2(
    clamp(uv.x, bounds.x + texel.x * 0.5, bounds.y - texel.x * 0.5),
    clamp(uv.y, texel.y * 0.5, 1.0 - texel.y * 0.5)
  );
}
vec3 sliceLocal(vec2 uv) {
  float sid = step(0.5, uv.x);
  float lx = (uv.x - sid * 0.5) * 2.0;
  return vec3(lx, uv.y, sid);
}
`;

// 1) Velocity advection + balanced buoyancy + strong multi-scale curl turbulence + wind
const VEL_ADVECT_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVel;
uniform sampler2D uField; // r: temp, g: fuel, b: soot, a: smoke/steam
uniform vec2 uTexel;
uniform float uDt;
uniform float uTime;
uniform float uSeed;
uniform float uBuoyancy;
uniform float uTurbAmp;
uniform vec2 uWind;     // x: slice0 wind, y: slice1 wind
uniform float uBurst;
uniform vec2 uBurstPos;
${NOISE_GLSL}
${SLICE_HELPER_GLSL}

void main() {
  vec2 b = sliceBounds(vUv);
  vec3 loc = sliceLocal(vUv);
  vec2 vel = texture2D(uVel, vUv).xy;

  vec2 backUv = vUv - uDt * vec2(vel.x * 0.5, vel.y);
  backUv = clampSliceUv(backUv, b, uTexel);
  vec2 adv = texture2D(uVel, backUv).xy * exp(-0.55 * uDt);

  vec4 f = texture2D(uField, vUv);
  float temp = f.r;
  float fuel = f.g;
  float smoke = f.a;

  // Thermal buoyancy (moderated so tongues curl & tear instead of shooting into a stiff vertical pipe)
  adv.y += (temp * uBuoyancy + fuel * 0.85 - smoke * 0.12) * uDt;

  // Gentle inward thermal entrainment near mid-height (natural pyramid taper like real campfires)
  float centerPull = (0.5 - loc.x) * smoothstep(0.06, 0.45, loc.y) * smoothstep(0.95, 0.45, loc.y);
  adv.x += centerPull * (0.85 + temp * 1.1) * uDt;

  // Strong multi-scale curl turbulence (stronger horizontal tearing -> split tongues & detached wisps!)
  vec2 np1 = vec2(loc.x * 4.4 + loc.z * 19.7 + uSeed * 3.1, loc.y * 4.8 - uTime * 2.1);
  vec2 np2 = vec2(loc.x * 9.5 + loc.z * 31.3 + uSeed * 7.3, loc.y * 9.0 - uTime * 3.6);
  vec2 cn = curlNoise2D(np1) * 0.62 + curlNoise2D(np2) * 0.38;
  // Emphasize lateral swaying/whipping as height increases
  float heightTurb = 0.55 + 1.25 * smoothstep(0.05, 0.65, loc.y);
  float activeMask = smoothstep(0.02, 0.25, temp + fuel + smoke * 0.5);
  adv += cn * vec2(1.55, 0.72) * uTurbAmp * heightTurb * activeMask * uDt;

  // Wind bends upper flames strongly (enables 30-45 deg wind-swept look like real outdoor campfires)
  float wind = mix(uWind.x, uWind.y, loc.z);
  float windH = smoothstep(0.05, 0.58, loc.y);
  adv.x += wind * (0.35 + 1.85 * windH) * uDt;

  // Burst impulse (ignite / log landing / pop)
  if (uBurst > 0.001) {
    vec2 d = loc.xy - uBurstPos;
    float imp = exp(-dot(d, d) * 36.0) * uBurst;
    adv += vec2(d.x * 5.2, 2.8 + abs(d.x) * 1.6) * imp * uDt * 7.5;
  }

  if (loc.y < 0.02) adv.y = max(adv.y, 0.0);
  float sideFade = smoothstep(0.0, 0.05, loc.x) * smoothstep(1.0, 0.95, loc.x);
  adv.x *= mix(0.55, 1.0, sideFade);
  adv = clamp(adv, vec2(-4.2), vec2(4.2));

  gl_FragColor = vec4(adv, 0.0, 1.0);
}
`;

// 2) Vorticity
const CURL_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVel;
uniform vec2 uTexel;
${SLICE_HELPER_GLSL}

void main() {
  vec2 b = sliceBounds(vUv);
  float L = texture2D(uVel, clampSliceUv(vUv - vec2(uTexel.x, 0.0), b, uTexel)).y;
  float R = texture2D(uVel, clampSliceUv(vUv + vec2(uTexel.x, 0.0), b, uTexel)).y;
  float B = texture2D(uVel, clampSliceUv(vUv - vec2(0.0, uTexel.y), b, uTexel)).x;
  float T = texture2D(uVel, clampSliceUv(vUv + vec2(0.0, uTexel.y), b, uTexel)).x;
  gl_FragColor = vec4(0.5 * ((R - L) - (T - B)), 0.0, 0.0, 1.0);
}
`;

// 3) Strong vorticity confinement -> curling hooks & split tongues
const VORTICITY_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVel;
uniform sampler2D uCurl;
uniform vec2 uTexel;
uniform float uDt;
uniform float uVortEps;
${SLICE_HELPER_GLSL}

void main() {
  vec2 b = sliceBounds(vUv);
  float L = abs(texture2D(uCurl, clampSliceUv(vUv - vec2(uTexel.x, 0.0), b, uTexel)).x);
  float R = abs(texture2D(uCurl, clampSliceUv(vUv + vec2(uTexel.x, 0.0), b, uTexel)).x);
  float B = abs(texture2D(uCurl, clampSliceUv(vUv - vec2(0.0, uTexel.y), b, uTexel)).x);
  float T = abs(texture2D(uCurl, clampSliceUv(vUv + vec2(0.0, uTexel.y), b, uTexel)).x);
  float C = texture2D(uCurl, vUv).x;

  vec2 grad = 0.5 * vec2(R - L, T - B);
  vec2 n = grad / (length(grad) + 1e-4);
  vec2 f = vec2(n.y, -n.x) * C * uVortEps;
  vec2 vel = texture2D(uVel, vUv).xy + f * uDt;
  gl_FragColor = vec4(clamp(vel, vec2(-4.2), vec2(4.2)), 0.0, 1.0);
}
`;

// 4) Divergence
const DIV_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVel;
uniform vec2 uTexel;
${SLICE_HELPER_GLSL}

void main() {
  vec2 b = sliceBounds(vUv);
  float L = texture2D(uVel, clampSliceUv(vUv - vec2(uTexel.x, 0.0), b, uTexel)).x;
  float R = texture2D(uVel, clampSliceUv(vUv + vec2(uTexel.x, 0.0), b, uTexel)).x;
  float B = texture2D(uVel, clampSliceUv(vUv - vec2(0.0, uTexel.y), b, uTexel)).y;
  float T = texture2D(uVel, clampSliceUv(vUv + vec2(0.0, uTexel.y), b, uTexel)).y;
  gl_FragColor = vec4(0.5 * ((R - L) + (T - B)), 0.0, 0.0, 1.0);
}
`;

// 5) Pressure Jacobi
const PRESSURE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uPressure;
uniform sampler2D uDiv;
uniform vec2 uTexel;
${SLICE_HELPER_GLSL}

void main() {
  vec2 b = sliceBounds(vUv);
  float L = texture2D(uPressure, clampSliceUv(vUv - vec2(uTexel.x, 0.0), b, uTexel)).x;
  float R = texture2D(uPressure, clampSliceUv(vUv + vec2(uTexel.x, 0.0), b, uTexel)).x;
  float B = texture2D(uPressure, clampSliceUv(vUv - vec2(0.0, uTexel.y), b, uTexel)).x;
  float T = texture2D(uPressure, clampSliceUv(vUv + vec2(0.0, uTexel.y), b, uTexel)).x;
  float div = texture2D(uDiv, vUv).x;
  gl_FragColor = vec4(0.25 * (L + R + B + T - div), 0.0, 0.0, 1.0);
}
`;

// 6) Pressure projection
const PROJECT_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVel;
uniform sampler2D uPressure;
uniform vec2 uTexel;
${SLICE_HELPER_GLSL}

void main() {
  vec2 b = sliceBounds(vUv);
  vec3 loc = sliceLocal(vUv);
  float L = texture2D(uPressure, clampSliceUv(vUv - vec2(uTexel.x, 0.0), b, uTexel)).x;
  float R = texture2D(uPressure, clampSliceUv(vUv + vec2(uTexel.x, 0.0), b, uTexel)).x;
  float B = texture2D(uPressure, clampSliceUv(vUv - vec2(0.0, uTexel.y), b, uTexel)).x;
  float T = texture2D(uPressure, clampSliceUv(vUv + vec2(0.0, uTexel.y), b, uTexel)).x;
  vec2 vel = texture2D(uVel, vUv).xy - 0.5 * vec2(R - L, T - B);
  if (loc.y < 0.02) vel.y = max(vel.y, 0.0);
  gl_FragColor = vec4(vel, 0.0, 1.0);
}
`;

// 7) Scalar combustion: widely spaced intermittent pyrolysis tongues + sharp height cooling & noise carving
const SCALAR_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVel;
uniform sampler2D uField;
uniform vec2 uTexel;
uniform float uDt;
uniform float uTime;
uniform float uSeed;
uniform float uIntensity;
uniform float uWetness;
uniform float uWaterBurst;
uniform float uBurst;
uniform vec2 uBurstPos;
uniform float uHeightCool;
${NOISE_GLSL}
${SLICE_HELPER_GLSL}

void main() {
  vec2 b = sliceBounds(vUv);
  vec3 loc = sliceLocal(vUv);
  vec2 vel = texture2D(uVel, vUv).xy;

  vec2 backUv = vUv - uDt * vec2(vel.x * 0.5, vel.y);
  backUv = clampSliceUv(backUv, b, uTexel);
  vec4 f = texture2D(uField, backUv);

  float temp = f.r;
  float fuel = f.g;
  float soot = f.b;
  float smoke = f.a;

  // 5 widely spaced, narrow, intermittently surging pyrolysis spots across the wide log pile
  // -> creates distinct licking tongues with dark gaps between them, varying asymmetry constantly!
  if (uIntensity > 0.05) {
    float eff = max(0.0, uIntensity * (1.0 - uWetness * 0.58));
    float ph = uTime * 1.35 + loc.z * 11.7 + uSeed * 5.3;

    float emitter = 0.0;
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      // Wide span (0.21..0.79) matching real log pile width, narrower tongues with gaps
      float slotX = 0.22 + fi * 0.14 + sin(ph * (0.52 + fi * 0.19) + fi * 2.4) * 0.055;
      // Outer tongues start lower on side logs; inner tongues lick higher from center teepee apex
      float centerBias = 1.0 - abs(fi - 2.0) * 0.32;
      float slotY = 0.045 + centerBias * 0.085 + cos(ph * (0.65 + fi * 0.13) + fi) * 0.02;

      // Intermittent slow + fast breathing so tongues take turns surging high & dying low
      float slowWave = 0.32 + 0.68 * vnoise(vec2(uTime * (0.42 + fi * 0.11) + fi * 5.7, loc.z * 8.3));
      float fastWave = 0.45 + 0.55 * vnoise(vec2(uTime * (2.1 + fi * 0.37) + fi * 13.1, loc.z * 3.1));
      float pulse = smoothstep(0.18, 0.85, slowWave * fastWave) * (0.72 + 0.45 * centerBias);

      vec2 d = (loc.xy - vec2(slotX, slotY)) / vec2(0.044, 0.038);
      emitter += exp(-dot(d, d)) * pulse;
    }

    // Subtle localized hot coal spots (NOT a uniform wall, preserving dark gaps!)
    float bedNoise = smoothstep(0.38, 0.82, fbm2(vec2(loc.x * 7.5 + loc.z * 5.0, uTime * 0.65)));
    vec2 dc = (loc.xy - vec2(0.5, 0.045)) / vec2(0.26, 0.032);
    float bed = exp(-dot(dc, dc)) * bedNoise * 0.38;

    float src = (emitter * 1.15 + bed) * eff;
    fuel = min(1.5, fuel + src * uDt * 4.4);
    temp = max(temp, min(1.35, src * 1.05));
  }

  // Burst fuel/heat injection (ignite / log landing / pop)
  if (uBurst > 0.001) {
    vec2 db = (loc.xy - uBurstPos) / vec2(0.12, 0.09);
    float bMask = exp(-dot(db, db)) * uBurst;
    fuel = min(1.75, fuel + bMask * uDt * 6.0);
    temp = min(1.55, temp + bMask * uDt * 4.8);
  }

  // Water splash cools rapidly and injects dense white steam
  if (uWaterBurst > 0.001) {
    vec2 dw = (loc.xy - vec2(0.5, 0.14)) / vec2(0.26, 0.16);
    float wMask = exp(-dot(dw, dw)) * uWaterBurst;
    temp *= exp(-wMask * uDt * 13.0);
    fuel *= exp(-wMask * uDt * 11.0);
    smoke = min(1.5, smoke + wMask * (0.65 + temp * 1.4) * uDt * 9.0);
  }

  // Mixing-limited burning
  float burnRate = fuel * smoothstep(0.20, 0.68, temp) * (1.0 - uWetness * 0.45) * 4.2 * uDt;
  fuel = max(0.0, fuel - burnRate);
  temp = min(1.65, temp + burnRate * 1.38);
  soot = min(1.35, soot + burnRate * 1.30 * smoothstep(0.04, 0.20, loc.y));

  // Height-accelerated radiative cooling + turbulent air entrainment carving:
  // -> ensures flames taper naturally into sharp pointed/broken tips well below the top edge!
  float heightScale = mix(0.65, 1.45, clamp(uIntensity, 0.25, 1.35));
  float heightNorm = loc.y / max(heightScale, 0.45);
  float carveNoise = fbm2(vec2(loc.x * 6.5 + loc.z * 11.0, loc.y * 5.2 - uTime * 2.4));
  float heightCool = smoothstep(0.22, 0.92, heightNorm) * uHeightCool * (0.85 + carveNoise * 1.45);

  float radCool = (0.72 + 1.55 * temp * temp + heightCool) * (1.0 + uWetness * 1.0) * uDt;
  temp = max(0.0, temp - radCool * temp);

  float sootBurnout = soot * (1.45 + heightCool * 1.35) * uDt;
  soot = max(0.0, soot - sootBurnout);

  // Cooled soot & wet embers produce smoke/steam
  smoke = min(
    1.4,
    smoke +
      sootBurnout * 0.26 +
      uWetness * 0.38 * exp(-pow((loc.x - 0.5) / 0.24, 2.0)) * exp(-pow((loc.y - 0.1) / 0.08, 2.0)) * uDt
  );
  smoke *= exp(-1.05 * uDt);

  // Soft margins so simulation box borders never appear
  float edgeX = smoothstep(0.0, 0.07, loc.x) * smoothstep(1.0, 0.93, loc.x);
  float edgeY = smoothstep(1.0, 0.85, loc.y);
  float mask = edgeX * edgeY;
  temp *= mask;
  fuel *= mask;
  soot *= mask;
  smoke *= edgeX * smoothstep(1.0, 0.90, loc.y);

  gl_FragColor = vec4(temp, fuel, soot, smoke);
}
`;

export const FLUID_PRESETS = {
  low: { w: 64, h: 96, pressureIters: 5, dt: 1 / 50 },
  med: { w: 96, h: 144, pressureIters: 8, dt: 1 / 60 },
  high: { w: 128, h: 192, pressureIters: 10, dt: 1 / 60 },
};

export class FluidFireSim {
  constructor(renderer, { quality = "med", seed = 7 } = {}) {
    this.renderer = renderer;
    this.seed = seed;
    this.time = 0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.quad = new THREE.Mesh(this.quadGeo, null);
    this.scene.add(this.quad);

    const gl = renderer.getContext();
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const hasHalfFloat = isWebGL2
      ? !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float")
      : !!gl.getExtension("OES_texture_half_float");
    this.texType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this._buildMaterials();
    this.setQuality(quality);
  }

  _makeRT(w, h) {
    return new THREE.WebGLRenderTarget(w, h, {
      type: this.texType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  _makePair(w, h) {
    return {
      read: this._makeRT(w, h),
      write: this._makeRT(w, h),
      swap() {
        const tmp = this.read;
        this.read = this.write;
        this.write = tmp;
      },
      dispose() {
        this.read.dispose();
        this.write.dispose();
      },
    };
  }

  _buildMaterials() {
    const mk = (fragmentShader, uniforms) =>
      new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERT,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
      });

    this.mVel = mk(VEL_ADVECT_FRAG, {
      uVel: { value: null },
      uField: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uDt: { value: 1 / 60 },
      uTime: { value: 0 },
      uSeed: { value: this.seed },
      uBuoyancy: { value: 2.9 },
      uTurbAmp: { value: 3.75 },
      uWind: { value: new THREE.Vector2(0, 0) },
      uBurst: { value: 0 },
      uBurstPos: { value: new THREE.Vector2(0.5, 0.12) },
    });

    this.mCurl = mk(CURL_FRAG, {
      uVel: { value: null },
      uTexel: { value: new THREE.Vector2() },
    });

    this.mVort = mk(VORTICITY_FRAG, {
      uVel: { value: null },
      uCurl: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uDt: { value: 1 / 60 },
      uVortEps: { value: 9.2 },
    });

    this.mDiv = mk(DIV_FRAG, {
      uVel: { value: null },
      uTexel: { value: new THREE.Vector2() },
    });

    this.mPress = mk(PRESSURE_FRAG, {
      uPressure: { value: null },
      uDiv: { value: null },
      uTexel: { value: new THREE.Vector2() },
    });

    this.mProj = mk(PROJECT_FRAG, {
      uVel: { value: null },
      uPressure: { value: null },
      uTexel: { value: new THREE.Vector2() },
    });

    this.mScalar = mk(SCALAR_FRAG, {
      uVel: { value: null },
      uField: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uDt: { value: 1 / 60 },
      uTime: { value: 0 },
      uSeed: { value: this.seed },
      uIntensity: { value: 0.95 },
      uWetness: { value: 0 },
      uWaterBurst: { value: 0 },
      uBurst: { value: 0 },
      uBurstPos: { value: new THREE.Vector2(0.5, 0.12) },
      uHeightCool: { value: 1.8 },
    });
  }

  setTuning({ buoyancy, vorticity, turbAmp, heightCool } = {}) {
    if (typeof buoyancy === "number") this.mVel.uniforms.uBuoyancy.value = buoyancy;
    if (typeof vorticity === "number") this.mVort.uniforms.uVortEps.value = vorticity;
    if (typeof turbAmp === "number") this.mVel.uniforms.uTurbAmp.value = turbAmp;
    if (typeof heightCool === "number") this.mScalar.uniforms.uHeightCool.value = heightCool;
  }

  _disposeTargets() {
    this.vel?.dispose();
    this.field?.dispose();
    this.pressure?.dispose();
    this.curlRT?.dispose();
    this.divRT?.dispose();
  }

  setQuality(quality) {
    const qKey = FLUID_PRESETS[quality] ? quality : "med";
    const p = FLUID_PRESETS[qKey];
    this.quality = qKey;
    this.sliceW = p.w;
    this.sliceH = p.h;
    this.width = p.w * 2;
    this.height = p.h;
    this.pressureIters = p.pressureIters;
    this.simDt = p.dt;

    this._disposeTargets();
    this.vel = this._makePair(this.width, this.height);
    this.field = this._makePair(this.width, this.height);
    this.pressure = this._makePair(this.width, this.height);
    this.curlRT = this._makeRT(this.width, this.height);
    this.divRT = this._makeRT(this.width, this.height);

    const texel = new THREE.Vector2(1 / this.width, 1 / this.height);
    for (const m of [this.mVel, this.mCurl, this.mVort, this.mDiv, this.mPress, this.mProj, this.mScalar]) {
      m.uniforms.uTexel.value.copy(texel);
    }
    this.clear();
  }

  clear() {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevClear = new THREE.Color();
    r.getClearColor(prevClear);
    const prevAlpha = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    for (const rt of [
      this.vel.read,
      this.vel.write,
      this.field.read,
      this.field.write,
      this.pressure.read,
      this.pressure.write,
      this.curlRT,
      this.divRT,
    ]) {
      r.setRenderTarget(rt);
      r.clear(true, false, false);
    }
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevClear, prevAlpha);
  }

  _pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  step(dt, { intensity = 0.95, wetness = 0, windX = 0, windZ = 0, burst = 0, burstPos = [0.5, 0.12], waterBurst = 0 } = {}) {
    const stepDt = Math.min(0.033, dt);
    this.time += stepDt;

    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;
    r.autoClear = false;

    this.mVel.uniforms.uVel.value = this.vel.read.texture;
    this.mVel.uniforms.uField.value = this.field.read.texture;
    this.mVel.uniforms.uDt.value = stepDt;
    this.mVel.uniforms.uTime.value = this.time;
    this.mVel.uniforms.uWind.value.set(windX, windZ);
    this.mVel.uniforms.uBurst.value = burst;
    this.mVel.uniforms.uBurstPos.value.set(burstPos[0], burstPos[1]);
    this._pass(this.mVel, this.vel.write);
    this.vel.swap();

    this.mCurl.uniforms.uVel.value = this.vel.read.texture;
    this._pass(this.mCurl, this.curlRT);

    this.mVort.uniforms.uVel.value = this.vel.read.texture;
    this.mVort.uniforms.uCurl.value = this.curlRT.texture;
    this.mVort.uniforms.uDt.value = stepDt;
    this._pass(this.mVort, this.vel.write);
    this.vel.swap();

    this.mDiv.uniforms.uVel.value = this.vel.read.texture;
    this._pass(this.mDiv, this.divRT);

    this.mPress.uniforms.uDiv.value = this.divRT.texture;
    for (let i = 0; i < this.pressureIters; i++) {
      this.mPress.uniforms.uPressure.value = this.pressure.read.texture;
      this._pass(this.mPress, this.pressure.write);
      this.pressure.swap();
    }

    this.mProj.uniforms.uVel.value = this.vel.read.texture;
    this.mProj.uniforms.uPressure.value = this.pressure.read.texture;
    this._pass(this.mProj, this.vel.write);
    this.vel.swap();

    this.mScalar.uniforms.uVel.value = this.vel.read.texture;
    this.mScalar.uniforms.uField.value = this.field.read.texture;
    this.mScalar.uniforms.uDt.value = stepDt;
    this.mScalar.uniforms.uTime.value = this.time;
    this.mScalar.uniforms.uIntensity.value = intensity;
    this.mScalar.uniforms.uWetness.value = wetness;
    this.mScalar.uniforms.uWaterBurst.value = waterBurst;
    this.mScalar.uniforms.uBurst.value = burst;
    this.mScalar.uniforms.uBurstPos.value.set(burstPos[0], burstPos[1]);
    this._pass(this.mScalar, this.field.write);
    this.field.swap();

    r.autoClear = prevAutoClear;
    r.setRenderTarget(prevTarget);
  }

  get texture() {
    return this.field.read.texture;
  }

  get resolutionLabel() {
    return `${this.sliceW}×${this.sliceH}×2`;
  }

  dispose() {
    this._disposeTargets();
    this.quadGeo.dispose();
    for (const m of [this.mVel, this.mCurl, this.mVort, this.mDiv, this.mPress, this.mProj, this.mScalar]) {
      m.dispose();
    }
  }
}
