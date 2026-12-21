import type { Difficulty, Puzzle } from './types';
import {
  filterPuzzlesByRankRange,
  formatRankRange,
  isValidRankRange,
  normalizeRankRange,
  type RankRange,
} from './rankScale';

export type PkDifficulty = 'mix' | Difficulty;

export const PK_TIME_PRESETS = [
  { sec: 60, label: 'Lightning', short: '1 min' },
  { sec: 180, label: 'Fast', short: '3 min' },
  { sec: 300, label: 'Thinker', short: '5 min' },
] as const;

export type PkTimeLimitSec = (typeof PK_TIME_PRESETS)[number]['sec'];
export const DEFAULT_PK_TIME_SEC: PkTimeLimitSec = 180;
export const PK_TIME_STORAGE_KEY = 'fun_with_tsumego_pk_time_v1';

export const PK_RULES_SHORT =
  'Easy 1 pt · Med 3 pts · Hard 5 pts · +1 every 5-solve streak. Highest points wins; faster time breaks ties. Giving up forfeits.';

export function formatTimeLimitLabel(sec?: number): string {
  const s = sec ?? DEFAULT_PK_TIME_SEC;
  const preset = PK_TIME_PRESETS.find((p) => p.sec === s);
  return preset ? `${preset.label} (${preset.short})` : `${Math.round(s / 60)} min`;
}

export function isValidTimeLimit(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 30 && v <= 1800;
}

