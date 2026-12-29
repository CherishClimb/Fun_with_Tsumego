import { convertNativeWeiqiLab } from './weiqiLabNative';
import type { Color, Difficulty, Outcome, Point, Puzzle, PuzzleMoveNode } from './types';
import { createEmptyBoard, playStone } from './goEngine';
import { slugifyPuzzleId } from './sgfParser';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function toColor(v: unknown, fallback?: Color): Color | null {
  if (typeof v !== 'string') return fallback ?? null;
  const upper = v.trim().toUpperCase();
  if (upper === 'B' || upper === 'BLACK') return 'B';
  if (upper === 'W' || upper === 'WHITE') return 'W';
  return fallback ?? null;
}

function toDifficulty(v: unknown, fallback: Difficulty): Difficulty {
  if (typeof v !== 'string') return fallback;
  const lower = v.trim().toLowerCase();
  if (lower === 'easy' || lower === 'beginner' || lower === 'intro') return 'easy';
  if (lower === 'hard' || lower === 'advanced' || lower === 'dan') return 'hard';
  if (lower === 'intermediate' || lower === 'medium' || lower === 'mid' || lower === 'med') {
    return 'intermediate';
  }
  return fallback;
}

function parsePoint(v: unknown, boardSize: number): Point | null {
  if (Array.isArray(v) && v.length === 2) {
    const [x, y] = v;
    if (
      typeof x === 'number' &&
      typeof y === 'number' &&
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      x >= 0 &&
      y >= 0 &&
      x < boardSize &&
      y < boardSize
    ) {
      return [x, y];
    }
    return null;
  }
  if (isRecord(v) && typeof v.x === 'number' && typeof v.y === 'number') {
    return parsePoint([v.x, v.y], boardSize);
  }
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    // SGF 2-letter coord (aa..ss)
    if (/^[a-z]{2}$/.test(s)) {
      const x = s.charCodeAt(0) - 97;
      const y = s.charCodeAt(1) - 97;
      return x >= 0 && y >= 0 && x < boardSize && y < boardSize ? [x, y] : null;
    }
    // "x,y"
    const m = s.match(/^(\d+)\s*,\s*(\d+)$/);
    if (m) {
      return parsePoint([Number(m[1]), Number(m[2])], boardSize);
    }
  }
  return null;
}

function parseOutcome(node: Record<string, unknown>): Outcome | undefined {
  for (const key of ['outcome', 'status', 'result', 'verdict']) {
    const raw = node[key];
    if (typeof raw !== 'string') continue;
    const lower = raw.trim().toLowerCase();
    if (['right', 'correct', 'win', 'solved', 'pass', 'ok', 'success'].includes(lower)) {
      return 'right';
    }
    if (['wrong', 'incorrect', 'fail', 'failed', 'loss', 'mistake', 'refuted'].includes(lower)) {
      return 'wrong';
    }
    if (['unknown', 'uncovered', 'neutral', 'review'].includes(lower)) {
      return 'unknown';
    }
  }
  if (node.isCorrect === true || node.correct === true) return 'right';
  if (node.isCorrect === false || node.correct === false) return 'wrong';
  return undefined;
}

function extractComment(node: Record<string, unknown>): string | undefined {
  const parts: string[] = [];
  for (const key of ['comment', 'note', 'explanation', 'review', 'reviewNote']) {
    const val = node[key];
    if (typeof val === 'string' && val.trim()) {
      parts.push(val.trim());
    }
  }
  return parts.length > 0 ? parts.join('\n') : undefined;
}

export function isWeiqiLabRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  if (value.schema === 'weiqi-lab.puzzle' || value.format === 'weiqi-lab.puzzle') return true;
  if (isRecord(value.problem) && typeof value.problem.size === 'number' && isRecord(value.setup)) {
    return true;
  }
  return false;
}

export function isWeiqiLabPayload(value: unknown): boolean {
  if (isWeiqiLabRecord(value)) return true;
  if (Array.isArray(value) && value.length > 0 && value.some(isWeiqiLabRecord)) return true;
  if (isRecord(value) && Array.isArray(value.puzzles) && value.puzzles.some(isWeiqiLabRecord)) {
    return true;
  }
  if (isRecord(value) && Array.isArray(value.records) && value.records.some(isWeiqiLabRecord)) return true;
  return false;
}

