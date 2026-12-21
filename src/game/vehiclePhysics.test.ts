/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRoadCollision,
  ObstacleRegistry,
  resolveVehicleObstacleCollisions,
} from './CollisionSystem';
import { ProceduralRoadWorld } from './roadMath';
import {
  computeAckermannAngles,
  createInitialVehicleState,
  pacejkaMagicFormula,
  stepVehiclePhysics,
  type PhysicsConfig,
} from './vehiclePhysics';
import { DEFAULT_SETTINGS, VEHICLE_SPECS } from './types';
import { computeWeightTransfer, GRAVITY_MS2 } from './WeightTransfer';

function makeConfig(vehicleId: keyof typeof VEHICLE_SPECS = 'coupe'): PhysicsConfig {
  return {
    spec: VEHICLE_SPECS[vehicleId],
    customization: { ...DEFAULT_SETTINGS.customization },
    absEnabled: true,
    steeringSensitivity: 1.0,
    autodriveMode: 'off',
    cruiseSpeedKmh: 95,
    weather: 'clear',
  };
}

test('vehicle accelerates smoothly under throttle and shifts gears up', () => {
  const world = new ProceduralRoadWorld('PHYS-1', 'green_hills', 'highway', 10);
  const state = createInitialVehicleState(world);
  const cfg = makeConfig('sports_car');

  for (let i = 0; i < 120 * 6; i++) {
    stepVehiclePhysics(
      state,
      { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false },
      cfg,
      world,
      1 / 120
    );
  }

  assert.ok(state.vx > 30, `Expected sports car > 30 m/s after 6s, got ${state.vx}`);
  assert.ok(state.gear >= 2, `Expected upshift beyond gear 1, got gear ${state.gear}`);
  assert.ok(state.distanceMeters > 80);
});

test('braking brings moving vehicle cleanly to zero without reversing immediately', () => {
  const world = new ProceduralRoadWorld('PHYS-2', 'green_hills', 'highway', 10);
  const state = createInitialVehicleState(world);
  state.vx = 25;
  const cfg = makeConfig('sedan');

  for (let i = 0; i < 120 * 2.8; i++) {
    stepVehiclePhysics(
      state,
      { throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false },
      cfg,
      world,
      1 / 120
    );
  }

  assert.ok(state.vx <= 0.1 && state.vx >= -0.01, `Expected stopped near 0, got ${state.vx}`);
});

test('supercar accelerates faster than bus under identical throttle', () => {
  const w1 = new ProceduralRoadWorld('PHYS-3', 'green_hills', 'highway', 10);
  const w2 = new ProceduralRoadWorld('PHYS-3', 'green_hills', 'highway', 10);
  const sSuper = createInitialVehicleState(w1);
  const sBus = createInitialVehicleState(w2);

  for (let i = 0; i < 120 * 4; i++) {
    stepVehiclePhysics(
      sSuper,
      { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false },
      makeConfig('supercar'),
      w1,
      1 / 120
    );
    stepVehiclePhysics(
      sBus,
      { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false },
      makeConfig('bus'),
      w2,
      1 / 120
    );
  }

  assert.ok(
    sSuper.vx > sBus.vx * 2,
    `Supercar (${sSuper.vx}) should significantly out-accelerate bus (${sBus.vx})`
  );
});

test('full autodrive maintains speed and stays on the road through curves', () => {
  const world = new ProceduralRoadWorld('AUTO-1', 'green_hills', 'winding', 9.5);
  const state = createInitialVehicleState(world);
  const cfg: PhysicsConfig = {
    ...makeConfig('coupe'),
    autodriveMode: 'full',
    cruiseSpeedKmh: 75,
  };

  for (let i = 0; i < 120 * 14; i++) {
    stepVehiclePhysics(
      state,
      { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false },
      cfg,
      world,
      1 / 120
    );
  }

  assert.ok(state.vx > 12, `Expected autodrive moving, got ${state.vx} m/s`);
  assert.ok(
    Math.abs(state.lateralOffset) < 6.0,
    `Expected autodrive on road, lateralOffset=${state.lateralOffset}`
  );
});

