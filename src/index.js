// threejs-fire-gl — Mobile-friendly WebGL2 2D-fluid volumetric 3D campfire library for Three.js.
import * as THREE from "three";
import { FluidFireSim, FLUID_PRESETS } from "./FluidFireSim.js";
import { FlameVolume } from "./FlameVolume.js";
import { CampfireProps } from "./CampfireProps.js";
import { CampfireParticles } from "./CampfireParticles.js";
import { CampfireLights } from "./CampfireLights.js";
import { CampfireAudioController } from "./audio/campfireAudio.js";

export { FLUID_PRESETS };

export const DEFAULT_TUNING = {
  buoyancy: 2.9,    // 수직 상승 힘 (불꽃 높이)
  vorticity: 8.8,   // 회오리/와류 강도
  turbAmp: 3.4,     // 좌우 흔들림/난류
  breeze: 0.85,     // 자연 바람 세기
  heightCool: 1.8,  // 상단 소멸 속도
  warpAmp: 0.022,   // 표면 미세 왜곡 (잔상 조절)
  sharpness: 0.55,  // 불꽃 윤곽 날카로움
  carveAmt: 0.24,   // 내부 어두운 틈새/찢김
  exposure: 1.12,   // 밝기 노출
};

export class ThreeFireGL {
  /**
   * @param {object} options
   * @param {THREE.WebGLRenderer} options.renderer  Required Three.js WebGLRenderer
   * @param {"low"|"med"|"high"} [options.quality="med"]
   * @param {number} [options.seed=7]
   * @param {boolean} [options.includeProps=true]  Include stone ring, coal bed & charred logs (set false for custom Blender GLB firepits)
   * @param {boolean} [options.includeGround=true] Include dark night ground plane
   * @param {boolean} [options.enableAudio=true]
   * @param {string|URL} [options.audioWorkletUrl] Custom URL for AudioWorklet module
   * @param {number} [options.initialVolume=0.8]
   */
  constructor({
    renderer,
    quality = "med",
    seed = 7,
    includeProps = true,
    includeGround = true,
    enableAudio = true,
    audioWorkletUrl = null,
    initialVolume = 0.8,
  } = {}) {
    if (!renderer) {
      throw new Error("ThreeFireGL requires a Three.js WebGLRenderer instance.");
    }
    this.renderer = renderer;
    this.group = new THREE.Group();
    this.group.name = "ThreeFireGL";

    this.sim = new FluidFireSim(renderer, { quality, seed });
    this.flame = new FlameVolume();
    this.particles = new CampfireParticles();
    this.lights = new CampfireLights();
    this.props = includeProps ? new CampfireProps({ seed, includeGround }) : null;

    if (this.props) this.group.add(this.props.group);
    this.group.add(this.flame.group, this.particles.group, this.lights.group);

    this.audio = enableAudio
      ? new CampfireAudioController({
          workletUrl: audioWorkletUrl,
          initialVolume,
          onRandomPop: (ev) => {
            if (this.state.isLit && this.state.intensity > 0.2) {
              const pos = [(Math.random() - 0.5) * 0.26, 0.14, (Math.random() - 0.5) * 0.26];
              this.particles.burstSparks({ count: Math.round(6 + (ev.strength ?? 0.5) * 20), pos, speed: 2.0 });
            }
          },
        })
      : null;

    this.state = {
      isLit: true,
      targetIntensity: 0.95,
      intensity: 0.95,
      wetness: 0,
      targetWetness: 0,
      windAngle: 0.35,
      windTimer: 0,
      windPeak: 0,
      burstTimer: 0,
      burstPos: [0.5, 0.14],
      waterBurstTimer: 0,
      popClock: 1.0,
      time: 0,
      simAccum: 0,
      prevIntensity: 0.95,
    };

    this.tuning = { ...DEFAULT_TUNING };
    this.setTuning(this.tuning);

    // Warm up ~30 steps immediately so a full living flame is visible on the very first frame!
    this.warmup(30);
  }

  getTuning() {
    return { ...this.tuning };
  }

  setTuning(partial = {}) {
    Object.assign(this.tuning, partial);
    this.sim.setTuning(this.tuning);
    this.flame.setTuning(this.tuning);
    return this.getTuning();
  }

  resetTuning() {
    return this.setTuning({ ...DEFAULT_TUNING });
  }

  warmup(steps = 30) {
    const dt = this.sim.simDt;
    for (let i = 0; i < steps; i++) {
      this.sim.step(dt, {
        intensity: this.state.isLit ? this.state.intensity : 0,
        wetness: this.state.wetness,
      });
    }
  }

