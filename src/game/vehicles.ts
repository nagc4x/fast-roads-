/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import {
  type VehicleCustomization,
  type VehicleId,
  VEHICLE_SPECS,
  type WheelStyleId,
} from './types';

export interface WheelCornerRig {
  cornerIndex: 0 | 1 | 2 | 3; // 0=FL, 1=FR, 2=RL, 3=RR
  root: THREE.Group; // Vertical independent suspension travel
  steerPivot: THREE.Group; // Ackermann Y steering pivot
  camberPivot: THREE.Group; // Dynamic Z camber pivot (holds non-spinning brake caliper)
  spinPivot: THREE.Group; // Independent X rotation pivot (tire, rim, brake rotor)
  baseY: number;
}

export interface VehicleRig {
  root: THREE.Group; // Positioned at road contact (heading yaw)
  body: THREE.Group; // Pitched/rolled/heaved with sprung chassis suspension
  wheelCorners: WheelCornerRig[]; // True 4-corner articulated wheels (2 for motorcycle)
  frontWheels: THREE.Group[]; // Compatibility alias for steer pivots
  wheelMeshes: THREE.Object3D[]; // Compatibility alias for spin pivots
  steeringWheel: THREE.Object3D;
  headlightMeshes: THREE.Mesh[];
  brakeLightMeshes: THREE.Mesh[];
  headlightBeams: THREE.SpotLight[];
  headlightTargets: THREE.Object3D[];
  paintMaterial: THREE.MeshPhysicalMaterial;
  brakeLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  cockpitGroup: THREE.Group;
  cabinGlassMesh: THREE.Object3D | null;
  contactShadowMesh: THREE.Mesh;
  updateCluster: (speedKmh: number, rpmRatio: number, gearLabel: string) => void;
  dispose: () => void;
}

/**
 * Helper to create a curved-sidewall tire via LatheGeometry (rounded tread shoulders,
 * recessed rim lip bead seat) rotated so its axle aligns with local +X.
 */
function createRoundedTireGeometry(radius: number, width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const rimR = radius * 0.72;
  const shoulderR = radius * 0.965;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rimR, -hw * 0.88),
    new THREE.Vector2(rimR * 1.07, -hw * 0.97),
    new THREE.Vector2(rimR + (radius - rimR) * 0.55, -hw * 1.01),
    new THREE.Vector2(shoulderR, -hw * 0.93),
    new THREE.Vector2(radius, -hw * 0.74),
    new THREE.Vector2(radius, hw * 0.74),
    new THREE.Vector2(shoulderR, hw * 0.93),
    new THREE.Vector2(rimR + (radius - rimR) * 0.55, hw * 1.01),
    new THREE.Vector2(rimR * 1.07, hw * 0.97),
    new THREE.Vector2(rimR, hw * 0.88),
  ];
  const geo = new THREE.LatheGeometry(pts, 36);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the signature sculpted 5-Y-spoke (twin-petal) machined-silver & dark-gunmetal
 * alloy wheel matching the reference GT sports coupe, complete with perforated disc rotor.
 * Returns { spinGroup, caliperMount } so the caliper stays non-rotating while the wheel spins.
 */
function buildDetailedWheel(
  radius: number,
  width: number,
  wheelStyle: WheelStyleId,
  isLeftSide: boolean,
  tireMat: THREE.Material,
  rimSilverMat: THREE.Material,
  rimDarkMat: THREE.Material,
  rotorMat: THREE.Material,
  caliperMat: THREE.Material
): { spinGroup: THREE.Group; caliperMount: THREE.Group } {
  const spinGroup = new THREE.Group();
  const caliperMount = new THREE.Group();
  const sideSign = isLeftSide ? 1 : -1; // Outward face normal along local X (+X is LEFT, -X is RIGHT)

  // 1. Curved low-profile tire
  const tireGeo = createRoundedTireGeometry(radius, width);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spinGroup.add(tire);

  const rimRadius = radius * (wheelStyle === 'offroad' ? 0.57 : 0.735);
  const hw = width * 0.5;
  const faceX = sideSign * (hw * 0.88);

  // 2. Dark gunmetal recessed inner wheel barrel
  const barrelGeo = new THREE.CylinderGeometry(
    rimRadius * 0.97,
    rimRadius * 0.97,
    width * 0.86,
    30,
    1,
    true
  );
  barrelGeo.rotateZ(Math.PI / 2);
  const barrelMatDouble = (rimDarkMat as THREE.MeshStandardMaterial).clone();
  barrelMatDouble.side = THREE.DoubleSide;
  const barrel = new THREE.Mesh(barrelGeo, barrelMatDouble);
  spinGroup.add(barrel);

  // Dark backing disc deep inside the wheel well
  const backDiscGeo = new THREE.CircleGeometry(rimRadius * 0.96, 28);
  backDiscGeo.rotateY(sideSign * Math.PI * 0.5);
  const backDisc = new THREE.Mesh(backDiscGeo, rimDarkMat);
  backDisc.position.x = -sideSign * hw * 0.52;
  spinGroup.add(backDisc);

  // 3. Machined bright silver outer rim lip ring
  const lipGeo = new THREE.TorusGeometry(rimRadius * 0.965, radius * 0.036, 10, 36);
  lipGeo.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeo, rimSilverMat);
  lip.position.x = faceX;
  spinGroup.add(lip);

  // Secondary thin dark inner lip bevel
  const innerLipGeo = new THREE.TorusGeometry(rimRadius * 0.905, radius * 0.018, 8, 32);
  innerLipGeo.rotateY(Math.PI / 2);
  const innerLip = new THREE.Mesh(innerLipGeo, rimDarkMat);
  innerLip.position.x = faceX - sideSign * 0.014;
  spinGroup.add(innerLip);

  // 4. Spokes tailored by style — default 'sport' = iconic 5-Y-spoke machined-silver alloy matching reference!
  if (wheelStyle === 'sport') {
    const numSpokes = 5;
    for (let i = 0; i < numSpokes; i++) {
      const baseAngle = (i / numSpokes) * Math.PI * 2;
      const spokeGroup = new THREE.Group();
      spokeGroup.rotation.x = baseAngle;

      // Build ONE true sculpted Y-spoke profile: central stem splitting into wide curved twin arms
      const yShape = new THREE.Shape();
      const rHub = rimRadius * 0.17;
      const rSplit = rimRadius * 0.46;
      const rRim = rimRadius * 0.96;

      // Outer left contour (hub -> split -> left arm -> rim)
      yShape.moveTo(-rimRadius * 0.08, rHub);
      yShape.quadraticCurveTo(-rimRadius * 0.11, rSplit * 0.72, -rimRadius * 0.34, rRim);
      yShape.lineTo(-rimRadius * 0.21, rRim);
      // Inner V-window notch between the two twin arms of this Y-spoke
      yShape.quadraticCurveTo(-rimRadius * 0.055, rSplit * 1.15, 0, rSplit * 0.96);
      yShape.quadraticCurveTo(rimRadius * 0.055, rSplit * 1.15, rimRadius * 0.21, rRim);
      // Outer right contour back down to hub
      yShape.lineTo(rimRadius * 0.34, rRim);
      yShape.quadraticCurveTo(rimRadius * 0.11, rSplit * 0.72, rimRadius * 0.08, rHub);
      yShape.closePath();

      // Dark gunmetal recessed structural backing
      const backGeo = new THREE.ExtrudeGeometry(yShape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.006,
        bevelSegments: 2,
      });
      backGeo.rotateY(sideSign > 0 ? Math.PI / 2 : -Math.PI / 2);
      const backMesh = new THREE.Mesh(backGeo, rimDarkMat);
      backMesh.position.x = faceX - sideSign * 0.04;
      spokeGroup.add(backMesh);

      // Bright machined-silver diamond-cut front face
      const faceGeo = new THREE.ExtrudeGeometry(yShape, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.003,
        bevelSegments: 2,
      });
      faceGeo.rotateY(sideSign > 0 ? Math.PI / 2 : -Math.PI / 2);
      faceGeo.scale(1.0, 0.99, 0.86);
      const faceMesh = new THREE.Mesh(faceGeo, rimSilverMat);
      faceMesh.position.x = faceX - sideSign * 0.012;
      spokeGroup.add(faceMesh);

      spinGroup.add(spokeGroup);

      // Dark machined lug bolt tucked cleanly between Y-spoke bases
      const lugAngle = baseAngle + Math.PI / numSpokes;
      const lugGeo = new THREE.CylinderGeometry(radius * 0.024, radius * 0.024, 0.036, 10);
      lugGeo.rotateZ(Math.PI / 2);
      const lug = new THREE.Mesh(lugGeo, rimDarkMat);
      lug.position.set(
        faceX - sideSign * 0.026,
        Math.cos(lugAngle) * rimRadius * 0.21,
        Math.sin(lugAngle) * rimRadius * 0.21
      );
      spinGroup.add(lug);
    }
  } else {
    const spokeCount = wheelStyle === 'classic' ? 8 : wheelStyle === 'aero' ? 5 : 6;
    const spokeThick = wheelStyle === 'aero' ? 0.085 : wheelStyle === 'offroad' ? 0.058 : 0.038;
    const spokeGeo = new THREE.BoxGeometry(
      0.036,
      rimRadius * 1.82,
      spokeThick * radius * 2.3
    );
    for (let i = 0; i < spokeCount; i++) {
      const spoke = new THREE.Mesh(spokeGeo, i % 2 === 0 ? rimSilverMat : rimDarkMat);
      spoke.position.x = faceX - sideSign * 0.02;
      spoke.rotation.x = (i / spokeCount) * Math.PI;
      spinGroup.add(spoke);
    }
  }

  // 5. Machined center cap ring + dark emblem hub
  const hubRingGeo = new THREE.CylinderGeometry(rimRadius * 0.31, rimRadius * 0.34, 0.05, 22);
  hubRingGeo.rotateZ(Math.PI / 2);
  const hubRing = new THREE.Mesh(hubRingGeo, rimDarkMat);
  hubRing.position.x = faceX - sideSign * 0.026;
  spinGroup.add(hubRing);

  const capGeo = new THREE.CylinderGeometry(rimRadius * 0.14, rimRadius * 0.15, 0.058, 18);
  capGeo.rotateZ(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, rimSilverMat);
  cap.position.x = faceX - sideSign * 0.02;
  spinGroup.add(cap);

  // 6. Metallic spinning brake disc rotor
  const rotorGeo = new THREE.CylinderGeometry(rimRadius * 0.72, rimRadius * 0.72, 0.026, 26);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = faceX - sideSign * hw * 0.34;
  spinGroup.add(rotor);

  // 7. Non-rotating brake caliper attached to camberMount!
  const calGeo = new THREE.BoxGeometry(0.068, rimRadius * 0.42, rimRadius * 0.24);
  const caliper = new THREE.Mesh(calGeo, caliperMat);
  caliper.position.set(faceX - sideSign * hw * 0.32, rimRadius * 0.16, -rimRadius * 0.56);
  caliper.rotation.x = 0.24;
  caliperMount.add(caliper);

  return { spinGroup, caliperMount };
}

