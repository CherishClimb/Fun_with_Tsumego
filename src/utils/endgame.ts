import { parseSgfText, sgfCoordToXY, type SgfGameTree } from './sgfParser';
import { cloneBoard, createEmptyBoard, formatCoord, playStone } from './goEngine';
import type { BoardGrid, Color, Point } from './types';

export interface LessonMove { color: Color; point: Point | null; comment: string }
export interface EndgameExample {
  id: string;
  diagram: number;
  board: BoardGrid;
  color: Color;
  point: Point;
  points: number;
  qualifier: 'exact' | 'over' | 'at-least';
  tempo: 'sente' | 'gote' | 'unspecified';
  sourceComment: string;
  coordinateNote: string;
  line: LessonMove[];
}
export interface EndgameCollection {
  id: string;
  version: 1;
  title: string;
  source: string;
  attribution: string;
  examples: EndgameExample[];
  warnings: string[];
}
export interface EndgameComparison { id: string; examples: EndgameExample[]; bestIds: string[] }
type Props = Record<string, string[]>;
type Node = { props: Props; children: Node[] };

function treeNode(tree: SgfGameTree): Node {
  let children = tree.children.map(treeNode);
  for (let i = tree.nodes.length - 1; i >= 0; i--) children = [{ props: tree.nodes[i], children }];
  if (children.length !== 1) throw new Error('Empty or ambiguous SGF tree.');
  return children[0];
}
function moveOf(props: Props): LessonMove | null {
  const color: Color | null = props.B ? 'B' : props.W ? 'W' : null;
  if (!color) return null;
  const raw = props[color][0];
  const point = raw ? sgfCoordToXY(raw, 19) : null;
  if (raw && !point) throw new Error(`Invalid SGF move: ${raw}`);
  return { color, point, comment: props.C?.[0] ?? '' };
}
function mainLine(node: Node): LessonMove[] {
  const line: LessonMove[] = [];
  let next: Node | undefined = node;
  while (next && line.length < 80) {
    const move = moveOf(next.props);
    if (move) line.push(move);
    next = next.children[0];
  }
  return line;
}

export function valueLabel(example: EndgameExample): string {
  const value = example.qualifier === 'over' ? `Just over ${example.points}`
    : example.qualifier === 'at-least' ? `At least ${example.points}` : String(example.points);
  return `${value} points · ${example.tempo === 'unspecified' ? 'tempo not specified' : example.tempo}`;
}