test('computeWeightTransfer obeys SI equations and stays non-negative under extremes', () => {
  const mass = 1400;
  const staticLoad = computeWeightTransfer({
    massKg: mass,
    wheelbaseM: 2.8,
    cgHeightM: 0.5,
    longAccelMs2: 0,
    frontStaticRatio: 0.5,
  });
  assert.ok(Math.abs(staticLoad.frontLoadN - staticLoad.rearLoadN) < 1e-6);
  assert.ok(Math.abs(staticLoad.totalWeightN - mass * GRAVITY_MS2) < 1e-6);

  const accel = computeWeightTransfer({
    massKg: mass,
    wheelbaseM: 2.8,
    cgHeightM: 0.5,
    longAccelMs2: 6.0,
    frontStaticRatio: 0.5,
  });
  assert.ok(accel.rearLoadN > accel.frontLoadN, 'Acceleration must shift load rearward');

  const brake = computeWeightTransfer({
    massKg: mass,
    wheelbaseM: 2.8,
    cgHeightM: 0.5,
    longAccelMs2: -8.0,
    frontStaticRatio: 0.5,
  });
  assert.ok(brake.frontLoadN > brake.rearLoadN, 'Braking must shift load forward');

  const extreme = computeWeightTransfer({
    massKg: mass,
    wheelbaseM: 2.0,
    cgHeightM: 1.5,
    longAccelMs2: -40.0,
  });
  assert.ok(extreme.rearLoadN > 0, 'Axle load must be clamped non-negative');
});

test('evaluateRoadCollision distinguishes asphalt, shoulder, and off-road surfaces', () => {
  const world = new ProceduralRoadWorld('COLL-1', 'green_hills', 'highway', 8.4);
  const s = world.sampleAt(120);
  const hrx = -Math.cos(s.heading);
  const hrz = Math.sin(s.heading);

  const onRoad = evaluateRoadCollision(world, s.x, s.z, 120, 1.0);
  assert.equal(onRoad.onAsphalt, true);
  assert.equal(onRoad.offRoad, false);
  assert.equal(onRoad.rollingResistanceMult, 1.0);

  const shoulder = evaluateRoadCollision(world, s.x + hrx * 5.1, s.z + hrz * 5.1, 120, 1.0);
  assert.equal(shoulder.onShoulder, true);
  assert.ok(shoulder.gripMult < 1.0 && shoulder.rollingResistanceMult > 1.0);

  const offRoad = evaluateRoadCollision(world, s.x + hrx * 12.0, s.z + hrz * 12.0, 120, 1.0);
  assert.equal(offRoad.offRoad, true);
  assert.ok(offRoad.gripMult < shoulder.gripMult);
});

test('computeAckermannAngles turns inside front wheel sharper than outside wheel', () => {
  const [z0, z1] = computeAckermannAngles(0, 2.68, 1.56);
  assert.equal(z0, 0);
  assert.equal(z1, 0);

  // Turning RIGHT (+steer): FR [1] is inside wheel, FL [0] is outside
  const [flR, frR] = computeAckermannAngles(0.35, 2.68, 1.56);
  assert.ok(frR > flR && flR > 0, `Right turn expected FR(${frR}) > FL(${flR}) > 0`);

  // Turning LEFT (-steer): FL [0] is inside wheel, FR [1] is outside
  const [flL, frL] = computeAckermannAngles(-0.35, 2.68, 1.56);
  assert.ok(Math.abs(flL) > Math.abs(frL) && flL < 0, `Left turn expected |FL(${flL})| > |FR(${frL})|`);
});

test('pacejkaMagicFormula is zero at origin, antisymmetric, and bounded by peak D', () => {
  assert.equal(pacejkaMagicFormula(0, 10, 1.5, 1000, 0.8), 0);
  const pos = pacejkaMagicFormula(0.08, 10, 1.5, 1000, 0.8);
  const neg = pacejkaMagicFormula(-0.08, 10, 1.5, 1000, 0.8);
  assert.ok(Math.abs(pos + neg) < 1e-6, 'Pacejka must be antisymmetric');
  assert.ok(pos > 0 && pos <= 1000.01);
});

test('hard right turn transfers load to left tires and rolls body outward', () => {
  const world = new ProceduralRoadWorld('ROLL-1', 'green_hills', 'highway', 12);
  const state = createInitialVehicleState(world);
  state.vx = 28;
  const cfg = makeConfig('coupe');

  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(
      state,
      { throttle: 0.4, brake: 0, steer: 0.9, handbrake: false, boost: false },
      cfg,
      world,
      1 / 120
    );
  }

  assert.ok(state.yawRate < 0, `Expected rightward negative yawRate, got ${state.yawRate}`);
  assert.ok(
    state.wheelLoadN[0] > state.wheelLoadN[1] && state.wheelLoadN[2] > state.wheelLoadN[3],
    `Expected left tires [0,2] loaded heavier than right [1,3]: ${state.wheelLoadN}`
  );
  assert.ok(state.suspRoll < 0, `Expected outward left roll (< 0), got ${state.suspRoll}`);
  assert.ok(
    state.wheelSteerAngle[1] > state.wheelSteerAngle[0],
    `Expected right inside wheel steer > left outside wheel steer`
  );
});

