import type { BoardGrid, Color, Point, Puzzle, PuzzleMoveNode } from './types';
import { createEmptyBoard, oppositeColor, playStone } from './goEngine';
import { slugifyPuzzleId } from './sgfParser';
import { validatePuzzleSemantics } from './puzzleValidator';

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function record(v: unknown, label: string): Record<string, unknown> {
  if (!object(v)) throw new Error(`Missing/invalid ${label}.`);
  return v;
}
function list(v: unknown, label: string): unknown[] {
  if (!Array.isArray(v)) throw new Error(`Missing/invalid ${label}.`);
  return v;
}

/** Strict native v1 adapter. Reject a whole record rather than pruning an unsupported branch. */
export function convertNativeWeiqiLab(rec: Record<string, unknown>): Puzzle {
  if (rec.schema !== 'weiqi-lab.puzzle' || rec.schemaVersion !== 1) throw new Error('Unsupported Weiqi Lab schema version.');
  if (typeof rec.id !== 'string' || !rec.id.trim()) throw new Error('Missing native puzzle ID.');
  const problem = record(rec.problem, 'problem');
  const size = problem.size;
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 2 || size > 25) throw new Error('Invalid board size.');
  const rules = record(problem.rules, 'rules');
  if (rules.koRule !== 'simple-ko' || rules.suicide !== 'forbidden' || rules.pass !== 'forbidden') {
    throw new Error('Unsupported native rules; expected simple ko, no suicide and no pass.');
  }
  const validation = record(rec.validation, 'validation');
  if (record(validation.importer, 'importer validation').status !== 'valid') throw new Error('Native record is quarantined or not importer-valid.');
  if (problem.toPlay !== 'black' && problem.toPlay !== 'white') throw new Error('Invalid solver color.');
  const solver: Color = problem.toPlay === 'black' ? 'B' : 'W';
  const defender = oppositeColor(solver);
  function point(v: unknown): Point {
    const p = record(v, 'point');
    const { x, y } = p;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= (size as number) || y >= (size as number)) {
      throw new Error('Invalid native point.');
    }
    return [x, y];
  }
  const setup = record(problem.setup, 'setup');
  const blackStones = list(setup.black, 'black setup').map(point);
  const whiteStones = list(setup.white, 'white setup').map(point);
  const occupied = [...blackStones, ...whiteStones].map(p => p.join(','));
  if (new Set(occupied).size !== occupied.length) throw new Error('Overlapping/duplicate setup stones.');
  const initial = createEmptyBoard(size);
  for (const [x, y] of blackStones) initial[y][x] = 'B';
  for (const [x, y] of whiteStones) initial[y][x] = 'W';
  let nodes = 0;
  let successes = 0;
  const nodeIds = new Set<string>();
  function node(v: unknown, depth: number): Record<string, unknown> {
    if (++nodes > 10000 || depth > 128) throw new Error('Native tree exceeds supported limits.');
    const n = record(v, 'tree node');
    if (typeof n.id !== 'string' || !n.id || nodeIds.has(n.id)) throw new Error('Invalid/duplicate native node ID.');
    nodeIds.add(n.id);
    return n;
  }
  function place(p: Point, color: Color, board: BoardGrid, ko: Point | null) {
    const result = playStone(board, color, p[0], p[1], ko);
    if (!result.valid) throw new Error(`Illegal native move ${color} [${p}]: ${result.reason}.`);
    return result;
  }
  function refutation(points: unknown[], board: BoardGrid, ko: Point | null, color: Color): PuzzleMoveNode[] {
    if (!points.length) return [];
    if (points.length > 128) throw new Error('Refutation exceeds supported limits.');
    const p = point(points[0]);
    const after = place(p, color, board, ko);
    return [{ color, x: p[0], y: p[1], captures: after.captured, outcome: 'wrong',
      children: refutation(points.slice(1), after.board, after.nextKo, oppositeColor(color)) }];
  }
  function players(raw: unknown, board: BoardGrid, ko: Point | null, depth: number): PuzzleMoveNode[] {
    const entries = list(raw, 'player tree');
    if (!entries.length) throw new Error('Empty native continuation.');
    const parsed = entries.map(v => node(v, depth));
    if (parsed.some(n => typeof n.main !== 'boolean')) throw new Error('Invalid native main-line flag.');
    // Keep source main line first, preserving the original order of all other alternatives.
    parsed.sort((a, b) => Number(b.main) - Number(a.main));
    return parsed.map(n => {
      const p = point(n.point);
      const after = place(p, solver, board, ko);
      const base = { color: solver, x: p[0], y: p[1], captures: after.captured };
      if (n.result === 'success') {
        if (n.replies !== undefined || n.refutation !== undefined) throw new Error('Success contains conflicting continuation data.');
        // The current collection has no epilogues. Never silently turn display-only moves into required play.
        if (n.epilogue !== undefined && list(n.epilogue, 'epilogue').length) throw new Error('Display-only epilogue needs an explicit runner adapter.');
        successes++;
        return { ...base, outcome: 'right', children: [] };
      }
      if (n.epilogue !== undefined) throw new Error('Epilogue on a non-success node.');
      if (n.result === 'failure') {
        if (n.replies !== undefined) throw new Error('Failure contains conflicting reply data.');
        const line = list(n.refutation, 'refutation');
        if (!line.length) throw new Error('Failure lacks a refutation.');
        return { ...base, outcome: 'wrong', children: refutation(line, after.board, after.nextKo, defender) };
      }
      if (n.result !== 'continue' || n.refutation !== undefined) throw new Error('Unknown/conflicting native result.');
      const replies = list(n.replies, 'opponent replies').map(v => node(v, depth + 1));
      if (!replies.length || replies.some(r => typeof r.primary !== 'boolean') || replies.filter(r => r.primary).length !== 1) {
        throw new Error('Native continuation requires exactly one primary reply.');
      }
      replies.sort((a, b) => Number(b.primary) - Number(a.primary));
      return { ...base, outcome: 'right', children: replies.map(r => {
        const rp = point(r.point);
        const reply = place(rp, defender, after.board, after.nextKo);
        return { color: defender, x: rp[0], y: rp[1], captures: reply.captured, outcome: 'right',
          children: players(r.next, reply.board, reply.nextKo, depth + 2) };
      }) };
    });
  }
  const moves = players(problem.tree, initial, null, 0);
  if (!successes) throw new Error('Native tree has no successful terminal branch.');
  const difficulty = record(rec.difficulty, 'difficulty');
  const level = record(difficulty.source, 'source difficulty').value;
  const levels = { beginner: 'easy', intermediate: 'intermediate', advanced: 'hard' } as const;
  if (typeof level !== 'string' || !Object.hasOwn(levels, level)) throw new Error('Unsupported source difficulty.');
  const source = record(rec.source, 'source');
  const goal = record(problem.goal, 'goal');
  if (!['live', 'kill', 'capture'].includes(String(goal.kind))) throw new Error('Unsupported native goal.');
  list(goal.target, 'goal target').forEach(point);
  const goalText = goal.kind === 'live' ? 'live' : goal.kind === 'kill' ? 'kill' : 'capture';
  const puzzle: Puzzle = {
    id: slugifyPuzzleId(rec.id), difficulty: levels[level as keyof typeof levels],
    title: typeof source.sourceName === 'string' ? source.sourceName : rec.id,
    source: typeof source.origin === 'string' ? source.origin : 'Weiqi Lab',
    boardSize: size, playerToMove: solver, blackStones, whiteStones, moves,
    comment: `${solver === 'B' ? 'Black' : 'White'} to ${goalText}.\nSource answers; AI verification pending. Source level: ${level} (unrated).`,
    unlistedMoves: 'uncovered',
    // Preserve all goal, target, viewport, provenance and validation evidence without promoting its status.
    weiqiLab: rec,
  };
  const checked = validatePuzzleSemantics(puzzle);
  if (!checked.valid) throw new Error(checked.errors.join('; '));
  return puzzle;
}
