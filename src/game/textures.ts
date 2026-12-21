/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';

export interface ProceduralTexturePack {
  roadMap: THREE.CanvasTexture;
  roadBump: THREE.CanvasTexture;
  roadRoughness: THREE.CanvasTexture;
  shoulderMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  stoneWallMap: THREE.CanvasTexture;
  stoneWallBump: THREE.CanvasTexture;
  birchBarkMap: THREE.CanvasTexture;
  oakBarkMap: THREE.CanvasTexture;
  leafCardBroadleaf: THREE.CanvasTexture;
  leafCardPine: THREE.CanvasTexture;
  grassTuftCard: THREE.CanvasTexture;
  wildflowerCardYellow: THREE.CanvasTexture;
  wildflowerCardPurple: THREE.CanvasTexture;
  wildflowerCardWhite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  woodFenceMap: THREE.CanvasTexture;
  chevronLeftMap: THREE.CanvasTexture;
  chevronRightMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

// Deterministic fast PRNG so procedural foliage & textures stay crisp and consistent
function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildWildflowerCard(
  seed: number,
  petalPalette: string[],
  centerColor: string,
  stemColor: string,
  style: 'daffodil' | 'heather' | 'daisy'
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const rand = seededRand(seed);
  ctx.clearRect(0, 0, 256, 256);

  // Subtle green foliage base blades
  for (let i = 0; i < 42; i++) {
    const bx = 28 + rand() * 200;
    const h = 48 + rand() * 120;
    const lean = (rand() - 0.5) * 44;
    ctx.strokeStyle = rand() > 0.45 ? stemColor : '#5e7330';
    ctx.lineWidth = 2.5 + rand() * 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, 256);
    ctx.quadraticCurveTo(bx + lean * 0.4, 256 - h * 0.55, bx + lean, 256 - h);
    ctx.stroke();
  }

