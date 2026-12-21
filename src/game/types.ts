/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type BiomeId =
  | 'green_hills'
  | 'mountain'
  | 'coastal'
  | 'forest'
  | 'desert'
  | 'snow';

export type WeatherId =
  | 'clear'
  | 'cloudy'
  | 'overcast'
  | 'rain'
  | 'heavy_rain'
  | 'snow'
  | 'fog';

export type TimeOfDayId = 'morning' | 'noon' | 'evening' | 'sunset' | 'night';

export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

export type RoadStyleId =
  | 'flowing'
  | 'winding'
  | 'highway'
  | 'mountain_pass'
  | 'valley';

export type VehicleId =
  | 'coupe'
  | 'hatchback'
  | 'sedan'
  | 'sports_car'
  | 'supercar'
  | 'suv'
  | 'bus'
  | 'motorcycle';

export type WheelStyleId = 'sport' | 'classic' | 'aero' | 'offroad';

export type CameraModeId = 'third_person' | 'cockpit' | 'hood' | 'chase';

export type AutodriveModeId = 'off' | 'autosteer' | 'autospeed' | 'full';

export type QualityId = 'low' | 'medium' | 'high' | 'ultra';

export type SpeedUnit = 'kmh' | 'mph';

export type GameState = 'title' | 'playing' | 'paused';

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  category: string;
  massKg: number;
  enginePowerKw: number;
  peakTorqueNm: number;
  peakTorqueRpm: number;
  idleRpm: number;
  redlineRpm: number;
  gearRatios: number[];
  finalDrive: number;
  wheelRadius: number;
  wheelbase: number;
  trackWidth: number;
  cgHeight: number;
  dragCoeff: number;
  frontalArea: number;
  rollingResistance: number;
  tyreGrip: number;
  brakeForceN: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  maxSteerAngleDeg: number;
  length: number;
  width: number;
  height: number;
  defaultColor: string;
  cockpitOffset: [number, number, number];
  hoodOffset: [number, number, number];
  chaseDistance: number;
  chaseHeight: number;
}

export interface VehicleCustomization {
  color: string;
  wheelStyle: WheelStyleId;
  wheelSize: number; // 0.85 - 1.18
  engineTune: number; // 0.7 - 1.5
  transmissionTune: number; // 0.85 - 1.25 (shorter to longer)
  suspensionTune: number; // 0.7 - 1.4
  handlingTune: number; // 0.7 - 1.4
  tyreGripTune: number; // 0.75 - 1.35
}

export interface GameSettings {
  vehicleId: VehicleId;
  customization: VehicleCustomization;
  biome: BiomeId;
  roadStyle: RoadStyleId;
  roadWidth: number; // 6.5 - 14 metres
  weather: WeatherId;
  season: SeasonId;
  timeOfDay: TimeOfDayId;
  dynamicTime: boolean;
  worldSeed: string;
  quality: QualityId;
  cameraMode: CameraModeId;
  cameraDistance: number; // multiplier 0.75 - 1.5
  cameraHeight: number; // offset -0.5 to 1.5
  autodriveMode: AutodriveModeId;
  cruiseSpeedKmh: number;
  absEnabled: boolean;
  steeringSensitivity: number; // 0.5 - 1.5
  mouseSteering: boolean;
  speedUnit: SpeedUnit;
  masterVolume: number;
  engineVolume: number;
  environmentVolume: number;
  muted: boolean;
  headlights: 'auto' | 'on' | 'off';
}

export interface HudTelemetry {
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  gear: number; // -1 = R, 0 = N, 1..n
  distanceKm: number;
  boostCharge: number; // 0..1
  boosting: boolean;
  offRoad: boolean;
  absActive: boolean;
  handbrake: boolean;
  headlightsOn: boolean;
  elevationM: number;
  timeHour: number;
  fps: number;
  slipRatio: number;
  avgSpeedKmh?: number;
  curvePreview?: Array<[number, number]>;
}

