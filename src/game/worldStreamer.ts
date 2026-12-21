/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { type ChunkObstacles, ObstacleRegistry } from './CollisionSystem';
import { createRng, smoothstep } from './noise';
import type { ProceduralRoadWorld } from './roadMath';
import type { ProceduralTexturePack } from './textures';
import {
  BIOME_CONFIGS,
  type QualityId,
  type SeasonId,
  type WeatherId,
} from './types';

interface WorldChunk {
  index: number;
  group: THREE.Group;
  dispose: () => void;
}

const CHUNK_LENGTH = 84; // metres per road/terrain chunk
const CHUNKS_BEHIND = 2;

const QUALITY_CONFIG: Record<
  QualityId,
  { chunksAhead: number; roadSegs: number; terrainHalfW: number; terrainCols: number; propScale: number }
> = {
  low: { chunksAhead: 5, roadSegs: 16, terrainHalfW: 240, terrainCols: 20, propScale: 0.48 },
  medium: { chunksAhead: 7, roadSegs: 20, terrainHalfW: 320, terrainCols: 24, propScale: 0.78 },
  high: { chunksAhead: 10, roadSegs: 24, terrainHalfW: 410, terrainCols: 28, propScale: 1.05 },
  ultra: { chunksAhead: 13, roadSegs: 28, terrainHalfW: 500, terrainCols: 32, propScale: 1.35 },
};

function buildLateralOffsets(halfWidth: number, halfCols: number): number[] {
  const offsets: number[] = [];
  for (let i = -halfCols; i <= halfCols; i++) {
    const sign = i < 0 ? -1 : 1;
    const t = Math.abs(i) / halfCols;
    // Cubic warp puts fine resolution right next to road verges and stretches smoothly to distant rolling hills
    offsets.push(sign * (t * 0.16 + t * t * t * 0.84) * halfWidth);
  }
  return offsets;
}

/**
 * Merges a collection of indexed BufferGeometries (position, normal, uv) into one static reusable geometry.
 */
function mergeSimpleGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vertCount = 0;
  let idxCount = 0;
  for (const g of geos) {
    vertCount += g.attributes.position.count;
    idxCount += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(vertCount * 3);
  const norm = new Float32Array(vertCount * 3);
  const uv = new Float32Array(vertCount * 2);
  const idx = new Uint32Array(idxCount);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      pos[(vOffset + i) * 3] = p.getX(i);
      pos[(vOffset + i) * 3 + 1] = p.getY(i);
      pos[(vOffset + i) * 3 + 2] = p.getZ(i);
      if (n) {
        norm[(vOffset + i) * 3] = n.getX(i);
        norm[(vOffset + i) * 3 + 1] = n.getY(i);
        norm[(vOffset + i) * 3 + 2] = n.getZ(i);
      } else {
        norm[(vOffset + i) * 3 + 1] = 1;
      }
      if (u) {
        uv[(vOffset + i) * 2] = u.getX(i);
        uv[(vOffset + i) * 2 + 1] = u.getY(i);
      }
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) {
        idx[iOffset + i] = g.index.getX(i) + vOffset;
      }
      iOffset += g.index.count;
    } else {
      for (let i = 0; i < p.count; i++) {
        idx[iOffset + i] = vOffset + i;
      }
      iOffset += p.count;
    }
    vOffset += p.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  return merged;
}

/**
 * Multi-fork organic tree trunk with 3 spreading primary limbs.
 */
function buildBranchingTrunkGeo(slenderBirch: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const mainH = slenderBirch ? 6.4 : 4.2;
  const rTop = slenderBirch ? 0.1 : 0.19;
  const rBot = slenderBirch ? 0.24 : 0.34;
  const main = new THREE.CylinderGeometry(rTop, rBot, mainH, 7);
  main.translate(0, mainH * 0.5, 0);
  parts.push(main);

  const limbAngles = [0.2, 2.35, 4.35];
  const limbStarts = slenderBirch ? [0.46, 0.58, 0.68] : [0.5, 0.62, 0.72];
  for (let i = 0; i < 3; i++) {
    const a = limbAngles[i];
    const len = slenderBirch ? 2.9 : 2.3;
    const limb = new THREE.CylinderGeometry(0.05, slenderBirch ? 0.09 : 0.14, len, 5);
    limb.translate(0, len * 0.5, 0);
    limb.rotateZ(slenderBirch ? 0.42 : 0.62);
    limb.rotateY(a);
    limb.translate(0, mainH * limbStarts[i], 0);
    parts.push(limb);
  }
  return mergeSimpleGeometries(parts);
}

/**
 * Feathery multi-card broadleaf crown (crossed & tilted alpha-cutout planes so sky peeks through!).
 */
function buildBroadleafCanopyCardsGeo(tallBirch: boolean): THREE.BufferGeometry {
  const cards: THREE.BufferGeometry[] = [];
  const clusters: Array<[number, number, number, number, number]> = tallBirch
    ? [
        [0, 5.9, 0, 5.2, 5.4],
        [1.15, 6.7, 0.75, 4.4, 4.6],
        [-1.05, 6.3, -0.8, 4.3, 4.5],
        [0.35, 8.2, -0.25, 4.0, 4.2],
        [-0.8, 4.9, 0.85, 3.8, 3.8],
        [0.95, 4.8, -0.7, 3.7, 3.7],
      ]
    : [
        [0, 4.9, 0, 5.2, 4.7],
        [1.45, 4.5, 0.85, 4.0, 3.8],
        [-1.35, 4.7, -0.9, 4.0, 3.8],
        [0.2, 6.1, 0.15, 3.9, 3.6],
      ];

  for (let i = 0; i < clusters.length; i++) {
    const [cx, cy, cz, cw, ch] = clusters[i];
    for (let k = 0; k < 2; k++) {
      const plane = new THREE.PlaneGeometry(cw, ch);
      plane.rotateX((k === 0 ? 0.16 : -0.22) * (i % 2 === 0 ? 1 : -1));
      plane.rotateY((i * 1.13 + k * Math.PI * 0.5) % Math.PI);
      plane.translate(cx, cy, cz);
      cards.push(plane);
    }
  }
  return mergeSimpleGeometries(cards);
}

/**
 * Stacked feathery evergreen pine boughs using angled alpha-cutout conifer sprays.
 */
function buildPineCanopyCardsGeo(): THREE.BufferGeometry {
  const cards: THREE.BufferGeometry[] = [];
  const tiers = [
    { y: 2.8, w: 4.8, h: 3.1 },
    { y: 4.6, w: 4.0, h: 2.8 },
    { y: 6.3, w: 3.0, h: 2.5 },
    { y: 7.7, w: 2.1, h: 2.1 },
  ];
  for (let t = 0; t < tiers.length; t++) {
    const { y, w, h } = tiers[t];
    for (let k = 0; k < 2; k++) {
      const p = new THREE.PlaneGeometry(w, h);
      p.rotateX(0.14 * (k === 0 ? 1 : -1));
      p.rotateY(t * 0.72 + k * (Math.PI * 0.5));
      p.translate(0, y, 0);
      cards.push(p);
    }
  }
  return mergeSimpleGeometries(cards);
}