function convertBranchList(
  rawList: unknown,
  board: (Color | null)[][],
  koPoint: Point | null,
  expectedColor: Color,
  boardSize: number,
  warnings: string[],
  depth: number
): PuzzleMoveNode[] {
  if (depth > 40 || !Array.isArray(rawList)) return [];
  const out: PuzzleMoveNode[] = [];

  for (const entry of rawList) {
    if (!isRecord(entry)) continue;
    const color = toColor(entry.color ?? entry.player ?? entry.by, expectedColor) ?? expectedColor;
    const isPass = entry.pass === true || entry.move === 'pass' || entry.at === 'pass';
    const rawPt = entry.at ?? entry.point ?? entry.coord ?? entry.move ?? [entry.x, entry.y];
    let pt: Point | null = null;
    let nextBoard = board;
    let nextKo: Point | null = null;
    let captures: Point[] = [];

    if (!isPass) {
      pt = parsePoint(rawPt, boardSize);
      if (!pt) {
        warnings.push(`Skipped move with invalid coordinate at depth ${depth}.`);
        continue;
      }
      const res = playStone(board, color, pt[0], pt[1], koPoint);
      if (res.valid) {
        nextBoard = res.board;
        nextKo = res.nextKo;
        captures = res.captured;
      } else {
        warnings.push(`Move ${color} [${pt[0]},${pt[1]}] flagged as ${res.reason}.`);
      }
    }

    const childSource =
      entry.children ?? entry.replies ?? entry.branches ?? entry.continuations ?? entry.next;
    const nextExpected: Color = color === 'B' ? 'W' : 'B';
    let children: PuzzleMoveNode[] = [];
    if (Array.isArray(childSource)) {
      children = convertBranchList(childSource, nextBoard, nextKo, nextExpected, boardSize, warnings, depth + 1);
    } else if (isRecord(childSource)) {
      children = convertBranchList([childSource], nextBoard, nextKo, nextExpected, boardSize, warnings, depth + 1);
    }

    // Preserve explicit refutation replies if stored separately
    if (isRecord(entry.refutation) || Array.isArray(entry.refutation)) {
      const refs = Array.isArray(entry.refutation) ? entry.refutation : [entry.refutation];
      children.push(
        ...convertBranchList(refs, nextBoard, nextKo, nextExpected, boardSize, warnings, depth + 1)
      );
    }

    const outcome = parseOutcome(entry);
    const comment = extractComment(entry);

    out.push({
      color,
      x: pt ? pt[0] : -1,
      y: pt ? pt[1] : -1,
      ...(isPass ? { pass: true } : {}),
      ...(comment ? { comment } : {}),
      ...(captures.length > 0 ? { captures } : {}),
      ...(outcome ? { outcome } : {}),
      children,
    });
  }

  // Deterministic ordering: put accepted ('right') replies first for clean runner playback
  out.sort((a, b) => {
    const score = (n: PuzzleMoveNode) => (n.outcome === 'right' ? 0 : n.outcome === 'wrong' ? 2 : 1);
    return score(a) - score(b);
  });

  return out;
}

export interface WeiqiLabConversionResult {
  puzzles: Puzzle[];
  skipped: Array<{ index: number; id?: string; reason: string }>;
  warnings: string[];
}

/**
 * Converts Weiqi Lab native puzzle records (`weiqi-lab.puzzle`) or bundles
 * into canonical Fun_with_Tsumego puzzle arrays with `unlistedMoves: "uncovered"`.
 */
