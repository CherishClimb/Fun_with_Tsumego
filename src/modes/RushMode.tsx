import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Heart, Play, RotateCcw, Timer, Trophy, Zap } from 'lucide-react';
import type { Difficulty, Puzzle, StoredProgress } from '../utils/types';
import { PuzzleRunner } from '../components/PuzzleRunner';
import { RankRangeSelector } from '../components/RankRangeSelector';
import { getNickname, normalizeNickname, rememberNickname, runPoints, saveRun } from '../utils/hallOfFame';
import {
  DEFAULT_RANK_RANGE,
  filterPuzzlesByRankRange,
  formatRankRange,
  groupByDifficulty,
  isLeaderboardEligibleRange,
  loadSavedRankRange,
  saveRankRange,
  type RankRange,
} from '../utils/rankScale';

const RUSH_DURATION_SEC = 180;
const INITIAL_LIVES = 3;
const RUSH_MIN_PUZZLES = 3;

interface RushModeProps {
  byDifficulty: Record<Difficulty, Puzzle[]>;
  packId: string;
  allPuzzles: Puzzle[];
  progress: StoredProgress;
  soundEnabled: boolean;
  showCoords: boolean;
  onToggleSound: () => void;
  onToggleCoords: () => void;
  onUpdateRushBest: (score: number, maxStreak: number) => void;
  onPuzzleSolved: (puzzleId: string) => void;
  onHudChange?: (hud: { active: boolean; lives: number; timeLeft: number; score: number; streak: number; difficulty?: Difficulty }) => void;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const RushMode: React.FC<RushModeProps> = ({
  allPuzzles,
  packId,
  progress,
  soundEnabled,
  showCoords,
  onToggleSound,
  onToggleCoords,
  onUpdateRushBest,
  onPuzzleSolved,
  onHudChange,
}) => {
  const [phase, setPhase] = useState<'ready' | 'playing' | 'finished'>('ready');
  const [lives, setLives] = useState(INITIAL_LIVES);
  const [timeLeft, setTimeLeft] = useState(RUSH_DURATION_SEC);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [maxStreak, setMaxStreak] = useState(0);
  const [currentPuzzle, setCurrentPuzzle] = useState<Puzzle | null>(null);
  const [finishReason, setFinishReason] = useState<'time' | 'lives'>('time');
  const [roundKey, setRoundKey] = useState(0);
  const [solvedCount, setSolvedCount] = useState(0);
  const [nickname, setNickname] = useState(getNickname);
  const [saveNotice, setSaveNotice] = useState('');
  const [rankRange, setRankRange] = useState<RankRange>(() => loadSavedRankRange('rush', packId));
  const runRangeRef = useRef<RankRange>(DEFAULT_RANK_RANGE);
  const runRef = useRef({ id: '', nickname: '', score: 0, solvedCount: 0, attemptedCount: 0, hardSolved: 0, streakBest: 0 });
  const finishedRef = useRef(true);
  const attemptedRoundRef = useRef(-1);

  const handleRankRangeChange = useCallback(
    (next: RankRange) => {
      setRankRange(next);
      saveRankRange('rush', next, packId);
    },
    [packId]
  );

  const filteredPuzzles = useMemo(
    () => filterPuzzlesByRankRange(allPuzzles, rankRange),
    [allPuzzles, rankRange]
  );
  const filteredByDifficulty = useMemo(
    () => groupByDifficulty(filteredPuzzles),
    [filteredPuzzles]
  );
  const canStartRush = filteredPuzzles.length >= RUSH_MIN_PUZZLES;

  useEffect(() => {
    if (phase === 'playing' && currentPuzzle && attemptedRoundRef.current !== roundKey) {
      attemptedRoundRef.current = roundKey;
      runRef.current.attemptedCount += 1;
    }
  }, [phase, currentPuzzle, roundKey]);

  const queuesRef = useRef<Record<Difficulty, Puzzle[]>>({
    easy: [],
    intermediate: [],
    hard: [],
  });
  const usedIdsRef = useRef<Set<string>>(new Set());
  const advanceTimerRef = useRef<number | null>(null);

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  const pickNextPuzzle = useCallback(
    (solvedCount: number): Puzzle | null => {
      if (filteredPuzzles.length === 0) return null;
      const target: Difficulty =
        solvedCount < 5 ? 'easy' : solvedCount < 10 ? 'intermediate' : 'hard';
      const order: Difficulty[] =
        target === 'easy'
          ? ['easy', 'intermediate', 'hard']
          : target === 'intermediate'
          ? ['intermediate', 'hard', 'easy']
          : ['hard', 'intermediate', 'easy'];

      for (const diff of order) {
        const pool = filteredByDifficulty[diff];
        if (!pool || pool.length === 0) continue;
        if (queuesRef.current[diff].length === 0) {
          queuesRef.current[diff] = shuffle(pool);
        }
        while (queuesRef.current[diff].length > 0) {
          const candidate = queuesRef.current[diff].pop()!;
          if (!usedIdsRef.current.has(candidate.id)) {
            usedIdsRef.current.add(candidate.id);
            return candidate;
          }
        }
        // Pool exhausted in this run; reshuffle and pick
        queuesRef.current[diff] = shuffle(pool);
        return queuesRef.current[diff].pop()!;
      }

      return filteredPuzzles[0];
    },
    [filteredByDifficulty, filteredPuzzles]
  );

  const endRun = useCallback(
    (reason: 'time' | 'lives', finalScore: number, finalMaxStreak: number) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      const run = runRef.current;
      const activeRange = runRangeRef.current;
      const eligible = isLeaderboardEligibleRange(activeRange);
      const rangeLabel = formatRankRange(activeRange);
      if (eligible) {
        const saved = saveRun({ ...run,
          accuracy: run.attemptedCount ? run.solvedCount / run.attemptedCount : 0,
          rankRange: rangeLabel,
          finishedAt: new Date().toISOString() }, packId);
        setSaveNotice(saved ? 'Run saved to Blitz Hall of Fame' : 'Could not save this run: local storage may be full or disabled.');
        onUpdateRushBest(finalScore, finalMaxStreak);
      } else {
        setSaveNotice(`Custom range (${rangeLabel}) — unranked (not added to Hall of Fame).`);
      }
      clearAdvanceTimer();
      setFinishReason(reason);
      setPhase('finished');
    },
    [clearAdvanceTimer, onUpdateRushBest, packId]
  );

