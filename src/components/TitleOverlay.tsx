/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { BIOME_CONFIGS, type BiomeId, type GameSettings } from '../game/types';

interface TitleOverlayProps {
  settings: GameSettings;
  onStart: () => void;
  onOpenSettings: () => void;
  onSelectBiome: (biome: BiomeId) => void;
}

const QUICK_BIOMES: BiomeId[] = ['green_hills', 'mountain', 'coastal', 'forest', 'desert', 'snow'];

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  settings,
  onStart,
  onOpenSettings,
  onSelectBiome,
}) => {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10">
      {/* Subtle scrim in top-left corner for guaranteed title legibility over bright sky */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(ellipse 60% 55% at 14% 22%, rgba(8,12,18,0.58) 0%, rgba(8,12,18,0.18) 58%, rgba(8,12,18,0) 100%)',
        }}
      />

      {/* Top-Left Brand Lockup & Primary Start Action */}
      <div className="relative z-10 max-w-2xl pt-2">
        {/* Custom Inline SVG Title Emblem */}
        <svg
          viewBox="0 0 360 74"
          className="h-14 w-auto md:h-16"
          role="img"
          aria-label="FAST ROADS"
        >
          {/* Abstract converging road horizon mark */}
          <path
            d="M4 60 L22 14 L32 14 L20 60 Z"
            fill="#f59e0b"
          />
          <path
            d="M27 60 L37 14 L46 14 L48 60 Z"
            fill="#f5f1e8"
            fillOpacity="0.92"
          />
          <line
            x1="28.5"
            y1="20"
            x2="24"
            y2="56"
            stroke="#0b0e12"
            strokeWidth="2"
            strokeDasharray="6 5"
          />
          <text
            x="64"
            y="47"
            fill="#f7f4ee"
            fontFamily="Outfit, sans-serif"
            fontWeight="700"
            fontSize="41"
            letterSpacing="0.06em"
            style={{ textShadow: '0 2px 16px rgba(0,0,0,0.5)' }}
          >
            FAST ROADS
          </text>
          <text
            x="66"
            y="67"
            fill="rgba(245,241,232,0.78)"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontWeight="500"
            fontSize="12.5"
            letterSpacing="0.18em"
          >
            FIND YOUR ROAD. FEEL THE DRIVE.
          </text>
        </svg>

        <div className="pointer-events-auto mt-7 flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="cursor-pointer rounded-md bg-amber-500 px-8 py-3 font-display text-sm font-semibold tracking-wider text-stone-950 uppercase shadow-lg transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            Drive
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex cursor-pointer items-center gap-2 rounded-md border border-white/20 bg-[rgba(12,16,22,0.78)] px-4 py-3 text-sm font-medium text-stone-100 transition-colors hover:border-white/35 hover:bg-[rgba(20,26,34,0.88)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            <SlidersHorizontal className="h-4 w-4 text-amber-400" />
            Customize
          </button>
        </div>

        {/* Quick Scenic Region Selector */}
        <div className="pointer-events-auto mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-stone-200/85">
          {QUICK_BIOMES.map((id) => {
            const active = settings.biome === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectBiome(id)}
                className={`cursor-pointer border-b pb-0.5 whitespace-nowrap transition-colors ${
                  active
                    ? 'border-amber-400 font-semibold text-amber-300'
                    : 'border-transparent text-stone-200/80 hover:border-white/40 hover:text-white'
                }`}
              >
                {BIOME_CONFIGS[id].name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Safe Margin — Single Flat Control Hint Line */}
      <div className="relative z-10 flex items-center justify-between gap-4 text-xs tracking-wide text-stone-100/80">
        <p style={{ textShadow: '0 1px 6px rgba(0,0,0,0.85)' }}>
          WASD / Arrows Drive · Space Handbrake · Shift Boost · C Camera · H Lights · R Reset · Esc Settings
        </p>
        <span
          className="hidden font-mono text-[11px] text-stone-200/70 sm:inline tabular-nums"
          style={{ textShadow: '0 1px 6px rgba(0,0,0,0.85)' }}
        >
          Seed {settings.worldSeed}
        </span>
      </div>
    </div>
  );
};
