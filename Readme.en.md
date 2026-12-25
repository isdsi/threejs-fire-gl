# threejs-fire-gl

**English | [한국어](./Readme.ko.md)**

![threejs-fire-gl screenshot](./images/screenshot.png)

A real-time **2D-fluid volumetric 3D campfire** library for Three.js designed to run at **60 FPS** on smartphones and mainstream PCs using **WebGL2**.

Instead of running a heavy 3D voxel fluid solver or requiring WebGPU-only features, `threejs-fire-gl` packs **two orthogonal 2D Navier-Stokes combustion slices (XY + ZY)** into a single `2W × H` render target and projects them onto crossed 3D volumetric flame sheets. This reduces compute cost by roughly **30×** compared to 3D voxel grids while delivering chaotic, continuously evolving, never-repeating flames.

---

## 1. Features

- **Real-Time Dual-Slice 2D Fluid Combustion (`FluidFireSim`)**
  - Solves buoyancy, vorticity confinement, multi-scale curl turbulence, Jacobi pressure projection, and coupled fuel/temperature/soot/smoke combustion on the GPU every frame.
  - Five intermittent pyrolysis emitters across the log pile and height-accelerated radiative cooling create sharp, asymmetric, multi-tongue flames.
  - Supports live quality switching (`low: 64×96×2`, `med: 96×144×2`, `high: 128×192×2`) with zero page reload.
- **Blackbody 3D Flame Sheets (`FlameVolume`)**
  - Planck-inspired blackbody color ramp (crimson → orange → gold → incandescent white-yellow), blue chemiluminescence roots, and a separate lit smoke / white steam pass.
  - Uses `NormalBlending` with steep iso-contour edges to preserve dark gaps and crisp flame silhouettes instead of washing out into a uniform glowing cylinder.
- **3D Firepit Props & Firewood Toss (`CampfireProps`)**
  - Includes smooth natural camp stones, a domain-warped glowing coal bed, and charred teepee logs with glowing ember fissures.
  - Calling `trigger("stoke")` launches a 3D firewood log along a parabolic arc into the pit, triggering an ember burst and gradually burning down.
  - Set `includeProps: false` to place only the fire, particles, and lights on top of external 3D world assets (such as Blender GLB firepits).
- **3D GPU Particles & Dynamic Lighting (`CampfireParticles`, `CampfireLights`)**
  - Rising golden sparks, parabolic 3D water droplets, billowing white steam clouds when water hits hot coals, and two non-periodic flickering `PointLight`s.
- **Procedural Web Audio (`CampfireAudioController`)**
  - Zero audio sample files: synthesizes fire roar, crackles, pops, wind gusts, and outdoor reverb in real time, plus procedural water splash/sizzle and wood-landing impact sounds. Automatically falls back to a lightweight Web Audio synth if `AudioWorklet` is unavailable.

---

## 2. Source Structure

```text
threejs-fire-gl/
├── src/
│   ├── index.js                 # Public ThreeFireGL class (state, actions, tuning, update loop)
│   ├── FluidFireSim.js          # WebGL2 dual-slice 2D Navier-Stokes combustion fluid solver
│   ├── FlameVolume.js           # 4-plane crossed 3D flame volume, blackbody & smoke/steam shaders
│   ├── CampfireProps.js         # Smooth stone ring, ember coal bed, charred logs, 3D log toss
│   ├── CampfireParticles.js     # 3D sparks, water droplets, and billowing steam particles
│   ├── CampfireLights.js        # Non-periodic flickering main & coal PointLights
│   └── audio/
│       ├── campfireAudio.js     # Procedural audio controller + water sizzle & wood thud SFX
│       ├── worklet.js           # AudioWorklet processor (from procedural-fire, MIT)
│       └── fire-dsp.js          # Procedural campfire DSP engine (from procedural-fire, MIT)
├── demo/
│   └── index.html               # Standalone interactive sandbox demo
├── vite.config.js               # Demo dev server & ES library build config
├── package.json
├── Readme.en.md                 # English documentation
├── Readme.ko.md                 # Korean documentation
├── LICENSE                      # MIT License (OpenGameStudios)
└── LICENSE.procedural-fire      # Third-party MIT license notice (Leon Lin)
```

