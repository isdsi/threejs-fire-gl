# threejs-fire-gl

**[English](./Readme.en.md) | 한국어**

![threejs-fire-gl 스크린샷](./images/screenshot.png)

스마트폰 및 일반 PC(WebGL2) 환경에서도 **60 FPS**로 구동되는 실시간 **2D 유체 연소 볼류메트릭 3D 모닥불** Three.js 라이브러리입니다.

3D 복셀 유체 시뮬레이션의 높은 GPU 부하와 WebGPU 호환성 제약을 피하기 위해, **직교하는 2개의 2D Navier-Stokes 유체 연소 평면(XY + ZY)**을 단일 렌더 타깃(`2W × H`)에 패킹해 시뮬레이션하고 3D 교차 볼륨 시트에 투영합니다. 이를 통해 **약 1/30 수준의 연산량**으로 매 순간 형태가 변하고 절대 반복되지 않는 모닥불을 구현합니다.

---

## 1. 주요 기능

- **실시간 2D 이중 슬라이스 유체 연소 (`FluidFireSim`)**
  - 부력(Buoyancy), 와도 구속(Vorticity Confinement), 다중 스케일 Curl 난류, Jacobi 압력 투영, 연료·온도·그을음·연기/수증기 스칼라 연소 방정식을 GPU에서 매 프레임 계산합니다.
  - 간헐적으로 강약이 엇갈리는 5개 발화점과 높이별 냉각으로 날카롭고 비대칭적인 다중 화염 혀를 생성합니다.
  - `low (64×96×2)` · `med (96×144×2)` · `high (128×192×2)` 화질을 새로고침 없이 실시간 전환할 수 있습니다.
- **흑체 복사 3D 불꽃 시트 (`FlameVolume`)**
  - Planck 근사 흑체 색온도(진홍 → 주황 → 황금 → 백황)와 푸른 연소 뿌리(chemiluminescence), 연기/흰 수증기 패스를 지원합니다.
  - `NormalBlending` + 가파른 Iso-contour 경계로 불꽃 사이의 어두운 틈새(Dark Gaps)와 윤곽을 선명하게 유지합니다.
- **3D 화덕 소품 & 장작 던지기 (`CampfireProps`)**
  - 자연석 화덕, 도메인 워핑된 발광 숯 바닥, 균열 발광 티피 장작을 기본 포함합니다.
  - `trigger("stoke")` 호출 시 3D 장작이 포물선으로 날아와 착지하고 서서히 타들어가는 애니메이션을 재생합니다.
  - `includeProps: false` 옵션으로 외부 3D 월드(Blender GLB 화덕 등) 위에 불꽃·파티클·광원만 배치할 수 있습니다.
- **3D GPU 파티클 & 동적 광원 (`CampfireParticles`, `CampfireLights`)**
  - 상승 불티(Sparks), 3D 포물선 물방울, 물이 숯에 닿을 때 피어오르는 흰 수증기 폭발, 비주기적 다중 주파수 플리커링 `PointLight` 2개를 제공합니다.
- **절차적 Web Audio (`CampfireAudioController`)**
  - 외부 음원 파일 없이 불길·타닥거림·바람·야외 울림을 실시간 합성하며, 물 뿌리기 "촤악/치이익" 사운드와 장작 착지 충격음을 함께 제공합니다. AudioWorklet을 지원하지 않는 환경에서는 경량 Web Audio 합성기로 자동 폴백합니다.

---

## 2. 소스 구조

```text
threejs-fire-gl/
├── src/
│   ├── index.js                 # ThreeFireGL 공개 클래스 및 통합 상태/튜닝/루프 제어
│   ├── FluidFireSim.js          # WebGL2 이중 슬라이스 2D Navier-Stokes 연소 유체 솔버
│   ├── FlameVolume.js           # 4겹 교차 3D 볼륨 메쉬, 흑체 색온도·연기/수증기 셰이더
│   ├── CampfireProps.js         # 자연석 화덕, 숯 바닥, 균열 장작, 3D 장작 던지기 애니메이션
│   ├── CampfireParticles.js     # 3D 불티(Sparks), 물방울, 흰 수증기 파티클 시스템
│   ├── CampfireLights.js        # 비주기적 플리커링 주 광원 + 숯불 보조 PointLight
│   └── audio/
│       ├── campfireAudio.js     # 절차적 모닥불 오디오 컨트롤러 + 물 치이익/장작 충격음
│       ├── worklet.js           # AudioWorklet 프로세서 (procedural-fire MIT 기반)
│       └── fire-dsp.js          # 모닥불 DSP 합성 모듈 (procedural-fire MIT 기반)
├── demo/
│   └── index.html               # 독립 실행용 인터랙티브 데모 페이지
├── vite.config.js               # 데모 실행 및 ES 라이브러리 번들 빌드 설정
├── package.json
├── Readme.ko.md                 # 한국어 문서
├── Readme.en.md                 # 영문 문서
├── LICENSE                      # MIT License (OpenGameStudios)
└── LICENSE.procedural-fire      # 서드파티 MIT 라이선스 고지 (Leon Lin)
```