  setQuality(quality) {
    this.sim.setQuality(quality);
    if (this.state.isLit) {
      this.warmup(28);
    }
  }

  get quality() {
    return this.sim.quality;
  }

  get resolutionLabel() {
    return this.sim.resolutionLabel;
  }

  setState(next, { immediate = false } = {}) {
    if (!next) return;
    const s = this.state;
    if (typeof next.isLit === "boolean") s.isLit = next.isLit;
    if (typeof next.intensity === "number") {
      s.targetIntensity = s.isLit ? Math.max(0.25, next.intensity) : 0.0;
    } else if (next.isLit === false) {
      s.targetIntensity = 0.0;
    }
    if (typeof next.wetness === "number") {
      s.targetWetness = Math.max(0, Math.min(1, next.wetness));
    }
    if (typeof next.windAngle === "number") {
      s.windAngle = next.windAngle;
    }
    if (typeof next.windStrength === "number" && next.windStrength > 0.25 && s.windTimer < 0.8) {
      s.windTimer = Math.max(s.windTimer, 2.0 * next.windStrength);
      s.windPeak = Math.max(s.windPeak, next.windStrength);
    }
    if (immediate) {
      s.intensity = s.targetIntensity;
      s.wetness = s.targetWetness;
    }
  }

  trigger(action, payload = {}) {
    const s = this.state;
    const pos = payload.pos || [(Math.random() - 0.5) * 0.22, 0.14, (Math.random() - 0.5) * 0.22];
    const strength = payload.strength ?? 1.0;
    const pan = Math.max(-1, Math.min(1, pos[0] * 3.5));

    if (action === "ignite") {
      s.isLit = true;
      s.targetIntensity = Math.max(s.targetIntensity, 0.95);
      s.burstTimer = 0.35;
      s.burstPos = [0.5, 0.14];
      this.particles.burstSparks({ count: 75, pos, speed: 2.6, spread: 0.7 });
      this.audio?.trigger("ignite", { strength, pan });
    } else if (action === "stoke") {
      s.isLit = true;
      const onLand = (landPos) => {
        s.burstTimer = 0.32;
        s.burstPos = [0.5 + landPos.x * 0.5, 0.14];
        this.particles.burstSparks({
          count: 95,
          pos: [landPos.x, landPos.y + 0.06, landPos.z],
          speed: 3.0,
          spread: 0.85,
          size: 0.065,
        });
        this.audio?.trigger("wood-thud", { strength, pan });
        this.audio?.trigger("stoke", { strength, pan });
      };
      if (this.props) {
        this.props.tossLog(onLand);
      } else {
        onLand(new THREE.Vector3(pos[0], pos[1], pos[2]));
      }
    } else if (action === "pop") {
      s.burstTimer = 0.14;
      s.burstPos = [0.5 + pos[0] * 0.6, 0.16];
      this.particles.burstSparks({ count: 60, pos, speed: 3.1, spread: 0.95, size: 0.062 });
      this.audio?.trigger("pop", { strength, pan });
    } else if (action === "gust") {
      if (typeof payload.windAngle === "number") s.windAngle = payload.windAngle;
      s.windTimer = 2.5;
      s.windPeak = Math.max(0.95, strength);
      this.particles.burstSparks({ count: 40, pos, speed: 2.4, spread: 0.8 });
      this.audio?.trigger("gust", { strength, pan });
    } else if (action === "water") {
      const prevHot = Math.min(1, s.intensity / 1.05);
      s.waterBurstTimer = 0.55;
      s.targetWetness = Math.min(1, s.targetWetness + 0.55);
      this.particles.spawnWaterSplash({ hot: prevHot });
      this.audio?.trigger("water", { hot: prevHot, pan });
    }
  }

  async enableSound() {
    return (await this.audio?.enable()) ?? false;
  }

  async disableSound() {
    await this.audio?.disable();
  }

  async toggleSound() {
    return (await this.audio?.toggle()) ?? false;
  }

  setVolume(v) {
    this.audio?.setVolume(v);
  }

  getVolume() {
    return this.audio?.volume ?? 0.8;
  }

  isSoundOn() {
    return !!this.audio?.enabled;
  }