---

## 3. Installation & Running the Standalone Demo

Requires Node.js 18+.

```bash
cd threejs-fire-gl
npm install
npm run dev
```

- Desktop: open `http://localhost:5173`
- Smartphone (same Wi-Fi): open `Network: http://<LAN-IP>:5173` printed in the terminal (**works over plain HTTP with WebGL2**)

---

## 4. Building the Library

```bash
cd threejs-fire-gl
npm install
npm run build
```

This generates the library bundle in `dist/` (with `three` kept external as a peer dependency):
- `dist/threejs-fire-gl.es.js` — ES Module library bundle
- `dist/audio/worklet.js`, `dist/audio/fire-dsp.js` — AudioWorklet runtime modules

---

## 5. Usage in a Three.js Project

```js
import * as THREE from "three";
import { ThreeFireGL, DEFAULT_TUNING } from "threejs-fire-gl";

const campfire = new ThreeFireGL({
  renderer,                       // THREE.WebGLRenderer (required)
  quality: "med",                 // "low" | "med" | "high"
  seed: 7,                        // Deterministic layout/turbulence seed
  includeProps: true,             // Set false to mount on external GLB firepits
  includeGround: true,            // Include dark night ground plane
  enableAudio: true,              // Enable procedural Web Audio
  audioWorkletUrl: "/fire-audio/worklet.js", // Custom served URL for AudioWorklet
  initialVolume: 0.8,
});

scene.add(campfire.group);

// Apply shared state (e.g. multiplayer server sync)
campfire.setState({
  isLit: true,
  intensity: 0.95,
  wetness: 0.0,
  windStrength: 0.2,
  windAngle: 0.35,
});

// Trigger interactive actions
campfire.trigger("ignite"); // Re-ignite fire
campfire.trigger("stoke");  // Toss 3D log + spark burst + wood thud & crackle
campfire.trigger("pop");    // Resin pop + flying sparks
campfire.trigger("gust");   // Wind gust
campfire.trigger("water");  // Water droplets + steam clouds + sizzle SFX + cooling

// Live quality & parameter tuning
campfire.setQuality("low");
campfire.setTuning({ buoyancy: 3.1, vorticity: 9.0, warpAmp: 0.02 });

// Audio controls (call inside a user gesture handler for browser autoplay policy)
await campfire.toggleSound();
campfire.setVolume(0.75);

// Render loop
function animate(dt) {
  campfire.update(dt, camera);
  renderer.render(scene, camera);
}

// Cleanup
campfire.dispose();
```

### Real-Time Tuning Parameters (`DEFAULT_TUNING`)

| Key | Default | Description |
| :--- | :---: | :--- |
| `buoyancy` | `2.9` | Vertical thermal buoyancy (flame height) |
| `vorticity` | `8.8` | Vorticity confinement strength (curling tongues) |
| `turbAmp` | `3.4` | Multi-scale curl turbulence amplitude |
| `breeze` | `0.85` | Ambient wandering breeze strength |
| `heightCool` | `1.8` | Height-dependent cooling and tip extinction rate |
| `warpAmp` | `0.022` | Sub-grid surface warp amplitude |
| `sharpness` | `0.55` | Flame sheet edge crispness (`0..1`) |
| `carveAmt` | `0.24` | Internal dark-gap carving intensity |
| `exposure` | `1.12` | Flame brightness / exposure multiplier |

---

## 6. Authors & License

- **Authors**: **OpenGameStudios (ISDSI, Antigravity)**
- **License**: **MIT License** — free for commercial use, modification, and redistribution. See [LICENSE](./LICENSE) for details.
- **Third-Party Open-Source Notice**:
  - `src/audio/worklet.js` and `src/audio/fire-dsp.js` include the procedural campfire audio DSP from [`Leonxlnx/procedural-fire`](https://github.com/Leonxlnx/procedural-fire) (Copyright (c) 2026 Leon Lin, **MIT License**). See [LICENSE.procedural-fire](./LICENSE.procedural-fire).
