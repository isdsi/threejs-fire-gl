// 3D volumetric sharp flame sheet + smoke/steam renderer.
// Fixes time-dependent vertical shearing (constant advection speed -> zero horizontal scanline/ghosting bands)
// and exposes live tuning uniforms (uWarpAmp, uEdgeLo, uEdgeHi, uCarveAmt, uExposure).
import * as THREE from "three";

const FLAME_VERT = /* glsl */ `
uniform float uTime;
uniform vec2 uWind;
attribute float aSliceMix;
attribute float aPlaneSeed;
varying vec2 vUv;
varying float vSliceMix;
varying float vPlaneSeed;
varying vec3 vWorldNormal;
varying vec3 vViewDir;

void main() {
  vUv = uv;
  vSliceMix = aSliceMix;
  vPlaneSeed = aPlaneSeed;

  vec3 pos = position;
  float h = uv.y;
  float bend = h * h;
  pos.x += uWind.x * 0.22 * bend + sin(uTime * 3.1 + h * 4.5 + aPlaneSeed * 6.28) * 0.032 * bend;
  pos.z += uWind.y * 0.22 * bend + cos(uTime * 2.7 + h * 4.2 + aPlaneSeed * 4.13) * 0.032 * bend;

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vViewDir = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FLAME_NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm3(vec2 p) {
  float s = 0.0;
  float a = 0.52;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = p * 2.04 + vec2(9.2, 5.7);
    a *= 0.48;
  }
  return s;
}
`;

const FLAME_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uField;
uniform float uTime;
uniform float uIntensity;
uniform float uExposure;
uniform float uWarpAmp;
uniform float uSharpness;
uniform float uCarveAmt;
varying vec2 vUv;
varying float vSliceMix;
varying float vPlaneSeed;
varying vec3 vWorldNormal;
varying vec3 vViewDir;
${FLAME_NOISE_GLSL}

// High-contrast Planck blackbody ramp: deep crimson rim -> vivid orange -> golden yellow -> incandescent white core
vec3 blackbodyColor(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.55, 0.035, 0.002);
  vec3 c1 = vec3(0.98, 0.26, 0.014);
  vec3 c2 = vec3(1.00, 0.70, 0.15);
  vec3 c3 = vec3(1.00, 0.96, 0.82);
  if (t < 0.30) return mix(c0, c1, t / 0.30);
  if (t < 0.66) return mix(c1, c2, (t - 0.30) / 0.36);
  return mix(c2, c3, (t - 0.66) / 0.34);
}

vec4 samplePackedSlice(vec2 uv, float sliceId) {
  float u = clamp(uv.x, 0.005, 0.995) * 0.5 + sliceId * 0.5;
  return texture2D(uField, vec2(u, clamp(uv.y, 0.005, 0.995)));
}