export const VEHICLE_SPECS: Record<VehicleId, VehicleSpec> = {
  coupe: {
    id: 'coupe',
    name: 'GT Coupe',
    category: 'Grand Tourer',
    massKg: 1420,
    enginePowerKw: 225,
    peakTorqueNm: 410,
    peakTorqueRpm: 4200,
    idleRpm: 820,
    redlineRpm: 6900,
    gearRatios: [3.6, 2.15, 1.48, 1.12, 0.88, 0.71],
    finalDrive: 3.45,
    wheelRadius: 0.33,
    wheelbase: 2.68,
    trackWidth: 1.56,
    cgHeight: 0.48,
    dragCoeff: 0.29,
    frontalArea: 2.08,
    rollingResistance: 0.014,
    tyreGrip: 1.08,
    brakeForceN: 16500,
    suspensionStiffness: 1.05,
    suspensionDamping: 0.9,
    maxSteerAngleDeg: 32,
    length: 4.46,
    width: 1.88,
    height: 1.32,
    defaultColor: '#ecebe6',
    cockpitOffset: [-0.36, 1.04, -0.18],
    hoodOffset: [0, 1.02, 0.82],
    chaseDistance: 6.4,
    chaseHeight: 2.35,
  },
  hatchback: {
    id: 'hatchback',
    name: 'Compact Hatch',
    category: 'City & Backroad',
    massKg: 1210,
    enginePowerKw: 148,
    peakTorqueNm: 265,
    peakTorqueRpm: 3800,
    idleRpm: 800,
    redlineRpm: 6500,
    gearRatios: [3.75, 2.18, 1.45, 1.08, 0.85],
    finalDrive: 3.72,
    wheelRadius: 0.31,
    wheelbase: 2.52,
    trackWidth: 1.48,
    cgHeight: 0.54,
    dragCoeff: 0.32,
    frontalArea: 2.18,
    rollingResistance: 0.013,
    tyreGrip: 1.0,
    brakeForceN: 14000,
    suspensionStiffness: 0.92,
    suspensionDamping: 0.84,
    maxSteerAngleDeg: 35,
    length: 4.02,
    width: 1.79,
    height: 1.46,
    defaultColor: '#4e79a7',
    cockpitOffset: [-0.34, 1.15, -0.05],
    hoodOffset: [0, 1.08, 0.72],
    chaseDistance: 5.9,
    chaseHeight: 2.35,
  },
  sedan: {
    id: 'sedan',
    name: 'Touring Sedan',
    category: 'Executive Cruiser',
    massKg: 1620,
    enginePowerKw: 195,
    peakTorqueNm: 360,
    peakTorqueRpm: 3600,
    idleRpm: 760,
    redlineRpm: 6400,
    gearRatios: [3.85, 2.25, 1.52, 1.14, 0.88, 0.69],
    finalDrive: 3.25,
    wheelRadius: 0.34,
    wheelbase: 2.86,
    trackWidth: 1.6,
    cgHeight: 0.52,
    dragCoeff: 0.27,
    frontalArea: 2.24,
    rollingResistance: 0.013,
    tyreGrip: 1.02,
    brakeForceN: 17500,
    suspensionStiffness: 0.86,
    suspensionDamping: 0.95,
    maxSteerAngleDeg: 33,
    length: 4.78,
    width: 1.88,
    height: 1.44,
    defaultColor: '#d9d6cf',
    cockpitOffset: [-0.37, 1.13, -0.1],
    hoodOffset: [0, 1.06, 0.95],
    chaseDistance: 6.9,
    chaseHeight: 2.45,
  },
  sports_car: {
    id: 'sports_car',
    name: 'Apex Roadster',
    category: 'Track Sport',
    massKg: 1290,
    enginePowerKw: 310,
    peakTorqueNm: 495,
    peakTorqueRpm: 5000,
    idleRpm: 920,
    redlineRpm: 7800,
    gearRatios: [3.4, 2.22, 1.58, 1.21, 0.96, 0.78],
    finalDrive: 3.65,
    wheelRadius: 0.33,
    wheelbase: 2.55,
    trackWidth: 1.62,
    cgHeight: 0.42,
    dragCoeff: 0.3,
    frontalArea: 1.94,
    rollingResistance: 0.015,
    tyreGrip: 1.2,
    brakeForceN: 20000,
    suspensionStiffness: 1.32,
    suspensionDamping: 1.05,
    maxSteerAngleDeg: 30,
    length: 4.34,
    width: 1.92,
    height: 1.24,
    defaultColor: '#e09f3e',
    cockpitOffset: [-0.35, 0.96, -0.2],
    hoodOffset: [0, 0.93, 0.8],
    chaseDistance: 6.2,
    chaseHeight: 2.2,
  },
  supercar: {
    id: 'supercar',
    name: 'Veloce V10',
    category: 'Exotic Supercar',
    massKg: 1380,
    enginePowerKw: 490,
    peakTorqueNm: 620,
    peakTorqueRpm: 6200,
    idleRpm: 1050,
    redlineRpm: 8700,
    gearRatios: [3.15, 2.15, 1.6, 1.24, 1.0, 0.82, 0.67],
    finalDrive: 3.55,
    wheelRadius: 0.34,
    wheelbase: 2.66,
    trackWidth: 1.68,
    cgHeight: 0.38,
    dragCoeff: 0.28,
    frontalArea: 1.88,
    rollingResistance: 0.016,
    tyreGrip: 1.32,
    brakeForceN: 24500,
    suspensionStiffness: 1.5,
    suspensionDamping: 1.15,
    maxSteerAngleDeg: 28,
    length: 4.56,
    width: 2.02,
    height: 1.14,
    defaultColor: '#b52e3a',
    cockpitOffset: [-0.35, 0.9, -0.15],
    hoodOffset: [0, 0.82, 0.95],
    chaseDistance: 6.3,
    chaseHeight: 2.1,
  },
  suv: {
    id: 'suv',
    name: 'Highland SUV',
    category: 'All-Terrain',
    massKg: 2150,
    enginePowerKw: 240,
    peakTorqueNm: 510,
    peakTorqueRpm: 3000,
    idleRpm: 720,
    redlineRpm: 5800,
    gearRatios: [4.1, 2.45, 1.64, 1.2, 0.92, 0.72],
    finalDrive: 3.58,
    wheelRadius: 0.4,
    wheelbase: 2.92,
    trackWidth: 1.72,
    cgHeight: 0.72,
    dragCoeff: 0.38,
    frontalArea: 2.86,
    rollingResistance: 0.018,
    tyreGrip: 1.02,
    brakeForceN: 22500,
    suspensionStiffness: 0.78,
    suspensionDamping: 0.82,
    maxSteerAngleDeg: 34,
    length: 4.86,
    width: 2.0,
    height: 1.82,
    defaultColor: '#3d5a45',
    cockpitOffset: [-0.42, 1.44, -0.05],
    hoodOffset: [0, 1.32, 0.95],
    chaseDistance: 7.4,
    chaseHeight: 2.95,
  },
  bus: {
    id: 'bus',
    name: 'Scenic Coach',
    category: 'Panorama Bus',
    massKg: 9800,
    enginePowerKw: 310,
    peakTorqueNm: 1550,
    peakTorqueRpm: 1650,
    idleRpm: 580,
    redlineRpm: 2600,
    gearRatios: [6.1, 3.85, 2.55, 1.72, 1.22, 0.88],
    finalDrive: 3.9,
    wheelRadius: 0.52,
    wheelbase: 5.8,
    trackWidth: 2.18,
    cgHeight: 1.22,
    dragCoeff: 0.58,
    frontalArea: 7.8,
    rollingResistance: 0.015,
    tyreGrip: 0.86,
    brakeForceN: 72000,
    suspensionStiffness: 0.72,
    suspensionDamping: 1.0,
    maxSteerAngleDeg: 36,
    length: 10.6,
    width: 2.54,
    height: 3.25,
    defaultColor: '#d9a441',
    cockpitOffset: [-0.68, 2.08, 4.15],
    hoodOffset: [0, 1.65, 5.1],
    chaseDistance: 14.5,
    chaseHeight: 4.8,
  },
  motorcycle: {
    id: 'motorcycle',
    name: 'Strada 900',
    category: 'Sport Tourer Bike',
    massKg: 215,
    enginePowerKw: 112,
    peakTorqueNm: 104,
    peakTorqueRpm: 7200,
    idleRpm: 1200,
    redlineRpm: 10800,
    gearRatios: [2.85, 2.05, 1.62, 1.34, 1.15, 1.0],
    finalDrive: 2.7,
    wheelRadius: 0.31,
    wheelbase: 1.44,
    trackWidth: 0.32,
    cgHeight: 0.62,
    dragCoeff: 0.55,
    frontalArea: 0.68,
    rollingResistance: 0.015,
    tyreGrip: 1.16,
    brakeForceN: 2700,
    suspensionStiffness: 1.25,
    suspensionDamping: 0.96,
    maxSteerAngleDeg: 32,
    length: 2.12,
    width: 0.78,
    height: 1.18,
    defaultColor: '#2d3142',
    cockpitOffset: [0, 1.24, -0.05],
    hoodOffset: [0, 1.05, 0.5],
    chaseDistance: 4.6,
    chaseHeight: 1.88,
  },
};

