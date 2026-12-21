/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ControlInput } from './vehiclePhysics';

export interface InputCallbacks {
  onTogglePause?: () => void;
  onCycleCamera?: () => void;
  onResetVehicle?: () => void;
  onToggleHeadlights?: () => void;
  onToggleMute?: () => void;
  onStartFromTitle?: () => void;
  onUserInteraction?: () => void;
}

export class InputManager {
  private readonly keys = new Set<string>();
  private readonly callbacks: InputCallbacks;
  private mouseSteeringEnabled = false;
  private mouseSteerValue = 0;
  private touchSteer = 0;
  private touchThrottle = 0;
  private touchBrake = 0;
  private lastGamepadCameraBtn = false;

  constructor(callbacks: InputCallbacks) {
    this.callbacks = callbacks;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  setMouseSteering(enabled: boolean): void {
    this.mouseSteeringEnabled = enabled;
    if (!enabled) this.mouseSteerValue = 0;
  }

  setTouchInput(steer: number, throttle: number, brake: number): void {
    this.touchSteer = steer;
    this.touchThrottle = throttle;
    this.touchBrake = brake;
  }

  clearHeld(): void {
    this.keys.clear();
    this.mouseSteerValue = 0;
    this.touchSteer = 0;
    this.touchThrottle = 0;
    this.touchBrake = 0;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    this.callbacks.onUserInteraction?.();

    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (document.body.dataset.state === 'title' && (code === 'Enter' || code === 'Space')) {
        this.callbacks.onStartFromTitle?.();
        return;
      }
      if (code === 'Escape' || code === 'KeyP') {
        this.callbacks.onTogglePause?.();
        return;
      }
      if (code === 'KeyC') this.callbacks.onCycleCamera?.();
      if (code === 'KeyR') this.callbacks.onResetVehicle?.();
      if (code === 'KeyH') this.callbacks.onToggleHeadlights?.();
      if (code === 'KeyM') this.callbacks.onToggleMute?.();
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.mouseSteeringEnabled) return;
    const norm = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    // Slight deadzone in center
    this.mouseSteerValue = Math.abs(norm) < 0.06 ? 0 : Math.max(-1, Math.min(1, norm));
  };

  private handleBlur = (): void => {
    this.keys.clear();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) this.keys.clear();
  };

  sample(): ControlInput {
    let throttle = this.touchThrottle;
    let brake = this.touchBrake;
    let steer = this.touchSteer;
    let handbrake = false;
    let boost = false;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) brake = 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer += 1;
    if (this.keys.has('Space')) handbrake = true;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) boost = true;

    if (this.mouseSteeringEnabled && Math.abs(steer) < 0.01) {
      steer = this.mouseSteerValue;
    }

    // Optional Gamepad API polling
    const pads = navigator.getGamepads?.();
    if (pads) {
      for (const pad of pads) {
        if (!pad) continue;
        if (Math.abs(pad.axes[0]) > 0.1) steer = pad.axes[0];
        if (pad.buttons[7]?.value > 0.05) throttle = Math.max(throttle, pad.buttons[7].value);
        if (pad.buttons[6]?.value > 0.05) brake = Math.max(brake, pad.buttons[6].value);
        if (pad.buttons[0]?.pressed) handbrake = true;
        if (pad.buttons[4]?.pressed || pad.buttons[5]?.pressed) boost = true;
        const camBtn = Boolean(pad.buttons[3]?.pressed);
        if (camBtn && !this.lastGamepadCameraBtn) this.callbacks.onCycleCamera?.();
        this.lastGamepadCameraBtn = camBtn;
        break;
      }
    }

    return {
      throttle: Math.max(0, Math.min(1, throttle)),
      brake: Math.max(0, Math.min(1, brake)),
      steer: Math.max(-1, Math.min(1, steer)),
      handbrake,
      boost,
    };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  }
}
