import type { Color, Difficulty, Outcome, Point, Puzzle, PuzzleMoveNode } from './types';
import { createEmptyBoard, cloneBoard, playStone } from './goEngine';

export interface SgfGameTree {
  nodes: Array<Record<string, string[]>>;
  children: SgfGameTree[];
}

interface InternalMoveNode extends PuzzleMoveNode {
  mark?: 'right' | 'wrong';
  children: InternalMoveNode[];
}

const MAX_TREE_DEPTH = 40;
const SGF_RIGHT_RE = /\b(?:correct|solved|success|vital point found)\b/i;
const SGF_RIGHT_CASE_RE = /(?:^|[^A-Za-z])RIGHT(?:[^A-Za-z]|$)/;
const SGF_WRONG_RE =
  /(?:^|[^A-Za-z])(?:WRONG|INCORRECT|FAIL(?:S|ED|URE)?|NOT RIGHT)(?:[^A-Za-z]|$)|\b(?:wrong|incorrect|mistake|bad move|no good|not right)\b/i;

export function sgfCoordToXY(coord: string, boardSize: number): Point | null {
  if (!coord || coord.length !== 2) return null;
  const x = coord.charCodeAt(0) - 97;
  const y = coord.charCodeAt(1) - 97;
  if (x < 0 || y < 0 || x >= boardSize || y >= boardSize) return null;
  return [x, y];
}

function expandPointList(values: string[], boardSize: number): Point[] {
  const points: Point[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const val = raw.trim().toLowerCase();
    if (!val) continue;
    if (val.includes(':')) {
      const [startStr, endStr] = val.split(':');
      const start = sgfCoordToXY(startStr, boardSize);
      const end = sgfCoordToXY(endStr, boardSize);
      if (!start || !end) continue;
      const minX = Math.min(start[0], end[0]);
      const maxX = Math.max(start[0], end[0]);
      const minY = Math.min(start[1], end[1]);
      const maxY = Math.max(start[1], end[1]);
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const key = `${x},${y}`;
          if (!seen.has(key)) {
            seen.add(key);
            points.push([x, y]);
          }
        }
      }
    } else {
      const pt = sgfCoordToXY(val, boardSize);
      if (!pt) continue;
      const key = `${pt[0]},${pt[1]}`;
      if (!seen.has(key)) {
        seen.add(key);
        points.push(pt);
      }
    }
  }
  return points;
}

/**
 * Pure TypeScript recursive-descent SGF parser (browser & Node compatible).
 */
