/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  evaluateRoadCollision,
  type ObstacleKind,
  type ObstacleRegistry,
  resolveVehicleObstacleCollisions,
} from './CollisionSystem';
import { clamp } from './noise';
import type { ProceduralRoadWorld } from './roadMath';
import {
  type AutodriveModeId,
  type VehicleCustomization,
  type VehicleSpec,
  type WeatherId,
} from './types';
import { computeWeightTransfer, GRAVITY_MS2 } from './WeightTransfer';

export const GRAVITY = GRAVITY_MS2;
export const AIR_DENSITY = 1.225;

// Corner index order: Front-Left, Front-Right, Rear-Left, Rear-Right
export type WheelTuple = [number, number, number, number];
export type WheelBoolTuple = [boolean, boolean, boolean, boolean];

export interface ControlInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  boost: boolean;
}

export interface PhysicsConfig {
  spec: VehicleSpec;
  customization: VehicleCustomization;
  absEnabled: boolean;
  steeringSensitivity: number;
  autodriveMode: AutodriveModeId;
  cruiseSpeedKmh: number;
  weather: WeatherId;
}

export interface VehicleState {
  // World position (metres) & orientation (rad)
  x: number;
  y: number;
  z: number;
  heading: number; // Yaw (rad), forward = (sin(heading), cos(heading))
  pitch: number; // Road pitch + suspension pitch (rad)
  roll: number; // Road bank + suspension roll (rad)

  // Local body velocity (m/s) & acceleration (m/s²)
  vx: number; // Forward speed (+ forward, - reverse)
  vy: number; // Vertical velocity
  vz: number; // Lateral slip velocity (+ right, - left)
  ax: number; // Longitudinal acceleration (m/s²)
  ay: number; // Lateral acceleration (+ right, m/s²)
  yawRate: number; // rad/s (positive turns left, negative turns right)

  // Drivetrain
  rpm: number;
  gear: number; // -1 = reverse, 0 = neutral, 1..N = forward gears
  shiftTimer: number; // Seconds left in gear shift cut
  reverseHoldTimer: number; // Wait time at standstill before engaging reverse
  throttleActual: number;
  brakeActual: number;
  steerAngle: number; // Center virtual front steer angle (rad, + right)
  steerInputSmoothed: number; // -1..1

  // True 4-corner independent wheel & suspension state [FL, FR, RL, RR]
  wheelOmega: WheelTuple; // Angular spin velocity (rad/s)
  wheelSpin: WheelTuple; // Cumulative wheel rotation angle (rad)
  wheelSteerAngle: WheelTuple; // Ackermann per-wheel steer angle (rad, + right)
  wheelLoadN: WheelTuple; // Dynamic normal load Fz on contact patch (N)
  wheelCompression: WheelTuple; // Suspension vertical travel (m, + compressed up)
  wheelCompVel: WheelTuple; // Damper velocity (m/s)
  wheelCamber: WheelTuple; // Dynamic camber (rad)
  wheelSlipRatio: WheelTuple; // Longitudinal slip ratio κ
  wheelSlipAngle: WheelTuple; // Lateral slip angle α (rad)
  wheelAbsActive: WheelBoolTuple; // Per-corner ABS pulsing
  wheelOffRoad: WheelBoolTuple; // Per-corner grass/shoulder contact

  // Suspension body dynamics (weight transfer dive, squat, roll, heave)
  suspPitch: number;
  suspPitchVel: number;
  suspRoll: number;
  suspRollVel: number;
  suspHeave: number;
  suspHeaveVel: number;

  // Aggregate telemetry compatibility
  slipAngleFront: number;
  slipAngleRear: number;
  slipRatio: number;
  absActive: boolean;
  offRoad: boolean;
  lateralOffset: number; // From road center (m)
  roadS: number; // Closest arc-length distance (m)
  distanceMeters: number; // Total driven distance (m)

  // Boost
  boostCharge: number; // 0..1
  boosting: boolean;

  // Last rigid-body obstacle impact (reset each physics tick)
  impactIntensity: number; // 0..1
  impactType: ObstacleKind;
}

function getWeatherGripMultiplier(weather: WeatherId): number {
  switch (weather) {
    case 'rain':
      return 0.84;
    case 'heavy_rain':
      return 0.72;
    case 'snow':
      return 0.6;
    case 'fog':
      return 0.94;
    default:
      return 1.0;
  }
}

/**
 * Pure Pacejka Magic Formula curve:
 *   y(x) = D * sin(C * atan(B * x - E * (B * x - atan(B * x))))
 */
