/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Coarse road midline node (~10m spacing) arranged as a doubly-linked list
 * serving as the central topological source of truth for road routing,
 * smoothing, Bézier refinement, and chunk generation.
 */
export interface MidlineNode {
  index: number;
  s: number; // Cumulative arc-length along coarse midline (m)
  x: number;
  y: number; // Smoothed road elevation (m)
  rawY: number; // Original sampled terrain elevation before smoothing (m)
  z: number;
  heading: number; // Yaw angle around Y; forward = (sin(heading), cos(heading))
  curvature: number; // Signed curvature (rad/m)
  slope: number; // Local grade dy/ds
  bank: number; // Banking angle (rad), positive tilts right side down
  terrainGradMag: number; // Local terrain gradient magnitude
  width: number; // Road width at this node (m)
  prev: MidlineNode | null;
  next: MidlineNode | null;
}

/**
 * High-resolution 1m road point produced by quadratic Bézier refinement.
 */
export interface RefinedRoadPoint {
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  ry: number;
  rz: number;
  nx: number;
  ny: number;
  nz: number;
  heading: number;
  curvature: number;
  slope: number;
  bank: number;
  width: number;
}

/**
 * Lightweight doubly-linked list container with O(1) indexed lookup cache.
 */
export class RoadMidline {
  head: MidlineNode | null = null;
  tail: MidlineNode | null = null;
  private readonly nodesByIndex: MidlineNode[] = [];
  private readonly spatialBuckets = new Map<string, MidlineNode[]>();
  private readonly bucketSize = 60; // metres

  get length(): number {
    return this.nodesByIndex.length;
  }

  private bucketKey(x: number, z: number): string {
    return `${Math.floor(x / this.bucketSize)},${Math.floor(z / this.bucketSize)}`;
  }

  append(node: Omit<MidlineNode, 'index' | 'prev' | 'next'>): MidlineNode {
    const full: MidlineNode = {
      ...node,
      index: this.nodesByIndex.length,
      prev: this.tail,
      next: null,
    };
    if (this.tail) {
      this.tail.next = full;
    } else {
      this.head = full;
    }
    this.tail = full;
    this.nodesByIndex.push(full);

    const key = this.bucketKey(full.x, full.z);
    let list = this.spatialBuckets.get(key);
    if (!list) {
      list = [];
      this.spatialBuckets.set(key, list);
    }
    list.push(full);
    return full;
  }

  getAtIndex(index: number): MidlineNode | null {
    if (index < 0 || index >= this.nodesByIndex.length) return null;
    return this.nodesByIndex[index];
  }

  /**
   * Checks whether candidate (x, z) violates minimum separation from any
   * earlier non-adjacent road segment (prevents self-intersection).
   */
  isTooCloseToExisting(x: number, z: number, minSep: number, ignoreLastN = 12): boolean {
    const minSepSq = minSep * minSep;
    const maxAllowedIndex = this.nodesByIndex.length - ignoreLastN;
    if (maxAllowedIndex <= 0) return false;

    const bx = Math.floor(x / this.bucketSize);
    const bz = Math.floor(z / this.bucketSize);
    const span = Math.ceil(minSep / this.bucketSize);

    for (let dx = -span; dx <= span; dx++) {
      for (let dz = -span; dz <= span; dz++) {
        const list = this.spatialBuckets.get(`${bx + dx},${bz + dz}`);
        if (!list) continue;
        for (const node of list) {
          if (node.index >= maxAllowedIndex) continue;
          const ddx = x - node.x;
          const ddz = z - node.z;
          if (ddx * ddx + ddz * ddz < minSepSq) return true;
        }
      }
    }
    return false;
  }
}