test('braking dives nose and transfers load forward while acceleration squats rear', () => {
  const world = new ProceduralRoadWorld('PITCH-1', 'green_hills', 'highway', 12);
  const sAccel = createInitialVehicleState(world);
  const sBrake = createInitialVehicleState(world);
  sBrake.vx = 28;
  const cfg = makeConfig('coupe');

  for (let i = 0; i < 45; i++) {
    stepVehiclePhysics(
      sAccel,
      { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false },
      cfg,
      world,
      1 / 120
    );
    stepVehiclePhysics(
      sBrake,
      { throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false },
      cfg,
      world,
      1 / 120
    );
  }

  assert.ok(sAccel.suspPitch > 0, `Expected rear squat (suspPitch > 0), got ${sAccel.suspPitch}`);
  assert.ok(sBrake.suspPitch < 0, `Expected nose dive (suspPitch < 0), got ${sBrake.suspPitch}`);
  assert.ok(
    sBrake.wheelLoadN[0] + sBrake.wheelLoadN[1] > sBrake.wheelLoadN[2] + sBrake.wheelLoadN[3],
    'Braking must load front axle heavier than rear'
  );
  assert.ok(
    sAccel.wheelSpin.every((ang) => ang > 0),
    'All four wheels must spin forward under acceleration'
  );
});

test('handbrake locks rear wheels while front wheels remain rotating', () => {
  const world = new ProceduralRoadWorld('HB-1', 'green_hills', 'highway', 12);
  const state = createInitialVehicleState(world);
  state.vx = 24;
  state.wheelOmega = [72, 72, 72, 72];
  const cfg = makeConfig('coupe');

  for (let i = 0; i < 36; i++) {
    stepVehiclePhysics(
      state,
      { throttle: 0, brake: 0, steer: 0, handbrake: true, boost: false },
      cfg,
      world,
      1 / 120
    );
  }

  assert.ok(
    state.wheelOmega[2] < 2 && state.wheelOmega[3] < 2,
    `Expected rear wheels locked near 0 rad/s, got ${state.wheelOmega[2]}, ${state.wheelOmega[3]}`
  );
  assert.ok(
    state.wheelOmega[0] > 30 && state.wheelOmega[1] > 30,
    `Expected front wheels still rotating, got ${state.wheelOmega[0]}, ${state.wheelOmega[1]}`
  );
});

test('head-on tree collision stops vehicle before trunk and triggers recoil impulse', () => {
  const world = new ProceduralRoadWorld('TREE-1', 'green_hills', 'highway', 12);
  const state = createInitialVehicleState(world);
  state.vx = 20;

  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  const treeX = state.x + sinH * 3.0;
  const treeZ = state.z + cosH * 3.0;
  const obs = new ObstacleRegistry();
  obs.setChunk(0, {
    circles: [{ kind: 'tree', x: treeX, z: treeZ, radius: 0.35 }],
    segments: [],
  });

  let sawTreeHit = false;
  let minDistToTree = Infinity;
  const cfg = makeConfig('coupe');
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(
      state,
      { throttle: 0.2, brake: 0, steer: 0, handbrake: false, boost: false },
      cfg,
      world,
      1 / 120,
      obs
    );
    if (state.impactType === 'tree' && state.impactIntensity > 0) {
      sawTreeHit = true;
    }
    const dist = Math.hypot(state.x - treeX, state.z - treeZ);
    if (dist < minDistToTree) minDistToTree = dist;
  }

  assert.equal(sawTreeHit, true, 'Expected tree collision event');
  assert.ok(state.vx < 6, `Expected significant speed loss on head-on tree hit, got ${state.vx} m/s`);
  assert.ok(
    minDistToTree >= 1.9,
    `Car must never tunnel into trunk center (minDist=${minDistToTree.toFixed(2)}m)`
  );
});

