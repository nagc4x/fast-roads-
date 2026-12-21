/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const GRAVITY_MS2 = 9.81;

export interface AxleLoads {
  totalWeightN: number; // W = M * g
  frontLoadN: number; // Wf = (c/L)*W - (h/L)*M*a
  rearLoadN: number; // Wr = (b/L)*W + (h/L)*M*a
  transferN: number; // (h/L)*M*a (positive shifts load toward rear)
  frontRatio: number; // Wf / W
  rearRatio: number; // Wr / W
}

/**
 * Computes static and dynamic longitudinal axle load transfer using SI units:
 *   W  = M * g
 *   Wf = (c / L) * W - (h / L) * M * a
 *   Wr = (b / L) * W + (h / L) * M * a
 * Ensures axle loads remain physically non-negative during extreme acceleration/braking.
 */
export function computeWeightTransfer(params: {
  massKg: number;
  wheelbaseM: number;
  cgHeightM: number;
  longAccelMs2: number;
  frontStaticRatio?: number; // b/L distance ratio (default 0.5 -> symmetric 50/50)
}): AxleLoads {
  const M = Math.max(1, params.massKg);
  const L = Math.max(0.5, params.wheelbaseM);
  const h = Math.max(0.1, params.cgHeightM);
  const a = params.longAccelMs2;

  const W = M * GRAVITY_MS2;
  const frontStatic =
    params.frontStaticRatio !== undefined
      ? Math.max(0.25, Math.min(0.75, params.frontStaticRatio))
      : 0.5;

  // b = distance from CG to front axle; c = distance from CG to rear axle
  const cRatio = frontStatic; // (c/L) carries the front static share
  const bRatio = 1 - frontStatic; // (b/L) carries the rear static share

  const transfer = (h / L) * M * a;
  const rawFront = cRatio * W - transfer;
  const rawRear = bRatio * W + transfer;

  // Clamp individual axle loads safely to [0.05*W, 0.95*W] to avoid negative loads
  const minLoad = 0.05 * W;
  const maxLoad = 0.95 * W;
  const frontLoadN = Math.max(minLoad, Math.min(maxLoad, rawFront));
  const rearLoadN = Math.max(minLoad, Math.min(maxLoad, rawRear));

  return {
    totalWeightN: W,
    frontLoadN,
    rearLoadN,
    transferN: transfer,
    frontRatio: frontLoadN / W,
    rearRatio: rearLoadN / W,
  };
}