  if (style === 'heather') {
    // Tall feathery spikes of lavender/pink heather blossoms
    const spikes = 16;
    for (let s = 0; s < spikes; s++) {
      const bx = 36 + rand() * 184;
      const topY = 24 + rand() * 96;
      const lean = (rand() - 0.5) * 38;
      ctx.strokeStyle = '#4e5d2c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(bx, 256);
      ctx.quadraticCurveTo(bx + lean * 0.5, (256 + topY) * 0.5, bx + lean, topY);
      ctx.stroke();

      for (let k = 0; k < 22; k++) {
        const t = 0.35 + (k / 22) * 0.65;
        const px = bx + lean * t + (rand() - 0.5) * 14 * (1 - t * 0.35);
        const py = 256 + (topY - 256) * t + (rand() - 0.5) * 8;
        ctx.fillStyle = petalPalette[Math.floor(rand() * petalPalette.length)];
        ctx.beginPath();
        ctx.ellipse(px, py, 3.6 + rand() * 3, 2.5 + rand() * 2.5, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (style === 'daffodil') {
    // Distinct sunny yellow trumpet daffodils
    for (let f = 0; f < 13; f++) {
      const fx = 34 + rand() * 188;
      const fy = 46 + rand() * 124;
      const r = 9 + rand() * 7;
      ctx.strokeStyle = stemColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(fx + (rand() - 0.5) * 20, 256);
      ctx.quadraticCurveTo(fx + (rand() - 0.5) * 16, (256 + fy) * 0.5, fx, fy);
      ctx.stroke();

      const petals = 6;
      for (let p = 0; p < petals; p++) {
        const a = (p / petals) * Math.PI * 2 + rand() * 0.2;
        ctx.fillStyle = petalPalette[Math.floor(rand() * petalPalette.length)];
        ctx.beginPath();
        ctx.ellipse(
          fx + Math.cos(a) * r * 0.8,
          fy + Math.sin(a) * r * 0.72,
          r * 0.62,
          r * 0.38,
          a,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.fillStyle = centerColor;
      ctx.beginPath();
      ctx.arc(fx, fy, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Airy sprays of delicate white roadside blossoms / daisies
    for (let f = 0; f < 34; f++) {
      const fx = 24 + rand() * 208;
      const fy = 36 + rand() * 150;
      const r = 4.5 + rand() * 4.5;
      ctx.strokeStyle = stemColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(fx + (rand() - 0.5) * 16, 256);
      ctx.lineTo(fx, fy);
      ctx.stroke();

      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2 + rand() * 0.3;
        ctx.fillStyle = petalPalette[Math.floor(rand() * petalPalette.length)];
        ctx.beginPath();
        ctx.ellipse(
          fx + Math.cos(a) * r * 0.75,
          fy + Math.sin(a) * r * 0.75,
          r * 0.58,
          r * 0.38,
          a,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.fillStyle = centerColor;
      ctx.beginPath();
      ctx.arc(fx, fy, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const randRoad = seededRand(101);

  // 1. Road Albedo + White Markings (512x512, rich dark charcoal speckled asphalt matching reference images)
  const [rc, rctx] = makeCanvas(512, 512);
  rctx.fillStyle = '#383735';
  rctx.fillRect(0, 0, 512, 512);

  // Subtle dual wheel-track darkening & sheen wear
  const drawTrack = (cx: number) => {
    const g = rctx.createLinearGradient(cx - 58, 0, cx + 58, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(16,15,14,0.34)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    rctx.fillStyle = g;
    rctx.fillRect(cx - 58, 0, 116, 512);
  };
  drawTrack(145);
  drawTrack(367);

  // Slightly weathered earth/moss outer blend edge
  const edgeL = rctx.createLinearGradient(0, 0, 26, 0);
  edgeL.addColorStop(0, 'rgba(68,66,52,0.72)');
  edgeL.addColorStop(1, 'rgba(68,66,52,0)');
  rctx.fillStyle = edgeL;
  rctx.fillRect(0, 0, 26, 512);

  const edgeR = rctx.createLinearGradient(486, 0, 512, 0);
  edgeR.addColorStop(0, 'rgba(68,66,52,0)');
  edgeR.addColorStop(1, 'rgba(68,66,52,0.72)');
  rctx.fillStyle = edgeR;
  rctx.fillRect(486, 0, 26, 512);

  // Rich coarse mineral aggregate stone grain (high realism at chase-cam close distance)
  for (let i = 0; i < 42000; i++) {
    const x = randRoad() * 512;
    const y = randRoad() * 512;
    const v = 30 + Math.floor(randRoad() * 72);
    const warm = Math.floor(randRoad() * 5) - 2;
    rctx.fillStyle = `rgba(${v + warm},${v},${v - warm},0.58)`;
    const sz = randRoad() > 0.68 ? 2 : 1;
    rctx.fillRect(x, y, sz, sz);
  }
  // Fine light quartz/granite flecks across the dark tarmac
  for (let i = 0; i < 8000; i++) {
    const x = randRoad() * 512;
    const y = randRoad() * 512;
    const v = 122 + Math.floor(randRoad() * 54);
    rctx.fillStyle = `rgba(${v},${v - 2},${v - 5},0.36)`;
    rctx.fillRect(x, y, 1, 1);
  }

  // Subtle dark tar center seam
  rctx.fillStyle = 'rgba(20,19,18,0.34)';
  rctx.fillRect(252, 0, 8, 512);

  // Continuous solid crisp-weathered WHITE outer edge lines
  rctx.fillStyle = 'rgba(228,227,222,0.92)';
  rctx.fillRect(24, 0, 12, 512);
  rctx.fillRect(476, 0, 12, 512);

  // Paired center marking (solid white left line + dashed white right line matching image_8ea67e4a.png!)
  rctx.fillStyle = 'rgba(226,225,220,0.88)';
  rctx.fillRect(240, 0, 9, 512);
  rctx.fillStyle = 'rgba(232,231,226,0.92)';
  rctx.fillRect(262, 26, 9, 146);
  rctx.fillRect(262, 282, 9, 146);

  // Subtle asphalt grit speckling over painted markings so lines feel naturally weathered
  for (let i = 0; i < 1400; i++) {
    const pick = i % 4;
    const band =
      pick === 0
        ? 24 + randRoad() * 12
        : pick === 1
        ? 476 + randRoad() * 12
        : pick === 2
        ? 240 + randRoad() * 9
        : 262 + randRoad() * 9;
    rctx.fillStyle = 'rgba(56,55,53,0.4)';
    rctx.fillRect(band, randRoad() * 512, 2, 2);
  }

  const roadMap = new THREE.CanvasTexture(rc);
  roadMap.wrapS = THREE.ClampToEdgeWrapping;
  roadMap.wrapT = THREE.RepeatWrapping;
  roadMap.colorSpace = THREE.SRGBColorSpace;
  roadMap.anisotropy = Math.min(8, maxAnisotropy);

  // 2. Road Bump
  const randBump = seededRand(202);
  const [rbc, rbctx] = makeCanvas(256, 256);
  rbctx.fillStyle = '#808080';
  rbctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 20000; i++) {
    const v = 64 + Math.floor(randBump() * 130);
    rbctx.fillStyle = `rgb(${v},${v},${v})`;
    rbctx.fillRect(randBump() * 256, randBump() * 256, 2, 2);
  }
  const roadBump = new THREE.CanvasTexture(rbc);
  roadBump.wrapS = THREE.RepeatWrapping;
  roadBump.wrapT = THREE.RepeatWrapping;
  roadBump.anisotropy = Math.min(8, maxAnisotropy);

  // 3. Road Roughness
  const randRough = seededRand(303);
  const [rrc, rrctx] = makeCanvas(256, 256);
  rrctx.fillStyle = '#d8d8d8';
  rrctx.fillRect(0, 0, 256, 256);
  rrctx.fillStyle = '#a4a4a4';
  rrctx.fillRect(54, 0, 42, 256);
  rrctx.fillRect(160, 0, 42, 256);
  for (let i = 0; i < 6500; i++) {
    const v = 148 + Math.floor(randRough() * 82);
    rrctx.fillStyle = `rgba(${v},${v},${v},0.48)`;
    rrctx.fillRect(randRough() * 256, randRough() * 256, 2, 2);
  }
  const roadRoughness = new THREE.CanvasTexture(rrc);
  roadRoughness.wrapS = THREE.ClampToEdgeWrapping;
  roadRoughness.wrapT = THREE.RepeatWrapping;
  roadRoughness.anisotropy = Math.min(8, maxAnisotropy);

  // 4. Roadside Gravel / Grass Edge Shoulder
  const randSh = seededRand(404);
  const [sc, sctx] = makeCanvas(256, 256);
  sctx.fillStyle = '#736d4f';
  sctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 14000; i++) {
    const g = 75 + Math.floor(randSh() * 90);
    const r = Math.floor(g * 1.04);
    const b = Math.floor(g * 0.65);
    sctx.fillStyle = `rgba(${r},${g},${b},0.55)`;
    sctx.fillRect(randSh() * 256, randSh() * 256, 2, 2);
  }
  const shoulderMap = new THREE.CanvasTexture(sc);
  shoulderMap.wrapS = THREE.RepeatWrapping;
  shoulderMap.wrapT = THREE.RepeatWrapping;
  shoulderMap.colorSpace = THREE.SRGBColorSpace;
  shoulderMap.anisotropy = Math.min(4, maxAnisotropy);

  // 5. Velvety Rolling Meadow Grass Albedo + Bump (neutralized brightness so vertexColors tint cleanly!)
  const randGr = seededRand(505);
  const [gc, gctx] = makeCanvas(512, 512);
  gctx.fillStyle = '#bcbda8';
  gctx.fillRect(0, 0, 512, 512);
  // Soft organic meadow mowing / wind patches
  for (let i = 0; i < 220; i++) {
    const px = randGr() * 512;
    const py = randGr() * 512;
    const rad = 24 + randGr() * 68;
    const shade = randGr() > 0.5 ? 'rgba(255,250,224,0.16)' : 'rgba(92,102,68,0.14)';
    gctx.fillStyle = shade;
    gctx.beginPath();
    gctx.ellipse(px, py, rad, rad * (0.45 + randGr() * 0.5), randGr() * Math.PI, 0, Math.PI * 2);
    gctx.fill();
  }
  // Fine turf blade texture so hillsides look velvety rather than plastic
  for (let i = 0; i < 18000; i++) {
    const x = randGr() * 512;
    const y = randGr() * 512;
    const v = 175 + Math.floor(randGr() * 72);
    gctx.strokeStyle = `rgba(${v},${v + 4},${v - 14},0.34)`;
    gctx.lineWidth = 1;
    gctx.beginPath();
    gctx.moveTo(x, y);
    gctx.lineTo(x + (randGr() - 0.5) * 4, y - 4 - randGr() * 6);
    gctx.stroke();
  }
  const grassMap = new THREE.CanvasTexture(gc);
  grassMap.wrapS = THREE.RepeatWrapping;
  grassMap.wrapT = THREE.RepeatWrapping;
  grassMap.colorSpace = THREE.SRGBColorSpace;
  grassMap.anisotropy = Math.min(8, maxAnisotropy);

  const [gbc, gbctx] = makeCanvas(256, 256);
  gbctx.fillStyle = '#808080';
  gbctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 14000; i++) {
    const v = 72 + Math.floor(randGr() * 124);
    gbctx.fillStyle = `rgba(${v},${v},${v},0.46)`;
    gbctx.fillRect(randGr() * 256, randGr() * 256, 2, 3);
  }
  const grassBump = new THREE.CanvasTexture(gbc);
  grassBump.wrapS = THREE.RepeatWrapping;
  grassBump.wrapT = THREE.RepeatWrapping;
  grassBump.anisotropy = Math.min(4, maxAnisotropy);

  // 6. Dry-Stone Countryside Wall Texture & Bump (stacked weathered limestone/slate blocks)
  const randSt = seededRand(606);
  const [wc, wctx] = makeCanvas(512, 256);
  const [wbc, wbctx] = makeCanvas(512, 256);
  wctx.fillStyle = '#2c2924'; // Deep shadow mortar gaps
  wctx.fillRect(0, 0, 512, 256);
  wbctx.fillStyle = '#202020';
  wbctx.fillRect(0, 0, 512, 256);

  const rows = 7;
  const rowH = 256 / rows;
  for (let r = 0; r < rows; r++) {
    let x = -randSt() * 24;
    while (x < 520) {
      const stoneW = 30 + randSt() * 58;
      const stoneH = rowH - 3 - randSt() * 4;
      const sy = r * rowH + (rowH - stoneH) * 0.5;
      const baseLum = 78 + Math.floor(randSt() * 64);
      const warmShift = Math.floor(randSt() * 18) - 4;
      wctx.fillStyle = `rgb(${baseLum + warmShift},${baseLum + Math.floor(warmShift * 0.55)},${baseLum - 6})`;
      wctx.beginPath();
      wctx.roundRect(x + 2, sy, stoneW - 4, stoneH, 4);
      wctx.fill();

      // Top sunlight highlight edge
      wctx.fillStyle = `rgba(226,214,185,0.22)`;
      wctx.fillRect(x + 5, sy + 2, stoneW - 10, 3);

      // Subtle lichen / moss patch
      if (randSt() > 0.68) {
        wctx.fillStyle = 'rgba(84,96,52,0.34)';
        wctx.beginPath();
        wctx.ellipse(x + stoneW * 0.5, sy + stoneH * 0.4, stoneW * 0.28, stoneH * 0.25, 0, 0, Math.PI * 2);
        wctx.fill();
      }

      // Matching bump block
      const bVal = 155 + Math.floor(randSt() * 75);
      wbctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      wbctx.beginPath();
      wbctx.roundRect(x + 2, sy, stoneW - 4, stoneH, 4);
      wbctx.fill();

      x += stoneW;
    }
  }
  const stoneWallMap = new THREE.CanvasTexture(wc);
  stoneWallMap.wrapS = THREE.RepeatWrapping;
  stoneWallMap.wrapT = THREE.ClampToEdgeWrapping;
  stoneWallMap.colorSpace = THREE.SRGBColorSpace;
  stoneWallMap.anisotropy = Math.min(8, maxAnisotropy);

  const stoneWallBump = new THREE.CanvasTexture(wbc);
  stoneWallBump.wrapS = THREE.RepeatWrapping;
  stoneWallBump.wrapT = THREE.ClampToEdgeWrapping;

  // 7. Pale Silver Birch Bark (iconic tall tree in golden-hour reference image!)
  const randBi = seededRand(707);
  const [bic, bictx] = makeCanvas(256, 512);
  bictx.fillStyle = '#c8c6bd';
  bictx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 650; i++) {
    const v = 165 + Math.floor(randBi() * 60);
    bictx.fillStyle = `rgba(${v},${v - 2},${v - 7},0.45)`;
    bictx.fillRect(randBi() * 256, randBi() * 512, 4 + randBi() * 14, 2 + randBi() * 6);
  }
  // Characteristic dark horizontal lenticels & fissured base knots
  for (let i = 0; i < 240; i++) {
    const x = randBi() * 256;
    const y = randBi() * 512;
    const w = 10 + randBi() * 44;
    const h = 1.5 + randBi() * 4.5;
    bictx.fillStyle = randBi() > 0.25 ? 'rgba(42,38,34,0.78)' : 'rgba(68,64,58,0.6)';
    bictx.fillRect(x, y, w, h);
  }
  // Darker rough base bark
  const baseGrad = bictx.createLinearGradient(0, 390, 0, 512);
  baseGrad.addColorStop(0, 'rgba(40,36,30,0)');
  baseGrad.addColorStop(1, 'rgba(40,36,30,0.82)');
  bictx.fillStyle = baseGrad;
  bictx.fillRect(0, 390, 256, 122);
  const birchBarkMap = new THREE.CanvasTexture(bic);
  birchBarkMap.wrapS = THREE.RepeatWrapping;
  birchBarkMap.wrapT = THREE.ClampToEdgeWrapping;
  birchBarkMap.colorSpace = THREE.SRGBColorSpace;

  // 8. Oak / Deciduous Bark
  const randOak = seededRand(808);
  const [oc, octx] = makeCanvas(256, 512);
  octx.fillStyle = '#4a3d31';
  octx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 900; i++) {
    const x = randOak() * 256;
    const v = 38 + Math.floor(randOak() * 54);
    octx.fillStyle = `rgba(${v + 12},${v + 4},${v - 4},0.55)`;
    octx.fillRect(x, randOak() * 512, 3 + randOak() * 5, 18 + randOak() * 46);
  }
  const oakBarkMap = new THREE.CanvasTexture(oc);
  oakBarkMap.wrapS = THREE.RepeatWrapping;
  oakBarkMap.wrapT = THREE.RepeatWrapping;
  oakBarkMap.colorSpace = THREE.SRGBColorSpace;

  // 9. Alpha-cutout Feathery Broadleaf Foliage Cluster Card (zero lollipop spheres!)
  const randLeaf = seededRand(909);
  const [lc, lctx] = makeCanvas(256, 256);
  lctx.clearRect(0, 0, 256, 256);
  // Subtle dark twig skeleton
  lctx.strokeStyle = '#3b3228';
  lctx.lineWidth = 3;
  for (let b = 0; b < 7; b++) {
    const a = -Math.PI * 0.8 + (b / 6) * Math.PI * 0.6;
    lctx.beginPath();
    lctx.moveTo(128, 224);
    lctx.quadraticCurveTo(128 + Math.sin(a) * 58, 148, 128 + Math.sin(a) * 96, 86 + Math.abs(Math.sin(a)) * 38);
    lctx.stroke();
  }
  // Hundreds of layered individual painted leaves with natural gaps for sky peeking through
  for (let i = 0; i < 290; i++) {
    const r = Math.pow(randLeaf(), 0.68) * 102;
    const th = randLeaf() * Math.PI * 2;
    const lx = 128 + Math.cos(th) * r * 1.05;
    const ly = 122 + Math.sin(th) * r * 0.92;
    const lw = 8 + randLeaf() * 11;
    const lh = 4.5 + randLeaf() * 6.5;
    const ang = randLeaf() * Math.PI;
    // Value gradient: darker core leaves, sun-kissed bright outer tips (neutral greyscale-green so instanceColor tints cleanly!)
    const lum = 115 + Math.floor((r / 102) * 85 + (1 - ly / 256) * 45 + (randLeaf() - 0.5) * 35);
    const rv = Math.min(255, Math.max(40, Math.floor(lum * 0.92)));
    const gv = Math.min(255, Math.max(60, Math.floor(lum * 1.06)));
    const bv = Math.min(255, Math.max(30, Math.floor(lum * 0.72)));
    lctx.fillStyle = `rgba(${rv},${gv},${bv},0.98)`;
    lctx.beginPath();
    lctx.ellipse(lx, ly, lw, lh, ang, 0, Math.PI * 2);
    lctx.fill();
  }
  const leafCardBroadleaf = new THREE.CanvasTexture(lc);
  leafCardBroadleaf.colorSpace = THREE.SRGBColorSpace;
  leafCardBroadleaf.anisotropy = Math.min(4, maxAnisotropy);

  // 10. Alpha-cutout Feathery Evergreen Pine / Conifer Bough Card
  const randPine = seededRand(1010);
  const [pc, pctx] = makeCanvas(256, 256);
  pctx.clearRect(0, 0, 256, 256);
  for (let row = 0; row < 9; row++) {
    const t = row / 8;
    const y = 30 + t * 185;
    const halfSpan = 28 + t * 92;
    for (let s = -1; s <= 1; s += 2) {
      const steps = 26;
      for (let k = 0; k < steps; k++) {
        const frac = k / steps;
        const px = 128 + s * frac * halfSpan + (randPine() - 0.5) * 14;
        const py = y + frac * 18 + (randPine() - 0.5) * 14;
        const lum = 92 + Math.floor((1 - t * 0.3) * 65 + frac * 48 + (randPine() - 0.5) * 28);
        pctx.strokeStyle = `rgba(${Math.floor(lum * 0.78)},${Math.floor(lum * 1.04)},${Math.floor(lum * 0.7)},0.98)`;
        pctx.lineWidth = 2.6 + randPine() * 2.2;
        pctx.lineCap = 'round';
        pctx.beginPath();
        pctx.moveTo(px, py);
        pctx.lineTo(px + s * (8 + randPine() * 14), py + 6 + randPine() * 14);
        pctx.stroke();
      }
    }
  }
  const leafCardPine = new THREE.CanvasTexture(pc);
  leafCardPine.colorSpace = THREE.SRGBColorSpace;
  leafCardPine.anisotropy = Math.min(4, maxAnisotropy);

  // 11. Tall Golden-Green Meadow Grass Tuft Alpha-Cutout Card (dense curving blades)
  const randTuft = seededRand(1111);
  const [tc, tctx] = makeCanvas(256, 256);
  tctx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 82; i++) {
    const bx = 18 + randTuft() * 220;
    const bh = 82 + randTuft() * 158;
    const bend = (randTuft() - 0.5) * 68;
    const w = 3.2 + randTuft() * 4.2;
    const grad = tctx.createLinearGradient(bx, 256, bx + bend, 256 - bh);
    const tipBoost = Math.floor(randTuft() * 34);
    grad.addColorStop(0, '#5a6830');
    grad.addColorStop(0.55, `rgb(${132 + tipBoost},${142 + tipBoost},${68})`);
    grad.addColorStop(1, `rgb(${178 + tipBoost},${176 + tipBoost},${96})`);
    tctx.fillStyle = grad;
    tctx.beginPath();
    tctx.moveTo(bx - w * 0.5, 256);
    tctx.quadraticCurveTo(bx + bend * 0.42 - w * 0.25, 256 - bh * 0.55, bx + bend, 256 - bh);
    tctx.quadraticCurveTo(bx + bend * 0.42 + w * 0.25, 256 - bh * 0.55, bx + w * 0.5, 256);
    tctx.closePath();
    tctx.fill();
  }
  const grassTuftCard = new THREE.CanvasTexture(tc);
  grassTuftCard.colorSpace = THREE.SRGBColorSpace;
  grassTuftCard.anisotropy = Math.min(4, maxAnisotropy);

  // 12. Wildflower Cards (daffodils, purple heather, white blossoms matching spring reference image!)
  const wildflowerCardYellow = buildWildflowerCard(
    1212,
    ['#f7d93a', '#f2c422', '#ffdf4d'],
    '#e08914',
    '#4d6928',
    'daffodil'
  );
  const wildflowerCardPurple = buildWildflowerCard(
    1313,
    ['#b882ad', '#9f659c', '#cc96be', '#8e5788'],
    '#e6d2df',
    '#526331',
    'heather'
  );
  const wildflowerCardWhite = buildWildflowerCard(
    1414,
    ['#f4f2eb', '#e8e5db', '#ffffff'],
    '#dfc55b',
    '#4c6629',
    'daisy'
  );

  // 13. Soft Grounded Car-Footprint Contact Shadow (dark core under chassis & tires + feathered edge)
  const [cc, cctx] = makeCanvas(256, 256);
  cctx.clearRect(0, 0, 256, 256);
  const drawSoftRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    blur: number,
    color: string
  ) => {
    cctx.save();
    cctx.filter = `blur(${blur}px)`;
    cctx.fillStyle = color;
    cctx.beginPath();
    cctx.roundRect(x, y, w, h, r);
    cctx.fill();
    cctx.restore();
  };
  // Wide soft ambient penumbra
  drawSoftRect(28, 18, 200, 220, 44, 18, 'rgba(6,7,8,0.62)');
  // Tight grounded underbody core shadow
  drawSoftRect(46, 28, 164, 200, 32, 10, 'rgba(4,5,6,0.88)');
  // Extra tire contact pads at the 4 corners for rock-solid grounding
  drawSoftRect(42, 42, 34, 48, 12, 6, 'rgba(3,4,5,0.85)');
  drawSoftRect(180, 42, 34, 48, 12, 6, 'rgba(3,4,5,0.85)');
  drawSoftRect(42, 166, 34, 48, 12, 6, 'rgba(3,4,5,0.88)');
  drawSoftRect(180, 166, 34, 48, 12, 6, 'rgba(3,4,5,0.88)');
  const contactShadow = new THREE.CanvasTexture(cc);
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  // 14. Weathered Dark-Timber Country Fence Texture (matches Slow Roads PC wooden post-and-rail fences!)
  const [fc, fctx] = makeCanvas(512, 128);
  const randF = seededRand(8811);
  fctx.fillStyle = '#4e3c29';
  fctx.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 1600; i++) {
    const y = Math.floor(randF() * 128);
    const x = Math.floor(randF() * 512);
    const len = 18 + randF() * 88;
    const tone = randF();
    fctx.fillStyle =
      tone > 0.65
        ? 'rgba(116,92,62,0.28)'
        : tone > 0.3
        ? 'rgba(54,40,26,0.34)'
        : 'rgba(148,128,96,0.16)';
    fctx.fillRect(x, y, len, 1 + Math.floor(randF() * 2));
  }
  // Subtle wood plank knots & weather staining near bottom edge
  for (let k = 0; k < 8; k++) {
    fctx.fillStyle = 'rgba(34,25,16,0.36)';
    fctx.beginPath();
    fctx.ellipse(randF() * 512, randF() * 128, 8 + randF() * 12, 3 + randF() * 4, 0, 0, Math.PI * 2);
    fctx.fill();
  }
  const woodFenceMap = new THREE.CanvasTexture(fc);
  woodFenceMap.wrapS = THREE.RepeatWrapping;
  woodFenceMap.wrapT = THREE.RepeatWrapping;
  woodFenceMap.repeat.set(3, 1);
  woodFenceMap.colorSpace = THREE.SRGBColorSpace;

  // 15. Yellow & Black Chevron Curve Warning Sign (< / >) matching Slow Roads PC sunset shot
  const buildChevronTex = (pointLeft: boolean): THREE.CanvasTexture => {
    const [sc, sctx] = makeCanvas(256, 256);
    sctx.fillStyle = '#f2c81b';
    sctx.fillRect(0, 0, 256, 256);
    // Subtle dark border trim
    sctx.strokeStyle = '#181816';
    sctx.lineWidth = 10;
    sctx.strokeRect(5, 5, 246, 246);
    // Bold crisp black chevron arrow
    sctx.fillStyle = '#141412';
    sctx.beginPath();
    if (pointLeft) {
      sctx.moveTo(188, 22);
      sctx.lineTo(106, 22);
      sctx.lineTo(28, 128);
      sctx.lineTo(106, 234);
      sctx.lineTo(188, 234);
      sctx.lineTo(110, 128);
    } else {
      sctx.moveTo(68, 22);
      sctx.lineTo(150, 22);
      sctx.lineTo(228, 128);
      sctx.lineTo(150, 234);
      sctx.lineTo(68, 234);
      sctx.lineTo(146, 128);
    }
    sctx.closePath();
    sctx.fill();
    const tex = new THREE.CanvasTexture(sc);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  const chevronLeftMap = buildChevronTex(true);
  const chevronRightMap = buildChevronTex(false);

  return {
    roadMap,
    roadBump,
    roadRoughness,
    shoulderMap,
    grassMap,
    grassBump,
    stoneWallMap,
    stoneWallBump,
    birchBarkMap,
    oakBarkMap,
    leafCardBroadleaf,
    leafCardPine,
    grassTuftCard,
    wildflowerCardYellow,
    wildflowerCardPurple,
    wildflowerCardWhite,
    contactShadow,
    woodFenceMap,
    chevronLeftMap,
    chevronRightMap,
    dispose: () => {
      roadMap.dispose();
      roadBump.dispose();
      roadRoughness.dispose();
      shoulderMap.dispose();
      grassMap.dispose();
      grassBump.dispose();
      stoneWallMap.dispose();
      stoneWallBump.dispose();
      birchBarkMap.dispose();
      oakBarkMap.dispose();
      leafCardBroadleaf.dispose();
      leafCardPine.dispose();
      grassTuftCard.dispose();
      wildflowerCardYellow.dispose();
      wildflowerCardPurple.dispose();
      wildflowerCardWhite.dispose();
      contactShadow.dispose();
      woodFenceMap.dispose();
      chevronLeftMap.dispose();
      chevronRightMap.dispose();
    },
  };
}
