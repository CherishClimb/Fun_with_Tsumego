import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { ensureFirebaseServices, isAdminUser } from './firebase';
import { scopedPuzzleId } from '../utils/packScope';
import type { Difficulty, PackCategory, Puzzle, PuzzleManifest, PuzzlePack } from '../utils/types';

export const CLOUD_PACKS_COLLECTION = 'packs';
export const MAX_CHUNK_BYTES = 350_000;
export const MAX_CHUNK_ITEMS = 60;

export interface PuzzleChunk {
  index: number;
  itemsJson: string;
  count: number;
}

export function inferPackCategory(pack: Pick<PuzzlePack, 'id' | 'title' | 'category'>): PackCategory {
  if (pack.category === 'endgame' || pack.category === 'life-and-death') return pack.category;
  const text = `${pack.id} ${pack.title}`.toLowerCase();
  if (/guanzipu|kanzufu|endgame|yose|官子/.test(text)) return 'endgame';
  return 'life-and-death';
}

interface CloudPackDoc {
  id: string;
  title: string;
  license: string;
  count: number;
  chunkCount: number;
  category?: PackCategory;
  unlistedMoves: 'wrong' | 'uncovered';
  attribution?: { source: string; repoUrl?: string; licenseUrl?: string };
  updatedAt: string;
  updatedBy: string;
}

function stripRuntimeFields(puzzle: Puzzle): Puzzle {
  const { packId: _packId, localId, ...rest } = puzzle;
  void _packId;
  return {
    ...rest,
    id: localId ?? puzzle.id,
  };
}

/**
 * Splits a puzzle array into Firestore-safe JSON chunks (< 350 KB and <= 60 puzzles each)
 * so even large 600+ puzzle collections stay far below Firestore's 1 MB document limit.
 */
export function splitPuzzlesIntoChunks(
  puzzles: Puzzle[],
  maxBytes = MAX_CHUNK_BYTES,
  maxItems = MAX_CHUNK_ITEMS
): PuzzleChunk[] {
  const clean = puzzles.map(stripRuntimeFields);
  const chunks: PuzzleChunk[] = [];
  let bucket: Puzzle[] = [];
  let bucketBytes = 2; // "[]"

  const flush = () => {
    if (bucket.length === 0) return;
    chunks.push({
      index: chunks.length,
      itemsJson: JSON.stringify(bucket),
      count: bucket.length,
    });
    bucket = [];
    bucketBytes = 2;
  };

  for (const item of clean) {
    const encoded = JSON.stringify(item);
    const addedBytes = encoded.length + (bucket.length > 0 ? 1 : 0);
    if (bucket.length > 0 && (bucket.length >= maxItems || bucketBytes + addedBytes > maxBytes)) {
      flush();
    }
    if (encoded.length + 2 > maxBytes && bucket.length === 0) {
      throw new Error(`Puzzle "${item.id}" exceeds the safe Firestore chunk size limit.`);
    }
    bucket.push(item);
    bucketBytes += addedBytes;
  }
  flush();
  return chunks;
}

export function reassemblePuzzleChunks(chunks: PuzzleChunk[], packId: string, unlistedMoves: 'wrong' | 'uncovered'): Puzzle[] {
  const ordered = [...chunks].sort((a, b) => a.index - b.index);
  const all: Puzzle[] = [];
  for (const chunk of ordered) {
    const parsed = JSON.parse(chunk.itemsJson) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error(`Corrupted chunk ${chunk.index} for pack "${packId}".`);
    }
    for (const raw of parsed as Puzzle[]) {
      const localId = raw.localId ?? raw.id;
      all.push({
        ...raw,
        id: scopedPuzzleId(packId, localId),
        localId,
        packId,
        unlistedMoves: unlistedMoves ?? raw.unlistedMoves ?? 'wrong',
      });
    }
  }
  return all;
}

function toPuzzlePack(data: CloudPackDoc): PuzzlePack {
  const category = inferPackCategory({ id: data.id, title: data.title, category: data.category });
  return {
    id: data.id,
    title: data.title,
    license: data.license,
    count: data.count,
    path: `/puzzles/${data.id}.json`,
    category,
    storage: 'cloud',
    chunkCount: data.chunkCount,
    unlistedMoves: data.unlistedMoves ?? 'wrong',
    ...(data.attribution ? { attribution: data.attribution } : {}),
  };
}

/**
 * Public read: lists all admin-published packs from Cloud Firestore.
 * Returns [] cleanly when Firebase env vars are missing or unreachable.
 */
export async function listCloudPacks(): Promise<PuzzlePack[]> {
  const services = ensureFirebaseServices();
  if (!services) return [];
  try {
    const snap = await getDocs(collection(services.db, CLOUD_PACKS_COLLECTION));
    const packs: PuzzlePack[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Partial<CloudPackDoc>;
      if (
        typeof data.title === 'string' &&
        typeof data.license === 'string' &&
        typeof data.count === 'number' &&
        typeof data.chunkCount === 'number'
      ) {
        packs.push(
          toPuzzlePack({
            id: docSnap.id,
            title: data.title,
            license: data.license,
            count: data.count,
            chunkCount: data.chunkCount,
            category: data.category,
            unlistedMoves: data.unlistedMoves === 'uncovered' ? 'uncovered' : 'wrong',
            ...(data.attribution ? { attribution: data.attribution } : {}),
            updatedAt: data.updatedAt ?? '',
            updatedBy: data.updatedBy ?? '',
          })
        );
      }
    });
    packs.sort((a, b) => a.title.localeCompare(b.title));
    return packs;
  } catch {
    return [];
  }
}

