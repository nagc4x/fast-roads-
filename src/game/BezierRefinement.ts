/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { clamp } from './noise';
import type { MidlineNode, RefinedRoadPoint } from './RoadMidline';

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Evaluates a quadratic Bézier curve:
 *   B(t) = (1-t)² P0 + 2(1-t)t P1 + t² P2
 */
export function evalQuadraticBezier(
  p0: number,
  p1: number,
  p2: number,
  t: number
): number {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}

/**
 * Refines a coarse doubly-linked midline span around (~10m nodes) into smooth
 * 1-metre-spaced RefinedRoadPoint samples using quadratic Bézier interpolation
 * over consecutive midpoints:
 *   P0 = midpoint(prev, curr)
 *   P1 = curr (control point)
 *   P2 = midpoint(curr, next)
 * This guarantees C1-continuous tangents across every single junction!
 */
export function refineSegmentBezier(
  node: MidlineNode,
  stepMeters = 1.0
): RefinedRoadPoint[] {
  const prev = node.prev ?? node;
  const next = node.next ?? node;

  const p0x = (prev.x + node.x) * 0.5;
  const p0y = (prev.y + node.y) * 0.5;
  const p0z = (prev.z + node.z) * 0.5;
  const p0s = (prev.s + node.s) * 0.5;

  const p2x = (node.x + next.x) * 0.5;
  const p2y = (node.y + next.y) * 0.5;
  const p2z = (node.z + next.z) * 0.5;
  const p2s = (node.s + next.s) * 0.5;

  const isEndpoint = !node.prev || !node.next;
  const p1x = isEndpoint ? (p0x + p2x) * 0.5 : node.x;
  const p1y = isEndpoint ? (p0y + p2y) * 0.5 : node.y;
  const p1z = isEndpoint ? (p0z + p2z) * 0.5 : node.z;

  const segLen = Math.max(stepMeters, Math.hypot(p2x - p0x, p2z - p0z));
  const steps = Math.max(2, Math.round(segLen / stepMeters));

  const out: RefinedRoadPoint[] = [];
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    const x = evalQuadraticBezier(p0x, p1x, p2x, t);
    const y = evalQuadraticBezier(p0y, p1y, p2y, t);
    const z = evalQuadraticBezier(p0z, p1z, p2z, t);
    const s = p0s + (p2s - p0s) * t;

    // Exact derivative B'(t) = 2(1-t)(P1-P0) + 2t(P2-P1) for analytical tangent
    const dtx = 2 * (1 - t) * (p1x - p0x) + 2 * t * (p2x - p1x);
    const dty = 2 * (1 - t) * (p1y - p0y) + 2 * t * (p2y - p1y);
    const dtz = 2 * (1 - t) * (p1z - p0z) + 2 * t * (p2z - p1z);
    const tLen = Math.hypot(dtx, dty, dtz) || 1;
    const tx = dtx / tLen;
    const ty = dty / tLen;
    const tz = dtz / tLen;

    const heading = Math.atan2(tx, tz);
    const bank =
      ((prev.bank + node.bank) * 0.5) * (1 - t) +
      ((node.bank + next.bank) * 0.5) * t;
    const cosB = Math.cos(bank);
    const sinB = Math.sin(bank);

    // Unbanked horizontal right = (-htz, 0, htx)
    const hLen = Math.hypot(tx, tz) || 1;
    const hrx = -(tz / hLen);
    const hrz = tx / hLen;

    const rx = hrx * cosB;
    const ry = -sinB;
    const rz = hrz * cosB;

    // Surface normal = cross(tangent, right) or cross(right, tangent) pointing upward (+Y)
    let nx = ry * tz - rz * ty;
    let ny = rz * tx - rx * tz;
    let nz = rx * ty - ry * tx;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const nLen = Math.hypot(nx, ny, nz) || 1;

    const slope = dty / Math.max(0.001, Math.hypot(dtx, dtz));
    const curvStart = prev.curvature + normalizeAngle(node.curvature - prev.curvature) * 0.5;
    const curvEnd = node.curvature + normalizeAngle(next.curvature - node.curvature) * 0.5;
    const curvature = clamp(curvStart + (curvEnd - curvStart) * t, -0.04, 0.04);
    const width =
      ((prev.width + node.width) * 0.5) * (1 - t) +
      ((node.width + next.width) * 0.5) * t;

    out.push({
      s,
      x,
      y,
      z,
      tx,
      ty,
      tz,
      rx,
      ry,
      rz,
      nx: nx / nLen,
      ny: ny / nLen,
      nz: nz / nLen,
      heading,
      curvature,
      slope,
      bank,
      width,
    });
  }

  return out;
}
