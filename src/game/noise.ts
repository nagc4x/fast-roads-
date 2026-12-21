/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Deterministic string hash (FNV-1a 32-bit) for world seed conversion.
 */
export function hashSeed(seed: string | number): number {
  const str = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

/**
 * Fast deterministic PRNG (Mulberry32). Returns numbers in [0, 1).
 */
export function createRng(seed: number | string): () => number {
  let state = typeof seed === 'string' ? hashSeed(seed) : seed >>> 0;
  if (state === 0) state = 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const GRAD2_X = [1, -1, 1, -1, 1, -1, 0, 0];
const GRAD2_Y = [1, 1, -1, -1, 0, 0, 1, -1];

/**
 * Seeded 2D Perlin-style gradient noise returning values roughly in [-1, 1].
 */
export class SeededNoise2D {
  private readonly perm: Uint8Array;

  constructor(seed: string | number) {
    const rng = createRng(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
    }
  }

  sample(x: number, y: number): number {
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);

    const u = fade(xf);
    const v = fade(yf);

    const aa = this.perm[this.perm[xi] + yi] & 7;
    const ab = this.perm[this.perm[xi] + yi + 1] & 7;
    const ba = this.perm[this.perm[xi + 1] + yi] & 7;
    const bb = this.perm[this.perm[xi + 1] + yi + 1] & 7;

    const x1 = lerp(
      GRAD2_X[aa] * xf + GRAD2_Y[aa] * yf,
      GRAD2_X[ba] * (xf - 1) + GRAD2_Y[ba] * yf,
      u
    );
    const x2 = lerp(
      GRAD2_X[ab] * xf + GRAD2_Y[ab] * (yf - 1),
      GRAD2_X[bb] * (xf - 1) + GRAD2_Y[bb] * (yf - 1),
      u
    );
    return lerp(x1, x2, v);
  }

  /**
   * Fractal Brownian Motion (multi-octave smooth noise), normalized to [-1, 1].
   */
  fbm(
    x: number,
    y: number,
    octaves = 4,
    lacunarity = 2.02,
    gain = 0.5
  ): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += this.sample(x * freq, y * freq) * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return sum / norm;
  }

  /**
   * Ridged multifractal noise [0, 1] for crisp mountain peaks and mesas.
   */
  ridged(
    x: number,
    y: number,
    octaves = 4,
    lacunarity = 2.1,
    gain = 0.5
  ): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.sample(x * freq, y * freq));
      sum += n * n * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return sum / norm;
  }
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}
