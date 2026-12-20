#!/usr/bin/env node
/**
 * Build-time SGF -> JSON compiler for Fun_with_Tsumego.
 * Recursively parses data/sgf/<difficulty>/*.sgf into public/puzzles/<difficulty>.json
 * plus public/puzzles/manifest.json.
 *
 * Non-commercial project using GoGameGuru problems (CC BY-NC-SA 4.0).
 * https://github.com/gogameguru/go-problems
 * https://creativecommons.org/licenses/by-nc-sa/4.0/
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SGF_ROOT = path.join(ROOT_DIR, 'data', 'sgf');
const OUT_DIR = path.join(ROOT_DIR, 'public', 'puzzles');

const DIFFICULTIES = ['easy', 'intermediate', 'hard'];
const MAX_TREE_DEPTH = 40;

const SGF_RIGHT_RE = /\b(?:correct|solved|success|vital point found)\b/i;
const SGF_RIGHT_CASE_RE = /(?:^|[^A-Za-z])RIGHT(?:[^A-Za-z]|$)/;
const SGF_WRONG_RE = /(?:^|[^A-Za-z])(?:WRONG|INCORRECT|FAIL(?:S|ED|URE)?|NOT RIGHT)(?:[^A-Za-z]|$)|\b(?:wrong|incorrect|mistake|bad move|no good|not right)\b/i;

function sgfCoordToXY(coord, boardSize) {
  if (!coord || coord.length !== 2) return null;
  const x = coord.charCodeAt(0) - 97;
  const y = coord.charCodeAt(1) - 97;
  if (x < 0 || y < 0 || x >= boardSize || y >= boardSize) return null;
  return [x, y];
}

function expandPointList(values, boardSize) {
  const points = [];
  const seen = new Set();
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
 * Low-level recursive-descent SGF parser.
 * Returns an array of GameTree objects: { nodes: Array<Record<string, string[]>>, children: GameTree[] }
 */
