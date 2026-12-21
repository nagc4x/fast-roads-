/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { refineSegmentBezier } from './BezierRefinement';
import { HeightmapGenerator } from './HeightmapGenerator';
import { clamp, SeededNoise2D, smoothstep } from './noise';
import { RoadMidline, type RefinedRoadPoint } from './RoadMidline';
import { smoothMidlineElevations } from './RoadSmoother';
import { BIOME_CONFIGS, type BiomeConfig, type BiomeId, type RoadStyleId } from './types';

export type RoadNode = RefinedRoadPoint;

export interface ClosestRoadResult {
  sample: RefinedRoadPoint;
  signedOffset: number; // Positive = to the right of road center
  distSq: number;
  terrainY: number;
}

const COARSE_STEP = 10; // ~10m coarse midline spacing
const REFINE_STEP = 1; // ~1m quadratic Bézier refinement

interface RoadStyleParams {
  maxSteerStep: number;
  slopeWeight: number;
  curvePenalty: number;
  curvBiasScale: number;
  maxBank: number;
  widthMod: number;
}

const ROAD_STYLE_PARAMS: Record<RoadStyleId, RoadStyleParams> = {
  flowing: {
    maxSteerStep: 0.145,
    slopeWeight: 18.0,
    curvePenalty: 1.4,
    curvBiasScale: 0.9,
    maxBank: 0.11,
    widthMod: 0.05,
  },
  winding: {
    maxSteerStep: 0.21,
    slopeWeight: 14.0,
    curvePenalty: 0.65,
    curvBiasScale: 1.5,
    maxBank: 0.15,
    widthMod: 0.04,
  },
  highway: {
    maxSteerStep: 0.075,
    slopeWeight: 26.0,
    curvePenalty: 3.6,
    curvBiasScale: 0.35,
    maxBank: 0.06,
    widthMod: 0.015,
  },
  mountain_pass: {
    maxSteerStep: 0.24,
    slopeWeight: 22.0,
    curvePenalty: 0.48,
    curvBiasScale: 1.65,
    maxBank: 0.16,
    widthMod: 0.04,
  },
  valley: {
    maxSteerStep: 0.12,
    slopeWeight: 30.0,
    curvePenalty: 1.8,
    curvBiasScale: 0.72,
    maxBank: 0.08,
    widthMod: 0.04,
  },
};

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Full procedural road & terrain engine combining:
 * 1. Infinite coherent HeightmapGenerator (Perlin/FBM rolling hills)
 * 2. Midline seed selection (avoids steep slopes/valleys/water)
 * 3. Steepness-minimizing terrain-aware routing (~10m doubly-linked RoadMidline)
 * 4. Spatial bucket self-intersection prevention
 * 5. Weighted 9-point elevation smoothing (RoadSmoother)
 * 6. 1-metre quadratic Bézier curve refinement (BezierRefinement)
 */
export class ProceduralRoadWorld {
  readonly seed: string;
  readonly biomeId: BiomeId;
  readonly biome: BiomeConfig;
  readonly roadStyle: RoadStyleId;
  readonly baseRoadWidth: number;
  readonly heightmap: HeightmapGenerator;
  readonly midline: RoadMidline;

  private readonly routeNoise: SeededNoise2D;
  private readonly styleParams: RoadStyleParams;
  private readonly refinedPoints: RefinedRoadPoint[] = [];
  private refinedUpToNodeIdx = -1;

  // Routing state
  private curHeading = Math.PI; // Start facing -Z
  private curX = 0;
  private curZ = 0;
  private curS = 0;
  private prevCurvature = 0;
  private prevBank = 0;

  constructor(
    seed: string,
    biomeId: BiomeId,
    roadStyle: RoadStyleId = 'flowing',
    baseRoadWidth = 8.4
  ) {
    this.seed = seed || 'FAST-ROADS-7';
    this.biomeId = biomeId;
    this.biome = BIOME_CONFIGS[biomeId];
    this.roadStyle = roadStyle;
    this.baseRoadWidth = clamp(baseRoadWidth, 6.5, 14.5);
    this.styleParams = ROAD_STYLE_PARAMS[roadStyle];

    this.heightmap = new HeightmapGenerator(this.seed, biomeId);
    this.midline = new RoadMidline();
    this.routeNoise = new SeededNoise2D(`${this.seed}:route:${roadStyle}:${biomeId}`);

    // Midline Seed Selection: pick naturally drivable start point
    const origin = this.heightmap.selectRoadOrigin();
    this.curX = origin.x;
    this.curZ = origin.z;
    const rawY = Math.max(
      this.biome.hasOcean ? this.biome.oceanLevel + 6.0 : -999,
      origin.height
    );

    this.midline.append({
      s: 0,
      x: this.curX,
      y: rawY,
      rawY,
      z: this.curZ,
      heading: this.curHeading,
      curvature: 0,
      slope: 0,
      bank: 0,
      terrainGradMag: origin.gradientMag,
      width: this.baseRoadWidth,
    });

    // Generate initial horizon ahead (~2.4km immediate; expands smoothly as player drives)
    this.ensureGeneratedUpTo(2600);
  }