test('off-center glancing tree hit imparts realistic rotational yaw kick', () => {
  const obs = new ObstacleRegistry();
  // Car at origin facing +Z (heading=0), tree just off the front-right bumper edge
  obs.setChunk(0, {
    circles: [{ kind: 'tree', x: -0.78, z: 2.1, radius: 0.32 }],
    segments: [],
  });

  const rb = {
    x: 0,
    z: 0,
    heading: 0,
    vx: 18,
    vz: 0,
    yawRate: 0,
    massKg: 1420,
    yawInertia: 2600,
    width: 1.88,
    length: 4.46,
  };
  const ev = resolveVehicleObstacleCollisions(rb, obs);

  assert.equal(ev.hit, true);
  assert.equal(ev.type, 'tree');
  assert.ok(ev.intensity > 0.2, `Expected strong impact intensity, got ${ev.intensity}`);
  assert.ok(rb.vx < 18, `Expected forward speed reduced, got ${rb.vx}`);
  // Round trunk on the right pushes front bumper strongly leftward (+X), deflecting nose left (yawRate > 0)
  assert.ok(
    Math.abs(rb.yawRate) > 0.5,
    `Expected strong rotational yaw deflection on off-center hit, got ${rb.yawRate}`
  );
});

test('dry-stone wall segment prevents tunneling and reflects lateral velocity', () => {
  const obs = new ObstacleRegistry();
  // Wall running straight along +Z at x = +1.1 (left side of car facing +Z)
  obs.setChunk(0, {
    circles: [],
    segments: [{ kind: 'wall', ax: 1.1, az: -30, bx: 1.1, bz: 30, halfWidth: 0.34 }],
  });

  const rb = {
    x: 0.1,
    z: 0,
    heading: 0,
    vx: 14,
    vz: -8, // Moving strongly LEFT (+X) into the wall!
    yawRate: 0,
    massKg: 1420,
    yawInertia: 2600,
    width: 1.88,
    length: 4.46,
  };
  const ev = resolveVehicleObstacleCollisions(rb, obs);

  assert.equal(ev.hit, true);
  assert.equal(ev.type, 'wall');
  assert.ok(
    rb.x <= 1.1 - 0.34 - rb.width * 0.46 + 0.02,
    `Car must be pushed cleanly outside wall thickness, got x=${rb.x}`
  );
  assert.ok(rb.vz >= 0, `Wall must bounce lateral velocity back toward road, got vz=${rb.vz}`);
  assert.ok(rb.vx < 14 && rb.vx > 6, `Scraping wall should slow car without instant freeze, got vx=${rb.vx}`);
});

test('steel W-beam guardrail deflects car cleanly with lower friction than stone wall', () => {
  const makeRailBody = (kind: 'rail' | 'fence' | 'wall') => {
    const obs = new ObstacleRegistry();
    obs.setChunk(0, {
      circles: [],
      segments: [{ kind, ax: -1.1, az: -30, bx: -1.1, bz: 30, halfWidth: 0.24 }],
    });
    const rb = {
      x: -0.2,
      z: 0,
      heading: 0,
      vx: 20,
      vz: 10, // Sliding strongly RIGHT (-X) into barrier
      yawRate: 0,
      massKg: 1420,
      yawInertia: 2600,
      width: 1.88,
      length: 4.46,
    };
    const ev = resolveVehicleObstacleCollisions(rb, obs);
    return { rb, ev };
  };

  const rail = makeRailBody('rail');
  const fence = makeRailBody('fence');
  const wall = makeRailBody('wall');

  assert.equal(rail.ev.hit, true);
  assert.equal(rail.ev.type, 'rail');
  assert.equal(fence.ev.hit, true);
  assert.equal(fence.ev.type, 'fence');
  assert.ok(rail.rb.x >= -1.1 + 0.24 + rail.rb.width * 0.46 - 0.02);
  assert.ok(fence.rb.x >= -1.1 + 0.24 + fence.rb.width * 0.46 - 0.02);
  assert.ok(rail.rb.vz < 0, 'Guardrail must bounce car back toward asphalt');
  assert.ok(fence.rb.vz < 0, 'Wooden fence must bounce car back toward asphalt');
  assert.ok(
    rail.rb.vx > fence.rb.vx && fence.rb.vx > wall.rb.vx,
    `Expected rail (${rail.rb.vx.toFixed(2)}) > fence (${fence.rb.vx.toFixed(2)}) > wall (${wall.rb.vx.toFixed(2)})`
  );
});

