// Unified procedural campfire audio wrapper:
// - Uses Leonxlnx/procedural-fire's MIT AudioWorklet engine when available
// - Adds procedural water splash + steam sizzle ("치이이이익") and wood toss impact thud
// - Automatically falls back to lightweight Web Audio synth if AudioWorklet cannot load
import { makeOutdoorIR, REVERB_DEFAULTS, EVENT_TYPES, decodeEvents, LiveMaster } from "./fire-dsp.js";

class ExtraEffectsAudio {
  constructor() {
    this.noiseBuf = null;
  }

  _ensureNoise(ctx) {
    if (this.noiseBuf && this.noiseBuf.sampleRate === ctx.sampleRate) return this.noiseBuf;
    const len = Math.floor(ctx.sampleRate * 2.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    return buf;
  }

  playWaterSplash(ctx, { hot = 0.8, volume = 0.8 } = {}) {
    if (!ctx || ctx.state !== "running" || volume <= 0.001) return;
    const noise = this._ensureNoise(ctx);
    const now = ctx.currentTime;

    // 1) Splash impact
    const s1 = ctx.createBufferSource();
    s1.buffer = noise;
    const bp1 = ctx.createBiquadFilter();
    bp1.type = "bandpass";
    bp1.frequency.setValueAtTime(980, now);
    bp1.frequency.exponentialRampToValueAtTime(300, now + 0.3);
    bp1.Q.value = 1.0;
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.001, now);
    g1.gain.linearRampToValueAtTime(0.32 * volume, now + 0.03);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    s1.connect(bp1).connect(g1).connect(ctx.destination);
    s1.start(now);
    s1.stop(now + 0.36);

    // 2) Steam sizzle ("치이이이익—")
    if (hot > 0.1) {
      const dur = 1.15 + hot * 1.15;
      const s2 = ctx.createBufferSource();
      s2.buffer = noise;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(2600, now);
      const bp2 = ctx.createBiquadFilter();
      bp2.type = "bandpass";
      bp2.frequency.setValueAtTime(5200, now);
      bp2.frequency.exponentialRampToValueAtTime(2200, now + dur);
      bp2.Q.value = 0.65;
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.001, now + 0.04);
      g2.gain.linearRampToValueAtTime(0.38 * hot * volume, now + 0.14);
      g2.gain.exponentialRampToValueAtTime(0.001, now + dur);
      s2.connect(hp).connect(bp2).connect(g2).connect(ctx.destination);
      s2.start(now + 0.04);
      s2.stop(now + dur + 0.06);
    }
  }

  playWoodThud(ctx, { volume = 0.8 } = {}) {
    if (!ctx || ctx.state !== "running" || volume <= 0.001) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.34 * volume, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }
}

export class CampfireAudioController {
  constructor({ workletUrl = null, initialVolume = 0.8, onRandomPop = null } = {}) {
    this.workletUrl = workletUrl || new URL("./worklet.js", import.meta.url);
    this.volume = Math.max(0, Math.min(1, initialVolume));
    this.onRandomPop = onRandomPop;
    this.enabled = false;
    this.ctx = null;
    this.workletReady = false;
    this.node = null;
    this.master = null;
    this.reverb = null;
    this.output = null;
    this.fallbackRoar = null;
    this.fallbackFilter = null;
    this.extra = new ExtraEffectsAudio();
  }

  async enable() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
      try {
        await this.ctx.audioWorklet.addModule(this.workletUrl);
        const seed = (Math.random() * 4294967296) >>> 0;
        this.node = new AudioWorkletNode(this.ctx, "fire-audio", {
          numberOfInputs: 0,
          numberOfOutputs: 2,
          outputChannelCount: [2, 2],
          processorOptions: { seed, params: {}, controls: {}, running: false },
        });
        const rv = { ...REVERB_DEFAULTS };
        const [irL, irR] = makeOutdoorIR(this.ctx.sampleRate, seed, rv);
        const ir = this.ctx.createBuffer(4, irL.length, this.ctx.sampleRate);
        const cf = rv.crossFeed ?? 0.15;
        const xL = new Float32Array(irL.length);
        const xR = new Float32Array(irL.length);
        for (let i = 0; i < irL.length; i++) {
          xL[i] = irL[i] * cf;
          xR[i] = irR[i] * cf;
        }
        ir.copyToChannel(irL, 0);
        ir.copyToChannel(xL, 1);
        ir.copyToChannel(xR, 2);
        ir.copyToChannel(irR, 3);
        this.reverb = new ConvolverNode(this.ctx, { buffer: ir, disableNormalization: true });
        this.master = new AudioWorkletNode(this.ctx, "fire-master", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          channelCount: 2,
          channelCountMode: "explicit",
          channelInterpretation: "speakers",
          processorOptions: { ceilingDb: -1.0, makeupDb: 4.5, levelerThresholdLufs: -16, releaseMs: 120, lookMs: 1.5 },
        });
        this.masterDelay = LiveMaster.latencySamples(this.ctx.sampleRate, 1.5) / this.ctx.sampleRate;
        this.output = new GainNode(this.ctx, { gain: 0 });