/**
 * Crossed X-billboard cluster for tall roadside grass tufts and wildflower patches.
 */
function buildCrossedTuftGeo(width: number, height: number): THREE.BufferGeometry {
  const p1 = new THREE.PlaneGeometry(width, height);
  p1.translate(0, height * 0.45, 0);
  const p2 = new THREE.PlaneGeometry(width, height);
  p2.rotateY(Math.PI * 0.5);
  p2.translate(0, height * 0.45, 0);
  return mergeSimpleGeometries([p1, p2]);
}

function getSeasonTint(season: SeasonId, biomeId: string): THREE.Color {
  if (biomeId === 'desert' || biomeId === 'snow') return new THREE.Color(1, 1, 1);
  switch (season) {
    case 'spring':
      return new THREE.Color('#bde888');
    case 'autumn':
      return new THREE.Color('#d8b16a');
    case 'winter':
      return new THREE.Color('#c8d3dc');
    default:
      return new THREE.Color(1, 1, 1);
  }
}

function getFoliagePalette(treeStyle: string, season: SeasonId): string[] {
  if (treeStyle === 'snow_pine') return ['#cdd9e4', '#4a605e', '#b6c7d6', '#3d5451'];
  if (treeStyle === 'desert') return ['#7b854f', '#6b7745', '#8f8b55'];
  if (treeStyle === 'palm') return ['#4f7d38', '#5e8d3e', '#446d32'];
  if (season === 'autumn' && (treeStyle === 'mixed' || treeStyle === 'forest')) {
    return ['#b85e2e', '#d18e34', '#9e472a', '#6d7c3a', '#c9a638'];
  }
  if (season === 'winter' && treeStyle === 'mixed') {
    return ['#53624d', '#64705e', '#868d82'];
  }
  if (treeStyle === 'pine' || treeStyle === 'forest') {
    return ['#2b4623', '#355329', '#243c1f', '#426130'];
  }
  // Olive-emerald woodland tones matching golden-hour & spring reference images (never black)
  return ['#415d29', '#4f6e32', '#395224', '#607a39', '#567134'];
}

export class WorldStreamer {
  private readonly scene: THREE.Scene;
  private readonly textures: ProceduralTexturePack;
  private readonly isSoftwareGl: boolean;
  private readonly chunks = new Map<number, WorldChunk>();
  private readonly root = new THREE.Group();
  private readonly obstacleRegistry = new ObstacleRegistry();

  // Shared materials (updated in place for weather/season/biome transitions)
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly shoulderMat: THREE.MeshStandardMaterial;
  private readonly terrainMat: THREE.MeshStandardMaterial;
  private readonly birchTrunkMat: THREE.MeshStandardMaterial;
  private readonly oakTrunkMat: THREE.MeshStandardMaterial;
  private readonly broadleafMat: THREE.MeshStandardMaterial;
  private readonly pineLeafMat: THREE.MeshStandardMaterial;
  private readonly stoneWallMat: THREE.MeshStandardMaterial;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly postMat: THREE.MeshStandardMaterial;
  private readonly railMat: THREE.MeshStandardMaterial;
  private readonly markerPostMat: THREE.MeshStandardMaterial;
  private readonly markerRedMat: THREE.MeshStandardMaterial;
  private readonly grassTuftMat: THREE.MeshStandardMaterial;
  private readonly flowerYellowMat: THREE.MeshStandardMaterial;
  private readonly flowerPurpleMat: THREE.MeshStandardMaterial;
  private readonly flowerWhiteMat: THREE.MeshStandardMaterial;
  private readonly woodFenceMat: THREE.MeshStandardMaterial;
  private readonly chevronLeftMat: THREE.MeshStandardMaterial;
  private readonly chevronRightMat: THREE.MeshStandardMaterial;

  // Shared reusable prop geometries
  private readonly birchTrunkGeo: THREE.BufferGeometry;
  private readonly oakTrunkGeo: THREE.BufferGeometry;
  private readonly birchCrownGeo: THREE.BufferGeometry;
  private readonly oakCrownGeo: THREE.BufferGeometry;
  private readonly pineCrownGeo: THREE.BufferGeometry;
  private readonly grassTuftGeo: THREE.BufferGeometry;
  private readonly flowerTuftGeo: THREE.BufferGeometry;
  private readonly rockGeo: THREE.DodecahedronGeometry;
  private readonly postGeo: THREE.BoxGeometry;
  private readonly pillarGeo: THREE.BoxGeometry;
  private readonly markerGeo: THREE.BoxGeometry;
  private readonly markerCapGeo: THREE.BoxGeometry;
  private readonly woodPostGeo: THREE.BoxGeometry;
  private readonly chevronPostGeo: THREE.BoxGeometry;
  private readonly chevronSignGeo: THREE.BoxGeometry;

  private world: ProceduralRoadWorld;
  private season: SeasonId;
  private quality: QualityId;
  private lastChunkIdx = -999;

  getObstacleRegistry(): ObstacleRegistry {
    return this.obstacleRegistry;
  }