  update(dtReal, camera = null) {
    const dt = Math.min(0.05, Math.max(0.001, dtReal));
    const s = this.state;
    s.time += dt;

    // Ease intensity & wetness smoothly
    const k = s.intensity < s.targetIntensity ? 3.2 : 1.7;
    s.prevIntensity = s.intensity;
    s.intensity += (s.targetIntensity - s.intensity) * (1 - Math.exp(-k * dt));
    s.wetness += (s.targetWetness - s.wetness) * (1 - Math.exp(-2.2 * dt));
    if (s.targetWetness > 0) {
      s.targetWetness = Math.max(0, s.targetWetness - dt * 0.045);
    }

    // Gust envelope + natural wandering outdoor breeze (drifts direction & strength over 6-20s
    // so the campfire organically cycles through upright multi-tongues, wind-swept leans, and wide flickers!)
    s.windTimer = Math.max(0, s.windTimer - dt);
    const gustEnv = s.windTimer > 0 ? Math.sin(Math.PI * (1 - s.windTimer / 2.5)) * s.windPeak : 0;
    const wanderDir = s.windAngle + Math.sin(s.time * 0.17) * 0.95 + Math.cos(s.time * 0.07) * 0.55;
    const wanderAmp =
      (0.5 + 0.5 * Math.sin(s.time * 0.29 + 0.7)) *
      (0.32 + 0.48 * Math.max(0, Math.sin(s.time * 0.63) + Math.cos(s.time * 0.41) * 0.6));
    const totalWind = gustEnv * 2.2 + wanderAmp * this.tuning.breeze;
    const windX = Math.cos(wanderDir) * totalWind;
    const windZ = Math.sin(wanderDir) * totalWind;

    s.burstTimer = Math.max(0, s.burstTimer - dt);
    s.waterBurstTimer = Math.max(0, s.waterBurstTimer - dt);
    const burstAmt = s.burstTimer > 0 ? Math.min(1, s.burstTimer * 4.0) : 0;
    const waterBurstAmt = s.waterBurstTimer > 0 ? Math.min(1, s.waterBurstTimer * 2.5) : 0;

    // Step 2D dual-slice GPU fluid solver at stable timestep
    s.simAccum += dt;
    let steps = 0;
    while (s.simAccum >= this.sim.simDt && steps < 2) {
      this.sim.step(this.sim.simDt, {
        intensity: s.isLit ? s.intensity : 0,
        wetness: s.wetness,
        windX,
        windZ,
        burst: burstAmt,
        burstPos: s.burstPos,
        waterBurst: waterBurstAmt,
      });
      s.simAccum -= this.sim.simDt;
      steps += 1;
    }
    if (steps === 2) s.simAccum = Math.min(s.simAccum, this.sim.simDt);

    // Occasional ambient random spark pops when audio isn't driving them
    if (!this.isSoundOn() && s.isLit && s.intensity > 0.28) {
      s.popClock -= dt;
      if (s.popClock <= 0) {
        s.popClock = 0.85 + Math.random() * 2.6;
        this.particles.burstSparks({
          count: 8 + Math.floor(Math.random() * 14),
          pos: [(Math.random() - 0.5) * 0.24, 0.16, (Math.random() - 0.5) * 0.24],
          speed: 2.1,
        });
      }
    }

    // Update 3D visuals
    this.lights.update({
      time: s.time,
      intensity: s.isLit ? s.intensity : 0,
      wetness: s.wetness,
      windX,
      windZ,
      burst: burstAmt,
    });

    this.flame.update({
      texture: this.sim.texture,
      time: s.time,
      intensity: s.isLit ? s.intensity : 0,
      wetness: s.wetness,
      windX,
      windZ,
    });

    if (this.props) {
      this.props.update(dt, {
        time: s.time,
        intensity: s.isLit ? s.intensity : 0,
        wind: Math.abs(gustEnv),
        wetness: s.wetness,
        lightPos: this.lights.mainPosition,
        lightColor: this.lights.mainColor,
      });
    }

    this.particles.update(dt, {
      time: s.time,
      intensity: s.isLit ? s.intensity : 0,
      windX,
      windZ,
    });

    // Update procedural audio with live camera distance & azimuth
    if (this.audio && this.audio.enabled) {
      let camDist = 2.5;
      let camAz = 0;
      if (camera) {
        const wp = new THREE.Vector3();
        this.group.getWorldPosition(wp);
        const dx = camera.position.x - wp.x;
        const dy = camera.position.y - (wp.y + 0.35);
        const dz = camera.position.z - wp.z;
        camDist = Math.hypot(dx, dy, dz);
        camAz = Math.atan2(dx, dz);
      }
      const dhrr = (s.intensity - s.prevIntensity) / dt;
      this.audio.update({
        intensity: s.isLit ? s.intensity : 0.02,
        hrr: s.isLit ? Math.max(0.2, s.intensity) : 0.05,
        dhrr,
        wind: Math.abs(gustEnv),
        camDist,
        camAz,
      });
    }
  }

  dispose() {
    this.sim.dispose();
    this.flame.dispose();
    this.particles.dispose();
    this.props?.dispose();
    this.audio?.dispose();
  }
}

export default ThreeFireGL;