/** Smooth Catmull-Rom 1D interpolation on [z, val] control points */
function sampleSpline(pts: Array<[number, number]>, z: number): number {
  if (z <= pts[0][0]) return pts[0][1];
  const n = pts.length;
  if (z >= pts[n - 1][0]) return pts[n - 1][1];
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    if (z >= pts[i][0] && z <= pts[i + 1][0]) {
      idx = i;
      break;
    }
  }
  const p0 = pts[Math.max(0, idx - 1)];
  const p1 = pts[idx];
  const p2 = pts[idx + 1];
  const p3 = pts[Math.min(n - 1, idx + 2)];
  const span = Math.max(1e-5, p2[0] - p1[0]);
  const t = (z - p1[0]) / span;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
  );
}

/** Smoothstep curve */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Builds the exact sculpted pearl-white Slow Roads GT fastback coupe shown in both
 * attached reference images (/public/assets/aistudio/image_8ea67e4a.png & image_7c7493d9.png):
 *  - Wide planted lower body with clean chamfered shoulder creases and tucked rear bumper corners
 *    exposing both wide dark black rear tires
 *  - Crisp flat-topped tapered trapezoidal greenhouse (NOT a rounded bubble canopy)
 *  - Recessed trapezoidal dark slate-blue rear window framed by clean painted pearl-white C-pillars
 *  - Smooth clean pearl-white rear deck & rear panel (zero clutter, zero badges/plates)
 *  - Wide angular dark-smoked split taillights with thin horizontal dark-crimson LED strips
 *  - Sculpted matte-black curved rear diffuser arch spanning cleanly between the rear tires
 *  - Cohesive sleek GT front fascia with angled swept headlights & lower intake grille
 */