  // Scratch transform helpers (zero per-frame GC)
  private readonly _dummy = new THREE.Object3D();
  private readonly _color = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    textures: ProceduralTexturePack,
    world: ProceduralRoadWorld,
    season: SeasonId,
    quality: QualityId,
    isSoftwareGl: boolean
  ) {
    this.scene = scene;
    this.textures = textures;
    this.world = world;
    this.season = season;
    this.quality = quality;
    this.isSoftwareGl = isSoftwareGl;
    this.scene.add(this.root);

    this.roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.roadMap,
      bumpMap: textures.roadBump,
      bumpScale: 0.055,
      roughnessMap: textures.roadRoughness,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.shoulderMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(world.biome.shoulderColor),
      map: textures.shoulderMap,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.05,
    });

    // Velvety textured meadow hills with low envMapIntensity so hills never wash out!
    this.terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.grassMap,
      bumpMap: textures.grassBump,
      bumpScale: 0.22,
      roughness: 0.98,
      metalness: 0.0,
      envMapIntensity: 0.05,
    });

    this.birchTrunkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.birchBarkMap,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.06,
    });

    this.oakTrunkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.oakBarkMap,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.05,
    });

    this.broadleafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.leafCardBroadleaf,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.05,
    });

    this.pineLeafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.leafCardPine,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.05,
    });

    this.stoneWallMat = new THREE.MeshStandardMaterial({
      color: 0xd0c8b4,
      map: textures.stoneWallMap,
      bumpMap: textures.stoneWallBump,
      bumpScale: 0.25,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.06,
    });

    this.rockMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(world.biome.rockColor),
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.08,
    });

    this.postMat = new THREE.MeshStandardMaterial({
      color: 0x35383c,
      roughness: 0.72,
      metalness: 0.45,
      envMapIntensity: 0.2,
    });

    this.railMat = new THREE.MeshStandardMaterial({
      color: 0x9fa8b2,
      roughness: 0.48,
      metalness: 0.55,
      envMapIntensity: 0.35,
      side: THREE.DoubleSide,
    });

    this.markerPostMat = new THREE.MeshStandardMaterial({
      color: 0xe6e5df,
      roughness: 0.78,
      metalness: 0.05,
      envMapIntensity: 0.15,
    });

    this.markerRedMat = new THREE.MeshStandardMaterial({
      color: 0xc22a23,
      roughness: 0.5,
      metalness: 0.1,
      envMapIntensity: 0.2,
    });

    this.grassTuftMat = new THREE.MeshStandardMaterial({
      color: 0xc8c78a,
      map: textures.grassTuftCard,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.04,
    });

    this.flowerYellowMat = new THREE.MeshStandardMaterial({
      map: textures.wildflowerCardYellow,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.88,
      envMapIntensity: 0.05,
    });
    this.flowerPurpleMat = new THREE.MeshStandardMaterial({
      map: textures.wildflowerCardPurple,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.88,
      envMapIntensity: 0.05,
    });
    this.flowerWhiteMat = new THREE.MeshStandardMaterial({
      map: textures.wildflowerCardWhite,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.88,
      envMapIntensity: 0.05,
    });

    // Reusable high-detail organic geometries
    this.birchTrunkGeo = buildBranchingTrunkGeo(true);
    this.oakTrunkGeo = buildBranchingTrunkGeo(false);
    this.birchCrownGeo = buildBroadleafCanopyCardsGeo(true);
    this.oakCrownGeo = buildBroadleafCanopyCardsGeo(false);
    this.pineCrownGeo = buildPineCanopyCardsGeo();
    this.grassTuftGeo = buildCrossedTuftGeo(1.75, 1.05);
    this.flowerTuftGeo = buildCrossedTuftGeo(1.45, 0.98);
    this.rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
    this.rockGeo.translate(0, 0.4, 0);
    this.postGeo = new THREE.BoxGeometry(0.11, 0.88, 0.09);
    this.postGeo.translate(0, 0.42, 0);
    this.pillarGeo = new THREE.BoxGeometry(0.76, 1.48, 0.76);
    this.pillarGeo.translate(0, 0.58, 0);
    this.markerGeo = new THREE.BoxGeometry(0.11, 0.92, 0.06);
    this.markerGeo.translate(0, 0.44, 0);
    this.markerCapGeo = new THREE.BoxGeometry(0.115, 0.16, 0.065);
    this.markerCapGeo.translate(0, 0.76, 0);

    this.woodFenceMat = new THREE.MeshStandardMaterial({
      color: 0xc2aa8c,
      map: textures.woodFenceMap,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.06,
      side: THREE.DoubleSide,
    });
    this.chevronLeftMat = new THREE.MeshStandardMaterial({
      map: textures.chevronLeftMap,
      roughness: 0.45,
      metalness: 0.12,
      envMapIntensity: 0.22,
    });
    this.chevronRightMat = new THREE.MeshStandardMaterial({
      map: textures.chevronRightMap,
      roughness: 0.45,
      metalness: 0.12,
      envMapIntensity: 0.22,
    });
    this.woodPostGeo = new THREE.BoxGeometry(0.15, 1.18, 0.15);
    this.woodPostGeo.translate(0, 0.56, 0);
    this.chevronPostGeo = new THREE.BoxGeometry(0.08, 1.48, 0.08);
    this.chevronPostGeo.translate(0, 0.72, 0);
    this.chevronSignGeo = new THREE.BoxGeometry(0.68, 0.68, 0.05);
    this.chevronSignGeo.translate(0, 1.28, 0);
  }

  applyWeatherSurface(weather: WeatherId): void {
    const wet = weather === 'rain' || weather === 'heavy_rain';
    const snowy = weather === 'snow';
    this.roadMat.roughness = wet ? 0.24 : snowy ? 0.74 : 0.92;
    this.roadMat.metalness = wet ? 0.28 : 0.02;
    this.roadMat.envMapIntensity = wet ? 0.86 : 0.06;
    if (snowy) {
      this.roadMat.color.set('#dce4ec');
    } else if (wet) {
      this.roadMat.color.set('#a8b0b8');
    } else {
      this.roadMat.color.set('#ffffff');
    }
  }

  rebuildWorld(
    newWorld: ProceduralRoadWorld,
    season: SeasonId,
    quality: QualityId,
    currentS: number
  ): void {
    this.clearAllChunks();
    this.world = newWorld;
    this.season = season;
    this.quality = quality;
    this.lastChunkIdx = -999;

    this.shoulderMat.color.set(newWorld.biome.shoulderColor);
    this.rockMat.color.set(newWorld.biome.rockColor);
    // Keep terrain texture warm & textured for meadows, neutral bump for snow/desert
    this.terrainMat.map =
      newWorld.biomeId === 'snow' || newWorld.biomeId === 'desert' ? null : this.textures.grassMap;
    this.terrainMat.needsUpdate = true;

    this.update(currentS, true);
  }

  update(currentS: number, forceAll = false): void {
    const q = QUALITY_CONFIG[this.quality];
    const centerIdx = Math.max(0, Math.floor(currentS / CHUNK_LENGTH));
    if (!forceAll && centerIdx === this.lastChunkIdx) return;
    this.lastChunkIdx = centerIdx;

    const minIdx = Math.max(0, centerIdx - CHUNKS_BEHIND);
    const maxIdx = centerIdx + q.chunksAhead;

    for (const [idx, chunk] of this.chunks.entries()) {
      if (idx < minIdx || idx > maxIdx) {
        this.root.remove(chunk.group);
        chunk.dispose();
        this.chunks.delete(idx);
        this.obstacleRegistry.removeChunk(idx);
      }
    }

    let builtThisTick = 0;
    const maxBuild = forceAll ? q.chunksAhead + CHUNKS_BEHIND + 2 : 2;
    for (let idx = minIdx; idx <= maxIdx; idx++) {
      if (!this.chunks.has(idx)) {
        const chunk = this.buildChunk(idx);
        this.chunks.set(idx, chunk);
        this.root.add(chunk.group);
        builtThisTick++;
        if (builtThisTick >= maxBuild) break;
      }
    }
  }

  /**
   * Builds a solid textured low dry-stone wall ribbon following the road embankment.
   */
  private buildStoneWallRibbon(
    samples: ReturnType<ProceduralRoadWorld['sampleAt']>[],
    side: -1 | 1,
    offsetExtra: number,
    height: number
  ): THREE.BufferGeometry {
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const halfThick = 0.28;
    const count = samples.length;

    // 4-point cross-section per station (outer bottom, outer top, inner top, inner bottom)
    for (let i = 0; i < count; i++) {
      const sp = samples[i];
      const lat = side * (sp.width * 0.5 + offsetExtra);
      const cx = sp.x + sp.rx * lat;
      const cz = sp.z + sp.rz * lat;
      const baseY = this.world.getBlendedHeight(sp, lat, cx, cz) - 0.35;
      const topY = baseY + height + 0.35;
      const u = sp.s * 0.32;

      const ox = sp.rx * halfThick;
      const oz = sp.rz * halfThick;

      verts.push(
        cx - ox, baseY, cz - oz, // 0
        cx - ox * 0.85, topY, cz - oz * 0.85, // 1
        cx + ox * 0.85, topY, cz + oz * 0.85, // 2
        cx + ox, baseY, cz + oz // 3
      );
      uvs.push(
        u, 0,
        u, 1,
        u, 0.92,
        u, 0
      );

      if (i < count - 1) {
        const a = i * 4;
        const b = (i + 1) * 4;
        // Left face
        indices.push(a + 0, b + 0, b + 1, a + 0, b + 1, a + 1);
        // Top cap face
        indices.push(a + 1, b + 1, b + 2, a + 1, b + 2, a + 2);
        // Right face
        indices.push(a + 2, b + 2, b + 3, a + 2, b + 3, a + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Builds a true corrugated galvanized W-beam steel guardrail ribbon matching image_7c7493d9.png.
   * Includes upper lip, upper groove, central crest, lower groove, and lower lip.
   */
  private buildWBeamGuardrailRibbon(
    samples: ReturnType<ProceduralRoadWorld['sampleAt']>[],
    side: -1 | 1,
    offsetExtra: number
  ): THREE.BufferGeometry {
    // 5-point W-beam cross-section profile (dLat = outward offset, yOff = height above road edge)
    const profile: Array<[number, number]> = [
      [0.0, 0.78],
      [-0.075 * side, 0.70],
      [0.015 * side, 0.62],
      [-0.075 * side, 0.54],
      [0.0, 0.46],
    ];
    const pCount = profile.length;
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const count = samples.length;

    for (let i = 0; i < count; i++) {
      const sp = samples[i];
      // Taper steel rail slightly downward/outward at start & end ends
      const endDrop = i === 0 || i === count - 1 ? -0.14 : 0;
      const baseOff = side * (sp.width * 0.5 + offsetExtra);
      const bx = sp.x + sp.rx * baseOff;
      const by = sp.y + sp.ry * baseOff + endDrop;
      const bz = sp.z + sp.rz * baseOff;
      for (let k = 0; k < pCount; k++) {
        const [latOff, yOff] = profile[k];
        verts.push(bx + sp.rx * latOff, by + yOff, bz + sp.rz * latOff);
        uvs.push(i / (count - 1), k / (pCount - 1));
      }
      if (i < count - 1) {
        const a = i * pCount;
        const b = (i + 1) * pCount;
        for (let k = 0; k < pCount - 1; k++) {
          indices.push(a + k, b + k, b + k + 1, a + k, b + k + 1, a + k + 1);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Builds weathered timber horizontal planks for a 2-rail wooden country fence (steam_1.jpg / steam_4.jpg / yt_2.jpg).
   */
  private buildWoodFenceRailsRibbon(
    samples: ReturnType<ProceduralRoadWorld['sampleAt']>[],
    side: -1 | 1,
    offsetExtra: number
  ): THREE.BufferGeometry {
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const railBands: Array<[number, number]> = [
      [0.44, 0.59],
      [0.80, 0.96],
    ];
    const thick = 0.045 * side;
    let vBase = 0;

    for (const [yBot, yTop] of railBands) {
      const startBase = vBase;
      for (let i = 0; i < samples.length; i++) {
        const sp = samples[i];
        const lat = side * (sp.width * 0.5 + offsetExtra);
        const bx = sp.x + sp.rx * lat;
        const wz = sp.z + sp.rz * lat;
        const by = this.world.getBlendedHeight(sp, lat, bx, wz);
        const ox = bx - sp.rx * thick;
        const oz = wz - sp.rz * thick;
        // Road-facing plank strip (bottom, top)
        verts.push(ox, by + yBot, oz, ox, by + yTop, oz);
        const u = (i / Math.max(1, samples.length - 1)) * 6;
        uvs.push(u, 0, u, 1);
        vBase += 2;
      }
      for (let i = 0; i < samples.length - 1; i++) {
        const a = startBase + i * 2;
        const b = a + 2;
        indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildChunk(chunkIndex: number): WorldChunk {
    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];
    const chunkObstacles: ChunkObstacles = { circles: [], segments: [] };
    const q = QUALITY_CONFIG[this.quality];
    const biome = BIOME_CONFIGS[this.world.biomeId];
    const startS = chunkIndex * CHUNK_LENGTH;
    const segs = q.roadSegs;
    const ds = CHUNK_LENGTH / segs;
    const rng = createRng(`${this.world.seed}:chunk:${this.world.biomeId}:${chunkIndex}`);

    this.world.ensureGeneratedUpTo(startS + CHUNK_LENGTH + 40);

    // 1. Road Ribbon (white-lined speckled asphalt) & Verge Shoulder
    const roadVerts: number[] = [];
    const roadUvs: number[] = [];
    const roadIdx: number[] = [];
    const shVerts: number[] = [];
    const shUvs: number[] = [];
    const shIdx: number[] = [];

    const samples: ReturnType<ProceduralRoadWorld['sampleAt']>[] = [];
    for (let i = 0; i <= segs; i++) {
      const s = startS + i * ds;
      const sample = this.world.sampleAt(s);
      samples.push(sample);
      const halfW = sample.width * 0.5;
      const shW = halfW + 1.9;
      const vCoord = s * 0.11;

      const liftY = 0.16;
      roadVerts.push(
        sample.x - sample.rx * halfW,
        sample.y - sample.ry * halfW + liftY,
        sample.z - sample.rz * halfW,
        sample.x + sample.rx * halfW,
        sample.y + sample.ry * halfW + liftY,
        sample.z + sample.rz * halfW
      );
      roadUvs.push(0, vCoord, 1, vCoord);

      shVerts.push(
        sample.x - sample.rx * shW,
        sample.y - sample.ry * shW - 0.02,
        sample.z - sample.rz * shW,
        sample.x + sample.rx * shW,
        sample.y + sample.ry * shW - 0.02,
        sample.z + sample.rz * shW
      );
      shUvs.push(0, vCoord, 2.2, vCoord);

      if (i < segs) {
        const b = i * 2;
        roadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        shIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
    roadGeo.setIndex(roadIdx);
    roadGeo.computeVertexNormals();
    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);
    disposables.push(roadGeo);

    const shGeo = new THREE.BufferGeometry();
    shGeo.setAttribute('position', new THREE.Float32BufferAttribute(shVerts, 3));
    shGeo.setAttribute('uv', new THREE.Float32BufferAttribute(shUvs, 2));
    shGeo.setIndex(shIdx);
    shGeo.computeVertexNormals();
    const shMesh = new THREE.Mesh(shGeo, this.shoulderMat);
    shMesh.receiveShadow = true;
    group.add(shMesh);
    disposables.push(shGeo);

    // 2. Wide Velvety Rolling Terrain Corridor
    const halfCols = Math.floor(q.terrainCols / 2);
    const latOffsets = buildLateralOffsets(q.terrainHalfW, halfCols);
    const cols = latOffsets.length;
    const tRows = Math.max(9, Math.floor(segs * 0.65));
    const tVerts: number[] = [];
    const tUvs: number[] = [];
    const tColors: number[] = [];
    const tIndices: number[] = [];

    const colLow = new THREE.Color(biome.terrainLowColor);
    const colMid = new THREE.Color(biome.terrainMidColor);
    const colHigh = new THREE.Color(biome.terrainHighColor);
    const colRock = new THREE.Color(biome.rockColor);
    const seasonTint = getSeasonTint(this.season, biome.id);
    const vCol = new THREE.Color();

    for (let r = 0; r <= tRows; r++) {
      const f = r / tRows;
      const s = startS + f * CHUNK_LENGTH;
      const sample = this.world.sampleAt(s);
      const hrx = -Math.cos(sample.heading);
      const hrz = Math.sin(sample.heading);

      for (let c = 0; c < cols; c++) {
        const lat = latOffsets[c];
        const wx = sample.x + hrx * lat;
        const wz = sample.z + hrz * lat;
        let wy = this.world.getBlendedHeight(sample, lat, wx, wz);
        // Sink terrain mesh safely beneath road ribbon so coarser hillside quads never poke through asphalt
        if (Math.abs(lat) <= sample.width * 0.5 + 0.7) {
          wy = sample.y - Math.sin(sample.bank) * lat - 0.65;
        }
        tVerts.push(wx, wy, wz);
        // World-space UV scaling keeps grass blades seamless across distant hills
        tUvs.push(wx * 0.085, wz * 0.085);

        const relH = wy - sample.y;
        const altT = smoothstep(-5, 42, relH);
        const distRock = smoothstep(42, 165, Math.abs(lat)) * smoothstep(26, 80, Math.abs(relH));
        vCol.copy(colLow).lerp(colMid, smoothstep(-10, 14, relH));
        vCol.lerp(colHigh, altT);
        vCol.lerp(colRock, distRock * 0.72);

        // Warm meadow patch modulation across hillsides (evokes golden pastoral slopes)
        const patch = Math.sin(wx * 0.022) * Math.cos(wz * 0.019);
        vCol.multiplyScalar(0.92 + patch * 0.08);

        // Subtle roadside AO darkening next to asphalt
        const roadAO = 0.82 + 0.18 * smoothstep(sample.width * 0.5, sample.width * 0.5 + 10, Math.abs(lat));
        vCol.multiply(seasonTint).multiplyScalar(roadAO);
        if (biome.hasOcean && wy < biome.oceanLevel + 1.4) {
          vCol.lerp(new THREE.Color('#c8b68c'), smoothstep(biome.oceanLevel + 1.4, biome.oceanLevel - 1, wy) * 0.85);
        }
        tColors.push(vCol.r, vCol.g, vCol.b);
      }

      if (r < tRows) {
        const rowA = r * cols;
        const rowB = (r + 1) * cols;
        for (let c = 0; c < cols - 1; c++) {
          tIndices.push(rowA + c, rowA + c + 1, rowB + c);
          tIndices.push(rowA + c + 1, rowB + c + 1, rowB + c);
        }
      }
    }

    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.Float32BufferAttribute(tVerts, 3));
    tGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tUvs, 2));
    tGeo.setAttribute('color', new THREE.Float32BufferAttribute(tColors, 3));
    tGeo.setIndex(tIndices);
    tGeo.computeVertexNormals();
    const tMesh = new THREE.Mesh(tGeo, this.terrainMat);
    tMesh.receiveShadow = true;
    group.add(tMesh);
    disposables.push(tGeo);

    // 3. Dry-Stone Countryside Walls & Weathered Wooden Post-and-Rail Fences (solid physical obstacles!)
    const midCurv = samples[Math.floor(segs / 2)].curvature;
    const absMidCurv = Math.abs(midCurv);
    const showSpringRail = this.season === 'spring' && biome.id === 'green_hills' && (chunkIndex === 0 || chunkIndex % 2 === 1);
    const showWoodFence =
      biome.id === 'green_hills' &&
      !showSpringRail &&
      (chunkIndex === 1 || chunkIndex % 3 === 2 || (absMidCurv > 0.0038 && chunkIndex % 2 === 1));
    const showRail = biome.hasOcean || (absMidCurv > 0.0056 && !showWoodFence) || showSpringRail;

    if (biome.id === 'green_hills' || biome.id === 'mountain') {
      const hasLeftWall =
        !showSpringRail &&
        !showWoodFence &&
        (chunkIndex === 0 || chunkIndex % 2 === 0 || absMidCurv > 0.0042);
      const hasRightWall = chunkIndex % 3 === 1 && !showRail && !showWoodFence;
      const wallPillarMats: THREE.Matrix4[] = [];

      const registerWall = (side: -1 | 1, offsetExtra: number, height: number) => {
        const wGeo = this.buildStoneWallRibbon(samples, side, offsetExtra, height);
        const wMesh = new THREE.Mesh(wGeo, this.stoneWallMat);
        wMesh.castShadow = !this.isSoftwareGl;
        wMesh.receiveShadow = true;
        group.add(wMesh);
        disposables.push(wGeo);

        let prevX = 0;
        let prevZ = 0;
        for (let i = 0; i < samples.length; i++) {
          const sp = samples[i];
          const lat = side * (sp.width * 0.5 + offsetExtra);
          const wx = sp.x + sp.rx * lat;
          const wz = sp.z + sp.rz * lat;
          if (i > 0) {
            chunkObstacles.segments.push({
              kind: 'wall',
              ax: prevX,
              az: prevZ,
              bx: wx,
              bz: wz,
              halfWidth: 0.34,
            });
          }
          // Rustic masonry pillar cap every ~24m matching image_8ea67e4a.png
          if (i > 0 && i % Math.max(4, Math.floor(segs / 3)) === 0) {
            const wy = this.world.getBlendedHeight(sp, lat, wx, wz);
            this._dummy.position.set(wx, wy, wz);
            this._dummy.rotation.set(0, sp.heading, 0);
            this._dummy.scale.set(1, 1, 1);
            this._dummy.updateMatrix();
            wallPillarMats.push(this._dummy.matrix.clone());
          }
          prevX = wx;
          prevZ = wz;
        }
      };

      if (hasLeftWall) registerWall(-1, 2.85, 1.02);
      if (hasRightWall) registerWall(1, 3.25, 0.94);

      if (wallPillarMats.length > 0) {
        const pillars = new THREE.InstancedMesh(this.pillarGeo, this.stoneWallMat, wallPillarMats.length);
        for (let i = 0; i < wallPillarMats.length; i++) {
          pillars.setMatrixAt(i, wallPillarMats[i]);
        }
        pillars.computeBoundingSphere();
        group.add(pillars);
      }

      // Distant patchwork dry-stone field walls snaking across opposite hillsides (image_8ea67e4a.png!)
      if (biome.id === 'green_hills' && q.propScale >= 0.7) {
        const fieldOffsets = chunkIndex % 2 === 0 ? [-62, 78] : [-88, 54];
        for (const fOff of fieldOffsets) {
          const fGeo = this.buildStoneWallRibbon(
            samples.filter((_, idx) => idx % 2 === 0),
            fOff < 0 ? -1 : 1,
            Math.abs(fOff) + Math.sin(chunkIndex * 1.7) * 14,
            1.15
          );
          const fMesh = new THREE.Mesh(fGeo, this.stoneWallMat);
          group.add(fMesh);
          disposables.push(fGeo);
        }
      }
    }

    // 3b. Weathered Wooden Post-and-Rail Country Fences (steam_1.jpg / steam_4.jpg / yt_2.jpg)
    if (showWoodFence) {
      const fenceSide: -1 | 1 = midCurv > 0 ? -1 : 1;
      const fOffset = 1.95;
      const railsGeo = this.buildWoodFenceRailsRibbon(samples, fenceSide, fOffset);
      const railsMesh = new THREE.Mesh(railsGeo, this.woodFenceMat);
      railsMesh.castShadow = !this.isSoftwareGl;
      railsMesh.receiveShadow = true;
      group.add(railsMesh);
      disposables.push(railsGeo);

      const postMats: THREE.Matrix4[] = [];
      let pfx = 0;
      let pfz = 0;
      for (let i = 0; i < samples.length; i++) {
        const sp = samples[i];
        const lat = fenceSide * (sp.width * 0.5 + fOffset);
        const fx = sp.x + sp.rx * lat;
        const fz = sp.z + sp.rz * lat;
        const fy = this.world.getBlendedHeight(sp, lat, fx, fz);
        if (i > 0) {
          chunkObstacles.segments.push({
            kind: 'fence',
            ax: pfx,
            az: pfz,
            bx: fx,
            bz: fz,
            halfWidth: 0.22,
          });
        }
        pfx = fx;
        pfz = fz;
        // Square vertical timber post every step
        this._dummy.position.set(fx, fy - 0.06, fz);
        this._dummy.rotation.set(0, sp.heading, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        postMats.push(this._dummy.matrix.clone());
      }
      if (postMats.length > 0) {
        const posts = new THREE.InstancedMesh(this.woodPostGeo, this.woodFenceMat, postMats.length);
        for (let i = 0; i < postMats.length; i++) {
          posts.setMatrixAt(i, postMats[i]);
        }
        posts.computeBoundingSphere();
        group.add(posts);
      }
    }

    // 3c. Yellow & Black Chevron Curve Warning Signs (< / >) on sharper curves (steam_4.jpg!)
    if ((biome.id === 'green_hills' || biome.id === 'mountain' || biome.id === 'coastal') && absMidCurv > 0.0036) {
      const outsideSide: -1 | 1 = midCurv > 0 ? -1 : 1;
      const chevMat = midCurv > 0 ? this.chevronRightMat : this.chevronLeftMat;
      const sOff = 2.65;
      const signMats: THREE.Matrix4[] = [];
      for (let i = 2; i < samples.length - 1; i += Math.max(4, Math.floor(segs / 3))) {
        const sp = samples[i];
        const lat = outsideSide * (sp.width * 0.5 + sOff);
        const sx = sp.x + sp.rx * lat;
        const sz = sp.z + sp.rz * lat;
        const sy = this.world.getBlendedHeight(sp, lat, sx, sz);
        this._dummy.position.set(sx, sy - 0.04, sz);
        // Face slightly toward oncoming driver
        this._dummy.rotation.set(0, sp.heading + (outsideSide < 0 ? 0.25 : -0.25), 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        signMats.push(this._dummy.matrix.clone());
        chunkObstacles.circles.push({ kind: 'post', x: sx, z: sz, radius: 0.14 });
      }
      if (signMats.length > 0) {
        const posts = new THREE.InstancedMesh(this.chevronPostGeo, this.postMat, signMats.length);
        const signs = new THREE.InstancedMesh(this.chevronSignGeo, chevMat, signMats.length);
        for (let i = 0; i < signMats.length; i++) {
          posts.setMatrixAt(i, signMats[i]);
          signs.setMatrixAt(i, signMats[i]);
        }
        posts.computeBoundingSphere();
        signs.computeBoundingSphere();
        group.add(posts, signs);
      }
    }

    // 4. Sculpted Galvanized Steel W-Beam Guardrails & Flanged Posts (solid physical obstacles!)
    if (showRail) {
      const railSide: -1 | 1 = biome.hasOcean
        ? 1
        : showSpringRail
        ? -1
        : samples[Math.floor(segs / 2)].curvature > 0
        ? -1
        : 1;
      const offsetExtra = 1.08;
      const postMatrices: THREE.Matrix4[] = [];
      const markerMats: THREE.Matrix4[] = [];

      const railGeo = this.buildWBeamGuardrailRibbon(samples, railSide, offsetExtra);
      const railMesh = new THREE.Mesh(railGeo, this.railMat);
      railMesh.castShadow = !this.isSoftwareGl;
      railMesh.receiveShadow = true;
      group.add(railMesh);
      disposables.push(railGeo);

      let prevRx = 0;
      let prevRz = 0;
      for (let i = 0; i <= segs; i++) {
        const sp = samples[i];
        const off = railSide * (sp.width * 0.5 + offsetExtra);
        const px = sp.x + sp.rx * off;
        const py = sp.y + sp.ry * off;
        const pz = sp.z + sp.rz * off;

        if (i > 0) {
          chunkObstacles.segments.push({
            kind: 'rail',
            ax: prevRx,
            az: prevRz,
            bx: px,
            bz: pz,
            halfWidth: 0.24,
          });
        }
        prevRx = px;
        prevRz = pz;

        if (i % 2 === 0) {
          this._dummy.position.set(px + sp.rx * (railSide * 0.08), py - 0.08, pz + sp.rz * (railSide * 0.08));
          this._dummy.rotation.set(0, sp.heading, 0);
          this._dummy.scale.set(1, 1, 1);
          this._dummy.updateMatrix();
          postMatrices.push(this._dummy.matrix.clone());
        }
        // Subtle roadside white/red marker posts at start & end of guardrail
        if (i === 0 || i === segs) {
          const mOff = railSide * (sp.width * 0.5 + 0.72);
          const mx = sp.x + sp.rx * mOff;
          const my = sp.y + sp.ry * mOff;
          const mz = sp.z + sp.rz * mOff;
          this._dummy.position.set(mx, my - 0.06, mz);
          this._dummy.rotation.set(0, sp.heading, 0);
          this._dummy.scale.set(1, 1, 1);
          this._dummy.updateMatrix();
          markerMats.push(this._dummy.matrix.clone());
          chunkObstacles.circles.push({ kind: 'post', x: mx, z: mz, radius: 0.14 });
        }
      }

      if (postMatrices.length > 0) {
        const posts = new THREE.InstancedMesh(this.postGeo, this.postMat, postMatrices.length);
        for (let i = 0; i < postMatrices.length; i++) {
          posts.setMatrixAt(i, postMatrices[i]);
        }
        posts.computeBoundingSphere();
        group.add(posts);
      }

      if (markerMats.length > 0) {
        const markers = new THREE.InstancedMesh(this.markerGeo, this.markerPostMat, markerMats.length);
        const caps = new THREE.InstancedMesh(this.markerCapGeo, this.markerRedMat, markerMats.length);
        for (let i = 0; i < markerMats.length; i++) {
          markers.setMatrixAt(i, markerMats[i]);
          caps.setMatrixAt(i, markerMats[i]);
        }
        markers.computeBoundingSphere();
        caps.computeBoundingSphere();
        group.add(markers, caps);
      }
    }

    // 5. Dense Crossed Roadside Tall Grass Tufts (signature Slow Roads lush verges!)
    const showGrass = biome.id !== 'desert' && biome.id !== 'snow';
    if (showGrass) {
      const grassCount = Math.floor(210 * q.propScale);
      const grassMats: THREE.Matrix4[] = [];
      const grassCols: THREE.Color[] = [];
      for (let i = 0; i < grassCount; i++) {
        const s = startS + rng() * CHUNK_LENGTH;
        const sample = this.world.sampleAt(s);
        const side = rng() > 0.5 ? 1 : -1;
        // Pack thickest tufts right along the asphalt edge & stone walls
        const edgeBand = rng() > 0.35 ? 0.35 + rng() * 3.1 : 3.2 + Math.pow(rng(), 1.2) * 8.5;
        const lat = side * (sample.width * 0.5 + edgeBand);
        const hrx = -Math.cos(sample.heading);
        const hrz = Math.sin(sample.heading);
        const wx = sample.x + hrx * lat;
        const wz = sample.z + hrz * lat;
        const wy = this.world.getBlendedHeight(sample, lat, wx, wz);
        if (biome.hasOcean && wy < biome.oceanLevel + 0.5) continue;

        const sc = 0.65 + rng() * 0.78;
        this._dummy.position.set(wx, wy - 0.08, wz);
        this._dummy.rotation.set(0, rng() * Math.PI, 0);
        this._dummy.scale.set(sc * (0.9 + rng() * 0.55), sc * (0.72 + rng() * 0.62), sc);
        this._dummy.updateMatrix();
        grassMats.push(this._dummy.matrix.clone());

        if (biome.id === 'green_hills' && this.season !== 'spring') {
          this._color.set('#b8b56f').offsetHSL((rng() - 0.5) * 0.03, 0, (rng() - 0.5) * 0.08);
        } else {
          this._color.set('#8ca64a').offsetHSL((rng() - 0.5) * 0.03, 0, (rng() - 0.5) * 0.08);
        }
        grassCols.push(this._color.clone());
      }
      if (grassMats.length > 0) {
        const tufts = new THREE.InstancedMesh(this.grassTuftGeo, this.grassTuftMat, grassMats.length);
        for (let i = 0; i < grassMats.length; i++) {
          tufts.setMatrixAt(i, grassMats[i]);
          tufts.setColorAt(i, grassCols[i]);
        }
        tufts.computeBoundingSphere();
        group.add(tufts);
      }
    }

    // 6. Wildflowers (lush daffodils, purple heather & white blossoms packed tight along spring verges!)
    const flowerCount = Math.floor(
      biome.flowerDensity * (this.season === 'spring' ? 115 : this.season === 'summer' ? 28 : 10) * q.propScale
    );
    if (flowerCount > 0) {
      const buckets: THREE.Matrix4[][] = [[], [], []];
      for (let i = 0; i < flowerCount; i++) {
        const s = startS + rng() * CHUNK_LENGTH;
        const sample = this.world.sampleAt(s);
        const side = rng() > 0.5 ? 1 : -1;
        const vergeSpread = this.season === 'spring' ? 0.95 + rng() * 6.2 : 1.3 + rng() * 6.8;
        const lat = side * (sample.width * 0.5 + vergeSpread);
        const hrx = -Math.cos(sample.heading);
        const hrz = Math.sin(sample.heading);
        const wx = sample.x + hrx * lat;
        const wz = sample.z + hrz * lat;
        const wy = this.world.getBlendedHeight(sample, lat, wx, wz);
        if (biome.hasOcean && wy < biome.oceanLevel + 0.8) continue;

        const sc = (this.season === 'spring' ? 0.78 : 0.65) + rng() * 0.58;
        this._dummy.position.set(wx, wy - 0.05, wz);
        this._dummy.rotation.set(0, rng() * Math.PI, 0);
        this._dummy.scale.set(sc, sc * (0.85 + rng() * 0.42), sc);
        this._dummy.updateMatrix();
        buckets[i % 3].push(this._dummy.matrix.clone());
      }
      const mats = [this.flowerYellowMat, this.flowerPurpleMat, this.flowerWhiteMat];
      for (let b = 0; b < 3; b++) {
        if (buckets[b].length > 0) {
          const inst = new THREE.InstancedMesh(this.flowerTuftGeo, mats[b], buckets[b].length);
          for (let i = 0; i < buckets[b].length; i++) {
            inst.setMatrixAt(i, buckets[b][i]);
          }
          inst.computeBoundingSphere();
          group.add(inst);
        }
      }
    }

    // 7. Organic Branching Trees with Feathery Alpha-Cutout Foliage Cards
    const palette = getFoliagePalette(biome.treeStyle, this.season);
    const treeCount = Math.floor(biome.treeDensity * 44 * q.propScale);

    const birchMats: THREE.Matrix4[] = [];
    const birchCols: THREE.Color[] = [];
    const oakMats: THREE.Matrix4[] = [];
    const oakCols: THREE.Color[] = [];
    const pineMats: THREE.Matrix4[] = [];
    const pineCols: THREE.Color[] = [];

    for (let i = 0; i < treeCount; i++) {
      const s = startS + rng() * CHUNK_LENGTH;
      const sample = this.world.sampleAt(s);
      const side = biome.hasOcean && rng() > 0.22 ? -1 : rng() > 0.5 ? 1 : -1;
      // Cluster trees into natural groves & hedgerow belts rather than uniform spam
      const groveBias = rng() > 0.58 ? 6.2 + rng() * 14 : 26 + Math.pow(rng(), 1.15) * 185;
      const lat = side * (sample.width * 0.5 + groveBias);
      const hrx = -Math.cos(sample.heading);
      const hrz = Math.sin(sample.heading);
      const wx = sample.x + hrx * lat;
      const wz = sample.z + hrz * lat;
      const wy = this.world.getBlendedHeight(sample, lat, wx, wz);
      if (biome.hasOcean && wy < biome.oceanLevel + 0.8) continue;

      const scale = 0.78 + rng() * 0.92;
      const sx = scale * (0.88 + rng() * 0.25);
      const lean = (rng() - 0.5) * 0.08;
      this._dummy.position.set(wx, wy - 0.22, wz);
      this._dummy.rotation.set(lean, rng() * Math.PI * 2, lean * 0.7);
      this._dummy.scale.set(sx, scale * (0.9 + rng() * 0.34), sx);
      this._dummy.updateMatrix();
      this._color.set(palette[Math.floor(rng() * palette.length)]);
      this._color.offsetHSL((rng() - 0.5) * 0.025, 0, (rng() - 0.5) * 0.06);

      if (
        biome.treeStyle === 'pine' ||
        biome.treeStyle === 'forest' ||
        biome.treeStyle === 'snow_pine'
      ) {
        pineMats.push(this._dummy.matrix.clone());
        pineCols.push(this._color.clone());
        chunkObstacles.circles.push({ kind: 'tree', x: wx, z: wz, radius: 0.34 * sx });
      } else if (biome.treeStyle === 'mixed') {
        const roll = rng();
        if (this.season === 'spring' && roll < 0.08) {
          // Pale spring blossom tree accent matching image_7c7493d9.png
          this._color.set('#f2dce2');
          oakMats.push(this._dummy.matrix.clone());
          oakCols.push(this._color.clone());
          chunkObstacles.circles.push({ kind: 'tree', x: wx, z: wz, radius: 0.34 * sx });
        } else if (roll < 0.4) {
          birchMats.push(this._dummy.matrix.clone());
          birchCols.push(this._color.clone());
          chunkObstacles.circles.push({ kind: 'tree', x: wx, z: wz, radius: 0.25 * sx });
        } else if (roll < 0.8) {
          oakMats.push(this._dummy.matrix.clone());
          oakCols.push(this._color.clone());
          chunkObstacles.circles.push({ kind: 'tree', x: wx, z: wz, radius: 0.34 * sx });
        } else {
          pineMats.push(this._dummy.matrix.clone());
          pineCols.push(this._color.clone());
          chunkObstacles.circles.push({ kind: 'tree', x: wx, z: wz, radius: 0.34 * sx });
        }
      } else {
        oakMats.push(this._dummy.matrix.clone());
        oakCols.push(this._color.clone());
        chunkObstacles.circles.push({ kind: 'tree', x: wx, z: wz, radius: 0.34 * sx });
      }
    }

    if (birchMats.length > 0) {
      const trunks = new THREE.InstancedMesh(this.birchTrunkGeo, this.birchTrunkMat, birchMats.length);
      const crowns = new THREE.InstancedMesh(this.birchCrownGeo, this.broadleafMat, birchMats.length);
      crowns.castShadow = !this.isSoftwareGl;
      for (let i = 0; i < birchMats.length; i++) {
        trunks.setMatrixAt(i, birchMats[i]);
        crowns.setMatrixAt(i, birchMats[i]);
        crowns.setColorAt(i, birchCols[i]);
      }
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      group.add(trunks, crowns);
    }

    if (oakMats.length > 0) {
      const trunks = new THREE.InstancedMesh(this.oakTrunkGeo, this.oakTrunkMat, oakMats.length);
      const crowns = new THREE.InstancedMesh(this.oakCrownGeo, this.broadleafMat, oakMats.length);
      crowns.castShadow = !this.isSoftwareGl;
      for (let i = 0; i < oakMats.length; i++) {
        trunks.setMatrixAt(i, oakMats[i]);
        crowns.setMatrixAt(i, oakMats[i]);
        crowns.setColorAt(i, oakCols[i]);
      }
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      group.add(trunks, crowns);
    }

    if (pineMats.length > 0) {
      const trunks = new THREE.InstancedMesh(this.oakTrunkGeo, this.oakTrunkMat, pineMats.length);
      const crowns = new THREE.InstancedMesh(this.pineCrownGeo, this.pineLeafMat, pineMats.length);
      crowns.castShadow = !this.isSoftwareGl;
      for (let i = 0; i < pineMats.length; i++) {
        trunks.setMatrixAt(i, pineMats[i]);
        crowns.setMatrixAt(i, pineMats[i]);
        crowns.setColorAt(i, pineCols[i]);
      }
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      group.add(trunks, crowns);
    }

    // 8. Rocks / Boulders
    const rockCount = Math.floor(biome.rockDensity * 16 * q.propScale);
    const rockMats: THREE.Matrix4[] = [];
    for (let i = 0; i < rockCount; i++) {
      const s = startS + rng() * CHUNK_LENGTH;
      const sample = this.world.sampleAt(s);
      const side = rng() > 0.5 ? 1 : -1;
      const lat = side * (sample.width * 0.5 + 5.8 + rng() * 115);
      const hrx = -Math.cos(sample.heading);
      const hrz = Math.sin(sample.heading);
      const wx = sample.x + hrx * lat;
      const wz = sample.z + hrz * lat;
      const wy = this.world.getBlendedHeight(sample, lat, wx, wz);
      if (biome.hasOcean && wy < biome.oceanLevel - 1.2) continue;

      const sc = 0.5 + rng() * 2.1;
      const rxSc = sc * (0.8 + rng() * 0.6);
      const rzSc = sc * (0.8 + rng() * 0.5);
      this._dummy.position.set(wx, wy - 0.25 * sc, wz);
      this._dummy.rotation.set(rng() * 0.5, rng() * Math.PI * 2, rng() * 0.5);
      this._dummy.scale.set(rxSc, sc * (0.45 + rng() * 0.45), rzSc);
      this._dummy.updateMatrix();
      rockMats.push(this._dummy.matrix.clone());
      chunkObstacles.circles.push({
        kind: 'rock',
        x: wx,
        z: wz,
        radius: 0.85 * Math.max(rxSc, rzSc),
      });
    }
    if (rockMats.length > 0) {
      const rocks = new THREE.InstancedMesh(this.rockGeo, this.rockMat, rockMats.length);
      for (let i = 0; i < rockMats.length; i++) {
        rocks.setMatrixAt(i, rockMats[i]);
      }
      rocks.computeBoundingSphere();
      group.add(rocks);
    }

    // Register all physical colliders generated for this chunk
    this.obstacleRegistry.setChunk(chunkIndex, chunkObstacles);

    return {
      index: chunkIndex,
      group,
      dispose: () => {
        disposables.forEach((d) => d.dispose());
      },
    };
  }

  clearAllChunks(): void {
    for (const chunk of this.chunks.values()) {
      this.root.remove(chunk.group);
      chunk.dispose();
    }
    this.chunks.clear();
    this.obstacleRegistry.clear();
  }

  dispose(): void {
    this.clearAllChunks();
    this.scene.remove(this.root);
    this.roadMat.dispose();
    this.shoulderMat.dispose();
    this.terrainMat.dispose();
    this.birchTrunkMat.dispose();
    this.oakTrunkMat.dispose();
    this.broadleafMat.dispose();
    this.pineLeafMat.dispose();
    this.stoneWallMat.dispose();
    this.rockMat.dispose();
    this.postMat.dispose();
    this.railMat.dispose();
    this.markerPostMat.dispose();
    this.markerRedMat.dispose();
    this.grassTuftMat.dispose();
    this.flowerYellowMat.dispose();
    this.flowerPurpleMat.dispose();
    this.flowerWhiteMat.dispose();

    this.birchTrunkGeo.dispose();
    this.oakTrunkGeo.dispose();
    this.birchCrownGeo.dispose();
    this.oakCrownGeo.dispose();
    this.pineCrownGeo.dispose();
    this.grassTuftGeo.dispose();
    this.flowerTuftGeo.dispose();
    this.rockGeo.dispose();
    this.postGeo.dispose();
    this.pillarGeo.dispose();
    this.markerGeo.dispose();
    this.markerCapGeo.dispose();
    this.woodFenceMat.dispose();
    this.chevronLeftMat.dispose();
    this.chevronRightMat.dispose();
    this.woodPostGeo.dispose();
    this.chevronPostGeo.dispose();
    this.chevronSignGeo.dispose();
  }
}
