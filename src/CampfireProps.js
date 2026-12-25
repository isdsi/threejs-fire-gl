// 3D Campfire physical props: smooth sculpted stone ring, domain-warped glowing coal bed,
// asymmetric teepee charred logs with fine ember cracks (occluding flames naturally),
// and real-time 3D flying firewood log toss animation on `stoke`.
import * as THREE from "three";

const COAL_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() {
  vUv = uv;
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const COAL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uIntensity;
uniform float uWind;
uniform float uWetness;
varying vec2 vUv;
varying vec3 vPos;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = p * 2.06 + vec2(7.3, 11.9);
    a *= 0.5;
  }
  return s;
}
float voronoiEdge(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = vec2(hash21(n + g), hash21(n + g + 17.3));
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; }
      else if (d < d2) { d2 = d; }
    }
  }
  return sqrt(d2) - sqrt(d1);
}

void main() {
  float dist = length(vPos.xz) / 0.50;
  float edgeNoise = fbm(vPos.xz * 7.0) * 0.16;
  float mask = 1.0 - smoothstep(0.68, 0.98, dist + edgeNoise);
  if (mask <= 0.01) discard;

  // Domain-warped organic charcoal chunks (eliminates uniform honeycomb look)
  vec2 warp = vec2(fbm(vPos.xz * 6.5), fbm(vPos.xz * 6.5 + vec2(14.2, 8.7))) - 0.5;
  vec2 p = vPos.xz * 13.0 + warp * 3.2;
  float edge = voronoiEdge(p);
  float cracks = 1.0 - smoothstep(0.02, 0.14, edge);
  float lumps = fbm(vPos.xz * 16.0 + warp * 2.0);
  float fineAsh = fbm(vPos.xz * 32.0);

  // Irregular breathing ember pockets
  float pocket = smoothstep(0.28, 0.85, fbm(vPos.xz * 5.2 + vec2(uTime * 0.12, -uTime * 0.09)));
  float breath = 0.62 + 0.38 * sin(uTime * 2.1 + lumps * 6.28);
  float heat = clamp((0.18 + uIntensity * 0.96 + uWind * 0.45) * (1.0 - uWetness * 0.80), 0.0, 1.5);
  float radialHeat = 1.0 - smoothstep(0.10, 0.92, dist);

  vec3 ashChar = mix(vec3(0.028, 0.024, 0.022), vec3(0.11, 0.098, 0.092), fineAsh);
  ashChar *= mix(1.0, 0.48, uWetness);

  float glowAmt = (cracks * 0.82 + pocket * 0.52) * radialHeat * heat * breath;
  vec3 emberCol = mix(vec3(0.78, 0.09, 0.005), vec3(1.0, 0.72, 0.18), smoothstep(0.32, 1.12, glowAmt));

  vec3 col = ashChar + emberCol * glowAmt * 1.45;
  gl_FragColor = vec4(col, mask);
}
`;

const LOG_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const LOG_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uIntensity;
uniform float uWind;
uniform float uWetness;
uniform vec3 uLightPos;
uniform vec3 uLightCol;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * noise(p);
    p = p * 2.1 + vec2(5.1, 9.3);
    a *= 0.5;
  }
  return s;
}

void main() {
  // Fine elongated wood bark & charred alligator-crack fissures
  vec2 barkUv = vec2(vUv.x * 18.0, vUv.y * 4.5);
  float grain = fbm(barkUv);
  float fissure = abs(fbm(vec2(vUv.x * 26.0, vUv.y * 36.0)) - 0.5);
  float crack = 1.0 - smoothstep(0.015, 0.065, fissure);

  // Hotter near fire core & underside facing coals
  float coreDist = length(vWorldPos - vec3(0.0, 0.14, 0.0));
  float charZone = 1.0 - smoothstep(0.14, 0.54, coreDist);
  vec3 N = normalize(vWorldNormal);
  vec3 toCore = normalize(vec3(0.0, 0.16, 0.0) - vWorldPos);
  float coreFacing = smoothstep(-0.25, 0.75, dot(N, toCore));

  vec3 rawBark = mix(vec3(0.14, 0.09, 0.055), vec3(0.26, 0.165, 0.10), grain);
  vec3 charred = mix(vec3(0.02, 0.017, 0.015), vec3(0.055, 0.048, 0.045), grain);
  vec3 albedo = mix(rawBark, charred, charZone);
  albedo *= mix(1.0, 0.58, uWetness);

  // Dynamic firelight + rim highlight from bright flame core
  vec3 toL = uLightPos - vWorldPos;
  float distL = length(toL);
  vec3 L = toL / max(distL, 0.001);
  float diff = max(dot(N, L), 0.0);
  float atten = 1.0 / (0.28 + distL * distL * 1.65);
  vec3 lit = albedo * (vec3(0.05, 0.06, 0.085) + uLightCol * diff * atten * 1.35);

  // Fine ember fissures concentrated on hot fire-facing sides
  float pulse = 0.72 + 0.28 * sin(uTime * 2.3 + vWorldPos.x * 11.0 + vWorldPos.z * 9.0);
  float glowStrength =
    crack *
    charZone *
    (0.35 + 0.65 * coreFacing) *
    clamp((uIntensity * 0.92 + uWind * 0.45) * (1.0 - uWetness * 0.85), 0.0, 1.35) *
    pulse;
  vec3 glowCol = mix(vec3(0.92, 0.14, 0.008), vec3(1.0, 0.68, 0.16), smoothstep(0.28, 0.95, glowStrength));

  gl_FragColor = vec4(lit + glowCol * glowStrength * 1.45, 1.0);
}
`;