export function parseSgfText(input: string): SgfGameTree[] {
  let i = 0;
  const len = input.length;

  function skipWs() {
    while (i < len && /\s/.test(input[i])) i++;
  }

  function parseValue(): string | null {
    if (input[i] !== '[') return null;
    i++;
    let out = '';
    while (i < len) {
      const ch = input[i];
      if (ch === '\\') {
        i++;
        if (i >= len) throw new Error('Unterminated escape sequence');
        const next = input[i];
        if (next === '\r' && input[i + 1] === '\n') {
          i += 2;
          continue;
        }
        if (next === '\n' || next === '\r') {
          i++;
          continue;
        }
        out += next;
        i++;
      } else if (ch === ']') {
        i++;
        return out;
      } else {
        out += ch;
        i++;
      }
    }
    throw new Error('Unterminated property value "["');
  }

  function parseNode(): Record<string, string[]> {
    i++; // consume ';'
    const props: Record<string, string[]> = {};
    while (i < len) {
      skipWs();
      if (i >= len) break;
      const ch = input[i];
      if (ch === ';' || ch === '(' || ch === ')') break;
      let ident = '';
      while (i < len && /[A-Za-z]/.test(input[i])) {
        ident += input[i].toUpperCase();
        i++;
      }
      if (!ident) {
        throw new Error(`Unexpected character "${ch}" at index ${i}`);
      }
      skipWs();
      const values: string[] = [];
      while (i < len && input[i] === '[') {
        const val = parseValue();
        if (val !== null) values.push(val);
        skipWs();
      }
      if (values.length === 0) {
        throw new Error(`Property ${ident} missing value at index ${i}`);
      }
      if (!props[ident]) props[ident] = [];
      props[ident].push(...values);
    }
    return props;
  }

  function parseTree(): SgfGameTree {
    skipWs();
    if (input[i] !== '(') {
      throw new Error(`Expected "(" at index ${i}`);
    }
    i++;
    const nodes: Array<Record<string, string[]>> = [];
    const children: SgfGameTree[] = [];
    while (i < len) {
      skipWs();
      if (i >= len) throw new Error('Unterminated game tree "("');
      const ch = input[i];
      if (ch === ';') {
        nodes.push(parseNode());
      } else if (ch === '(') {
        children.push(parseTree());
      } else if (ch === ')') {
        i++;
        return { nodes, children };
      } else {
        throw new Error(`Unexpected token "${ch}" inside game tree at index ${i}`);
      }
    }
    throw new Error('Unterminated game tree "("');
  }

  if (input.charCodeAt(0) === 0xfeff) i = 1;
  skipWs();
  if (i >= len) throw new Error('Empty SGF content');

  const trees: SgfGameTree[] = [];
  while (i < len) {
    skipWs();
    if (i >= len) break;
    if (input[i] !== '(') {
      throw new Error(`Expected "(" at index ${i}`);
    }
    trees.push(parseTree());
  }
  return trees;
}

function detectExplicitOutcome(props: Record<string, string[]>, comment: string): Outcome {
  if (props.WV || props.BM) return 'wrong';
  if (props.TE) return 'right';
  if (comment) {
    const hasWrong = SGF_WRONG_RE.test(comment);
    const hasRight = SGF_RIGHT_CASE_RE.test(comment) || SGF_RIGHT_RE.test(comment);
    if (hasRight && !hasWrong) return 'right';
    if (hasWrong && !hasRight) return 'wrong';
    if (/^\s*(right|correct)\b/i.test(comment)) return 'right';
    if (/^\s*(wrong|incorrect)\b/i.test(comment)) return 'wrong';
  }
  return 'unknown';
}

function convertTreeNode(
  props: Record<string, string[]>,
  board: (Color | null)[][],
  koPoint: Point | null,
  boardSize: number,
  depth: number,
  warnings: string[]
): { node: InternalMoveNode; board: (Color | null)[][]; nextKo: Point | null } | null {
  if (depth > MAX_TREE_DEPTH) {
    warnings.push(`Tree truncated at max depth ${MAX_TREE_DEPTH}.`);
    return null;
  }

  const isBlack = Array.isArray(props.B);
  const isWhite = Array.isArray(props.W);
  if (!isBlack && !isWhite) return null;

  const color: Color = isBlack ? 'B' : 'W';
  const rawMove = (isBlack ? props.B[0] : props.W[0]).trim().toLowerCase();

  let workingBoard = cloneBoard(board);
  let nextKo: Point | null = null;
  let movePt: Point | null = null;
  let pass = false;
  let captured: Point[] = [];

  if (!rawMove || (boardSize <= 19 && rawMove === 'tt')) {
    pass = true;
  } else {
    const xy = sgfCoordToXY(rawMove, boardSize);
    if (!xy) {
      warnings.push(`Skipped out-of-bounds move "${rawMove}".`);
      return null;
    }
    movePt = xy;
    const result = playStone(workingBoard, color, xy[0], xy[1], koPoint);
    if (result.valid) {
      workingBoard = result.board;
      captured = result.captured;
      nextKo = result.nextKo;
    } else {
      warnings.push(`Move ${color} [${rawMove}] flagged as ${result.reason} by Go rules.`);
      workingBoard = cloneBoard(workingBoard);
      if (result.reason !== 'occupied') {
        workingBoard[xy[1]][xy[0]] = color;
      }
      nextKo = koPoint;
    }
  }

  if (props.AE) {
    for (const [ax, ay] of expandPointList(props.AE, boardSize)) {
      workingBoard[ay][ax] = null;
    }
  }
  if (props.AB) {
    for (const [ax, ay] of expandPointList(props.AB, boardSize)) {
      workingBoard[ay][ax] = 'B';
    }
  }
  if (props.AW) {
    for (const [ax, ay] of expandPointList(props.AW, boardSize)) {
      workingBoard[ay][ax] = 'W';
    }
  }

  const comment = props.C ? props.C.join('\n').trim() : '';
  const explicitOutcome = detectExplicitOutcome(props, comment);

  const node: InternalMoveNode = {
    color,
    x: movePt ? movePt[0] : -1,
    y: movePt ? movePt[1] : -1,
    ...(pass ? { pass: true } : {}),
    ...(comment ? { comment } : {}),
    ...(captured.length > 0 ? { captures: captured } : {}),
    ...(explicitOutcome !== 'unknown' ? { mark: explicitOutcome } : {}),
    children: [],
  };

  return { node, board: workingBoard, nextKo };
}

