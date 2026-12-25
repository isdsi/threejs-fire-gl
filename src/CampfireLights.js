// Dynamic multi-frequency flickering PointLights for campfire illumination.
import * as THREE from "three";

export class CampfireLights {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = "ThreeFireGL_Lights";

    this.mainLight = new THREE.PointLight(0xff9438, 4.2, 14, 1.5);
    this.mainLight.position.set(0, 0.58, 0);

    this.coalLight = new THREE.PointLight(0xff3d0a, 1.6, 5.5, 1.8);
    this.coalLight.position.set(0, 0.16, 0);

    this.group.add(this.mainLight, this.coalLight);
  }

  update({ time, intensity, wetness, windX, windZ, burst }) {
    // Non-periodic multi-frequency flicker (prime-like frequency ratios -> never repeats cleanly)
    const n1 = Math.sin(time * 7.3) * 0.45;
    const n2 = Math.sin(time * 13.7 + 1.4) * 0.3;
    const n3 = Math.sin(time * 23.1 + 2.9) * 0.15;
    const n4 = Math.sin(time * 3.1 + 0.5) * 0.1;
    const flick = 1.0 + (n1 + n2 + n3 + n4) * 0.18;

    const eff = Math.max(0, intensity * (1 - wetness * 0.55));
    const mainVal = (eff > 0.05 ? eff * 4.8 * flick : 0) + burst * 2.4;
    this.mainLight.intensity = mainVal;
    this.mainLight.position.set(
      windX * 0.08 + Math.sin(time * 9.1) * 0.045,
      0.42 + eff * 0.22 + Math.cos(time * 11.4) * 0.035,
      windZ * 0.08 + Math.cos(time * 8.3) * 0.045
    );

    // Warmer gold when blazing, deeper orange-red when smoldering
    this.mainLight.color.setHSL(0.062 + Math.min(0.032, eff * 0.025), 0.96, 0.56);

    const coalVal = Math.max(0.08, (0.25 + eff * 1.45) * (1 - wetness * 0.72));
    this.coalLight.intensity = coalVal * (0.9 + Math.sin(time * 2.9) * 0.1);
  }

  get mainPosition() {
    return this.mainLight.position;
  }

  get mainColor() {
    return this.mainLight.color;
  }
}
