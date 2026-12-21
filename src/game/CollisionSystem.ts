/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { clamp } from './noise';
import type { ClosestRoadResult, ProceduralRoadWorld } from './roadMath';

export type ObstacleKind = 'none' | 'tree' | 'wall' | 'fence' | 'rail' | 'rock' | 'post';

export interface CircleObstacle {
  kind: 'tree' | 'rock' | 'post';
  x: number;
  z: number;
  radius: number;
}

export interface SegmentObstacle {
  kind: 'wall' | 'fence' | 'rail';
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
}

export interface ChunkObstacles {
  circles: CircleObstacle[];
  segments: SegmentObstacle[];
}

export interface CollisionEvent {
  hit: boolean;
  type: ObstacleKind;
  intensity: number; // 0..1 normalized impact severity
  normalX: number; // world-space normal pointing outward from obstacle toward car
  normalZ: number;
  impactLocalX: number; // +X left, -X right in car frame
  impactLocalZ: number; // +Z front, -Z rear in car frame
  normalSpeed: number; // closing speed (m/s)
}

export interface SurfaceContact {
  closest: ClosestRoadResult;
  halfRoadWidth: number;
  absOffset: number;
  onAsphalt: boolean;
  onShoulder: boolean;
  offRoad: boolean;
  rollingResistanceMult: number;
  gripMult: number;
  hitGuardrail: boolean;
  guardrailNormalX: number;
  guardrailNormalZ: number;
}

const MATERIAL_PROPS: Record<
  Exclude<ObstacleKind, 'none'>,
  { restitution: number; friction: number }
> = {
  tree: { restitution: 0.28, friction: 0.30 },
  wall: { restitution: 0.14, friction: 0.32 },
  fence: { restitution: 0.24, friction: 0.28 },
  rail: { restitution: 0.34, friction: 0.14 },
  rock: { restitution: 0.22, friction: 0.38 },
  post: { restitution: 0.20, friction: 0.22 },
};

/**
 * Spatial registry mapping streamed world chunks to physical collidable geometry
 * (tree trunks, dry-stone walls, W-beam steel guardrails, boulders, marker posts).
 */
export class ObstacleRegistry {
  private readonly chunks = new Map<number, ChunkObstacles>();

  setChunk(chunkIndex: number, obstacles: ChunkObstacles): void {
    this.chunks.set(chunkIndex, obstacles);
  }

  removeChunk(chunkIndex: number): void {
    this.chunks.delete(chunkIndex);
  }

  clear(): void {
    this.chunks.clear();
  }

  get size(): number {
    return this.chunks.size;
  }

  forEachChunk(cb: (obs: ChunkObstacles) => void): void {
    for (const obs of this.chunks.values()) {
      cb(obs);
    }
  }

  countObstacles(): { circles: number; segments: number } {
    let circles = 0;
    let segments = 0;
    for (const obs of this.chunks.values()) {
      circles += obs.circles.length;
      segments += obs.segments.length;
    }
    return { circles, segments };
  }
}

/**
 * Efficient road-relative surface detection solver.
 * Outer hard corridor is wide so real physical walls/guardrails/trees handle impacts first.
 */
export function evaluateRoadCollision(
  world: ProceduralRoadWorld,
  x: number,
  z: number,
  hintS: number,
  weatherGrip: number
): SurfaceContact {
  const closest = world.findClosestRoadPoint(x, z, hintS);
  const halfRoadWidth = closest.sample.width * 0.5;
  const absOffset = Math.abs(closest.signedOffset);

  const onAsphalt = absOffset <= halfRoadWidth;
  const onShoulder = !onAsphalt && absOffset <= halfRoadWidth + 2.2;
  const offRoad = !onAsphalt && !onShoulder;

  let rollingResistanceMult = 1.0;
  let gripMult = weatherGrip;

  if (onShoulder) {
    rollingResistanceMult = 1.65;
    gripMult = weatherGrip * 0.86;
  } else if (offRoad) {
    rollingResistanceMult = 3.2;
    gripMult = weatherGrip * 0.68;
  }

  // Far outer world safety boundary (physical guardrails & stone walls block tightly beside road)
  const outerBound = halfRoadWidth + 55;
  let hitGuardrail = false;
  let guardrailNormalX = 0;
  let guardrailNormalZ = 0;

  if (absOffset > outerBound) {
    hitGuardrail = true;
    const pushSign = -Math.sign(closest.signedOffset);
    const hrx = -Math.cos(closest.sample.heading);
    const hrz = Math.sin(closest.sample.heading);
    guardrailNormalX = hrx * pushSign;
    guardrailNormalZ = hrz * pushSign;
  }

  return {
    closest,
    halfRoadWidth,
    absOffset,
    onAsphalt,
    onShoulder,
    offRoad,
    rollingResistanceMult,
    gripMult,
    hitGuardrail,
    guardrailNormalX,
    guardrailNormalZ,
  };
}