function buildChain(
  nodes: Array<Record<string, string[]>>,
  startIndex: number,
  treeChildren: SgfGameTree[],
  board: (Color | null)[][],
  koPoint: Point | null,
  boardSize: number,
  depth: number,
  warnings: string[]
): InternalMoveNode[] {
  if (startIndex < nodes.length) {
    const props = nodes[startIndex];
    const converted = convertTreeNode(props, board, koPoint, boardSize, depth, warnings);
    if (!converted) {
      return buildChain(nodes, startIndex + 1, treeChildren, board, koPoint, boardSize, depth, warnings);
    }
    converted.node.children = buildChain(
      nodes,
      startIndex + 1,
      treeChildren,
      converted.board,
      converted.nextKo,
      boardSize,
      depth + 1,
      warnings
    );
    return [converted.node];
  }

  const out: InternalMoveNode[] = [];
  for (const sub of treeChildren) {
    out.push(...buildChain(sub.nodes, 0, sub.children, board, koPoint, boardSize, depth, warnings));
  }
  return out;
}

function treeHasExplicitMarkers(nodes: InternalMoveNode[]): boolean {
  for (const node of nodes) {
    if (node.mark === 'right' || node.mark === 'wrong') return true;
    if (treeHasExplicitMarkers(node.children)) return true;
  }
  return false;
}

function propagateOutcomes(
  nodes: InternalMoveNode[],
  playerToMove: Color,
  anyExplicitMarkers: boolean,
  isMainLineBranch: boolean
): void {
  for (let idx = 0; idx < nodes.length; idx++) {
    const node = nodes[idx];
    const onMain = isMainLineBranch && idx === 0;

    if (node.children.length > 0) {
      propagateOutcomes(node.children, playerToMove, anyExplicitMarkers, onMain);
    }

    if (node.mark === 'right' || node.mark === 'wrong') {
      node.outcome = node.mark;
      continue;
    }

    if (node.children.length === 0) {
      node.outcome = !anyExplicitMarkers && onMain ? 'right' : 'wrong';
      continue;
    }

    const childOutcomes = node.children.map((c) => c.outcome || 'unknown');
    const nextIsPlayer = node.children[0].color === playerToMove;
    if (nextIsPlayer) {
      node.outcome = childOutcomes.includes('right') ? 'right' : 'wrong';
    } else if (childOutcomes.includes('wrong') && !childOutcomes.includes('right')) {
      node.outcome = 'wrong';
    } else if (childOutcomes.includes('right')) {
      node.outcome = 'right';
    } else {
      node.outcome = 'wrong';
    }
  }
}

function stripTempMarks(nodes: InternalMoveNode[]): void {
  for (const node of nodes) {
    delete node.mark;
    if (node.children.length > 0) {
      stripTempMarks(node.children);
    }
  }
}

