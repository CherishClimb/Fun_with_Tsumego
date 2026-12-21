import { DEFAULT_PACK_ID, packStorageKey } from './packScope';
import type { Difficulty, Puzzle } from './types';

export interface RankRange {
  minRank: number;
  maxRank: number;
}

export interface RankPreset extends RankRange {
  id: string;
  label: string;
}

export interface EffectiveRank {
  value: number;
  label: string;
  source: 'ai' | 'fallback';
}

// Numeric Go/Weiqi rank scale: 30k = -29 ... 1k = 0, 1d = 1 ... 9d = 9
export const FULL_MIN_RANK = -29; // 30k
export const FULL_MAX_RANK = 9; // 9d

// Practical dropdown bounds matching KataGo's tagging scale (~15k to ~5d)
export const SELECTOR_MIN_RANK = -14; // 15k
export const SELECTOR_MAX_RANK = 5; // 5d

export const DEFAULT_RANK_RANGE: RankRange = {
  minRank: FULL_MIN_RANK,
  maxRank: FULL_MAX_RANK,
};

export const RANK_PRESETS: RankPreset[] = [
  { id: 'all', label: 'All', minRank: FULL_MIN_RANK, maxRank: FULL_MAX_RANK },
  { id: '15k-10k', label: '15k–10k', minRank: -14, maxRank: -9 },
  { id: '9k-2k', label: '9k–2k', minRank: -8, maxRank: -1 },
  { id: '15k-1d', label: '15k–1d', minRank: -14, maxRank: 1 },
];

// Fallback rank values when a puzzle does not yet have a KataGo aiRank tag
const DIFFICULTY_FALLBACK_RANK: Record<Difficulty, number> = {
  easy: -11, // ~12k (midpoint of ~15k–10k)
  intermediate: -6, // ~7k (midpoint of ~9k–4k)
  hard: 0, // ~1k (midpoint of ~3k–3d+)
};

const RANK_STORAGE_PREFIX = 'fun_with_tsumego_rank_range_v1';

export function parseRank(raw?: string | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^~\s*/, '').replace(/\+$/, '').trim();
  const match = cleaned.match(/^(\d{1,2})\s*([kdKD])$/);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  if (unit === 'k') {
    if (num < 1 || num > 30) return null;
    return 1 - num; // 1k -> 0, 15k -> -14, 30k -> -29
  }
  if (num < 1 || num > 9) return null;
  return num; // 1d -> 1, 9d -> 9
}

export function formatRank(value: number): string {
  const clamped = Math.max(FULL_MIN_RANK, Math.min(FULL_MAX_RANK, Math.round(value)));
  return clamped <= 0 ? `${1 - clamped}k` : `${clamped}d`;
}

export function isValidRankRange(value: unknown): value is RankRange {
  if (!value || typeof value !== 'object') return false;
  const r = value as RankRange;
  return (
    Number.isInteger(r.minRank) &&
    Number.isInteger(r.maxRank) &&
    r.minRank >= FULL_MIN_RANK &&
    r.maxRank <= FULL_MAX_RANK &&
    r.minRank <= r.maxRank
  );
}

/**
 * Normalize a rank range: swaps endpoints automatically if minRank > maxRank
 * and clamps values to the supported Go rank scale (-29..9).
 */
export function normalizeRankRange(minRank: number, maxRank: number): RankRange {
  const a = Math.max(FULL_MIN_RANK, Math.min(FULL_MAX_RANK, Math.round(minRank)));
  const b = Math.max(FULL_MIN_RANK, Math.min(FULL_MAX_RANK, Math.round(maxRank)));
  return a <= b ? { minRank: a, maxRank: b } : { minRank: b, maxRank: a };
}

export function isAllRankRange(range: RankRange): boolean {
  const norm = normalizeRankRange(range.minRank, range.maxRank);
  return norm.minRank <= FULL_MIN_RANK && norm.maxRank >= FULL_MAX_RANK;
}

