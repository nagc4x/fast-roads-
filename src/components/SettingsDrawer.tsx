/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Dices, X } from 'lucide-react';
import {
  BIOME_CONFIGS,
  generateRandomSeed,
  PAINT_SWATCHES,
  VEHICLE_SPECS,
  type BiomeId,
  type CameraModeId,
  type GameSettings,
  type QualityId,
  type RoadStyleId,
  type SeasonId,
  type TimeOfDayId,
  type VehicleId,
  type WeatherId,
  type WheelStyleId,
} from '../game/types';

type TabId = 'drive' | 'world' | 'atmosphere' | 'system';

interface SettingsDrawerProps {
  settings: GameSettings;
  initialTab?: TabId;
  onUpdate: (patch: Partial<GameSettings>) => void;
  onUpdateCustom: (patch: Partial<GameSettings['customization']>) => void;
  onClose: () => void;
  onReturnTitle: () => void;
}

const VEHICLE_LIST = Object.values(VEHICLE_SPECS);
const BIOME_LIST = Object.values(BIOME_CONFIGS);
const ROAD_STYLES: Array<{ id: RoadStyleId; label: string }> = [
  { id: 'flowing', label: 'Flowing' },
  { id: 'winding', label: 'Winding' },
  { id: 'highway', label: 'Highway' },
  { id: 'mountain_pass', label: 'Mountain Pass' },
  { id: 'valley', label: 'Valley' },
];
const WEATHERS: Array<{ id: WeatherId; label: string }> = [
  { id: 'clear', label: 'Clear' },
  { id: 'cloudy', label: 'Cloudy' },
  { id: 'overcast', label: 'Overcast' },
  { id: 'rain', label: 'Rain' },
  { id: 'heavy_rain', label: 'Heavy Rain' },
  { id: 'snow', label: 'Snow' },
  { id: 'fog', label: 'Fog' },
];
const TIMES: Array<{ id: TimeOfDayId; label: string }> = [
  { id: 'morning', label: 'Morning' },
  { id: 'noon', label: 'Noon' },
  { id: 'evening', label: 'Evening' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'night', label: 'Night' },
];
const SEASONS: Array<{ id: SeasonId; label: string }> = [
  { id: 'spring', label: 'Spring' },
  { id: 'summer', label: 'Summer' },
  { id: 'autumn', label: 'Autumn' },
  { id: 'winter', label: 'Winter' },
];
const WHEEL_STYLES: Array<{ id: WheelStyleId; label: string }> = [
  { id: 'sport', label: 'Sport' },
  { id: 'classic', label: 'Classic' },
  { id: 'aero', label: 'Aero' },
  { id: 'offroad', label: 'Off-Road' },
];
const QUALITIES: Array<{ id: QualityId; label: string }> = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'ultra', label: 'Ultra' },
];
const CAMERAS: Array<{ id: CameraModeId; label: string }> = [
  { id: 'third_person', label: 'Third-Person' },
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'hood', label: 'Hood' },
  { id: 'chase', label: 'Wide Chase' },
];

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  settings,
  initialTab = 'drive',
  onUpdate,
  onUpdateCustom,
  onClose,
  onReturnTitle,
}) => {
  const [tab, setTab] = useState<TabId>(initialTab);
  const [seedInput, setSeedInput] = useState(settings.worldSeed);

  const applySeed = () => {
    const clean = seedInput.trim().toUpperCase() || 'FAST-ROADS-7';
    setSeedInput(clean);
    onUpdate({ worldSeed: clean });
  };

  const randomizeSeed = () => {
    const next = generateRandomSeed();
    setSeedInput(next);
    onUpdate({ worldSeed: next });
  };

  return (
    <div
      className="fixed inset-0 z-30 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-label="Fast Roads settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full w-full max-w-sm flex-col border-l border-white/12 bg-[rgba(12,16,22,0.94)] text-stone-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 className="font-display text-base font-semibold tracking-wide">
            Settings & Garage
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-stone-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Strip */}
        <div className="grid grid-cols-4 border-b border-white/10 px-2">
          {(
            [
              { id: 'drive', label: 'Drive' },
              { id: 'world', label: 'World' },
              { id: 'atmosphere', label: 'Sky' },
              { id: 'system', label: 'View' },
            ] as Array<{ id: TabId; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`cursor-pointer border-b-2 py-2.5 text-xs font-medium transition-colors ${
                tab === t.id
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-stone-400 hover:text-stone-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Scrollable Content */}
        <div className="fr-scroll flex-1 space-y-6 overflow-y-auto px-5 py-5 text-xs">
          {tab === 'drive' && (
            <>
              <div>
                <div className="mb-2.5 font-medium text-stone-300">Vehicle</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {VEHICLE_LIST.map((v) => {
                    const active = settings.vehicleId === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          onUpdate({
                            vehicleId: v.id as VehicleId,
                            customization: {
                              ...settings.customization,
                              color: v.defaultColor,
                            },
                          });
                        }}
                        className={`cursor-pointer rounded-md border px-2.5 py-2 text-left transition-colors ${
                          active
                            ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                            : 'border-white/10 bg-white/4 text-stone-200 hover:border-white/25'
                        }`}
                      >
                        <div className="font-medium">{v.name}</div>
                        <div className="mt-0.5 text-[10px] text-stone-400">
                          {v.enginePowerKw} kW · {v.massKg} kg
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-2 font-medium text-stone-300">Paint Finish</div>
                <div className="flex flex-wrap gap-2">
                  {PAINT_SWATCHES.map((hex) => {
                    const active = settings.customization.color.toLowerCase() === hex.toLowerCase();
                    return (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Paint color ${hex}`}
                        onClick={() => onUpdateCustom({ color: hex })}
                        className={`h-7 w-7 cursor-pointer rounded-full border-2 transition-transform ${
                          active ? 'scale-110 border-amber-400' : 'border-white/20 hover:scale-105'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-2 font-medium text-stone-300">Wheels</div>
                <div className="grid grid-cols-4 gap-1">
                  {WHEEL_STYLES.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => onUpdateCustom({ wheelStyle: w.id })}
                      className={`cursor-pointer rounded px-2 py-1.5 text-[11px] transition-colors ${
                        settings.customization.wheelStyle === w.id
                          ? 'bg-amber-500 font-semibold text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
                <label className="mt-3 block">
                  <div className="mb-1 flex justify-between text-stone-300">
                    <span>Wheel Size</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(settings.customization.wheelSize * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.18}
                    step={0.01}
                    value={settings.customization.wheelSize}
                    onChange={(e) => onUpdateCustom({ wheelSize: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
              </div>

              <div className="space-y-3 border-t border-white/10 pt-4">
                <div className="font-medium text-stone-300">Vehicle Tuning</div>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Engine Power</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(settings.customization.engineTune * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={1.5}
                    step={0.05}
                    value={settings.customization.engineTune}
                    onChange={(e) => onUpdateCustom({ engineTune: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Gear Ratio Length</span>
                    <span className="font-mono tabular-nums">
                      {settings.customization.transmissionTune.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.25}
                    step={0.05}
                    value={settings.customization.transmissionTune}
                    onChange={(e) => onUpdateCustom({ transmissionTune: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Tyre Grip</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(settings.customization.tyreGripTune * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={settings.customization.tyreGripTune}
                    onChange={(e) => onUpdateCustom({ tyreGripTune: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Suspension Stiffness</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(settings.customization.suspensionTune * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={1.4}
                    step={0.05}
                    value={settings.customization.suspensionTune}
                    onChange={(e) => onUpdateCustom({ suspensionTune: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Cruise Speed (Autospeed)</span>
                    <span className="font-mono tabular-nums">{settings.cruiseSpeedKmh} km/h</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={200}
                    step={5}
                    value={settings.cruiseSpeedKmh}
                    onChange={(e) => onUpdate({ cruiseSpeedKmh: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between pt-1">
                  <span className="text-stone-300">ABS Braking Assist</span>
                  <input
                    type="checkbox"
                    checked={settings.absEnabled}
                    onChange={(e) => onUpdate({ absEnabled: e.target.checked })}
                    className="h-4 w-4 accent-amber-500"
                  />
                </label>
              </div>
            </>
          )}

          {tab === 'world' && (
            <>
              <div>
                <div className="mb-2 font-medium text-stone-300">Location</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {BIOME_LIST.map((b) => {
                    const active = settings.biome === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => onUpdate({ biome: b.id as BiomeId })}
                        className={`cursor-pointer rounded-md border px-2.5 py-2 text-left transition-colors ${
                          active
                            ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                            : 'border-white/10 bg-white/4 text-stone-200 hover:border-white/25'
                        }`}
                      >
                        <div className="font-medium">{b.name}</div>
                        <div className="mt-0.5 line-clamp-1 text-[10px] text-stone-400">
                          {b.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-2 font-medium text-stone-300">Road Style</div>
                <div className="flex flex-wrap gap-1.5">
                  {ROAD_STYLES.map((rs) => (
                    <button
                      key={rs.id}
                      type="button"
                      onClick={() => onUpdate({ roadStyle: rs.id })}
                      className={`cursor-pointer rounded px-2.5 py-1.5 text-[11px] transition-colors ${
                        settings.roadStyle === rs.id
                          ? 'bg-amber-500 font-semibold text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {rs.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block">
                <div className="mb-1 flex justify-between text-stone-300">
                  <span>Road Width</span>
                  <span className="font-mono tabular-nums">{settings.roadWidth.toFixed(1)} m</span>
                </div>
                <input
                  type="range"
                  min={6.5}
                  max={13.5}
                  step={0.5}
                  value={settings.roadWidth}
                  onChange={(e) => onUpdate({ roadWidth: Number(e.target.value) })}
                  className="fr-slider"
                />
              </label>

              <div>
                <div className="mb-2 font-medium text-stone-300">Season</div>
                <div className="grid grid-cols-4 gap-1">
                  {SEASONS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onUpdate({ season: s.id })}
                      className={`cursor-pointer rounded px-2 py-1.5 text-[11px] transition-colors ${
                        settings.season === s.id
                          ? 'bg-amber-500 font-semibold text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-white/10 pt-4">
                <label className="mb-2 block font-medium text-stone-300" htmlFor="seed-input">
                  World Seed
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="seed-input"
                    type="text"
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applySeed();
                    }}
                    className="flex-1 rounded-md border border-white/15 bg-black/40 px-2.5 py-2 font-mono text-xs text-stone-100 outline-none focus:border-amber-400"
                    placeholder="FAST-ROADS-7"
                  />
                  <button
                    type="button"
                    onClick={applySeed}
                    className="cursor-pointer rounded-md bg-amber-500 px-3 py-2 font-medium text-stone-950 hover:bg-amber-400"
                  >
                    Go
                  </button>
                  <button
                    type="button"
                    onClick={randomizeSeed}
                    aria-label="Randomize world seed"
                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border border-white/15 bg-white/6 text-stone-200 hover:bg-white/12"
                  >
                    <Dices className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === 'atmosphere' && (
            <>
              <div>
                <div className="mb-2 font-medium text-stone-300">Weather</div>
                <div className="flex flex-wrap gap-1.5">
                  {WEATHERS.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => onUpdate({ weather: w.id })}
                      className={`cursor-pointer rounded px-2.5 py-1.5 text-[11px] transition-colors ${
                        settings.weather === w.id
                          ? 'bg-amber-500 font-semibold text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 font-medium text-stone-300">Time of Day</div>
                <div className="flex flex-wrap gap-1.5">
                  {TIMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onUpdate({ timeOfDay: t.id })}
                      className={`cursor-pointer rounded px-2.5 py-1.5 text-[11px] transition-colors ${
                        settings.timeOfDay === t.id
                          ? 'bg-amber-500 font-semibold text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between pt-1">
                <span className="text-stone-300">Dynamic Day / Night Cycle</span>
                <input
                  type="checkbox"
                  checked={settings.dynamicTime}
                  onChange={(e) => onUpdate({ dynamicTime: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>

              <div>
                <div className="mb-2 font-medium text-stone-300">Headlights</div>
                <div className="grid grid-cols-3 gap-1">
                  {(['auto', 'on', 'off'] as const).map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => onUpdate({ headlights: h })}
                      className={`cursor-pointer rounded px-2 py-1.5 text-[11px] capitalize transition-colors ${
                        settings.headlights === h
                          ? 'bg-amber-500 font-semibold text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'system' && (
            <>
              <div>
                <div className="mb-2 font-medium text-stone-300">Camera View</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {CAMERAS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onUpdate({ cameraMode: c.id })}
                      className={`cursor-pointer rounded px-2.5 py-2 text-[11px] transition-colors ${
                        settings.cameraMode === c.id
                          ? 'bg-amber-500 font-semibold text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Camera Distance</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(settings.cameraDistance * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    value={settings.cameraDistance}
                    onChange={(e) => onUpdate({ cameraDistance: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Camera Height</span>
                    <span className="font-mono tabular-nums">
                      {settings.cameraHeight >= 0 ? '+' : ''}
                      {settings.cameraHeight.toFixed(1)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.5}
                    max={1.5}
                    step={0.1}
                    value={settings.cameraHeight}
                    onChange={(e) => onUpdate({ cameraHeight: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Steering Sensitivity</span>
                    <span className="font-mono tabular-nums">
                      {settings.steeringSensitivity.toFixed(1)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.5}
                    step={0.1}
                    value={settings.steeringSensitivity}
                    onChange={(e) => onUpdate({ steeringSensitivity: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-stone-300">Speed Units</span>
                <div className="flex gap-1">
                  {(['kmh', 'mph'] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => onUpdate({ speedUnit: u })}
                      className={`cursor-pointer rounded px-2.5 py-1 text-[11px] uppercase ${
                        settings.speedUnit === u
                          ? 'bg-amber-500 font-semibold text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {u === 'kmh' ? 'km/h' : 'mph'}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-stone-300">Mouse Steering</span>
                <input
                  type="checkbox"
                  checked={settings.mouseSteering}
                  onChange={(e) => onUpdate({ mouseSteering: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>

              <div>
                <div className="mb-2 font-medium text-stone-300">Graphics Quality</div>
                <div className="grid grid-cols-4 gap-1">
                  {QUALITIES.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onUpdate({ quality: q.id })}
                      className={`cursor-pointer rounded px-2 py-1.5 text-[11px] transition-colors ${
                        settings.quality === q.id
                          ? 'bg-amber-500 font-semibold text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 border-t border-white/10 pt-4">
                <div className="font-medium text-stone-300">Audio</div>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Master Volume</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(settings.masterVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.masterVolume}
                    onChange={(e) => onUpdate({ masterVolume: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Engine & Tyres</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(settings.engineVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.engineVolume}
                    onChange={(e) => onUpdate({ engineVolume: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
                <label className="block">
                  <div className="mb-1 flex justify-between text-stone-400">
                    <span>Wind & Weather</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(settings.environmentVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.environmentVolume}
                    onChange={(e) => onUpdate({ environmentVolume: Number(e.target.value) })}
                    className="fr-slider"
                  />
                </label>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 border-t border-white/10 px-5 py-3">
          <button
            type="button"
            onClick={onReturnTitle}
            className="cursor-pointer rounded-md px-3 py-2 text-xs text-stone-400 transition-colors hover:bg-white/8 hover:text-stone-100"
          >
            Title Screen
          </button>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-md bg-amber-500 px-5 py-2 text-xs font-semibold text-stone-950 transition-colors hover:bg-amber-400"
          >
            Resume Driving
          </button>
        </div>
      </aside>
    </div>
  );
};
