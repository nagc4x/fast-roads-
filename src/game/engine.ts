/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioEngine } from './audioEngine';
import { InputManager } from './inputManager';
import { ProceduralRoadWorld } from './roadMath';
import { getHourForTimePreset, SkyAndWeatherSystem } from './skyAndWeather';
import { createProceduralTextures, type ProceduralTexturePack } from './textures';
import {
  type CameraModeId,
  type GameSettings,
  type GameState,
  type HudTelemetry,
  VEHICLE_SPECS,
} from './types';
import {
  createInitialVehicleState,
  resetVehicleToRoad,
  stepVehiclePhysics,
  type VehicleState,
} from './vehiclePhysics';
import { buildVehicleRig, type VehicleRig } from './vehicles';
import { WorldStreamer } from './worldStreamer';

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export interface EngineCallbacks {
  onTelemetry: (t: HudTelemetry) => void;
  onStateChange: (state: GameState) => void;
  onSettingsPatch: (patch: Partial<GameSettings>) => void;
  onContextLost: (lost: boolean) => void;
}

const FIXED_DT = 1 / 120;
const CAMERA_ORDER: CameraModeId[] = ['third_person', 'cockpit', 'hood', 'chase'];

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textures: ProceduralTexturePack;
  private readonly sky: SkyAndWeatherSystem;
  private readonly worldStreamer: WorldStreamer;
  private readonly audio: AudioEngine;
  private readonly input: InputManager;

  private settings: GameSettings;
  private gameState: GameState;
  private roadWorld: ProceduralRoadWorld;
  private vehicleState: VehicleState;
  private vehicleRig: VehicleRig;

  private timeHour: number;
  private frameId = 0;
  private disposed = false;
  private lastTimestamp = 0;
  private accumulator = 0;
  private elapsed = 0;
  private lastTelemetryTime = 0;
  private fpsSamples = 0;
  private fpsTimer = 0;
  private currentFps = 60;

  // Scratch vectors & camera state (zero per-frame GC)
  private readonly _camDesiredPos = new THREE.Vector3();
  private readonly _camDesiredLook = new THREE.Vector3();
  private readonly _camCurrentPos = new THREE.Vector3();
  private readonly _camCurrentLook = new THREE.Vector3();
  private readonly _forward = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _localOffset = new THREE.Vector3();
  private readonly _bodyQuat = new THREE.Quaternion();
  private camInitialized = false;
  private cameraTrauma = 0;
  private speedSum = 0;
  private speedSamples = 0;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    initialState: GameState,
    callbacks: EngineCallbacks
  ) {
    this.container = container;
    this.settings = structuredClone(initialSettings);
    this.gameState = initialState;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // Scene + mandatory procedural studio PMREM environment for metallic clearcoat reflections
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.08, 1100);

    // Procedural PBR textures
    this.textures = createProceduralTextures(
      this.renderer.capabilities.getMaxAnisotropy()
    );

    // Road world & initial vehicle state
    this.roadWorld = new ProceduralRoadWorld(
      this.settings.worldSeed,
      this.settings.biome,
      this.settings.roadStyle,
      this.settings.roadWidth
    );
    this.vehicleState = createInitialVehicleState(this.roadWorld);

    // Sky, sun, fog, ocean, rain/snow
    this.sky = new SkyAndWeatherSystem(this.scene, this.isSoftwareGl);
    this.timeHour = getHourForTimePreset(this.settings.timeOfDay);

    // World streamer
    this.worldStreamer = new WorldStreamer(
      this.scene,
      this.textures,
      this.roadWorld,
      this.settings.season,
      this.settings.quality,
      this.isSoftwareGl
    );
    this.worldStreamer.applyWeatherSurface(this.settings.weather);
    this.worldStreamer.update(this.vehicleState.roadS, true);

    // Vehicle composite 3D rig
    this.vehicleRig = buildVehicleRig(
      this.settings.vehicleId,
      this.settings.customization,
      this.textures.contactShadow,
      this.isSoftwareGl
    );
    this.scene.add(this.vehicleRig.root);
    this.syncVehicleTransform();

    // Audio & input
    this.audio = new AudioEngine();
    this.input = new InputManager({
      onUserInteraction: () => this.audio.unlock(),
      onStartFromTitle: () => {
        if (this.gameState === 'title') this.setGameState('playing');
      },
      onTogglePause: () => {
        if (this.gameState === 'playing') this.setGameState('paused');
        else if (this.gameState === 'paused') this.setGameState('playing');
      },
      onCycleCamera: () => {
        const idx = CAMERA_ORDER.indexOf(this.settings.cameraMode);
        const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
        this.callbacks.onSettingsPatch({ cameraMode: next });
      },
      onResetVehicle: () => this.resetVehicle(),
      onToggleHeadlights: () => {
        const next =
          this.settings.headlights === 'auto'
            ? 'on'
            : this.settings.headlights === 'on'
            ? 'off'
            : 'auto';
        this.callbacks.onSettingsPatch({ headlights: next });
      },
      onToggleMute: () => {
        this.callbacks.onSettingsPatch({ muted: !this.settings.muted });
      },
    });
    this.input.setMouseSteering(this.settings.mouseSteering);

    // Pre-warm shaders on GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Responsive ResizeObserver
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Initial state mirror
    document.body.dataset.state = this.gameState;

    // Gentle starting cruise during live world title tour
    if (this.gameState === 'title') {
      this.vehicleState.vx = 18;
    }

    this.updateCamera(1, true);
    this.renderer.render(this.scene, this.camera);
    this.lastTimestamp = performance.now();
    this.scheduleNextTick();
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost(false);
  };

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  setGameState(next: GameState): void {
    this.gameState = next;
    document.body.dataset.state = next;
    if (next === 'playing') {
      this.camInitialized = false;
      this.audio.unlock();
      this.input.clearHeld();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }
    this.callbacks.onStateChange(next);
  }

  setTouchInput(steer: number, throttle: number, brake: number): void {
    this.audio.unlock();
    this.input.setTouchInput(steer, throttle, brake);
  }

  resetVehicle(): void {
    resetVehicleToRoad(this.vehicleState, this.roadWorld);
    this.syncVehicleTransform();
    this.camInitialized = false;
  }

  applySettings(next: GameSettings): void {
    const prev = this.settings;
    this.settings = structuredClone(next);
    this.input.setMouseSteering(next.mouseSteering);

    const worldChanged =
      prev.biome !== next.biome ||
      prev.roadStyle !== next.roadStyle ||
      prev.worldSeed !== next.worldSeed ||
      Math.abs(prev.roadWidth - next.roadWidth) > 0.05;

    const qualityOrSeasonChanged =
      prev.quality !== next.quality || prev.season !== next.season;

    if (worldChanged) {
      this.roadWorld = new ProceduralRoadWorld(
        next.worldSeed,
        next.biome,
        next.roadStyle,
        next.roadWidth
      );
      this.vehicleState = createInitialVehicleState(this.roadWorld);
      this.worldStreamer.rebuildWorld(
        this.roadWorld,
        next.season,
        next.quality,
        this.vehicleState.roadS
      );
      this.camInitialized = false;
    } else if (qualityOrSeasonChanged) {
      this.worldStreamer.rebuildWorld(
        this.roadWorld,
        next.season,
        next.quality,
        this.vehicleState.roadS
      );
    }

    if (prev.weather !== next.weather) {
      this.worldStreamer.applyWeatherSurface(next.weather);
    }

    if (prev.timeOfDay !== next.timeOfDay) {
      this.timeHour = getHourForTimePreset(next.timeOfDay);
    }

    const rigChanged =
      prev.vehicleId !== next.vehicleId ||
      prev.customization.wheelStyle !== next.customization.wheelStyle ||
      Math.abs(prev.customization.wheelSize - next.customization.wheelSize) > 0.01;

    if (rigChanged) {
      this.scene.remove(this.vehicleRig.root);
      this.vehicleRig.dispose();
      this.vehicleRig = buildVehicleRig(
        next.vehicleId,
        next.customization,
        this.textures.contactShadow,
        this.isSoftwareGl
      );
      this.scene.add(this.vehicleRig.root);
    } else if (prev.customization.color !== next.customization.color) {
      this.vehicleRig.paintMaterial.color.set(next.customization.color);
    }

    if (prev.cameraMode !== next.cameraMode) {
      this.camInitialized = false;
    }
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTimestamp) / 1000);
    this.lastTimestamp = now;
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;

    // FPS tracking
    this.fpsSamples++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsTimer);
      this.fpsSamples = 0;
      this.fpsTimer = 0;
    }

    // Dynamic time-of-day cycle
    if (this.settings.dynamicTime && this.gameState !== 'paused') {
      this.timeHour = (this.timeHour + dt * 0.14) % 24;
    }

    // Physics stepping (fixed timestep 120Hz)
    const spec = VEHICLE_SPECS[this.settings.vehicleId];
    const input =
      this.gameState === 'playing'
        ? this.input.sample()
        : { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };

    if (this.gameState === 'playing' || this.gameState === 'title') {
      const obstacles = this.worldStreamer.getObstacleRegistry();
      let maxImpactIntensity = 0;
      let maxImpactType = this.vehicleState.impactType;
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 6) {
        stepVehiclePhysics(
          this.vehicleState,
          input,
          {
            spec,
            customization: this.settings.customization,
            absEnabled: this.settings.absEnabled,
            steeringSensitivity: this.settings.steeringSensitivity,
            autodriveMode: this.gameState === 'title' ? 'full' : this.settings.autodriveMode,
            cruiseSpeedKmh: this.gameState === 'title' ? 68 : this.settings.cruiseSpeedKmh,
            weather: this.settings.weather,
          },
          this.roadWorld,
          FIXED_DT,
          obstacles
        );
        if (this.vehicleState.impactIntensity > maxImpactIntensity) {
          maxImpactIntensity = this.vehicleState.impactIntensity;
          maxImpactType = this.vehicleState.impactType;
        }
        this.accumulator -= FIXED_DT;
        steps++;
      }

      if (maxImpactIntensity > 0.04) {
        this.cameraTrauma = Math.min(1.0, this.cameraTrauma + maxImpactIntensity * 0.85);
        if (this.gameState === 'playing' && !this.settings.muted) {
          this.audio.playImpact(maxImpactType, maxImpactIntensity);
        }
      }
    }

    // Update sky, lights, ocean & precipitation
    const lightsAutoRecommended = this.sky.update(
      dt,
      this.elapsed,
      this.timeHour,
      this.settings.weather,
      this.settings.biome,
      this.vehicleState.x,
      this.vehicleState.y,
      this.vehicleState.z,
      this.scene,
      this.renderer
    );

    const headlightsOn =
      this.settings.headlights === 'on' ||
      (this.settings.headlights === 'auto' && lightsAutoRecommended);

    // Update endless streaming world chunks
    this.worldStreamer.update(this.vehicleState.roadS, false);

    // Update composite vehicle rig visuals
    this.syncVehicleTransform(headlightsOn, input.brake > 0.1 || input.handbrake);

    // Update smooth camera
    this.updateCamera(dt, false);

    // Update procedural audio
    this.audio.update({
      active: this.gameState === 'playing',
      muted: this.settings.muted,
      masterVolume: this.settings.masterVolume,
      engineVolume: this.settings.engineVolume,
      environmentVolume: this.settings.environmentVolume,
      rpm: this.vehicleState.rpm,
      redlineRpm: spec.redlineRpm,
      gear: this.vehicleState.gear,
      speedKmh: Math.abs(this.vehicleState.vx * 3.6),
      throttle: this.vehicleState.throttleActual,
      slipRatio: this.vehicleState.slipRatio,
      weather: this.settings.weather,
      biome: this.settings.biome,
    });

    // Render frame
    this.renderer.render(this.scene, this.camera);

    // Throttled HUD telemetry & cockpit cluster refresh (<= 10Hz)
    if (now - this.lastTelemetryTime > 100) {
      this.lastTelemetryTime = now;
      const curSpeedKmh = Math.abs(this.vehicleState.vx * 3.6);
      if (this.gameState === 'playing' && curSpeedKmh > 1) {
        this.speedSum += curSpeedKmh;
        this.speedSamples += 1;
      }
      const avgSpeedKmh = this.speedSamples > 0 ? this.speedSum / this.speedSamples : curSpeedKmh;
      if (this.settings.cameraMode === 'cockpit') {
        const gLabel =
          this.vehicleState.gear === -1
            ? 'R'
            : this.vehicleState.gear === 0
            ? 'N'
            : String(this.vehicleState.gear);
        const rpmRatio = Math.max(
          0,
          Math.min(1, (this.vehicleState.rpm - spec.idleRpm) / (spec.redlineRpm - spec.idleRpm))
        );
        this.vehicleRig.updateCluster(curSpeedKmh, rpmRatio, gLabel);
      }
      this.callbacks.onTelemetry({
        speedKmh: curSpeedKmh,
        avgSpeedKmh,
        rpm: Math.round(this.vehicleState.rpm),
        redlineRpm: spec.redlineRpm,
        gear: this.vehicleState.gear,
        distanceKm: this.vehicleState.distanceMeters / 1000,
        boostCharge: this.vehicleState.boostCharge,
        boosting: this.vehicleState.boosting,
        offRoad: this.vehicleState.offRoad,
        absActive: this.vehicleState.absActive,
        handbrake: input.handbrake,
        headlightsOn,
        elevationM: Math.round(this.vehicleState.y),
        timeHour: this.timeHour,
        fps: this.currentFps,
        slipRatio: this.vehicleState.slipRatio,
        curvePreview: this.roadWorld.getCurvePreviewPoints(
          this.vehicleState.roadS,
          this.vehicleState.heading
        ),
      });
    }

    this.scheduleNextTick();
  }

  private syncVehicleTransform(headlightsOn = false, braking = false): void {
    const s = this.vehicleState;
    this.vehicleRig.root.position.set(s.x, s.y + 0.17, s.z);
    this.vehicleRig.root.rotation.order = 'YXZ';
    this.vehicleRig.root.rotation.y = s.heading;
    this.vehicleRig.root.rotation.x = 0;
    this.vehicleRig.root.rotation.z = 0;

    // Keep contact shadow plane flush with the underlying road slope & bank
    this.vehicleRig.contactShadowMesh.rotation.x = -(s.pitch - s.suspPitch);
    this.vehicleRig.contactShadowMesh.rotation.z = s.roll - s.suspRoll;

    this.vehicleRig.body.position.y = s.suspHeave;
    // Negative pitch around local X lifts front (+Z) nose uphill when road pitch > 0.
    // Positive roll (+s.roll) matches right-hand +Z axis: turning right (s.roll < 0) drops LEFT (+X) side down!
    this.vehicleRig.body.rotation.order = 'YXZ';
    this.vehicleRig.body.rotation.x = -s.pitch;
    this.vehicleRig.body.rotation.z = s.roll;

    // Articulated 4-corner independent tyre motion:
    //  - Ground-hugging vertical bump travel (chassis pitch/roll already moves body over tires)
    //  - True Ackermann front wheel steer angle
    //  - Dynamic negative camber gain under cornering load
    //  - Independent wheel angular spin (real wheelspin, ABS modulation, handbrake rear lockup!)
    const bumpOnly = Math.max(-0.015, Math.min(0.032, s.suspHeave * 0.45));
    for (const wc of this.vehicleRig.wheelCorners) {
      const ci = wc.cornerIndex;
      const isLeft = ci === 0 || ci === 2;
      const isFront = ci < 2;
      // Subtle independent micro road-bump ripple matching physics corner bump
      const cornerRipple =
        (s.wheelOffRoad[ci] ? 0.028 : 0.004) *
        Math.min(1, Math.abs(s.vx) / 16) *
        Math.sin(s.roadS * (isFront ? 2.4 : 2.15) + (isLeft ? 0.0 : 1.7));
      wc.root.position.y = wc.baseY + Math.max(-0.012, Math.min(0.038, bumpOnly + cornerRipple));
      wc.steerPivot.rotation.y = -s.wheelSteerAngle[ci];
      // Negative camber leans wheel top inward toward chassis centerline (+X left needs +Z rot, -X right needs -Z rot)
      const camberSign = isLeft ? -1 : 1;
      wc.camberPivot.rotation.z = camberSign * s.wheelCamber[ci];
      wc.spinPivot.rotation.x = s.wheelSpin[ci];
    }
    // Steering wheel rotation inside cockpit
    this.vehicleRig.steeringWheel.rotation.z = -s.steerInputSmoothed * 2.1;

    // Lights
    this.vehicleRig.headlightMaterial.emissiveIntensity = headlightsOn ? 2.6 : 0.25;
    for (const beam of this.vehicleRig.headlightBeams) {
      beam.intensity = headlightsOn ? 110 : 0;
    }
    this.vehicleRig.brakeLightMaterial.emissiveIntensity = braking
      ? 2.8
      : headlightsOn
      ? 0.9
      : 0.2;

    // Toggle interior cockpit visibility & hide exterior opaque glass when inside cockpit
    const isCockpit = this.settings.cameraMode === 'cockpit';
    this.vehicleRig.cockpitGroup.visible = isCockpit;
    if (this.vehicleRig.cabinGlassMesh) {
      this.vehicleRig.cabinGlassMesh.visible = !isCockpit;
    }
  }

  private updateCamera(dt: number, snap: boolean): void {
    const s = this.vehicleState;
    const spec = VEHICLE_SPECS[this.settings.vehicleId];
    const speedNorm = Math.min(1, Math.abs(s.vx) / 55);

    this._forward.set(Math.sin(s.heading), 0, Math.cos(s.heading));
    this._right.set(-Math.cos(s.heading), 0, Math.sin(s.heading));
    this._up.set(0, 1, 0);

    // Target FOV widens slightly at high speed or boost for thrilling velocity sense
    const baseFov =
      this.settings.cameraMode === 'cockpit'
        ? 72
        : this.settings.cameraMode === 'hood'
        ? 66
        : 60;
    const targetFov = baseFov + speedNorm * 9 + (s.boosting ? 5 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    if (this.gameState === 'title') {
      // Iconic Slow Roads rear-3/4 scenic countryside view showcasing pearl-white GT coupe,
      // coarse charcoal tarmac, dry-stone wall, feathery silver birches & golden rolling hills
      const dist = 5.65;
      const sway = Math.sin(this.elapsed * 0.25) * 0.42;
      this._camDesiredPos
        .set(s.x, s.y + 2.28, s.z)
        .addScaledVector(this._forward, -dist)
        .addScaledVector(this._right, -0.35 + sway);
      this._camDesiredLook
        .set(s.x, s.y + spec.height * 0.62, s.z)
        .addScaledVector(this._forward, 18);
    } else if (this.settings.cameraMode === 'cockpit') {
      // Transform local driver eye position through root (heading) + body (pitch/roll/heave) matrices
      this.vehicleRig.root.updateMatrixWorld(true);
      this._camDesiredPos.set(
        spec.cockpitOffset[0],
        spec.height * 0.91 + this.settings.cameraHeight * 0.06,
        spec.cockpitOffset[2] - 0.30
      );
      this.vehicleRig.body.localToWorld(this._camDesiredPos);
      this._camDesiredLook
        .copy(this._camDesiredPos)
        .addScaledVector(this._forward, 24)
        .addScaledVector(this._up, s.pitch * 18 - 2.15);
    } else if (this.settings.cameraMode === 'hood') {
      this._localOffset.set(
        spec.hoodOffset[0],
        spec.hoodOffset[1] + this.settings.cameraHeight * 0.15,
        spec.hoodOffset[2]
      );
      this._camDesiredPos
        .set(s.x, s.y + this._localOffset.y, s.z)
        .addScaledVector(this._forward, this._localOffset.z);
      this._camDesiredLook
        .copy(this._camDesiredPos)
        .addScaledVector(this._forward, 34)
        .addScaledVector(this._up, s.pitch * 22 - 0.4);
    } else {
      const isChase = this.settings.cameraMode === 'chase';
      const distMult = this.settings.cameraDistance * (isChase ? 1.38 : 0.92);
      const dist = spec.chaseDistance * distMult + speedNorm * 1.15;
      const h =
        spec.chaseHeight * (isChase ? 1.24 : 0.88) +
        this.settings.cameraHeight +
        (isChase ? 0.45 : 0);

      // Gentle lag sideways during turns for organic cinematic weight
      const turnOffset = s.steerInputSmoothed * 0.72;
      this._camDesiredPos
        .set(s.x, s.y + h, s.z)
        .addScaledVector(this._forward, -dist)
        .addScaledVector(this._right, -turnOffset);

      // Keep camera safely above local terrain
      const camGround = this.roadWorld.findClosestRoadPoint(
        this._camDesiredPos.x,
        this._camDesiredPos.z,
        s.roadS
      ).terrainY;
      if (this._camDesiredPos.y < camGround + 1.15) {
        this._camDesiredPos.y = camGround + 1.15;
      }

      this._camDesiredLook
        .set(s.x, s.y + spec.height * 0.65, s.z)
        .addScaledVector(this._forward, 16)
        .addScaledVector(this._up, s.pitch * 6);
    }

    if (
      snap ||
      !this.camInitialized ||
      this.settings.cameraMode === 'cockpit' ||
      this.settings.cameraMode === 'hood'
    ) {
      this._camCurrentPos.copy(this._camDesiredPos);
      this._camCurrentLook.copy(this._camDesiredLook);
      this.camInitialized = true;
    } else {
      const posLambda = 1 - Math.exp(-7.5 * dt);
      const lookLambda = 1 - Math.exp(-11.0 * dt);
      this._camCurrentPos.lerp(this._camDesiredPos, posLambda);
      this._camCurrentLook.lerp(this._camDesiredLook, lookLambda);
    }

    this.camera.position.copy(this._camCurrentPos);
    this.camera.lookAt(this._camCurrentLook);

    // Impact trauma shake (quadratic decay feels crisp & physical on tree/wall/rail hits)
    if (this.cameraTrauma > 0.002) {
      const shake = this.cameraTrauma * this.cameraTrauma;
      this.camera.rotation.z += Math.sin(this.elapsed * 43.0) * shake * 0.045;
      this.camera.rotation.x += Math.cos(this.elapsed * 37.0) * shake * 0.028;
      this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.2);
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.input.dispose();
    this.audio.dispose();
    this.vehicleRig.dispose();
    this.worldStreamer.dispose();
    this.sky.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
