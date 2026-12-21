import type { Difficulty, Puzzle } from './types';
import {
  filterPuzzlesByRankRange,
  formatRankRange,
  isValidRankRange,
  normalizeRankRange,
  type RankRange,
} from './rankScale';

export type PkDifficulty = 'mix' | Difficulty;

export interface PkPlayerResult {
  name: string;
  solved: number;
  total: number;
  timeMs: number;
  finishedAt: string;
}

export interface PkChallengePayload {
  v: 1;
  id: string;
  difficulty: PkDifficulty;
  rankRange?: RankRange;
  puzzleIds: string[];
  creatorName?: string;
  creator?: PkPlayerResult;
}

export interface PkResultPayload {
  v: 1;
  id: string;
  difficulty: PkDifficulty;
  rankRange?: RankRange;
  puzzleIds: string[];
  creatorName?: string;
  creator?: PkPlayerResult;
  opponent: PkPlayerResult;
}

export type PkOutcome = 'win' | 'loss' | 'draw';

export interface PkPrize {
  id: string;
  name: string;
  subtitle: string;
  accent: string;
  symbol: string;
}

export interface PkMatchRecord {
  id: string;
  role: 'creator' | 'opponent';
  difficulty: PkDifficulty;
  rankRange?: RankRange;
  puzzleIds: string[];
  creatorName?: string;
  creator?: PkPlayerResult;
  opponent?: PkPlayerResult;
  outcome?: PkOutcome; // Perspective of the local user
  prizeId?: string;
  updatedAt: string;
}

export interface PkStore {
  matches: PkMatchRecord[];
  pendingPopupIds: string[];
  prizesEarned: string[];
}

export const PK_STORAGE_KEY = 'fun_with_tsumego_pk_v1';
const MAX_MATCHES = 30;

export const PK_PRIZES: PkPrize[] = [
  {
    id: 'golden-shell-stone',
    name: 'Golden Shell Stone',
    subtitle: 'Sharp reading under pressure',
    accent: 'from-amber-200 via-yellow-300 to-amber-500',
    symbol: '🥇',
  },
  {
    id: 'jade-goban-seal',
    name: 'Jade Goban Seal',
    subtitle: 'Mastery of life and death',
    accent: 'from-emerald-200 via-teal-300 to-emerald-500',
    symbol: '🏅',
  },
  {
    id: 'kaya-crown',
    name: 'Kaya Wood Crown',
    subtitle: 'Calm mind, decisive tesuji',
    accent: 'from-orange-200 via-amber-300 to-orange-500',
    symbol: '👑',
  },
  {
    id: 'obsidian-fan',
    name: 'Master’s Folding Fan',
    subtitle: 'Victory claimed with style',
    accent: 'from-stone-200 via-amber-100 to-stone-400',
    symbol: '🏆',
  },
  {
    id: 'star-point-medal',
    name: 'Tengen Star Medal',
    subtitle: 'Commanding center reading',
    accent: 'from-sky-200 via-indigo-200 to-violet-400',
    symbol: '⭐',
  },
];

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function pickVirtualPrize(matchId: string): PkPrize {
  return PK_PRIZES[hashString(matchId) % PK_PRIZES.length];
}

export function getPrizeById(prizeId?: string): PkPrize {
  return PK_PRIZES.find((p) => p.id === prizeId) ?? PK_PRIZES[0];
}

export function createChallengeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 12);
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// UTF-8 safe Base64URL encoding (supports Chinese / emoji nicknames cleanly)
export function encodeBase64Url(obj: unknown): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeBase64Url(encoded: string): unknown {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json);
}

function isValidName(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 24;
}

export function getCreatorDisplayName(p: { creator?: PkPlayerResult; creatorName?: string }): string {
  return p.creator?.name ?? p.creatorName ?? 'Challenger';
}

function isValidPlayerResult(v: unknown): v is PkPlayerResult {
  if (!v || typeof v !== 'object') return false;
  const p = v as PkPlayerResult;
  return (
    isValidName(p.name) &&
    Number.isSafeInteger(p.solved) &&
    p.solved >= 0 &&
    Number.isSafeInteger(p.total) &&
    p.total > 0 &&
    p.total <= 20 &&
    p.solved <= p.total &&
    Number.isFinite(p.timeMs) &&
    p.timeMs >= 0 &&
    typeof p.finishedAt === 'string' &&
    Number.isFinite(Date.parse(p.finishedAt))
  );
}