export function pacejkaMagicFormula(
  x: number,
  B: number,
  C: number,
  D: number,
  E: number
): number {
  const bx = B * x;
  return D * Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

/**
 * Computes true Ackermann steering angles [FL, FR] from central steer angle δ (+ right).
 * Inside wheel turns sharper than outside wheel to match instantaneous turn center.
 */
export function computeAckermannAngles(
  centerSteerRad: number,
  wheelbaseM: number,
  trackWidthM: number
): [number, number] {
  const absDelta = Math.abs(centerSteerRad);
  if (absDelta < 0.0005) return [0, 0];

  const turnRadius = wheelbaseM / Math.tan(absDelta);
  const halfTrack = trackWidthM * 0.5;
  const inner = Math.atan(wheelbaseM / Math.max(0.6, turnRadius - halfTrack));
  const outer = Math.atan(wheelbaseM / (turnRadius + halfTrack));

  if (centerSteerRad > 0) {
    // Turning RIGHT -> FR (right) is inside wheel
    return [outer, inner];
  }
  // Turning LEFT -> FL (left) is inside wheel
  return [-inner, -outer];
}

/**
 * Normalizes engine torque curve (0.58 to 1.0) across idle..redline RPM.
 */
export function sampleTorqueCurve(rpm: number, spec: VehicleSpec): number {
  const norm = clamp(
    (rpm - spec.idleRpm) / Math.max(100, spec.redlineRpm - spec.idleRpm),
    0,
    1.05
  );
  const peakNorm = clamp(
    (spec.peakTorqueRpm - spec.idleRpm) /
      Math.max(100, spec.redlineRpm - spec.idleRpm),
    0.2,
    0.85
  );
  const dist = (norm - peakNorm) / (norm < peakNorm ? peakNorm : 1 - peakNorm);
  const curve = 1 - 0.34 * dist * dist;
  return clamp(curve, 0.54, 1.0);
}

export function createInitialVehicleState(world: ProceduralRoadWorld): VehicleState {
  const startS = 18;
  const sample = world.sampleAt(startS);
  const laneOffset = sample.width * 0.22;
  const htx = Math.sin(sample.heading);
  const htz = Math.cos(sample.heading);
  const hrx = -htz;
  const hrz = htx;

  return {
    x: sample.x + hrx * laneOffset,
    y: sample.y - Math.sin(sample.bank) * laneOffset,
    z: sample.z + hrz * laneOffset,
    heading: sample.heading,
    pitch: Math.asin(clamp(sample.ty, -0.5, 0.5)),
    roll: sample.bank,
    vx: 0,
    vy: 0,
    vz: 0,
    ax: 0,
    ay: 0,
    yawRate: 0,
    rpm: 820,
    gear: 1,
    shiftTimer: 0,
    reverseHoldTimer: 0,
    throttleActual: 0,
    brakeActual: 0,
    steerAngle: 0,
    steerInputSmoothed: 0,
    wheelOmega: [0, 0, 0, 0],
    wheelSpin: [0, 0, 0, 0],
    wheelSteerAngle: [0, 0, 0, 0],
    wheelLoadN: [3500, 3500, 3500, 3500],
    wheelCompression: [0, 0, 0, 0],
    wheelCompVel: [0, 0, 0, 0],
    wheelCamber: [-0.015, -0.015, -0.022, -0.022],
    wheelSlipRatio: [0, 0, 0, 0],
    wheelSlipAngle: [0, 0, 0, 0],
    wheelAbsActive: [false, false, false, false],
    wheelOffRoad: [false, false, false, false],
    suspPitch: 0,
    suspPitchVel: 0,
    suspRoll: 0,
    suspRollVel: 0,
    suspHeave: 0,
    suspHeaveVel: 0,
    slipAngleFront: 0,
    slipAngleRear: 0,
    slipRatio: 0,
    absActive: false,
    offRoad: false,
    lateralOffset: laneOffset,
    roadS: startS,
    distanceMeters: 0,
    boostCharge: 1.0,
    boosting: false,
    impactIntensity: 0,
    impactType: 'none',
  };
}

export function resetVehicleToRoad(state: VehicleState, world: ProceduralRoadWorld): void {
  const sample = world.sampleAt(Math.max(12, state.roadS));
  const laneOffset = sample.width * 0.2;
  const htx = Math.sin(sample.heading);
  const htz = Math.cos(sample.heading);
  const hrx = -htz;
  const hrz = htx;

  state.x = sample.x + hrx * laneOffset;
  state.y = sample.y - Math.sin(sample.bank) * laneOffset;
  state.z = sample.z + hrz * laneOffset;
  state.heading = sample.heading;
  state.pitch = Math.asin(clamp(sample.ty, -0.5, 0.5));
  state.roll = sample.bank;
  state.vx = 0;
  state.vy = 0;
  state.vz = 0;
  state.ax = 0;
  state.ay = 0;
  state.yawRate = 0;
  state.steerAngle = 0;
  state.steerInputSmoothed = 0;
  state.wheelOmega = [0, 0, 0, 0];
  state.wheelSteerAngle = [0, 0, 0, 0];
  state.wheelCompression = [0, 0, 0, 0];
  state.wheelCompVel = [0, 0, 0, 0];
  state.wheelSlipRatio = [0, 0, 0, 0];
  state.wheelSlipAngle = [0, 0, 0, 0];
  state.wheelAbsActive = [false, false, false, false];
  state.wheelOffRoad = [false, false, false, false];
  state.gear = 1;
  state.shiftTimer = 0;
  state.reverseHoldTimer = 0;
  state.suspPitch = 0;
  state.suspPitchVel = 0;
  state.suspRoll = 0;
  state.suspRollVel = 0;
  state.suspHeave = 0;
  state.suspHeaveVel = 0;
  state.slipAngleFront = 0;
  state.slipAngleRear = 0;
  state.slipRatio = 0;
  state.absActive = false;
  state.offRoad = false;
  state.lateralOffset = laneOffset;
  state.impactIntensity = 0;
  state.impactType = 'none';
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Pure lookahead autodrive steering helper following the right-hand scenic lane.
 */
export function computeAutodriveSteer(
  state: VehicleState,
  world: ProceduralRoadWorld
): number {
  const speed = Math.abs(state.vx);
  const lookAheadDist = clamp(12 + speed * 0.65, 14, 48);
  const targetSample = world.sampleAt(state.roadS + lookAheadDist);
  const targetLaneOffset = targetSample.width * 0.2;

  const htx = Math.sin(targetSample.heading);
  const htz = Math.cos(targetSample.heading);
  const hrx = -htz;
  const hrz = htx;

  const tx = targetSample.x + hrx * targetLaneOffset;
  const tz = targetSample.z + hrz * targetLaneOffset;

  const dx = tx - state.x;
  const dz = tz - state.z;
  const desiredHeading = Math.atan2(dx, dz);
  const headingError = normalizeAngle(desiredHeading - state.heading);
  const curvatureFF = -targetSample.curvature * 14.0;
  return clamp(-headingError * 2.15 + curvatureFF, -1, 1);
}

/**
 * Fixed-timestep 4-corner rigid-body + independent suspension physics solver (120Hz ideal dt).
 * Models:
 *  - True combined longitudinal + lateral weight transfer across FL, FR, RL, RR
 *  - Front/rear anti-roll bar roll stiffness distribution
 *  - Real Ackermann front steering angles
 *  - Pacejka Magic Formula tires with combined-slip friction ellipse
 *  - Independent wheel angular velocities (real wheelspin, ABS pulsing, handbrake lockup)
 *  - Independent spring-damper corner compression & dynamic camber
 *  - Aerodynamic drag, downforce, rolling resistance, road banking & grade gravity
 */
export function stepVehiclePhysics(
  state: VehicleState,
  input: ControlInput,
  config: PhysicsConfig,
  world: ProceduralRoadWorld,
  dt: number,
  obstacles?: ObstacleRegistry
): void {
  const { spec, customization } = config;
  const stepDt = clamp(dt, 0.001, 0.05);
  state.impactIntensity = 0;
  state.impactType = 'none';

  const mass = spec.massKg;
  const wheelRadius = spec.wheelRadius * clamp(customization.wheelSize, 0.85, 1.18);
  const finalDrive = spec.finalDrive / clamp(customization.transmissionTune, 0.85, 1.25);
  const engineMult = clamp(customization.engineTune, 0.7, 1.5);
  const suspStiffMult = spec.suspensionStiffness * clamp(customization.suspensionTune, 0.7, 1.4);
  const suspDampMult = spec.suspensionDamping * clamp(customization.suspensionTune, 0.7, 1.4);
  const handlingMult = clamp(customization.handlingTune, 0.7, 1.4);

  const halfL = spec.wheelbase * 0.5;
  const lf = spec.wheelbase * 0.48;
  const lr = spec.wheelbase * 0.52;
  const halfT = spec.trackWidth * 0.5;
  // Local frame: +Z forward, +Y up, +X left, -X right (matches right = (-cosH, 0, sinH))
  const cornerLocalX: WheelTuple = [halfT, -halfT, halfT, -halfT];
  const cornerLocalZ: WheelTuple = [lf, lf, -lr, -lr];

  // Rigid-body rotational inertias scaled to vehicle mass & dimensions (heavy realistic feel)
  const yawInertia =
    mass * (spec.wheelbase * spec.wheelbase * 0.25 + spec.trackWidth * spec.trackWidth * 0.2);

  // Road contact under chassis center
  const weatherGrip = getWeatherGripMultiplier(config.weather);
  const contact = evaluateRoadCollision(world, state.x, state.z, state.roadS, weatherGrip);
  const closest = contact.closest;
  state.roadS = closest.sample.s;
  state.lateralOffset = closest.signedOffset;
  const halfWidth = contact.halfRoadWidth;
  state.offRoad = contact.offRoad;

  // Autodrive overrides
  let rawThrottle = clamp(input.throttle, 0, 1);
  let rawBrake = clamp(input.brake, 0, 1);
  let rawSteer = clamp(input.steer, -1, 1);

  const useAutoSteer =
    config.autodriveMode === 'autosteer' || config.autodriveMode === 'full';
  const useAutoSpeed =
    config.autodriveMode === 'autospeed' || config.autodriveMode === 'full';

  if (useAutoSteer && Math.abs(rawSteer) < 0.08) {
    rawSteer = computeAutodriveSteer(state, world);
  }

  if (useAutoSpeed && rawThrottle < 0.05 && rawBrake < 0.05) {
    const aheadCurv = Math.abs(world.sampleAt(state.roadS + 34).curvature);
    const cornerLimit = clamp(1 - aheadCurv * 26, 0.45, 1.0);
    const targetMs = (config.cruiseSpeedKmh / 3.6) * cornerLimit;
    const speedErr = targetMs - state.vx;
    if (speedErr > 0.4) {
      rawThrottle = clamp(speedErr * 0.16, 0, 0.88);
    } else if (speedErr < -1.8) {
      rawBrake = clamp((-speedErr - 1.5) * 0.18, 0, 0.75);
    }
  }

  // Smooth pedal actuation (heavy hydraulic brake & progressive drive-by-wire throttle)
  state.throttleActual += (rawThrottle - state.throttleActual) * Math.min(1, stepDt * 7.8);
  state.brakeActual += (rawBrake - state.brakeActual) * Math.min(1, stepDt * 10.5);

  // Boost charge
  if (input.boost && state.boostCharge > 0.02 && state.vx > 0.5) {
    state.boosting = true;
    state.boostCharge = Math.max(0, state.boostCharge - stepDt * 0.28);
  } else {
    state.boosting = false;
    state.boostCharge = Math.min(1, state.boostCharge + stepDt * 0.11);
  }

  // Speed-sensitive steering rack with heavy self-aligning centering feel
  const speedAbs = Math.abs(state.vx);
  const speedFactor = clamp(1 - speedAbs / 82, 0.3, 1.0) * handlingMult;
  const maxSteerRad = (spec.maxSteerAngleDeg * Math.PI) / 180;
  const steerLerpRate = Math.abs(rawSteer) > 0.05 ? 6.2 * config.steeringSensitivity : 8.8;
  state.steerInputSmoothed +=
    (rawSteer - state.steerInputSmoothed) * Math.min(1, stepDt * steerLerpRate);
  state.steerAngle = state.steerInputSmoothed * maxSteerRad * speedFactor;

  // True Ackermann geometry per front corner [FL, FR, RL=0, RR=0]
  const [flSteer, frSteer] = computeAckermannAngles(
    state.steerAngle,
    spec.wheelbase,
    spec.trackWidth
  );
  state.wheelSteerAngle[0] = flSteer;
  state.wheelSteerAngle[1] = frSteer;
  state.wheelSteerAngle[2] = 0;
  state.wheelSteerAngle[3] = 0;

  // Automatic transmission with realistic shift cut & standstill reverse delay
  const numGears = spec.gearRatios.length;
  if (state.shiftTimer > 0) {
    state.shiftTimer = Math.max(0, state.shiftTimer - stepDt);
  }

  if (state.gear === -1) {
    if (state.vx > -0.6 && rawThrottle > 0.05 && rawBrake < 0.1) {
      state.gear = 1;
      state.reverseHoldTimer = 0;
    }
  } else if (Math.abs(state.vx) < 0.45 && rawBrake > 0.15 && rawThrottle < 0.05) {
    state.reverseHoldTimer += stepDt;
    if (state.reverseHoldTimer >= 1.8) {
      state.gear = -1;
    }
  } else {
    state.reverseHoldTimer = 0;
  }

  // Average driven wheel speed for realistic engine RPM coupling
  const drivenOmega = (state.wheelOmega[2] + state.wheelOmega[3]) * 0.5;
  let activeRatio = 0;
  if (state.gear > 0) {
    activeRatio = spec.gearRatios[Math.min(state.gear - 1, numGears - 1)] * finalDrive;
    const driveRpm = Math.abs((drivenOmega * activeRatio * 60) / (2 * Math.PI));
    const speedRpm = Math.abs(((state.vx / wheelRadius) * activeRatio * 60) / (2 * Math.PI));
    const targetRpm = Math.max(spec.idleRpm, driveRpm * 0.65 + speedRpm * 0.35);
    state.rpm += (targetRpm - state.rpm) * Math.min(1, stepDt * 13);

    if (state.shiftTimer <= 0) {
      const upshiftRpm = spec.redlineRpm * (state.throttleActual > 0.72 ? 0.93 : 0.74);
      const downshiftRpm = spec.redlineRpm * 0.34;
      if (state.rpm > upshiftRpm && state.gear < numGears) {
        state.gear += 1;
        state.shiftTimer = 0.14;
      } else if (state.rpm < downshiftRpm && state.gear > 1) {
        state.gear -= 1;
        state.shiftTimer = 0.1;
      }
    }
  } else if (state.gear === -1) {
    activeRatio = -spec.gearRatios[0] * finalDrive;
    const revRpm = Math.max(
      spec.idleRpm,
      Math.abs(((state.vx / wheelRadius) * activeRatio * 60) / (2 * Math.PI))
    );
    state.rpm += (revRpm - state.rpm) * Math.min(1, stepDt * 11);
  }
  state.rpm = clamp(state.rpm, spec.idleRpm, spec.redlineRpm * 1.03);

  // Engine torque delivered to rear/AWD drivetrain (split 30% front / 70% rear for poised GT balance)
  const shiftCut = state.shiftTimer > 0 ? 0.14 : 1.0;
  let totalDriveTorqueNm = 0;
  if (state.gear > 0) {
    const engineTorque =
      spec.peakTorqueNm *
      engineMult *
      sampleTorqueCurve(state.rpm, spec) *
      state.throttleActual *
      shiftCut;
    const powerLimitForce =
      state.vx > 2
        ? (spec.enginePowerKw * 1000 * engineMult * state.throttleActual) / state.vx
        : Infinity;
    const rawWheelTorque = Math.min(
      engineTorque * activeRatio * 0.88,
      powerLimitForce * wheelRadius
    );
    totalDriveTorqueNm = rawWheelTorque;
    // Engine braking off-throttle
    if (state.throttleActual < 0.04 && state.vx > 1.5) {
      totalDriveTorqueNm -= 0.062 * mass * wheelRadius * (state.rpm / spec.redlineRpm);
    }
  } else if (state.gear === -1) {
    const revTorque = spec.peakTorqueNm * 0.55 * engineMult * rawBrake;
    totalDriveTorqueNm = -revTorque * Math.abs(activeRatio) * 0.72;
    if (state.vx < -14) totalDriveTorqueNm = 0;
  }

  if (state.boosting) {
    totalDriveTorqueNm += mass * 4.4 * wheelRadius;
  }

  // Aerodynamic drag & subtle realistic downforce increasing stability at highway speeds
  const aeroDrag =
    0.5 * AIR_DENSITY * spec.dragCoeff * spec.frontalArea * state.vx * Math.abs(state.vx);
  const aeroDownforce =
    0.5 * AIR_DENSITY * 0.42 * spec.frontalArea * state.vx * state.vx;

  // Dynamic 4-corner normal loads from combined SI longitudinal + lateral weight transfer
  const axleLoads = computeWeightTransfer({
    massKg: mass,
    wheelbaseM: spec.wheelbase,
    cgHeightM: spec.cgHeight,
    longAccelMs2: state.ax,
    frontStaticRatio: 0.51,
  });
  const totalFrontN = axleLoads.frontLoadN + aeroDownforce * 0.42;
  const totalRearN = axleLoads.rearLoadN + aeroDownforce * 0.58;

  // Lateral load transfer (positive ay = accelerating rightward => shifts load LEFT onto FL & RL)
  const totalWeight = mass * GRAVITY + aeroDownforce;
  const latTransferN = (mass * state.ay * spec.cgHeight) / Math.max(0.4, spec.trackWidth);
  const frontRollShare = 0.54;
  const rearRollShare = 0.46;

  const minCornerLoad = 0.04 * totalWeight;
  const maxCornerLoad = 0.68 * totalWeight;
  state.wheelLoadN[0] = clamp(totalFrontN * 0.5 + latTransferN * frontRollShare, minCornerLoad, maxCornerLoad);
  state.wheelLoadN[1] = clamp(totalFrontN * 0.5 - latTransferN * frontRollShare, minCornerLoad, maxCornerLoad);
  state.wheelLoadN[2] = clamp(totalRearN * 0.5 + latTransferN * rearRollShare, minCornerLoad, maxCornerLoad);
  state.wheelLoadN[3] = clamp(totalRearN * 0.5 - latTransferN * rearRollShare, minCornerLoad, maxCornerLoad);

  // Per-corner torque split (front-bias braking 64/36, sporty AWD torque split 28/72)
  const driveShare: WheelTuple =
    spec.id === 'coupe' || spec.id === 'supercar' || spec.id === 'suv'
      ? [0.14, 0.14, 0.36, 0.36]
      : [0.22, 0.22, 0.28, 0.28];
  const brakeShare: WheelTuple = [0.3, 0.3, 0.2, 0.2];
  const baseBrakeTorqueTotal = state.gear !== -1 ? spec.brakeForceN * state.brakeActual * wheelRadius : 0;

  // Evaluate each of the 4 independent tire contact patches
  const relHeading = normalizeAngle(state.heading - closest.sample.heading);
  const cosRel = Math.cos(relHeading);
  const sinRel = Math.sin(relHeading);

  let sumFx = 0;
  let sumFy = 0;
  let sumYawTorque = 0;
  let anyAbs = false;
  let maxSlipRatio = 0;
  let frontSlipAvg = 0;
  let rearSlipAvg = 0;

  const wheelInertia = Math.max(0.8, mass * 0.00095 * (wheelRadius / 0.33));
  const tyreGripTune = clamp(customization.tyreGripTune, 0.75, 1.35);

  for (let i = 0; i < 4; i++) {
    const lx = cornerLocalX[i];
    const lz = cornerLocalZ[i];
    const isRear = i >= 2;
    const fz = state.wheelLoadN[i];

    // Exact per-corner lateral offset from road center along right (-X) vector
    const cornerOff = closest.signedOffset - lx * cosRel + lz * sinRel;
    const absCornerOff = Math.abs(cornerOff);
    const onAsphalt = absCornerOff <= halfWidth;
    const onShoulder = !onAsphalt && absCornerOff <= halfWidth + 2.2;
    state.wheelOffRoad[i] = !onAsphalt && !onShoulder;

    const surfGrip = onAsphalt ? 1.0 : onShoulder ? 0.86 : 0.68;
    const surfCrr = onAsphalt ? 1.0 : onShoulder ? 1.65 : 3.1;
    const cornerMu = spec.tyreGrip * tyreGripTune * weatherGrip * surfGrip;

    // Rigid-body corner velocity in chassis frame (forward +Z, right -X, left +X)
    const vCornerLong = state.vx - state.yawRate * lx;
    const vCornerLat = state.vz - state.yawRate * lz;

    // Rotate corner velocity into wheel's steered frame (δ > 0 turns right)
    const delta = state.wheelSteerAngle[i];
    const cosD = Math.cos(delta);
    const sinD = Math.sin(delta);
    const vWheelLong = vCornerLong * cosD + vCornerLat * sinD;
    const vWheelLat = -vCornerLong * sinD + vCornerLat * cosD;

    // Slip angle & longitudinal slip ratio
    const vSafeLat = Math.max(2.6, Math.abs(vWheelLong));
    const slipAngle =
      speedAbs > 0.55 ? Math.atan2(vWheelLat, vSafeLat) : 0;
    state.wheelSlipAngle[i] = slipAngle;
    if (isRear) rearSlipAvg += slipAngle * 0.5;
    else frontSlipAvg += slipAngle * 0.5;

    // Applied drive & brake torque on this individual wheel
    const driveT = totalDriveTorqueNm * driveShare[i];
    let brakeT = baseBrakeTorqueTotal * brakeShare[i];
    if (input.handbrake && isRear) {
      brakeT += mass * GRAVITY * 0.36 * wheelRadius;
    }

    // Per-wheel ABS modulation prevents wheel lockup near peak slip threshold
    const peakTireTorque = cornerMu * fz * wheelRadius * 1.04;
    state.wheelAbsActive[i] = false;
    if (brakeT > peakTireTorque && speedAbs > 2.2 && !(input.handbrake && isRear)) {
      if (config.absEnabled) {
        brakeT = peakTireTorque * 0.94;
        state.wheelAbsActive[i] = true;
        anyAbs = true;
      } else {
        brakeT = peakTireTorque * 0.78;
      }
    }

    // Desired ground-matched angular velocity
    const omegaRoad = vWheelLong / wheelRadius;
    // Update independent wheel omega using damped rotational dynamics
    const rawSlipRatio =
      (state.wheelOmega[i] * wheelRadius - vWheelLong) / Math.max(2.2, Math.abs(vWheelLong));
    const slipRatio = clamp(rawSlipRatio, -1.5, 1.5);
    state.wheelSlipRatio[i] = slipRatio;
    if (Math.abs(slipRatio) > maxSlipRatio) maxSlipRatio = Math.abs(slipRatio);

    // Combined Pacejka forces in wheel frame
    const maxTireF = cornerMu * fz;
    const fxMax = maxTireF * (state.boosting ? 1.3 : 1.05);
    const fyMax = maxTireF * (input.handbrake && isRear ? 0.38 : 1.0);

    // Use responsive Pacejka Magic Formula for crisp, weighty turn-in & progressive breakaway
    const fxDemand =
      driveT / wheelRadius -
      (vWheelLong >= 0 ? 1 : -1) * (brakeT / wheelRadius);
    const fxTireRaw = clamp(fxDemand, -fxMax, fxMax);

    const fyTireRaw =
      speedAbs > 0.5
        ? -pacejkaMagicFormula(
            slipAngle,
            8.4 * handlingMult,
            1.45,
            fyMax,
            0.65
          )
        : 0;

    // Friction ellipse coupling: hard braking/wheelspin trims available cornering force realistically
    const nx = fxMax > 1 ? fxTireRaw / fxMax : 0;
    const ny = fyMax > 1 ? fyTireRaw / fyMax : 0;
    const normMag = Math.hypot(nx, ny);
    const scale = normMag > 1 ? 1 / normMag : 1;
    const fxW = fxTireRaw * scale;
    const fyW = fyTireRaw * scale;

    // Update wheel angular velocity ω_i (shows real wheelspin, brake lockup & handbrake lock!)
    if (input.handbrake && isRear) {
      state.wheelOmega[i] *= Math.exp(-stepDt * 22);
    } else if (state.gear !== -1 && state.brakeActual > 0.08 && speedAbs < 1.0) {
      state.wheelOmega[i] *= Math.exp(-stepDt * 18);
    } else {
      // Physically integrate torque excess against road grip + smooth high-speed coupling
      const excessTorque = driveT - fxW * wheelRadius - (state.wheelOmega[i] >= 0 ? 1 : -1) * brakeT;
      state.wheelOmega[i] += (excessTorque / (wheelInertia * 4.5)) * stepDt;
      // Realistic tire-ground relaxation keeps wheel spinning faithfully with vehicle speed
      const relaxRate = state.wheelAbsActive[i] ? 14 : 18;
      const wheelspinBoost =
        !isRear && driveT < 10
          ? 0
          : clamp(driveT / Math.max(800, peakTireTorque) - 0.85, 0, 0.45) * 6.5 * Math.sign(driveT || 1);
      state.wheelOmega[i] +=
        (omegaRoad + wheelspinBoost - state.wheelOmega[i]) * Math.min(1, stepDt * relaxRate);
    }
    state.wheelSpin[i] += state.wheelOmega[i] * stepDt;

    // Rolling resistance per wheel
    const crr = spec.rollingResistance * surfCrr;
    const rollF = speedAbs > 0.1 ? Math.sign(vWheelLong) * fz * crr : 0;

    // Rotate wheel forces back into chassis frame
    const netFxW = fxW - rollF;
    const chassisFx = netFxW * cosD - fyW * sinD;
    const chassisFy = netFxW * sinD + fyW * cosD;

    sumFx += chassisFx;
    sumFy += chassisFy;
    // Yaw torque around vertical CG axis (+ yawTorque turns LEFT, matching +yawRate convention!)
    // Right force (+chassisFy) on front wheel (+lz) creates negative (rightward) yaw moment.
    // Forward force (+chassisFx) on left wheel (+lx) creates negative (rightward) yaw moment.
    sumYawTorque += -lz * chassisFy - lx * chassisFx;
  }

  state.absActive = anyAbs;
  state.slipAngleFront = frontSlipAvg;
  state.slipAngleRear = rearSlipAvg;
  state.slipRatio = clamp(
    maxSlipRatio * 0.5 + Math.hypot(frontSlipAvg, rearSlipAvg) * 0.85 + (anyAbs ? 0.35 : 0),
    0,
    1.5
  );

  // Slope & road banking gravity forces
  const slopeForce = -mass * GRAVITY * Math.sin(state.pitch);
  const bankForce = mass * GRAVITY * Math.sin(closest.sample.bank) * 0.65;

  // Integrate linear longitudinal & lateral chassis motion
  const netLongForce = sumFx - aeroDrag + slopeForce;
  const instAx = netLongForce / mass;
  state.ax += (instAx - state.ax) * Math.min(1, stepDt * 14);

  const prevVx = state.vx;
  state.vx += instAx * stepDt;

  // Prevent braking from reversing through zero or jittering at standstill
  if (state.gear !== -1 && state.brakeActual > 0.05) {
    if (
      (prevVx >= 0 && state.vx < 0) ||
      (Math.abs(prevVx) < 0.18 && Math.abs(state.vx) < 0.18)
    ) {
      state.vx = 0;
    }
  }
  if (input.handbrake && Math.abs(prevVx) < 0.8 && rawThrottle < 0.05) {
    state.vx = 0;
  }
  state.vx = clamp(state.vx, -20, 108);

  if (speedAbs > 0.55) {
    const instAy = (sumFy + bankForce) / mass;
    state.ay += (instAy - state.ay) * Math.min(1, stepDt * 14);

    // Note: in our frame (forward=+Z, right=+X, yawRate>0 turns LEFT), centripetal accel from yaw is -vx * yawRate
    state.vz += (instAy + state.vx * state.yawRate) * stepDt;
    state.vz *= Math.exp(-stepDt * (speedAbs < 4 ? 5.2 : 0.85));

    state.yawRate += (sumYawTorque / yawInertia) * stepDt;
    state.yawRate *= Math.exp(-stepDt * (input.handbrake ? 1.35 : 2.35));
    state.yawRate = clamp(state.yawRate, -2.6, 2.6);
  } else {
    state.ay *= Math.exp(-stepDt * 10);
    state.vz = 0;
    state.yawRate = 0;
  }

  // Integrate world position & heading
  state.heading = normalizeAngle(state.heading + state.yawRate * stepDt);
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  const rightX = -cosH;
  const rightZ = sinH;

  const worldVx = sinH * state.vx + rightX * state.vz;
  const worldVz = cosH * state.vx + rightZ * state.vz;

  state.x += worldVx * stepDt;
  state.z += worldVz * stepDt;
  state.distanceMeters += Math.abs(state.vx) * stepDt;

  // Real solid object collision resolution (tree trunks, dry-stone walls, W-beam steel guardrails, boulders, posts)
  if (obstacles && obstacles.size > 0) {
    const rb = {
      x: state.x,
      z: state.z,
      heading: state.heading,
      vx: state.vx,
      vz: state.vz,
      yawRate: state.yawRate,
      massKg: mass,
      yawInertia,
      width: spec.width,
      length: spec.length,
    };
    const impact = resolveVehicleObstacleCollisions(rb, obstacles);
    if (impact.hit) {
      state.x = rb.x;
      state.z = rb.z;
      state.vx = rb.vx;
      state.vz = rb.vz;
      state.yawRate = rb.yawRate;
      state.impactType = impact.type;
      state.impactIntensity = impact.intensity;

      // Realistic sprung chassis jolt & recoil (nose dive on front hit, side roll kick, heave bounce)
      const jolt = impact.intensity;
      const pitchSign = impact.impactLocalZ >= 0 ? -1 : 1;
      state.suspPitchVel += pitchSign * jolt * 1.45;
      const rollSign = impact.impactLocalX >= 0 ? -1 : 1;
      state.suspRollVel += rollSign * jolt * 1.65;
      state.suspHeaveVel += jolt * 0.55;
      // Sync road wheel speeds downward on sudden impact stop
      const newOmega = state.vx / wheelRadius;
      for (let i = 0; i < 4; i++) {
        state.wheelOmega[i] += (newOmega - state.wheelOmega[i]) * 0.55;
      }
    }
  }

  // Far outer world safety corridor fallback (physical walls & guardrails block close to road)
  const postContact = evaluateRoadCollision(world, state.x, state.z, state.roadS, weatherGrip);
  const postClosest = postContact.closest;
  if (postContact.hitGuardrail) {
    const outerBound = halfWidth + 55;
    const pushDir = Math.sign(postClosest.signedOffset);
    const excess = Math.max(0, postContact.absOffset - outerBound);
    state.x += postContact.guardrailNormalX * excess;
    state.z += postContact.guardrailNormalZ * excess;
    state.vx *= 0.88;
    state.vz = -pushDir * Math.max(1.2, Math.abs(state.vz) * 0.35);
    state.yawRate *= 0.45;
  }

  // Ground vertical follow & heavy sprung chassis pitch/roll/heave dynamics
  const targetY = postClosest.terrainY;
  state.y += (targetY - state.y) * Math.min(1, stepDt * 24);

  const forwardDotSlope =
    postClosest.sample.ty * (sinH * postClosest.sample.tx + cosH * postClosest.sample.tz);
  const targetPitch = Math.asin(clamp(forwardDotSlope, -0.45, 0.45));
  const roadBankProjected =
    postClosest.sample.bank *
    (sinH * Math.sin(postClosest.sample.heading) + cosH * Math.cos(postClosest.sample.heading));

  const kPitch = 30 * suspStiffMult;
  const cPitch = 7.6 * suspDampMult;
  const kRoll = 34 * suspStiffMult;
  const cRoll = 7.8 * suspDampMult;

  // Acceleration squats rear (+pitch lifts nose), braking dives nose (-pitch)!
  const targetSuspPitch = clamp(state.ax * 0.0125 * (spec.cgHeight / 0.48), -0.08, 0.08);
  // Cornering rightward (ay > 0) rolls chassis outward to the LEFT!
  const targetSuspRoll = clamp(-state.ay * 0.0145 * (spec.cgHeight / 0.48), -0.125, 0.125);

  const roadRoughAmp = (state.offRoad ? 0.05 : 0.008) * clamp(speedAbs / 18, 0, 1);
  const bumpImpulse =
    roadRoughAmp *
    (Math.sin(state.roadS * 1.9) * 0.65 + Math.cos(state.roadS * 3.7) * 0.35);

  state.suspPitchVel += (kPitch * (targetSuspPitch - state.suspPitch) - cPitch * state.suspPitchVel) * stepDt;
  state.suspPitch += state.suspPitchVel * stepDt;

  state.suspRollVel += (kRoll * (targetSuspRoll - state.suspRoll) - cRoll * state.suspRollVel) * stepDt;
  state.suspRoll += state.suspRollVel * stepDt;

  state.suspHeaveVel += (kPitch * 1.35 * (bumpImpulse - state.suspHeave) - cPitch * 1.15 * state.suspHeaveVel) * stepDt;
  state.suspHeave += state.suspHeaveVel * stepDt;

  state.pitch = targetPitch + state.suspPitch;
  state.roll = roadBankProjected + state.suspRoll;

  // Per-corner independent wheel vertical suspension travel & dynamic camber
  for (let i = 0; i < 4; i++) {
    const isLeft = i === 0 || i === 2;
    const isFront = i < 2;
    const cornerBump =
      (state.wheelOffRoad[i] ? 0.065 : 0.011) *
      clamp(speedAbs / 16, 0, 1) *
      Math.sin(state.roadS * (isFront ? 2.4 : 2.15) + (isLeft ? 0.0 : 1.7));

    // Wheel moves UP (+compression) inside fender when chassis dives/rolls toward that corner
    const chassisDrop =
      (isFront ? -state.suspPitch * lf : state.suspPitch * lr) +
      (isLeft ? state.suspRoll * halfT : -state.suspRoll * halfT) -
      state.suspHeave;
    const targetComp = clamp(chassisDrop + cornerBump, -0.075, 0.095);
    state.wheelCompVel[i] += (180 * (targetComp - state.wheelCompression[i]) - 18 * state.wheelCompVel[i]) * stepDt;
    state.wheelCompression[i] += state.wheelCompVel[i] * stepDt;

    // Static negative camber + realistic compression camber gain
    const baseCamber = isFront ? -0.016 : -0.024;
    state.wheelCamber[i] = baseCamber - state.wheelCompression[i] * 0.35;
  }
}