export interface BiomeConfig {
  id: BiomeId;
  name: string;
  description: string;
  terrainLowColor: string;
  terrainMidColor: string;
  terrainHighColor: string;
  rockColor: string;
  roadColor: string;
  shoulderColor: string;
  fogColorDay: string;
  fogDensity: number;
  hillAmp: number;
  mountainAmp: number;
  curvatureScale: number;
  elevationScale: number;
  treeDensity: number;
  bushDensity: number;
  rockDensity: number;
  flowerDensity: number;
  hasOcean: boolean;
  oceanLevel: number;
  treeStyle: 'mixed' | 'pine' | 'palm' | 'forest' | 'desert' | 'snow_pine';
  guardrailSteepness: number;
}

export const BIOME_CONFIGS: Record<BiomeId, BiomeConfig> = {
  green_hills: {
    id: 'green_hills',
    name: 'Green Hills',
    description: 'Rolling meadows, stone walls & birch groves',
    terrainLowColor: '#445916',
    terrainMidColor: '#5e7320',
    terrainHighColor: '#889438',
    rockColor: '#666353',
    roadColor: '#3a3937',
    shoulderColor: '#5b6c29',
    fogColorDay: '#ede4b6',
    fogDensity: 0.00095,
    hillAmp: 30,
    mountainAmp: 66,
    curvatureScale: 1.0,
    elevationScale: 1.0,
    treeDensity: 0.42,
    bushDensity: 0.65,
    rockDensity: 0.22,
    flowerDensity: 0.68,
    hasOcean: false,
    oceanLevel: -12,
    treeStyle: 'mixed',
    guardrailSteepness: 0.24,
  },
  mountain: {
    id: 'mountain',
    name: 'Alpine Peaks',
    description: 'Dramatic peaks, rocky cliffs & steep switchbacks',
    terrainLowColor: '#364d2e',
    terrainMidColor: '#565b4a',
    terrainHighColor: '#c9d4de',
    rockColor: '#5a5d63',
    roadColor: '#313339',
    shoulderColor: '#5d5b54',
    fogColorDay: '#b4c9db',
    fogDensity: 0.002,
    hillAmp: 40,
    mountainAmp: 126,
    curvatureScale: 1.38,
    elevationScale: 1.75,
    treeDensity: 0.48,
    bushDensity: 0.35,
    rockDensity: 0.8,
    flowerDensity: 0.16,
    hasOcean: false,
    oceanLevel: -30,
    treeStyle: 'pine',
    guardrailSteepness: 0.14,
  },
  coastal: {
    id: 'coastal',
    name: 'Coastal Cliffs',
    description: 'Turquoise ocean, golden beaches & breezy curves',
    terrainLowColor: '#bfa87a',
    terrainMidColor: '#4c6d36',
    terrainHighColor: '#6f6d57',
    rockColor: '#6a6458',
    roadColor: '#383a3e',
    shoulderColor: '#918264',
    fogColorDay: '#b0d1e3',
    fogDensity: 0.0017,
    hillAmp: 16,
    mountainAmp: 44,
    curvatureScale: 0.92,
    elevationScale: 0.68,
    treeDensity: 0.4,
    bushDensity: 0.5,
    rockDensity: 0.45,
    flowerDensity: 0.35,
    hasOcean: true,
    oceanLevel: -3.5,
    treeStyle: 'palm',
    guardrailSteepness: 0.18,
  },
  forest: {
    id: 'forest',
    name: 'Cedar Forest',
    description: 'Tall conifers, dappled clearings & mossy banks',
    terrainLowColor: '#283f22',
    terrainMidColor: '#355128',
    terrainHighColor: '#48543c',
    rockColor: '#52554f',
    roadColor: '#2d2f33',
    shoulderColor: '#574c3b',
    fogColorDay: '#a9bfb7',
    fogDensity: 0.0028,
    hillAmp: 20,
    mountainAmp: 58,
    curvatureScale: 1.08,
    elevationScale: 0.95,
    treeDensity: 1.0,
    bushDensity: 0.95,
    rockDensity: 0.4,
    flowerDensity: 0.3,
    hasOcean: false,
    oceanLevel: -20,
    treeStyle: 'forest',
    guardrailSteepness: 0.25,
  },
  desert: {
    id: 'desert',
    name: 'Red Desert',
    description: 'Sweeping dunes, sandstone mesas & open horizons',
    terrainLowColor: '#b38b59',
    terrainMidColor: '#9e6a3e',
    terrainHighColor: '#7f482d',
    rockColor: '#734128',
    roadColor: '#3a3735',
    shoulderColor: '#a37e51',
    fogColorDay: '#dec2a4',
    fogDensity: 0.0018,
    hillAmp: 24,
    mountainAmp: 78,
    curvatureScale: 0.78,
    elevationScale: 0.85,
    treeDensity: 0.16,
    bushDensity: 0.22,
    rockDensity: 0.65,
    flowerDensity: 0.06,
    hasOcean: false,
    oceanLevel: -25,
    treeStyle: 'desert',
    guardrailSteepness: 0.3,
  },
  snow: {
    id: 'snow',
    name: 'Frozen Ridge',
    description: 'Crisp snowfields, frost pines & high alpine air',
    terrainLowColor: '#c2cdd8',
    terrainMidColor: '#b4c2d0',
    terrainHighColor: '#d9e2ea',
    rockColor: '#5d6772',
    roadColor: '#48525d',
    shoulderColor: '#aebbc8',
    fogColorDay: '#c2d0de',
    fogDensity: 0.0025,
    hillAmp: 26,
    mountainAmp: 95,
    curvatureScale: 1.06,
    elevationScale: 1.25,
    treeDensity: 0.5,
    bushDensity: 0.2,
    rockDensity: 0.55,
    flowerDensity: 0.0,
    hasOcean: false,
    oceanLevel: -25,
    treeStyle: 'snow_pine',
    guardrailSteepness: 0.16,
  },
};

