import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ensureFirebaseServices, ensurePlayerId, getLocalPlayerId, isFirebaseConfigured } from './firebase';
import type { Puzzle } from '../utils/types';
import { formatRankRange, normalizeRankRange, type RankRange } from '../utils/rankScale';

export const PK_INVITE_TTL_MS = 3 * 60 * 1000; // Exactly 3 minutes
const LOCAL_CHALLENGES_KEY = 'fun_with_tsumego_live_challenges_v1';
const LOCAL_LEADERBOARD_KEY = 'fun_with_tsumego_cloud_leaderboard_mock_v1';
const BROADCAST_CHANNEL = 'fun_with_tsumego_pk_live_v1';

export type LiveChallengeStatus = 'waiting' | 'accepted' | 'completed' | 'expired';

export interface LiveChallengeResult {
  playerId: string;
  name: string;
  score: number;
  correctCount: number;
  timeUsedSec: number;
  finishedAt: string;
  gaveUp?: boolean;
}

export interface LiveChallengeDoc {
  id: string;
  creatorId: string;
  creatorName: string;
  packId: string;
  difficulty: 'mix' | 'easy' | 'intermediate' | 'hard';
  rankRange: string;
  rankBounds?: RankRange;
  puzzleCount: number;
  timeLimitSec: number;
  seed: number;
  createdAt: number;
  expiresAt: number;
  status: LiveChallengeStatus;
  opponentId?: string;
  opponentName?: string;
  results: LiveChallengeResult[];
  backend?: 'firestore' | 'local';
}

export interface LeaderboardEntry {
  id: string;
  playerId: string;
  name: string;
  packId: string;
  score: number;
  correctCount: number;
  totalCount: number;
  timeUsedSec: number;
  finishedAt: string;
  source: 'firestore' | 'local';
}

export interface CreateLiveChallengeInput {
  creatorName: string;
  packId: string;
  difficulty?: 'mix' | 'easy' | 'intermediate' | 'hard';
  rankRange: RankRange | string;
  puzzleCount: number;
  timeLimitSec: number;
  seed?: number;
}

/** Deterministic PRNG (Mulberry32) so both players share the exact same puzzle set from `seed`. */
export function selectSeededPuzzles(pool: Puzzle[], count: number, seed: number): Puzzle[] {
  if (pool.length === 0 || count <= 0) return [];
  const items = pool.slice().sort((a, b) => a.id.localeCompare(b.id));
  let s = seed >>> 0;
  const nextRand = () => {
    s += 0x6d2b79f5;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items.slice(0, Math.min(count, items.length));
}

export function generateChallengeId(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    return 'pk' + Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12);
  }
  return 'pk' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function generateSeed(): number {
  return Math.floor(Math.random() * 2147483647) + 1;
}

export function isChallengeExpired(challenge: Pick<LiveChallengeDoc, 'status' | 'expiresAt'>, now = Date.now()): boolean {
  if (challenge.status === 'expired') return true;
  if (challenge.status !== 'waiting') return false;
  return now > challenge.expiresAt;
}

export function getInviteRemainingMs(expiresAt: number, now = Date.now()): number {
  return Math.max(0, expiresAt - now);
}

export function formatExpiryCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function buildLiveChallengeInviteUrl(challengeId: string, baseUrl?: string): string {
  const fallback =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://tsumegochallenge.curigrove.com/';
  const base = (baseUrl ?? fallback).split('?')[0].split('#')[0];
  return `${base}?pk=${encodeURIComponent(challengeId)}`;
}

