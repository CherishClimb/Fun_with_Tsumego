import React, { useMemo } from 'react';
import {
  formatRankRange,
  getSelectableRankOptions,
  isAllRankRange,
  isSameRankRange,
  normalizeRankRange,
  RANK_PRESETS,
  SELECTOR_MAX_RANK,
  SELECTOR_MIN_RANK,
  type RankRange,
} from '../utils/rankScale';

interface RankRangeSelectorProps {
  value: RankRange;
  onChange: (next: RankRange) => void;
  availableCount: number;
  minRequired?: number;
  showFairnessNote?: boolean;
  label?: string;
}

export const RankRangeSelector: React.FC<RankRangeSelectorProps> = ({
  value,
  onChange,
  availableCount,
  minRequired = 1,
  showFairnessNote = false,
  label = 'Rank Range (AI est.)',
}) => {
  const options = useMemo(() => getSelectableRankOptions(), []);
  const norm = normalizeRankRange(value.minRank, value.maxRank);
  const allSelected = isAllRankRange(norm);
  const notEnough = availableCount < minRequired;

  // Clamp displayed dropdown values when "All" (-29..9) is active
  const displayMin = Math.max(SELECTOR_MIN_RANK, Math.min(SELECTOR_MAX_RANK, norm.minRank));
  const displayMax = Math.max(SELECTOR_MIN_RANK, Math.min(SELECTOR_MAX_RANK, norm.maxRank));

  const handleFromChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextMin = Number.parseInt(e.target.value, 10);
    const currentMax = allSelected ? SELECTOR_MAX_RANK : displayMax;
    onChange(normalizeRankRange(nextMin, currentMax));
  };

  const handleToChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextMax = Number.parseInt(e.target.value, 10);
    const currentMin = allSelected ? SELECTOR_MIN_RANK : displayMin;
    onChange(normalizeRankRange(currentMin, nextMax));
  };

  return (
    <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-left">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-stone-600">
          {label}
        </span>
        <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-stone-800 ring-1 ring-stone-200">
          {formatRankRange(norm)}
        </span>
      </div>

      {/* Preset pills (360px-safe 2x2 / 4-column grid, all >= 44px tall) */}
      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label="Rank range presets">
        {RANK_PRESETS.map((preset) => {
          const active = isSameRankRange(norm, preset);
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChange({ minRank: preset.minRank, maxRank: preset.maxRank })}
              aria-pressed={active}
              className={`min-h-[44px] rounded-xl border px-2 text-xs font-bold transition ${
                active
                  ? 'border-stone-900 bg-stone-900 text-white'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Custom From / To dropdowns (auto-swap if min > max) */}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="block text-[11px] font-semibold text-stone-600">
          From
          <select
            value={displayMin}
            onChange={handleFromChange}
            aria-label="Minimum rank"
            className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-sm font-semibold text-stone-900"
          >
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-[11px] font-semibold text-stone-600">
          To
          <select
            value={displayMax}
            onChange={handleToChange}
            aria-label="Maximum rank"
            className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-sm font-semibold text-stone-900"
          >
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Real-time count & fairness/hint messaging */}
      <div className="mt-2 flex flex-col gap-1" aria-live="polite">
        <p className={`text-xs font-semibold ${notEnough ? 'text-red-700' : 'text-stone-700'}`}>
          {availableCount} {availableCount === 1 ? 'puzzle' : 'puzzles'} available
          {notEnough && ` (need at least ${minRequired} — try a wider range)`}
        </p>

        {showFairnessNote && !allSelected && !notEnough && (
          <p className="text-[11px] text-amber-800">
            Custom range — unranked (only <strong>All</strong> submits to the standard Hall of Fame).
          </p>
        )}
      </div>
    </div>
  );
};
