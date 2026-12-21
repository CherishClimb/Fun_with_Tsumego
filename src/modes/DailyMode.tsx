import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Flame, XCircle } from 'lucide-react';
import type { Puzzle, StoredProgress } from '../utils/types';
import { getActiveDailyStreak, getTodayDateKey, selectDailyPuzzles } from '../utils/storage';
import { PuzzleRunner } from '../components/PuzzleRunner';

interface DailyModeProps {
  packId: string;
  allPuzzles: Puzzle[];
  progress: StoredProgress;
  soundEnabled: boolean;
  showCoords: boolean;
  onToggleSound: () => void;
  onToggleCoords: () => void;
  onRecordDailyOutcome: (puzzleId: string, solved: boolean, totalDailyCount: number) => void;
}

export const DailyMode: React.FC<DailyModeProps> = ({
  allPuzzles,
  packId,
  progress,
  soundEnabled,
  showCoords,
  onToggleSound,
  onToggleCoords,
  onRecordDailyOutcome,
}) => {
  const todayKey = useMemo(() => getTodayDateKey(), []);
  const dailyPuzzles = useMemo(
    () => selectDailyPuzzles(allPuzzles, todayKey, 5, packId),
    [allPuzzles, todayKey, packId]
  );

  const [index, setIndex] = useState(0);

  const activeStreak = getActiveDailyStreak(progress);
  const solvedSet = new Set(progress.dailyProgress.solvedIds);
  const failedSet = new Set(progress.dailyProgress.failedIds);
  const allDone =
    dailyPuzzles.length > 0 &&
    dailyPuzzles.every((p) => solvedSet.has(p.id) || failedSet.has(p.id));

  const currentPuzzle = dailyPuzzles[index] ?? dailyPuzzles[0];

  const handleNext = () => {
    setIndex((prev) => (prev + 1) % dailyPuzzles.length);
  };

  if (!currentPuzzle) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center text-sm text-stone-600">
        This pack has no Daily puzzles available. Choose another puzzle pack.
      </div>
    );
  }

  const dailyHeader = (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-amber-700" />
          <span className="text-sm font-bold text-stone-900">Daily Set · {todayKey}</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
          <Flame className="h-3.5 w-3.5" />
          {activeStreak}d streak
        </span>
      </div>

      <div className="mt-3 grid grid-cols-5 gap-2">
        {dailyPuzzles.map((p, i) => {
          const isSolved = solvedSet.has(p.id);
          const isFailed = !isSolved && failedSet.has(p.id);
          const isActive = i === index;
          return (
            <button
              key={`${p.id}-${i}`}
              type="button"
              onClick={() => setIndex(i)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-bold transition ${
                isActive
                  ? 'border-stone-900 bg-stone-900 text-white'
                  : isSolved
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : isFailed
                  ? 'border-red-300 bg-red-50 text-red-800'
                  : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
              }`}
              aria-label={`Daily puzzle ${i + 1}${isSolved ? ', solved' : isFailed ? ', attempted' : ''}`}
              aria-current={isActive ? 'step' : undefined}
            >
              {isSolved ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : isFailed ? (
                <XCircle className="h-4 w-4" />
              ) : (
                i + 1
              )}
            </button>
          );
        })}
      </div>

      {allDone && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
          Daily Challenge complete! {solvedSet.size}/{dailyPuzzles.length} solved today. Come back tomorrow for a fresh set.
        </div>
      )}
    </div>
  );

  return (
    <div className="flex w-full flex-col gap-2">
      {/* Compact mobile daily selector strip */}
      <div className="mx-auto w-full max-w-[min(100vw-16px,560px)] px-1 lg:hidden">
        {dailyHeader}
      </div>

      <PuzzleRunner
        key={`daily-${todayKey}-${index}-${currentPuzzle.id}`}
        puzzle={currentPuzzle}
        sourceMode="daily"
        puzzleIndexLabel={`Daily ${index + 1}/${dailyPuzzles.length}`}
        soundEnabled={soundEnabled}
        showCoords={showCoords}
        onToggleSound={onToggleSound}
        onToggleCoords={onToggleCoords}
        onSolved={(p, usedSolution) => {
          if (!usedSolution) {
            onRecordDailyOutcome(p.id, true, dailyPuzzles.length);
          }
        }}
        onWrong={(p) => {
          onRecordDailyOutcome(p.id, false, dailyPuzzles.length);
        }}
        onNext={handleNext}
        nextLabel={index < dailyPuzzles.length - 1 ? `Next (${index + 2}/5)` : 'Review #1'}
        showNextAlways
        extraSideHeader={dailyHeader}
      />
    </div>
  );
};