export function convertWeiqiLabPayload(
  payload: unknown,
  options: { defaultDifficulty?: Difficulty; sourceLabel?: string } = {}
): WeiqiLabConversionResult {
  const defaultDifficulty = options.defaultDifficulty ?? 'intermediate';
  const records: unknown[] = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.puzzles)
    ? payload.puzzles
    : isRecord(payload) && Array.isArray(payload.records)
    ? payload.records
    : [payload];

  const puzzles: Puzzle[] = [];
  const skipped: Array<{ index: number; id?: string; reason: string }> = [];
  const warnings: string[] = [];

  for (let idx = 0; idx < records.length; idx++) {
    const rec = records[idx];
    if (!isRecord(rec)) {
      skipped.push({ index: idx, reason: 'Record is not a JSON object.' });
      continue;
    }

    if (rec.schemaVersion !== undefined && isWeiqiLabRecord(rec)) {
      try { puzzles.push(convertNativeWeiqiLab(rec)); }
      catch (error) { skipped.push({ index: idx, ...(typeof rec.id === 'string' ? { id: rec.id } : {}),
        reason: error instanceof Error ? error.message : 'Unsupported native puzzle.' }); }
      continue;
    }

    const rawId = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `wl-${idx + 1}`;
    const problem = isRecord(rec.problem) ? rec.problem : rec;
    const setup = isRecord(rec.setup) ? rec.setup : isRecord(problem.setup) ? problem.setup : null;
    const size = Number(problem.size ?? rec.boardSize);

    if (!Number.isInteger(size) || size < 2 || size > 25) {
      skipped.push({ index: idx, id: rawId, reason: `Invalid board size (${String(problem.size)}).` });
      continue;
    }
    if (!setup || (!Array.isArray(setup.black) && !Array.isArray(setup.white))) {
      skipped.push({ index: idx, id: rawId, reason: 'Missing setup.black / setup.white stones.' });
      continue;
    }

    const blackStones = (Array.isArray(setup.black) ? setup.black : [])
      .map((p) => parsePoint(p, size))
      .filter((p): p is Point => p !== null);
    const whiteStones = (Array.isArray(setup.white) ? setup.white : [])
      .map((p) => parsePoint(p, size))
      .filter((p): p is Point => p !== null);

    if (blackStones.length === 0 && whiteStones.length === 0) {
      skipped.push({ index: idx, id: rawId, reason: 'No valid initial stones found.' });
      continue;
    }

    const toPlay = toColor(rec.toPlay ?? problem.toPlay ?? rec.playerToMove, 'B')!;
    const board = createEmptyBoard(size);
    for (const [x, y] of blackStones) board[y][x] = 'B';
    for (const [x, y] of whiteStones) board[y][x] = 'W';

    const rawTree =
      rec.moves ??
      rec.branches ??
      rec.tree ??
      (isRecord(rec.solution) ? rec.solution.branches ?? rec.solution.moves ?? [rec.solution] : rec.solution);

    const moves = convertBranchList(
      Array.isArray(rawTree) ? rawTree : isRecord(rawTree) ? [rawTree] : [],
      board,
      null,
      toPlay,
      size,
      warnings,
      0
    );

    if (moves.length === 0) {
      skipped.push({ index: idx, id: rawId, reason: 'No supported moves found in solution tree.' });
      continue;
    }

    const title =
      (typeof rec.title === 'string' && rec.title.trim()) ||
      (typeof problem.title === 'string' && problem.title.trim()) ||
      (typeof rec.name === 'string' && rec.name.trim()) ||
      `Weiqi Lab #${idx + 1}`;

    const commentParts: string[] = [];
    const rootNote = extractComment(rec);
    if (rootNote) commentParts.push(rootNote);
    if (typeof problem.goal === 'string' && problem.goal.trim()) {
      commentParts.push(`Goal: ${problem.goal.trim()}`);
    }
    if (typeof rec.reviewStatus === 'string' && rec.reviewStatus.trim()) {
      commentParts.push(`Review: ${rec.reviewStatus.trim()}`);
    }

    const provenance =
      (typeof rec.source === 'string' && rec.source.trim()) ||
      options.sourceLabel ||
      'weiqi-lab';

    const difficulty = toDifficulty(rec.difficulty ?? problem.difficulty, defaultDifficulty);

    puzzles.push({
      id: slugifyPuzzleId(rawId) || `wl-${idx + 1}`,
      difficulty,
      title,
      source: provenance,
      boardSize: size,
      playerToMove: toPlay,
      comment: commentParts.join('\n'),
      blackStones,
      whiteStones,
      moves,
      unlistedMoves: 'uncovered',
      ...(typeof rec.aiRank === 'string' ? { aiRank: rec.aiRank } : {}),
      ...(typeof rec.aiScore === 'number' && Number.isFinite(rec.aiScore) ? { aiScore: rec.aiScore } : {}),
    });
  }

  return { puzzles, skipped, warnings };
}