/** Use lecture annotations as an answer key, never infer correctness from branch order. */
export function importEndgameSgf(text: string, filename: string): EndgameCollection {
  if (text.length > 1_000_000) throw new Error('Please use a lesson SGF smaller than 1 MB.');
  const trees = parseSgfText(text);
  if (trees.length !== 1) throw new Error('Import one lecture SGF at a time.');
  const root = treeNode(trees[0]);
  if (root.props.SZ?.[0] !== '19') throw new Error('Endgame lessons currently support 19×19 SGFs.');
  const comment = root.props.C?.[0] ?? '';
  const examples: EndgameExample[] = [];
  const warnings: string[] = [];
  let diagram = 0;
  let visited = 0;
  function walk(node: Node, initial: BoardGrid, scene: number,
    previous?: { node: Node; before: BoardGrid; move: LessonMove }) {
    if (++visited > 5000) throw new Error('This lecture has too many variations.');
    let board = cloneBoard(initial);
    if (node.props.AB || node.props.AW) scene = ++diagram;
    for (const [property, color] of [['AE', null], ['AB', 'B'], ['AW', 'W']] as const) {
      for (const raw of node.props[property] ?? []) {
        const point = sgfCoordToXY(raw, 19);
        if (!point) throw new Error(`Unsupported setup coordinate: ${raw}`);
        board[point[1]][point[0]] = color;
      }
    }
    const before = cloneBoard(board);
    const move = moveOf(node.props);
    const annotation = (node.props.C?.[0] ?? '').replace(/\s+/g, ' ').trim();
    const owner = annotation.match(/^(?:so\s+|thus\s+)?(black|white)\b/i)?.[1]?.toLowerCase();
    const value = annotation.match(/(?:(little more than|at least|little more)\s+)?(?:gote\s+|sente\s+)?(\d+(?:\.\d+)?)\s+points?\b/i);
    const annotationColor: Color | undefined = owner === 'black' ? 'B' : owner === 'white' ? 'W' : undefined;
    const target = annotationColor && move?.color === annotationColor ? { node, before, move }
      : annotationColor && previous?.move.color === annotationColor ? previous : undefined;
    if (target?.move.point && value && scene) {
      const points = Number(value[2]);
      const qualifier = /at least/i.test(value[1] ?? '') ? 'at-least'
        : /little more/i.test(value[1] ?? '') ? 'over' : 'exact';
      const firstTempo = annotation.split(/against/i)[0].match(/\b(sente|gote)\b/i)?.[1]?.toLowerCase();
      const tempo = firstTempo === 'sente' ? 'sente' : firstTempo === 'gote' ? 'gote' : 'unspecified';
      const sgfCoordinate = formatCoord(...target.move.point, 19);
      const writtenCoordinate = annotation.match(/\b[A-HJ-T](?:1[0-9]|[1-9])\b/i)?.[0]?.toUpperCase();
      const coordinateNote = writtenCoordinate && writtenCoordinate !== sgfCoordinate
        ? `The comment says ${writtenCoordinate}; the SGF move is ${sgfCoordinate}. Board coordinates follow the SGF.` : '';
      const line = mainLine(target.node);
      let replay = cloneBoard(target.before);
      let ko: Point | null = null;
      let valid = true;
      for (const step of line) {
        if (!step.point) { ko = null; continue; }
        const result = playStone(replay, step.color, ...step.point, ko);
        if (!result.valid) { valid = false; break; }
        replay = result.board;
        ko = result.nextKo;
      }
      if (valid) examples.push({ id: `example-${examples.length + 1}`, diagram: scene,
        board: target.before, color: target.move.color, point: target.move.point,
        points, qualifier, tempo, sourceComment: annotation, coordinateNote, line });
      else warnings.push(`Skipped an illegal recorded continuation near ${sgfCoordinate}.`);
    }
    if (move?.point) {
      const result = playStone(board, move.color, ...move.point, null);
      if (!result.valid) { warnings.push('Skipped an illegal SGF variation.'); return; }
      board = result.board;
    }
    const prior = move ? { node, before, move } : previous;
    for (const child of node.children) walk(child, board, scene, prior);
  }
  walk(root, createEmptyBoard(19), 0);
  if (!examples.length) throw new Error('No annotated point-value examples found. Use an endgame lecture with Black/White point-value comments.');
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return { id: `lesson-${hash >>> 0}`, version: 1, title: comment.split(/\r?\n/)[0] || filename,
    source: filename, attribution: comment.split(/Teachers\s*:/i)[1]?.trim() || 'Source: ' + filename,
    examples, warnings };
}

export function comparisonsFor(collection: EndgameCollection): EndgameComparison[] {
  const groups = new Map<string, EndgameExample[]>();
  for (const example of collection.examples) {
    // Equal tempo only. Approximate bounds cannot safely be sorted as exact values.
    if (example.tempo !== 'gote' || example.qualifier !== 'exact' || example.coordinateNote) continue;
    const key = JSON.stringify([example.board, example.color]);
    const group = groups.get(key) ?? [];
    if (!group.some(p => p.point.join() === example.point.join())) group.push(example);
    groups.set(key, group);
  }
  return [...groups.values()].filter(group => group.length >= 2).map((group, index) => {
    const examples = group.slice(0, 3);
    const best = Math.max(...examples.map(p => p.points));
    return { id: `compare-${index + 1}`, examples, bestIds: examples.filter(p => p.points === best).map(p => p.id) };
  });
}

export const ENDGAME_KEY = 'fun_with_tsumego_personal_endgame_v1';
export const ENDGAME_PROGRESS_KEY = 'fun_with_tsumego_endgame_progress_v1';
export function loadEndgame(): EndgameCollection | null {
  try {
    const source = JSON.parse(localStorage.getItem(ENDGAME_KEY) ?? 'null');
    return source && typeof source.sgf === 'string' && typeof source.filename === 'string'
      ? importEndgameSgf(source.sgf, source.filename) : null;
  } catch { return null; }
}
