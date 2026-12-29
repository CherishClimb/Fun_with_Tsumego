import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  GraduationCap,
  Archive,
  MoreHorizontal,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Hand,
  Heart,
  Info,
  Play,
  Shuffle,
  Swords,
  Timer,
  XCircle,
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
import { TAP_MODE_STORAGE_KEY } from './components/GobanBoard';
import { RushMode } from './modes/RushMode';
import { DailyMode } from './modes/DailyMode';
import { CreditsModal } from './components/CreditsModal';
import { PkResultModal } from './components/PkResultModal';
import { StudyVaultMode } from './modes/StudyVaultMode';
import { HallOfFameMode } from './modes/HallOfFameMode';
import { EndgameMode } from './modes/EndgameMode';
import { PkMode } from './modes/PkMode';
import { getVaultItems, subscribeVault } from './utils/studyVault';

import { DEFAULT_PACK_ID, PACK_SELECTION_KEY } from './utils/packScope';
import type { User } from 'firebase/auth';
import { loadPackIndex, loadPuzzlePack } from './utils/puzzlePacks';
import { listCustomPacks, loadCustomPackData } from './utils/customPacks';
import { listCloudPacks, loadCloudPackData } from './services/cloudPacks';
import { isAdminUser, subscribeAuthUser } from './services/firebase';
import { PackSelector } from './components/PackSelector';
import { AdminAuthModal } from './components/AdminAuthModal';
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
  const [mode, setMode] = useState<GameMode>(() => {
    try { const saved = localStorage.getItem('fun_with_tsumego_last_mode');
      return ['practice', 'rush', 'daily', 'pk', 'vault', 'hall', 'endgame', 'more'].includes(saved ?? '') ? saved as GameMode : 'practice';
    } catch { return 'practice'; }
  });
  useEffect(() => { try { localStorage.setItem('fun_with_tsumego_last_mode', mode); } catch { /* Session-only navigation. */ } }, [mode]);
  const playModes = ['practice', 'rush', 'daily', 'pk'];
  const inPlay = playModes.includes(mode);
  const [packId, setPackId] = useState(DEFAULT_PACK_ID);
  const [packIndex, setPackIndex] = useState<PuzzlePackIndex | null>(null);
  const [cloudPacks, setCloudPacks] = useState<PuzzlePack[]>([]);
  const [localAdminPacks, setLocalAdminPacks] = useState<PuzzlePack[]>([]);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [adminModalOpen, setAdminModalOpen] = useState<boolean>(false);
  const [importerOpen, setImporterOpen] = useState<boolean>(false);
  const isAdmin = isAdminUser(authUser);

  useEffect(() => subscribeAuthUser(setAuthUser), []);

  // Hidden admin entry: ?admin=1 opens Google Sign-In dialog (never visible to regular users).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('admin') === '1') {
      params.delete('admin');
      const nextSearch = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`);
      setAdminModalOpen(true);
    }
  }, []);
  const [vaultCount, setVaultCount] = useState(() => getVaultItems().filter(p => !p.mastered).length);
  useEffect(() => {
    const refresh = () => setVaultCount(getVaultItems(packId).filter(p => !p.mastered).length);
    refresh();
    return subscribeVault(refresh, packId);
  }, [packId]);
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [practiceIndex, setPracticeIndex] = useState<number>(0);
  const [practiceActive, setPracticeActive] = useState<boolean>(false);
  const [practiceOrder, setPracticeOrder] = useState<'order' | 'random'>('order');
  const [practiceCorrect, setPracticeCorrect] = useState<number>(0);
  const [practiceWrong, setPracticeWrong] = useState<number>(0);
  const [practiceElapsedSec, setPracticeElapsedSec] = useState<number>(0);

  const isFocusPlay = mode === 'practice' && practiceActive;

  useEffect(() => {
    if (mode !== 'practice' && practiceActive) {
      setPracticeActive(false);
    }
  }, [mode, practiceActive]);

  useEffect(() => {
    if (!isFocusPlay) {
      document.documentElement.classList.remove('focus-play');
      return;
    }
    document.documentElement.classList.add('focus-play');
    const started = Date.now();
    setPracticeElapsedSec(0);
    const id = window.setInterval(() => {
      setPracticeElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => {
      window.clearInterval(id);
      document.documentElement.classList.remove('focus-play');
    };
  }, [isFocusPlay]);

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
    Promise.all([loadPackIndex(controller.signal), listCloudPacks().catch(() => [] as PuzzlePack[])]).then(([index, cloud]) => {
      if (controller.signal.aborted) return;
      const builtInIds = new Set(index.packs.map(p => p.id));
      const uniqueCloud = cloud.filter(p => !builtInIds.has(p.id));
      setCloudPacks(uniqueCloud);
      const available = [...index.packs, ...uniqueCloud];
      let saved: string | null = null;
      try { saved = localStorage.getItem(PACK_SELECTION_KEY); } catch { /* Optional preference. */ }
      setPackId(available.some(p => p.id === saved) ? saved! : index.defaultPackId);
      setPackIndex(index);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) { setLoadError(error instanceof Error ? error.message : 'Failed to load packs.'); setLoading(false); }
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!isAdmin) {
      setLocalAdminPacks([]);
      return;
    }
    let cancelled = false;
    listCustomPacks()
      .then((locals) => {
        if (!cancelled) setLocalAdminPacks(locals);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const allPacks = useMemo(() => {
    const builtIn = packIndex?.packs ?? [];
    const ids = new Set(builtIn.map(p => p.id));
    const merged: PuzzlePack[] = [...builtIn];
    for (const p of cloudPacks) {
      if (!ids.has(p.id)) {
        ids.add(p.id);
        merged.push(p);
      }
    }
    if (isAdmin) {
      for (const p of localAdminPacks) {
        if (!ids.has(p.id)) {
          ids.add(p.id);
          merged.push(p);
        }
      }
    }
    return merged;
  }, [cloudPacks, isAdmin, localAdminPacks, packIndex]);

  useEffect(() => {
    const pack = allPacks.find(p => p.id === packId);
    if (!pack) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    const loader = pack.storage === 'cloud'
      ? loadCloudPackData(pack)
      : pack.storage === 'local'
      ? loadCustomPackData(pack)
      : loadPuzzlePack(pack, controller.signal);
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

  const handleCloudPackPublished = useCallback((pack: PuzzlePack, openNow: boolean) => {
    setCloudPacks(prev => [pack, ...prev.filter(p => p.id !== pack.id)]);
    if (openNow) {
      setPackId(pack.id);
      try { localStorage.setItem(PACK_SELECTION_KEY, pack.id); } catch { /* Optional */ }
    }
    setShareToast(`Published "${pack.title}" (${pack.count} puzzles) to all users!`);
  }, []);

  const handleCloudPackDeleted = useCallback((deletedId: string) => {
    setCloudPacks(prev => prev.filter(p => p.id !== deletedId));
    if (packId === deletedId && packIndex) {
      setPackId(packIndex.defaultPackId);
      try { localStorage.setItem(PACK_SELECTION_KEY, packIndex.defaultPackId); } catch { /* Optional */ }
    }
    setShareToast('Deleted published cloud pack.');
  }, [packId, packIndex]);

  const handleLocalPackSaved = useCallback((pack: PuzzlePack, openNow: boolean) => {
    setLocalAdminPacks(prev => [pack, ...prev.filter(p => p.id !== pack.id)]);
    if (openNow) {
      setPackId(pack.id);
      try { localStorage.setItem(PACK_SELECTION_KEY, pack.id); } catch { /* Optional */ }
    }
    setShareToast(`Saved "${pack.title}" locally (${pack.count} puzzles).`);
  }, []);

  const handleLocalPackDeleted = useCallback((deletedId: string) => {
    setLocalAdminPacks(prev => prev.filter(p => p.id !== deletedId));
    if (packId === deletedId && packIndex) {
      setPackId(packIndex.defaultPackId);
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

  const tapConfirmMode: 'double' | 'single' =
    progress.settings.tapConfirmMode === 'single' ? 'single' : 'double';

  const handleToggleTapMode = useCallback(() => {
    setProgress((prev) => {
      const nextMode: 'double' | 'single' =
        prev.settings.tapConfirmMode === 'single' ? 'double' : 'single';
      try {
        localStorage.setItem(TAP_MODE_STORAGE_KEY, nextMode);
      } catch {
        // Optional storage preference
      }
      const next: StoredProgress = {
        ...prev,
        settings: { ...prev.settings, tapConfirmMode: nextMode },
      };
      saveProgress(next, packId);
      return next;
    });
  }, [packId]);

  const handleStartPractice = useCallback(() => {
    if (practiceOrder === 'random' && currentPracticePool.length > 1) {
      setPracticeIndex(Math.floor(Math.random() * currentPracticePool.length));
    }
    setPracticeCorrect(0);
    setPracticeWrong(0);
    setPracticeElapsedSec(0);
    setPracticeActive(true);
  }, [currentPracticePool.length, practiceOrder]);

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

  const practiceFocusHud = (
    <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
      <span
        className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800 ring-1 ring-emerald-200"
        aria-label={`Correct ${practiceCorrect}`}
      >
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
        {practiceCorrect}
      </span>
      <span
        className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-red-800 ring-1 ring-red-200"
        aria-label={`Wrong ${practiceWrong}`}
      >
        <XCircle className="h-3.5 w-3.5 text-red-600" />
        {practiceWrong}
      </span>
      <span
        className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-1 font-mono text-stone-800 ring-1 ring-stone-200"
        aria-label={`Elapsed time ${formatClock(practiceElapsedSec)}`}
      >
        <Timer className="h-3.5 w-3.5 text-stone-500" />
        {formatClock(practiceElapsedSec)}
      </span>
    </div>
  );

  return (
    <div
      className={`flex w-full flex-col overflow-x-hidden bg-[#f6f3ee] text-stone-900 ${
        isFocusPlay ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      }`}
    >
      {/* Compact Top Header — hidden in Focused Play so the Go board fills the screen */}
      {isFocusPlay ? (
        <header className="safe-top shrink-0 border-b border-stone-200 bg-white/95 px-2 py-1 backdrop-blur-md">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setPracticeActive(false)}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-stone-200 bg-stone-50 px-2.5 text-xs font-bold text-stone-800 hover:bg-stone-100"
              aria-label="Back to practice setup"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Setup</span>
            </button>
            {practiceFocusHud}
            <span className="truncate text-[11px] font-semibold tabular-nums text-stone-500">
              {currentPracticePool.length > 0 ? `${practiceIndex + 1}/${currentPracticePool.length}` : ''}
            </span>
          </div>
        </header>
      ) : (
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

        <nav aria-label="Main navigation" className="mx-auto grid w-full max-w-3xl grid-cols-4 gap-1 px-2 pb-1">
          {([
            { id: 'practice', label: 'Play', Icon: BookOpen, active: inPlay },
            { id: 'endgame', label: 'Endgame', Icon: GraduationCap, active: mode === 'endgame' },
            { id: 'vault', label: `Vault (${vaultCount})`, Icon: Archive, active: mode === 'vault' },
            { id: 'more', label: 'More', Icon: MoreHorizontal, active: mode === 'more' || mode === 'hall' },
          ] as const).map(({ id, label, Icon, active }) => <button key={id} type="button"
            onClick={() => setMode(id)} aria-current={active ? 'page' : undefined}
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl px-1 text-xs font-bold sm:text-sm ${active ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-100'}`}>
            <Icon className="h-4 w-4 shrink-0" /><span>{label}</span>
          </button>)}
        </nav>
        {inPlay && <nav aria-label="Play modes" className="mx-auto grid w-full max-w-3xl grid-cols-4 gap-1 border-t border-stone-100 px-2">
          {([
            { id: 'practice', label: 'Practice', Icon: BookOpen },
            { id: 'rush', label: 'Rush', Icon: Zap },
            { id: 'daily', label: 'Daily', Icon: Calendar },
            { id: 'pk', label: unreadPkCount > 0 ? `PK (${unreadPkCount})` : 'PK', Icon: Swords },
          ] as const).map(({ id, label }) => <button key={id} type="button" onClick={() => setMode(id)}
            aria-current={mode === id ? 'page' : undefined}
            className={`min-h-[44px] min-w-[44px] rounded-lg px-1 text-xs font-semibold ${mode === id ? 'text-amber-900 underline decoration-2 underline-offset-8' : 'text-stone-500'}`}>{label}</button>)}
        </nav>}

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
      )}

      {/* Main Content */}
      <main
        className={`w-full flex-1 ${
          isFocusPlay ? 'overflow-hidden px-1 pt-2 pb-20 lg:px-4 lg:py-3' : 'px-2 pt-3 pb-6 lg:px-4 lg:py-6 lg:pb-8'
        }`}
      >
        {mode === 'endgame' ? (
          <EndgameMode />
        ) : mode === 'more' ? (
          <section className="mx-auto max-w-2xl space-y-4 rounded-2xl bg-white p-4 shadow-sm">
            <h1 className="text-xl font-bold">More</h1>
            <button type="button" className="min-h-[44px] min-w-[44px] rounded-xl bg-amber-100 px-4 font-bold" onClick={() => setMode('hall')}>Rankings</button>
            <h2 className="font-bold">Your collection</h2>
            {packIndex && <PackSelector packs={allPacks} value={packId}
              disabled={rushHud.active} onChange={selectPack}
              onOpenImporter={isAdmin ? () => setImporterOpen(true) : undefined} />}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="min-h-[44px] min-w-[44px] rounded-xl border px-3 text-sm" onClick={handleToggleSound}>Sound: {progress.settings.soundEnabled ? 'On' : 'Off'}</button>
              <button type="button" className="min-h-[44px] min-w-[44px] rounded-xl border px-3 text-sm" onClick={handleToggleCoords}>Coordinates: {progress.settings.showCoords ? 'On' : 'Off'}</button>
              <button type="button" className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-sm" onClick={handleToggleTapMode}>
                <Hand className="h-4 w-4" />
                Touch Tap: {tapConfirmMode === 'single' ? '1-Tap Instant' : '2-Tap Confirm'}
              </button>
              <button type="button" className="min-h-[44px] min-w-[44px] rounded-xl border px-3 text-sm" onClick={() => setCreditsOpen(true)}>Credits &amp; source details</button>
            </div>
          </section>
        ) : loading ? (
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
          !practiceActive ? (
            <section className="mx-auto w-full max-w-md px-1 py-4" aria-labelledby="practice-setup-title">
              <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                <h1 id="practice-setup-title" className="text-xl font-extrabold text-stone-900">
                  Practice Setup
                </h1>
                <p className="mt-1 text-xs text-stone-600">
                  Choose your settings, then jump straight into a clean, locked Go board with live counters.
                </p>

                <div className="mt-4">
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Difficulty
                  </div>
                  <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Difficulty">
                    {DIFFICULTIES.map(({ key, label }) => {
                      const cnt = byDifficulty[key].length;
                      const active = difficulty === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSelectDifficulty(key)}
                          disabled={cnt === 0}
                          aria-pressed={active}
                          className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 text-xs font-bold transition disabled:opacity-40 ${
                            active
                              ? 'border-stone-900 bg-stone-900 text-white'
                              : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                          }`}
                        >
                          <span>{label}</span>
                          <span className={`text-[10px] font-semibold ${active ? 'text-stone-300' : 'text-stone-400'}`}>
                            {cnt}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Phone / Tablet Tap Mode
                  </div>
                  <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Touch tap mode">
                    <button
                      type="button"
                      onClick={() => {
                        if (tapConfirmMode !== 'double') handleToggleTapMode();
                      }}
                      aria-pressed={tapConfirmMode === 'double'}
                      className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-1 text-xs font-bold transition ${
                        tapConfirmMode === 'double'
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      <span>2-Tap Confirm</span>
                      <span className={`text-[10px] font-medium ${tapConfirmMode === 'double' ? 'text-stone-300' : 'text-stone-500'}`}>
                        Preview → place
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (tapConfirmMode !== 'single') handleToggleTapMode();
                      }}
                      aria-pressed={tapConfirmMode === 'single'}
                      className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-1 text-xs font-bold transition ${
                        tapConfirmMode === 'single'
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      <span>1-Tap Instant</span>
                      <span className={`text-[10px] font-medium ${tapConfirmMode === 'single' ? 'text-stone-300' : 'text-stone-500'}`}>
                        Place immediately
                      </span>
                    </button>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Order
                  </div>
                  <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Puzzle order">
                    <button
                      type="button"
                      onClick={() => setPracticeOrder('order')}
                      aria-pressed={practiceOrder === 'order'}
                      className={`min-h-[44px] rounded-xl border text-xs font-bold transition ${
                        practiceOrder === 'order'
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      In Order ({difficultySolvedCount}/{currentPracticePool.length} solved)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPracticeOrder('random')}
                      aria-pressed={practiceOrder === 'random'}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-bold transition ${
                        practiceOrder === 'random'
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      Random
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleStartPractice}
                  className="mt-5 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-6 text-base font-bold text-white shadow-sm hover:bg-stone-800 active:bg-stone-950"
                >
                  <Play className="h-5 w-5" />
                  Start Practice
                </button>
              </div>
            </section>
          ) : (
            <PuzzleRunner
              key={`practice-${currentPracticePuzzle.id}`}
              puzzle={currentPracticePuzzle}
              sourceMode="practice"
              puzzleIndexLabel={`#${practiceIndex + 1}`}
              soundEnabled={progress.settings.soundEnabled}
              showCoords={progress.settings.showCoords}
              tapConfirmMode={tapConfirmMode}
              onToggleSound={handleToggleSound}
              onToggleCoords={handleToggleCoords}
              onToggleTapMode={handleToggleTapMode}
              focusMode
              onOpenCredits={() => setCreditsOpen(true)}
              onSolved={(p, usedSolution) => {
                if (!usedSolution) {
                  handlePuzzleSolved(p.id);
                  setPracticeCorrect((c) => c + 1);
                }
              }}
              onWrong={() => setPracticeWrong((w) => w + 1)}
              onNext={practiceOrder === 'random' ? handlePracticeRandom : handlePracticeNext}
              nextLabel="Next"
              showNextAlways
              allowSolveAfterRetry
              extraSideHeader={practiceControlsCard}
            />
          )
        ) : (
          <div className="mx-auto max-w-md rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600 shadow-sm">
            No puzzles are available for this difficulty in {activePack?.title ?? 'this pack'}. Choose another difficulty or puzzle pack.
          </div>
        )}
      </main>

      {!isFocusPlay && activePack && packId !== DEFAULT_PACK_ID && mode !== 'endgame' && mode !== 'more' && <p className="mx-auto max-w-5xl break-words px-4 pb-3 text-center text-xs text-stone-600">
        Active pack: {activePack.title} · {activePack.attribution?.source ?? activePack.title} · {activePack.license}
      </p>}
      {/* Persistent Visible Attribution Footer (every screen; tucked compactly inside Focus Play) */}
      {!isFocusPlay && (
      <footer className="border-t border-stone-200 bg-white/80 px-4 pt-4 pb-24 text-center text-xs text-stone-600 lg:pb-4">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 sm:flex-row sm:text-left">
          <p className="leading-relaxed">
            {' '}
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
              Source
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
              Non-commercial · On this device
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
      )}

      <CreditsModal
        pack={activePack}
        open={creditsOpen}
        onClose={() => setCreditsOpen(false)}
        totalPuzzles={manifest?.totalPuzzles ?? allPuzzles.length}
      />
      <AdminAuthModal
        open={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
        user={authUser}
        isAdmin={isAdmin}
        onOpenImporter={() => setImporterOpen(true)}
      />
      {isAdmin && (
        <PackImporterModal
          open={importerOpen}
          onClose={() => setImporterOpen(false)}
          builtInPackIds={packIndex?.packs.map(p => p.id) ?? [DEFAULT_PACK_ID]}
          customPacks={localAdminPacks}
          cloudPacks={cloudPacks}
          isAdmin={isAdmin}
          onPackSaved={handleLocalPackSaved}
          onPackDeleted={handleLocalPackDeleted}
          onCloudPackPublished={handleCloudPackPublished}
          onCloudPackDeleted={handleCloudPackDeleted}
          onCopyText={handleCopyText}
        />
      )}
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