        this.node.connect(this.master, 0, 0);
        this.node.connect(this.reverb, 1, 0);
        this.reverb.connect(this.master);
        this.master.connect(this.output);
        this.output.connect(this.ctx.destination);

        this.node.port.onmessage = (e) => {
          const d = e.data;
          if (d && d.type === "events") {
            const list = decodeEvents(d.data, d.count);
            for (const ev of list) {
              if (ev.source === "random" && ev.type === "pop") {
                this.onRandomPop?.(ev);
              }
            }
          }
        };
        this.workletReady = true;
      } catch (err) {
        console.warn("ThreeFireGL: AudioWorklet fallback active:", err);
        this._initFallbackSynth();
      }
    }

    await this.ctx.resume().catch(() => {});
    this.enabled = true;
    if (this.workletReady) {
      this.node.port.postMessage({ type: "run", on: true });
      this._rampOutput(this.volume, 0.05);
    } else if (this.fallbackRoar) {
      this.fallbackRoar.gain.setTargetAtTime(0.24 * this.volume, this.ctx.currentTime, 0.08);
    }
    return true;
  }

  _initFallbackSynth() {
    const noise = this.extra._ensureNoise(this.ctx);
    const src = this.ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    this.fallbackFilter = this.ctx.createBiquadFilter();
    this.fallbackFilter.type = "lowpass";
    this.fallbackFilter.frequency.value = 240;
    this.fallbackRoar = this.ctx.createGain();
    this.fallbackRoar.gain.value = 0.0001;
    src.connect(this.fallbackFilter).connect(this.fallbackRoar).connect(this.ctx.destination);
    src.start();
  }

  _rampOutput(v, tau = 0.03) {
    if (!this.output || !this.ctx) return;
    const g = this.output.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.setTargetAtTime(v, t, tau / 3);
  }

  async disable() {
    this.enabled = false;
    if (this.workletReady) {
      this._rampOutput(0, 0.05);
    } else if (this.fallbackRoar && this.ctx) {
      this.fallbackRoar.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.06);
    }
  }

  async toggle() {
    if (this.enabled) {
      await this.disable();
      return false;
    }
    return this.enable();
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (!this.enabled) return;
    if (this.workletReady) {
      this._rampOutput(this.volume, 0.03);
    } else if (this.fallbackRoar && this.ctx) {
      this.fallbackRoar.gain.setTargetAtTime(0.24 * this.volume, this.ctx.currentTime, 0.05);
    }
  }

  update({ intensity = 0.95, hrr = 1.0, dhrr = 0, wind = 0, camDist = 2.5, camAz = 0 }) {
    if (!this.enabled || !this.ctx) return;
    if (this.workletReady && this.node) {
      this.node.port.postMessage({ type: "ctl", intensity, hrr, dhrr, wind, camDist, camAz });
    } else if (this.fallbackRoar && this.fallbackFilter) {
      const now = this.ctx.currentTime;
      const lvl = Math.max(0.0001, (intensity * 0.25 + wind * 0.14) * this.volume);
      this.fallbackRoar.gain.setTargetAtTime(lvl, now, 0.08);
      this.fallbackFilter.frequency.setTargetAtTime(160 + intensity * 240 + wind * 240, now, 0.08);
    }
  }

  trigger(action, { strength = 1, pan = 0, hot = 0.8 } = {}) {
    if (!this.enabled || !this.ctx) return;
    if (action === "water") {
      this.extra.playWaterSplash(this.ctx, { hot, volume: this.volume });
      return;
    }
    if (action === "wood-thud") {
      this.extra.playWoodThud(this.ctx, { volume: this.volume });
      return;
    }

    const mapped = action === "stoke" ? "log-shift" : action;
    if (this.workletReady && this.node && EVENT_TYPES.includes(mapped)) {
      const when = this.ctx.currentTime + 0.025;
      this.node.port.postMessage({ type: "event", event: { type: mapped, strength, pan, when } });
    } else if (!this.workletReady && (mapped === "pop" || mapped === "log-shift")) {
      this.extra.playWoodThud(this.ctx, { volume: this.volume * 0.65 });
    }
  }

  dispose() {
    this.enabled = false;
    try {
      this.node?.port.postMessage({ type: "dispose" });
      this.master?.port.postMessage({ type: "dispose" });
      this.output?.disconnect();
      this.ctx?.close();
    } catch {
      // ignore
    }
  }
}
