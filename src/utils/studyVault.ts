import { DEFAULT_PACK_ID, packStorageKey, readPackStorage, runtimePuzzleId, scopedPuzzleId } from './packScope';
import type { Difficulty, Puzzle } from './types';

export type SourceMode = 'rush' | 'practice' | 'daily';
export interface VaultItem {
  id: string;
  difficulty: Difficulty;
  sourceMode: SourceMode;
  wrongCount: number;
  lastWrongAt: string;
  mastered: boolean;
}

export const VAULT_KEY = 'fun_with_tsumego_study_vault_v1';
export const VAULT_CHANGED = 'study-vault-changed';

export function getVaultItems(packId = DEFAULT_PACK_ID): VaultItem[] {
  try {
    const { raw, legacy } = readPackStorage(VAULT_KEY, packId);
    const stored: unknown = JSON.parse(raw ?? '{}');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return [];
    return Object.entries(stored).flatMap(([id, value]) => {
      const p = value as VaultItem | null;
      return p && p.id === id && typeof id === 'string' &&
        ['easy', 'intermediate', 'hard'].includes(p.difficulty) &&
        ['rush', 'practice', 'daily'].includes(p.sourceMode) &&
        Number.isSafeInteger(p.wrongCount) && p.wrongCount > 0 &&
        typeof p.lastWrongAt === 'string' && Number.isFinite(Date.parse(p.lastWrongAt)) &&
        typeof p.mastered === 'boolean' ? [{ ...p, id: legacy ? scopedPuzzleId(packId, id) : id }] : [];
    }).sort((a, b) => Date.parse(b.lastWrongAt) - Date.parse(a.lastWrongAt));
  } catch {
    return [];
  }
}

function save(items: VaultItem[], packId = DEFAULT_PACK_ID): boolean {
  try {
    localStorage.setItem(packStorageKey(VAULT_KEY, packId), JSON.stringify(Object.fromEntries(items.map(p => [p.id, p]))));
    window.dispatchEvent(new Event(VAULT_CHANGED));
    return true;
  } catch {
    return false;
  }
}

export function recordMiss(puzzle: Pick<Puzzle, 'id' | 'difficulty' | 'packId'>, sourceMode: SourceMode): boolean {
  const packId = puzzle.packId ?? DEFAULT_PACK_ID;
  const id = runtimePuzzleId(puzzle.id, packId);
  const items = getVaultItems(packId);
  const previous = items.find(p => p.id === id);
  return save([...items.filter(p => p.id !== id), {
    id, difficulty: puzzle.difficulty, sourceMode,
    wrongCount: (previous?.wrongCount ?? 0) + 1,
    lastWrongAt: new Date().toISOString(), mastered: false,
  }], packId);
}

function setMastered(id: string, mastered: boolean, packId = DEFAULT_PACK_ID): boolean {
  const scoped = runtimePuzzleId(id, packId);
  return save(getVaultItems(packId).map(p => p.id === scoped ? { ...p, mastered } : p), packId);
}
export const markMastered = (id: string, packId = DEFAULT_PACK_ID): boolean => setMastered(id, true, packId);
export const unmarkMastered = (id: string, packId = DEFAULT_PACK_ID): boolean => setMastered(id, false, packId);
export const removeItem = (id: string, packId = DEFAULT_PACK_ID): boolean => save(getVaultItems(packId).filter(p => p.id !== runtimePuzzleId(id, packId)), packId);
export const clearVault = (packId = DEFAULT_PACK_ID): boolean => save([], packId);

export function subscribeVault(listener: () => void, packId = DEFAULT_PACK_ID): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === packStorageKey(VAULT_KEY, packId) || (packId === DEFAULT_PACK_ID && event.key === VAULT_KEY) || event.key === null) listener();
  };
  window.addEventListener(VAULT_CHANGED, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(VAULT_CHANGED, listener);
    window.removeEventListener('storage', onStorage);
  };
}