function seededRng(seed = 7) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createSculptedLogGeometry(radius = 0.056, length = 0.74, rng = Math.random) {
  const geo = new THREE.CylinderGeometry(radius * 0.82, radius * 1.08, length, 14, 10, false);
  const pos = geo.attributes.position;
  const bendX = (rng() - 0.5) * 0.06;
  const bendZ = (rng() - 0.5) * 0.06;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const ny = y / (length * 0.5);
    const ridge = 1 + Math.sin(a * 5 + y * 6) * 0.06 + Math.cos(a * 3 - y * 11) * 0.045;
    const bx = bendX * ny * ny;
    const bz = bendZ * ny * ny;
    pos.setXYZ(i, x * ridge + bx, y, z * ridge + bz);
  }
  geo.computeVertexNormals();
  return geo;
}

// Smooth organic camp stone (indexed SphereGeometry so vertex normals interpolate smoothly without flat facets)
function createRockGeometry(radius = 0.135, rng = Math.random) {
  const geo = new THREE.SphereGeometry(radius, 18, 12);
  const pos = geo.attributes.position;
  const p1 = rng() * 10;
  const p2 = rng() * 10;
  const sx = 1.0 + (rng() - 0.3) * 0.35;
  const sy = 0.58 + rng() * 0.24;
  const sz = 0.92 + (rng() - 0.3) * 0.3;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    const bump =
      1.0 +
      0.11 * Math.sin(nx * 3.1 + p1) * Math.cos(nz * 2.8 + p2) +
      0.06 * Math.sin(ny * 5.4 + nx * 4.2 + p2) +
      0.03 * Math.cos(nz * 8.1 - ny * 6.3 + p1);
    // Flatten underside slightly so stones sit firmly on the ground
    const flatY = ny < -0.25 ? sy * 0.72 : sy;
    pos.setXYZ(i, x * bump * sx, y * bump * flatY, z * bump * sz);
  }
  geo.computeVertexNormals();
  return geo;
}