export interface RigidBodyCollisionState {
  x: number;
  z: number;
  heading: number;
  vx: number; // local forward (+Z)
  vz: number; // local right (-X)
  yawRate: number; // + turns left
  massKg: number;
  yawInertia: number;
  width: number;
  length: number;
}

/**
 * Resolves exact 2D rigid-body collisions between an oriented 2-circle car capsule
 * (front bumper + rear bumper) and all nearby physical obstacles (trees, stone walls,
 * W-beam steel guardrails, boulders, marker posts).
 * Applies positional separation (zero tunneling), restitution impulse, Coulomb friction,
 * and true lever-arm rotational yaw kick (`r x J`).
 */
export function resolveVehicleObstacleCollisions(
  body: RigidBodyCollisionState,
  obstacles: ObstacleRegistry
): CollisionEvent {
  const best: CollisionEvent = {
    hit: false,
    type: 'none',
    intensity: 0,
    normalX: 0,
    normalZ: 0,
    impactLocalX: 0,
    impactLocalZ: 0,
    normalSpeed: 0,
  };

  if (obstacles.size === 0) return best;

  const sinH = Math.sin(body.heading);
  const cosH = Math.cos(body.heading);
  const rightX = -cosH;
  const rightZ = sinH;

  // World linear velocity of CG
  let worldVx = sinH * body.vx + rightX * body.vz;
  let worldVz = cosH * body.vx + rightZ * body.vz;

  // 2-circle capsule matching car's physical footprint
  const bodyRadius = body.width * 0.46;
  const endOffset = Math.max(0.35, body.length * 0.5 - bodyRadius);
  const probeZ = [endOffset, -endOffset];
  const invMass = 1 / Math.max(100, body.massKg);
  const invI = 1 / Math.max(100, body.yawInertia);

  // Broadphase reject margin per obstacle
  const maxProbeDist = endOffset + bodyRadius + 4.5;

  const applyContact = (
    kind: Exclude<ObstacleKind, 'none'>,
    nx: number,
    nz: number,
    penetration: number,
    contactX: number,
    contactZ: number,
    isWallOrRail: boolean
  ): void => {
    if (penetration <= 0) return;

    // 1. Positional correction (prevent tunneling through walls/rails/trunks)
    const sep = Math.min(penetration, 1.8);
    body.x += nx * sep;
    body.z += nz * sep;

    // 2. Contact lever arm & world point velocity
    const rx = contactX - body.x;
    const rz = contactZ - body.z;
    // In heading frame (forward=(sinH,cosH), left=+X, +yawRate turns left):
    // rotational velocity d/dt(rx, rz) = (rz * yawRate, -rx * yawRate)
    const vPointX = worldVx + rz * body.yawRate;
    const vPointZ = worldVz - rx * body.yawRate;

    const vDotN = vPointX * nx + vPointZ * nz;
    if (vDotN >= 0) {
      // Already separating — still record gentle scrape contact if moving fast laterally
      return;
    }

    const closingSpeed = -vDotN;
    const mat = MATERIAL_PROPS[kind];
    // Low-speed impacts stay dead/no micro-jitter bounce
    const e = closingSpeed < 1.2 ? 0.0 : mat.restitution;

    // Cross product: tau = rz * Jx - rx * Jz
    const rCrossN = rz * nx - rx * nz;
    const denomN = invMass + rCrossN * rCrossN * invI;
    const jN = (-(1 + e) * vDotN) / denomN;

    // Apply normal impulse
    const jNx = jN * nx;
    const jNz = jN * nz;
    worldVx += jNx * invMass;
    worldVz += jNz * invMass;
    body.yawRate += (rz * jNx - rx * jNz) * invI;

    // 3. Tangential Coulomb friction impulse (scrapes slow car & steer glancing hits realistically)
    const tx = -nz;
    const tz = nx;
    const vDotT = vPointX * tx + vPointZ * tz;
    if (Math.abs(vDotT) > 0.02) {
      const rCrossT = rz * tx - rx * tz;
      const denomT = invMass + rCrossT * rCrossT * invI;
      let jT = -vDotT / denomT;
      const maxJT = mat.friction * jN;
      jT = clamp(jT, -maxJT, maxJT);
      const jTx = jT * tx;
      const jTz = jT * tz;
      worldVx += jTx * invMass;
      worldVz += jTz * invMass;
      body.yawRate += (rz * jTx - rx * jTz) * invI;
    }

    // Damp extreme snagging oscillation along continuous walls / guardrails &
    // ensure broadside sliding reflects cleanly away from the barrier plane
    if (isWallOrRail) {
      body.yawRate *= 0.72;
      const postVDotN = worldVx * nx + worldVz * nz;
      if (postVDotN < 0) {
        const bounce = -(1 + e * 0.65) * postVDotN;
        worldVx += nx * bounce;
        worldVz += nz * bounce;
      }
    }
    body.yawRate = clamp(body.yawRate, -3.4, 3.4);

    // Record strongest collision event for recoil, camera shake & foley audio
    const intensity = clamp((closingSpeed - 0.6) / 22.0, 0.05, 1.0);
    if (!best.hit || intensity > best.intensity) {
      // Local contact offset: +Z forward, -X right / +X left
      const impactLocalZ = rx * sinH + rz * cosH;
      const impactLocalX = rx * cosH - rz * sinH;
      best.hit = true;
      best.type = kind;
      best.intensity = intensity;
      best.normalX = nx;
      best.normalZ = nz;
      best.impactLocalX = impactLocalX;
      best.impactLocalZ = impactLocalZ;
      best.normalSpeed = closingSpeed;
    }
  };

  // Run 2 solver iterations so cornering against wall + tree resolves cleanly with zero penetration
  for (let iter = 0; iter < 2; iter++) {
    obstacles.forEachChunk((chunk) => {
      // A. Circles (tree trunks, rocks/boulders, marker posts)
      const circles = chunk.circles;
      for (let i = 0; i < circles.length; i++) {
        const obs = circles[i];
        const cdx = body.x - obs.x;
        const cdz = body.z - obs.z;
        const maxR = maxProbeDist + obs.radius;
        if (cdx * cdx + cdz * cdz > maxR * maxR) continue;

        for (let p = 0; p < probeZ.length; p++) {
          const pz = probeZ[p];
          const px = body.x + sinH * pz;
          const pzz = body.z + cosH * pz;
          const dx = px - obs.x;
          const dz = pzz - obs.z;
          const minDist = bodyRadius + obs.radius;
          const distSq = dx * dx + dz * dz;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-4 ? dx / dist : sinH;
          const nz = dist > 1e-4 ? dz / dist : cosH;
          const pen = minDist - dist;
          const cx = obs.x + nx * obs.radius;
          const cz = obs.z + nz * obs.radius;
          applyContact(obs.kind, nx, nz, pen, cx, cz, false);
        }
      }

      // B. Continuous segments (dry-stone walls & W-beam steel guardrails)
      const segments = chunk.segments;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const minX = Math.min(seg.ax, seg.bx) - maxProbeDist - seg.halfWidth;
        const maxX = Math.max(seg.ax, seg.bx) + maxProbeDist + seg.halfWidth;
        const minZ = Math.min(seg.az, seg.bz) - maxProbeDist - seg.halfWidth;
        const maxZ = Math.max(seg.az, seg.bz) + maxProbeDist + seg.halfWidth;
        if (body.x < minX || body.x > maxX || body.z < minZ || body.z > maxZ) continue;

        const abx = seg.bx - seg.ax;
        const abz = seg.bz - seg.az;
        const abLenSq = abx * abx + abz * abz;
        if (abLenSq < 1e-5) continue;

        for (let p = 0; p < probeZ.length; p++) {
          const pz = probeZ[p];
          const px = body.x + sinH * pz;
          const pzz = body.z + cosH * pz;
          const t = clamp(((px - seg.ax) * abx + (pzz - seg.az) * abz) / abLenSq, 0, 1);
          const nearX = seg.ax + abx * t;
          const nearZ = seg.az + abz * t;
          const dx = px - nearX;
          const dz = pzz - nearZ;
          const minDist = bodyRadius + seg.halfWidth;
          const distSq = dx * dx + dz * dz;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq);
          let nx: number;
          let nz: number;
          if (dist > 1e-4) {
            nx = dx / dist;
            nz = dz / dist;
          } else {
            // Fallback perpendicular to segment pointing away from previous car side
            const segLen = Math.sqrt(abLenSq);
            nx = -abz / segLen;
            nz = abx / segLen;
          }
          const pen = minDist - dist;
          applyContact(
            seg.kind,
            nx,
            nz,
            pen,
            nearX + nx * seg.halfWidth,
            nearZ + nz * seg.halfWidth,
            true
          );
        }
      }
    });
  }

  // Transform updated world linear velocity back into vehicle local frame
  if (best.hit) {
    body.vx = sinH * worldVx + cosH * worldVz;
    body.vz = rightX * worldVx + rightZ * worldVz;
  }

  return best;
}
