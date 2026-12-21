/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { evalQuadraticBezier } from './BezierRefinement';
import { HeightmapGenerator } from './HeightmapGenerator';
import { createRng, SeededNoise2D } from './noise';
import { ProceduralRoadWorld } from './roadMath';

test('PRNG is deterministic for the same seed and differs across seeds', () => {
  const a = createRng('FAST-ROADS-7');
  const b = createRng('FAST-ROADS-7');
  const c = createRng('OTHER-SEED-99');

  const seqA = [a(), a(), a(), a()];
  const seqB = [b(), b(), b(), b()];
  const seqC = [c(), c(), c(), c()];

  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
});

test('SeededNoise2D FBM stays bounded and repeatable', () => {
  const n1 = new SeededNoise2D('ALPHA');
  const n2 = new SeededNoise2D('ALPHA');
  for (let i = 0; i < 20; i++) {
    const v1 = n1.fbm(i * 0.37, i * -0.19, 4);
    const v2 = n2.fbm(i * 0.37, i * -0.19, 4);
    assert.equal(v1, v2);
    assert.ok(v1 >= -1.2 && v1 <= 1.2);
  }
});

test('ProceduralRoadWorld generates continuous, reproducible spline roads', () => {
  const w1 = new ProceduralRoadWorld('RIDGE-101', 'green_hills', 'flowing', 9);
  const w2 = new ProceduralRoadWorld('RIDGE-101', 'green_hills', 'flowing', 9);
  const w3 = new ProceduralRoadWorld('VALLEY-202', 'green_hills', 'flowing', 9);

  const s1 = w1.sampleAt(500);
  const s2 = w2.sampleAt(500);
  const s3 = w3.sampleAt(500);

  assert.equal(s1.x, s2.x);
  assert.equal(s1.y, s2.y);
  assert.equal(s1.z, s2.z);
  assert.ok(Math.hypot(s1.x - s3.x, s1.z - s3.z) > 1);

  // Check continuity (no sudden jumps between adjacent 1m samples)
  for (let s = 0; s < 400; s += 10) {
    const a = w1.sampleAt(s);
    const b = w1.sampleAt(s + 1);
    const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    assert.ok(dist > 0.8 && dist < 1.25, `Unexpected step dist ${dist} at s=${s}`);
  }
});

test('findClosestRoadPoint locates centerline offset accurately', () => {
  const world = new ProceduralRoadWorld('TEST-ROAD', 'mountain', 'winding', 10);
  const target = world.sampleAt(240);
  const hrx = -Math.cos(target.heading);
  const hrz = Math.sin(target.heading);
  const testOffset = 3.2;
  const closest = world.findClosestRoadPoint(
    target.x + hrx * testOffset,
    target.z + hrz * testOffset,
    230
  );

  assert.ok(Math.abs(closest.signedOffset - testOffset) < 0.25);
  assert.ok(Math.abs(closest.terrainY - (target.y - Math.sin(target.bank) * testOffset)) < 0.35);
});

test('HeightmapGenerator is continuous and deterministic across distant coordinates', () => {
  const hm1 = new HeightmapGenerator('HILLS-42', 'green_hills');
  const hm2 = new HeightmapGenerator('HILLS-42', 'green_hills');
  const hA = hm1.getHeight(255.9, -128.0);
  const hB = hm1.getHeight(256.1, -128.0);
  assert.equal(hA, hm2.getHeight(255.9, -128.0));
  assert.ok(Math.abs(hB - hA) < 0.35, `Expected smooth height across boundary, got delta=${Math.abs(hB - hA)}`);

  const origin = hm1.selectRoadOrigin();
  assert.ok(Number.isFinite(origin.height) && Number.isFinite(origin.gradientMag));
});

test('RoadMidline maintains doubly-linked prev/next integrity and smooths elevations', () => {
  const world = new ProceduralRoadWorld('MIDLINE-TEST', 'green_hills', 'flowing', 8.4);
  const ml = world.midline;
  assert.ok(ml.length > 50);

  let cur = ml.head;
  let prev = null;
  let count = 0;
  while (cur) {
    assert.equal(cur.prev, prev);
    if (prev) {
      assert.equal(prev.next, cur);
      assert.ok(cur.s > prev.s);
    }
    prev = cur;
    cur = cur.next;
    count++;
  }
  assert.equal(count, ml.length);

  // Check curve preview returns finite points ahead
  const preview = world.getCurvePreviewPoints(100, world.sampleAt(100).heading);
  assert.ok(preview.length >= 10);
  assert.ok(preview[preview.length - 1][1] > 100);
});

test('evalQuadraticBezier evaluates exact quadratic endpoints and midpoint', () => {
  const midX = evalQuadraticBezier(0, 10, 20, 0.5);
  const midY = evalQuadraticBezier(0, 20, 0, 0.5);
  assert.equal(midX, 10);
  assert.equal(midY, 10);
  assert.equal(evalQuadraticBezier(0, 10, 20, 0), 0);
  assert.equal(evalQuadraticBezier(0, 10, 20, 1), 20);
});