/**
 * Public read: loads chunked puzzles for a published cloud pack.
 */
export async function loadCloudPackData(pack: PuzzlePack): Promise<{
  manifest: PuzzleManifest;
  byDifficulty: Record<Difficulty, Puzzle[]>;
  all: Puzzle[];
}> {
  const services = ensureFirebaseServices();
  if (!services) {
    throw new Error('Firebase is not configured.');
  }
  const chunksRef = collection(services.db, CLOUD_PACKS_COLLECTION, pack.id, 'chunks');
  const q = query(chunksRef, orderBy('index', 'asc'));
  const snap = await getDocs(q);
  const chunks: PuzzleChunk[] = snap.docs.map((d) => {
    const data = d.data() as PuzzleChunk;
    return {
      index: data.index,
      itemsJson: data.itemsJson,
      count: data.count,
    };
  });
  if (chunks.length === 0) {
    throw new Error(`Cloud pack "${pack.title}" has no puzzle data yet.`);
  }
  const all = reassemblePuzzleChunks(chunks, pack.id, pack.unlistedMoves ?? 'wrong');
  const byDifficulty: Record<Difficulty, Puzzle[]> = {
    easy: all.filter((p) => p.difficulty === 'easy'),
    intermediate: all.filter((p) => p.difficulty === 'intermediate'),
    hard: all.filter((p) => p.difficulty === 'hard'),
  };
  const manifest: PuzzleManifest = {
    generatedAt: '',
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

/**
 * Admin-only write: uploads chunks first, then writes pack metadata atomically.
 * Enforced both here and server-side in `firestore.rules`.
 */
export async function publishCloudPack(
  pack: PuzzlePack,
  puzzles: Puzzle[],
  onProgress?: (done: number, total: number) => void
): Promise<{ pack: PuzzlePack; chunkCount: number }> {
  const services = ensureFirebaseServices();
  if (!services) throw new Error('Firebase is not configured.');
  const user = services.auth.currentUser;
  if (!isAdminUser(user) || !user?.email) {
    throw new Error('Admin Google Sign-In required to publish puzzle packs.');
  }

  const chunks = splitPuzzlesIntoChunks(puzzles);
  if (chunks.length === 0) {
    throw new Error('No puzzles to publish.');
  }

  // Write chunks first so readers never see a partially uploaded pack
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const chunkRef = doc(
      services.db,
      CLOUD_PACKS_COLLECTION,
      pack.id,
      'chunks',
      `c${String(chunk.index).padStart(4, '0')}`
    );
    await setDoc(chunkRef, {
      index: chunk.index,
      itemsJson: chunk.itemsJson,
      count: chunk.count,
    });
    onProgress?.(i + 1, chunks.length);
  }

  // Remove any leftover stale chunks from a larger previous version of this pack
  const existingChunks = await getDocs(
    collection(services.db, CLOUD_PACKS_COLLECTION, pack.id, 'chunks')
  );
  for (const docSnap of existingChunks.docs) {
    const idx = (docSnap.data() as { index?: number }).index;
    if (typeof idx === 'number' && idx >= chunks.length) {
      await deleteDoc(docSnap.ref);
    }
  }

  const metaDoc: CloudPackDoc = {
    id: pack.id,
    title: pack.title,
    license: pack.license,
    count: puzzles.length,
    chunkCount: chunks.length,
    category: inferPackCategory(pack),
    unlistedMoves: pack.unlistedMoves ?? 'wrong',
    ...(pack.attribution ? { attribution: pack.attribution } : {}),
    updatedAt: new Date().toISOString(),
    updatedBy: user.email,
  };
  await setDoc(doc(services.db, CLOUD_PACKS_COLLECTION, pack.id), metaDoc);

  return { pack: toPuzzlePack(metaDoc), chunkCount: chunks.length };
}

/**
 * Admin-only delete: deletes all chunk docs and the pack metadata doc.
 */
export async function deleteCloudPack(packId: string): Promise<void> {
  const services = ensureFirebaseServices();
  if (!services) throw new Error('Firebase is not configured.');
  if (!isAdminUser(services.auth.currentUser)) {
    throw new Error('Admin Google Sign-In required to delete cloud packs.');
  }
  const existingChunks = await getDocs(
    collection(services.db, CLOUD_PACKS_COLLECTION, packId, 'chunks')
  );
  for (const docSnap of existingChunks.docs) {
    await deleteDoc(docSnap.ref);
  }
  await deleteDoc(doc(services.db, CLOUD_PACKS_COLLECTION, packId));
}
