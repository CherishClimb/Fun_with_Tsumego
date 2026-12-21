import { DEFAULT_PACK_ID, packStorageKey, readPackStorage } from './packScope';
import type { Difficulty } from './types';

export interface RunSummary {
  id: string;
  nickname: string;
  score: number;
  solvedCount: number;
  attemptedCount: number;
  accuracy: number;
  hardSolved: number;
  streakBest: number;
  finishedAt: string;
  rankRange?: string;
}
const KEY = 'fun_with_tsumego_hall_of_fame_v1';
const NICKNAME_KEY = 'fun_with_tsumego_rush_nickname';
export const runPoints = (difficulty: Difficulty, streak: number): number =>
  ({ easy: 1, intermediate: 3, hard: 5 })[difficulty] + (streak > 0 && streak % 5 === 0 ? 1 : 0);
export const normalizeNickname = (value: string): string => value.trim().slice(0, 24) || 'Anonymous Stone';
export function getNickname(): string {
  try { return normalizeNickname(localStorage.getItem(NICKNAME_KEY) ?? ''); } catch { return 'Anonymous Stone'; }
}
export function rememberNickname(value: string): void {
  try { localStorage.setItem(NICKNAME_KEY, normalizeNickname(value)); } catch { /* Local storage unavailable. */ }
}
export function getRuns(packId = DEFAULT_PACK_ID): RunSummary[] {
  try {
    const value: unknown = JSON.parse(readPackStorage(KEY, packId).raw ?? '[]');
    if (!Array.isArray(value)) return [];
    return sortRuns(value.filter((p): p is RunSummary => p && typeof p.id === 'string' &&
      typeof p.nickname === 'string' && p.nickname.length > 0 && p.nickname.length <= 24 &&
      ['score', 'solvedCount', 'attemptedCount', 'hardSolved', 'streakBest'].every(k => Number.isSafeInteger(p[k]) && p[k] >= 0) &&
      p.solvedCount <= p.attemptedCount && p.hardSolved <= p.solvedCount && p.streakBest <= p.solvedCount &&
      Number.isFinite(p.accuracy) && p.accuracy >= 0 && p.accuracy <= 1 &&
      typeof p.finishedAt === 'string' && Number.isFinite(Date.parse(p.finishedAt)) &&
      (p.rankRange === undefined || (typeof p.rankRange === 'string' && p.rankRange.length <= 24)))).slice(0, 25);
  } catch { return []; }
}
export function sortRuns(runs: RunSummary[]): RunSummary[] {
  return [...runs].sort((a, b) => b.score - a.score || b.accuracy - a.accuracy ||
    b.hardSolved - a.hardSolved || Date.parse(a.finishedAt) - Date.parse(b.finishedAt));
}
export function saveRun(run: RunSummary, packId = DEFAULT_PACK_ID): boolean {
  try {
    localStorage.setItem(packStorageKey(KEY, packId), JSON.stringify(sortRuns([...getRuns(packId).filter(p => p.id !== run.id), run]).slice(0, 25)));
    return true;
  } catch { return false; }
}
export function clearRuns(packId = DEFAULT_PACK_ID): boolean {
  try { localStorage.setItem(packStorageKey(KEY, packId), '[]'); return true; } catch { return false; }
}