export function isSameRankRange(a: RankRange, b: RankRange): boolean {
  const na = normalizeRankRange(a.minRank, a.maxRank);
  const nb = normalizeRankRange(b.minRank, b.maxRank);
  return na.minRank === nb.minRank && na.maxRank === nb.maxRank;
}

export function formatRankRange(range?: RankRange | null): string {
  if (!range) return 'All';
  const norm = normalizeRankRange(range.minRank, range.maxRank);
  if (isAllRankRange(norm)) return 'All';
  if (norm.minRank === norm.maxRank) return formatRank(norm.minRank);
  return `${formatRank(norm.minRank)}–${formatRank(norm.maxRank)}`;
}

/**
 * Keep the Blitz Hall of Fame fair: only default full-pool ("All") runs qualify
 * for the standard mixed-rank leaderboard. Custom filtered runs stay playable
 * as unranked runs so players cannot farm easy-only scores onto the leaderboard.
 */
export function isLeaderboardEligibleRange(range: RankRange): boolean {
  return isAllRankRange(range);
}

export function getSelectableRankOptions(): { value: number; label: string }[] {
  const options: { value: number; label: string }[] = [];
  for (let v = SELECTOR_MIN_RANK; v <= SELECTOR_MAX_RANK; v++) {
    options.push({ value: v, label: formatRank(v) });
  }
  return options;
}

export function getEffectiveRank(puzzle: Pick<Puzzle, 'aiRank' | 'difficulty'>): EffectiveRank {
  const parsed = parseRank(puzzle.aiRank);
  if (parsed !== null) {
    return {
      value: parsed,
      label: formatRank(parsed),
      source: 'ai',
    };
  }
  const fallback = DIFFICULTY_FALLBACK_RANK[puzzle.difficulty] ?? -6;
  return {
    value: fallback,
    label: formatRank(fallback),
    source: 'fallback',
  };
}

export function filterPuzzlesByRankRange<T extends Pick<Puzzle, 'aiRank' | 'difficulty'>>(
  puzzles: T[],
  range: RankRange
): T[] {
  const norm = normalizeRankRange(range.minRank, range.maxRank);
  if (isAllRankRange(norm)) return puzzles;
  return puzzles.filter((puzzle) => {
    const rank = getEffectiveRank(puzzle).value;
    return rank >= norm.minRank && rank <= norm.maxRank;
  });
}

export function groupByDifficulty(puzzles: Puzzle[]): Record<Difficulty, Puzzle[]> {
  const grouped: Record<Difficulty, Puzzle[]> = {
    easy: [],
    intermediate: [],
    hard: [],
  };
  for (const puzzle of puzzles) {
    grouped[puzzle.difficulty].push(puzzle);
  }
  return grouped;
}

export function loadSavedRankRange(mode: 'rush' | 'pk', packId = DEFAULT_PACK_ID): RankRange {
  try {
    const raw = localStorage.getItem(packStorageKey(`${RANK_STORAGE_PREFIX}:${mode}`, packId));
    if (!raw) return { ...DEFAULT_RANK_RANGE };
    const parsed = JSON.parse(raw) as Partial<RankRange>;
    if (
      typeof parsed.minRank === 'number' &&
      typeof parsed.maxRank === 'number' &&
      Number.isFinite(parsed.minRank) &&
      Number.isFinite(parsed.maxRank)
    ) {
      return normalizeRankRange(parsed.minRank, parsed.maxRank);
    }
    return { ...DEFAULT_RANK_RANGE };
  } catch {
    return { ...DEFAULT_RANK_RANGE };
  }
}

export function saveRankRange(
  mode: 'rush' | 'pk',
  range: RankRange,
  packId = DEFAULT_PACK_ID
): void {
  try {
    const norm = normalizeRankRange(range.minRank, range.maxRank);
    localStorage.setItem(
      packStorageKey(`${RANK_STORAGE_PREFIX}:${mode}`, packId),
      JSON.stringify(norm)
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