function parseSgfText(input) {
  let i = 0;
  const len = input.length;

  function skipWs() {
    while (i < len && /\s/.test(input[i])) i++;
  }

  function parseValue() {
    if (input[i] !== '[') return null;
    i++; // consume '['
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
        i++; // consume ']'
        return out;
      } else {
        out += ch;
        i++;
      }
    }
    throw new Error('Unterminated property value "["');
  }

  function parseNode() {
    if (input[i] !== ';') return null;
    i++; // consume ';'
    const props = {};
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
      const values = [];
      while (i < len && input[i] === '[') {
        values.push(parseValue());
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

  function parseTree() {
    skipWs();
    if (input[i] !== '(') {
      throw new Error(`Expected "(" at index ${i}`);
    }
    i++; // consume '('
    const nodes = [];
    const children = [];
    while (i < len) {
      skipWs();
      if (i >= len) throw new Error('Unterminated game tree "("');
      const ch = input[i];
      if (ch === ';') {
        nodes.push(parseNode());
      } else if (ch === '(') {
        children.push(parseTree());
      } else if (ch === ')') {
        i++; // consume ')'
        return { nodes, children };
      } else {
        throw new Error(`Unexpected token "${ch}" inside game tree at index ${i}`);
      }
    }
    throw new Error('Unterminated game tree "("');
  }

  // Strip UTF-8 BOM if present
  if (input.charCodeAt(0) === 0xfeff) i = 1;
  skipWs();
  if (i >= len) throw new Error('Empty SGF file');

  const trees = [];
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

function getGroupAndLiberties(board, size, startX, startY) {
  const color = board[startY][startX];
  if (!color) return { group: [], liberties: 0 };
  const visited = new Set();
  const libSet = new Set();
  const stack = [[startX, startY]];
  const group = [];

  while (stack.length > 0) {
    const [x, y] = stack.pop();
    const key = `${x},${y}`;
    if (visited.has(key)) continue;
    visited.add(key);
    group.push([x, y]);

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of dirs) {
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

function cloneBoard(board) {
  return board.map((row) => row.slice());
}

function applyMoveOnBoard(board, size, color, x, y) {
  const next = cloneBoard(board);
  if (x < 0 || y < 0 || x >= size || y >= size) return { board: next, captured: [] };
  next[y][x] = color;
  const opp = color === 'B' ? 'W' : 'B';
  const captured = [];
  const checkedGroups = new Set();
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
    if (next[ny][nx] !== opp) continue;
    const key = `${nx},${ny}`;
    if (checkedGroups.has(key)) continue;
    const { group, liberties } = getGroupAndLiberties(next, size, nx, ny);
    for (const [gx, gy] of group) checkedGroups.add(`${gx},${gy}`);
    if (liberties === 0) {
      for (const [gx, gy] of group) {
        next[gy][gx] = null;
        captured.push([gx, gy]);
      }
    }
  }

  // Handle suicide in rare SGFs gracefully
  const selfInfo = getGroupAndLiberties(next, size, x, y);
  if (selfInfo.liberties === 0 && captured.length === 0) {
    for (const [gx, gy] of selfInfo.group) {
      next[gy][gx] = null;
    }
  }

  return { board: next, captured };
}

function detectExplicitOutcome(props, comment) {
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

function convertTreeNode(props, board, boardSize, nextChildren, depth) {
  if (depth > MAX_TREE_DEPTH) return null;

  const isBlack = Array.isArray(props.B);
  const isWhite = Array.isArray(props.W);
  if (!isBlack && !isWhite) return null;

  const color = isBlack ? 'B' : 'W';
  const rawMove = (isBlack ? props.B[0] : props.W[0]).trim().toLowerCase();

  let workingBoard = cloneBoard(board);
  let movePt = null;
  let pass = false;
  let captured = [];

  if (!rawMove || (boardSize <= 19 && rawMove === 'tt')) {
    pass = true;
  } else {
    const xy = sgfCoordToXY(rawMove, boardSize);
    if (!xy) return null;
    movePt = xy;
    const result = applyMoveOnBoard(workingBoard, boardSize, color, xy[0], xy[1]);
    workingBoard = result.board;
    captured = result.captured;
  }

  // Apply setup edits if present inside variation node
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

  const children = [];
  for (const child of nextChildren) {
    if (child) children.push(child);
  }

  const node = {
    color,
    x: movePt ? movePt[0] : -1,
    y: movePt ? movePt[1] : -1,
    ...(pass ? { pass: true } : {}),
    ...(comment ? { comment } : {}),
    ...(captured.length > 0 ? { captures: captured } : {}),
    ...(explicitOutcome !== 'unknown' ? { mark: explicitOutcome } : {}),
    children,
  };

  return { node, board: workingBoard };
}

function buildChain(nodes, startIndex, treeChildren, board, boardSize, depth) {
  if (startIndex < nodes.length) {
    const props = nodes[startIndex];
    const converted = convertTreeNode(props, board, boardSize, [], depth);
    if (!converted) {
      // Skip non-move node (e.g. comment/setup node) and keep descending
      return buildChain(nodes, startIndex + 1, treeChildren, board, boardSize, depth);
    }
    const childNodes = buildChain(
      nodes,
      startIndex + 1,
      treeChildren,
      converted.board,
      boardSize,
      depth + 1
    );
    converted.node.children = childNodes;
    return [converted.node];
  }

  const out = [];
  for (const sub of treeChildren) {
    const built = buildChain(sub.nodes, 0, sub.children, board, boardSize, depth);
    out.push(...built);
  }
  return out;
}

function propagateOutcomes(nodes, playerToMove, anyExplicitMarkers, isMainLineBranch) {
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
      if (!anyExplicitMarkers) {
        node.outcome = onMain ? 'right' : 'wrong';
      } else {
        node.outcome = 'wrong';
      }
      continue;
    }

    const childOutcomes = node.children.map((c) => c.outcome || 'unknown');
    // If next move is by the player, node wins if ANY child wins.
    // If next move is by the opponent, node wins if ANY winning line continues without forcing loss.
    const nextIsPlayer = node.children[0].color === playerToMove;
    if (nextIsPlayer) {
      if (childOutcomes.includes('right')) {
        node.outcome = 'right';
      } else {
        node.outcome = 'wrong';
      }
    } else {
      if (childOutcomes.includes('wrong') && !childOutcomes.includes('right')) {
        node.outcome = 'wrong';
      } else if (childOutcomes.includes('right')) {
        node.outcome = 'right';
      } else {
        node.outcome = 'wrong';
      }
    }
  }
}

function treeHasExplicitMarkers(nodes) {
  for (const node of nodes) {
    if (node.mark === 'right' || node.mark === 'wrong') return true;
    if (node.children && treeHasExplicitMarkers(node.children)) return true;
  }
  return false;
}

function stripTempMarks(nodes) {
  for (const node of nodes) {
    delete node.mark;
    if (node.children && node.children.length > 0) {
      stripTempMarks(node.children);
    }
  }
}

function parsePuzzleFile(filePath, difficulty, relPath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const trees = parseSgfText(raw);
  if (!trees.length || !trees[0].nodes.length) {
    throw new Error('No root node found');
  }

  const rootTree = trees[0];
  const rootProps = rootTree.nodes[0];

  // Parse board size
  let boardSize = 19;
  if (rootProps.SZ && rootProps.SZ[0]) {
    const szMatch = rootProps.SZ[0].trim().match(/^(\d+)(?::(\d+))?$/);
    if (!szMatch) {
      throw new Error(`Invalid board size SZ[${rootProps.SZ[0]}]`);
    }
    const cols = parseInt(szMatch[1], 10);
    const rows = szMatch[2] ? parseInt(szMatch[2], 10) : cols;
    if (cols < 5 || cols > 25 || cols !== rows) {
      throw new Error(`Unsupported board size ${cols}x${rows}`);
    }
    boardSize = cols;
  }

  const blackStones = rootProps.AB ? expandPointList(rootProps.AB, boardSize) : [];
  const whiteStones = rootProps.AW ? expandPointList(rootProps.AW, boardSize) : [];
  if (blackStones.length === 0 && whiteStones.length === 0) {
    throw new Error('Puzzle has no initial AB/AW stones');
  }

  const board = Array.from({ length: boardSize }, () => Array(boardSize).fill(null));
  for (const [x, y] of blackStones) board[y][x] = 'B';
  for (const [x, y] of whiteStones) board[y][x] = 'W';

  const solutionTree = buildChain(
    rootTree.nodes,
    1,
    rootTree.children,
    board,
    boardSize,
    0
  );

  if (solutionTree.length === 0) {
    throw new Error('Puzzle has no valid moves in solution tree');
  }

  // Player to move
  let playerToMove = null;
  if (rootProps.PL && rootProps.PL[0]) {
    const pl = rootProps.PL[0].trim().toUpperCase();
    if (pl === 'B' || pl === 'W') playerToMove = pl;
  }
  if (!playerToMove) {
    playerToMove = solutionTree[0].color || 'B';
  }

  const hasMarkers = treeHasExplicitMarkers(solutionTree);
  propagateOutcomes(solutionTree, playerToMove, hasMarkers, true);
  stripTempMarks(solutionTree);

  const rawRootComment = rootProps.C ? rootProps.C.join('\n').trim() : '';
  const rootComment = rawRootComment
    .replace(/https?:\/\/(?:www\.)?gogameguru\.com\/?\S*/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const baseName = path.basename(filePath, path.extname(filePath));
  let title = rootProps.GN?.[0]?.trim() || baseName.replace(/[-_]+/g, ' ').trim();
  const gggMatch = title.match(/^ggg\s+(easy|intermediate|hard)\s+(\d+)$/i);
  if (gggMatch) {
    const label = gggMatch[1][0].toUpperCase() + gggMatch[1].slice(1).toLowerCase();
    title = `GoGameGuru ${label} #${gggMatch[2]}`;
  }
  const id = `${difficulty}-${relPath
    .replace(/\.sgf$/i, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()}`;

  return {
    id,
    difficulty,
    title,
    source: relPath.replace(/\\/g, '/'),
    boardSize,
    playerToMove,
    comment: rootComment,
    blackStones,
    whiteStones,
    moves: solutionTree,
  };
}

function collectSgfFiles(dir, baseDir = dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSgfFiles(full, baseDir));
    } else if (entry.isFile() && /\.sgf$/i.test(entry.name)) {
      files.push({
        fullPath: full,
        relPath: path.relative(baseDir, full),
      });
    }
  }
  files.sort((a, b) => a.relPath.localeCompare(b.relPath, undefined, { numeric: true }));
  return files;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(SGF_ROOT, { recursive: true });

  const manifest = {
    generatedAt: new Date().toISOString(),
    attribution: {
      source: 'GoGameGuru (Younggil An & David Ormerod)',
      repoUrl: 'https://github.com/gogameguru/go-problems',
      license: 'CC BY-NC-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    },
    difficulties: {},
    totalPuzzles: 0,
    totalSkipped: 0,
  };

  console.log('Fun_with_Tsumego SGF -> JSON build');
  console.log('----------------------------------');

  for (const diff of DIFFICULTIES) {
    const diffDir = path.join(SGF_ROOT, diff);
    fs.mkdirSync(diffDir, { recursive: true });
    const sgfFiles = collectSgfFiles(diffDir);
    const puzzles = [];
    let skipped = 0;

    for (const file of sgfFiles) {
      try {
        const parsed = parsePuzzleFile(file.fullPath, diff, file.relPath);
        puzzles.push(parsed);
      } catch (err) {
        skipped++;
        console.warn(`  [SKIP] ${diff}/${file.relPath}: ${err.message}`);
      }
    }

    const outFile = path.join(OUT_DIR, `${diff}.json`);
    fs.writeFileSync(outFile, JSON.stringify(puzzles, null, 2), 'utf8');

    manifest.difficulties[diff] = {
      count: puzzles.length,
      skipped,
      file: `/puzzles/${diff}.json`,
    };
    manifest.totalPuzzles += puzzles.length;
    manifest.totalSkipped += skipped;

    console.log(
      `  ${diff.padEnd(13)} ${String(puzzles.length).padStart(4)} parsed, ${String(skipped).padStart(3)} skipped -> public/puzzles/${diff}.json`
    );
  }

  const manifestPath = path.join(OUT_DIR, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log('----------------------------------');
  console.log(
    `Total: ${manifest.totalPuzzles} puzzle(s) parsed, ${manifest.totalSkipped} skipped.`
  );
}

main();
