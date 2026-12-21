import type { Difficulty, Puzzle, PuzzleManifest, PuzzlePack } from './types';
import { scopedPuzzleId } from './packScope';

const DB_NAME = 'fun_with_tsumego_custom_packs_v1';
const DB_VERSION = 1;
const STORE_PACKS = 'packs';
const FALLBACK_KEY = 'fun_with_tsumego_custom_packs_fallback_v1';

interface StoredCustomPack {
  pack: PuzzlePack;
  puzzles: Puzzle[]; // pack-local IDs (unscoped)
  savedAt: string;
}

const memoryFallback = new Map<string, StoredCustomPack>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && typeof indexedDB.open === 'function';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PACKS)) {
        db.createObjectStore(STORE_PACKS, { keyPath: 'pack.id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open local pack database.'));
  });
}

function readFallbackAll(): StoredCustomPack[] {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) return parsed as StoredCustomPack[];
    }
  } catch {
    // Fall back to in-memory map
  }
  return Array.from(memoryFallback.values());
}

function writeFallbackAll(items: StoredCustomPack[]): void {
  memoryFallback.clear();
  for (const item of items) memoryFallback.set(item.pack.id, item);
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(items));
  } catch {
    // Memory fallback remains populated
  }
}

export function slugifyPackId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'custom-pack';
}

export async function listCustomPacks(): Promise<PuzzlePack[]> {
  if (!hasIndexedDb()) {
    return readFallbackAll().map((item) => item.pack);
  }
  try {
    const db = await openDb();
    return await new Promise<PuzzlePack[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PACKS, 'readonly');
      const req = tx.objectStore(STORE_PACKS).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredCustomPack[]) ?? [];
        resolve(rows.map((r) => ({ ...r.pack, storage: 'local' })));
      };
      req.onerror = () => reject(req.error ?? new Error('Could not read custom packs.'));
    });
  } catch {
    return readFallbackAll().map((item) => item.pack);
  }
}

export async function saveCustomPack(pack: PuzzlePack, puzzles: Puzzle[]): Promise<PuzzlePack> {
  const localPack: PuzzlePack = {
    ...pack,
    count: puzzles.length,
    path: `/puzzles/${pack.id}.json`,
    storage: 'local',
  };
  const unscopedPuzzles: Puzzle[] = puzzles.map((p) => {
    const { packId: _packId, localId, ...rest } = p;
    void _packId;
    return {
      ...rest,
      id: localId ?? p.id,
    };
  });
  const record: StoredCustomPack = {
    pack: localPack,
    puzzles: unscopedPuzzles,
    savedAt: new Date().toISOString(),
  };

  if (!hasIndexedDb()) {
    const all = readFallbackAll().filter((i) => i.pack.id !== localPack.id);
    writeFallbackAll([record, ...all]);
    return localPack;
  }

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PACKS, 'readwrite');
      tx.objectStore(STORE_PACKS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not save custom pack locally.'));
    });
  } catch {
    const all = readFallbackAll().filter((i) => i.pack.id !== localPack.id);
    writeFallbackAll([record, ...all]);
  }
  return localPack;
}

export async function loadCustomPackData(pack: PuzzlePack): Promise<{
  manifest: PuzzleManifest;
  byDifficulty: Record<Difficulty, Puzzle[]>;
  all: Puzzle[];
}> {
  let stored: StoredCustomPack | undefined;
  if (hasIndexedDb()) {
    try {
      const db = await openDb();
      stored = await new Promise<StoredCustomPack | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_PACKS, 'readonly');
        const req = tx.objectStore(STORE_PACKS).get(pack.id);
        req.onsuccess = () => resolve(req.result as StoredCustomPack | undefined);
        req.onerror = () => reject(req.error ?? new Error('Could not load custom pack.'));
      });
    } catch {
      stored = undefined;
    }
  }
  if (!stored) {
    stored = readFallbackAll().find((i) => i.pack.id === pack.id);
  }
  if (!stored) {
    throw new Error(`Local pack "${pack.title}" was not found on this device.`);
  }

  const all: Puzzle[] = stored.puzzles.map((p) => ({
    ...p,
    id: scopedPuzzleId(pack.id, p.id),
    localId: p.id,
    packId: pack.id,
    unlistedMoves: pack.unlistedMoves ?? p.unlistedMoves ?? 'wrong',
  }));

  const byDifficulty: Record<Difficulty, Puzzle[]> = {
    easy: all.filter((p) => p.difficulty === 'easy'),
    intermediate: all.filter((p) => p.difficulty === 'intermediate'),
    hard: all.filter((p) => p.difficulty === 'hard'),
  };

  const manifest: PuzzleManifest = {
    generatedAt: stored.savedAt,
    attribution: {
      source: pack.attribution?.source ?? pack.title,
      repoUrl: pack.attribution?.repoUrl ?? '',
      license: pack.license,
      licenseUrl: pack.attribution?.licenseUrl ?? '',
    },
    totalPuzzles: all.length,
    totalSkipped: 0,
    difficulties: {
      easy: { count: byDifficulty.easy.length, skipped: 0, file: pack.path },
      intermediate: { count: byDifficulty.intermediate.length, skipped: 0, file: pack.path },
      hard: { count: byDifficulty.hard.length, skipped: 0, file: pack.path },
    },
  };

  return { manifest, byDifficulty, all };
}

export async function deleteCustomPack(packId: string): Promise<void> {
  if (hasIndexedDb()) {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_PACKS, 'readwrite');
        tx.objectStore(STORE_PACKS).delete(packId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Could not delete custom pack.'));
      });
    } catch {
      // Fall through to cleanup fallback storage too
    }
  }
  const remaining = readFallbackAll().filter((i) => i.pack.id !== packId);
  writeFallbackAll(remaining);
}

export function buildManifestSnippet(pack: PuzzlePack, count: number): string {
  const entry: Record<string, unknown> = {
    id: pack.id,
    title: pack.title,
    license: pack.license,
    count,
    path: `/puzzles/${pack.id}.json`,
    unlistedMoves: pack.unlistedMoves ?? 'wrong',
    ...(pack.attribution?.source ? { attribution: pack.attribution } : {}),
  };
  return JSON.stringify(entry, null, 2);
}

export function stripRuntimeFieldsForExport(puzzles: Puzzle[]): Record<string, unknown>[] {
  return puzzles.map((p) => {
    const { packId: _packId, localId, ...rest } = p;
    void _packId;
    return {
      ...rest,
      id: localId ?? p.id,
    };
  });
}
