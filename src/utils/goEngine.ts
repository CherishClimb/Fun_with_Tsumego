import type { BoardGrid, Color, MoveResult, Point, Puzzle, ViewportBounds } from './types';

const DIRS: Point[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

// Standard Go coordinates skip the letter 'I'
const COORD_LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ';

export function coordLetter(index: number): string {
  return COORD_LETTERS[index] ?? String(index + 1);
}

export function formatCoord(x: number, y: number, boardSize: number): string {
  return `${coordLetter(x)}${boardSize - y}`;
}

export function createEmptyBoard(size: number): BoardGrid {
  return Array.from({ length: size }, () => Array<Color | null>(size).fill(null));
}

export function cloneBoard(board: BoardGrid): BoardGrid {
  return board.map((row) => row.slice());
}

export function createInitialBoard(puzzle: Puzzle): BoardGrid {
  const board = createEmptyBoard(puzzle.boardSize);
  for (const [x, y] of puzzle.blackStones) {
    if (y >= 0 && y < puzzle.boardSize && x >= 0 && x < puzzle.boardSize) {
      board[y][x] = 'B';
    }
  }
  for (const [x, y] of puzzle.whiteStones) {
    if (y >= 0 && y < puzzle.boardSize && x >= 0 && x < puzzle.boardSize) {
      board[y][x] = 'W';
    }
  }
  return board;
}

export function getGroupAndLiberties(
  board: BoardGrid,
  startX: number,
  startY: number
): { group: Point[]; liberties: number } {
  const size = board.length;
  const color = board[startY]?.[startX];
  if (!color) return { group: [], liberties: 0 };

  const visited = new Set<string>();
  const libSet = new Set<string>();
  const stack: Point[] = [[startX, startY]];
  const group: Point[] = [];

  while (stack.length > 0) {
    const [x, y] = stack.pop()!;
    const key = `${x},${y}`;
    if (visited.has(key)) continue;
    visited.add(key);
    group.push([x, y]);

    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const cell = board[ny][nx];
      if (cell === null) {
        libSet.add(`${nx},${ny}`);
      } else if (cell === color && !visited.has(`${nx},${ny}`)) {
        stack.push([nx, ny]);
      }
    }
  }

  return { group, liberties: libSet.size };
}

export function playStone(
  board: BoardGrid,
  color: Color,
  x: number,
  y: number,
  koPoint: Point | null
): MoveResult {
  const size = board.length;
  if (x < 0 || y < 0 || x >= size || y >= size) {
    return { valid: false, reason: 'out_of_bounds', board, captured: [], nextKo: koPoint };
  }
  if (board[y][x] !== null) {
    return { valid: false, reason: 'occupied', board, captured: [], nextKo: koPoint };
  }
  if (koPoint && koPoint[0] === x && koPoint[1] === y) {
    return { valid: false, reason: 'ko', board, captured: [], nextKo: koPoint };
  }

  const next = cloneBoard(board);
  next[y][x] = color;
  const opp: Color = color === 'B' ? 'W' : 'B';
  const captured: Point[] = [];
  const checkedGroups = new Set<string>();

  for (const [dx, dy] of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
    if (next[ny][nx] !== opp) continue;
    const key = `${nx},${ny}`;
    if (checkedGroups.has(key)) continue;

    const { group, liberties } = getGroupAndLiberties(next, nx, ny);
    for (const [gx, gy] of group) checkedGroups.add(`${gx},${gy}`);
    if (liberties === 0) {
      for (const [gx, gy] of group) {
        next[gy][gx] = null;
        captured.push([gx, gy]);
      }
    }
  }

  const selfInfo = getGroupAndLiberties(next, x, y);
  if (selfInfo.liberties === 0 && captured.length === 0) {
    return { valid: false, reason: 'suicide', board, captured: [], nextKo: koPoint };
  }

  // Standard simple-ko detection: single stone captured by a single-stone group with 1 liberty
  let nextKo: Point | null = null;
  if (captured.length === 1 && selfInfo.group.length === 1 && selfInfo.liberties === 1) {
    nextKo = [captured[0][0], captured[0][1]];
  }

  return { valid: true, board: next, captured, nextKo };
}

