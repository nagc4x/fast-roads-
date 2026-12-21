/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SeededNoise2D } from './noise';
import { BIOME_CONFIGS, type BiomeConfig, type BiomeId } from './types';

export interface SeedCandidate {
  x: number;
  z: number;
  height: number;
  gradientMag: number;
}

/**
 * Infinitely tiled coherent procedural heightmap generator tuned for
 * natural rolling countryside hills (and biome-specific ridges/coasts/dunes).
 * Pure TypeScript so it runs identically in WebGL and node:test.
 */
export class HeightmapGenerator {
  readonly seed: string;
  readonly biomeId: BiomeId;
  readonly biome: BiomeConfig;

  private readonly macroNoise: SeededNoise2D;
  private readonly hillNoise: SeededNoise2D;
  private readonly detailNoise: SeededNoise2D;
  private readonly ridgeNoise: SeededNoise2D;

  constructor(seed: string, biomeId: BiomeId) {
    this.seed = seed || 'FAST-ROADS-7';
    this.biomeId = biomeId;
    this.biome = BIOME_CONFIGS[biomeId];

    this.macroNoise = new SeededNoise2D(`${this.seed}:macro:${biomeId}`);
    this.hillNoise = new SeededNoise2D(`${this.seed}:hill:${biomeId}`);
    this.detailNoise = new SeededNoise2D(`${this.seed}:detail:${biomeId}`);
    this.ridgeNoise = new SeededNoise2D(`${this.seed}:ridge:${biomeId}`);
  }

  /**
   * Coherent continuous terrain height at any world (x, z) in metres.
   * Distribution is gently softened to produce sweeping rolling hills
   * rather than harsh random noise spikes.
   */
  getHeight(x: number, z: number): number {
    const b = this.biome;

    // Very broad valley / plain waves (~1.2 km wavelength)
    const macro = this.macroNoise.fbm(x * 0.00075, z * 0.00075, 3, 2.0, 0.5);
    // Primary rolling hills (~320m wavelength)
    const rawHill = this.hillNoise.fbm(x * 0.0028, z * 0.0028, 4, 2.03, 0.46);
    // Soft bell shaping smooths sharp crests into pastoral hills
    const softHill = Math.sign(rawHill) * Math.pow(Math.abs(rawHill), 1.18);
    // Gentle micro undulation (~70m wavelength)
    const detail = this.detailNoise.fbm(x * 0.011, z * 0.011, 2, 2.0, 0.45);
    // Ridged distant mountain massing
    const ridge = this.ridgeNoise.ridged(x * 0.0016, z * 0.0016, 3, 2.1, 0.48);

    let h =
      macro * (b.hillAmp * 1.45) +
      softHill * (b.hillAmp * 1.2) +
      detail * 2.4;

    if (this.biomeId === 'green_hills' || this.biomeId === 'forest') {
      // Gentle pastoral English countryside hills with broad sweeping crests
      const broadMound = Math.max(0, ridge - 0.35) * b.mountainAmp * 0.85;
      h += broadMound;
    } else if (this.biomeId === 'mountain' || this.biomeId === 'snow') {
      const peaks = Math.pow(ridge, 1.35) * b.mountainAmp * 1.35;
      h += peaks;
    } else if (this.biomeId === 'desert') {
      const dunes = Math.sin(x * 0.022 + rawHill * 4.5) * 4.2;
      const mesa = ridge > 0.66 ? Math.min(34, (ridge - 0.66) * 165) : 0;
      h += dunes + mesa;
    } else if (this.biomeId === 'coastal') {
      // Gentle coastal rise inland (-X) descending smoothly into sea (+X)
      const seaSlope = Math.max(0, Math.min(1, (x + 120) / 380));
      const coastalBase = 18 * (1 - seaSlope) + (b.oceanLevel - 9) * seaSlope;
      h = coastalBase + h * 0.55 + Math.pow(ridge, 1.4) * (1 - seaSlope) * 32;
    }

    return h;
  }

  /**
   * Central finite-difference terrain gradient vector (dh/dx, dh/dz).
   */
  getGradient(x: number, z: number, eps = 2.0): { gx: number; gz: number; mag: number } {
    const gx = (this.getHeight(x + eps, z) - this.getHeight(x - eps, z)) / (2 * eps);
    const gz = (this.getHeight(x, z + eps) - this.getHeight(x, z - eps)) / (2 * eps);
    return { gx, gz, mag: Math.hypot(gx, gz) };
  }

  /**
   * Midline Seed Selection: evaluates candidate world coordinates near origin
   * and picks a naturally drivable starting location with modest slope and elevation.
   */
  selectRoadOrigin(): SeedCandidate {
    let best: SeedCandidate = {
      x: 0,
      z: 0,
      height: this.getHeight(0, 0),
      gradientMag: this.getGradient(0, 0).mag,
    };
    let bestScore = Infinity;

    for (let ring = 0; ring <= 4; ring++) {
      const radius = ring * 45;
      const count = ring === 0 ? 1 : 8;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const x = Math.cos(ang) * radius;
        const z = Math.sin(ang) * radius;
        const h = this.getHeight(x, z);
        const g = this.getGradient(x, z);

        // Reject underwater coastal points
        const waterPenalty = this.biome.hasOcean && h < this.biome.oceanLevel + 5.5 ? 50 : 0;
        const score = g.mag * 18 + Math.abs(h - (this.biome.hasOcean ? 9 : 4)) * 0.08 + waterPenalty;
        if (score < bestScore) {
          bestScore = score;
          best = { x, z, height: h, gradientMag: g.mag };
        }
      }
    }

    return best;
  }
}
