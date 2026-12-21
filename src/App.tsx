import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Archive,
  Trophy,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  Info,
  Shuffle,
  Swords,
  Timer,
  Zap,
} from 'lucide-react';
import type { Difficulty, GameMode, Puzzle, PuzzleManifest, PuzzlePack, PuzzlePackIndex, StoredProgress } from './utils/types';
import {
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
import { PkResultModal } from './components/PkResultModal';
import { StudyVaultMode } from './modes/StudyVaultMode';
import { HallOfFameMode } from './modes/HallOfFameMode';
import { PkMode } from './modes/PkMode';
import { getVaultItems, subscribeVault } from './utils/studyVault';

import { DEFAULT_PACK_ID, PACK_SELECTION_KEY } from './utils/packScope';
import { loadPackIndex, loadPuzzlePack } from './utils/puzzlePacks';
import { listCustomPacks, loadCustomPackData } from './utils/customPacks';
import { PackSelector } from './components/PackSelector';
import { PackImporterModal } from './components/PackImporterModal';
import {
  dismissPendingPopup,
  loadPkStore,
  parseChallengeFromLocation,
  recordResolvedMatch,
  type PkChallengePayload,
  type PkDifficulty,
  type PkMatchRecord,
  type PkStore,
} from './utils/pkChallenge';
import {
  parseLiveChallengeIdFromLocation,
} from './services/pkService';
import type { RankRange } from './utils/rankScale';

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
  const [packId, setPackId] = useState(DEFAULT_PACK_ID);
  const [packIndex, setPackIndex] = useState<PuzzlePackIndex | null>(null);
  const [customPacks, setCustomPacks] = useState<PuzzlePack[]>([]);
  const [importerOpen, setImporterOpen] = useState<boolean>(false);
  const [vaultCount, setVaultCount] = useState(() => getVaultItems().filter(p => !p.mastered).length);
  useEffect(() => {
    const refresh = () => setVaultCount(getVaultItems(packId).filter(p => !p.mastered).length);
    refresh();
    return subscribeVault(refresh, packId);
  }, [packId]);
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

  const [progress, setProgress] = useState<StoredProgress>(() => loadProgress(DEFAULT_PACK_ID));
  const [creditsOpen, setCreditsOpen] = useState<boolean>(false);

  const [pkStore, setPkStore] = useState<PkStore>(() => loadPkStore());
  const [incomingInvite, setIncomingInvite] = useState<PkChallengePayload | null>(null);
  const [incomingLiveChallengeId, setIncomingLiveChallengeId] = useState<string | null>(null);
  const [activePopupMatch, setActivePopupMatch] = useState<PkMatchRecord | null>(null);
  const [pkPrefill, setPkPrefill] = useState<{
    difficulty: PkDifficulty;
    count: number;
    rankRange?: RankRange;
    timeLimitSec?: number;
  } | null>(null);
  const [shareToast, setShareToast] = useState<string>('');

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
    if (!shareToast) return;
    const id = window.setTimeout(() => setShareToast(''), 3800);
    return () => window.clearTimeout(id);
  }, [shareToast]);

  const handleCopyText = useCallback((text: string, label: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => setShareToast(label),
        () => setShareToast('Copy blocked — please copy the link manually.')
      );
      return;
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setShareToast(label);
    } catch {
      setShareToast('Copy unavailable on this browser.');
    }
  }, []);

  const handleWeChatShare = useCallback(
    (shortText: string, url: string) => {
      const fullText = `${shortText}\n${url}`;
      const isMobile = /Android|iPhone|iPad|iPod|MicroMessenger/i.test(navigator.userAgent);
      if (isMobile && typeof navigator.share === 'function') {
        navigator
          .share({ title: 'Fun_with_Tsumego PK', text: shortText, url })
          .catch((err: unknown) => {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            handleCopyText(fullText, 'Invite copied! Open WeChat and paste to your friend.');
          });
        return;
      }
      handleCopyText(fullText, 'Invite copied! Open WeChat and paste to your friend.');
      if (isMobile && !/MicroMessenger/i.test(navigator.userAgent)) {
        window.location.href = 'weixin://';
      }
    },
    [handleCopyText]
  );

  // Detect live Firestore invite (?pk=<id>), async PK invite (?p= / #pk=), or result link (?pr= / #pkr=)
  useEffect(() => {
    const processLocation = () => {
      const liveId = parseLiveChallengeIdFromLocation(window.location.search);
      if (liveId) {
        window.history.replaceState(null, '', window.location.pathname);
        setIncomingLiveChallengeId(liveId);
        setMode('pk');
        return;
      }
      const parsed = parseChallengeFromLocation(window.location.search, window.location.hash);
      if (!parsed) return;
      window.history.replaceState(null, '', window.location.pathname);
      if (parsed.kind === 'invite') {
        setIncomingInvite(parsed.payload);
        setMode('pk');
      } else {
        setPkStore((prev) => {
          const { store: next, record } = recordResolvedMatch(prev, parsed.payload, 'creator', true);
          if (record.outcome && record.creator && record.opponent) {
            setActivePopupMatch(record);
          } else {
            setShareToast(`${parsed.payload.opponent.name} finished! Play your turn to reveal the winner.`);
          }
          return next;
        });
        setMode('pk');
      }
    };
    processLocation();
    window.addEventListener('hashchange', processLocation);
    return () => window.removeEventListener('hashchange', processLocation);
  }, []);

  // Automatically show unread winner/loser return popup on return to the page
  useEffect(() => {
    if (activePopupMatch || loading || incomingInvite) return;
    const nextId = pkStore.pendingPopupIds[0];
    if (!nextId) return;
    const found = pkStore.matches.find((m) => m.id === nextId && m.outcome && m.opponent);
    if (found) setActivePopupMatch(found);
  }, [activePopupMatch, incomingInvite, loading, pkStore]);

  const handleCloseResultModal = useCallback(() => {
    if (activePopupMatch) {
      setPkStore((prev) => dismissPendingPopup(prev, activePopupMatch.id));
    }
    setActivePopupMatch(null);
  }, [activePopupMatch]);

  const handleBackToPkRoom = useCallback(() => {
    if (activePopupMatch) {
      setPkStore((prev) => dismissPendingPopup(prev, activePopupMatch.id));
    }
    setActivePopupMatch(null);
    setIncomingInvite(null);
    setMode('pk');
  }, [activePopupMatch]);

  const handlePkAgain = useCallback(
    (diff: PkDifficulty, count: number, rankRange?: RankRange, timeLimitSec?: number) => {
      if (activePopupMatch) {
        setPkStore((prev) => dismissPendingPopup(prev, activePopupMatch.id));
      }
      setActivePopupMatch(null);
      setIncomingInvite(null);
      setPkPrefill({ difficulty: diff, count, rankRange, timeLimitSec });
      setMode('pk');
    },
    [activePopupMatch]
  );

  const unreadPkCount = pkStore.pendingPopupIds.length;

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([loadPackIndex(controller.signal), listCustomPacks().catch(() => [] as PuzzlePack[])]).then(([index, locals]) => {
      if (controller.signal.aborted) return;
      let saved: string | null = null;
      try { saved = localStorage.getItem(PACK_SELECTION_KEY); } catch { /* Optional preference. */ }
      const available = [...index.packs, ...locals];
      setCustomPacks(locals);
      setPackId(available.some(p => p.id === saved) ? saved! : index.defaultPackId);
      setPackIndex(index);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) { setLoadError(error instanceof Error ? error.message : 'Failed to load packs.'); setLoading(false); }
    });
    return () => controller.abort();
  }, []);

  const allPacks = useMemo(
    () => (packIndex ? [...packIndex.packs, ...customPacks] : customPacks),
    [customPacks, packIndex]
  );

  useEffect(() => {
    const pack = allPacks.find(p => p.id === packId);
    if (!pack) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    const loader = pack.storage === 'local' ? loadCustomPackData(pack) : loadPuzzlePack(pack, controller.signal);
    loader.then(data => {
      if (controller.signal.aborted) return;
      setManifest(data.manifest);
      setByDifficulty(data.byDifficulty);
      setAllPuzzles(data.all);
      setProgress(loadProgress(packId));
      setPracticeIndex(0);
      setDifficulty(data.byDifficulty.easy.length ? 'easy' : data.byDifficulty.intermediate.length ? 'intermediate' : 'hard');
      setLoading(false);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) { setLoadError(error instanceof Error ? error.message : 'Failed to load puzzles.'); setLoading(false); }
    });
    return () => controller.abort();
  }, [allPacks, packId]);

  const activePack = allPacks.find(p => p.id === packId);
  function selectPack(id: string) {
    if (rushHud.active || id === packId || !allPacks.some(p => p.id === id)) return;
    setLoading(true);
    setLoadError(null);
    setManifest(null);
    setAllPuzzles([]);
    setByDifficulty({ easy: [], intermediate: [], hard: [] });
    setPackId(id);
    try { localStorage.setItem(PACK_SELECTION_KEY, id); } catch { /* Keep selection in memory. */ }
  }

  const handlePackSaved = useCallback((pack: PuzzlePack, openNow: boolean) => {
    setCustomPacks(prev => [pack, ...prev.filter(p => p.id !== pack.id)]);
    if (openNow) {
      setPackId(pack.id);
      try { localStorage.setItem(PACK_SELECTION_KEY, pack.id); } catch { /* Keep selection in memory. */ }
    }
    setShareToast(`Imported "${pack.title}" (${pack.count} puzzles)!`);
  }, []);

  const handlePackDeleted = useCallback((deletedId: string) => {
    setCustomPacks(prev => prev.filter(p => p.id !== deletedId));
    if (packId === deletedId && packIndex) {
      setPackId(packIndex.defaultPackId);
      try { localStorage.setItem(PACK_SELECTION_KEY, packIndex.defaultPackId); } catch { /* Optional */ }
    }
    setShareToast('Deleted local pack.');
  }, [packId, packIndex]);

  useEffect(() => {
    if ((incomingInvite || activePopupMatch) && packIndex?.packs.some(p => p.id === DEFAULT_PACK_ID)) {
      selectPack(DEFAULT_PACK_ID);
    }
  }, [incomingInvite, activePopupMatch, packIndex]);
  const pkPuzzles = useMemo(() => allPuzzles.map(p => ({ ...p, id: p.localId ?? p.id })), [allPuzzles]);
  const pkByDifficulty = useMemo(() => ({
    easy: pkPuzzles.filter(p => p.difficulty === 'easy'),
    intermediate: pkPuzzles.filter(p => p.difficulty === 'intermediate'),
    hard: pkPuzzles.filter(p => p.difficulty === 'hard'),
  }), [pkPuzzles]);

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
      saveProgress(next, packId);
      return next;
    });
  }, [packId]);

  const handleToggleCoords = useCallback(() => {
    setProgress((prev) => {
      const next: StoredProgress = {
        ...prev,
        settings: { ...prev.settings, showCoords: !prev.settings.showCoords },
      };
      saveProgress(next, packId);
      return next;
    });
  }, [packId]);

  const handlePuzzleSolved = useCallback((puzzleId: string) => {
    setProgress((prev) => markPuzzleSolved(prev, puzzleId, packId));
  }, [packId]);

  const handleUpdateRushBest = useCallback((score: number, maxStreak: number) => {
    setProgress((prev) => recordRushScore(prev, score, maxStreak, packId));
  }, [packId]);

  const handleRecordDailyOutcome = useCallback(
    (puzzleId: string, solved: boolean, totalDailyCount: number) => {
      setProgress((prev) => recordDailyPuzzleOutcome(prev, puzzleId, solved, totalDailyCount, packId));
    },
    [packId]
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
            className="hidden items-center gap-1 rounded-xl bg-stone-100 p-1 lg:flex"
          >
            {(
              [
                { id: 'practice', label: 'Practice', Icon: BookOpen },
                { id: 'rush', label: 'Rush', Icon: Zap },
                { id: 'daily', label: 'Daily', Icon: Calendar },
                { id: 'pk', label: unreadPkCount > 0 ? `PK (${unreadPkCount})` : 'PK', Icon: Swords },
                { id: 'vault', label: `Vault (${vaultCount})`, Icon: Archive },
                { id: 'hall', label: 'Ranking', Icon: Trophy },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition ${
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

        {packIndex && <PackSelector packs={allPacks} value={packId}
          disabled={(mode === 'rush' && rushHud.active) || (mode === 'pk' && packId === DEFAULT_PACK_ID)}
          disabledReason={mode === 'pk' ? 'Leave PK to switch packs.' : undefined}
          onChange={selectPack}
          onOpenImporter={() => setImporterOpen(true)} />}

        {/* Mobile mode switcher row */}
        <div className="border-t border-stone-100 px-2 py-1.5 lg:hidden">
          <nav aria-label="Game modes" className="mx-auto grid max-w-[560px] grid-cols-3 gap-1.5">
            {(
              [
                { id: 'practice', label: 'Practice', Icon: BookOpen },
                { id: 'rush', label: 'Rush', Icon: Zap },
                { id: 'daily', label: 'Daily', Icon: Calendar },
                { id: 'pk', label: unreadPkCount > 0 ? `PK (${unreadPkCount})` : 'PK', Icon: Swords },
                { id: 'vault', label: `Vault (${vaultCount})`, Icon: Archive },
                { id: 'hall', label: 'Ranking', Icon: Trophy },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition ${
                    active
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'bg-stone-100 text-stone-700 active:bg-stone-200'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon className="h-4 w-4" />
                  <span className="truncate">{label}</span>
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
        ) : mode === 'pk' ? (
          packId === DEFAULT_PACK_ID ? <PkMode
            key={packId}
            packId={packId}
            allPuzzles={pkPuzzles}
            byDifficulty={pkByDifficulty}
            pkStore={pkStore}
            onUpdateStore={setPkStore}
            incomingInvite={incomingInvite}
            onClearIncomingInvite={() => setIncomingInvite(null)}
            incomingLiveChallengeId={incomingLiveChallengeId}
            onClearIncomingLiveChallenge={() => setIncomingLiveChallengeId(null)}
            onNotify={(msg) => setShareToast(msg)}
            onOpenMatchResult={(record) => setActivePopupMatch(record)}
            prefillConfig={pkPrefill}
            onClearPrefill={() => setPkPrefill(null)}
            soundEnabled={progress.settings.soundEnabled}
            showCoords={progress.settings.showCoords}
            onToggleSound={handleToggleSound}
            onToggleCoords={handleToggleCoords}
            onWeChatShare={handleWeChatShare}
            onCopyText={handleCopyText}
          /> : <p className="mx-auto max-w-md rounded-xl bg-white p-4 text-sm">Existing PK challenge links use the GoGameGuru collection. Select that pack to play PK.</p>
        ) : mode === 'vault' ? (
          <StudyVaultMode key={packId} packId={packId} allPuzzles={allPuzzles}
            soundEnabled={progress.settings.soundEnabled} showCoords={progress.settings.showCoords}
            onToggleSound={handleToggleSound} onToggleCoords={handleToggleCoords} />
        ) : mode === 'hall' ? (
          <HallOfFameMode key={packId} packId={packId} />
        ) : mode === 'rush' ? (
          <RushMode key={packId} packId={packId}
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
          <DailyMode key={packId} packId={packId}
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
              sourceMode="practice"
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
            No puzzles are available for this difficulty in {activePack?.title ?? 'this pack'}. Choose another difficulty or puzzle pack.
          </div>
        )}
      </main>

      {activePack && <p className="mx-auto max-w-5xl break-words px-4 pb-3 text-center text-xs text-stone-600">
        Active pack: {activePack.title} · {activePack.attribution?.source ?? activePack.title} · {activePack.license}
      </p>}
      {/* Persistent Visible Attribution Footer (every screen) */}
      <footer className="border-t border-stone-200 bg-white/80 px-4 pt-4 pb-24 text-center text-xs text-stone-600 lg:pb-4">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 sm:flex-row sm:text-left">
          <p className="leading-relaxed">
            Included GoGameGuru collection by{' '}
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
        pack={activePack}
        open={creditsOpen}
        onClose={() => setCreditsOpen(false)}
        totalPuzzles={manifest?.totalPuzzles ?? allPuzzles.length}
      />
      <PackImporterModal
        open={importerOpen}
        onClose={() => setImporterOpen(false)}
        builtInPackIds={packIndex?.packs.map(p => p.id) ?? [DEFAULT_PACK_ID]}
        customPacks={customPacks}
        onPackSaved={handlePackSaved}
        onPackDeleted={handlePackDeleted}
        onCopyText={handleCopyText}
      />
      <PkResultModal
        record={activePopupMatch}
        totalTrophies={pkStore.prizesEarned.length}
        onClose={handleCloseResultModal}
        onBackToPkRoom={handleBackToPkRoom}
        onPkAgain={handlePkAgain}
        onWeChatShare={handleWeChatShare}
        onCopyText={handleCopyText}
      />

      {shareToast && (
        <div
          role="status"
          aria-live="polite"
          className="animate-subtle-pop fixed left-1/2 top-20 z-50 w-[min(92vw,360px)] -translate-x-1/2 rounded-xl bg-stone-900 px-4 py-2.5 text-center text-xs font-semibold text-amber-200 shadow-lg"
        >
          {shareToast}
        </div>
      )}
    </div>
  );
}