void main() {
  float mirrorX = mod(floor(vPlaneSeed * 10.0), 2.0) > 0.5 ? (1.0 - vUv.x) : vUv.x;
  vec2 baseUv = vec2(mirrorX, vUv.y);

  // IMPORTANT: constant vertical scroll speed (never y-dependent * uTime) so noise never compresses into horizontal scanlines!
  // Use wrapped time (mod 600s) for long-running float precision on mobile GPUs.
  float tWrap = mod(uTime, 600.0);
  vec2 np = vec2(baseUv.x * 4.2 + vPlaneSeed * 13.7, baseUv.y * 3.6 - tWrap * 2.15);
  float n1 = fbm3(np);
  float n2 = fbm3(vec2(baseUv.x * 6.8 + vPlaneSeed * 21.1, baseUv.y * 5.2 - tWrap * 3.15));

  // Gentle isotropic sub-grid warp (eliminates horizontal zig-zag ghosting while preserving organic tongues)
  float warpScale = uWarpAmp * smoothstep(0.04, 0.50, baseUv.y);
  vec2 warpedUv = baseUv + vec2((n1 - 0.5) * 1.15, (n2 - 0.5) * 0.75) * warpScale;

  vec4 f0 = samplePackedSlice(warpedUv, 0.0);
  vec4 f1 = samplePackedSlice(warpedUv, 1.0);
  vec4 f = mix(f0, f1, vSliceMix);

  float temp = f.r;
  float fuel = f.g;
  float soot = f.b;

  // Smooth isotropic wisp carving (no horizontal striping)
  float carve = fbm3(vec2(baseUv.x * 5.4 + vPlaneSeed * 19.3, baseUv.y * 4.2 - tWrap * 2.4));
  float heightCarve = smoothstep(0.14, 0.85, baseUv.y);
  float density = (soot * 0.96 + temp * 0.64) - carve * uCarveAmt * (0.45 + 0.85 * heightCarve);

  // Wide at log base, natural taper above
  float maxHalfW = mix(0.47, 0.30, smoothstep(0.16, 0.88, baseUv.y));
  float radial = 1.0 - smoothstep(maxHalfW * 0.55, maxHalfW, abs(baseUv.x - 0.5));
  float bottomFade = smoothstep(0.0, 0.055, baseUv.y);

  // Hide edge-on planes cleanly
  float ndv = abs(dot(normalize(vWorldNormal), normalize(vViewDir)));
  float viewFade = smoothstep(0.12, 0.50, ndv);

  // Tunable iso-contour flame sheet edge (uSharpness controls crispness vs softness)
  float fieldVal = density * radial;
  float edgeLo = mix(0.08, 0.22, clamp(uSharpness, 0.0, 1.0));
  float edgeWidth = mix(0.24, 0.07, clamp(uSharpness, 0.0, 1.0));
  float sheetAlpha = smoothstep(edgeLo, edgeLo + edgeWidth, fieldVal) * bottomFade * viewFade;

  float streak = smoothstep(0.28, 0.78, n2);
  float coreTemp = clamp((temp * 0.86 + fieldVal * 0.58) * (0.82 + 0.32 * streak) - heightCarve * 0.14, 0.0, 1.0);

  vec3 col = blackbodyColor(coreTemp) * (1.05 + coreTemp * 1.12) * uExposure;

  // Subtle blue chemiluminescence at the hot burning base
  float blueZone = fuel * smoothstep(0.28, 0.82, temp) * exp(-soot * 3.0) * smoothstep(0.32, 0.04, baseUv.y);
  col += vec3(0.16, 0.44, 1.0) * blueZone * 1.05;

  // Crisp orange-red outer flame boundary
  float rim = smoothstep(edgeLo * 0.8, edgeLo + edgeWidth * 0.4, fieldVal) *
              (1.0 - smoothstep(edgeLo + edgeWidth * 0.5, edgeLo + edgeWidth * 1.6, fieldVal));
  col += vec3(0.95, 0.22, 0.01) * rim * 0.52;

  float finalAlpha = clamp(sheetAlpha * (0.84 + 0.16 * coreTemp), 0.0, 0.94);
  if (finalAlpha < 0.015) discard;

  gl_FragColor = vec4(col, finalAlpha);
}
`;

const SMOKE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uField;
uniform float uTime;
uniform float uWetness;
uniform float uIntensity;
varying vec2 vUv;
varying float vSliceMix;
varying float vPlaneSeed;
varying vec3 vWorldNormal;
varying vec3 vViewDir;
${FLAME_NOISE_GLSL}

vec4 samplePackedSlice(vec2 uv, float sliceId) {
  float u = clamp(uv.x, 0.01, 0.99) * 0.5 + sliceId * 0.5;
  return texture2D(uField, vec2(u, clamp(uv.y, 0.01, 0.99)));
}

void main() {
  float tWrap = mod(uTime, 600.0);
  vec4 f = mix(samplePackedSlice(vUv, 0.0), samplePackedSlice(vUv, 1.0), vSliceMix);
  float smoke = f.a;
  float temp = f.r;

  float wisp = fbm3(vec2(vUv.x * 4.2 + vPlaneSeed * 7.1, vUv.y * 3.6 - tWrap * 1.1));
  float ndv = abs(dot(normalize(vWorldNormal), normalize(vViewDir)));
  float viewFade = smoothstep(0.12, 0.50, ndv);
  float radial = 1.0 - smoothstep(0.28, 0.49, abs(vUv.x - 0.5));
  float alpha = clamp(smoke * (0.24 + uWetness * 0.58) * (0.65 + 0.55 * wisp) * viewFade * radial, 0.0, 0.68);
  if (alpha < 0.008) discard;

  vec3 warmSmoke = mix(vec3(0.14, 0.13, 0.14), vec3(0.55, 0.30, 0.14), smoothstep(0.08, 0.45, temp) * uIntensity);
  vec3 steamCol = vec3(0.86, 0.90, 0.95);
  vec3 col = mix(warmSmoke, steamCol, clamp(uWetness * 1.15, 0.0, 1.0));

  gl_FragColor = vec4(col, alpha);
}
`;

function buildCrossedFlameGeometry(width = 1.44, height = 1.52, planeCount = 4) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const sliceMixes = [];
  const planeSeeds = [];
  const indices = [];

  const segX = 8;
  const segY = 16;
  let vertOffset = 0;

  const offsets = [
    { ang: 0.12, ox: 0.0, oz: 0.0, ws: 1.02, hs: 1.04, seed: 0.13 },
    { ang: Math.PI * 0.25 + 0.18, ox: 0.04, oz: -0.03, ws: 0.92, hs: 0.95, seed: 0.37 },
    { ang: Math.PI * 0.5 + 0.08, ox: -0.03, oz: 0.03, ws: 1.0, hs: 1.0, seed: 0.61 },
    { ang: Math.PI * 0.75 + 0.14, ox: 0.02, oz: 0.04, ws: 0.88, hs: 0.91, seed: 0.89 },
  ];

  for (let p = 0; p < planeCount; p++) {
    const spec = offsets[p % offsets.length];
    const cosA = Math.cos(spec.ang);
    const sinA = Math.sin(spec.ang);
    const sliceMix = Math.sin(spec.ang) * Math.sin(spec.ang);

    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY;
      const y = v * height * spec.hs;
      const taper = 1.06 - v * 0.16;
      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX;
        const localX = (u - 0.5) * width * spec.ws * taper;
        const bow = (1.0 - 4.0 * (u - 0.5) * (u - 0.5)) * 0.075;
        const x = spec.ox + localX * cosA - bow * sinA;
        const z = spec.oz + localX * sinA + bow * cosA;
        positions.push(x, y, z);
        normals.push(-sinA, 0, cosA);
        uvs.push(u, v);
        sliceMixes.push(sliceMix);
        planeSeeds.push(spec.seed);
      }
    }

    const row = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = vertOffset + iy * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
    vertOffset += (segX + 1) * (segY + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("aSliceMix", new THREE.Float32BufferAttribute(sliceMixes, 1));
  geo.setAttribute("aPlaneSeed", new THREE.Float32BufferAttribute(planeSeeds, 1));
  geo.setIndex(indices);
  return geo;
}