export function parseLiveChallengeIdFromLocation(search: string): string | null {
  try {
    const clean = search.startsWith('?') ? search.slice(1) : search;
    if (!clean) return null;
    const params = new URLSearchParams(clean);
    const id = params.get('pk')?.trim().replace(/[.,;:!?)\]>'"\s]+$/, '');
    if (!id || id.length < 6 || id.length > 40 || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
    return id;
  } catch {
    return null;
  }
}

export function isLiveFirestoreEnabled(): boolean {
  return isFirebaseConfigured();
}

export function getCurrentPlayerIdSync(): string {
  const services = ensureFirebaseServices();
  return services?.auth.currentUser?.uid ?? getLocalPlayerId();
}

// ---------- Local mock storage fallback (works cleanly without Firebase env vars) ----------

function readLocalChallenges(): Record<string, LiveChallengeDoc> {
  try {
    const raw = localStorage.getItem(LOCAL_CHALLENGES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, LiveChallengeDoc>) : {};
  } catch {
    return {};
  }
}

function writeLocalChallenge(docData: LiveChallengeDoc): void {
  try {
    const all = readLocalChallenges();
    all[docData.id] = docData;
    localStorage.setItem(LOCAL_CHALLENGES_KEY, JSON.stringify(all));
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL);
      ch.postMessage({ type: 'challenge', id: docData.id, data: docData });
      ch.close();
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readLocalLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_LEADERBOARD_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as LeaderboardEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalLeaderboard(entries: LeaderboardEntry[]): void {
  try {
    localStorage.setItem(LOCAL_LEADERBOARD_KEY, JSON.stringify(entries.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeDocStatus(data: LiveChallengeDoc, now = Date.now()): LiveChallengeDoc {
  if (data.status === 'waiting' && now > data.expiresAt) {
    return { ...data, status: 'expired' };
  }
  return data;
}

// ---------- Public Challenge API ----------

export async function createLiveChallenge(input: CreateLiveChallengeInput): Promise<LiveChallengeDoc> {
  const { playerId, isCloud } = await ensurePlayerId();
  const id = generateChallengeId();
  const createdAt = Date.now();
  const expiresAt = createdAt + PK_INVITE_TTL_MS;
  const seed = input.seed ?? generateSeed();
  const rankLabel =
    typeof input.rankRange === 'string'
      ? input.rankRange
      : formatRankRange(normalizeRankRange(input.rankRange.minRank, input.rankRange.maxRank));
  const rankBounds = typeof input.rankRange === 'string' ? undefined : input.rankRange;

  const challenge: LiveChallengeDoc = {
    id,
    creatorId: playerId,
    creatorName: input.creatorName.trim().slice(0, 24) || 'Anonymous Stone',
    packId: input.packId,
    difficulty: input.difficulty ?? 'mix',
    rankRange: rankLabel,
    ...(rankBounds ? { rankBounds } : {}),
    puzzleCount: input.puzzleCount,
    timeLimitSec: input.timeLimitSec,
    seed,
    createdAt,
    expiresAt,
    status: 'waiting',
    results: [],
    backend: isCloud ? 'firestore' : 'local',
  };

  if (isCloud) {
    const services = ensureFirebaseServices();
    if (services) {
      const ref = doc(services.db, 'challenges', id);
      const { backend: _backend, ...firestorePayload } = challenge;
      void _backend;
      await setDoc(ref, firestorePayload);
      return challenge;
    }
  }

  writeLocalChallenge({ ...challenge, backend: 'local' });
  return { ...challenge, backend: 'local' };
}

export async function getLiveChallenge(challengeId: string): Promise<LiveChallengeDoc | null> {
  const services = ensureFirebaseServices();
  if (services) {
    await ensurePlayerId();
    const ref = doc(services.db, 'challenges', challengeId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = { ...(snap.data() as LiveChallengeDoc), id: snap.id, backend: 'firestore' as const };
      return normalizeDocStatus(data);
    }
  }
  const local = readLocalChallenges()[challengeId];
  return local ? normalizeDocStatus({ ...local, backend: 'local' }) : null;
}

export function subscribeChallenge(
  challengeId: string,
  onChange: (docData: LiveChallengeDoc | null) => void,
  onError?: (err: Error) => void
): () => void {
  const services = ensureFirebaseServices();
  if (services) {
    const ref = doc(services.db, 'challenges', challengeId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          const local = readLocalChallenges()[challengeId];
          onChange(local ? normalizeDocStatus({ ...local, backend: 'local' }) : null);
          return;
        }
        const data = { ...(snap.data() as LiveChallengeDoc), id: snap.id, backend: 'firestore' as const };
        onChange(normalizeDocStatus(data));
      },
      (err) => {
        onError?.(err);
      }
    );
    return unsub;
  }

  // Local mock real-time sync (supports same-browser multi-tab testing)
  const emit = () => {
    const found = readLocalChallenges()[challengeId];
    onChange(found ? normalizeDocStatus({ ...found, backend: 'local' }) : null);
  };
  emit();

  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    bc = new BroadcastChannel(BROADCAST_CHANNEL);
    bc.onmessage = (ev) => {
      if (ev.data?.id === challengeId) {
        onChange(ev.data.data ? normalizeDocStatus({ ...ev.data.data, backend: 'local' }) : null);
      }
    };
  }
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === LOCAL_CHALLENGES_KEY) emit();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    bc?.close();
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export async function expireLiveChallenge(challengeId: string): Promise<void> {
  const services = ensureFirebaseServices();
  if (services) {
    const ref = doc(services.db, 'challenges', challengeId);
    try {
      await updateDoc(ref, { status: 'expired' });
      return;
    } catch {
      // Ignore if already accepted/expired or offline
    }
  }
  const all = readLocalChallenges();
  if (all[challengeId] && all[challengeId].status === 'waiting') {
    writeLocalChallenge({ ...all[challengeId], status: 'expired' });
  }
}

export async function acceptLiveChallenge(
  challengeId: string,
  opponentName: string
): Promise<{ ok: boolean; reason?: 'not_found' | 'expired' | 'already_taken'; challenge?: LiveChallengeDoc }> {
  const { playerId, isCloud } = await ensurePlayerId();
  const cleanName = opponentName.trim().slice(0, 24) || 'Anonymous Stone';
  const now = Date.now();

  if (isCloud) {
    const services = ensureFirebaseServices();
    if (services) {
      const ref = doc(services.db, 'challenges', challengeId);
      return await runTransaction(services.db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return { ok: false, reason: 'not_found' as const };
        const data = { ...(snap.data() as LiveChallengeDoc), id: snap.id };
        if (data.status === 'expired' || (data.status === 'waiting' && now > data.expiresAt)) {
          if (data.status === 'waiting') tx.update(ref, { status: 'expired' });
          return { ok: false, reason: 'expired' as const, challenge: { ...data, status: 'expired' } };
        }
        if (data.status !== 'waiting' && data.opponentId !== playerId) {
          return { ok: false, reason: 'already_taken' as const, challenge: data };
        }
        const updated: LiveChallengeDoc = {
          ...data,
          status: 'accepted',
          opponentId: playerId,
          opponentName: cleanName,
          backend: 'firestore',
        };
        tx.update(ref, {
          status: 'accepted',
          opponentId: playerId,
          opponentName: cleanName,
        });
        return { ok: true, challenge: updated };
      });
    }
  }

  const local = readLocalChallenges()[challengeId];
  if (!local) return { ok: false, reason: 'not_found' };
  if (local.status === 'expired' || (local.status === 'waiting' && now > local.expiresAt)) {
    const expired = { ...local, status: 'expired' as const };
    writeLocalChallenge(expired);
    return { ok: false, reason: 'expired', challenge: expired };
  }
  if (local.status !== 'waiting' && local.opponentId !== playerId) {
    return { ok: false, reason: 'already_taken', challenge: local };
  }
  const updated: LiveChallengeDoc = {
    ...local,
    status: 'accepted',
    opponentId: playerId,
    opponentName: cleanName,
    backend: 'local',
  };
  writeLocalChallenge(updated);
  return { ok: true, challenge: updated };
}

export async function submitChallengeResult(
  challengeId: string,
  result: Omit<LiveChallengeResult, 'playerId' | 'finishedAt'> & { playerId?: string; finishedAt?: string }
): Promise<LiveChallengeDoc | null> {
  const { playerId: resolvedUid, isCloud } = await ensurePlayerId();
  const entry: LiveChallengeResult = {
    playerId: result.playerId ?? resolvedUid,
    name: result.name.trim().slice(0, 24) || 'Anonymous Stone',
    score: result.score,
    correctCount: result.correctCount,
    timeUsedSec: Math.max(0, Math.round(result.timeUsedSec * 10) / 10),
    finishedAt: result.finishedAt ?? new Date().toISOString(),
    ...(result.gaveUp ? { gaveUp: true } : {}),
  };

  if (isCloud) {
    const services = ensureFirebaseServices();
    if (services) {
      const ref = doc(services.db, 'challenges', challengeId);
      const updated = await runTransaction(services.db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return null;
        const data = { ...(snap.data() as LiveChallengeDoc), id: snap.id };
        const merged = [...data.results.filter((r) => r.playerId !== entry.playerId), entry].slice(0, 2);
        const nextStatus: LiveChallengeStatus = merged.length >= 2 ? 'completed' : data.status === 'waiting' ? 'accepted' : data.status;
        tx.update(ref, { results: merged, status: nextStatus });
        return { ...data, results: merged, status: nextStatus, backend: 'firestore' as const };
      });
      if (updated) return updated;
    }
  }

  const local = readLocalChallenges()[challengeId];
  if (!local) return null;
  const merged = [...local.results.filter((r) => r.playerId !== entry.playerId), entry].slice(0, 2);
  const nextStatus: LiveChallengeStatus =
    merged.length >= 2 ? 'completed' : local.status === 'waiting' ? 'accepted' : local.status;
  const updated: LiveChallengeDoc = { ...local, results: merged, status: nextStatus, backend: 'local' };
  writeLocalChallenge(updated);
  return updated;
}

// ---------- Leaderboard API ----------

export function sortLeaderboardEntries(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort(
    (a, b) =>
      b.score - a.score ||
      b.correctCount - a.correctCount ||
      a.timeUsedSec - b.timeUsedSec ||
      Date.parse(a.finishedAt) - Date.parse(b.finishedAt)
  );
}

export async function saveLeaderboardEntry(
  entry: Omit<LeaderboardEntry, 'id' | 'playerId' | 'source' | 'finishedAt'>
): Promise<LeaderboardEntry> {
  const { playerId, isCloud } = await ensurePlayerId();
  const id = `lb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const record: LeaderboardEntry = {
    id,
    playerId,
    name: entry.name.trim().slice(0, 24) || 'Anonymous Stone',
    packId: entry.packId,
    score: entry.score,
    correctCount: entry.correctCount,
    totalCount: entry.totalCount,
    timeUsedSec: Math.max(0, Math.round(entry.timeUsedSec * 10) / 10),
    finishedAt: new Date().toISOString(),
    source: isCloud ? 'firestore' : 'local',
  };

  if (isCloud) {
    const services = ensureFirebaseServices();
    if (services) {
      const { source: _source, ...payload } = record;
      void _source;
      await setDoc(doc(services.db, 'leaderboard', id), payload);
      return record;
    }
  }

  const next = sortLeaderboardEntries([record, ...readLocalLeaderboard()]);
  writeLocalLeaderboard(next);
  return record;
}

export interface ChallengeKingEntry {
  playerId: string;
  name: string;
  wins: number;
  losses: number;
  draws: number;
  played: number;
  totalScore: number;
  totalSolved: number;
  lastFinishedAt: string;
}

function judgeLiveResults(a: LiveChallengeResult, b: LiveChallengeResult): 1 | -1 | 0 {
  if (a.gaveUp && !b.gaveUp) return -1;
  if (b.gaveUp && !a.gaveUp) return 1;
  if (a.gaveUp && b.gaveUp) return 0;
  if (a.score !== b.score) return a.score > b.score ? 1 : -1;
  if (a.timeUsedSec !== b.timeUsedSec) return a.timeUsedSec < b.timeUsedSec ? 1 : -1;
  return 0;
}

/**
 * Aggregates completed 2-player PK challenges into the "Challenge Kings" wins ranking.
 * Works directly on `challenges` documents (zero extra Firestore rules or indexes needed).
 */
export function aggregateChallengeKings(challenges: LiveChallengeDoc[]): ChallengeKingEntry[] {
  const byPlayer = new Map<string, ChallengeKingEntry>();

  const touch = (r: LiveChallengeResult): ChallengeKingEntry => {
    const key = r.playerId || `name:${r.name.trim().toLowerCase()}`;
    const existing = byPlayer.get(key);
    if (existing) {
      if (Date.parse(r.finishedAt) >= Date.parse(existing.lastFinishedAt)) {
        existing.name = r.name;
        existing.lastFinishedAt = r.finishedAt;
      }
      return existing;
    }
    const created: ChallengeKingEntry = {
      playerId: key,
      name: r.name,
      wins: 0,
      losses: 0,
      draws: 0,
      played: 0,
      totalScore: 0,
      totalSolved: 0,
      lastFinishedAt: r.finishedAt,
    };
    byPlayer.set(key, created);
    return created;
  };

  for (const ch of challenges) {
    if (ch.status !== 'completed' || !Array.isArray(ch.results) || ch.results.length < 2) continue;
    const [a, b] = ch.results;
    const entryA = touch(a);
    const entryB = touch(b);
    entryA.played += 1;
    entryB.played += 1;
    entryA.totalScore += a.score;
    entryB.totalScore += b.score;
    entryA.totalSolved += a.correctCount;
    entryB.totalSolved += b.correctCount;
    const cmp = judgeLiveResults(a, b);
    if (cmp === 1) {
      entryA.wins += 1;
      entryB.losses += 1;
    } else if (cmp === -1) {
      entryB.wins += 1;
      entryA.losses += 1;
    } else {
      entryA.draws += 1;
      entryB.draws += 1;
    }
  }

  return Array.from(byPlayer.values()).sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    const rateA = a.played > 0 ? a.wins / a.played : 0;
    const rateB = b.played > 0 ? b.wins / b.played : 0;
    if (rateB !== rateA) return rateB - rateA;
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (a.losses !== b.losses) return a.losses - b.losses;
    return Date.parse(b.lastFinishedAt) - Date.parse(a.lastFinishedAt);
  });
}

export async function fetchChallengeKings(packId: string, maxItems = 25): Promise<{
  entries: ChallengeKingEntry[];
  source: 'firestore' | 'local';
}> {
  const services = ensureFirebaseServices();
  if (services) {
    try {
      await ensurePlayerId();
      const q = query(
        collection(services.db, 'challenges'),
        where('packId', '==', packId),
        limit(200)
      );
      const snap = await getDocs(q);
      const docs: LiveChallengeDoc[] = snap.docs.map((d) => ({
        ...(d.data() as LiveChallengeDoc),
        id: d.id,
      }));
      return {
        entries: aggregateChallengeKings(docs).slice(0, maxItems),
        source: 'firestore',
      };
    } catch {
      // Gracefully fall back to local challenges
    }
  }
  const locals = Object.values(readLocalChallenges()).filter((c) => c.packId === packId);
  return {
    entries: aggregateChallengeKings(locals).slice(0, maxItems),
    source: 'local',
  };
}

export async function fetchLeaderboard(packId: string, maxItems = 25): Promise<{
  entries: LeaderboardEntry[];
  source: 'firestore' | 'local';
}> {
  const services = ensureFirebaseServices();
  if (services) {
    try {
      await ensurePlayerId();
      const q = query(
        collection(services.db, 'leaderboard'),
        where('packId', '==', packId),
        limit(100)
      );
      const snap = await getDocs(q);
      const rows: LeaderboardEntry[] = snap.docs.map((d) => ({
        ...(d.data() as Omit<LeaderboardEntry, 'id' | 'source'>),
        id: d.id,
        source: 'firestore',
      }));
      return { entries: sortLeaderboardEntries(rows).slice(0, maxItems), source: 'firestore' };
    } catch {
      // Gracefully fall back to local entries if Firestore query/index unavailable
    }
  }
  const local = readLocalLeaderboard().filter((e) => e.packId === packId);
  return { entries: sortLeaderboardEntries(local).slice(0, maxItems), source: 'local' };
}
