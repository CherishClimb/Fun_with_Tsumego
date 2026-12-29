import type { Difficulty, Puzzle, PuzzleManifest, PuzzlePack, PuzzlePackIndex } from './types';
import { DEFAULT_PACK_ID, scopedPuzzleId } from './packScope';

const DIFFICULTIES: Difficulty[] = ['easy', 'intermediate', 'hard'];
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

export function puzzleAssetPath(value: unknown): string {
  if (!text(value) || !/^\/puzzles\/[A-Za-z0-9_./-]+\.json$/.test(value) ||
      value.split('/').slice(2).some(p => !p || p === '.' || p === '..')) {
    throw new Error('Pack paths must be local /puzzles/...json assets without traversal.');
  }
  return value;
}
export function parsePackIndex(value: unknown): PuzzlePackIndex {
  if (!object(value) || value.schemaCheckOnly || value.dryRun) throw new Error('Invalid or schema-only puzzle index.');
  if (!('packs' in value)) {
    if (!object(value.difficulties) || !count(value.totalPuzzles)) throw new Error('Invalid legacy manifest.');
    const attribution = object(value.attribution) ? value.attribution : {};
    return { schemaVersion: 2, defaultPackId: DEFAULT_PACK_ID, packs: [{
      id: DEFAULT_PACK_ID, title: 'GoGameGuru', license: String(attribution.license || 'CC BY-NC-SA 4.0'),
      count: value.totalPuzzles, path: '/puzzles/manifest.json',
    }] };
  }
  if (value.schemaVersion !== 2 || !Array.isArray(value.packs) || !value.packs.length) throw new Error('Expected a schemaVersion 2 pack index.');
  const ids = new Set<string>();
  const packs = value.packs.map((p): PuzzlePack => {
    if (!object(p) || !text(p.id) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.id) || ids.has(p.id) ||
        !text(p.title) || !text(p.license) || !count(p.count)) throw new Error('Invalid or duplicate pack metadata.');
    puzzleAssetPath(p.path);
    if (p.unlistedMoves !== undefined && !['wrong', 'uncovered'].includes(p.unlistedMoves as string)) throw new Error(`Invalid unlistedMoves for ${p.id}.`);
    if (p.category !== undefined && !['life-and-death', 'endgame'].includes(p.category as string)) throw new Error(`Invalid category for ${p.id}.`);
    if (p.languages !== undefined && (!Array.isArray(p.languages) || !p.languages.every(text))) throw new Error(`Invalid languages for ${p.id}.`);
    if (p.difficultyRange !== undefined && !(text(p.difficultyRange) ||
        (Array.isArray(p.difficultyRange) && p.difficultyRange.length === 2 && p.difficultyRange.every(text)))) throw new Error(`Invalid difficultyRange for ${p.id}.`);
    if (p.attribution !== undefined && (!object(p.attribution) || !text(p.attribution.source))) throw new Error(`Invalid attribution for ${p.id}.`);
    if (object(p.attribution)) for (const key of ['repoUrl', 'licenseUrl']) {
      if (p.attribution[key] !== undefined && (typeof p.attribution[key] !== 'string' || !/^https:\/\//.test(p.attribution[key] as string))) throw new Error(`Invalid attribution URL for ${p.id}.`);
    }
    ids.add(p.id);
    return p as unknown as PuzzlePack;
  });
  if (!text(value.defaultPackId) || !ids.has(value.defaultPackId)) throw new Error('defaultPackId must name an installed pack.');
  return { schemaVersion: 2, defaultPackId: value.defaultPackId, packs };
}

/** Structure only; a successful check does not certify solutions, rights or human rank. */
export function parsePuzzleArray(value: unknown, packId: string, difficulty?: Difficulty): Puzzle[] {
  if (!Array.isArray(value)) throw new Error(`Pack ${packId} must contain a puzzle array.`);
  const ids = new Set<string>();
  return value.map((p): Puzzle => {
    if (!object(p) || !text(p.id) || ids.has(p.id) || !DIFFICULTIES.includes(p.difficulty as Difficulty) ||
        (difficulty && p.difficulty !== difficulty) || !text(p.title) || typeof p.source !== 'string' || typeof p.comment !== 'string' ||
        !Number.isInteger(p.boardSize) || (p.boardSize as number) < 2 || (p.boardSize as number) > 25 || !['B', 'W'].includes(p.playerToMove as string)) {
      throw new Error(`Invalid or duplicate puzzle in ${packId}.`);
    }
    const size = p.boardSize as number;
    const point = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n >= 0 && n < size);
    if (!Array.isArray(p.blackStones) || !p.blackStones.every(point) || !Array.isArray(p.whiteStones) || !p.whiteStones.every(point)) throw new Error(`Invalid setup for ${p.id}.`);
    const stones = [...p.blackStones, ...p.whiteStones].map(s => s.join(','));
    if (new Set(stones).size !== stones.length) throw new Error(`Overlapping/duplicate setup for ${p.id}.`);
    let nodes = 0;
    function tree(value: unknown, depth: number): boolean {
      return depth <= 128 && Array.isArray(value) && value.every(n => {
        if (++nodes > 10000 || !object(n) || !['B', 'W'].includes(n.color as string) ||
            (n.pass !== undefined && typeof n.pass !== 'boolean') || (!n.pass && !point([n.x, n.y])) ||
            (n.comment !== undefined && typeof n.comment !== 'string') ||
            (n.outcome !== undefined && !['right', 'wrong', 'unknown'].includes(n.outcome as string)) ||
            (n.captures !== undefined && (!Array.isArray(n.captures) || !n.captures.every(point)))) return false;
        return tree(n.children, depth + 1);
      });
    }
    if (!Array.isArray(p.moves) || !p.moves.length || !tree(p.moves, 0)) throw new Error(`Invalid solution tree for ${p.id}.`);
    if ((p.aiRank !== undefined && typeof p.aiRank !== 'string') ||
        (p.aiScore !== undefined && (typeof p.aiScore !== 'number' || !Number.isFinite(p.aiScore) || p.aiScore < 0 || p.aiScore > 100)) ||
        (object(p.aiTagging) && p.aiTagging.dryRun)) throw new Error(`Invalid or synthetic AI metadata for ${p.id}.`);
    if (p.unlistedMoves !== undefined && !['wrong', 'uncovered'].includes(p.unlistedMoves as string)) throw new Error(`Invalid unlistedMoves for ${p.id}.`);
    ids.add(p.id);
    return { ...p, id: scopedPuzzleId(packId, p.id), localId: p.id, packId } as unknown as Puzzle;
  });
}
function resolveAssetUrl(validatedPath: string): string {
  const base =
    typeof import.meta !== 'undefined' && typeof import.meta.env?.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  const normalizedBase = base === './' ? '.' : base.replace(/\/$/, '');
  return `${normalizedBase}${validatedPath}`;
}
async function readJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const validated = puzzleAssetPath(path);
  const response = await fetch(resolveAssetUrl(validated), { signal });
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`);
  return response.json();
}
export async function loadPackIndex(signal?: AbortSignal): Promise<PuzzlePackIndex> {
  return parsePackIndex(await readJson('/puzzles/manifest.json', signal));
}
export async function loadPuzzlePack(pack: PuzzlePack, signal?: AbortSignal): Promise<{
  manifest: PuzzleManifest; byDifficulty: Record<Difficulty, Puzzle[]>; all: Puzzle[];
}> {
  const data = await readJson(pack.path, signal);
  const byDifficulty: Record<Difficulty, Puzzle[]> = { easy: [], intermediate: [], hard: [] };
  let all: Puzzle[];
  if (Array.isArray(data)) all = parsePuzzleArray(data, pack.id);
  else {
    if (!object(data) || data.schemaCheckOnly || data.dryRun || !object(data.difficulties)) throw new Error(`Invalid pack file: ${pack.title}.`);
    for (const diff of DIFFICULTIES) {
      const entry = data.difficulties[diff];
      if (!object(entry) || !count(entry.count)) throw new Error(`Invalid ${diff} bundle metadata.`);
      if (!entry.count) continue;
      const candidates = [...new Set([entry.file, entry.fallbackFile ?? (pack.id === DEFAULT_PACK_ID ? `/puzzles/${diff}.json` : undefined)].filter((v): v is string => typeof v === 'string'))];
      let loaded = false;
      for (const file of candidates) {
        try {
          const puzzles = parsePuzzleArray(await readJson(file, signal), pack.id, diff);
          if (puzzles.length !== entry.count) throw new Error('Bundle count mismatch.');
          byDifficulty[diff] = puzzles;
          loaded = true;
          break;
        } catch (error) { if (signal?.aborted) throw error; }
      }
      if (!loaded) throw new Error(`Could not load a valid ${diff} bundle for ${pack.title}.`);
    }
    all = DIFFICULTIES.flatMap(d => byDifficulty[d]);
  }
  if (all.length !== pack.count || new Set(all.map(p => p.id)).size !== all.length) throw new Error(`Puzzle count or duplicate ID mismatch for ${pack.title}.`);
  all = all.map(p => ({ ...p, unlistedMoves: pack.unlistedMoves ?? p.unlistedMoves ?? 'wrong' }));
  for (const d of DIFFICULTIES) byDifficulty[d] = all.filter(p => p.difficulty === d);
  const attribution = { source: pack.attribution?.source ?? pack.title,
    repoUrl: pack.attribution?.repoUrl ?? '', license: pack.license, licenseUrl: pack.attribution?.licenseUrl ?? '' };
  const manifest: PuzzleManifest = { generatedAt: '', attribution, totalPuzzles: all.length, totalSkipped: 0,
    difficulties: Object.fromEntries(DIFFICULTIES.map(d => [d, { count: byDifficulty[d].length, skipped: 0, file: pack.path }])) as PuzzleManifest['difficulties'] };
  return { manifest, byDifficulty, all };
}
export async function loadAllPuzzles(packId?: string) {
  const index = await loadPackIndex();
  const pack = index.packs.find(p => p.id === (packId ?? index.defaultPackId));
  if (!pack) throw new Error('Unknown puzzle pack.');
  return loadPuzzlePack(pack);
}
