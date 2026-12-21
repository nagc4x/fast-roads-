/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ObstacleKind } from './CollisionSystem';
import type { BiomeId, WeatherId } from './types';

/**
 * Fully procedural Web Audio API synthesizer for engine harmonics, gear shifts,
 * tire rolling/squeal, wind rush, rain, snow wind, and ambient biome beds.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private envGain: GainNode | null = null;

  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;

  private rainGain: GainNode | null = null;
  private initialized = false;
  private lastGear = 1;
  private lastImpactMs = 0;

  unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0;
      this.masterGain.connect(this.ctx.destination);

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.5;
      this.engineGain.connect(this.masterGain);

      this.envGain = this.ctx.createGain();
      this.envGain.gain.value = 0.5;
      this.envGain.connect(this.masterGain);

      // Engine harmonic drone (dual detuned saw/triangle through low-pass filter)
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 260;
      this.engineFilter.Q.value = 1.6;
      this.engineFilter.connect(this.engineGain);

      const engOscGain = this.ctx.createGain();
      engOscGain.gain.value = 0.14;
      engOscGain.connect(this.engineFilter);

      this.osc1 = this.ctx.createOscillator();
      this.osc1.type = 'sawtooth';
      this.osc1.frequency.value = 55;
      this.osc1.connect(engOscGain);
      this.osc1.start();

      this.osc2 = this.ctx.createOscillator();
      this.osc2.type = 'triangle';
      this.osc2.frequency.value = 110;
      this.osc2.connect(engOscGain);
      this.osc2.start();

      // Shared white-noise buffer for wind, tires & rain
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Wind rush bed
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 340;
      this.windFilter.Q.value = 0.8;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.04;
      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.envGain);
      windSrc.start();

      // Tire roll / squeal
      const tireSrc = this.ctx.createBufferSource();
      tireSrc.buffer = noiseBuf;
      tireSrc.loop = true;
      this.tireFilter = this.ctx.createBiquadFilter();
      this.tireFilter.type = 'bandpass';
      this.tireFilter.frequency.value = 950;
      this.tireFilter.Q.value = 1.4;
      this.tireGain = this.ctx.createGain();
      this.tireGain.gain.value = 0.0;
      tireSrc.connect(this.tireFilter);
      this.tireFilter.connect(this.tireGain);
      this.tireGain.connect(this.engineGain);
      tireSrc.start();

      // Rain / weather ambience
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'highpass';
      rainFilter.frequency.value = 1600;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0.0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.envGain);
      rainSrc.start();

      this.initialized = true;
    } catch {
      // gracefully ignore audio init failure
    }
  }

  update(params: {
    active: boolean;
    muted: boolean;
    masterVolume: number;
    engineVolume: number;
    environmentVolume: number;
    rpm: number;
    redlineRpm: number;
    gear: number;
    speedKmh: number;
    throttle: number;
    slipRatio: number;
    weather: WeatherId;
    biome: BiomeId;
  }): void {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const targetMaster = params.muted || !params.active ? 0 : params.masterVolume;
    this.masterGain.gain.setTargetAtTime(targetMaster, now, 0.08);
    this.engineGain?.gain.setTargetAtTime(params.engineVolume * 0.6, now, 0.06);
    this.envGain?.gain.setTargetAtTime(params.environmentVolume * 0.5, now, 0.12);

    const rpmNorm = Math.max(0, Math.min(1.1, params.rpm / Math.max(1000, params.redlineRpm)));
    const baseFreq = 38 + rpmNorm * 145;
    this.osc1?.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.osc2?.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.04);
    this.engineFilter?.frequency.setTargetAtTime(
      180 + rpmNorm * 680 + params.throttle * 260,
      now,
      0.05
    );

    // Subtle shift thump
    if (params.gear !== this.lastGear && params.gear > 0 && params.speedKmh > 12) {
      this.playShiftThump();
    }
    this.lastGear = params.gear;

    const speedNorm = Math.min(1, params.speedKmh / 200);
    const biomeWind = params.biome === 'coastal' ? 0.06 : params.biome === 'snow' ? 0.09 : 0.025;
    this.windGain?.gain.setTargetAtTime(biomeWind + speedNorm * 0.18, now, 0.1);
    this.windFilter?.frequency.setTargetAtTime(280 + speedNorm * 720, now, 0.1);

    const squeal = Math.max(0, params.slipRatio - 0.18) * 0.22;
    this.tireGain?.gain.setTargetAtTime(speedNorm * 0.04 + squeal, now, 0.05);
    this.tireFilter?.frequency.setTargetAtTime(
      squeal > 0.02 ? 1750 + squeal * 1200 : 420 + speedNorm * 280,
      now,
      0.05
    );

    const rainTarget =
      params.weather === 'heavy_rain'
        ? 0.26
        : params.weather === 'rain'
        ? 0.14
        : params.biome === 'coastal'
        ? 0.05
        : 0.0;
    this.rainGain?.gain.setTargetAtTime(rainTarget, now, 0.25);
  }

  playImpact(type: ObstacleKind, intensity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || type === 'none') return;
    const nowMs = performance.now();
    if (nowMs - this.lastImpactMs < 110) return;
    this.lastImpactMs = nowMs;

    const gainScale = Math.max(0.08, Math.min(1, intensity));
    const now = this.ctx.currentTime;

    // 1. Low chassis thump body
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type === 'rail' ? 'triangle' : 'sine';
    const startFreq =
      type === 'rail'
        ? 210
        : type === 'fence'
        ? 168
        : type === 'wall' || type === 'rock'
        ? 125
        : 145;
    const endFreq = type === 'rail' ? 92 : type === 'fence' ? 48 : 34;
    const dur = type === 'rail' ? 0.24 : type === 'fence' ? 0.18 : 0.16;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
    g.gain.setValueAtTime(0.38 * gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // 2. Short material noise burst (crunch for stone/bark/wood, bright clang for steel rail)
    const noiseDur = type === 'rail' ? 0.2 : type === 'fence' ? 0.17 : 0.14;
    const bufLen = Math.floor(this.ctx.sampleRate * noiseDur);
    const nBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = nBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp((-i / bufLen) * 4.5);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = nBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type === 'rail' || type === 'fence' ? 'bandpass' : 'lowpass';
    filter.frequency.value =
      type === 'rail'
        ? 1450
        : type === 'fence'
        ? 620
        : type === 'wall' || type === 'rock'
        ? 680
        : 420;
    filter.Q.value = type === 'rail' ? 3.2 : type === 'fence' ? 1.8 : 0.9;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.45 * gainScale, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + noiseDur);
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(this.masterGain);
    noise.start(now);
  }

  private playShiftThump(): void {
    if (!this.ctx || !this.engineGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.engineGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  dispose(): void {
    try {
      this.osc1?.stop();
      this.osc2?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.initialized = false;
  }
}