function isValidDifficulty(v: unknown): v is PkDifficulty {
  return v === 'mix' || v === 'easy' || v === 'intermediate' || v === 'hard';
}

function isValidPuzzleIds(v: unknown): v is string[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 20 &&
    v.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 120)
  );
}

export function parseChallengeHash(hash: string):
  | { kind: 'invite'; payload: PkChallengePayload }
  | { kind: 'result'; payload: PkResultPayload }
  | null {
  try {
    const clean = hash.startsWith('#') ? hash.slice(1) : hash;
    if (clean.startsWith('pk=')) {
      const data = decodeBase64Url(clean.slice(3)) as Partial<PkChallengePayload>;
      const hasCreator =
        (data?.creator !== undefined && isValidPlayerResult(data.creator)) ||
        (data?.creator === undefined && isValidName(data?.creatorName));
      if (
        data &&
        data.v === 1 &&
        typeof data.id === 'string' &&
        data.id.length > 0 &&
        data.id.length <= 40 &&
        isValidDifficulty(data.difficulty) &&
        (data.rankRange === undefined || isValidRankRange(data.rankRange)) &&
        isValidPuzzleIds(data.puzzleIds) &&
        hasCreator
      ) {
        return { kind: 'invite', payload: data as PkChallengePayload };
      }
      return null;
    }
    if (clean.startsWith('pkr=')) {
      const data = decodeBase64Url(clean.slice(4)) as Partial<PkResultPayload>;
      const hasCreator =
        (data?.creator !== undefined && isValidPlayerResult(data.creator)) ||
        (data?.creator === undefined && isValidName(data?.creatorName));
      if (
        data &&
        data.v === 1 &&
        typeof data.id === 'string' &&
        data.id.length > 0 &&
        data.id.length <= 40 &&
        isValidDifficulty(data.difficulty) &&
        (data.rankRange === undefined || isValidRankRange(data.rankRange)) &&
        isValidPuzzleIds(data.puzzleIds) &&
        hasCreator &&
        isValidPlayerResult(data.opponent)
      ) {
        return { kind: 'result', payload: data as PkResultPayload };
      }
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildInviteUrl(payload: PkChallengePayload, baseUrl?: string): string {
  const base =
    baseUrl ??
    (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '');
  return `${base}#pk=${encodeBase64Url(payload)}`;
}

export function buildResultUrl(payload: PkResultPayload, baseUrl?: string): string {
  const base =
    baseUrl ??
    (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '');
  return `${base}#pkr=${encodeBase64Url(payload)}`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function judgePkMatch(creator: PkPlayerResult, opponent: PkPlayerResult): {
  creatorOutcome: PkOutcome;
  opponentOutcome: PkOutcome;
} {
  if (creator.solved > opponent.solved) {
    return { creatorOutcome: 'win', opponentOutcome: 'loss' };
  }
  if (opponent.solved > creator.solved) {
    return { creatorOutcome: 'loss', opponentOutcome: 'win' };
  }
  if (creator.timeMs < opponent.timeMs) {
    return { creatorOutcome: 'win', opponentOutcome: 'loss' };
  }
  if (opponent.timeMs < creator.timeMs) {
    return { creatorOutcome: 'loss', opponentOutcome: 'win' };
  }
  return { creatorOutcome: 'draw', opponentOutcome: 'draw' };
}

export function selectPkPuzzleIds(
  allPuzzles: Puzzle[],
  byDifficulty: Record<Difficulty, Puzzle[]>,
  difficulty: PkDifficulty,
  count: number,
  rankRange?: RankRange
): string[] {
  const basePool = difficulty === 'mix' ? allPuzzles : byDifficulty[difficulty];
  const pool = (
    rankRange ? filterPuzzlesByRankRange(basePool, normalizeRankRange(rankRange.minRank, rankRange.maxRank)) : basePool
  ).slice();
  if (pool.length === 0) return [];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length)).map((p) => p.id);
}

export function resolvePuzzlesByIds(allPuzzles: Puzzle[], ids: string[]): Puzzle[] {
  const map = new Map(allPuzzles.map((p) => [p.id, p]));
  return ids.flatMap((id) => {
    const found = map.get(id);
    return found ? [found] : [];
  });
}

export function buildInviteMessage(payload: PkChallengePayload, url: string): string {
  const diffLabel = payload.difficulty === 'mix' ? 'Mixed' : payload.difficulty;
  const rangeLabel = payload.rankRange ? `, ${formatRankRange(payload.rankRange)}` : '';
  const name = getCreatorDisplayName(payload);
  if (payload.creator) {
    return (
      `⚫⚪ Fun_with_Tsumego PK Challenge!\n` +
      `${name} solved ${payload.creator.solved}/${payload.creator.total} ` +
      `(${diffLabel}${rangeLabel}, ${formatDuration(payload.creator.timeMs)}).\n` +
      `Play the exact same problems to beat their score:\n${url}`
    );
  }
  return (
    `⚫⚪ Fun_with_Tsumego PK Challenge!\n` +
    `${name} invited you to a ${payload.puzzleIds.length}-puzzle Go PK (${diffLabel}${rangeLabel}).\n` +
    `Play the exact same problems and send your result back:\n${url}`
  );
}

export function buildResultMessage(
  payload: PkResultPayload,
  url: string
): string {
  const creatorName = getCreatorDisplayName(payload);
  if (!payload.creator) {
    return (
      `⚫⚪ Fun_with_Tsumego PK Result!\n` +
      `${payload.opponent.name} finished the ${payload.opponent.total}-puzzle PK: ` +
      `${payload.opponent.solved}/${payload.opponent.total} (${formatDuration(payload.opponent.timeMs)}).\n` +
      `Open to finish your turn & see the winner:\n${url}`
    );
  }
  const { opponentOutcome } = judgePkMatch(payload.creator, payload.opponent);
  const headline =
    opponentOutcome === 'win'
      ? `${payload.opponent.name} won the PK!`
      : opponentOutcome === 'loss'
      ? `${creatorName} won the PK!`
      : `It's a Draw!`;
  return (
    `⚫⚪ Fun_with_Tsumego PK Result: ${headline}\n` +
    `${creatorName}: ${payload.creator.solved}/${payload.creator.total} (${formatDuration(payload.creator.timeMs)})\n` +
    `${payload.opponent.name}: ${payload.opponent.solved}/${payload.opponent.total} (${formatDuration(payload.opponent.timeMs)})\n` +
    `Open to see the prize & rematch:\n${url}`
  );
}

export function buildWhatsAppUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildEmailUrl(subject: string, body: string): string {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function loadPkStore(): PkStore {
  try {
    const raw = JSON.parse(localStorage.getItem(PK_STORAGE_KEY) ?? '{}') as Partial<PkStore>;
    const matches = Array.isArray(raw.matches)
      ? raw.matches.filter(
          (m): m is PkMatchRecord =>
            Boolean(m) &&
            typeof m.id === 'string' &&
            (m.role === 'creator' || m.role === 'opponent') &&
            isValidDifficulty(m.difficulty) &&
            (m.rankRange === undefined || isValidRankRange(m.rankRange)) &&
            isValidPuzzleIds(m.puzzleIds) &&
            ((m.creator !== undefined && isValidPlayerResult(m.creator)) || isValidName(m.creatorName))
        )
      : [];
    const pendingPopupIds = Array.isArray(raw.pendingPopupIds)
      ? raw.pendingPopupIds.filter((id): id is string => typeof id === 'string')
      : [];
    const prizesEarned = Array.isArray(raw.prizesEarned)
      ? raw.prizesEarned.filter((id): id is string => typeof id === 'string')
      : [];
    return { matches, pendingPopupIds, prizesEarned };
  } catch {
    return { matches: [], pendingPopupIds: [], prizesEarned: [] };
  }
}

export function savePkStore(store: PkStore): boolean {
  try {
    localStorage.setItem(PK_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function recordCreatedChallenge(store: PkStore, payload: PkChallengePayload): PkStore {
  const entry: PkMatchRecord = {
    id: payload.id,
    role: 'creator',
    difficulty: payload.difficulty,
    ...(payload.rankRange ? { rankRange: payload.rankRange } : {}),
    puzzleIds: payload.puzzleIds,
    creatorName: getCreatorDisplayName(payload),
    ...(payload.creator ? { creator: payload.creator } : {}),
    updatedAt: payload.creator?.finishedAt ?? new Date().toISOString(),
  };
  const next: PkStore = {
    ...store,
    matches: [entry, ...store.matches.filter((m) => m.id !== payload.id)].slice(0, MAX_MATCHES),
  };
  savePkStore(next);
  return next;
}

export function recordCreatorFinished(
  store: PkStore,
  payload: PkChallengePayload
): { store: PkStore; record: PkMatchRecord; resolved: boolean } {
  const existing = store.matches.find((m) => m.id === payload.id);
  const creator = payload.creator!;
  if (existing?.opponent) {
    const { creatorOutcome } = judgePkMatch(creator, existing.opponent);
    const prizeId = creatorOutcome === 'win' ? pickVirtualPrize(payload.id).id : undefined;
    const record: PkMatchRecord = {
      id: payload.id,
      role: 'creator',
      difficulty: payload.difficulty,
      ...(payload.rankRange ? { rankRange: payload.rankRange } : {}),
      puzzleIds: payload.puzzleIds,
      creatorName: creator.name,
      creator,
      opponent: existing.opponent,
      outcome: creatorOutcome,
      prizeId,
      updatedAt: new Date().toISOString(),
    };
    const nextPending = !store.pendingPopupIds.includes(payload.id)
      ? [payload.id, ...store.pendingPopupIds]
      : store.pendingPopupIds;
    const nextPrizes =
      prizeId && !store.prizesEarned.includes(payload.id)
        ? [payload.id, ...store.prizesEarned]
        : store.prizesEarned;
    const next: PkStore = {
      matches: [record, ...store.matches.filter((m) => m.id !== payload.id)].slice(0, MAX_MATCHES),
      pendingPopupIds: nextPending,
      prizesEarned: nextPrizes,
    };
    savePkStore(next);
    return { store: next, record, resolved: true };
  }
  const record: PkMatchRecord = {
    id: payload.id,
    role: 'creator',
    difficulty: payload.difficulty,
    ...(payload.rankRange ? { rankRange: payload.rankRange } : {}),
    puzzleIds: payload.puzzleIds,
    creatorName: creator.name,
    creator,
    updatedAt: creator.finishedAt,
  };
  const next: PkStore = {
    ...store,
    matches: [record, ...store.matches.filter((m) => m.id !== payload.id)].slice(0, MAX_MATCHES),
  };
  savePkStore(next);
  return { store: next, record, resolved: false };
}

export function recordResolvedMatch(
  store: PkStore,
  payload: PkResultPayload,
  role: 'creator' | 'opponent',
  queuePopup = true
): { store: PkStore; record: PkMatchRecord } {
  const existing = store.matches.find((m) => m.id === payload.id);
  const creatorResult = payload.creator ?? (role === 'creator' ? existing?.creator : undefined);
  const creatorName = creatorResult?.name ?? getCreatorDisplayName(payload);

  if (!creatorResult) {
    // One player finished before the other: store pending result without declaring a winner yet.
    const record: PkMatchRecord = {
      id: payload.id,
      role,
      difficulty: payload.difficulty,
      ...(payload.rankRange ? { rankRange: payload.rankRange } : {}),
      puzzleIds: payload.puzzleIds,
      creatorName,
      opponent: payload.opponent,
      updatedAt: new Date().toISOString(),
    };
    const next: PkStore = {
      ...store,
      matches: [record, ...store.matches.filter((m) => m.id !== payload.id)].slice(0, MAX_MATCHES),
    };
    savePkStore(next);
    return { store: next, record };
  }

  const { creatorOutcome, opponentOutcome } = judgePkMatch(creatorResult, payload.opponent);
  const outcome = role === 'creator' ? creatorOutcome : opponentOutcome;
  const prizeId = outcome === 'win' ? pickVirtualPrize(payload.id).id : undefined;
  const record: PkMatchRecord = {
    id: payload.id,
    role,
    difficulty: payload.difficulty,
    ...(payload.rankRange ? { rankRange: payload.rankRange } : {}),
    puzzleIds: payload.puzzleIds,
    creatorName,
    creator: creatorResult,
    opponent: payload.opponent,
    outcome,
    prizeId,
    updatedAt: new Date().toISOString(),
  };
  const nextPending =
    queuePopup && !store.pendingPopupIds.includes(payload.id)
      ? [payload.id, ...store.pendingPopupIds]
      : store.pendingPopupIds;
  const nextPrizes =
    prizeId && !store.prizesEarned.includes(payload.id)
      ? [payload.id, ...store.prizesEarned]
      : store.prizesEarned;
  const next: PkStore = {
    matches: [record, ...store.matches.filter((m) => m.id !== payload.id)].slice(0, MAX_MATCHES),
    pendingPopupIds: nextPending,
    prizesEarned: nextPrizes,
  };
  savePkStore(next);
  return { store: next, record };
}

export function dismissPendingPopup(store: PkStore, matchId: string): PkStore {
  const next: PkStore = {
    ...store,
    pendingPopupIds: store.pendingPopupIds.filter((id) => id !== matchId),
  };
  savePkStore(next);
  return next;
}