export function getStarPoints(boardSize: number): Point[] {
  if (boardSize === 19) {
    const pts = [3, 9, 15];
    const out: Point[] = [];
    for (const x of pts) for (const y of pts) out.push([x, y]);
    return out;
  }
  if (boardSize === 13) {
    return [
      [3, 3],
      [9, 3],
      [6, 6],
      [3, 9],
      [9, 9],
    ];
  }
  if (boardSize === 9) {
    return [
      [2, 2],
      [6, 2],
      [4, 4],
      [2, 6],
      [6, 6],
    ];
  }
  return [];
}

/**
 * Compute cropped viewport bounding box from initial stones (AB/AW) + padding intersections,
 * expanding cleanly if any solution/refutation move extends slightly further so key lines
 * are never cut off. Snaps to board edge if only 1 empty line remains outside.
 */
export function computeCropBounds(puzzle: Puzzle, padding = 2): ViewportBounds {
  const size = puzzle.boardSize;
  const stones = [...puzzle.blackStones, ...puzzle.whiteStones];
  if (stones.length === 0) {
    return { minX: 0, maxX: size - 1, minY: 0, maxY: size - 1 };
  }

  let minX = size - 1;
  let maxX = 0;
  let minY = size - 1;
  let maxY = 0;

  for (const [x, y] of stones) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  minX = Math.max(0, minX - padding);
  maxX = Math.min(size - 1, maxX + padding);
  minY = Math.max(0, minY - padding);
  maxY = Math.min(size - 1, maxY + padding);

  // Ensure no move in the parsed solution/refutation tree gets clipped outside the viewport
  const expandForMoves = (nodes: Puzzle['moves']) => {
    for (const node of nodes) {
      if (!node.pass && node.x >= 0 && node.y >= 0) {
        if (node.x - 1 < minX) minX = Math.max(0, node.x - 1);
        if (node.x + 1 > maxX) maxX = Math.min(size - 1, node.x + 1);
        if (node.y - 1 < minY) minY = Math.max(0, node.y - 1);
        if (node.y + 1 > maxY) maxY = Math.min(size - 1, node.y + 1);
      }
      if (node.children && node.children.length > 0) {
        expandForMoves(node.children);
      }
    }
  };
  expandForMoves(puzzle.moves);

  // Snap near edges to the actual board border
  if (minX === 1) minX = 0;
  if (minY === 1) minY = 0;
  if (maxX === size - 2) maxX = size - 1;
  if (maxY === size - 2) maxY = size - 1;

  // Ensure a square-ish minimum region of at least 7x7 so small shapes look natural
  const minSpan = Math.min(size, 7);
  while (maxX - minX + 1 < minSpan) {
    if (minX > 0 && maxX < size - 1) {
      minX--;
      maxX++;
    } else if (maxX < size - 1) {
      maxX++;
    } else if (minX > 0) {
      minX--;
    } else {
      break;
    }
  }
  while (maxY - minY + 1 < minSpan) {
    if (minY > 0 && maxY < size - 1) {
      minY--;
      maxY++;
    } else if (maxY < size - 1) {
      maxY++;
    } else if (minY > 0) {
      minY--;
    } else {
      break;
    }
  }

  // Balance aspect ratio toward square for clean mobile framing
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  if (width < height) {
    let diff = height - width;
    while (diff > 0 && (minX > 0 || maxX < size - 1)) {
      if (minX > 0 && diff > 0) {
        minX--;
        diff--;
      }
      if (maxX < size - 1 && diff > 0) {
        maxX++;
        diff--;
      }
    }
  } else if (height < width) {
    let diff = width - height;
    while (diff > 0 && (minY > 0 || maxY < size - 1)) {
      if (minY > 0 && diff > 0) {
        minY--;
        diff--;
      }
      if (maxY < size - 1 && diff > 0) {
        maxY++;
        diff--;
      }
    }
  }

  return { minX, maxX, minY, maxY };
}

export function oppositeColor(color: Color): Color {
  return color === 'B' ? 'W' : 'B';
}
