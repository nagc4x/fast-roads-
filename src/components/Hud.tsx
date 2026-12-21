/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import {
  Camera,
  Lightbulb,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BIOME_CONFIGS,
  type AutodriveModeId,
  type CameraModeId,
  type GameSettings,
  type HudTelemetry,
} from '../game/types';

interface HudProps {
  settings: GameSettings;
  telemetry: HudTelemetry;
  onOpenSettings: (tab?: 'drive' | 'world' | 'atmosphere' | 'system') => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onResetVehicle: () => void;
  onToggleHeadlights: () => void;
  onSetAutodrive: (mode: AutodriveModeId) => void;
  onTouchControl: (steer: number, throttle: number, brake: number) => void;
}

const CAMERA_LABELS: Record<CameraModeId, string> = {
  third_person: 'Chase',
  cockpit: 'Cockpit',
  hood: 'Hood',
  chase: 'Wide',
};

const AUTODRIVE_CYCLE: AutodriveModeId[] = ['off', 'autosteer', 'autospeed', 'full'];

const AUTODRIVE_LABELS: Record<AutodriveModeId, string> = {
  off: 'autodrive off',
  autosteer: 'autosteer',
  autospeed: 'autospeed',
  full: 'autodrive on',
};

export const Hud: React.FC<HudProps> = ({
  settings,
  telemetry,
  onOpenSettings,
  onCycleCamera,
  onToggleMute,
  onResetVehicle,
  onToggleHeadlights,
  onSetAutodrive,
  onTouchControl,
}) => {
  const speedVal =
    settings.speedUnit === 'mph'
      ? telemetry.speedKmh * 0.621371
      : telemetry.speedKmh;
  const displaySpeed = speedVal.toFixed(1);
  const speedUnitLong =
    settings.speedUnit === 'mph' ? 'miles per hour' : 'kilometers per hour';

  const distVal =
    settings.speedUnit === 'mph'
      ? telemetry.distanceKm * 0.621371
      : telemetry.distanceKm;
  const displayDist = distVal.toFixed(1);
  const distUnitLong = settings.speedUnit === 'mph' ? 'miles' : 'kilometers';

  const rpmRatio = Math.max(
    0,
    Math.min(1, telemetry.rpm / Math.max(1, telemetry.redlineRpm))
  );
  const gearLabel =
    telemetry.gear === -1 ? 'R' : telemetry.gear === 0 ? 'N' : String(telemetry.gear);

  const hour = Math.floor(telemetry.timeHour) % 24;
  const min = Math.floor((telemetry.timeHour % 1) * 60);
  const clockStr = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;

  // Build crisp smooth SVG path from live upcoming road-curve preview points
  const curveSvgPath = useMemo(() => {
    const pts = telemetry.curvePreview;
    if (!pts || pts.length < 2) {
      return 'M 50 54 L 50 10';
    }
    const coords = pts.map(([lat, fwd]) => {
      // Scale forward 0..160m -> y 54..10, lateral -> x 50 ± 36
      const x = Math.max(10, Math.min(90, 50 + lat * 0.56));
      const y = Math.max(8, Math.min(54, 54 - (fwd / 160) * 44));
      return [x, y] as const;
    });
    let d = `M ${coords[0][0].toFixed(1)} ${coords[0][1].toFixed(1)}`;
    for (let i = 1; i < coords.length; i++) {
      d += ` L ${coords[i][0].toFixed(1)} ${coords[i][1].toFixed(1)}`;
    }
    return d;
  }, [telemetry.curvePreview]);

  const handleCycleAutodrive = () => {
    const idx = AUTODRIVE_CYCLE.indexOf(settings.autodriveMode);
    const next = AUTODRIVE_CYCLE[(idx + 1) % AUTODRIVE_CYCLE.length];
    onSetAutodrive(next);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 md:p-6">
      {/* Subtle top-left corner scrim for clean readability against bright skies */}
      <div
        className="pointer-events-none fixed top-0 left-0 h-20 w-56"
        style={{
          background:
            'radial-gradient(ellipse 90% 90% at 10% 10%, rgba(12,18,16,0.36) 0%, rgba(12,18,16,0) 75%)',
        }}
      />
      {/* Ultra-soft bottom atmospheric scrim so floating numerals stay legible over bright roads */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 h-32"
        style={{
          background:
            'linear-gradient(to top, rgba(10,12,10,0.48) 0%, rgba(10,12,10,0.14) 55%, rgba(10,12,10,0) 100%)',
        }}
      />

      {/* Top Row: Quiet floating biome/time (left) + minimal icon controls (right) */}
      <div className="relative z-10 flex items-start justify-between gap-4">
        <div
          className="text-stone-50/90"
          style={{ textShadow: '0 1px 6px rgba(0,0,0,0.65)' }}
        >
          <div className="font-display text-xs font-medium tracking-wider uppercase opacity-90">
            {BIOME_CONFIGS[settings.biome].name}
          </div>
          <div className="mt-0.5 font-mono text-[11px] tracking-wider text-stone-100/75 tabular-nums">
            {clockStr}
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            aria-label={`Switch camera (${CAMERA_LABELS[settings.cameraMode]})`}
            title={`Camera: ${CAMERA_LABELS[settings.cameraMode]} (C)`}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded px-2 text-xs font-medium text-white transition-colors hover:bg-black/25"
            style={{ filter: 'drop-shadow(0 1px 5px rgba(0,0,0,0.85)) drop-shadow(0 0 2px rgba(0,0,0,0.65))' }}
          >
            <Camera className="h-4 w-4" />
            <span className="hidden sm:inline">{CAMERA_LABELS[settings.cameraMode]}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleHeadlights();
            }}
            aria-label="Toggle headlights"
            title={`Headlights: ${settings.headlights} (H)`}
            className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded transition-colors hover:bg-black/25 ${
              telemetry.headlightsOn ? 'text-amber-300' : 'text-white/95 hover:text-white'
            }`}
            style={{ filter: 'drop-shadow(0 1px 5px rgba(0,0,0,0.85)) drop-shadow(0 0 2px rgba(0,0,0,0.65))' }}
          >
            <Lightbulb className="h-4 w-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onResetVehicle();
            }}
            aria-label="Reset vehicle to road"
            title="Reset vehicle (R)"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded text-white/95 transition-colors hover:bg-black/25 hover:text-white"
            style={{ filter: 'drop-shadow(0 1px 5px rgba(0,0,0,0.85)) drop-shadow(0 0 2px rgba(0,0,0,0.65))' }}
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
            title={settings.muted ? 'Unmute (M)' : 'Mute (M)'}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded text-white/95 transition-colors hover:bg-black/25 hover:text-white"
            style={{ filter: 'drop-shadow(0 1px 5px rgba(0,0,0,0.85)) drop-shadow(0 0 2px rgba(0,0,0,0.65))' }}
          >
            {settings.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenSettings();
            }}
            aria-label="Open settings"
            title="Settings (Esc)"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded text-white/95 transition-colors hover:bg-black/25 hover:text-white"
            style={{ filter: 'drop-shadow(0 1px 5px rgba(0,0,0,0.85)) drop-shadow(0 0 2px rgba(0,0,0,0.65))' }}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Bottom Row: Reference-matched minimal floating telemetry */}
      <div className="relative z-10 flex items-end justify-between gap-4">
        {/* Bottom-Left: Distance Odometer + mobile touch controls */}
        <div className="flex flex-col gap-2.5">
          {/* Touch Driving Controls on small screens (anchored safely above center curve preview) */}
          <div className="pointer-events-auto fixed bottom-24 left-1/2 flex -translate-x-1/2 items-center gap-2 md:hidden">
            <button
              type="button"
              aria-label="Steer left"
              onTouchStart={() => onTouchControl(-1, 1, 0)}
              onTouchEnd={() => onTouchControl(0, 0, 0)}
              onMouseDown={() => onTouchControl(-1, 1, 0)}
              onMouseUp={() => onTouchControl(0, 0, 0)}
              className="flex h-11 w-11 items-center justify-center rounded border border-white/20 bg-black/45 text-lg text-white active:bg-amber-500/80"
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Steer right"
              onTouchStart={() => onTouchControl(1, 1, 0)}
              onTouchEnd={() => onTouchControl(0, 0, 0)}
              onMouseDown={() => onTouchControl(1, 1, 0)}
              onMouseUp={() => onTouchControl(0, 0, 0)}
              className="flex h-11 w-11 items-center justify-center rounded border border-white/20 bg-black/45 text-lg text-white active:bg-amber-500/80"
            >
              ›
            </button>
            <button
              type="button"
              aria-label="Accelerate"
              onTouchStart={() => onTouchControl(0, 1, 0)}
              onTouchEnd={() => onTouchControl(0, 0, 0)}
              className="flex h-11 items-center justify-center rounded border border-amber-300/40 bg-black/50 px-3 text-xs font-medium text-amber-200"
            >
              Gas
            </button>
            <button
              type="button"
              aria-label="Brake"
              onTouchStart={() => onTouchControl(0, 0, 1)}
              onTouchEnd={() => onTouchControl(0, 0, 0)}
              className="flex h-11 items-center justify-center rounded border border-white/20 bg-black/45 px-3 text-xs font-medium text-stone-200"
            >
              Brake
            </button>
          </div>

          <div
            className="flex flex-col items-start pl-1 text-stone-50"
            style={{ textShadow: '0 1px 10px rgba(0,0,0,0.8)' }}
          >
            <span
              className="font-mono text-2xl font-light tracking-wider tabular-nums md:text-[26px]"
              data-testid="distance-readout"
            >
              {displayDist}
            </span>
            <span className="font-mono text-[10px] tracking-[0.22em] text-stone-200/85 uppercase">
              {distUnitLong}
            </span>
          </div>
        </div>

        {/* Bottom-Center: Live Upcoming Road-Curve Preview SVG + Autodrive Toggle */}
        <div className="pointer-events-auto absolute bottom-0 left-1/2 flex -translate-x-1/2 flex-col items-center">
          <svg
            width="100"
            height="58"
            viewBox="0 0 100 58"
            className="overflow-visible"
            aria-label="Upcoming road curve preview"
            style={{ filter: 'drop-shadow(0 1px 5px rgba(0,0,0,0.75))' }}
          >
            {/* Outer dark outline */}
            <path
              d={curveSvgPath}
              fill="none"
              stroke="rgba(16,18,16,0.68)"
              strokeWidth="7.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Crisp pale inner road ribbon */}
            <path
              d={curveSvgPath}
              fill="none"
              stroke="rgba(244,242,235,0.94)"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Current vehicle marker dot */}
            <circle cx="50" cy="54" r="3" fill="rgba(24,26,24,0.8)" stroke="#f5f3ec" strokeWidth="1.2" />
          </svg>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              handleCycleAutodrive();
            }}
            data-testid="autodrive-toggle"
            className={`mt-0.5 cursor-pointer border-x px-3 py-0.5 font-mono text-[10px] tracking-[0.24em] uppercase transition-colors ${
              settings.autodriveMode !== 'off'
                ? 'border-amber-300/70 text-amber-200'
                : 'border-stone-200/45 text-stone-100/85 hover:border-white hover:text-white'
            }`}
            style={{ textShadow: '0 1px 6px rgba(0,0,0,0.85)' }}
          >
            {AUTODRIVE_LABELS[settings.autodriveMode]}
          </button>

          {/* Subtle Slow Roads PC bottom quick-tab bar */}
          <div
            className="mt-2 hidden items-center gap-5 font-mono text-[9px] tracking-[0.22em] text-stone-100/70 uppercase sm:flex"
            style={{ textShadow: '0 1px 5px rgba(0,0,0,0.85)' }}
          >
            <button
              type="button"
              tabIndex={-1}
              onClick={() => onOpenSettings('atmosphere')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Scene
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => onOpenSettings('drive')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Vehicle
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => onOpenSettings('world')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              World
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => onOpenSettings('system')}
              className="cursor-pointer transition-colors hover:text-white"
            >
              Settings
            </button>
          </div>
        </div>

        {/* Bottom-Right: Minimal Floating Speedometer + Gear + Whisper-thin RPM Line */}
        <div
          className="flex flex-col items-end pr-1 text-stone-50"
          style={{ textShadow: '0 1px 10px rgba(0,0,0,0.8)' }}
        >
          <div className="flex items-baseline gap-2">
            <span
              className="font-mono text-2xl font-light tracking-wider tabular-nums md:text-[26px]"
              data-testid="speed-readout"
            >
              {displaySpeed}
            </span>
            <span
              className="font-mono text-xs font-medium text-amber-300"
              data-testid="gear-readout"
            >
              {gearLabel}
            </span>
          </div>
          <span className="font-mono text-[10px] tracking-[0.2em] text-stone-200/85 uppercase">
            <span className="sm:hidden">{settings.speedUnit === 'mph' ? 'mph' : 'km/h'}</span>
            <span className="hidden sm:inline">{speedUnitLong}</span>
          </span>

          {/* Whisper-thin RPM progress hairline */}
          <div className="mt-1.5 h-[2px] w-28 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full origin-left transition-transform duration-75"
              style={{
                transform: `scaleX(${rpmRatio})`,
                backgroundColor: rpmRatio > 0.88 ? '#f87171' : 'rgba(245,240,220,0.88)',
              }}
            />
          </div>

          {typeof telemetry.avgSpeedKmh === 'number' && telemetry.avgSpeedKmh > 2 && (
            <div className="mt-1.5 hidden flex-col items-end font-mono text-stone-100/80 sm:flex">
              <span className="text-[11px] font-light tracking-wider tabular-nums">
                {(settings.speedUnit === 'mph'
                  ? telemetry.avgSpeedKmh * 0.621371
                  : telemetry.avgSpeedKmh
                ).toFixed(1)}
              </span>
              <span className="text-[8px] tracking-[0.2em] uppercase opacity-75">
                {settings.speedUnit === 'mph' ? 'Avg mph' : 'Avg km/h'}
              </span>
            </div>
          )}

          {(telemetry.offRoad || telemetry.absActive || telemetry.boosting) && (
            <div className="mt-1 flex items-center gap-2 font-mono text-[9px] tracking-[0.18em] text-amber-200 uppercase">
              {telemetry.boosting && <span>boost</span>}
              {telemetry.absActive && <span>abs</span>}
              {telemetry.offRoad && <span className="text-stone-200">off-road</span>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