---

## 3. 설치 및 실행 방법 (독립 데모)

Node.js 18 이상 환경에서 실행합니다.

```bash
cd threejs-fire-gl
npm install
npm run dev
```

- PC 접속: `http://localhost:5173`
- 스마트폰 접속 (같은 Wi-Fi): 터미널에 출력되는 `Network: http://<내부IP>:5173` 주소로 접속 (**HTTP 환경에서도 WebGL2로 바로 동작**)

---

## 4. 빌드 방법 (라이브러리 번들 생성)

```bash
cd threejs-fire-gl
npm install
npm run build
```

빌드가 완료되면 `dist/` 폴더에 다음 결과물이 생성됩니다(`three`는 peerDependency로 외부화됨):
- `dist/threejs-fire-gl.es.js` — ES Module 라이브러리 번들
- `dist/audio/worklet.js`, `dist/audio/fire-dsp.js` — AudioWorklet 런타임 파일

---

## 5. Three.js 프로젝트에서 사용하기

```js
import * as THREE from "three";
import { ThreeFireGL, DEFAULT_TUNING } from "threejs-fire-gl";

const campfire = new ThreeFireGL({
  renderer,                       // THREE.WebGLRenderer (필수)
  quality: "med",                 // "low" | "med" | "high"
  seed: 7,                        // 장작/돌/난류 시드
  includeProps: true,             // 외부 GLB 화덕 위에 얹을 때는 false
  includeGround: true,            // 기본 바닥 포함 여부
  enableAudio: true,              // 절차적 사운드 활성화
  audioWorkletUrl: "/fire-audio/worklet.js", // 서빙 경로 지정 가능
  initialVolume: 0.8,
});

scene.add(campfire.group);

// 상태 반영 (멀티플레이어 서버 동기화 등)
campfire.setState({
  isLit: true,
  intensity: 0.95,
  wetness: 0.0,
  windStrength: 0.2,
  windAngle: 0.35,
});

// 인터랙션 액션 트리거
campfire.trigger("ignite"); // 재점화
campfire.trigger("stoke");  // 3D 장작 던지기 + 불티 폭발 + 사운드
campfire.trigger("pop");    // 타닥 불티 튀기기
campfire.trigger("gust");   // 돌풍
campfire.trigger("water");  // 물방울 + 흰 수증기 + 치이익 사운드 + 냉각

// 실시간 화질/파라미터 변경
campfire.setQuality("low");
campfire.setTuning({ buoyancy: 3.1, vorticity: 9.0, warpAmp: 0.02 });

// 사운드 제어 (사용자 제스처 핸들러 내부에서 호출 권장)
await campfire.toggleSound();
campfire.setVolume(0.75);

// 애니메이션 루프
function animate(dt) {
  campfire.update(dt, camera);
  renderer.render(scene, camera);
}

// 정리
campfire.dispose();
```

### 실시간 튜닝 파라미터 (`DEFAULT_TUNING`)

| 키 | 기본값 | 설명 |
| :--- | :---: | :--- |
| `buoyancy` | `2.9` | 수직 상승 부력 (불꽃 높이) |
| `vorticity` | `8.8` | 와도 구속 강도 (회오리/말림) |
| `turbAmp` | `3.4` | 다중 스케일 난류 흔들림 |
| `breeze` | `0.85` | 평소 자연 바람 세기 |
| `heightCool` | `1.8` | 상단 냉각 및 끝단 소멸 속도 |
| `warpAmp` | `0.022` | 서브그리드 표면 미세 왜곡 |
| `sharpness` | `0.55` | 불꽃 시트 윤곽 날카로움 (`0~1`) |
| `carveAmt` | `0.24` | 내부 어두운 틈새 찢김 정도 |
| `exposure` | `1.12` | 불꽃 밝기 노출 |

---

## 6. 작성자 및 라이선스

- **작성자 (Authors)**: **OpenGameStudios (ISDSI, 안티그래비티)**
- **라이선스 (License)**: **MIT License** — 상용 서비스, 수정, 재배포가 자유롭게 가능합니다. 자세한 내용은 [LICENSE](./LICENSE) 파일을 참고하세요.
- **서드파티 오픈소스 고지**:
  - `src/audio/worklet.js`, `src/audio/fire-dsp.js`는 **MIT License**로 배포된 [`Leonxlnx/procedural-fire`](https://github.com/Leonxlnx/procedural-fire) (Copyright (c) 2026 Leon Lin)의 절차적 모닥불 오디오 DSP를 포함합니다. ([LICENSE.procedural-fire](./LICENSE.procedural-fire))