  /**
   * Extends coarse doubly-linked midline with steepness-minimizing candidate search
   * and prevents self-intersections, then runs 9-point smoothing and 1m Bézier refinement.
   */
  ensureGeneratedUpTo(targetS: number): void {
    const coarseTargetS = targetS + 260;
    const prevNodeCount = this.midline.length;

    while (this.curS < coarseTargetS) {
      const nodeIdx = this.midline.length;
      const introBlend = smoothstep(2, 11, nodeIdx);
      const sp = this.styleParams;

      // Gentle sweeping meander bias so road snakes naturally across rolling hills
      const meanderBias =
        (this.routeNoise.fbm(this.curS * 0.0022, 3.7, 2) * 0.14 +
          Math.sin(this.curS * 0.0046 + 0.4) * 0.065) *
        sp.curvBiasScale *
        this.biome.curvatureScale *
        introBlend;

      // Soft yaw guide toward overall forward direction (-Z = PI) to guarantee clean infinite flow
      const driftFromNorth = normalizeAngle(this.curHeading - Math.PI);
      const northPull = -driftFromNorth * 0.055;

      const prevY = this.midline.tail ? this.midline.tail.rawY : 0;

      // Steepness-minimizing candidate evaluation across 9 steering offsets
      let bestAngleDelta = 0;
      let bestX = this.curX;
      let bestZ = this.curZ;
      let bestRawY = prevY;
      let bestGradMag = 0;
      let bestScore = Infinity;

      const candCount = 9;
      for (let i = 0; i < candCount; i++) {
        const u = (i / (candCount - 1)) * 2 - 1; // -1 .. +1
        const dAngle = u * sp.maxSteerStep * (0.28 + 0.72 * introBlend);
        const testHeading = this.curHeading + dAngle;

        // Hard limit heading within ±76° of -Z so road progresses forward forever cleanly
        if (Math.abs(normalizeAngle(testHeading - Math.PI)) > 1.32) continue;

        const tx = this.curX + Math.sin(testHeading) * COARSE_STEP;
        const tz = this.curZ + Math.cos(testHeading) * COARSE_STEP;

        // Self-intersection guard via spatial hash bucket lookup
        const tooClose = this.midline.isTooCloseToExisting(tx, tz, 48, 12);
        const intersectPenalty = tooClose ? 250 : 0;

        let ty = this.heightmap.getHeight(tx, tz);
        let waterPenalty = 0;
        if (this.biome.hasOcean) {
          if (ty < this.biome.oceanLevel + 4.8) {
            waterPenalty = (this.biome.oceanLevel + 4.8 - ty) * 8;
            ty = this.biome.oceanLevel + 5.2;
          }
        }

        const grad = this.heightmap.getGradient(tx, tz);
        const grade = Math.abs(ty - prevY) / COARSE_STEP;
        const curveDiff = dAngle - (meanderBias + northPull);

        // Balance low steepness, gentle natural elevation, sweeping meander & smoothness
        const score =
          grade * sp.slopeWeight +
          grad.mag * 3.8 +
          curveDiff * curveDiff * sp.curvePenalty * 42 +
          (dAngle - this.prevCurvature * COARSE_STEP) ** 2 * 18 +
          intersectPenalty +
          waterPenalty;

        if (score < bestScore) {
          bestScore = score;
          bestAngleDelta = dAngle;
          bestX = tx;
          bestZ = tz;
          bestRawY = ty;
          bestGradMag = grad.mag;
        }
      }

      // Apply chosen smooth step
      this.curHeading = normalizeAngle(this.curHeading + bestAngleDelta);
      this.curX = bestX;
      this.curZ = bestZ;
      this.curS += COARSE_STEP;

      // Clamp extreme raw elevation step before 9-point smoothing
      const maxRawStep = COARSE_STEP * (this.biomeId === 'mountain' ? 0.145 : 0.105);
      const clampedRawY = prevY + clamp(bestRawY - prevY, -maxRawStep, maxRawStep);

      const curv = bestAngleDelta / COARSE_STEP;
      this.prevCurvature += (curv - this.prevCurvature) * 0.35;

      const targetBank = clamp(this.prevCurvature * 6.5, -sp.maxBank, sp.maxBank);
      this.prevBank += (targetBank - this.prevBank) * 0.25;

      const widthWave = 1 + this.routeNoise.sample(this.curS * 0.0022, 41.3) * sp.widthMod;
      const width = this.baseRoadWidth * widthWave;

      this.midline.append({
        s: this.curS,
        x: this.curX,
        y: clampedRawY,
        rawY: clampedRawY,
        z: this.curZ,
        heading: this.curHeading,
        curvature: this.prevCurvature,
        slope: (clampedRawY - prevY) / COARSE_STEP,
        bank: this.prevBank,
        terrainGradMag: bestGradMag,
        width,
      });
    }

    if (this.midline.length > prevNodeCount) {
      // Smooth newly added coarse elevations with 9-point weighted window
      const smoothStart = Math.max(0, prevNodeCount - 6);
      const smoothEnd = this.midline.length - 1;
      smoothMidlineElevations(this.midline, smoothStart, smoothEnd);

      // Rebuild/extend 1m quadratic Bézier refinement for finalized interior nodes
      const refineEnd = this.midline.length - 6;
      if (this.refinedUpToNodeIdx < refineEnd) {
        const startIdx = Math.max(0, this.refinedUpToNodeIdx + 1);
        for (let i = startIdx; i <= refineEnd; i++) {
          const node = this.midline.getAtIndex(i);
          if (!node) continue;
          const pts = refineSegmentBezier(node, REFINE_STEP);
          for (const p of pts) {
            this.refinedPoints.push(p);
          }
          this.refinedUpToNodeIdx = i;
        }
      }
    }
  }

