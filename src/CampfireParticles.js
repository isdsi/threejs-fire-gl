// 3D particle system for rising glowing sparks, arcing water droplets, and billowing white steam.
import * as THREE from "three";

const SPARK_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
attribute float aTemp;
varying float vAlpha;
varying float vTemp;
void main() {
  vAlpha = aAlpha;
  vTemp = aTemp;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * (260.0 / max(-mv.z, 0.4)), 1.5, 22.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SPARK_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
varying float vTemp;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0 || vAlpha <= 0.005) discard;
  float core = exp(-r * r * 4.5);
  vec3 col = mix(vec3(1.0, 0.24, 0.02), vec3(1.0, 0.94, 0.72), vTemp);
  gl_FragColor = vec4(col * (1.2 + vTemp * 0.8), core * vAlpha);
}
`;

const WATER_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * (280.0 / max(-mv.z, 0.4)), 2.0, 48.0);
  gl_Position = projectionMatrix * mv;
}
`;

const WATER_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uSoftness;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0 || vAlpha <= 0.005) discard;
  float a = pow(1.0 - r * r, uSoftness) * vAlpha;
  gl_FragColor = vec4(uColor, a);
}
`;

export class CampfireParticles {
  constructor({ maxSparks = 420, maxDrops = 120, maxSteam = 90 } = {}) {
    this.group = new THREE.Group();
    this.group.name = "ThreeFireGL_Particles";

    // 1) Sparks
    this.maxSparks = maxSparks;
    this.sparks = Array.from({ length: maxSparks }, () => ({
      alive: false,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 1,
      size: 0.04,
      seed: Math.random() * 100,
    }));
    this.sparkPos = new Float32Array(maxSparks * 3);
    this.sparkAlpha = new Float32Array(maxSparks);
    this.sparkSize = new Float32Array(maxSparks);
    this.sparkTemp = new Float32Array(maxSparks);

    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute("position", new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparkGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.sparkAlpha, 1));
    this.sparkGeo.setAttribute("aSize", new THREE.BufferAttribute(this.sparkSize, 1));
    this.sparkGeo.setAttribute("aTemp", new THREE.BufferAttribute(this.sparkTemp, 1));
    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.sparkPoints.renderOrder = 5;
    this.group.add(this.sparkPoints);

    // 2) Water droplets
    this.maxDrops = maxDrops;
    this.drops = Array.from({ length: maxDrops }, () => ({
      alive: false,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 0.5,
      size: 0.05,
    }));
    this.dropPos = new Float32Array(maxDrops * 3);
    this.dropAlpha = new Float32Array(maxDrops);
    this.dropSize = new Float32Array(maxDrops);
    this.dropGeo = new THREE.BufferGeometry();
    this.dropGeo.setAttribute("position", new THREE.BufferAttribute(this.dropPos, 3));
    this.dropGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.dropAlpha, 1));
    this.dropGeo.setAttribute("aSize", new THREE.BufferAttribute(this.dropSize, 1));
    this.dropMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(0x9ed8ff) },
        uSoftness: { value: 1.5 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dropPoints = new THREE.Points(this.dropGeo, this.dropMat);
    this.dropPoints.frustumCulled = false;
    this.dropPoints.renderOrder = 6;
    this.group.add(this.dropPoints);

    // 3) Billowing white steam puffs (when water hits hot coals)
    this.maxSteam = maxSteam;
    this.steam = Array.from({ length: maxSteam }, () => ({
      alive: false,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 2,
      delay: 0,
      baseSize: 0.25,
      alphaMax: 0.35,
    }));
    this.steamPos = new Float32Array(maxSteam * 3);
    this.steamAlpha = new Float32Array(maxSteam);
    this.steamSize = new Float32Array(maxSteam);
    this.steamGeo = new THREE.BufferGeometry();
    this.steamGeo.setAttribute("position", new THREE.BufferAttribute(this.steamPos, 3));
    this.steamGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.steamAlpha, 1));
    this.steamGeo.setAttribute("aSize", new THREE.BufferAttribute(this.steamSize, 1));
    this.steamMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(0xe6eef6) },
        uSoftness: { value: 2.3 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.steamPoints = new THREE.Points(this.steamGeo, this.steamMat);
    this.steamPoints.frustumCulled = false;
    this.steamPoints.renderOrder = 5;
    this.group.add(this.steamPoints);

    this.drizzleAccum = 0;
  }

  burstSparks({ count = 45, pos = [0, 0.16, 0], speed = 2.2, spread = 0.75, size = 0.055 } = {}) {
    let spawned = 0;
    for (let i = 0; i < this.maxSparks && spawned < count; i++) {
      const p = this.sparks[i];
      if (p.alive) continue;
      p.alive = true;
      p.x = pos[0] + (Math.random() - 0.5) * 0.18;
      p.y = pos[1] + Math.random() * 0.1;
      p.z = pos[2] + (Math.random() - 0.5) * 0.18;
      const a = Math.random() * Math.PI * 2;
      const rSp = Math.random() * speed * spread;
      p.vx = Math.cos(a) * rSp;
      p.vy = speed * (0.45 + Math.random() * 0.85);
      p.vz = Math.sin(a) * rSp;
      p.life = 0;
      p.maxLife = 0.65 + Math.random() * 1.45;
      p.size = size * (0.65 + Math.random() * 0.85);
      p.seed = Math.random() * 100;
      spawned += 1;
    }
  }

  spawnWaterSplash({ hot = 0.8 } = {}) {
    const sideAngle = Math.random() * Math.PI * 2;
    const sx = Math.cos(sideAngle) * 0.85;
    const sz = Math.sin(sideAngle) * 0.85;

    let dCount = 0;
    for (let i = 0; i < this.maxDrops && dCount < 65; i++) {
      const d = this.drops[i];
      if (d.alive) continue;
      d.alive = true;
      d.x = sx + (Math.random() - 0.5) * 0.25;
      d.y = 1.25 + Math.random() * 0.35;
      d.z = sz + (Math.random() - 0.5) * 0.25;
      d.vx = -sx * (1.8 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.4;
      d.vy = -0.35 + (Math.random() - 0.5) * 0.35;
      d.vz = -sz * (1.8 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.4;
      d.life = 0;
      d.maxLife = 0.42 + Math.random() * 0.22;
      d.size = 0.04 + Math.random() * 0.04;
      dCount += 1;
    }

    const steamTarget = Math.round(24 + hot * 40);
    let sCount = 0;
    for (let i = 0; i < this.maxSteam && sCount < steamTarget; i++) {
      const s = this.steam[i];
      if (s.alive) continue;
      s.alive = true;
      s.x = (Math.random() - 0.5) * 0.42;
      s.y = 0.14 + Math.random() * 0.12;
      s.z = (Math.random() - 0.5) * 0.42;
      s.vx = (Math.random() - 0.5) * 0.35;
      s.vy = 0.55 + Math.random() * 0.75;
      s.vz = (Math.random() - 0.5) * 0.35;
      s.delay = 0.15 + Math.random() * 0.32;
      s.life = 0;
      s.maxLife = 1.4 + Math.random() * 1.4;
      s.baseSize = 0.22 + Math.random() * 0.2;
      s.alphaMax = 0.2 + hot * 0.28;
      sCount += 1;
    }
  }

  update(dt, { time, intensity, windX, windZ }) {
    // Ambient spark drizzle proportional to fire intensity (crisp rising golden embers like Photos #3 & #5)
    if (intensity > 0.18) {
      this.drizzleAccum += dt * (6.5 + intensity * 15.0);
      while (this.drizzleAccum >= 1) {
        this.drizzleAccum -= 1;
        this.burstSparks({
          count: 1,
          pos: [(Math.random() - 0.5) * 0.24, 0.24, (Math.random() - 0.5) * 0.24],
          speed: 1.65,
          spread: 0.55,
          size: 0.036,
        });
      }
    }

    // Update sparks
    for (let i = 0; i < this.maxSparks; i++) {
      const p = this.sparks[i];
      if (!p.alive) {
        this.sparkAlpha[i] = 0;
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.alive = false;
        this.sparkAlpha[i] = 0;
        continue;
      }
      const t = p.life / p.maxLife;
      // Swirling curl-like drift + wind
      const swirlX = Math.sin(time * 4.5 + p.seed + p.y * 5.0) * 1.15;
      const swirlZ = Math.cos(time * 4.1 + p.seed * 1.3 + p.y * 4.7) * 1.15;
      p.vx += (swirlX + windX * 2.4) * dt;
      p.vz += (swirlZ + windZ * 2.4) * dt;
      p.vy += (0.55 - p.vy * 0.65) * dt;
      p.vx *= Math.exp(-1.4 * dt);
      p.vz *= Math.exp(-1.4 * dt);

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const flicker = 0.72 + 0.28 * Math.sin(time * 28.0 + p.seed * 3.0);
      this.sparkPos[i * 3] = p.x;
      this.sparkPos[i * 3 + 1] = p.y;
      this.sparkPos[i * 3 + 2] = p.z;
      this.sparkAlpha[i] = (1 - t) * (1 - t * 0.35) * flicker;
      this.sparkSize[i] = p.size * (1 - t * 0.45);
      this.sparkTemp[i] = Math.max(0, 1 - t * 1.15);
    }
    this.sparkGeo.attributes.position.needsUpdate = true;
    this.sparkGeo.attributes.aAlpha.needsUpdate = true;
    this.sparkGeo.attributes.aSize.needsUpdate = true;
    this.sparkGeo.attributes.aTemp.needsUpdate = true;

    // Update water droplets
    for (let i = 0; i < this.maxDrops; i++) {
      const d = this.drops[i];
      if (!d.alive) {
        this.dropAlpha[i] = 0;
        continue;
      }
      d.life += dt;
      if (d.life >= d.maxLife || d.y < 0.04) {
        d.alive = false;
        this.dropAlpha[i] = 0;
        continue;
      }
      d.vy -= 5.8 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      this.dropPos[i * 3] = d.x;
      this.dropPos[i * 3 + 1] = d.y;
      this.dropPos[i * 3 + 2] = d.z;
      this.dropAlpha[i] = 0.85 * (1 - d.life / d.maxLife);
      this.dropSize[i] = d.size;
    }
    this.dropGeo.attributes.position.needsUpdate = true;
    this.dropGeo.attributes.aAlpha.needsUpdate = true;
    this.dropGeo.attributes.aSize.needsUpdate = true;

    // Update white steam puffs
    for (let i = 0; i < this.maxSteam; i++) {
      const s = this.steam[i];
      if (!s.alive) {
        this.steamAlpha[i] = 0;
        continue;
      }
      if (s.delay > 0) {
        s.delay -= dt;
        this.steamAlpha[i] = 0;
        continue;
      }
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.alive = false;
        this.steamAlpha[i] = 0;
        continue;
      }
      const t = s.life / s.maxLife;
      s.x += (s.vx + windX * 0.65) * dt;
      s.y += s.vy * dt;
      s.z += (s.vz + windZ * 0.65) * dt;
      s.vy *= Math.exp(-0.45 * dt);

      this.steamPos[i * 3] = s.x;
      this.steamPos[i * 3 + 1] = s.y;
      this.steamPos[i * 3 + 2] = s.z;
      this.steamAlpha[i] = s.alphaMax * Math.sin(Math.min(1, t * 3.5) * Math.PI * 0.5) * (1 - t);
      this.steamSize[i] = s.baseSize * (1 + t * 2.3);
    }
    this.steamGeo.attributes.position.needsUpdate = true;
    this.steamGeo.attributes.aAlpha.needsUpdate = true;
    this.steamGeo.attributes.aSize.needsUpdate = true;
  }

  dispose() {
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.dropGeo.dispose();
    this.dropMat.dispose();
    this.steamGeo.dispose();
    this.steamMat.dispose();
  }
}