function buildHeroCoupeBody(
  body: THREE.Group,
  length: number,
  width: number,
  _height: number,
  wheelbase: number,
  wRad: number,
  paintMat: THREE.Material,
  glassMat: THREE.Material,
  trimMat: THREE.Material,
  taillightHousingMat: THREE.Material,
  headlightMat: THREE.Material,
  brakeLightMat: THREE.Material,
  interiorMat: THREE.Material,
  isSoftwareGl: boolean
): {
  headlightMeshes: THREE.Mesh[];
  brakeLightMeshes: THREE.Mesh[];
  cabinExterior: THREE.Group;
  cabinYBelt: number;
} {
  const headlightMeshes: THREE.Mesh[] = [];
  const brakeLightMeshes: THREE.Mesh[] = [];
  const cabinExterior = new THREE.Group();

  const halfL = length * 0.5; // 2.23
  const halfW = width * 0.5 + 0.03; // 0.97 — wide planted stance
  const frontAxleZ = wheelbase * 0.5; // +1.34
  const rearAxleZ = -wheelbase * 0.5; // -1.34
  const archR = wRad + 0.048;

  // Lower body profile curves (rear -1 -> front +1)
  const sillSpline: Array<[number, number]> = [
    [-1.0, 0.25],
    [-0.92, 0.205],
    [-0.78, 0.165],
    [-0.45, 0.155],
    [0.0, 0.155],
    [0.45, 0.16],
    [0.78, 0.175],
    [0.92, 0.195],
    [1.0, 0.23],
  ];

  // Crisp flat-planed GT beltline rising smoothly to rear deck edge
  const shoulderYAt = (zn: number): number =>
    sampleSpline(
      [
        [-1.0, 0.79], // Crisp flat tail lip above angular taillights
        [-0.95, 0.825],
        [-0.82, 0.855],
        [-0.58, 0.865], // Subtle rear haunch crest
        [-0.18, 0.835],
        [0.24, 0.805], // A-pillar base
        [0.58, 0.775],
        [0.84, 0.68],
        [0.96, 0.55],
        [1.0, 0.45],
      ],
      zn
    );

  // Subtle hood/deck crown
  const centerYAt = (zn: number): number =>
    sampleSpline(
      [
        [-1.0, 0.795],
        [-0.94, 0.84],
        [-0.78, 0.87],
        [-0.52, 0.86],
        [0.25, 0.795],
        [0.62, 0.76],
        [0.86, 0.66],
        [0.96, 0.53],
        [1.0, 0.44],
      ],
      zn
    );

  // Crisp width contour with subtle tucked rear corners & broad shoulders
  const widthAt = (zn: number): number =>
    sampleSpline(
      [
        [-1.0, 0.84],
        [-0.95, 0.94],
        [-0.82, 0.99],
        [-0.58, 1.02],
        [-0.15, 0.98],
        [0.28, 0.97],
        [0.6, 1.0],
        [0.84, 0.96],
        [0.95, 0.86],
        [1.0, 0.68],
      ],
      zn
    ) * halfW;

  // Evaluate crisp faceted-smooth GT lower body hull cross-section
  const evalLowerHull = (zn: number, sCross: number): [number, number, number] => {
    const z = zn * halfL;
    const ySillBase = sampleSpline(sillSpline, zn);
    const yShoulder = shoulderYAt(zn);
    const yCenter = centerYAt(zn);
    const wMax = widthAt(zn);

    // Sharp inward tuck near rear bumper bottom corners exposes black tires cleanly!
    const rearTuck = zn < -0.78 ? smoothstep(-0.78, -1.0, zn) * 0.08 : 0;
    const wBot = wMax * (0.91 - rearTuck);
    const wMid = wMax * 1.015;
    const wShoulder = wMax * 0.945;

    const df = Math.abs(z - frontAxleZ);
    const dr = Math.abs(z - rearAxleZ);
    const archF = df < archR ? Math.sqrt(Math.max(0, archR * archR - df * df)) : 0;
    const archRVal = dr < archR ? Math.sqrt(Math.max(0, archR * archR - dr * dr)) : 0;
    const archCut = Math.max(archF, archRVal);
    const yBot = archCut > 0 ? Math.max(ySillBase, wRad + archCut * 0.96) : ySillBase;

    const yHip = yBot + (yShoulder - yBot) * 0.62;
    if (sCross <= 0.45) {
      const t = sCross / 0.45;
      const ease = Math.sin(t * Math.PI * 0.5);
      return [wBot + (wMid - wBot) * ease, yBot + (yHip - yBot) * t, z];
    }
    if (sCross <= 0.78) {
      const t = (sCross - 0.45) / 0.33;
      const ease = t * t * (3 - 2 * t);
      return [wMid + (wShoulder - wMid) * ease, yHip + (yShoulder - yHip) * ease, z];
    }
    const t = (sCross - 0.78) / 0.22;
    const ease = t * t * (3 - 2 * t);
    return [wShoulder * (1 - ease), yShoulder + (yCenter - yShoulder) * ease, z];
  };

  // Loft lower body hull
  const NZ = 58;
  const ringPts = 20;
  const halfCount = ringPts / 2;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < NZ; i++) {
    const zn = -1 + (i / (NZ - 1)) * 2;
    const hp: Array<[number, number, number]> = [];
    for (let k = 0; k < halfCount; k++) {
      hp.push(evalLowerHull(zn, k / (halfCount - 1)));
    }
    for (let k = 0; k < halfCount; k++) {
      positions.push(-hp[k][0], hp[k][1], hp[k][2]);
    }
    for (let k = halfCount - 1; k >= 0; k--) {
      positions.push(hp[k][0], hp[k][1], hp[k][2]);
    }
  }
  for (let i = 0; i < NZ - 1; i++) {
    const a = i * ringPts;
    const b = (i + 1) * ringPts;
    for (let k = 0; k < ringPts; k++) {
      const kn = (k + 1) % ringPts;
      indices.push(a + k, b + k, b + kn);
      indices.push(a + k, b + kn, a + kn);
    }
  }
  // Crisp flat-clean rear panel cap (slightly raked forward at the top!)
  const rCenterIdx = positions.length / 3;
  positions.push(0, 0.56, -halfL - 0.015);
  for (let k = 0; k < ringPts; k++) {
    indices.push(rCenterIdx, k, (k + 1) % ringPts);
  }
  // Front nose cap
  const fBase = (NZ - 1) * ringPts;
  const fCenterIdx = positions.length / 3;
  positions.push(0, 0.34, halfL + 0.04);
  for (let k = 0; k < ringPts; k++) {
    indices.push(fCenterIdx, fBase + ((k + 1) % ringPts), fBase + k);
  }

  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  hullGeo.setIndex(indices);
  hullGeo.computeVertexNormals();
  const hullMesh = new THREE.Mesh(hullGeo, paintMat);
  hullMesh.castShadow = !isSoftwareGl;
  hullMesh.receiveShadow = true;
  body.add(hullMesh);

  // Dark matte underbody chassis pan tucked cleanly
  const pan = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.055, length * 0.8), trimMat);
  pan.position.set(0, 0.17, 0);
  body.add(pan);

  // Upper-hemisphere dark wheel-well liners tucked neatly inside fenders
  const linerMat = trimMat.clone();
  (linerMat as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  const linerGeo = new THREE.CylinderGeometry(archR - 0.02, archR - 0.02, 0.34, 22, 1, true, 0, Math.PI);
  linerGeo.rotateZ(Math.PI / 2);
  linerGeo.rotateX(-Math.PI / 2);
  ([frontAxleZ, rearAxleZ] as const).forEach((axleZ) => {
    ([-1, 1] as const).forEach((side) => {
      const liner = new THREE.Mesh(linerGeo, linerMat);
      liner.position.set(side * (halfW - 0.24), wRad + 0.012, axleZ);
      body.add(liner);
      const innerWall = new THREE.Mesh(new THREE.CircleGeometry(archR - 0.022, 18, 0, Math.PI), linerMat);
      innerWall.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      innerWall.position.set(side * (halfW - 0.41), wRad + 0.012, axleZ);
      body.add(innerWall);
    });
  });

  // ---- 2. Signature Crisp Flat-Topped Tapered Trapezoidal Cabin (EXACT Slow Roads silhouette!) ----
  const roofStations: Array<{ z: number; y: number; wHalf: number }> = [
    { z: -halfL * 0.78, y: 0.865, wHalf: halfW * 0.86 }, // Base of rear deck / C-pillars
    { z: -halfL * 0.46, y: 1.245, wHalf: halfW * 0.61 }, // Crisp rear roof edge corner
    { z: -halfL * 0.12, y: 1.268, wHalf: halfW * 0.625 }, // Subtle flat roof peak
    { z: halfL * 0.14, y: 1.255, wHalf: halfW * 0.635 }, // Front windshield header
    { z: halfL * 0.42, y: 0.81, wHalf: halfW * 0.88 }, // Windshield base cowl
  ];

  // Solid painted pearl-white cabin shell (gives crisp flat white roof + wide white C-pillars!)
  const cabVerts: number[] = [];
  const cabIdx: number[] = [];
  const cPts = 8; // Bottom-left, bevel, roof-left, flat-mid, roof-right, bevel, bottom-right, inner-drop
  for (let i = 0; i < roofStations.length; i++) {
    const st = roofStations[i];
    const yBase = shoulderYAt(st.z / halfL) - 0.02;
    const wb = halfW * 0.865;
    const wt = st.wHalf;
    const yt = st.y;
    const yb = yBase;
    const ring: Array<[number, number, number]> = [
      [-wb, yb, st.z],
      [-wt * 1.07, yb + (yt - yb) * 0.76, st.z],
      [-wt, yt, st.z],
      [-wt * 0.4, yt + 0.014, st.z],
      [wt * 0.4, yt + 0.014, st.z],
      [wt, yt, st.z],
      [wt * 1.07, yb + (yt - yb) * 0.76, st.z],
      [wb, yb, st.z],
    ];
    for (const p of ring) cabVerts.push(p[0], p[1], p[2]);
  }
  for (let i = 0; i < roofStations.length - 1; i++) {
    const a = i * cPts;
    const b = (i + 1) * cPts;
    for (let k = 0; k < cPts - 1; k++) {
      cabIdx.push(a + k, b + k, b + k + 1, a + k, b + k + 1, a + k + 1);
    }
  }
  // Close rear fastback slope cleanly well inside glass plane so ZERO white pokes through rear window!
  const rcIdx = cabVerts.length / 3;
  cabVerts.push(0, 0.94, -halfL * 0.56);
  for (let k = 0; k < cPts - 1; k++) {
    cabIdx.push(rcIdx, k, k + 1);
  }
  // Close front windshield slope
  const fcBase = (roofStations.length - 1) * cPts;
  const fcIdx = cabVerts.length / 3;
  cabVerts.push(0, 0.96, halfL * 0.24);
  for (let k = 0; k < cPts - 1; k++) {
    cabIdx.push(fcIdx, fcBase + k + 1, fcBase + k);
  }

  const cabShellGeo = new THREE.BufferGeometry();
  cabShellGeo.setAttribute('position', new THREE.Float32BufferAttribute(cabVerts, 3));
  cabShellGeo.setIndex(cabIdx);
  cabShellGeo.computeVertexNormals();
  const cabShellMesh = new THREE.Mesh(cabShellGeo, paintMat);
  cabShellMesh.castShadow = !isSoftwareGl;
  cabShellMesh.receiveShadow = true;
  cabinExterior.add(cabShellMesh);

  // Clean recessed dark slate-blue trapezoidal REAR WINDOW (with thin dark rubber seal border!)
  const makeTrapezoidQuad = (
    pBL: [number, number, number],
    pBR: [number, number, number],
    pTR: [number, number, number],
    pTL: [number, number, number]
  ): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([...pBL, ...pBR, ...pTR, ...pTL], 3)
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    return g;
  };

  const rearGlassMat = glassMat.clone() as THREE.MeshPhysicalMaterial;
  rearGlassMat.color.set('#344252'); // Crisp slate-blue tint matching reference rear window!
  rearGlassMat.roughness = 0.24;
  rearGlassMat.metalness = 0.14;
  rearGlassMat.envMapIntensity = 0.28;
  rearGlassMat.opacity = 1.0;
  rearGlassMat.transparent = false;

  const rwZBot = -halfL * 0.775;
  const rwZTop = -halfL * 0.468;
  const rwYBot = 0.875;
  const rwYTop = 1.228;
  const rwWBot = halfW * 0.655;
  const rwWTop = halfW * 0.48;
  const rwOff = -0.052; // Cleanly outside white rear slope plane so zero Z-fighting anywhere!

  // Dark rubber gasket trim slightly wider than window glass
  const rwBorder = new THREE.Mesh(
    makeTrapezoidQuad(
      [-rwWBot - 0.028, rwYBot - 0.015, rwZBot + rwOff * 0.75],
      [rwWBot + 0.028, rwYBot - 0.015, rwZBot + rwOff * 0.75],
      [rwWTop + 0.024, rwYTop + 0.012, rwZTop + rwOff * 0.75],
      [-rwWTop - 0.024, rwYTop + 0.012, rwZTop + rwOff * 0.75]
    ),
    trimMat
  );
  cabinExterior.add(rwBorder);

  const rearWindow = new THREE.Mesh(
    makeTrapezoidQuad(
      [-rwWBot, rwYBot, rwZBot + rwOff],
      [rwWBot, rwYBot, rwZBot + rwOff],
      [rwWTop, rwYTop, rwZTop + rwOff],
      [-rwWTop, rwYTop, rwZTop + rwOff]
    ),
    rearGlassMat
  );
  cabinExterior.add(rearWindow);

  // Clean front trapezoidal windshield (matching slate-blue automotive glass)
  const fwZBot = halfL * 0.422;
  const fwZTop = halfL * 0.145;
  const fwYBot = 0.825;
  const fwYTop = 1.248;
  const fwWBot = halfW * 0.74;
  const fwWTop = halfW * 0.54;
  const frontWindow = new THREE.Mesh(
    makeTrapezoidQuad(
      [fwWBot, fwYBot, fwZBot + 0.02],
      [-fwWBot, fwYBot, fwZBot + 0.02],
      [-fwWTop, fwYTop, fwZTop + 0.02],
      [fwWTop, fwYTop, fwZTop + 0.02]
    ),
    rearGlassMat
  );
  cabinExterior.add(frontWindow);

  // Side windows on left & right flanks (clean crisp coupe glass strip + dark B-pillar)
  ([-1, 1] as const).forEach((side) => {
    const swGeo = makeTrapezoidQuad(
      [side * (halfW * 0.862), 0.86, -halfL * 0.49],
      [side * (halfW * 0.862), 0.82, halfL * 0.37],
      [side * (halfW * 0.648), 1.225, halfL * 0.135],
      [side * (halfW * 0.635), 1.215, -halfL * 0.38]
    );
    const sw = new THREE.Mesh(swGeo, rearGlassMat);
    cabinExterior.add(sw);

    // Subtle dark B-pillar divider flush on side window
    const bp = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.36, 0.06), trimMat);
    bp.position.set(side * (halfW * 0.755), 1.03, -halfL * 0.04);
    bp.rotation.z = side * 0.48;
    cabinExterior.add(bp);

    // Clean sleek painted side mirrors
    const mirStem = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.028, 0.045), trimMat);
    mirStem.position.set(side * (halfW * 0.94), 0.835, halfL * 0.25);
    body.add(mirStem);
    const mirCap = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.068, 0.095), paintMat);
    mirCap.position.set(side * (halfW * 1.01), 0.855, halfL * 0.23);
    body.add(mirCap);
  });

  // Interior placeholder (visible only in cockpit camera mode)
  const innerCabinShell = new THREE.Mesh(new THREE.BoxGeometry(halfW * 1.32, 0.28, 1.48), interiorMat);
  innerCabinShell.position.set(0, 0.78, -0.2);
  cabinExterior.add(innerCabinShell);

  body.add(cabinExterior);

  // ---- 3. Iconic Rear Fascia (EXACT match to both Slow Roads reference images!) ----
  // Clean uniform sculpted pearl-white rear panel covering center fan crease
  const rearPanelShape = new THREE.Shape();
  const rpBotW = halfW * 0.79;
  const rpMidW = halfW * 0.90;
  const rpTopW = halfW * 0.84;
  rearPanelShape.moveTo(-rpBotW, 0.28);
  rearPanelShape.lineTo(-rpMidW, 0.56);
  rearPanelShape.lineTo(-rpTopW, 0.795);
  rearPanelShape.lineTo(rpTopW, 0.795);
  rearPanelShape.lineTo(rpMidW, 0.56);
  rearPanelShape.lineTo(rpBotW, 0.28);
  rearPanelShape.closePath();
  const rearPanelGeo = new THREE.ExtrudeGeometry(rearPanelShape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  const rearPanel = new THREE.Mesh(rearPanelGeo, paintMat);
  rearPanel.position.set(0, 0, -halfL - 0.036);
  rearPanel.receiveShadow = true;
  body.add(rearPanel);

  // Sculpted matte-black curved rear diffuser arch cleanly exposing both wide black rear tires
  const diffShape = new THREE.Shape();
  const dw = halfW * 0.79;
  const dh = 0.22;
  diffShape.moveTo(-dw, 0);
  diffShape.lineTo(-dw * 0.85, dh * 0.9);
  diffShape.quadraticCurveTo(0, dh * 1.06, dw * 0.85, dh * 0.9);
  diffShape.lineTo(dw, 0);
  diffShape.closePath();
  const diffGeo = new THREE.ExtrudeGeometry(diffShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 1,
  });
  const diffMesh = new THREE.Mesh(diffGeo, trimMat);
  diffMesh.position.set(0, 0.25, -halfL - 0.056);
  body.add(diffMesh);

  // Subtle circular chrome/dark emblem badge centered between taillights (steam_1.jpg / steam_4.jpg)
  const emblemRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.044, 0.009, 8, 24),
    new THREE.MeshStandardMaterial({ color: 0x383c42, metalness: 0.78, roughness: 0.25 })
  );
  emblemRing.position.set(0, 0.675, -halfL - 0.094);
  body.add(emblemRing);
  const emblemBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.072, 0.009, 0.008),
    new THREE.MeshStandardMaterial({ color: 0xd8dde2, metalness: 0.85, roughness: 0.2 })
  );
  emblemBar.position.set(0, 0.675, -halfL - 0.095);
  emblemBar.rotation.z = -0.32;
  body.add(emblemBar);

  // Crisp UK-style yellow rear license plate centered above rear diffuser arch (steam_4.jpg / yt_1.jpg)
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 512;
  plateCanvas.height = 112;
  const pctx = plateCanvas.getContext('2d')!;
  pctx.fillStyle = '#efc319';
  pctx.fillRect(0, 0, 512, 112);
  pctx.strokeStyle = '#1c1b18';
  pctx.lineWidth = 8;
  pctx.strokeRect(4, 4, 504, 104);
  pctx.fillStyle = '#161614';
  pctx.font = 'bold 74px ui-monospace, SFMono-Regular, Menlo, monospace';
  pctx.textAlign = 'center';
  pctx.textBaseline = 'middle';
  pctx.fillText('FR 26 GT', 256, 58);
  const plateTex = new THREE.CanvasTexture(plateCanvas);
  plateTex.colorSpace = THREE.SRGBColorSpace;
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.42,
    metalness: 0.06,
    envMapIntensity: 0.15,
  });
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.128, 0.016), trimMat);
  plateFrame.position.set(0, 0.435, -halfL - 0.09);
  body.add(plateFrame);
  const plateFace = new THREE.Mesh(new THREE.PlaneGeometry(0.535, 0.114), plateMat);
  plateFace.rotation.y = Math.PI;
  plateFace.position.set(0, 0.435, -halfL - 0.101);
  body.add(plateFace);

  // Wide angular dark-smoked split taillights flush across upper outer corners (zero fender poke-through!)
  const tlHousingShape = new THREE.Shape();
  tlHousingShape.moveTo(0, 0.014); // inner lower angled edge
  tlHousingShape.lineTo(0.45, 0.0); // outer lower wrap
  tlHousingShape.lineTo(0.475, 0.112); // outer upper corner
  tlHousingShape.lineTo(-0.04, 0.105); // inner upper sharp angle
  tlHousingShape.closePath();

  const tlHousingGeo = new THREE.ExtrudeGeometry(tlHousingShape, {
    depth: 0.038,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.003,
    bevelSegments: 1,
  });

  ([-1, 1] as const).forEach((side) => {
    const tlGroup = new THREE.Group();
    tlGroup.position.set(side * (halfW * 0.34), 0.625, -halfL - 0.064);
    if (side < 0) {
      tlGroup.scale.x = -1;
    }

    const housing = new THREE.Mesh(tlHousingGeo, taillightHousingMat);
    tlGroup.add(housing);

    // Upper & lower crisp thin dark-crimson horizontal LED strips inside smoked lens
    const stripTop = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.013, 0.014), brakeLightMat);
    stripTop.position.set(0.225, 0.078, -0.004);
    tlGroup.add(stripTop);
    const stripBot = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.013, 0.014), brakeLightMat);
    stripBot.position.set(0.23, 0.036, -0.004);
    tlGroup.add(stripBot);
    brakeLightMeshes.push(stripTop, stripBot);

    body.add(tlGroup);
  });

  // ---- 4. Cohesive Clean GT Front Fascia ----
  const frontGrille = new THREE.Mesh(
    new THREE.BoxGeometry(halfW * 1.18, 0.135, 0.06),
    trimMat
  );
  frontGrille.position.set(0, 0.295, halfL + 0.02);
  body.add(frontGrille);

  ([-1, 1] as const).forEach((side) => {
    const hlBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.072, 0.08), taillightHousingMat);
    hlBox.position.set(side * (halfW * 0.56), 0.485, halfL - 0.045);
    hlBox.rotation.y = side * 0.26;
    body.add(hlBox);

    const hlStrip = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.09), headlightMat);
    hlStrip.position.set(side * (halfW * 0.56), 0.495, halfL - 0.04);
    hlStrip.rotation.y = side * 0.26;
    body.add(hlStrip);
    headlightMeshes.push(hlStrip);
  });

  return {
    headlightMeshes,
    brakeLightMeshes,
    cabinExterior,
    cabinYBelt: 0.80,
  };
}