  getMaxS(): number {
    if (this.refinedPoints.length === 0) return 0;
    return this.refinedPoints[this.refinedPoints.length - 1].s;
  }

  /**
   * Smoothly samples exact refined 1m quadratic Bézier road point at arc-length s.
   */
  sampleAt(s: number): RefinedRoadPoint {
    const clampedS = Math.max(0, s);
    if (clampedS + 80 > this.getMaxS()) {
      this.ensureGeneratedUpTo(clampedS + 320);
    }

    const pts = this.refinedPoints;
    if (pts.length === 0) {
      return {
        s: 0, x: this.curX, y: 0, z: this.curZ,
        tx: 0, ty: 0, tz: -1, rx: 1, ry: 0, rz: 0, nx: 0, ny: 1, nz: 0,
        heading: Math.PI, curvature: 0, slope: 0, bank: 0, width: this.baseRoadWidth,
      };
    }

    const maxIdx = pts.length - 1;
    // Fast approximate index (1m average spacing) with local refine
    let idx = clamp(Math.floor(clampedS), 0, maxIdx);
    while (idx < maxIdx && pts[idx + 1].s < clampedS) idx++;
    while (idx > 0 && pts[idx].s > clampedS) idx--;

    const a = pts[idx];
    const b = pts[Math.min(idx + 1, maxIdx)];
    const ds = b.s - a.s;
    const t = ds > 0.0001 ? clamp((clampedS - a.s) / ds, 0, 1) : 0;

    const tx = a.tx + (b.tx - a.tx) * t;
    const ty = a.ty + (b.ty - a.ty) * t;
    const tz = a.tz + (b.tz - a.tz) * t;
    const tLen = Math.hypot(tx, ty, tz) || 1;

    const rx = a.rx + (b.rx - a.rx) * t;
    const ry = a.ry + (b.ry - a.ry) * t;
    const rz = a.rz + (b.rz - a.rz) * t;
    const rLen = Math.hypot(rx, ry, rz) || 1;

    const nx = a.nx + (b.nx - a.nx) * t;
    const ny = a.ny + (b.ny - a.ny) * t;
    const nz = a.nz + (b.nz - a.nz) * t;
    const nLen = Math.hypot(nx, ny, nz) || 1;

    return {
      s: clampedS,
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      tx: tx / tLen,
      ty: ty / tLen,
      tz: tz / tLen,
      rx: rx / rLen,
      ry: ry / rLen,
      rz: rz / rLen,
      nx: nx / nLen,
      ny: ny / nLen,
      nz: nz / nLen,
      heading: a.heading + normalizeAngle(b.heading - a.heading) * t,
      curvature: a.curvature + (b.curvature - a.curvature) * t,
      slope: a.slope + (b.slope - a.slope) * t,
      bank: a.bank + (b.bank - a.bank) * t,
      width: a.width + (b.width - a.width) * t,
    };
  }