export interface ParseSgfPuzzleOptions {
  sourceName: string;
  difficulty: Difficulty;
  id?: string;
  title?: string;
  unlistedMoves?: 'wrong' | 'uncovered';
}

export function slugifyPuzzleId(raw: string): string {
  return raw
    .replace(/\.sgf$/i, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

export function parseSgfToPuzzle(
  rawSgf: string,
  options: ParseSgfPuzzleOptions
): { puzzle: Puzzle; warnings: string[] } {
  const warnings: string[] = [];
  const trees = parseSgfText(rawSgf);
  if (!trees.length || !trees[0].nodes.length) {
    throw new Error('No root node found in SGF.');
  }

  const rootTree = trees[0];
  const rootProps = rootTree.nodes[0];

  let boardSize = 19;
  if (rootProps.SZ && rootProps.SZ[0]) {
    const szMatch = rootProps.SZ[0].trim().match(/^(\d+)(?::(\d+))?$/);
    if (!szMatch) {
      throw new Error(`Invalid board size SZ[${rootProps.SZ[0]}].`);
    }
    const cols = parseInt(szMatch[1], 10);
    const rows = szMatch[2] ? parseInt(szMatch[2], 10) : cols;
    if (cols < 2 || cols > 25 || cols !== rows) {
      throw new Error(`Unsupported board size ${cols}x${rows}.`);
    }
    boardSize = cols;
  }

  const blackStones = rootProps.AB ? expandPointList(rootProps.AB, boardSize) : [];
  const whiteStones = rootProps.AW ? expandPointList(rootProps.AW, boardSize) : [];
  if (blackStones.length === 0 && whiteStones.length === 0) {
    throw new Error('Puzzle has no initial AB/AW stones.');
  }

  const overlapCheck = new Set<string>();
  for (const [x, y] of blackStones) overlapCheck.add(`${x},${y}`);
  for (const [x, y] of whiteStones) {
    if (overlapCheck.has(`${x},${y}`)) {
      throw new Error(`Overlapping initial stone at (${x}, ${y}).`);
    }
  }

  const board = createEmptyBoard(boardSize);
  for (const [x, y] of blackStones) board[y][x] = 'B';
  for (const [x, y] of whiteStones) board[y][x] = 'W';

  const solutionTree = buildChain(
    rootTree.nodes,
    1,
    rootTree.children,
    board,
    null,
    boardSize,
    0,
    warnings
  );

  if (solutionTree.length === 0) {
    throw new Error('Puzzle has no valid moves in solution tree.');
  }

  let playerToMove: Color = solutionTree[0].color || 'B';
  if (rootProps.PL && rootProps.PL[0]) {
    const pl = rootProps.PL[0].trim().toUpperCase();
    if (pl === 'B' || pl === 'W') playerToMove = pl;
  }

  const hasMarkers = treeHasExplicitMarkers(solutionTree);
  propagateOutcomes(solutionTree, playerToMove, hasMarkers, true);
  stripTempMarks(solutionTree);

  const rootComment = (rootProps.C ? rootProps.C.join('\n').trim() : '')
    .replace(/https?:\/\/(?:www\.)?gogameguru\.com\/?\S*/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const fileBase = options.sourceName.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  const title =
    options.title?.trim() ||
    rootProps.GN?.[0]?.trim() ||
    fileBase.replace(/[-_]+/g, ' ').trim() ||
    'Untitled Puzzle';

  const id =
    options.id ||
    `${options.difficulty}-${slugifyPuzzleId(options.sourceName) || 'puzzle'}`;

  const puzzle: Puzzle = {
    id,
    difficulty: options.difficulty,
    title,
    source: options.sourceName.replace(/\\/g, '/'),
    boardSize,
    playerToMove,
    comment: rootComment,
    blackStones,
    whiteStones,
    moves: solutionTree,
    ...(options.unlistedMoves ? { unlistedMoves: options.unlistedMoves } : {}),
  };

  return { puzzle, warnings };
}