export const PAINT_SWATCHES = [
  '#c84b31', // Terracotta Red
  '#e09f3e', // Ochre Gold
  '#3d5a45', // Highland Green
  '#4e79a7', // Slate Blue
  '#b52e3a', // Corsa Crimson
  '#d9d6cf', // Warm Chalk
  '#2d3142', // Graphite Navy
  '#1f2428', // Obsidian
  '#7e6b5a', // Bronze Taupe
  '#e8edf0', // Pearl White
];

export const DEFAULT_SETTINGS: GameSettings = {
  vehicleId: 'coupe',
  customization: {
    color: VEHICLE_SPECS.coupe.defaultColor,
    wheelStyle: 'sport',
    wheelSize: 1.0,
    engineTune: 1.0,
    transmissionTune: 1.0,
    suspensionTune: 1.0,
    handlingTune: 1.0,
    tyreGripTune: 1.0,
  },
  biome: 'green_hills',
  roadStyle: 'flowing',
  roadWidth: 8.4,
  weather: 'clear',
  season: 'summer',
  timeOfDay: 'evening',
  dynamicTime: false,
  worldSeed: 'FAST-ROADS-7',
  quality: 'high',
  cameraMode: 'third_person',
  cameraDistance: 1.0,
  cameraHeight: 0.0,
  autodriveMode: 'off',
  cruiseSpeedKmh: 95,
  absEnabled: true,
  steeringSensitivity: 1.0,
  mouseSteering: false,
  speedUnit: 'kmh',
  masterVolume: 0.75,
  engineVolume: 0.65,
  environmentVolume: 0.55,
  muted: false,
  headlights: 'auto',
};

const STORAGE_KEY = 'fast_roads_settings_v2';

export function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      ...parsed,
      customization: {
        ...DEFAULT_SETTINGS.customization,
        ...(parsed.customization ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function generateRandomSeed(): string {
  const words = [
    'RIDGE',
    'VALLEY',
    'COAST',
    'CREST',
    'DRIFT',
    'CEDAR',
    'SUMMIT',
    'HORIZON',
    'ALPINE',
    'CANYON',
    'SOLAR',
    'MEADOW',
  ];
  const word = words[Math.floor(Math.random() * words.length)];
  const num = Math.floor(100 + Math.random() * 899);
  return `${word}-${num}`;
}
