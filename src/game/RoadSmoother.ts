/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { MidlineNode, RoadMidline } from './RoadMidline';

/**
 * 9-point Gaussian-weighted smoothing kernel covering ±4 coarse midline nodes (~80m total span).
 * Smooths vertical elevation kinks while faithfully preserving broad rolling hills & valleys.
 */
const NINE_POINT_WEIGHTS = [
  0.025,
  0.055,
  0.105,
  0.165,
  0.3,
  0.165,
  0.105,
  0.055,
  0.025,
];

/**
 * Applies a weighted nine-point elevation smoothing pass over a slice of the
 * doubly-linked road midline, then updates local slopes and curvature values.
 */
export function smoothMidlineElevations(
  midline: RoadMidline,
  fromIndex: number,
  toIndex: number
): void {
  const start = Math.max(0, fromIndex);
  const end = Math.min(midline.length - 1, toIndex);
  if (end < start) return;

  for (let i = start; i <= end; i++) {
    const center = midline.getAtIndex(i);
    if (!center) continue;

    let weightedSum = 0;
    let totalWeight = 0;
    for (let k = -4; k <= 4; k++) {
      const n = midline.getAtIndex(i + k);
      if (!n) continue;
      const w = NINE_POINT_WEIGHTS[k + 4];
      weightedSum += n.rawY * w;
      totalWeight += w;
    }
    if (totalWeight > 0) {
      center.y = weightedSum / totalWeight;
    }
  }

  // Recompute local grade (dy/ds) using central differences along linked list
  for (let i = start; i <= end; i++) {
    const node = midline.getAtIndex(i);
    if (!node) continue;
    const prev: MidlineNode | null = node.prev;
    const next: MidlineNode | null = node.next;
    if (prev && next) {
      const ds = Math.max(0.01, next.s - prev.s);
      node.slope = (next.y - prev.y) / ds;
    } else if (prev) {
      const ds = Math.max(0.01, node.s - prev.s);
      node.slope = (node.y - prev.y) / ds;
    } else if (next) {
      const ds = Math.max(0.01, next.s - node.s);
      node.slope = (next.y - node.y) / ds;
    }
  }
}