interface HullStation {
  z: number;
  yBot: number;
  yShoulder: number;
  yTop: number;
  wBot: number;
  wShoulder: number;
  wTop: number;
}

/**
 * Generates a closed multi-station lofted automobile shell for secondary vehicles.
 */
function buildLoftedHullGeometry(
  stations: HullStation[],
  halfL: number,
  halfW: number,
  clearance: number
): THREE.BufferGeometry {
  const ringPts = 8;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const z = st.z * halfL;
    const wb = st.wBot * halfW;
    const ws = st.wShoulder * halfW;
    const wt = st.wTop * halfW;
    const yb = clearance + st.yBot;
    const ys = clearance + st.yShoulder;
    const yt = clearance + st.yTop;
    const ym = yb + (ys - yb) * 0.48;
    const wm = wb + (ws - wb) * 0.88;

    const ring: Array<[number, number, number]> = [
      [-wb, yb, z],
      [-wm, ym, z],
      [-ws, ys, z],
      [-wt, yt, z],
      [wt, yt, z],
      [ws, ys, z],
      [wm, ym, z],
      [wb, yb, z],
    ];
    for (const p of ring) {
      positions.push(p[0], p[1], p[2]);
    }
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const a = i * ringPts;
    const b = (i + 1) * ringPts;
    for (let k = 0; k < ringPts; k++) {
      const kNext = (k + 1) % ringPts;
      indices.push(a + k, b + k, b + kNext);
      indices.push(a + k, b + kNext, a + kNext);
    }
  }

  const rCenterIdx = positions.length / 3;
  const st0 = stations[0];
  positions.push(0, clearance + (st0.yBot + st0.yShoulder) * 0.52, st0.z * halfL);
  for (let k = 0; k < ringPts; k++) {
    const kNext = (k + 1) % ringPts;
    indices.push(rCenterIdx, k, kNext);
  }

  const last = stations.length - 1;
  const fBase = last * ringPts;
  const fCenterIdx = positions.length / 3;
  const stL = stations[last];
  positions.push(0, clearance + (stL.yBot + stL.yShoulder) * 0.52, stL.z * halfL);
  for (let k = 0; k < ringPts; k++) {
    const kNext = (k + 1) % ringPts;
    indices.push(fCenterIdx, fBase + kNext, fBase + k);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function getVehicleStations(vehicleId: VehicleId, H: number, clearance: number): HullStation[] {
  const maxY = Math.max(0.75, H - clearance);
  const belt = maxY * (vehicleId === 'suv' || vehicleId === 'bus' ? 0.52 : 0.48);

  if (vehicleId === 'supercar') {
    return [
      { z: -1.0, yBot: 0.12, yShoulder: belt * 0.94, yTop: belt * 1.02, wBot: 0.88, wShoulder: 1.0, wTop: 0.8 },
      { z: -0.82, yBot: 0.0, yShoulder: belt * 1.04, yTop: belt * 1.12, wBot: 0.96, wShoulder: 1.06, wTop: 0.84 },
      { z: -0.45, yBot: 0.0, yShoulder: belt * 1.02, yTop: belt * 1.06, wBot: 0.95, wShoulder: 1.02, wTop: 0.82 },
      { z: 0.15, yBot: 0.0, yShoulder: belt * 0.94, yTop: belt * 0.98, wBot: 0.95, wShoulder: 1.01, wTop: 0.82 },
      { z: 0.78, yBot: 0.0, yShoulder: belt * 0.72, yTop: belt * 0.78, wBot: 0.93, wShoulder: 1.0, wTop: 0.76 },
      { z: 1.0, yBot: 0.05, yShoulder: belt * 0.48, yTop: belt * 0.54, wBot: 0.78, wShoulder: 0.84, wTop: 0.64 },
    ];
  }

  if (vehicleId === 'bus') {
    return [
      { z: -1.0, yBot: 0.12, yShoulder: belt, yTop: maxY * 0.98, wBot: 0.95, wShoulder: 1.0, wTop: 0.96 },
      { z: -0.88, yBot: 0.04, yShoulder: belt, yTop: maxY, wBot: 0.98, wShoulder: 1.0, wTop: 0.96 },
      { z: 0.88, yBot: 0.04, yShoulder: belt, yTop: maxY, wBot: 0.98, wShoulder: 1.0, wTop: 0.96 },
      { z: 1.0, yBot: 0.14, yShoulder: belt * 0.96, yTop: maxY * 0.94, wBot: 0.92, wShoulder: 0.96, wTop: 0.9 },
    ];
  }

  if (vehicleId === 'suv' || vehicleId === 'hatchback') {
    return [
      { z: -1.0, yBot: 0.14, yShoulder: belt * 0.96, yTop: belt * 1.02, wBot: 0.88, wShoulder: 0.96, wTop: 0.84 },
      { z: -0.88, yBot: 0.02, yShoulder: belt * 1.02, yTop: belt * 1.06, wBot: 0.95, wShoulder: 1.02, wTop: 0.88 },
      { z: 0.0, yBot: 0.0, yShoulder: belt * 1.0, yTop: belt * 1.03, wBot: 0.96, wShoulder: 1.0, wTop: 0.86 },
      { z: 0.72, yBot: 0.0, yShoulder: belt * 0.96, yTop: belt * 1.0, wBot: 0.95, wShoulder: 1.0, wTop: 0.82 },
      { z: 1.0, yBot: 0.08, yShoulder: belt * 0.76, yTop: belt * 0.82, wBot: 0.84, wShoulder: 0.88, wTop: 0.74 },
    ];
  }

  return [
    { z: -1.0, yBot: 0.14, yShoulder: belt * 0.9, yTop: belt * 0.96, wBot: 0.85, wShoulder: 0.95, wTop: 0.8 },
    { z: -0.86, yBot: 0.02, yShoulder: belt * 1.02, yTop: belt * 1.06, wBot: 0.95, wShoulder: 1.02, wTop: 0.86 },
    { z: -0.45, yBot: 0.0, yShoulder: belt * 1.03, yTop: belt * 1.05, wBot: 0.95, wShoulder: 1.0, wTop: 0.84 },
    { z: 0.42, yBot: 0.0, yShoulder: belt * 0.98, yTop: belt * 1.01, wBot: 0.95, wShoulder: 1.01, wTop: 0.84 },
    { z: 0.82, yBot: 0.02, yShoulder: belt * 0.84, yTop: belt * 0.9, wBot: 0.92, wShoulder: 0.98, wTop: 0.78 },
    { z: 1.0, yBot: 0.08, yShoulder: belt * 0.64, yTop: belt * 0.7, wBot: 0.82, wShoulder: 0.86, wTop: 0.68 },
  ];
}

/**
 * Helper to create a fully articulated wheel corner rig:
 * root (vertical travel) -> steerPivot (Ackermann yaw) -> camberPivot (camber + caliper) -> spinPivot (wheel + rotor)
 */
function createWheelCornerRig(
  cornerIndex: 0 | 1 | 2 | 3,
  x: number,
  baseY: number,
  z: number,
  radius: number,
  width: number,
  wheelStyle: WheelStyleId,
  tireMat: THREE.Material,
  rimSilverMat: THREE.Material,
  rimDarkMat: THREE.Material,
  rotorMat: THREE.Material,
  caliperMat: THREE.Material
): WheelCornerRig {
  const isLeft = cornerIndex === 0 || cornerIndex === 2;
  const root = new THREE.Group();
  root.position.set(x, baseY, z);

  const steerPivot = new THREE.Group();
  root.add(steerPivot);

  const camberPivot = new THREE.Group();
  steerPivot.add(camberPivot);

  const { spinGroup, caliperMount } = buildDetailedWheel(
    radius,
    width,
    wheelStyle,
    isLeft,
    tireMat,
    rimSilverMat,
    rimDarkMat,
    rotorMat,
    caliperMat
  );
  camberPivot.add(caliperMount);
  camberPivot.add(spinGroup);

  return {
    cornerIndex,
    root,
    steerPivot,
    camberPivot,
    spinPivot: spinGroup,
    baseY,
  };
}

/**
 * Builds realistic multi-part 3D vehicles oriented forward toward +Z.
 * The default 'coupe' is a smooth, high-resolution sculpted pearl-white GT sports fastback
 * closely matching the user's attached reference image with articulated 4-corner tyres.
 */
export function buildVehicleRig(
  vehicleId: VehicleId,
  customization: VehicleCustomization,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean
): VehicleRig {
  const spec = VEHICLE_SPECS[vehicleId];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const wheelCorners: WheelCornerRig[] = [];
  const frontWheels: THREE.Group[] = [];
  const wheelMeshes: THREE.Object3D[] = [];
  const headlightMeshes: THREE.Mesh[] = [];
  const brakeLightMeshes: THREE.Mesh[] = [];

  // Clean automotive clearcoat PBR paint (crisp pearl-white Slow Roads GT coupe shading)
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(customization.color),
    metalness: vehicleId === 'coupe' ? 0.06 : 0.36,
    roughness: vehicleId === 'coupe' ? 0.28 : 0.22,
    clearcoat: vehicleId === 'coupe' ? 0.72 : 1.0,
    clearcoatRoughness: 0.14,
    envMapIntensity: vehicleId === 'coupe' ? 0.56 : 0.92,
  });

  // Rich glossy dark smoked automotive glass
  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x2a3542,
    metalness: 0.18,
    roughness: 0.2,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    envMapIntensity: 0.42,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
  });

  const trimMaterial = new THREE.MeshStandardMaterial({
    color: 0x101114,
    metalness: 0.08,
    roughness: 0.82,
    envMapIntensity: 0.12,
    side: THREE.DoubleSide,
  });

  const taillightHousingMat = new THREE.MeshStandardMaterial({
    color: 0x16090b,
    metalness: 0.22,
    roughness: 0.26,
    envMapIntensity: 0.35,
    side: THREE.DoubleSide,
  });

  const chromeMaterial = new THREE.MeshStandardMaterial({
    color: 0xe6eaef,
    metalness: 0.94,
    roughness: 0.14,
    envMapIntensity: 1.25,
  });

  const rimSilverMaterial = new THREE.MeshStandardMaterial({
    color: customization.wheelStyle === 'offroad' ? 0x3b4047 : 0xe4e8ef,
    metalness: 0.92,
    roughness: customization.wheelStyle === 'offroad' ? 0.52 : 0.16,
    envMapIntensity: 1.22,
  });

  const rimDarkMaterial = new THREE.MeshStandardMaterial({
    color: 0x15181d,
    metalness: 0.55,
    roughness: 0.36,
    envMapIntensity: 0.42,
  });

  const rotorMaterial = new THREE.MeshStandardMaterial({
    color: 0x8b9198,
    metalness: 0.85,
    roughness: 0.32,
    envMapIntensity: 0.75,
  });

  const tireMaterial = new THREE.MeshStandardMaterial({
    color: 0x15171a,
    metalness: 0.03,
    roughness: 0.9,
    envMapIntensity: 0.08,
  });

  const caliperMaterial = new THREE.MeshStandardMaterial({
    color: vehicleId === 'supercar' || vehicleId === 'sports_car' ? 0xc22b38 : 0x5c636c,
    metalness: 0.68,
    roughness: 0.3,
  });

  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfffdf6,
    emissive: 0xfff1d4,
    emissiveIntensity: 0.65,
    roughness: 0.08,
    metalness: 0.15,
  });

  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0x5c1012,
    emissive: 0x7c0e0e,
    emissiveIntensity: 0.22,
    roughness: 0.2,
    metalness: 0.1,
  });

  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d21,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.08,
  });

  // Soft car-footprint contact shadow grounded cleanly above road ribbon polygonOffset
  const shadowGeo = new THREE.PlaneGeometry(spec.width * 1.46, spec.length * 1.24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.92,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const contactShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadowMesh.position.y = 0.025;
  contactShadowMesh.renderOrder = 3;
  contactShadowMesh.rotation.order = 'YXZ';
  root.add(contactShadowMesh);

  const wRad = spec.wheelRadius * customization.wheelSize;
  const wheelWidth =
    vehicleId === 'motorcycle'
      ? 0.16
      : vehicleId === 'bus'
      ? 0.36
      : vehicleId === 'supercar' || vehicleId === 'coupe'
      ? 0.31
      : 0.27;

  const steeringWheel = new THREE.Group();
  const cockpitGroup = new THREE.Group();
  let cabinGlassMesh: THREE.Object3D | null = null;
  let updateClusterFn: (speedKmh: number, rpmRatio: number, gearLabel: string) => void = () => {};
  body.add(cockpitGroup);

  if (vehicleId === 'motorcycle') {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 1.12), trimMaterial);
    frame.position.set(0, 0.62, 0.02);
    frame.castShadow = !isSoftwareGl;
    body.add(frame);

    const tankGeo = new THREE.CapsuleGeometry(0.21, 0.42, 8, 12);
    tankGeo.rotateX(Math.PI / 2);
    const tank = new THREE.Mesh(tankGeo, paintMaterial);
    tank.position.set(0, 0.86, 0.16);
    tank.castShadow = !isSoftwareGl;
    body.add(tank);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.66), interiorMat);
    seat.position.set(0, 0.78, -0.34);
    body.add(seat);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.42), paintMaterial);
    tail.position.set(0, 0.83, -0.72);
    tail.rotation.x = 0.18;
    body.add(tail);

    const fairingGeo = new THREE.ConeGeometry(0.27, 0.54, 10);
    fairingGeo.rotateX(Math.PI / 2);
    const fairing = new THREE.Mesh(fairingGeo, paintMaterial);
    fairing.position.set(0, 0.88, 0.66);
    body.add(fairing);

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.26), glassMaterial);
    screen.position.set(0, 1.07, 0.54);
    screen.rotation.x = -0.68;
    body.add(screen);

    const exhaustGeo = new THREE.CylinderGeometry(0.045, 0.055, 0.65, 10);
    exhaustGeo.rotateX(Math.PI / 2);
    const exhaust = new THREE.Mesh(exhaustGeo, chromeMaterial);
    exhaust.position.set(0.2, 0.44, -0.58);
    exhaust.rotation.x = -0.14;
    body.add(exhaust);

    const barGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.74, 10);
    barGeo.rotateZ(Math.PI / 2);
    steeringWheel.add(new THREE.Mesh(barGeo, chromeMaterial));
    steeringWheel.position.set(0, 0.98, 0.44);
    body.add(steeringWheel);

    const fCorner = createWheelCornerRig(
      0,
      0,
      wRad,
      spec.wheelbase * 0.5,
      wRad,
      wheelWidth,
      customization.wheelStyle,
      tireMaterial,
      rimSilverMaterial,
      rimDarkMaterial,
      rotorMaterial,
      caliperMaterial
    );
    const rCorner = createWheelCornerRig(
      2,
      0,
      wRad,
      -spec.wheelbase * 0.5,
      wRad,
      wheelWidth * 1.18,
      customization.wheelStyle,
      tireMaterial,
      rimSilverMaterial,
      rimDarkMaterial,
      rotorMaterial,
      caliperMaterial
    );
    root.add(fCorner.root, rCorner.root);
    wheelCorners.push(fCorner, rCorner);
    frontWheels.push(fCorner.steerPivot);
    wheelMeshes.push(fCorner.spinPivot, rCorner.spinPivot);

    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.11, 0.08), headlightMaterial);
    hl.position.set(0, 0.87, 0.94);
    body.add(hl);
    headlightMeshes.push(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.08), brakeLightMaterial);
    tl.position.set(0, 0.86, -0.94);
    body.add(tl);
    brakeLightMeshes.push(tl);
  } else {
    let beltY = spec.height * 0.54;

    if (vehicleId === 'coupe') {
      const hero = buildHeroCoupeBody(
        body,
        spec.length,
        spec.width,
        spec.height,
        spec.wheelbase,
        wRad,
        paintMaterial,
        glassMaterial,
        trimMaterial,
        taillightHousingMat,
        headlightMaterial,
        brakeLightMaterial,
        interiorMat,
        isSoftwareGl
      );
      headlightMeshes.push(...hero.headlightMeshes);
      brakeLightMeshes.push(...hero.brakeLightMeshes);
      cabinGlassMesh = hero.cabinExterior;
      beltY = hero.cabinYBelt;
    } else {
      const L = spec.length;
      const halfL = L * 0.5;
      const W = spec.width;
      const halfW = W * 0.5;
      const H = spec.height;
      const clearance = wRad * 0.54;
      const maxY = Math.max(0.75, H - clearance);
      beltY = clearance + maxY * (vehicleId === 'suv' || vehicleId === 'bus' ? 0.52 : 0.48);

      const stations = getVehicleStations(vehicleId, H, clearance);
      const hullGeo = buildLoftedHullGeometry(stations, halfL, halfW, clearance);
      const hullMesh = new THREE.Mesh(hullGeo, paintMaterial);
      hullMesh.castShadow = !isSoftwareGl;
      hullMesh.receiveShadow = true;
      body.add(hullMesh);

      if (vehicleId !== 'bus') {
        const cabTopW = W * (vehicleId === 'suv' ? 0.78 : vehicleId === 'hatchback' ? 0.76 : 0.66);
        const cabBotW = W * (vehicleId === 'suv' ? 0.88 : vehicleId === 'hatchback' ? 0.86 : 0.82);
        const cabFrontZ = vehicleId === 'supercar' ? halfL * 0.42 : halfL * 0.3;
        const cabRearZ =
          vehicleId === 'hatchback' || vehicleId === 'suv'
            ? -halfL * 0.84
            : vehicleId === 'sports_car'
            ? -halfL * 0.68
            : -halfL * 0.64;
        const roofFrontZ = cabFrontZ - L * (vehicleId === 'supercar' ? 0.16 : 0.13);
        const roofRearZ =
          vehicleId === 'hatchback' || vehicleId === 'suv'
            ? cabRearZ + L * 0.08
            : cabRearZ + L * 0.15;

        const cabBaseY = beltY - 0.02;
        const cabH = H - cabBaseY;

        const cabOuterStations: HullStation[] = [
          { z: cabRearZ / halfL, yBot: cabBaseY - clearance, yShoulder: cabBaseY - clearance + cabH * 0.08, yTop: cabBaseY - clearance + cabH * 0.12, wBot: cabBotW / W, wShoulder: (cabBotW * 0.98) / W, wTop: (cabBotW * 0.9) / W },
          { z: roofRearZ / halfL, yBot: cabBaseY - clearance, yShoulder: cabBaseY - clearance + cabH * 0.92, yTop: cabBaseY - clearance + cabH * 1.0, wBot: cabBotW / W, wShoulder: (cabTopW * 1.02) / W, wTop: (cabTopW * 0.95) / W },
          { z: roofFrontZ / halfL, yBot: cabBaseY - clearance, yShoulder: cabBaseY - clearance + cabH * 0.94, yTop: cabBaseY - clearance + cabH * 1.02, wBot: cabBotW / W, wShoulder: (cabTopW * 1.02) / W, wTop: (cabTopW * 0.95) / W },
          { z: cabFrontZ / halfL, yBot: cabBaseY - clearance, yShoulder: cabBaseY - clearance + cabH * 0.08, yTop: cabBaseY - clearance + cabH * 0.12, wBot: cabBotW / W, wShoulder: (cabBotW * 0.98) / W, wTop: (cabBotW * 0.9) / W },
        ];
        const cabShellGeo = buildLoftedHullGeometry(cabOuterStations, halfL, halfW, clearance);
        const cabShellMesh = new THREE.Mesh(cabShellGeo, paintMaterial);
        cabShellMesh.castShadow = !isSoftwareGl;

        const gFrontVerts = new Float32Array([
          cabBotW * 0.39, cabBaseY + cabH * 0.15, cabRearZ - 0.055,
          -cabBotW * 0.39, cabBaseY + cabH * 0.15, cabRearZ - 0.055,
          -cabTopW * 0.4, cabBaseY + cabH * 0.89, roofRearZ - 0.075,
          cabTopW * 0.4, cabBaseY + cabH * 0.89, roofRearZ - 0.075,
          -cabBotW * 0.42, cabBaseY + cabH * 0.16, cabFrontZ + 0.04,
          cabBotW * 0.42, cabBaseY + cabH * 0.16, cabFrontZ + 0.04,
          cabTopW * 0.42, cabBaseY + cabH * 0.9, roofFrontZ + 0.06,
          -cabTopW * 0.42, cabBaseY + cabH * 0.9, roofFrontZ + 0.06,
          -cabBotW * 0.495 - 0.03, cabBaseY + cabH * 0.14, cabRearZ * 0.8,
          -cabBotW * 0.495 - 0.03, cabBaseY + cabH * 0.14, cabFrontZ * 0.76,
          -cabTopW * 0.51 - 0.035, cabBaseY + cabH * 0.82, roofFrontZ * 0.86,
          -cabTopW * 0.51 - 0.035, cabBaseY + cabH * 0.82, roofRearZ * 0.82,
          cabBotW * 0.495 + 0.03, cabBaseY + cabH * 0.14, cabFrontZ * 0.76,
          cabBotW * 0.495 + 0.03, cabBaseY + cabH * 0.14, cabRearZ * 0.8,
          cabTopW * 0.51 + 0.035, cabBaseY + cabH * 0.82, roofRearZ * 0.82,
          cabTopW * 0.51 + 0.035, cabBaseY + cabH * 0.82, roofFrontZ * 0.86,
        ]);
        const gIdx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15];
        const gGeo = new THREE.BufferGeometry();
        gGeo.setAttribute('position', new THREE.BufferAttribute(gFrontVerts, 3));
        gGeo.setIndex(gIdx);
        gGeo.computeVertexNormals();
        const glassPanel = new THREE.Mesh(gGeo, glassMaterial);

        const rearTrimBottom = new THREE.Mesh(
          new THREE.BoxGeometry(cabBotW * 0.8, 0.025, 0.04),
          trimMaterial
        );
        rearTrimBottom.position.set(0, cabBaseY + cabH * 0.15, cabRearZ - 0.045);

        const cabinExterior = new THREE.Group();
        cabinExterior.add(cabShellMesh, glassPanel, rearTrimBottom);
        body.add(cabinExterior);
        cabinGlassMesh = cabinExterior;
      } else {
        const winBand = new THREE.Mesh(new THREE.BoxGeometry(W * 1.01, H * 0.34, L * 0.88), glassMaterial);
        winBand.position.set(0, H * 0.67, 0);
        body.add(winBand);
        cabinGlassMesh = winBand;
      }

      const rearZ = -halfL;
      const diffMesh = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.24, 0.12), trimMaterial);
      diffMesh.position.set(0, clearance + 0.14, rearZ + 0.02);
      body.add(diffMesh);

      const tlY = vehicleId === 'bus' ? clearance + 0.8 : beltY - 0.08;
      const housingW = vehicleId === 'supercar' ? W * 0.31 : W * 0.29;
      const housingH = vehicleId === 'bus' ? 0.18 : 0.13;

      [-1, 1].forEach((side) => {
        const hGroup = new THREE.Group();
        hGroup.position.set(side * (W * 0.31), tlY, rearZ - 0.005);
        hGroup.rotation.z = side * 0.04;
        hGroup.rotation.y = side * -0.07;

        const housing = new THREE.Mesh(
          new THREE.BoxGeometry(housingW, housingH, 0.08),
          taillightHousingMat
        );
        hGroup.add(housing);

        const stripTop = new THREE.Mesh(
          new THREE.BoxGeometry(housingW * 0.9, 0.024, 0.092),
          brakeLightMaterial
        );
        stripTop.position.set(0, housingH * 0.22, -0.004);
        hGroup.add(stripTop);
        brakeLightMeshes.push(stripTop);

        body.add(hGroup);
      });

      if (vehicleId !== 'bus') {
        const skirtGeo = new THREE.BoxGeometry(0.08, 0.14, spec.wheelbase * 0.66);
        [-1, 1].forEach((side) => {
          const skirt = new THREE.Mesh(skirtGeo, trimMaterial);
          skirt.position.set(side * (halfW * 0.92), clearance + 0.07, 0);
          body.add(skirt);
        });
      }

      if (vehicleId === 'supercar' || vehicleId === 'sports_car') {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.042, 0.28), trimMaterial);
        wing.position.set(0, beltY + 0.28, -halfL * 0.88);
        wing.rotation.x = 0.14;
        body.add(wing);
        const pylonGeo = new THREE.BoxGeometry(0.05, 0.26, 0.16);
        [-W * 0.3, W * 0.3].forEach((px) => {
          const pylon = new THREE.Mesh(pylonGeo, trimMaterial);
          pylon.position.set(px, beltY + 0.14, -halfL * 0.88);
          body.add(pylon);
        });
      }

      const frontZ = halfL;
      const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.56, 0.22, 0.1), trimMaterial);
      grille.position.set(0, clearance + 0.2, frontZ - 0.01);
      body.add(grille);

      const hlGeo = new THREE.BoxGeometry(W * 0.24, 0.09, 0.09);
      [-1, 1].forEach((side) => {
        const hl = new THREE.Mesh(hlGeo, headlightMaterial);
        hl.position.set(side * (W * 0.34), beltY - 0.16, frontZ - 0.03);
        hl.rotation.y = side * 0.14;
        body.add(hl);
        headlightMeshes.push(hl);
      });

      if (vehicleId !== 'bus') {
        const mirGeo = new THREE.BoxGeometry(0.19, 0.075, 0.13);
        [-1, 1].forEach((side) => {
          const mir = new THREE.Mesh(mirGeo, paintMaterial);
          mir.position.set(side * (W * 0.51), beltY + 0.07, halfL * 0.22);
          body.add(mir);
        });
      }
    }

    // Detailed Two-Tone Cockpit Interior matching Slow Roads PC (yt_3.jpg)
    const dashZ = spec.cockpitOffset[2] + 0.54;
    const dashY = beltY + 0.085;
    const cabinW = spec.width * 0.88;
    const driverX = spec.cockpitOffset[0];
    const dashDarkMat = new THREE.MeshStandardMaterial({
      color: 0x202327,
      roughness: 0.9,
      metalness: 0.05,
      envMapIntensity: 0.06,
    });
    const dashLightMat = new THREE.MeshStandardMaterial({
      color: 0x7b8085,
      roughness: 0.85,
      metalness: 0.04,
      envMapIntensity: 0.08,
    });
    const spokeSilverMat = new THREE.MeshStandardMaterial({
      color: 0xc2c8ce,
      roughness: 0.32,
      metalness: 0.72,
      envMapIntensity: 0.42,
    });

    // Dark matte interior cockpit floor/shelf covering the exterior white body deck inside the cabin
    const cabinFloor = new THREE.Mesh(
      new THREE.BoxGeometry(cabinW * 1.04, 0.04, 1.48),
      dashDarkMat
    );
    cabinFloor.position.set(0, beltY + 0.042, dashZ - 0.58);
    cockpitGroup.add(cabinFloor);

    // Upper sculpted dark dashboard cowl + swept lower light-grey fascia
    const dashTop = new THREE.Mesh(new THREE.BoxGeometry(cabinW, 0.12, 0.38), dashDarkMat);
    dashTop.position.set(0, dashY + 0.12, dashZ + 0.04);
    cockpitGroup.add(dashTop);

    const dashLower = new THREE.Mesh(new THREE.BoxGeometry(cabinW, 0.24, 0.3), dashLightMat);
    dashLower.position.set(0, dashY - 0.02, dashZ + 0.06);
    cockpitGroup.add(dashLower);

    // Sculpted low-profile instrument binnacle hood framing the gauges cleanly
    const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.128, 0.24), dashDarkMat);
    binnacle.position.set(driverX, dashY + 0.205, dashZ - 0.05);
    cockpitGroup.add(binnacle);

    // Dark curving center console tunnel descending between front seats
    const consoleTop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.68), dashDarkMat);
    consoleTop.position.set(0.02, dashY + 0.01, dashZ - 0.22);
    consoleTop.rotation.x = 0.22;
    cockpitGroup.add(consoleTop);

    // Left & right interior door cards (two-tone light grey panel)
    ([-1, 1] as const).forEach((side) => {
      const doorCard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 1.32), dashLightMat);
      doorCard.position.set(side * (cabinW * 0.49), dashY - 0.02, dashZ - 0.56);
      cockpitGroup.add(doorCard);
      const doorCap = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 1.32), dashDarkMat);
      doorCap.position.set(side * (cabinW * 0.485), dashY + 0.18, dashZ - 0.56);
      cockpitGroup.add(doorCap);

      // Thick dark A-pillar framing the windshield
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.82, 0.1), dashDarkMat);
      aPillar.position.set(side * (cabinW * 0.44), dashY + 0.46, dashZ - 0.12);
      aPillar.rotation.x = -0.68;
      aPillar.rotation.z = side * 0.24;
      cockpitGroup.add(aPillar);
    });

    // Upper windshield headliner header strip
    const header = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.9, 0.09, 0.18), dashDarkMat);
    header.position.set(0, dashY + 0.62, dashZ - 0.34);
    cockpitGroup.add(header);

    // Top-center interior rearview mirror (iconic yt_3.jpg framing!)
    const rvmStem = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.075, 0.025), dashDarkMat);
    rvmStem.position.set(0, dashY + 0.57, dashZ - 0.32);
    cockpitGroup.add(rvmStem);
    const rvmHousing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.078, 0.032), dashDarkMat);
    rvmHousing.position.set(0, dashY + 0.53, dashZ - 0.32);
    cockpitGroup.add(rvmHousing);
    const rvmGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.255, 0.06),
      new THREE.MeshStandardMaterial({
        color: 0x7c93a3,
        roughness: 0.12,
        metalness: 0.85,
        envMapIntensity: 0.9,
      })
    );
    rvmGlass.rotation.y = Math.PI;
    rvmGlass.position.set(0, dashY + 0.53, dashZ - 0.338);
    cockpitGroup.add(rvmGlass);

    // Live illuminated canvas instrument cluster inside binnacle
    const clusterCanvas = document.createElement('canvas');
    clusterCanvas.width = 512;
    clusterCanvas.height = 192;
    const cctx = clusterCanvas.getContext('2d')!;
    const clusterTex = new THREE.CanvasTexture(clusterCanvas);
    clusterTex.colorSpace = THREE.SRGBColorSpace;
    const drawCluster = (speedKmh: number, rpmRatio: number, gearLabel: string) => {
      cctx.fillStyle = '#090c10';
      cctx.fillRect(0, 0, 512, 192);
      // Left analog speedometer arc (pulled inward so rim never clips digits)
      const spNorm = Math.min(1, Math.max(0, speedKmh / 220));
      cctx.strokeStyle = 'rgba(190,210,225,0.22)';
      cctx.lineWidth = 9;
      cctx.beginPath();
      cctx.arc(136, 102, 52, Math.PI * 0.78, Math.PI * 2.22);
      cctx.stroke();
      cctx.strokeStyle = '#eef4f8';
      cctx.lineWidth = 8;
      cctx.beginPath();
      cctx.arc(136, 102, 52, Math.PI * 0.78, Math.PI * (0.78 + spNorm * 1.44));
      cctx.stroke();
      // Digital speed readout inside left dial
      cctx.fillStyle = '#f5f7fa';
      cctx.font = 'bold 38px ui-monospace, monospace';
      cctx.textAlign = 'center';
      cctx.fillText(Math.round(speedKmh).toString(), 136, 106);
      cctx.fillStyle = 'rgba(210,222,232,0.72)';
      cctx.font = '13px ui-monospace, monospace';
      cctx.fillText('KM/H', 136, 129);
      // Right analog tachometer arc
      cctx.strokeStyle = 'rgba(190,210,225,0.22)';
      cctx.lineWidth = 9;
      cctx.beginPath();
      cctx.arc(376, 102, 52, Math.PI * 0.78, Math.PI * 2.22);
      cctx.stroke();
      cctx.strokeStyle = rpmRatio > 0.85 ? '#f87171' : '#e5c158';
      cctx.lineWidth = 8;
      cctx.beginPath();
      cctx.arc(376, 102, 52, Math.PI * 0.78, Math.PI * (0.78 + Math.min(1, Math.max(0.06, rpmRatio)) * 1.44));
      cctx.stroke();
      // Gear readout inside right dial
      cctx.fillStyle = '#f5f7fa';
      cctx.font = 'bold 42px ui-monospace, monospace';
      cctx.fillText(gearLabel, 376, 110);
      cctx.fillStyle = 'rgba(210,222,232,0.72)';
      cctx.font = '13px ui-monospace, monospace';
      cctx.fillText('GEAR', 376, 132);
      // Center minimal RPM bar & road info
      cctx.fillStyle = 'rgba(210,222,232,0.58)';
      cctx.font = '14px ui-monospace, monospace';
      cctx.fillText('FAST ROADS', 256, 74);
      cctx.fillStyle = 'rgba(255,255,255,0.16)';
      cctx.fillRect(216, 102, 80, 7);
      cctx.fillStyle = rpmRatio > 0.85 ? '#f87171' : '#f3f4f6';
      cctx.fillRect(216, 102, Math.max(4, Math.min(80, rpmRatio * 80)), 7);
      clusterTex.needsUpdate = true;
    };
    drawCluster(0, 0.12, '1');
    const clusterScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.114),
      new THREE.MeshBasicMaterial({ map: clusterTex })
    );
    clusterScreen.rotation.y = Math.PI;
    clusterScreen.position.set(driverX, dashY + 0.21, dashZ - 0.175);
    cockpitGroup.add(clusterScreen);

    // Sculpted 3-spoke brushed-silver steering wheel matching yt_3.jpg (full circle clear above floor!)
    const swRing = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.018, 12, 36), dashDarkMat);
    steeringWheel.add(swRing);
    // Horizontal twin brushed-silver spokes
    const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.038, 0.02), spokeSilverMat);
    steeringWheel.add(spokeH);
    // Lower vertical brushed-silver spoke
    const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.148, 0.02), spokeSilverMat);
    spokeV.position.set(0, -0.072, 0);
    steeringWheel.add(spokeV);
    // Central circular airbag hub with silver badge ring
    const swHub = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.034, 20), dashDarkMat);
    swHub.rotation.x = Math.PI * 0.5;
    steeringWheel.add(swHub);
    const swEmblem = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.004, 8, 18), spokeSilverMat);
    swEmblem.position.set(0, 0, -0.02);
    steeringWheel.add(swEmblem);
    steeringWheel.position.set(driverX, dashY + 0.155, dashZ - 0.34);
    steeringWheel.rotation.x = -0.22;
    cockpitGroup.add(steeringWheel);

    // Wire updateCluster hook to this build
    updateClusterFn = drawCluster;

    // 4-Corner Independently Articulated Wheels [FL=0, FR=1, RL=2, RR=3]
    // Flush inside sculpted circular wheel arches with real suspension, Ackermann steer, camber & independent spin!
    const halfTrack =
      vehicleId === 'coupe'
        ? spec.width * 0.5 - wheelWidth * 0.42
        : spec.width * 0.46 - wheelWidth * 0.2;
    const frontAxleZ = spec.wheelbase * 0.5;
    const rearAxleZ = -spec.wheelbase * 0.5;

    const cornerDefs: Array<{ ci: 0 | 1 | 2 | 3; x: number; z: number; w: number }> = [
      { ci: 0, x: halfTrack, z: frontAxleZ, w: wheelWidth },
      { ci: 1, x: -halfTrack, z: frontAxleZ, w: wheelWidth },
      { ci: 2, x: halfTrack, z: rearAxleZ, w: wheelWidth * (vehicleId === 'coupe' ? 1.06 : 1.1) },
      { ci: 3, x: -halfTrack, z: rearAxleZ, w: wheelWidth * (vehicleId === 'coupe' ? 1.06 : 1.1) },
    ];

    for (const def of cornerDefs) {
      const corner = createWheelCornerRig(
        def.ci,
        def.x,
        wRad,
        def.z,
        wRad,
        def.w,
        customization.wheelStyle,
        tireMaterial,
        rimSilverMaterial,
        rimDarkMaterial,
        rotorMaterial,
        caliperMaterial
      );
      root.add(corner.root);
      wheelCorners.push(corner);
      if (def.ci < 2) {
        frontWheels.push(corner.steerPivot);
      }
      wheelMeshes.push(corner.spinPivot);
    }
  }

  // Forward SpotLight headlights
  const headlightBeams: THREE.SpotLight[] = [];
  const headlightTargets: THREE.Object3D[] = [];
  const beamSides = vehicleId === 'motorcycle' ? [0] : [-spec.width * 0.34, spec.width * 0.34];
  beamSides.forEach((sx) => {
    const beam = new THREE.SpotLight(0xfff1cf, 0, 75, Math.PI / 5.4, 0.55, 1.4);
    beam.position.set(sx, spec.height * 0.42 + wRad * 0.38, spec.length * 0.48);
    const target = new THREE.Object3D();
    target.position.set(sx * 0.5, -0.4, spec.length * 0.5 + 28);
    beam.target = target;
    body.add(beam);
    body.add(target);
    headlightBeams.push(beam);
    headlightTargets.push(target);
  });

  const dispose = () => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  };

  return {
    root,
    body,
    wheelCorners,
    frontWheels,
    wheelMeshes,
    steeringWheel,
    headlightMeshes,
    brakeLightMeshes,
    headlightBeams,
    headlightTargets,
    paintMaterial,
    brakeLightMaterial,
    headlightMaterial,
    cockpitGroup,
    cabinGlassMesh,
    contactShadowMesh,
    updateCluster: updateClusterFn,
    dispose,
  };
}