export class FlameVolume {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = "ThreeFireGL_FlameVolume";

    this.geometry = buildCrossedFlameGeometry(1.44, 1.52, 4);

    this.smokeMat = new THREE.ShaderMaterial({
      vertexShader: FLAME_VERT,
      fragmentShader: SMOKE_FRAG,
      uniforms: {
        uField: { value: null },
        uTime: { value: 0 },
        uWind: { value: new THREE.Vector2(0, 0) },
        uWetness: { value: 0 },
        uIntensity: { value: 0.95 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });

    this.flameMat = new THREE.ShaderMaterial({
      vertexShader: FLAME_VERT,
      fragmentShader: FLAME_FRAG,
      uniforms: {
        uField: { value: null },
        uTime: { value: 0 },
        uWind: { value: new THREE.Vector2(0, 0) },
        uIntensity: { value: 0.95 },
        uExposure: { value: 1.12 },
        uWarpAmp: { value: 0.022 },
        uSharpness: { value: 0.55 },
        uCarveAmt: { value: 0.24 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });

    this.smokeMesh = new THREE.Mesh(this.geometry, this.smokeMat);
    this.smokeMesh.position.y = 0.04;
    this.smokeMesh.renderOrder = 2;

    this.flameMesh = new THREE.Mesh(this.geometry, this.flameMat);
    this.flameMesh.position.y = 0.04;
    this.flameMesh.renderOrder = 3;

    const haloTex = this._createGlowTex();
    this.haloMat = new THREE.SpriteMaterial({
      map: haloTex,
      color: 0xff7e24,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.haloSprite = new THREE.Sprite(this.haloMat);
    this.haloSprite.position.set(0, 0.34, 0);
    this.haloSprite.scale.set(1.45, 1.25, 1);
    this.haloSprite.renderOrder = 4;

    this.group.add(this.smokeMesh, this.flameMesh, this.haloSprite);
  }

  _createGlowTex() {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255, 195, 110, 0.75)");
    g.addColorStop(0.4, "rgba(255, 105, 25, 0.28)");
    g.addColorStop(1, "rgba(255, 40, 0, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  setTuning({ exposure, warpAmp, sharpness, carveAmt }) {
    if (typeof exposure === "number") this.flameMat.uniforms.uExposure.value = exposure;
    if (typeof warpAmp === "number") this.flameMat.uniforms.uWarpAmp.value = warpAmp;
    if (typeof sharpness === "number") this.flameMat.uniforms.uSharpness.value = sharpness;
    if (typeof carveAmt === "number") this.flameMat.uniforms.uCarveAmt.value = carveAmt;
  }

  update({ texture, time, intensity, wetness, windX, windZ }) {
    this.flameMat.uniforms.uField.value = texture;
    this.flameMat.uniforms.uTime.value = time;
    this.flameMat.uniforms.uIntensity.value = intensity;
    this.flameMat.uniforms.uWind.value.set(windX, windZ);

    this.smokeMat.uniforms.uField.value = texture;
    this.smokeMat.uniforms.uTime.value = time;
    this.smokeMat.uniforms.uIntensity.value = intensity;
    this.smokeMat.uniforms.uWetness.value = wetness;
    this.smokeMat.uniforms.uWind.value.set(windX, windZ);

    const flick = 0.92 + Math.sin(time * 11.3) * 0.05 + Math.sin(time * 19.7) * 0.03;
    const hScale = (0.72 + intensity * 0.65) * flick;
    this.haloSprite.scale.set(1.4 * hScale, 1.15 * hScale, 1);
    this.haloSprite.position.set(windX * 0.05, 0.28 + intensity * 0.1, windZ * 0.05);
    this.haloMat.opacity = Math.max(0, Math.min(0.15, (intensity - 0.05) * 0.13 * (1 - wetness * 0.55)));
  }

  dispose() {
    this.geometry.dispose();
    this.flameMat.dispose();
    this.smokeMat.dispose();
    this.haloMat.map?.dispose();
    this.haloMat.dispose();
  }
}
