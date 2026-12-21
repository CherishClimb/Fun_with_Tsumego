import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Flag,
  Mail,
  MessageCircle,
  Play,
  Share2,
  Swords,
  Timer,
  Trash2,
  Trophy,
} from 'lucide-react';
import type { Difficulty, Puzzle } from '../utils/types';
import { getNickname, normalizeNickname, rememberNickname, runPoints } from '../utils/hallOfFame';
import {
  buildEmailUrl,
  buildInviteMessage,
  buildInviteShortText,
  buildInviteUrl,
  buildResultMessage,
  buildResultShortText,
  buildResultUrl,
  buildWhatsAppUrl,
  clearCreatedPkMatches,
  createChallengeId,
  DEFAULT_PK_TIME_SEC,
  deletePkMatch,
  formatDuration,
  formatTimeLimitLabel,
  getCreatorDisplayName,
  getPlayerPoints,
  getPrizeById,
  getTrophyStats,
  isLocalShareHost,
  loadSavedPkTimeLimit,
  PK_RULES_SHORT,
  PK_TIME_PRESETS,
  PRODUCTION_SHARE_URL,
  recordCreatedChallenge,
  recordCreatorFinished,
  recordResolvedMatch,
  resolvePuzzlesByIds,
  savePkTimeLimit,
  selectPkPuzzleIds,
  type PkChallengePayload,
  type PkDifficulty,
  type PkMatchRecord,
  type PkResultPayload,
  type PkStore,
  type PkTimeLimitSec,
} from '../utils/pkChallenge';
import { PuzzleRunner } from '../components/PuzzleRunner';
import { RankRangeSelector } from '../components/RankRangeSelector';
import { DEFAULT_PACK_ID } from '../utils/packScope';
import {
  DEFAULT_RANK_RANGE,
  filterPuzzlesByRankRange,
  formatRankRange,
  loadSavedRankRange,
  saveRankRange,
  type RankRange,
} from '../utils/rankScale';
import {
  acceptLiveChallenge,
  createLiveChallenge,
  expireLiveChallenge,
  getLiveChallenge,
  isLiveFirestoreEnabled,
  saveLeaderboardEntry,
  selectSeededPuzzles,
  submitChallengeResult,
  subscribeChallenge,
  type LiveChallengeDoc,
} from '../services/pkService';
import { LivePkInviteCard, LivePkWaitingCard } from '../components/LivePkInviteCard';

interface PkModeProps {
  packId?: string;
  allPuzzles: Puzzle[];
  byDifficulty: Record<Difficulty, Puzzle[]>;
  pkStore: PkStore;
  onUpdateStore: (store: PkStore) => void;
  incomingInvite: PkChallengePayload | null;
  onClearIncomingInvite: () => void;
  incomingLiveChallengeId?: string | null;
  onClearIncomingLiveChallenge?: () => void;
  onNotify?: (msg: string) => void;
  onOpenMatchResult: (record: PkMatchRecord) => void;
  prefillConfig?: {
    difficulty: PkDifficulty;
    count: number;
    rankRange?: RankRange;
    timeLimitSec?: number;
  } | null;
  onClearPrefill?: () => void;
  soundEnabled: boolean;
  showCoords: boolean;
  onToggleSound: () => void;
  onToggleCoords: () => void;
  onWeChatShare: (shortText: string, url: string) => void;
  onCopyText: (text: string, label: string) => void;
}

const DIFF_OPTIONS: { key: PkDifficulty; label: string }[] = [
  { key: 'mix', label: 'Mix' },
  { key: 'easy', label: 'Easy' },
  { key: 'intermediate', label: 'Med' },
  { key: 'hard', label: 'Hard' },
];

const COUNT_OPTIONS = [3, 5, 10] as const;