  const startRun = useCallback(() => {
    if (!canStartRush) return;
    clearAdvanceTimer();
    queuesRef.current = { easy: [], intermediate: [], hard: [] };
    usedIdsRef.current = new Set();
    runRangeRef.current = rankRange;
    const first = pickNextPuzzle(0);
    const name = normalizeNickname(nickname);
    setNickname(name);
    rememberNickname(name);
    runRef.current = { id: crypto.randomUUID(), nickname: name, score: 0, solvedCount: 0, attemptedCount: 0, hardSolved: 0, streakBest: 0 };
    finishedRef.current = false;
    attemptedRoundRef.current = -1;
    setSolvedCount(0);
    setSaveNotice('');
    setLives(INITIAL_LIVES);
    setTimeLeft(RUSH_DURATION_SEC);
    setScore(0);
    setStreak(0);
    setMaxStreak(0);
    setCurrentPuzzle(first);
    setRoundKey((k) => k + 1);
    setPhase('playing');
  }, [canStartRush, clearAdvanceTimer, pickNextPuzzle, nickname, rankRange]);

  // Timer tick
  useEffect(() => {
    if (phase !== 'playing') return;
    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase === 'playing' && timeLeft === 0) {
      endRun('time', score, maxStreak);
    }
  }, [endRun, maxStreak, phase, score, timeLeft]);

  useEffect(() => {
    onHudChange?.({
      active: phase === 'playing',
      lives,
      timeLeft,
      score,
      streak,
      difficulty: currentPuzzle?.difficulty,
    });
  }, [currentPuzzle?.difficulty, lives, onHudChange, phase, score, streak, timeLeft]);

  useEffect(() => {
    return () => {
      clearAdvanceTimer();
      onHudChange?.({ active: false, lives: INITIAL_LIVES, timeLeft: RUSH_DURATION_SEC, score: 0, streak: 0 });
    };
  }, [clearAdvanceTimer, onHudChange]);

  const handleSolved = useCallback(
    (puzzle: Puzzle, usedSolution: boolean, cleanFirstTry: boolean) => {
      if (phase !== 'playing' || finishedRef.current) return;
      if (usedSolution) return;
      const nextStreak = cleanFirstTry ? streak + 1 : 0;
      const nextScore = score + runPoints(puzzle.difficulty, nextStreak);
      const nextMax = Math.max(maxStreak, nextStreak);
      const nextSolvedCount = solvedCount + 1;
      runRef.current.score = nextScore;
      runRef.current.solvedCount = nextSolvedCount;
      runRef.current.streakBest = nextMax;
      if (puzzle.difficulty === 'hard') runRef.current.hardSolved += 1;
      setSolvedCount(nextSolvedCount);
      setScore(nextScore);
      setStreak(nextStreak);
      setMaxStreak(nextMax);
      onPuzzleSolved(puzzle.id);
      if (isLeaderboardEligibleRange(runRangeRef.current)) {
        onUpdateRushBest(nextScore, nextMax);
      }

      clearAdvanceTimer();
      advanceTimerRef.current = window.setTimeout(() => {
        setCurrentPuzzle(pickNextPuzzle(nextSolvedCount));
        setRoundKey((k) => k + 1);
      }, 650);
    },
    [clearAdvanceTimer, maxStreak, onPuzzleSolved, onUpdateRushBest, phase, pickNextPuzzle, score, streak, solvedCount]
  );

  const handleWrong = useCallback(() => {
    if (phase !== 'playing' || finishedRef.current) return;
    const nextLives = Math.max(0, lives - 1);
    setLives(nextLives);
    setStreak(0);
    clearAdvanceTimer();

    if (nextLives <= 0) {
      advanceTimerRef.current = window.setTimeout(() => {
        endRun('lives', score, maxStreak);
      }, 850);
      return;
    }

    advanceTimerRef.current = window.setTimeout(() => {
      setCurrentPuzzle(pickNextPuzzle(solvedCount));
      setRoundKey((k) => k + 1);
    }, 1100);
  }, [clearAdvanceTimer, endRun, lives, maxStreak, phase, pickNextPuzzle, score, solvedCount]);

  const handleManualNext = useCallback(() => {
    if (phase !== 'playing') return;
    clearAdvanceTimer();
    setStreak(0);
    setCurrentPuzzle(pickNextPuzzle(solvedCount));
    setRoundKey((k) => k + 1);
  }, [clearAdvanceTimer, phase, pickNextPuzzle, solvedCount]);

  const tierLabel = useMemo(() => {
    if (solvedCount < 5) return 'Easy';
    if (solvedCount < 10) return 'Intermediate';
    return 'Hard';
  }, [solvedCount]);

  const nicknameInput = (
    <label className="mt-4 block text-left text-sm font-semibold text-stone-700">
      Nickname
      <input value={nickname} maxLength={24} placeholder="Anonymous Stone"
        onChange={event => setNickname(event.target.value)}
        className="mt-1 min-h-[44px] w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base"
        autoComplete="off" />
      <span className="mt-1 block text-xs font-normal text-stone-500">1–24 characters · Stored on this device only</span>
    </label>
  );

  if (phase === 'ready') {
    return (
      <div className="mx-auto flex w-full max-w-lg flex-col items-center px-4 py-8">
        <div className="w-full rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
            <Zap className="h-7 w-7" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-stone-900">Puzzle Rush</h2>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">
            Solve as many tsumego as possible in <strong>3 minutes</strong> with{' '}
            <strong>3 lives</strong>. Difficulty escalates from Easy to Intermediate to Hard.
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-xs font-medium text-stone-500">Time</div>
              <div className="mt-0.5 text-base font-bold text-stone-900">3:00</div>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-xs font-medium text-stone-500">Lives</div>
              <div className="mt-0.5 text-base font-bold text-stone-900">3</div>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-xs font-medium text-stone-500">Best</div>
              <div className="mt-0.5 text-base font-bold text-amber-800">
                {progress.rushBestScore}
              </div>
            </div>
          </div>

          {nicknameInput}
          <RankRangeSelector
            value={rankRange}
            onChange={handleRankRangeChange}
            availableCount={filteredPuzzles.length}
            minRequired={RUSH_MIN_PUZZLES}
            showFairnessNote
          />
          <p className="mt-2 text-xs text-stone-600">Points: Easy 1 · Intermediate 3 · Hard 5. +1 every 5 consecutive first-try solves.</p>
          <button
            type="button"
            onClick={startRun}
            disabled={!canStartRush}
            className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-6 text-base font-bold text-white shadow-sm transition hover:bg-stone-800 active:bg-stone-950 disabled:opacity-50"
          >
            <Play className="h-5 w-5" />
            Start Puzzle Rush
          </button>

          {progress.rushBestStreak > 0 && (
            <p className="mt-3 text-xs text-stone-500">
              Best streak: <strong className="text-stone-700">{progress.rushBestStreak}</strong> · Stored locally only
            </p>
          )}
        </div>
      </div>
    );
  }

  if (phase === 'finished') {
    const wasEligible = isLeaderboardEligibleRange(runRangeRef.current);
    const isNewBest = wasEligible && score > 0 && score >= progress.rushBestScore;
    return (
      <div className="mx-auto flex w-full max-w-lg flex-col items-center px-4 py-8">
        <div className="animate-subtle-pop w-full rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
            <Trophy className="h-7 w-7" />
          </div>
          <h2 className="text-2xl font-bold text-stone-900">
            {finishReason === 'time' ? "Time's Up!" : 'Out of Lives'}
          </h2>
          <p className="mt-1 text-sm text-stone-500">
            {isNewBest ? 'Personal best matched or beaten!' : 'Great reading practice.'}
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Score</div>
              <div className="mt-0.5 text-2xl font-extrabold text-stone-900">{score}</div>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Max Streak</div>
              <div className="mt-0.5 text-2xl font-extrabold text-amber-700">{maxStreak}</div>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Best</div>
              <div className="mt-0.5 text-2xl font-extrabold text-emerald-700">
                {progress.rushBestScore}
              </div>
            </div>
          </div>

          <p role="status" className="mt-4 text-sm text-stone-600">{saveNotice}</p>
          <p className="mt-2 text-sm text-stone-600">{solvedCount}/{runRef.current.attemptedCount} solved · {Math.round((runRef.current.attemptedCount ? solvedCount / runRef.current.attemptedCount : 0) * 100)}% accuracy</p>
          {nicknameInput}
          <RankRangeSelector
            value={rankRange}
            onChange={handleRankRangeChange}
            availableCount={filteredPuzzles.length}
            minRequired={RUSH_MIN_PUZZLES}
            showFairnessNote
          />
          <button
            type="button"
            onClick={startRun}
            disabled={!canStartRush}
            className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-6 text-base font-bold text-white transition hover:bg-stone-800 active:bg-stone-950 disabled:opacity-50"
          >
            <RotateCcw className="h-5 w-5" />
            Play Again
          </button>
        </div>
      </div>
    );
  }

  if (!currentPuzzle) {
    return null;
  }

  const rushSideHeader = (
    <div className="grid grid-cols-3 gap-2 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
      <div className="flex flex-col items-center">
        <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
          <Timer className="h-3.5 w-3.5" />
          Time
        </span>
        <span
          className={`mt-0.5 font-mono text-lg font-extrabold tabular-nums ${
            timeLeft <= 20 ? 'text-red-600' : 'text-stone-900'
          }`}
        >
          {formatTime(timeLeft)}
        </span>
      </div>
      <div className="flex flex-col items-center border-x border-stone-100">
        <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
          <Flame className="h-3.5 w-3.5 text-amber-600" />
          Score
        </span>
        <span className="mt-0.5 text-lg font-extrabold tabular-nums text-stone-900">
          {score}
          {streak > 1 && <span className="ml-1 text-xs font-bold text-amber-700">({streak}🔥)</span>}
        </span>
      </div>
      <div className="flex flex-col items-center">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
          Lives
        </span>
        <div className="mt-1 flex items-center gap-1" aria-label={`${lives} lives remaining`}>
          {Array.from({ length: INITIAL_LIVES }).map((_, idx) => (
            <Heart
              key={idx}
              className={`h-4 w-4 ${
                idx < lives ? 'fill-red-500 text-red-500' : 'fill-stone-200 text-stone-200'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <PuzzleRunner
      key={`${currentPuzzle.id}-${roundKey}`}
      puzzle={currentPuzzle}
      sourceMode="rush"
      puzzleIndexLabel={`Tier: ${tierLabel} · ${formatRankRange(runRangeRef.current)} · #${solvedCount + 1}`}
      soundEnabled={soundEnabled}
      showCoords={showCoords}
      onToggleSound={onToggleSound}
      onToggleCoords={onToggleCoords}
      onSolved={handleSolved}
      onWrong={handleWrong}
      onNext={handleManualNext}
      nextLabel="Skip"
      extraSideHeader={rushSideHeader}
    />
  );
};
