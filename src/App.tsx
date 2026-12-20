import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  Info,
  Shuffle,
  Timer,
  Zap,
} from 'lucide-react';
import type { Difficulty, GameMode, Puzzle, PuzzleManifest, StoredProgress } from './utils/types';
import {
  loadAllPuzzles,
  loadProgress,
  markPuzzleSolved,
  recordDailyPuzzleOutcome,
  recordRushScore,
  saveProgress,
} from './utils/storage';
import { PuzzleRunner } from './components/PuzzleRunner';
import { RushMode } from './modes/RushMode';
import { DailyMode } from './modes/DailyMode';
import { CreditsModal } from './components/CreditsModal';

const DIFFICULTIES: { key: Difficulty; label: string }[] = [
  { key: 'easy', label: 'Easy' },
  { key: 'intermediate', label: 'Med' },
  { key: 'hard', label: 'Hard' },
];

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export default function App() {
  const [mode, setMode] = useState<GameMode>('practice');
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [practiceIndex, setPracticeIndex] = useState<number>(0);

  const [manifest, setManifest] = useState<PuzzleManifest | null>(null);
  const [byDifficulty, setByDifficulty] = useState<Record<Difficulty, Puzzle[]>>({
    easy: [],
    intermediate: [],
    hard: [],
  });
  const [allPuzzles, setAllPuzzles] = useState<Puzzle[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [progress, setProgress] = useState<StoredProgress>(() => loadProgress());
  const [creditsOpen, setCreditsOpen] = useState<boolean>(false);

  const [rushHud, setRushHud] = useState<{
    active: boolean;
    lives: number;
    timeLeft: number;
    score: number;
    streak: number;
    difficulty?: Difficulty;
  }>({
    active: false,
    lives: 3,
    timeLeft: 180,
    score: 0,
    streak: 0,
  });

  useEffect(() => {
    let cancelled = false;
    loadAllPuzzles()
      .then((data) => {
        if (cancelled) return;
        setManifest(data.manifest);
        setByDifficulty(data.byDifficulty);
        setAllPuzzles(data.all);
        if (data.byDifficulty.easy.length === 0) {
          if (data.byDifficulty.intermediate.length > 0) setDifficulty('intermediate');
          else if (data.byDifficulty.hard.length > 0) setDifficulty('hard');
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load puzzles.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentPracticePool = byDifficulty[difficulty];
  const currentPracticePuzzle = currentPracticePool[practiceIndex] ?? currentPracticePool[0] ?? null;

  const solvedSet = useMemo(() => new Set(progress.solvedIds), [progress.solvedIds]);
  const difficultySolvedCount = useMemo(
    () => currentPracticePool.filter((p) => solvedSet.has(p.id)).length,
    [currentPracticePool, solvedSet]
  );

  const handleToggleSound = useCallback(() => {
    setProgress((prev) => {
      const next: StoredProgress = {
        ...prev,
        settings: { ...prev.settings, soundEnabled: !prev.settings.soundEnabled },
      };
      saveProgress(next);
      return next;
    });
  }, []);

  const handleToggleCoords = useCallback(() => {
    setProgress((prev) => {
      const next: StoredProgress = {
        ...prev,
        settings: { ...prev.settings, showCoords: !prev.settings.showCoords },
      };
      saveProgress(next);
      return next;
    });
  }, []);

  const handlePuzzleSolved = useCallback((puzzleId: string) => {
    setProgress((prev) => markPuzzleSolved(prev, puzzleId));
  }, []);

  const handleUpdateRushBest = useCallback((score: number, maxStreak: number) => {
    setProgress((prev) => recordRushScore(prev, score, maxStreak));
  }, []);

  const handleRecordDailyOutcome = useCallback(
    (puzzleId: string, solved: boolean, totalDailyCount: number) => {
      setProgress((prev) => recordDailyPuzzleOutcome(prev, puzzleId, solved, totalDailyCount));
    },
    []
  );

  const handleRushHudChange = useCallback(
    (hud: {
      active: boolean;
      lives: number;
      timeLeft: number;
      score: number;
      streak: number;
      difficulty?: Difficulty;
    }) => {
      setRushHud(hud);
    },
    []
  );

  const handleSelectDifficulty = (diff: Difficulty) => {
    setDifficulty(diff);
    setPracticeIndex(0);
  };

  const handlePracticeNext = useCallback(() => {
    if (currentPracticePool.length === 0) return;
    setPracticeIndex((prev) => (prev + 1) % currentPracticePool.length);
  }, [currentPracticePool.length]);

  const handlePracticePrev = useCallback(() => {
    if (currentPracticePool.length === 0) return;
    setPracticeIndex((prev) => (prev - 1 + currentPracticePool.length) % currentPracticePool.length);
  }, [currentPracticePool.length]);

  const handlePracticeRandom = useCallback(() => {
    if (currentPracticePool.length <= 1) return;
    setPracticeIndex((prev) => {
      let next = prev;
      while (next === prev) {
        next = Math.floor(Math.random() * currentPracticePool.length);
      }
      return next;
    });
  }, [currentPracticePool.length]);

  const practiceControlsCard = (
    <div className="rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Difficulty">
        {DIFFICULTIES.map(({ key, label }) => {
          const count = byDifficulty[key].length;
          const active = difficulty === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => handleSelectDifficulty(key)}
              disabled={count === 0}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-2 text-xs font-bold transition disabled:opacity-40 ${
                active
                  ? 'border-stone-900 bg-stone-900 text-white'
                  : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
              }`}
              aria-pressed={active}
            >
              <span>{label}</span>
              <span className={`text-[10px] font-semibold ${active ? 'text-stone-300' : 'text-stone-400'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={handlePracticePrev}
          disabled={currentPracticePool.length <= 1}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 disabled:opacity-40"
          aria-label="Previous puzzle"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5 text-xs font-semibold text-stone-700">
          {currentPracticePuzzle && solvedSet.has(currentPracticePuzzle.id) && (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          )}
          <span className="truncate tabular-nums">
            {currentPracticePool.length > 0 ? practiceIndex + 1 : 0} / {currentPracticePool.length}
          </span>
          <span className="hidden text-stone-400 sm:inline">·</span>
          <span className="hidden text-emerald-700 sm:inline tabular-nums">
            {difficultySolvedCount} solved
          </span>
        </div>

        <button
          type="button"
          onClick={handlePracticeRandom}
          disabled={currentPracticePool.length <= 1}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 disabled:opacity-40"
          aria-label="Random puzzle"
          title="Random puzzle"
        >
          <Shuffle className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={handlePracticeNext}
          disabled={currentPracticePool.length <= 1}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 disabled:opacity-40"
          aria-label="Next puzzle"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh w-full flex-col overflow-x-hidden bg-[#f6f3ee] text-stone-900">
      {/* Compact Top Header */}
      <header className="safe-top sticky top-0 z-30 border-b border-stone-200/90 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-3 py-1.5 lg:px-6">
          {/* Brand mark */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <span
              className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-200 ring-1 ring-amber-800/20"
              aria-hidden="true"
            >
              <span className="h-3.5 w-3.5 -translate-x-1 -translate-y-0.5 rounded-full bg-stone-900 shadow-xs" />
              <span className="h-3.5 w-3.5 translate-x-1 translate-y-0.5 rounded-full border border-stone-400 bg-white shadow-xs" />
            </span>
            <span className="truncate text-sm font-extrabold tracking-tight text-stone-900 sm:text-base">
              Fun_with_Tsumego
            </span>
          </div>

          {/* Mode tabs inline on md+ */}
          <nav
            aria-label="Game modes"
            className="hidden items-center gap-1 rounded-xl bg-stone-100 p-1 md:flex"
          >
            {(
              [
                { id: 'practice', label: 'Practice', Icon: BookOpen },
                { id: 'rush', label: 'Rush', Icon: Zap },
                { id: 'daily', label: 'Daily', Icon: Calendar },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold transition ${
                    active
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Right action: Credits button */}
          <button
            type="button"
            onClick={() => setCreditsOpen(true)}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            aria-label="Credits and license"
          >
            <Info className="h-4 w-4" />
            <span className="hidden sm:inline">Credits</span>
          </button>
        </div>

        {/* Mobile mode switcher row */}
        <div className="border-t border-stone-100 px-2 py-1.5 md:hidden">
          <nav aria-label="Game modes" className="mx-auto grid max-w-[560px] grid-cols-3 gap-1.5">
            {(
              [
                { id: 'practice', label: 'Practice', Icon: BookOpen },
                { id: 'rush', label: 'Rush', Icon: Zap },
                { id: 'daily', label: 'Daily', Icon: Calendar },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition ${
                    active
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'bg-stone-100 text-stone-700 active:bg-stone-200'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Mobile live Rush HUD strip (lives / timer / score / difficulty) */}
        {mode === 'rush' && rushHud.active && (
          <div className="border-t border-amber-200 bg-amber-50/95 px-3 py-1.5 lg:hidden">
            <div className="mx-auto flex max-w-[560px] items-center justify-between gap-2 text-xs font-bold">
              <div className="flex items-center gap-0.5" aria-label={`${rushHud.lives} lives remaining`}>
                {Array.from({ length: 3 }).map((_, i) => (
                  <Heart
                    key={i}
                    className={`h-4 w-4 ${
                      i < rushHud.lives ? 'fill-red-500 text-red-500' : 'fill-stone-300 text-stone-300'
                    }`}
                  />
                ))}
              </div>
              <span
                className={`inline-flex items-center gap-1 font-mono text-sm tabular-nums ${
                  rushHud.timeLeft <= 20 ? 'text-red-600' : 'text-stone-900'
                }`}
              >
                <Timer className="h-4 w-4" />
                {formatClock(rushHud.timeLeft)}
              </span>
              <span className="tabular-nums text-amber-950">
                Score: {rushHud.score}
                {rushHud.streak > 1 ? ` · ${rushHud.streak}🔥` : ''}
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="w-full flex-1 px-2 pt-3 pb-6 lg:px-4 lg:py-6 lg:pb-8">
        {loading ? (
          <div className="mx-auto max-w-md py-16 text-center text-sm text-stone-600">
            Loading puzzles...
          </div>
        ) : loadError ? (
          <div className="mx-auto max-w-md rounded-2xl border border-red-200 bg-red-50 p-5 text-center text-sm text-red-900">
            <p className="font-bold">Could not load puzzle collection</p>
            <p className="mt-1 text-xs">{loadError}</p>
          </div>
        ) : mode === 'rush' ? (
          <RushMode
            byDifficulty={byDifficulty}
            allPuzzles={allPuzzles}
            progress={progress}
            soundEnabled={progress.settings.soundEnabled}
            showCoords={progress.settings.showCoords}
            onToggleSound={handleToggleSound}
            onToggleCoords={handleToggleCoords}
            onUpdateRushBest={handleUpdateRushBest}
            onPuzzleSolved={handlePuzzleSolved}
            onHudChange={handleRushHudChange}
          />
        ) : mode === 'daily' ? (
          <DailyMode
            allPuzzles={allPuzzles}
            progress={progress}
            soundEnabled={progress.settings.soundEnabled}
            showCoords={progress.settings.showCoords}
            onToggleSound={handleToggleSound}
            onToggleCoords={handleToggleCoords}
            onRecordDailyOutcome={handleRecordDailyOutcome}
          />
        ) : currentPracticePuzzle ? (
          <div className="flex w-full flex-col gap-2.5">
            {/* Mobile practice difficulty & pager */}
            <div className="mx-auto w-full max-w-[min(100vw-16px,560px)] px-0.5 lg:hidden">
              {practiceControlsCard}
            </div>

            <PuzzleRunner
              key={`practice-${currentPracticePuzzle.id}`}
              puzzle={currentPracticePuzzle}
              puzzleIndexLabel={`#${practiceIndex + 1}`}
              soundEnabled={progress.settings.soundEnabled}
              showCoords={progress.settings.showCoords}
              onToggleSound={handleToggleSound}
              onToggleCoords={handleToggleCoords}
              onSolved={(p, usedSolution) => {
                if (!usedSolution) handlePuzzleSolved(p.id);
              }}
              onNext={handlePracticeNext}
              nextLabel="Next Puzzle"
              allowSolveAfterRetry
              extraSideHeader={practiceControlsCard}
            />
          </div>
        ) : (
          <div className="mx-auto max-w-md rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600 shadow-sm">
            No puzzles found in this difficulty. Drop SGF files into{' '}
            <code className="rounded bg-stone-100 px-1.5 py-0.5">data/sgf/{difficulty}/</code> and run{' '}
            <code className="rounded bg-stone-100 px-1.5 py-0.5">npm run build:puzzles</code>.
          </div>
        )}
      </main>

      {/* Persistent Visible Attribution Footer (every screen) */}
      <footer className="border-t border-stone-200 bg-white/80 px-4 pt-4 pb-24 text-center text-xs text-stone-600 lg:pb-4">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 sm:flex-row sm:text-left">
          <p className="leading-relaxed">
            Problems by{' '}
            <strong className="font-semibold text-stone-800">
              GoGameGuru (Younggil An &amp; David Ormerod)
            </strong>
            {' · '}
            <a
              href="https://github.com/gogameguru/go-problems"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-stone-400 underline-offset-2 hover:text-stone-900"
            >
              Source on GitHub
            </a>
            {' · '}
            <a
              href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-stone-400 underline-offset-2 hover:text-stone-900"
            >
              CC BY-NC-SA 4.0
            </a>
          </p>
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-stone-500">
              Non-commercial · Local-only{manifest ? ` · ${manifest.totalPuzzles} puzzles` : ''}
            </span>
            <button
              type="button"
              onClick={() => setCreditsOpen(true)}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 font-semibold text-stone-800 underline decoration-stone-400 underline-offset-2 hover:text-stone-950"
            >
              Credits
            </button>
          </div>
        </div>
      </footer>

      <CreditsModal
        open={creditsOpen}
        onClose={() => setCreditsOpen(false)}
        totalPuzzles={manifest?.totalPuzzles ?? allPuzzles.length}
      />
    </div>
  );
}