  /**
   * Computes ground elevation blending naturally between the road deck & banking
   * and the infinite coherent heightmap beyond the grassy verge.
   */
  getBlendedHeight(
    sample: RefinedRoadPoint,
    signedOffset: number,
    worldX: number,
    worldZ: number
  ): number {
    const absOff = Math.abs(signedOffset);
    const halfWidth = sample.width * 0.5;
    const roadDeckY =
      sample.y - Math.sin(sample.bank) * clamp(signedOffset, -halfWidth - 2, halfWidth + 2);

    const shoulderWidth = 2.4;
    if (absOff <= halfWidth + shoulderWidth) {
      const shoulderT = smoothstep(halfWidth, halfWidth + shoulderWidth, absOff);
      return roadDeckY - shoulderT * 0.14 - 0.04;
    }

    const blendEnd = halfWidth + shoulderWidth + 28;
    const t = smoothstep(halfWidth + shoulderWidth, blendEnd, absOff);
    let wildY = this.heightmap.getHeight(worldX, worldZ);

    if (this.biome.hasOcean && signedOffset > 0) {
      const seaSlope = smoothstep(12, 95, signedOffset);
      wildY = wildY * (1 - seaSlope) + (this.biome.oceanLevel - 5.5) * seaSlope;
    }

    const edgeY = roadDeckY - 0.18;
    return edgeY + (wildY - edgeY) * t;
  }

  /**
   * Fast road-relative lookup around arc-length hintS.
   */
  findClosestRoadPoint(x: number, z: number, hintS = 0): ClosestRoadResult {
    const centerS = Math.max(0, hintS);
    if (centerS + 260 > this.getMaxS()) {
      this.ensureGeneratedUpTo(centerS + 420);
    }

    const pts = this.refinedPoints;
    const maxIdx = pts.length - 1;
    const minIdx = clamp(Math.floor(centerS - 120), 0, maxIdx);
    const searchMax = clamp(Math.ceil(centerS + 160), 0, maxIdx);

    let bestIdx = minIdx;
    let bestDistSq = Infinity;
    for (let i = minIdx; i <= searchMax; i += 2) {
      const p = pts[i];
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    // Refine within ±3m around coarse best match
    const rMin = Math.max(0, bestIdx - 3);
    const rMax = Math.min(maxIdx, bestIdx + 3);
    for (let i = rMin; i <= rMax; i++) {
      const p = pts[i];
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    const best = pts[bestIdx];
    const htx = Math.sin(best.heading);
    const htz = Math.cos(best.heading);
    const along = (x - best.x) * htx + (z - best.z) * htz;
    const sample = this.sampleAt(Math.max(0, best.s + along));

    const rdx = x - sample.x;
    const rdz = z - sample.z;
    const hrx = -Math.cos(sample.heading);
    const hrz = Math.sin(sample.heading);
    const signedOffset = rdx * hrx + rdz * hrz;
    const distSq = rdx * rdx + rdz * rdz;

    const halfWidth = sample.width * 0.5;
    const terrainY =
      Math.abs(signedOffset) <= halfWidth + 0.15
        ? sample.y - Math.sin(sample.bank) * signedOffset
        : this.getBlendedHeight(sample, signedOffset, x, z);

    return { sample, signedOffset, distSq, terrainY };
  }

  /**
   * Returns upcoming relative 2D curve preview points (normalized) for the HUD minimap indicator.
   */
  getCurvePreviewPoints(currentS: number, currentHeading: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    const base = this.sampleAt(currentS);
    const cosH = Math.cos(currentHeading);
    const sinH = Math.sin(currentHeading);
    const fwdX = sinH;
    const fwdZ = cosH;
    const rightX = -cosH;
    const rightZ = sinH;

    for (let d = 0; d <= 160; d += 12) {
      const p = this.sampleAt(currentS + d);
      const dx = p.x - base.x;
      const dz = p.z - base.z;
      const forward = dx * fwdX + dz * fwdZ;
      const lateral = dx * rightX + dz * rightZ;
      out.push([lateral, forward]);
    }
    return out;
  }
}
