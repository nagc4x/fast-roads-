/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Hud } from './components/Hud';
import { SettingsDrawer } from './components/SettingsDrawer';
import { TitleOverlay } from './components/TitleOverlay';
import { GameEngine } from './game/engine';
import {
  loadSavedSettings,
  saveSettings,
  type AutodriveModeId,
  type BiomeId,
  type CameraModeId,
  type GameSettings,
  type GameState,
  type HudTelemetry,
} from './game/types';

const CAMERA_ORDER: CameraModeId[] = ['third_person', 'cockpit', 'hood', 'chase'];

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  rpm: 820,
  redlineRpm: 6900,
  gear: 1,
  distanceKm: 0,
  boostCharge: 1,
  boosting: false,
  offRoad: false,
  absActive: false,
  handbrake: false,
  headlightsOn: false,
  elevationM: 0,
  timeHour: 16.4,
  fps: 60,
  slipRatio: 0,
};

function getInitialGameState(): GameState {
  if (typeof window === 'undefined') return 'title';
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1' ? 'playing' : 'title';
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [settings, setSettings] = useState<GameSettings>(() => loadSavedSettings());
  const [gameState, setGameState] = useState<GameState>(() => getInitialGameState());
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'drive' | 'world' | 'atmosphere' | 'system'>('drive');
  const [contextLost, setContextLost] = useState(false);

  const updateSettings = useCallback((patch: Partial<GameSettings>) => {
    setSettings((prev) => {
      const next: GameSettings = {
        ...prev,
        ...patch,
        customization: patch.customization
          ? { ...prev.customization, ...patch.customization }
          : prev.customization,
      };
      saveSettings(next);
      engineRef.current?.applySettings(next);
      return next;
    });
  }, []);

  const updateCustom = useCallback((patch: Partial<GameSettings['customization']>) => {
    setSettings((prev) => {
      const next: GameSettings = {
        ...prev,
        customization: { ...prev.customization, ...patch },
      };
      saveSettings(next);
      engineRef.current?.applySettings(next);
      return next;
    });
  }, []);

  // Mount WebGLRenderer once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initialSettings = loadSavedSettings();
    const initialState = getInitialGameState();

    const engine = new GameEngine(container, initialSettings, initialState, {
      onTelemetry: (t) => setTelemetry(t),
      onStateChange: (s) => {
        setGameState(s);
        if (s === 'paused') setSettingsOpen(true);
        else if (s === 'playing') setSettingsOpen(false);
      },
      onSettingsPatch: (patch) => {
        setSettings((prev) => {
          const next = { ...prev, ...patch };
          saveSettings(next);
          engine.applySettings(next);
          return next;
        });
      },
      onContextLost: (lost) => setContextLost(lost),
    });

    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    setSettingsOpen(false);
    engineRef.current?.setGameState('playing');
  }, []);

  const handleOpenSettings = useCallback((tab?: 'drive' | 'world' | 'atmosphere' | 'system') => {
    if (tab) setSettingsTab(tab);
    setSettingsOpen(true);
    if (gameState === 'playing') {
      engineRef.current?.setGameState('paused');
    }
  }, [gameState]);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
    if (gameState === 'paused') {
      engineRef.current?.setGameState('playing');
    }
  }, [gameState]);

  const handleReturnTitle = useCallback(() => {
    setSettingsOpen(false);
    engineRef.current?.setGameState('title');
  }, []);

  const handleCycleCamera = useCallback(() => {
    setSettings((prev) => {
      const idx = CAMERA_ORDER.indexOf(prev.cameraMode);
      const next = { ...prev, cameraMode: CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length] };
      saveSettings(next);
      engineRef.current?.applySettings(next);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    updateSettings({ muted: !settings.muted });
  }, [settings.muted, updateSettings]);

  const handleToggleHeadlights = useCallback(() => {
    const next =
      settings.headlights === 'auto'
        ? 'on'
        : settings.headlights === 'on'
        ? 'off'
        : 'auto';
    updateSettings({ headlights: next });
  }, [settings.headlights, updateSettings]);

  const handleResetVehicle = useCallback(() => {
    engineRef.current?.resetVehicle();
  }, []);

  const handleSetAutodrive = useCallback(
    (mode: AutodriveModeId) => {
      updateSettings({ autodriveMode: mode });
    },
    [updateSettings]
  );

  const handleSelectBiome = useCallback(
    (biome: BiomeId) => {
      updateSettings({ biome });
    },
    [updateSettings]
  );

  const handleTouchControl = useCallback((steer: number, throttle: number, brake: number) => {
    engineRef.current?.setTouchInput(steer, throttle, brake);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0b0e12]">
      {/* Isolated WebGL Canvas Mount */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Graceful WebGL Context Loss Fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0b0e12] p-6 text-center text-stone-200">
          <h1 className="font-display text-2xl font-semibold text-amber-400">
            Graphics context paused
          </h1>
          <p className="mt-2 max-w-sm text-sm text-stone-400">
            Your browser temporarily released the 3D display. Reload the page to continue driving.
          </p>
        </div>
      )}

      {/* Title Screen */}
      {gameState === 'title' && !settingsOpen && (
        <TitleOverlay
          settings={settings}
          onStart={handleStart}
          onOpenSettings={handleOpenSettings}
          onSelectBiome={handleSelectBiome}
        />
      )}

      {/* Active Driving HUD */}
      {gameState === 'playing' && !settingsOpen && (
        <Hud
          settings={settings}
          telemetry={telemetry}
          onOpenSettings={handleOpenSettings}
          onCycleCamera={handleCycleCamera}
          onToggleMute={handleToggleMute}
          onResetVehicle={handleResetVehicle}
          onToggleHeadlights={handleToggleHeadlights}
          onSetAutodrive={handleSetAutodrive}
          onTouchControl={handleTouchControl}
        />
      )}

      {/* Settings & Garage Drawer */}
      {settingsOpen && (
        <SettingsDrawer
          settings={settings}
          initialTab={settingsTab}
          onUpdate={updateSettings}
          onUpdateCustom={updateCustom}
          onClose={handleCloseSettings}
          onReturnTitle={handleReturnTitle}
        />
      )}
    </main>
  );
}