export class CampfireProps {
  constructor({ seed = 7, includeGround = true } = {}) {
    this.group = new THREE.Group();
    this.group.name = "ThreeFireGL_Props";
    this.rng = seededRng(seed);
    this.disposables = [];
    this.flyingLogs = [];

    // 1) Textured dark dirt/sand ground receiving warm firelight
    if (includeGround) {
      const groundGeo = new THREE.CircleGeometry(10.0, 48);
      groundGeo.rotateX(-Math.PI / 2);
      const gPos = groundGeo.attributes.position;
      for (let i = 0; i < gPos.count; i++) {
        const gx = gPos.getX(i);
        const gz = gPos.getZ(i);
        const r = Math.hypot(gx, gz);
        if (r > 0.65) {
          gPos.setY(i, (Math.sin(gx * 1.4) * Math.cos(gz * 1.2) * 0.035 + Math.sin(gx * 3.7 + gz * 2.9) * 0.015) * Math.min(1, (r - 0.65) / 1.2));
        }
      }
      groundGeo.computeVertexNormals();
      const groundMat = new THREE.MeshStandardMaterial({
        color: 0x1a140f,
        roughness: 0.96,
        metalness: 0.0,
      });
      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.receiveShadow = true;
      ground.position.y = 0;
      this.group.add(ground);
      this.disposables.push(groundGeo, groundMat);
    }

    // 2) Domain-warped glowing coal & ash mound
    const coalGeo = new THREE.CircleGeometry(0.50, 40);
    coalGeo.rotateX(-Math.PI / 2);
    const cPos = coalGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const cx = cPos.getX(i);
      const cz = cPos.getZ(i);
      const r = Math.hypot(cx, cz);
      const lump = Math.sin(cx * 22) * Math.cos(cz * 24) * 0.012;
      cPos.setY(i, Math.max(0, (1 - r / 0.50) * 0.075 + lump));
    }
    coalGeo.computeVertexNormals();
    this.coalMat = new THREE.ShaderMaterial({
      vertexShader: COAL_VERT,
      fragmentShader: COAL_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0.95 },
        uWind: { value: 0 },
        uWetness: { value: 0 },
      },
      transparent: true,
      depthWrite: true,
    });
    const coalBed = new THREE.Mesh(coalGeo, this.coalMat);
    coalBed.position.y = 0.01;
    this.group.add(coalBed);
    this.disposables.push(coalGeo, this.coalMat);

    // 3) Smooth natural stone fire ring (12 varied stones)
    const stoneColors = [0x342f2a, 0x2b2724, 0x3b332c, 0x262321];
    const stoneMats = stoneColors.map(
      (c) =>
        new THREE.MeshStandardMaterial({
          color: c,
          roughness: 0.9,
          metalness: 0.03,
        })
    );
    this.disposables.push(...stoneMats);

    const stoneCount = 12;
    for (let i = 0; i < stoneCount; i++) {
      const angle = (i / stoneCount) * Math.PI * 2 + (this.rng() - 0.5) * 0.14;
      const dist = 0.60 + (this.rng() - 0.5) * 0.07;
      const rad = 0.115 + this.rng() * 0.045;
      const rockGeo = createRockGeometry(rad, this.rng);
      const rock = new THREE.Mesh(rockGeo, stoneMats[i % stoneMats.length]);
      rock.position.set(Math.cos(angle) * dist, rad * 0.38, Math.sin(angle) * dist);
      rock.rotation.set((this.rng() - 0.5) * 0.3, angle + this.rng() * 1.5, (this.rng() - 0.5) * 0.28);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.group.add(rock);
      this.disposables.push(rockGeo);
    }

    // 4) Asymmetric teepee & crossed camp logs (slightly larger & taller so flames lick out from between them!)
    this.logMat = new THREE.ShaderMaterial({
      vertexShader: LOG_VERT,
      fragmentShader: LOG_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0.95 },
        uWind: { value: 0 },
        uWetness: { value: 0 },
        uLightPos: { value: new THREE.Vector3(0, 0.55, 0) },
        uLightCol: { value: new THREE.Color(0xff9b42) },
      },
    });
    this.disposables.push(this.logMat);

    const baseLogSpecs = [
      // Lower base logs
      { angle: 0.18, tilt: 1.32, r: 0.062, len: 0.78, dist: 0.21, y: 0.11 },
      { angle: 2.15, tilt: 1.30, r: 0.058, len: 0.74, dist: 0.20, y: 0.11 },
      { angle: 4.18, tilt: 1.34, r: 0.060, len: 0.76, dist: 0.22, y: 0.10 },
      // Leaning teepee logs that sit in front/around the flame core (occluding flames like Photos #2 & #5)
      { angle: 0.78, tilt: 0.88, r: 0.054, len: 0.72, dist: 0.22, y: 0.21 },
      { angle: 1.85, tilt: 0.94, r: 0.050, len: 0.68, dist: 0.21, y: 0.20 },
      { angle: 3.12, tilt: 0.86, r: 0.055, len: 0.74, dist: 0.23, y: 0.22 },
      { angle: 4.92, tilt: 0.92, r: 0.052, len: 0.70, dist: 0.22, y: 0.20 },
      { angle: 5.75, tilt: 1.05, r: 0.046, len: 0.64, dist: 0.24, y: 0.16 },
    ];
    for (const sp of baseLogSpecs) {
      const geo = createSculptedLogGeometry(sp.r, sp.len, this.rng);
      const mesh = new THREE.Mesh(geo, this.logMat);
      mesh.position.set(Math.cos(sp.angle) * sp.dist, sp.y, Math.sin(sp.angle) * sp.dist);
      mesh.rotation.order = "YXZ";
      mesh.rotation.y = -sp.angle + Math.PI / 2;
      mesh.rotation.x = sp.tilt;
      this.group.add(mesh);
      this.disposables.push(geo);
    }

    this.tossedLogGeo = createSculptedLogGeometry(0.048, 0.58, this.rng);
    this.disposables.push(this.tossedLogGeo);
  }

  tossLog(onLand) {
    const angle = Math.random() * Math.PI * 2;
    const startPos = new THREE.Vector3(Math.cos(angle) * 1.5, 1.2, Math.sin(angle) * 1.5);
    const endPos = new THREE.Vector3(
      Math.cos(angle) * 0.2 + (Math.random() - 0.5) * 0.08,
      0.19,
      Math.sin(angle) * 0.2 + (Math.random() - 0.5) * 0.08
    );

    const mesh = new THREE.Mesh(this.tossedLogGeo, this.logMat);
    mesh.position.copy(startPos);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this.group.add(mesh);

    this.flyingLogs.push({
      mesh,
      startPos,
      endPos,
      spin: new THREE.Vector3(4.2, 3.1, 2.5),
      t: 0,
      flightDur: 0.44,
      landed: false,
      stayTime: 0,
      maxStay: 18.0,
      onLand,
    });

    if (this.flyingLogs.length > 5) {
      const oldest = this.flyingLogs.shift();
      this.group.remove(oldest.mesh);
    }
  }

  update(dt, { time, intensity, wind, wetness, lightPos, lightColor }) {
    this.coalMat.uniforms.uTime.value = time;
    this.coalMat.uniforms.uIntensity.value = intensity;
    this.coalMat.uniforms.uWind.value = wind;
    this.coalMat.uniforms.uWetness.value = wetness;

    this.logMat.uniforms.uTime.value = time;
    this.logMat.uniforms.uIntensity.value = intensity;
    this.logMat.uniforms.uWind.value = wind;
    this.logMat.uniforms.uWetness.value = wetness;
    if (lightPos) this.logMat.uniforms.uLightPos.value.copy(lightPos);
    if (lightColor) this.logMat.uniforms.uLightCol.value.copy(lightColor);

    for (let i = this.flyingLogs.length - 1; i >= 0; i--) {
      const item = this.flyingLogs[i];
      if (!item.landed) {
        item.t += dt / item.flightDur;
        const u = Math.min(1, item.t);
        item.mesh.position.lerpVectors(item.startPos, item.endPos, u);
        item.mesh.position.y += Math.sin(u * Math.PI) * 0.55;
        item.mesh.rotation.x += item.spin.x * dt;
        item.mesh.rotation.y += item.spin.y * dt;
        item.mesh.rotation.z += item.spin.z * dt;
        if (u >= 1) {
          item.landed = true;
          item.mesh.rotation.x = 1.05 + (Math.random() - 0.5) * 0.35;
          item.onLand?.(item.endPos);
        }
      } else {
        item.stayTime += dt;
        if (item.stayTime > item.maxStay - 4) {
          const shrink = Math.max(0.01, (item.maxStay - item.stayTime) / 4);
          item.mesh.scale.setScalar(shrink);
          item.mesh.position.y = 0.08 + shrink * 0.1;
        }
        if (item.stayTime >= item.maxStay) {
          this.group.remove(item.mesh);
          this.flyingLogs.splice(i, 1);
        }
      }
    }
  }

  dispose() {
    for (const d of this.disposables) {
      d.dispose?.();
    }
  }
}
