import type { BoardGrid, Point, Puzzle, PuzzleMoveNode } from './types';
import { createInitialBoard, formatCoord, playStone } from './goEngine';

export interface PuzzleValidationStats {
  nodes: number;
  maxDepth: number;
  winningNodes: number;
  winningLeaves: number;
  wrongLeaves: number;
  unknownLeaves: number;
}

export interface PuzzleValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  stats: PuzzleValidationStats;
}

function pointKey(p: Point): string {
  return `${p[0]},${p[1]}`;
}

function samePointSet(a: Point[], b: Point[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a.map(pointKey));
  return b.every((pt) => setA.has(pointKey(pt)));
}

/**
 * Semantic Go rules & solution-tree validator (reuses goEngine.ts).
 * Checks legality (bounds, occupancy, suicide, ko), captures, turn alternation,
 * duplicate sibling moves, and presence of at least one winning branch.
 */
export function validatePuzzleSemantics(puzzle: Puzzle): PuzzleValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const stats: PuzzleValidationStats = {
    nodes: 0,
    maxDepth: 0,
    winningNodes: 0,
    winningLeaves: 0,
    wrongLeaves: 0,
    unknownLeaves: 0,
  };

  const size = puzzle.boardSize;
  if (!Number.isInteger(size) || size < 2 || size > 25) {
    errors.push(`Invalid boardSize ${size} (expected integer 2–25).`);
    return { valid: false, errors, warnings, stats };
  }

  // Validate setup stones
  const seenSetup = new Set<string>();
  const checkSetup = (stones: Point[], label: string) => {
    for (const [x, y] of stones) {
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= size || y >= size) {
        errors.push(`${label} stone out of bounds at [${x},${y}].`);
        continue;
      }
      const k = `${x},${y}`;
      if (seenSetup.has(k)) {
        errors.push(`Duplicate or overlapping setup stone at ${formatCoord(x, y, size)}.`);
      } else {
        seenSetup.add(k);
      }
    }
  };
  checkSetup(puzzle.blackStones, 'Black');
  checkSetup(puzzle.whiteStones, 'White');

  if (!puzzle.moves || puzzle.moves.length === 0) {
    errors.push('Solution tree has no moves.');
    return { valid: false, errors, warnings, stats };
  }

  const initialBoard = createInitialBoard(puzzle);

  const walk = (
    nodes: PuzzleMoveNode[],
    board: BoardGrid,
    koPoint: Point | null,
    depth: number,
    expectedColor: 'B' | 'W' | null
  ) => {
    const siblingKeys = new Set<string>();
    for (const node of nodes) {
      stats.nodes += 1;
      if (node.outcome === 'right') stats.winningNodes += 1;
      if (depth > stats.maxDepth) stats.maxDepth = depth;

      const label = node.pass
        ? `${node.color} pass`
        : `${node.color} ${formatCoord(node.x, node.y, size)}`;

      const moveKey = node.pass ? `${node.color}:pass` : `${node.color}:${node.x},${node.y}`;
      if (siblingKeys.has(moveKey)) {
        warnings.push(`Duplicate sibling move ${label} at depth ${depth}.`);
      } else {
        siblingKeys.add(moveKey);
      }

      if (expectedColor && node.color !== expectedColor) {
        warnings.push(
          `Non-alternating move ${label} at depth ${depth} (expected ${expectedColor}).`
        );
      }

      let nextBoard = board;
      let nextKo: Point | null = null;

      if (!node.pass) {
        const res = playStone(board, node.color, node.x, node.y, koPoint);
        if (!res.valid) {
          errors.push(`Illegal move ${label} at depth ${depth}: ${res.reason}.`);
          // Skip descending with invalid board state to avoid cascading noise
          continue;
        }
        nextBoard = res.board;
        nextKo = res.nextKo;
        if (node.captures !== undefined && !samePointSet(node.captures, res.captured)) {
          warnings.push(
            `Capture list mismatch on ${label} at depth ${depth} (listed ${node.captures.length}, actual ${res.captured.length}).`
          );
        }
      }

      if (!node.children || node.children.length === 0) {
        if (node.outcome === 'right') stats.winningLeaves += 1;
        else if (node.outcome === 'wrong') stats.wrongLeaves += 1;
        else stats.unknownLeaves += 1;
      } else {
        const nextExpected = node.color === 'B' ? 'W' : 'B';
        walk(node.children, nextBoard, nextKo, depth + 1, nextExpected);
      }
    }
  };

  walk(puzzle.moves, initialBoard, null, 1, puzzle.playerToMove);

  if (stats.winningNodes === 0) {
    errors.push('No winning move (outcome: "right") found in solution tree.');
  }
  if (stats.unknownLeaves > 0) {
    warnings.push(`${stats.unknownLeaves} leaf branch(es) lack an explicit right/wrong outcome.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats,
  };
}