export function loadSavedPkTimeLimit(): PkTimeLimitSec {
  try {
    const raw = Number.parseInt(localStorage.getItem(PK_TIME_STORAGE_KEY) ?? '', 10);
    if (PK_TIME_PRESETS.some((p) => p.sec === raw)) return raw as PkTimeLimitSec;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_PK_TIME_SEC;
}

export function savePkTimeLimit(sec: PkTimeLimitSec): void {
  try {
    localStorage.setItem(PK_TIME_STORAGE_KEY, String(sec));
  } catch {
    // Ignore storage errors
  }
}

export function getPlayerPoints(r: PkPlayerResult): number {
  return typeof r.points === 'number' && Number.isFinite(r.points) ? r.points : r.solved;
}

export interface PkPlayerResult {
  name: string;
  solved: number;
  total: number;
  points?: number;
  gaveUp?: boolean;
  timeMs: number;
  finishedAt: string;
}

export interface PkChallengePayload {
  v: 1;
  id: string;
  difficulty: PkDifficulty;
  rankRange?: RankRange;
  timeLimitSec?: number;
  puzzleIds: string[];
  creatorName?: string;
  creator?: PkPlayerResult;
}

export interface PkResultPayload {
  v: 1;
  id: string;
  difficulty: PkDifficulty;
  rankRange?: RankRange;
  timeLimitSec?: number;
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
  timeLimitSec?: number;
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
    (p.points === undefined || (Number.isSafeInteger(p.points) && p.points >= 0 && p.points <= 200)) &&
    (p.gaveUp === undefined || typeof p.gaveUp === 'boolean') &&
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

const DIFF_TO_CODE: Record<PkDifficulty, string> = {
  mix: 'm',
  easy: 'e',
  intermediate: 'i',
  hard: 'h',
};

const CODE_TO_DIFF: Record<string, PkDifficulty> = {
  m: 'mix',
  e: 'easy',
  i: 'intermediate',
  h: 'hard',
};

export const PRODUCTION_SHARE_URL = 'https://tsumegochallenge.curigrove.com/';

export function isLocalShareHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h.endsWith('.local');
}

function getDefaultShareBaseUrl(useLiveUrl = false): string {
  if (useLiveUrl) return PRODUCTION_SHARE_URL;
  if (typeof window !== 'undefined') return `${window.location.origin}${window.location.pathname}`;
  return PRODUCTION_SHARE_URL;
}

// Compact GoGameGuru IDs so WeChat / WhatsApp / SMS links stay short and un-truncated.
function compactPuzzleId(id: string): string {
  const m = id.match(/^(?:easy|intermediate|hard)-ggg-(easy|intermediate|hard)-(\d+)$/);
  if (!m) return id;
  const prefix = m[1] === 'easy' ? 'e' : m[1] === 'intermediate' ? 'i' : 'h';
  return `${prefix}${m[2]}`;
}

function expandPuzzleId(token: string): string {
  const m = token.match(/^([eih])(\d+)$/);
  if (!m) return token;
  const diff = m[1] === 'e' ? 'easy' : m[1] === 'i' ? 'intermediate' : 'hard';
  return `${diff}-ggg-${diff}-${m[2]}`;
}

function stripTrailingPunctuation(raw: string): string {
  return raw.replace(/[,.;:!?。，；：！？)）】》」"']+$/g, '');
}

function packPlayerResult(r?: PkPlayerResult): [string, number, number, number, number, number, number] | 0 {
  if (!r) return 0;
  return [
    r.name,
    r.solved,
    r.total,
    Math.max(0, Math.round(r.timeMs)),
    Math.floor(Date.parse(r.finishedAt) / 1000),
    getPlayerPoints(r),
    r.gaveUp ? 1 : 0,
  ];
}

function unpackPlayerResult(arr: unknown): PkPlayerResult | undefined {
  if (!Array.isArray(arr) || (arr.length !== 5 && arr.length !== 7)) return undefined;
  const [name, solved, total, timeMs, finishedSec, points, gaveUp] = arr;
  if (typeof finishedSec !== 'number' || !Number.isFinite(finishedSec)) return undefined;
  const result: PkPlayerResult = {
    name: String(name),
    solved: Number(solved),
    total: Number(total),
    timeMs: Number(timeMs),
    finishedAt: new Date(finishedSec * 1000).toISOString(),
    ...(arr.length === 7 ? { points: Number(points), ...(gaveUp ? { gaveUp: true } : {}) } : {}),
  };
  return isValidPlayerResult(result) ? result : undefined;
}

function decodeCompactV2(
  kind: 'invite' | 'result',
  rawToken: string
): { kind: 'invite'; payload: PkChallengePayload } | { kind: 'result'; payload: PkResultPayload } | null {
  try {
    const cleaned = stripTrailingPunctuation(rawToken);
    const data = decodeBase64Url(cleaned);
    if (!Array.isArray(data)) return null;
    const [id, diffCode, rangeArr, idsArr, creatorName, creatorPacked, slot6, slot7] = data;
    const difficulty = typeof diffCode === 'string' ? CODE_TO_DIFF[diffCode] : undefined;
    if (typeof id !== 'string' || !id || id.length > 40 || !difficulty) return null;
    if (!Array.isArray(idsArr) || idsArr.length === 0 || idsArr.length > 20) return null;
    const puzzleIds = idsArr.map((t) => expandPuzzleId(String(t)));
    if (!isValidPuzzleIds(puzzleIds)) return null;
    let rankRange: RankRange | undefined;
    if (Array.isArray(rangeArr) && rangeArr.length === 2) {
      const candidate = { minRank: rangeArr[0], maxRank: rangeArr[1] };
      if (!isValidRankRange(candidate)) return null;
      rankRange = candidate;
    }
    const creator = creatorPacked ? unpackPlayerResult(creatorPacked) : undefined;
    if (creatorPacked && !creator) return null;
    const resolvedName = typeof creatorName === 'string' && isValidName(creatorName) ? creatorName : creator?.name;
    if (!creator && !resolvedName) return null;

    if (kind === 'invite') {
      const timeLimitSec = isValidTimeLimit(slot6) ? slot6 : undefined;
      return {
        kind: 'invite',
        payload: {
          v: 1,
          id,
          difficulty,
          ...(rankRange ? { rankRange } : {}),
          ...(timeLimitSec ? { timeLimitSec } : {}),
          puzzleIds,
          ...(resolvedName ? { creatorName: resolvedName } : {}),
          ...(creator ? { creator } : {}),
        },
      };
    }

    const opponent = unpackPlayerResult(slot6);
    if (!opponent) return null;
    const timeLimitSec = isValidTimeLimit(slot7) ? slot7 : undefined;
    return {
      kind: 'result',
      payload: {
        v: 1,
        id,
        difficulty,
        ...(rankRange ? { rankRange } : {}),
        ...(timeLimitSec ? { timeLimitSec } : {}),
        puzzleIds,
        ...(resolvedName ? { creatorName: resolvedName } : {}),
        ...(creator ? { creator } : {}),
        opponent,
      },
    };
  } catch {
    return null;
  }
}

export function parseChallengeFromLocation(
  search: string,
  hash: string
): { kind: 'invite'; payload: PkChallengePayload } | { kind: 'result'; payload: PkResultPayload } | null {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const p = params.get('p');
    if (p) return decodeCompactV2('invite', p);
    const pr = params.get('pr');
    if (pr) return decodeCompactV2('result', pr);
    const pk = params.get('pk');
    if (pk) return parseChallengeHash(`#pk=${stripTrailingPunctuation(pk)}`);
    const pkr = params.get('pkr');
    if (pkr) return parseChallengeHash(`#pkr=${stripTrailingPunctuation(pkr)}`);
  } catch {
    // Fall through to hash parser
  }
  return parseChallengeHash(hash);
}

export function parseChallengeHash(hash: string):
  | { kind: 'invite'; payload: PkChallengePayload }
  | { kind: 'result'; payload: PkResultPayload }
  | null {
  try {
    const clean = stripTrailingPunctuation(hash.startsWith('#') ? hash.slice(1) : hash);
    if (clean.startsWith('p=')) return decodeCompactV2('invite', clean.slice(2));
    if (clean.startsWith('pr=')) return decodeCompactV2('result', clean.slice(3));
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
  const base = (baseUrl ?? getDefaultShareBaseUrl()).split('?')[0].split('#')[0];
  const compact = [
    payload.id,
    DIFF_TO_CODE[payload.difficulty],
    payload.rankRange ? [payload.rankRange.minRank, payload.rankRange.maxRank] : 0,
    payload.puzzleIds.map(compactPuzzleId),
    getCreatorDisplayName(payload),
    packPlayerResult(payload.creator),
    payload.timeLimitSec ?? DEFAULT_PK_TIME_SEC,
  ];
  // Use ?p= query parameter instead of #hash so WeChat's in-app browser preserves the payload.
  return `${base}?p=${encodeBase64Url(compact)}`;
}

export function buildResultUrl(payload: PkResultPayload, baseUrl?: string): string {
  const base = (baseUrl ?? getDefaultShareBaseUrl()).split('?')[0].split('#')[0];
  const compact = [
    payload.id,
    DIFF_TO_CODE[payload.difficulty],
    payload.rankRange ? [payload.rankRange.minRank, payload.rankRange.maxRank] : 0,
    payload.puzzleIds.map(compactPuzzleId),
    getCreatorDisplayName(payload),
    packPlayerResult(payload.creator),
    packPlayerResult(payload.opponent),
    payload.timeLimitSec ?? DEFAULT_PK_TIME_SEC,
  ];
  return `${base}?pr=${encodeBase64Url(compact)}`;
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
  // Forfeit check: giving up concedes the match immediately
  if (creator.gaveUp && !opponent.gaveUp) {
    return { creatorOutcome: 'loss', opponentOutcome: 'win' };
  }
  if (opponent.gaveUp && !creator.gaveUp) {
    return { creatorOutcome: 'win', opponentOutcome: 'loss' };
  }
  if (creator.gaveUp && opponent.gaveUp) {
    return { creatorOutcome: 'draw', opponentOutcome: 'draw' };
  }
  // Primary: higher points (Easy 1 / Med 3 / Hard 5 + streak bonus)
  const cp = getPlayerPoints(creator);
  const op = getPlayerPoints(opponent);
  if (cp > op) {
    return { creatorOutcome: 'win', opponentOutcome: 'loss' };
  }
  if (op > cp) {
    return { creatorOutcome: 'loss', opponentOutcome: 'win' };
  }
  // Tie-break: faster total time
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

export function buildInviteShortText(payload: PkChallengePayload): string {
  const diffLabel = payload.difficulty === 'mix' ? 'Mixed' : payload.difficulty;
  const rangeLabel = payload.rankRange ? `, ${formatRankRange(payload.rankRange)}` : '';
  const timeLabel = formatTimeLimitLabel(payload.timeLimitSec);
  const name = getCreatorDisplayName(payload);
  if (payload.creator) {
    const pts = getPlayerPoints(payload.creator);
    return `${name} invited you to PK tsumego (${pts} pts, ${payload.creator.solved}/${payload.creator.total}, ${diffLabel}${rangeLabel}, ${timeLabel})! Click the link to accept the challenge:`;
  }
  return `${name} invited you to PK tsumego (${payload.puzzleIds.length} puzzles, ${diffLabel}${rangeLabel}, ${timeLabel})! Click the link to accept the challenge:`;
}

export function buildInviteMessage(payload: PkChallengePayload, url: string): string {
  return `${buildInviteShortText(payload)}\n${url}`;
}

export function buildResultShortText(payload: PkResultPayload): string {
  const creatorName = getCreatorDisplayName(payload);
  if (!payload.creator) {
    const oppPts = getPlayerPoints(payload.opponent);
    const note = payload.opponent.gaveUp
      ? 'gave up'
      : `${oppPts} pts, ${payload.opponent.solved}/${payload.opponent.total}`;
    return `${payload.opponent.name} finished your tsumego PK (${note})! Click the link to play your turn & reveal the winner:`;
  }
  const { opponentOutcome } = judgePkMatch(payload.creator, payload.opponent);
  const cPts = getPlayerPoints(payload.creator);
  const oPts = getPlayerPoints(payload.opponent);
  const headline =
    opponentOutcome === 'win'
      ? `${payload.opponent.name} won the tsumego PK!`
      : opponentOutcome === 'loss'
      ? `${creatorName} won the tsumego PK!`
      : `Draw in the tsumego PK!`;
  return `${headline} (${creatorName} ${payload.creator.gaveUp ? 'gave up' : `${cPts} pts`} vs ${payload.opponent.name} ${payload.opponent.gaveUp ? 'gave up' : `${oPts} pts`}). Click the link to see your prize & rematch:`;
}

export function buildResultMessage(payload: PkResultPayload, url: string): string {
  return `${buildResultShortText(payload)}\n${url}`;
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
            (m.timeLimitSec === undefined || isValidTimeLimit(m.timeLimitSec)) &&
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
    ...(payload.timeLimitSec ? { timeLimitSec: payload.timeLimitSec } : {}),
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
      ...(payload.timeLimitSec ? { timeLimitSec: payload.timeLimitSec } : {}),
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
    ...(payload.timeLimitSec ? { timeLimitSec: payload.timeLimitSec } : {}),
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
      ...(payload.timeLimitSec ? { timeLimitSec: payload.timeLimitSec } : {}),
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
    ...(payload.timeLimitSec ? { timeLimitSec: payload.timeLimitSec } : {}),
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

export interface PkTrophyStats {
  totalTrophies: number;
  wins: number;
  losses: number;
  draws: number;
  uniquePrizes: number;
}

export function getTrophyStats(store: PkStore): PkTrophyStats {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  const prizeSet = new Set<string>();
  for (const m of store.matches) {
    if (m.outcome === 'win') {
      wins += 1;
      if (m.prizeId) prizeSet.add(m.prizeId);
    } else if (m.outcome === 'loss') {
      losses += 1;
    } else if (m.outcome === 'draw') {
      draws += 1;
    }
  }
  return {
    totalTrophies: store.prizesEarned.length,
    wins,
    losses,
    draws,
    uniquePrizes: prizeSet.size,
  };
}

export function dismissPendingPopup(store: PkStore, matchId: string): PkStore {
  const next: PkStore = {
    ...store,
    pendingPopupIds: store.pendingPopupIds.filter((id) => id !== matchId),
  };
  savePkStore(next);
  return next;
}

export function deletePkMatch(store: PkStore, matchId: string): PkStore {
  const target = store.matches.find((m) => m.id === matchId);
  if (!target || target.role !== 'creator') {
    return store;
  }
  const next: PkStore = {
    ...store,
    matches: store.matches.filter((m) => m.id !== matchId),
    pendingPopupIds: store.pendingPopupIds.filter((id) => id !== matchId),
  };
  savePkStore(next);
  return next;
}

export function clearCreatedPkMatches(store: PkStore): PkStore {
  const removedIds = new Set(
    store.matches.filter((m) => m.role === 'creator').map((m) => m.id)
  );
  if (removedIds.size === 0) return store;
  const next: PkStore = {
    ...store,
    matches: store.matches.filter((m) => m.role !== 'creator'),
    pendingPopupIds: store.pendingPopupIds.filter((id) => !removedIds.has(id)),
  };
  savePkStore(next);
  return next;
}