export const PkMode: React.FC<PkModeProps> = ({
  packId = DEFAULT_PACK_ID,
  allPuzzles,
  byDifficulty,
  pkStore,
  onUpdateStore,
  incomingInvite,
  onClearIncomingInvite,
  incomingLiveChallengeId = null,
  onClearIncomingLiveChallenge,
  onNotify,
  onOpenMatchResult,
  prefillConfig,
  onClearPrefill,
  soundEnabled,
  showCoords,
  onToggleSound,
  onToggleCoords,
  onWeChatShare,
  onCopyText,
}) => {
  const [phase, setPhase] = useState<
    'hub' | 'invite' | 'liveInvite' | 'liveWaiting' | 'playing' | 'share' | 'sendResult'
  >(() => (incomingLiveChallengeId ? 'liveInvite' : incomingInvite ? 'invite' : 'hub'));
  const [activeLiveChallenge, setActiveLiveChallenge] = useState<LiveChallengeDoc | null>(null);
  const [liveBusy, setLiveBusy] = useState<boolean>(false);
  const liveAutoStartedRef = useRef<string | null>(null);
  const liveModeEnabled = useMemo(() => isLiveFirestoreEnabled(), []);
  const [nickname, setNickname] = useState<string>(getNickname);
  const [difficulty, setDifficulty] = useState<PkDifficulty>(prefillConfig?.difficulty ?? 'mix');
  const [count, setCount] = useState<number>(prefillConfig?.count ?? 5);
  const [timeLimitSec, setTimeLimitSec] = useState<PkTimeLimitSec>(() => loadSavedPkTimeLimit());
  const [rankRange, setRankRange] = useState<RankRange>(
    () => prefillConfig?.rankRange ?? loadSavedRankRange('pk', packId)
  );
  const [activeInvite, setActiveInvite] = useState<PkChallengePayload | null>(incomingInvite);
  const [createdPayload, setCreatedPayload] = useState<PkChallengePayload | null>(null);
  const [pendingResultPayload, setPendingResultPayload] = useState<PkResultPayload | null>(null);
  const [useLiveShareUrl, setUseLiveShareUrl] = useState<boolean>(() => isLocalShareHost());
  const [errorMsg, setErrorMsg] = useState<string>('');
  const runningLocally = useMemo(() => isLocalShareHost(), []);
  const trophyStats = useMemo(() => getTrophyStats(pkStore), [pkStore]);

  const handleTimeLimitChange = useCallback((sec: PkTimeLimitSec) => {
    setTimeLimitSec(sec);
    savePkTimeLimit(sec);
  }, []);

  const handleRankRangeChange = useCallback(
    (next: RankRange) => {
      setRankRange(next);
      saveRankRange('pk', next, packId);
    },
    [packId]
  );

  const filteredPkPool = useMemo(() => {
    const base = difficulty === 'mix' ? allPuzzles : byDifficulty[difficulty];
    return filterPuzzlesByRankRange(base, rankRange);
  }, [allPuzzles, byDifficulty, difficulty, rankRange]);
  const canStartPk = filteredPkPool.length >= count;

  // Active match runtime state
  const [matchPuzzles, setMatchPuzzles] = useState<Puzzle[]>([]);
  const [puzzleIdx, setPuzzleIdx] = useState<number>(0);
  const [solvedCount, setSolvedCount] = useState<number>(0);
  const [points, setPoints] = useState<number>(0);
  const [streak, setStreak] = useState<number>(0);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [matchRole, setMatchRole] = useState<'creator' | 'opponent'>('creator');
  const [matchMeta, setMatchMeta] = useState<{
    id: string;
    difficulty: PkDifficulty;
    rankRange: RankRange;
    timeLimitSec: number;
    puzzleIds: string[];
    name: string;
  } | null>(null);

  const startedAtRef = useRef<number>(0);
  const solvedRef = useRef<number>(0);
  const pointsRef = useRef<number>(0);
  const streakRef = useRef<number>(0);
  const finishedRef = useRef<boolean>(false);
  const advanceTimerRef = useRef<number | null>(null);

  const clearAdvance = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (incomingInvite) {
      clearAdvance();
      setActiveInvite(incomingInvite);
      setPhase('invite');
      setErrorMsg('');
    }
  }, [clearAdvance, incomingInvite]);

  useEffect(() => {
    if (prefillConfig) {
      setDifficulty(prefillConfig.difficulty);
      setCount(prefillConfig.count);
      if (prefillConfig.rankRange) {
        setRankRange(prefillConfig.rankRange);
        saveRankRange('pk', prefillConfig.rankRange, packId);
      }
      if (
        prefillConfig.timeLimitSec &&
        PK_TIME_PRESETS.some((p) => p.sec === prefillConfig.timeLimitSec)
      ) {
        const nextSec = prefillConfig.timeLimitSec as PkTimeLimitSec;
        setTimeLimitSec(nextSec);
        savePkTimeLimit(nextSec);
      }
      setActiveInvite(null);
      setPhase('hub');
      onClearPrefill?.();
    }
  }, [onClearPrefill, packId, prefillConfig]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current);
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => clearAdvance, [clearAdvance]);

  const startMatch = useCallback(
    (
      role: 'creator' | 'opponent',
      ids: string[],
      diff: PkDifficulty,
      matchId: string,
      range: RankRange,
      limitSec: number
    ) => {
      const resolved = resolvePuzzlesByIds(allPuzzles, ids);
      if (resolved.length === 0) {
        setErrorMsg('These challenge puzzles are unavailable in the current collection.');
        return;
      }
      const cleanName = normalizeNickname(nickname);
      setNickname(cleanName);
      rememberNickname(cleanName);

      clearAdvance();
      setErrorMsg('');
      setMatchRole(role);
      setMatchPuzzles(resolved);
      setMatchMeta({
        id: matchId,
        difficulty: diff,
        rankRange: range,
        timeLimitSec: limitSec,
        puzzleIds: resolved.map((p) => p.id),
        name: cleanName,
      });
      setPuzzleIdx(0);
      setSolvedCount(0);
      setPoints(0);
      setStreak(0);
      solvedRef.current = 0;
      pointsRef.current = 0;
      streakRef.current = 0;
      finishedRef.current = false;
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      setPhase('playing');
    },
    [allPuzzles, clearAdvance, nickname]
  );

  const handleCreateChallenge = () => {
    if (!canStartPk) {
      setErrorMsg(`Only ${filteredPkPool.length} puzzles match this range (need ${count}). Try a wider range.`);
      return;
    }
    const ids = selectPkPuzzleIds(allPuzzles, byDifficulty, difficulty, count, rankRange);
    if (ids.length < count) {
      setErrorMsg(`Only ${ids.length} puzzles match this range (need ${count}). Try a wider range.`);
      return;
    }
    const cleanName = normalizeNickname(nickname);
    setNickname(cleanName);
    rememberNickname(cleanName);
    const payload: PkChallengePayload = {
      v: 1,
      id: createChallengeId(),
      difficulty,
      rankRange,
      timeLimitSec,
      puzzleIds: ids,
      creatorName: cleanName,
    };
    onUpdateStore(recordCreatedChallenge(pkStore, payload));
    setCreatedPayload(payload);
    setErrorMsg('');
    setPhase('share');
  };

  const handlePlayCreatedChallenge = (payload: PkChallengePayload) => {
    startMatch(
      'creator',
      payload.puzzleIds,
      payload.difficulty,
      payload.id,
      payload.rankRange ?? DEFAULT_RANK_RANGE,
      payload.timeLimitSec ?? DEFAULT_PK_TIME_SEC
    );
  };

  const handleAcceptInvite = () => {
    if (!activeInvite) return;
    startMatch(
      'opponent',
      activeInvite.puzzleIds,
      activeInvite.difficulty,
      activeInvite.id,
      activeInvite.rankRange ?? DEFAULT_RANK_RANGE,
      activeInvite.timeLimitSec ?? DEFAULT_PK_TIME_SEC
    );
  };

  const finalizeMatch = useCallback((gaveUp = false) => {
    if (finishedRef.current || !matchMeta) return;
    finishedRef.current = true;
    clearAdvance();
    const rawElapsed = Math.max(0, Date.now() - startedAtRef.current);
    const cappedMs = Math.min(rawElapsed, matchMeta.timeLimitSec * 1000);
    const localResult = {
      name: matchMeta.name,
      solved: solvedRef.current,
      total: matchPuzzles.length,
      points: pointsRef.current,
      ...(gaveUp ? { gaveUp: true } : {}),
      timeMs: cappedMs,
      finishedAt: new Date().toISOString(),
    };

    if (matchRole === 'creator') {
      if (activeLiveChallenge) {
        const timeUsedSec = cappedMs / 1000;
        void submitChallengeResult(activeLiveChallenge.id, {
          name: localResult.name,
          score: localResult.points,
          correctCount: localResult.solved,
          timeUsedSec,
          ...(gaveUp ? { gaveUp: true } : {}),
        }).then((updated) => {
          if (updated) setActiveLiveChallenge(updated);
        });
        if (!gaveUp) {
          void saveLeaderboardEntry({
            name: localResult.name,
            packId,
            score: localResult.points,
            correctCount: localResult.solved,
            totalCount: localResult.total,
            timeUsedSec,
          });
        }
        setActiveLiveChallenge(null);
      }
      const payload: PkChallengePayload = {
        v: 1,
        id: matchMeta.id,
        difficulty: matchMeta.difficulty,
        rankRange: matchMeta.rankRange,
        timeLimitSec: matchMeta.timeLimitSec,
        puzzleIds: matchMeta.puzzleIds,
        creatorName: localResult.name,
        creator: localResult,
      };
      const { store: nextStore, record, resolved } = recordCreatorFinished(pkStore, payload);
      onUpdateStore(nextStore);
      setCreatedPayload(payload);
      if (resolved) {
        setPhase('hub');
        onOpenMatchResult(record);
      } else {
        setPhase('share');
      }
    } else if (activeLiveChallenge && !activeInvite) {
      const timeUsedSec = cappedMs / 1000;
      const creatorName = activeLiveChallenge.creatorName || 'Challenger';
      const creatorRes = activeLiveChallenge.results.find(
        (r) => r.playerId === activeLiveChallenge.creatorId
      );
      void submitChallengeResult(activeLiveChallenge.id, {
        name: localResult.name,
        score: localResult.points,
        correctCount: localResult.solved,
        timeUsedSec,
        ...(gaveUp ? { gaveUp: true } : {}),
      });
      if (!gaveUp) {
        void saveLeaderboardEntry({
          name: localResult.name,
          packId,
          score: localResult.points,
          correctCount: localResult.solved,
          totalCount: localResult.total,
          timeUsedSec,
        });
      }
      const resultPayload: PkResultPayload = {
        v: 1,
        id: activeLiveChallenge.id,
        difficulty: matchMeta.difficulty,
        rankRange: matchMeta.rankRange,
        timeLimitSec: matchMeta.timeLimitSec,
        puzzleIds: matchMeta.puzzleIds,
        creatorName,
        ...(creatorRes
          ? {
              creator: {
                name: creatorRes.name,
                solved: creatorRes.correctCount,
                total: matchPuzzles.length,
                points: creatorRes.score,
                ...(creatorRes.gaveUp ? { gaveUp: true } : {}),
                timeMs: creatorRes.timeUsedSec * 1000,
                finishedAt: creatorRes.finishedAt,
              },
            }
          : {}),
        opponent: localResult,
      };
      const { store: nextStore, record } = recordResolvedMatch(pkStore, resultPayload, 'opponent', true);
      onUpdateStore(nextStore);
      onClearIncomingLiveChallenge?.();
      setActiveLiveChallenge(null);
      if (record.outcome) {
        setPhase('hub');
        onOpenMatchResult(record);
      } else {
        onNotify?.('Result submitted! Waiting for your friend to finish.');
        setPhase('hub');
      }
    } else if (activeInvite) {
      const creatorName = getCreatorDisplayName(activeInvite);
      const resultPayload: PkResultPayload = {
        v: 1,
        id: activeInvite.id,
        difficulty: activeInvite.difficulty,
        rankRange: matchMeta.rankRange,
        timeLimitSec: matchMeta.timeLimitSec,
        puzzleIds: matchMeta.puzzleIds,
        creatorName,
        ...(activeInvite.creator ? { creator: activeInvite.creator } : {}),
        opponent: localResult,
      };
      const { store: nextStore, record } = recordResolvedMatch(pkStore, resultPayload, 'opponent', true);
      onUpdateStore(nextStore);
      onClearIncomingInvite();
      setActiveInvite(null);
      if (record.outcome) {
        setPhase('hub');
        onOpenMatchResult(record);
      } else {
        setPendingResultPayload(resultPayload);
        setPhase('sendResult');
      }
    }
  }, [
    activeInvite,
    activeLiveChallenge,
    clearAdvance,
    matchMeta,
    matchPuzzles.length,
    matchRole,
    onClearIncomingInvite,
    onClearIncomingLiveChallenge,
    onNotify,
    onOpenMatchResult,
    onUpdateStore,
    packId,
    pkStore,
  ]);

  // Countdown enforcement: automatically finalize match when the time limit expires
  useEffect(() => {
    if (phase !== 'playing' || !matchMeta) return;
    if (elapsedMs >= matchMeta.timeLimitSec * 1000) {
      finalizeMatch(false);
    }
  }, [elapsedMs, finalizeMatch, matchMeta, phase]);

  const handleGiveUp = useCallback(() => {
    if (finishedRef.current) return;
    if (window.confirm('Give up this PK match? Your opponent will win automatically.')) {
      finalizeMatch(true);
    }
  }, [finalizeMatch]);

  const advanceOrFinish = useCallback(
    (delayMs: number) => {
      clearAdvance();
      advanceTimerRef.current = window.setTimeout(() => {
        if (puzzleIdx + 1 >= matchPuzzles.length) {
          finalizeMatch(false);
        } else {
          setPuzzleIdx((i) => i + 1);
        }
      }, delayMs);
    },
    [clearAdvance, finalizeMatch, matchPuzzles.length, puzzleIdx]
  );

  const handlePuzzleSolved = useCallback(
    (puzzle: Puzzle, usedSolution: boolean, cleanFirstTry: boolean) => {
      if (finishedRef.current) return;
      if (!usedSolution) {
        const nextStreak = cleanFirstTry ? streakRef.current + 1 : 0;
        const earned = runPoints(puzzle.difficulty, nextStreak);
        streakRef.current = nextStreak;
        solvedRef.current += 1;
        pointsRef.current += earned;
        setStreak(nextStreak);
        setSolvedCount(solvedRef.current);
        setPoints(pointsRef.current);
      }
      advanceOrFinish(600);
    },
    [advanceOrFinish]
  );

  const handlePuzzleWrong = useCallback(() => {
    if (finishedRef.current) return;
    streakRef.current = 0;
    setStreak(0);
    advanceOrFinish(950);
  }, [advanceOrFinish]);

  const handleSkip = useCallback(() => {
    if (finishedRef.current) return;
    streakRef.current = 0;
    setStreak(0);
    advanceOrFinish(0);
  }, [advanceOrFinish]);

  const startLiveChallengeMatch = useCallback(
    (challenge: LiveChallengeDoc, role: 'creator' | 'opponent') => {
      const basePool = challenge.difficulty === 'mix' ? allPuzzles : byDifficulty[challenge.difficulty];
      const filtered = challenge.rankBounds
        ? filterPuzzlesByRankRange(basePool, challenge.rankBounds)
        : basePool;
      const pool = filtered.length >= challenge.puzzleCount ? filtered : allPuzzles;
      const seeded = selectSeededPuzzles(pool, challenge.puzzleCount, challenge.seed);
      if (seeded.length === 0) {
        setErrorMsg('No puzzles available for this live challenge.');
        return;
      }
      setActiveLiveChallenge(challenge);
      startMatch(
        role,
        seeded.map((p) => p.id),
        challenge.difficulty,
        challenge.id,
        challenge.rankBounds ?? DEFAULT_RANK_RANGE,
        challenge.timeLimitSec
      );
    },
    [allPuzzles, byDifficulty, startMatch]
  );

  // Load incoming ?pk=<challengeId> invite and subscribe for real-time updates
  useEffect(() => {
    if (!incomingLiveChallengeId) return;
    let cancelled = false;
    setLiveBusy(true);
    setErrorMsg('');
    getLiveChallenge(incomingLiveChallengeId)
      .then((docData) => {
        if (cancelled) return;
        if (!docData) {
          setErrorMsg('Live invitation not found or already deleted.');
          setActiveLiveChallenge(null);
          onClearIncomingLiveChallenge?.();
          setPhase('hub');
        } else {
          setActiveLiveChallenge(docData);
          setPhase('liveInvite');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg('Could not load live invitation.');
          setPhase('hub');
        }
      })
      .finally(() => {
        if (!cancelled) setLiveBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [incomingLiveChallengeId, onClearIncomingLiveChallenge]);

  // Real-time Firestore onSnapshot (or local BroadcastChannel fallback) for live waiting & invite views
  useEffect(() => {
    if (!activeLiveChallenge || (phase !== 'liveWaiting' && phase !== 'liveInvite')) return;
    const challengeId = activeLiveChallenge.id;
    const unsub = subscribeChallenge(challengeId, (updated) => {
      if (!updated) return;
      setActiveLiveChallenge(updated);
      if (
        phase === 'liveWaiting' &&
        updated.status === 'accepted' &&
        liveAutoStartedRef.current !== updated.id
      ) {
        liveAutoStartedRef.current = updated.id;
        onNotify?.(`${updated.opponentName ?? 'Your friend'} accepted your challenge! Starting now…`);
        window.setTimeout(() => {
          startLiveChallengeMatch(updated, 'creator');
        }, 1200);
      }
    });
    return () => unsub();
  }, [activeLiveChallenge?.id, onNotify, phase, startLiveChallengeMatch]);

  const handleCreateLiveChallenge = async () => {
    if (!canStartPk) {
      setErrorMsg(`Only ${filteredPkPool.length} puzzles match this range (need ${count}). Try a wider range.`);
      return;
    }
    const cleanName = normalizeNickname(nickname);
    setNickname(cleanName);
    rememberNickname(cleanName);
    setLiveBusy(true);
    setErrorMsg('');
    try {
      const created = await createLiveChallenge({
        creatorName: cleanName,
        packId,
        difficulty,
        rankRange,
        puzzleCount: count,
        timeLimitSec,
      });
      liveAutoStartedRef.current = null;
      setActiveLiveChallenge(created);
      setPhase('liveWaiting');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create live challenge.');
    } finally {
      setLiveBusy(false);
    }
  };

  const handleAcceptLiveInvite = async () => {
    if (!activeLiveChallenge) return;
    const cleanName = normalizeNickname(nickname);
    setNickname(cleanName);
    rememberNickname(cleanName);
    setLiveBusy(true);
    setErrorMsg('');
    try {
      const res = await acceptLiveChallenge(activeLiveChallenge.id, cleanName);
      if (!res.ok || !res.challenge) {
        if (res.challenge) setActiveLiveChallenge(res.challenge);
        if (res.reason === 'expired') {
          setErrorMsg('This invitation has expired. Ask your friend for a new link.');
        } else if (res.reason === 'already_taken') {
          setErrorMsg('This challenge has already been accepted.');
        } else {
          setErrorMsg('Challenge could not be found.');
        }
        return;
      }
      startLiveChallengeMatch(res.challenge, 'opponent');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to join live challenge.');
    } finally {
      setLiveBusy(false);
    }
  };

  const shareBase = useLiveShareUrl ? PRODUCTION_SHARE_URL : undefined;
  const inviteUrl = useMemo(
    () => (createdPayload ? buildInviteUrl(createdPayload, shareBase) : ''),
    [createdPayload, shareBase]
  );
  const inviteShortText = useMemo(
    () => (createdPayload ? buildInviteShortText(createdPayload) : ''),
    [createdPayload]
  );
  const inviteMessage = useMemo(
    () => (createdPayload ? buildInviteMessage(createdPayload, inviteUrl) : ''),
    [createdPayload, inviteUrl]
  );

  if (phase === 'liveInvite' && activeLiveChallenge) {
    return (
      <LivePkInviteCard
        challenge={activeLiveChallenge}
        nickname={nickname}
        onNicknameChange={setNickname}
        onAccept={() => void handleAcceptLiveInvite()}
        onDecline={() => {
          onClearIncomingLiveChallenge?.();
          setActiveLiveChallenge(null);
          setPhase('hub');
        }}
        onExpired={(id) => {
          void expireLiveChallenge(id);
          setActiveLiveChallenge((prev) => (prev && prev.id === id ? { ...prev, status: 'expired' } : prev));
        }}
        busy={liveBusy}
        errorMsg={errorMsg}
      />
    );
  }

  if (phase === 'liveWaiting' && activeLiveChallenge) {
    return (
      <LivePkWaitingCard
        challenge={activeLiveChallenge}
        shareBaseUrl={shareBase}
        onStartNow={() => startLiveChallengeMatch(activeLiveChallenge, 'creator')}
        onBack={() => {
          setActiveLiveChallenge(null);
          setPhase('hub');
        }}
        onExpired={(id) => {
          void expireLiveChallenge(id);
          setActiveLiveChallenge((prev) => (prev && prev.id === id ? { ...prev, status: 'expired' } : prev));
        }}
        onWeChatShare={onWeChatShare}
        onCopyText={onCopyText}
      />
    );
  }

  if (phase === 'invite' && activeInvite) {
    const resolvedCount = resolvePuzzlesByIds(allPuzzles, activeInvite.puzzleIds).length;
    const diffLabel = activeInvite.difficulty === 'mix' ? 'Mixed' : activeInvite.difficulty;
    const creatorName = getCreatorDisplayName(activeInvite);
    return (
      <section className="mx-auto w-full max-w-lg px-2 py-4" aria-labelledby="pk-invite-title">
        <div className="rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
            <Swords className="h-7 w-7" />
          </div>
          <p className="text-xs font-bold uppercase tracking-widest text-amber-800">
            Async PK Challenge
          </p>
          <h1 id="pk-invite-title" className="mt-1 text-2xl font-extrabold text-stone-900">
            {creatorName} challenged you!
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            Solve the <strong>exact same {resolvedCount} puzzles</strong> ({diffLabel} · {formatRankRange(activeInvite.rankRange)} · <strong>{formatTimeLimitLabel(activeInvite.timeLimitSec)}</strong>).
          </p>
          <p className="mt-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-700">
            <strong>How to Win:</strong> {PK_RULES_SHORT}
          </p>

          {activeInvite.creator ? (
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-stone-50 p-3">
                <div className="text-xs font-medium text-stone-500">Target Points</div>
                <div className="mt-0.5 text-xl font-extrabold tabular-nums text-stone-900">
                  {activeInvite.creator.gaveUp ? 'Gave Up' : `${getPlayerPoints(activeInvite.creator)} pts`}
                </div>
                <div className="text-[11px] text-stone-500">
                  {activeInvite.creator.solved}/{activeInvite.creator.total} solved
                </div>
              </div>
              <div className="rounded-xl bg-stone-50 p-3">
                <div className="text-xs font-medium text-stone-500">Target Time</div>
                <div className="mt-0.5 font-mono text-xl font-extrabold tabular-nums text-stone-900">
                  {formatDuration(activeInvite.creator.timeMs)}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              {creatorName} hasn’t finished their turn yet. Play first and send your result link back to reveal the winner!
            </div>
          )}

          <label className="mt-4 block text-left text-sm font-semibold text-stone-700">
            Your Nickname
            <input
              value={nickname}
              maxLength={24}
              placeholder="Anonymous Stone"
              onChange={(e) => setNickname(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-base"
              autoComplete="off"
            />
          </label>

          {errorMsg && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              {errorMsg}
            </p>
          )}

          <button
            type="button"
            onClick={handleAcceptInvite}
            className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-6 text-base font-bold text-white hover:bg-stone-800"
          >
            <Play className="h-5 w-5" />
            Accept &amp; Play PK
          </button>
          <button
            type="button"
            onClick={() => {
              onClearIncomingInvite();
              setActiveInvite(null);
              setPhase('hub');
            }}
            className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-700 hover:bg-stone-50"
          >
            Decline / Back to PK Hub
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'sendResult' && pendingResultPayload) {
    const resultUrl = buildResultUrl(pendingResultPayload, shareBase);
    const resultShortText = buildResultShortText(pendingResultPayload);
    const resultMessage = buildResultMessage(pendingResultPayload, resultUrl);
    const creatorName = getCreatorDisplayName(pendingResultPayload);
    const emailSubject = `${pendingResultPayload.opponent.name} finished your Go PK!`;
    return (
      <section className="mx-auto w-full max-w-lg px-2 py-4" aria-labelledby="pk-send-result-title">
        <div className="animate-subtle-pop rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
            <Share2 className="h-7 w-7" />
          </div>
          <h1 id="pk-send-result-title" className="text-2xl font-extrabold text-stone-900">
            Your Turn Complete!
          </h1>
          <p className="mt-1 text-xs font-medium text-stone-500">
            {pendingResultPayload.puzzleIds.length} puzzles ·{' '}
            {pendingResultPayload.difficulty === 'mix' ? 'Mixed' : pendingResultPayload.difficulty} ·{' '}
            {formatRankRange(pendingResultPayload.rankRange)} ·{' '}
            {formatTimeLimitLabel(pendingResultPayload.timeLimitSec)}
          </p>
          <p className="mt-1.5 text-sm text-stone-600">
            {pendingResultPayload.opponent.gaveUp ? (
              <>
                <strong className="text-red-700">You gave up</strong>{' '}
                <span>
                  ({getPlayerPoints(pendingResultPayload.opponent)} pts ·{' '}
                  {pendingResultPayload.opponent.solved}/{pendingResultPayload.opponent.total} solved in{' '}
                  <strong className="font-mono">{formatDuration(pendingResultPayload.opponent.timeMs)}</strong>)
                </span>
              </>
            ) : (
              <>
                You scored <strong>{getPlayerPoints(pendingResultPayload.opponent)} pts</strong> (
                <strong>{pendingResultPayload.opponent.solved}/{pendingResultPayload.opponent.total}</strong> solved) in{' '}
                <strong className="font-mono">{formatDuration(pendingResultPayload.opponent.timeMs)}</strong>
              </>
            )}
          </p>
          <p className="mt-2.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-left text-xs leading-relaxed text-stone-700">
            <strong className="text-stone-900">How to Win:</strong> {PK_RULES_SHORT}
          </p>
          <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-left text-xs leading-relaxed text-stone-700">
            <span className="font-bold text-stone-900">{pendingResultPayload.opponent.name}</span> finished the PK — click the{' '}
            <a href={resultUrl} className="font-bold text-amber-800 underline decoration-amber-500 underline-offset-2">
              Result Link
            </a>{' '}
            to reveal the winner!
          </div>
          {runningLocally && (
            <label className="mt-2.5 flex items-center justify-center gap-2 text-[11px] text-amber-900">
              <input
                type="checkbox"
                checked={useLiveShareUrl}
                onChange={(e) => setUseLiveShareUrl(e.target.checked)}
                className="h-4 w-4 rounded border-amber-400"
              />
              Use live link (friends in WeChat/WhatsApp can’t open localhost)
            </label>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <a href={buildWhatsAppUrl(resultMessage)} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-sm font-bold text-white hover:bg-emerald-700">
              <MessageCircle className="h-4 w-4" /> WhatsApp
            </a>
            <a href={buildEmailUrl(emailSubject, resultMessage)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 text-sm font-bold text-white hover:bg-sky-700">
              <Mail className="h-4 w-4" /> Email
            </a>
            <button type="button" onClick={() => onWeChatShare(resultShortText, resultUrl)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-green-700 px-3 text-sm font-bold text-white hover:bg-green-800">
              <Check className="h-4 w-4" /> WeChat
            </button>
            <button type="button" onClick={() => onCopyText(resultMessage, 'Result invite copied!')}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3 text-sm font-bold text-stone-800 hover:bg-stone-50">
              <Copy className="h-4 w-4" /> Copy Invite
            </button>
          </div>
          <p className="mt-2 text-[11px] text-stone-500">
            Send back to <strong>{creatorName}</strong> so they see the winner &amp; virtual prize!
          </p>
          <button type="button" onClick={() => { setPendingResultPayload(null); setPhase('hub'); }}
            className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-4 text-sm font-semibold text-stone-800 hover:bg-stone-100">
            <ArrowLeft className="h-4 w-4" />
            Back to PK Room (Trophies &amp; Results)
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'share' && createdPayload) {
    const creatorName = getCreatorDisplayName(createdPayload);
    const diffLabel = createdPayload.difficulty === 'mix' ? 'Mixed' : createdPayload.difficulty;
    const emailSubject = `${creatorName} invited you to PK tsumego!`;
    return (
      <section className="mx-auto w-full max-w-lg px-2 py-4" aria-labelledby="pk-share-title">
        <div className="animate-subtle-pop rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
            <Share2 className="h-7 w-7" />
          </div>
          <h1 id="pk-share-title" className="text-2xl font-extrabold text-stone-900">
            Challenge Created!
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {createdPayload.puzzleIds.length} puzzles · {diffLabel} · {formatRankRange(createdPayload.rankRange)} ·{' '}
            <strong>{formatTimeLimitLabel(createdPayload.timeLimitSec)}</strong>
          </p>
          {createdPayload.creator ? (
            <p className="mt-1.5 text-sm font-semibold text-stone-800">
              Your run:{' '}
              {createdPayload.creator.gaveUp ? (
                <>
                  <strong className="text-red-700">Gave up</strong>{' '}
                  <span className="font-normal text-stone-600">
                    ({getPlayerPoints(createdPayload.creator)} pts · {createdPayload.creator.solved}/
                    {createdPayload.creator.total} solved in{' '}
                    <strong className="font-mono">{formatDuration(createdPayload.creator.timeMs)}</strong>)
                  </span>
                </>
              ) : (
                <>
                  <strong>{getPlayerPoints(createdPayload.creator)} pts</strong>{' '}
                  <span className="font-normal text-stone-600">
                    ({createdPayload.creator.solved}/{createdPayload.creator.total} solved)
                  </span>{' '}
                  in <strong className="font-mono">{formatDuration(createdPayload.creator.timeMs)}</strong>
                </>
              )}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => handlePlayCreatedChallenge(createdPayload)}
              className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-6 text-base font-bold text-white hover:bg-stone-800"
            >
              <Play className="h-5 w-5" />
              Play My Turn Now
            </button>
          )}

          <p className="mt-3 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-left text-xs leading-relaxed text-stone-700">
            <strong className="text-stone-900">How to Win:</strong> {PK_RULES_SHORT}
          </p>

          {/* Clean preview message instead of dumping raw base64 URL */}
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-left text-xs leading-relaxed text-amber-950">
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-amber-800">
              Invite Preview
            </div>
            <strong>{creatorName}</strong> invited you to PK tsumego! Click the{' '}
            <a
              href={inviteUrl}
              className="font-bold text-amber-900 underline decoration-amber-600 underline-offset-2"
            >
              Challenge Link
            </a>{' '}
            to accept the challenge!
          </div>

          {runningLocally && (
            <label className="mt-2.5 flex items-center justify-center gap-2 text-[11px] text-amber-900">
              <input
                type="checkbox"
                checked={useLiveShareUrl}
                onChange={(e) => setUseLiveShareUrl(e.target.checked)}
                className="h-4 w-4 rounded border-amber-400"
              />
              Use live link (friends in WeChat/WhatsApp can’t open localhost)
            </label>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <a
              href={buildWhatsAppUrl(inviteMessage)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-sm font-bold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp
            </a>
            <a
              href={buildEmailUrl(emailSubject, inviteMessage)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 text-sm font-bold text-white hover:bg-sky-700"
            >
              <Mail className="h-4 w-4" />
              Email
            </a>
            <button
              type="button"
              onClick={() => onWeChatShare(inviteShortText, inviteUrl)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-green-700 px-3 text-sm font-bold text-white hover:bg-green-800"
            >
              <Check className="h-4 w-4" />
              WeChat
            </button>
            <button
              type="button"
              onClick={() => onCopyText(inviteMessage, 'Invite copied!')}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3 text-sm font-bold text-stone-800 hover:bg-stone-50"
            >
              <Copy className="h-4 w-4" />
              Copy Invite
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setCreatedPayload(null);
              setPhase('hub');
            }}
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-4 text-sm font-semibold text-stone-800 hover:bg-stone-100"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to PK Room (Trophies &amp; Results)
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'playing' && matchPuzzles[puzzleIdx]) {
    const current = matchPuzzles[puzzleIdx];
    const limitMs = (matchMeta?.timeLimitSec ?? DEFAULT_PK_TIME_SEC) * 1000;
    const remainingMs = Math.max(0, limitMs - elapsedMs);
    const lowTime = remainingMs <= 15000;
    const pkHud = (
      <div className="space-y-2">
        <div className="grid grid-cols-3 gap-2 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
          <div className="flex flex-col items-center">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Puzzle
            </span>
            <span className="mt-0.5 text-lg font-extrabold tabular-nums text-stone-900">
              {puzzleIdx + 1}/{matchPuzzles.length}
            </span>
          </div>
          <div className="flex flex-col items-center border-x border-stone-100">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Points
            </span>
            <span className="mt-0.5 text-lg font-extrabold tabular-nums text-emerald-700">
              {points}
              <span className="ml-1 text-[11px] font-semibold text-stone-500">({solvedCount})</span>
            </span>
            {streak >= 2 && (
              <span className="text-[10px] font-bold text-amber-700">{streak}🔥 streak</span>
            )}
          </div>
          <div className="flex flex-col items-center">
            <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              <Timer className="h-3.5 w-3.5" />
              Left
            </span>
            <span
              className={`mt-0.5 font-mono text-lg font-extrabold tabular-nums ${
                lowTime ? 'text-red-600' : 'text-stone-900'
              }`}
            >
              {formatDuration(remainingMs)}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              clearAdvance();
              setPhase('hub');
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-semibold text-stone-700 shadow-xs hover:bg-stone-50"
          >
            <ArrowLeft className="h-4 w-4" />
            PK Room
          </button>
          <button
            type="button"
            onClick={handleGiveUp}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-2.5 text-xs font-bold text-red-700 shadow-xs hover:bg-red-100"
          >
            <Flag className="h-4 w-4" />
            Give Up
          </button>
        </div>
      </div>
    );

    return (
      <div className="flex w-full flex-col gap-2">
        <div className="mx-auto w-full max-w-[min(100vw-16px,560px)] px-1 lg:hidden">
          {pkHud}
        </div>
        <PuzzleRunner
          key={`pk-${matchMeta?.id}-${puzzleIdx}-${current.id}`}
          puzzle={current}
          puzzleIndexLabel={`PK ${puzzleIdx + 1}/${matchPuzzles.length}`}
          soundEnabled={soundEnabled}
          showCoords={showCoords}
          onToggleSound={onToggleSound}
          onToggleCoords={onToggleCoords}
          onSolved={handlePuzzleSolved}
          onWrong={handlePuzzleWrong}
          onNext={handleSkip}
          nextLabel="Skip"
          showNextAlways
          hideShowSolution
          extraSideHeader={pkHud}
        />
      </div>
    );
  }

  // Default Hub view
  return (
    <section className="mx-auto w-full max-w-2xl space-y-4 px-1" aria-labelledby="pk-hub-title">
      <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 id="pk-hub-title" className="flex items-center gap-2 text-xl font-extrabold text-stone-900">
              <Swords className="h-5 w-5 text-amber-700" />
              Async PK Challenge
            </h1>
            <p className="mt-1 text-sm text-stone-600">
              Play the exact same puzzle set at different times. Share via WhatsApp, Email, or WeChat — winner earns a virtual prize popup!
            </p>
          </div>
          <div className="shrink-0 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-center">
            <div className="flex items-center justify-center gap-1 text-sm font-extrabold text-amber-900">
              <Trophy className="h-3.5 w-3.5" />
              {trophyStats.totalTrophies}
            </div>
            <div className="text-[10px] font-semibold text-amber-800">
              {trophyStats.totalTrophies === 1 ? 'Trophy' : 'Trophies'}
            </div>
            {(trophyStats.wins > 0 || trophyStats.losses > 0 || trophyStats.draws > 0) && (
              <div className="mt-0.5 text-[10px] tabular-nums text-stone-600">
                {trophyStats.wins}W·{trophyStats.losses}L·{trophyStats.draws}D
              </div>
            )}
          </div>
        </div>

        <label className="mt-4 block text-sm font-semibold text-stone-700">
          Your Nickname
          <input
            value={nickname}
            maxLength={24}
            placeholder="Anonymous Stone"
            onChange={(e) => setNickname(e.target.value)}
            className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-base"
            autoComplete="off"
          />
        </label>

        <div className="mt-3">
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">
            Difficulty
          </div>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="PK difficulty">
            {DIFF_OPTIONS.map(({ key, label }) => {
              const active = difficulty === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDifficulty(key)}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-xl border text-xs font-bold transition ${
                    active
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3">
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">
            Problem Count
          </div>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="PK problem count">
            {COUNT_OPTIONS.map((n) => {
              const active = count === n;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-xl border text-xs font-bold transition ${
                    active
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  {n} puzzles
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3">
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">
            Time Control
          </div>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="PK time control">
            {PK_TIME_PRESETS.map(({ sec, label, short }) => {
              const active = timeLimitSec === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => handleTimeLimitChange(sec)}
                  aria-pressed={active}
                  className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-1 transition ${
                    active
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  <span className="text-xs font-bold">{label}</span>
                  <span className={`text-[10px] font-semibold ${active ? 'text-stone-300' : 'text-stone-500'}`}>
                    {short}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <RankRangeSelector
          value={rankRange}
          onChange={handleRankRangeChange}
          availableCount={filteredPkPool.length}
          minRequired={count}
          label="Rank Range (AI est.)"
        />

        <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50/80 px-3 py-2 text-left text-xs leading-relaxed text-stone-700">
          <span className="font-bold text-stone-900">How to Win: </span>
          {PK_RULES_SHORT}
        </div>

        {errorMsg && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            {errorMsg}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void handleCreateLiveChallenge()}
            disabled={!canStartPk || liveBusy}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-6 text-base font-bold text-white shadow-xs hover:bg-amber-700 disabled:opacity-45"
          >
            <Timer className="h-5 w-5" />
            {liveBusy
              ? 'Creating Live Invite…'
              : `Create Live Invite (3-min link)`}
          </button>
          <p className="text-center text-[11px] text-stone-500">
            {liveModeEnabled
              ? 'Real-time Firestore sync enabled — auto-starts when your friend accepts.'
              : 'Offline fallback mode active (set VITE_FIREBASE_* env vars for cross-device live invites).'}
          </p>
          <button
            type="button"
            onClick={handleCreateChallenge}
            disabled={!canStartPk}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-6 text-sm font-bold text-white hover:bg-stone-800 disabled:opacity-45"
          >
            <Swords className="h-4 w-4" />
            Create Offline Async Link (no expiry)
          </button>
        </div>
      </div>

      {/* Recent PK Matches */}
      {pkStore.matches.length > 0 && (() => {
        const createdCount = pkStore.matches.filter((m) => m.role === 'creator').length;
        return (
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-stone-900">Your PK Matches (local only)</h2>
            {createdCount >= 2 && (
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      'Delete all PK matches you created? Invited matches and earned trophies are kept.'
                    )
                  ) {
                    onUpdateStore(clearCreatedPkMatches(pkStore));
                  }
                }}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-stone-500 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear mine
              </button>
            )}
          </div>
          <ul className="mt-3 space-y-2">
            {pkStore.matches.map((m) => {
              const prize = m.outcome === 'win' ? getPrizeById(m.prizeId) : null;
              const isResolved = Boolean(m.outcome && m.creator && m.opponent);
              const needsCreatorPlay = m.role === 'creator' && !m.creator;
              const creatorName = getCreatorDisplayName(m);
              const shareInvitePayload: PkChallengePayload = {
                v: 1,
                id: m.id,
                difficulty: m.difficulty,
                ...(m.rankRange ? { rankRange: m.rankRange } : {}),
                ...(m.timeLimitSec ? { timeLimitSec: m.timeLimitSec } : {}),
                puzzleIds: m.puzzleIds,
                creatorName,
                ...(m.creator ? { creator: m.creator } : {}),
              };
              const sendBackPayload: PkResultPayload | null =
                m.role === 'opponent' && m.opponent && !m.creator
                  ? {
                      v: 1,
                      id: m.id,
                      difficulty: m.difficulty,
                      ...(m.rankRange ? { rankRange: m.rankRange } : {}),
                      ...(m.timeLimitSec ? { timeLimitSec: m.timeLimitSec } : {}),
                      puzzleIds: m.puzzleIds,
                      creatorName,
                      opponent: m.opponent,
                    }
                  : null;
              return (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
                      {prize && <span aria-hidden="true">{prize.symbol}</span>}
                      <span className="truncate">
                        {isResolved
                          ? `${creatorName} vs ${m.opponent?.name}`
                          : needsCreatorPlay && m.opponent
                          ? `${m.opponent.name} finished — your turn!`
                          : needsCreatorPlay
                          ? `Invite ready (${m.puzzleIds.length} puzzles)`
                          : sendBackPayload
                          ? `Waiting for ${creatorName}`
                          : m.creator?.gaveUp
                          ? 'Waiting for friend (Gave up)'
                          : m.creator
                          ? `Waiting for friend (${getPlayerPoints(m.creator)} pts · ${m.creator.solved}/${m.creator.total})`
                          : 'Waiting for friend'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-stone-600">
                      {m.difficulty === 'mix' ? 'Mixed' : m.difficulty} · {formatRankRange(m.rankRange)} · {m.puzzleIds.length} puzzles · {formatTimeLimitLabel(m.timeLimitSec)}
                      {isResolved
                        ? m.outcome === 'win'
                          ? ` · Won (${prize?.name})`
                          : m.outcome === 'loss'
                          ? ' · Lost'
                          : ' · Draw'
                        : m.creator
                        ? m.creator.gaveUp
                          ? ` · Gave up (${getPlayerPoints(m.creator)} pts) · ${formatDuration(m.creator.timeMs)}`
                          : ` · ${getPlayerPoints(m.creator)} pts · ${formatDuration(m.creator.timeMs)}`
                        : m.opponent
                        ? m.opponent.gaveUp
                          ? ' · Opponent: Gave up'
                          : ` · Opponent: ${getPlayerPoints(m.opponent)} pts (${m.opponent.solved}/${m.opponent.total})`
                        : ' · Not played yet'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {needsCreatorPlay && (
                      <button
                        type="button"
                        onClick={() => handlePlayCreatedChallenge(shareInvitePayload)}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-stone-900 px-3 text-xs font-bold text-white hover:bg-stone-800"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Play
                      </button>
                    )}
                    {sendBackPayload ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingResultPayload(sendBackPayload);
                          setPhase('sendResult');
                        }}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-100"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        Send Result
                      </button>
                    ) : isResolved ? (
                      <button
                        type="button"
                        onClick={() => onOpenMatchResult(m)}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-stone-900 px-3 text-xs font-bold text-white hover:bg-stone-800"
                      >
                        View
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setCreatedPayload(shareInvitePayload);
                          setPhase('share');
                        }}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-100"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        Invite
                      </button>
                    )}
                    {m.role === 'creator' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              'Delete this PK match you created? Earned trophies are kept.'
                            )
                          ) {
                            onUpdateStore(deletePkMatch(pkStore, m.id));
                          }
                        }}
                        aria-label="Delete match"
                        title="Delete match"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        );
      })()}
    </section>
  );
};
