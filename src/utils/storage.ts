import type { Difficulty, Puzzle, PuzzleManifest, StoredProgress } from './types';

const STORAGE_KEY = 'fun_with_tsumego_progress_v1';

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const DEFAULT_PROGRESS: StoredProgress = {
  solvedIds: [],
  rushBestScore: 0,
  rushBestStreak: 0,
  dailyCompletedDates: [],
  dailyStreak: 0,
  dailyProgress: {
    date: getTodayDateKey(),
    solvedIds: [],
    failedIds: [],
  },
  settings: {
    soundEnabled: true,
    showCoords: false,
  },
};

export function loadProgress(): StoredProgress {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_PROGRESS);
    const parsed = JSON.parse(raw) as Partial<StoredProgress>;
    const today = getTodayDateKey();
    const dailyProgress =
      parsed.dailyProgress && parsed.dailyProgress.date === today
        ? {
            date: today,
            solvedIds: Array.isArray(parsed.dailyProgress.solvedIds)
              ? parsed.dailyProgress.solvedIds
              : [],
            failedIds: Array.isArray(parsed.dailyProgress.failedIds)
              ? parsed.dailyProgress.failedIds
              : [],
          }
        : { date: today, solvedIds: [], failedIds: [] };

    return {
      solvedIds: Array.isArray(parsed.solvedIds) ? parsed.solvedIds : [],
      rushBestScore: typeof parsed.rushBestScore === 'number' ? parsed.rushBestScore : 0,
      rushBestStreak: typeof parsed.rushBestStreak === 'number' ? parsed.rushBestStreak : 0,
      dailyCompletedDates: Array.isArray(parsed.dailyCompletedDates)
        ? parsed.dailyCompletedDates
        : [],
      dailyStreak: typeof parsed.dailyStreak === 'number' ? parsed.dailyStreak : 0,
      dailyProgress,
      settings: {
        soundEnabled: parsed.settings?.soundEnabled ?? true,
        showCoords: parsed.settings?.showCoords ?? false,
      },
    };
  } catch {
    return structuredClone(DEFAULT_PROGRESS);
  }
}

export function saveProgress(progress: StoredProgress): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully
  }
}

export function markPuzzleSolved(progress: StoredProgress, puzzleId: string): StoredProgress {
  if (progress.solvedIds.includes(puzzleId)) return progress;
  const next: StoredProgress = {
    ...progress,
    solvedIds: [...progress.solvedIds, puzzleId],
  };
  saveProgress(next);
  return next;
}

export function recordRushScore(
  progress: StoredProgress,
  score: number,
  maxStreak: number
): StoredProgress {
  const next: StoredProgress = {
    ...progress,
    rushBestScore: Math.max(progress.rushBestScore, score),
    rushBestStreak: Math.max(progress.rushBestStreak, maxStreak),
  };
  saveProgress(next);
  return next;
}

export function recordDailyPuzzleOutcome(
  progress: StoredProgress,
  puzzleId: string,
  solved: boolean,
  totalDailyCount: number
): StoredProgress {
  const today = getTodayDateKey();
  const base =
    progress.dailyProgress.date === today
      ? progress.dailyProgress
      : { date: today, solvedIds: [], failedIds: [] };

  const solvedIds =
    solved && !base.solvedIds.includes(puzzleId) ? [...base.solvedIds, puzzleId] : base.solvedIds;
  const failedIds =
    !solved && !base.solvedIds.includes(puzzleId) && !base.failedIds.includes(puzzleId)
      ? [...base.failedIds, puzzleId]
      : base.failedIds;

  const doneCount = new Set([...solvedIds, ...failedIds]).size;
  let dailyCompletedDates = progress.dailyCompletedDates;
  let dailyStreak = progress.dailyStreak;

  if (doneCount >= totalDailyCount && totalDailyCount > 0 && !dailyCompletedDates.includes(today)) {
    dailyCompletedDates = [...dailyCompletedDates, today];
    const yesterday = getYesterdayDateKey();
    if (progress.dailyCompletedDates.includes(yesterday)) {
      dailyStreak = progress.dailyStreak + 1;
    } else {
      dailyStreak = 1;
    }
  }

  const next: StoredProgress = {
    ...progress,
    solvedIds:
      solved && !progress.solvedIds.includes(puzzleId)
        ? [...progress.solvedIds, puzzleId]
        : progress.solvedIds,
    dailyCompletedDates,
    dailyStreak,
    dailyProgress: {
      date: today,
      solvedIds,
      failedIds,
    },
  };
  saveProgress(next);
  return next;
}

export function getActiveDailyStreak(progress: StoredProgress): number {
  const today = getTodayDateKey();
  const yesterday = getYesterdayDateKey();
  if (
    progress.dailyCompletedDates.includes(today) ||
    progress.dailyCompletedDates.includes(yesterday)
  ) {
    return progress.dailyStreak;
  }
  return 0;
}

/**
 * Deterministic PRNG (Mulberry32) seeded from YYYY-MM-DD string.
 */
function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function selectDailyPuzzles(allPuzzles: Puzzle[], dateKey: string, count = 5): Puzzle[] {
  if (allPuzzles.length === 0) return [];
  const rng = mulberry32(hashString(`fun_with_tsumego:${dateKey}`));
  const pool = [...allPuzzles];

  // Fisher-Yates deterministic shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  // If fewer than 5 puzzles exist (e.g., mock sample set), cycle deterministically to reach 5
  const selected: Puzzle[] = [];
  for (let i = 0; i < count; i++) {
    selected.push(pool[i % pool.length]);
  }
  return selected;
}

export async function loadAllPuzzles(): Promise<{
  manifest: PuzzleManifest;
  byDifficulty: Record<Difficulty, Puzzle[]>;
  all: Puzzle[];
}> {
  const manifestRes = await fetch('/puzzles/manifest.json');
  if (!manifestRes.ok) {
    throw new Error('Could not load puzzle manifest. Run npm run build:puzzles first.');
  }
  const manifest = (await manifestRes.json()) as PuzzleManifest;
  const difficulties: Difficulty[] = ['easy', 'intermediate', 'hard'];
  const byDifficulty: Record<Difficulty, Puzzle[]> = {
    easy: [],
    intermediate: [],
    hard: [],
  };

  await Promise.all(
    difficulties.map(async (diff) => {
      const entry = manifest.difficulties[diff];
      if (!entry || entry.count === 0) {
        byDifficulty[diff] = [];
        return;
      }
      const res = await fetch(entry.file);
      if (res.ok) {
        byDifficulty[diff] = (await res.json()) as Puzzle[];
      }
    })
  );

  const all = [...byDifficulty.easy, ...byDifficulty.intermediate, ...byDifficulty.hard];
  return { manifest, byDifficulty, all };
}
