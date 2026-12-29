import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { load } from './lib/register-ts.mjs';
const { convertWeiqiLabPayload, isWeiqiLabPayload } = await load('src/utils/weiqiLabAdapter.ts');
const { parsePackIndex, parsePuzzleArray } = await load('src/utils/puzzlePacks.ts');
const { validatePuzzleSemantics } = await load('src/utils/puzzleValidator.ts');
const { createInitialBoard, playStone } = await load('src/utils/goEngine.ts');
const { PuzzleRunner } = await load('src/components/PuzzleRunner.tsx');
const React = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');

const point = (x, y) => ({ x, y });
const record = {
  schema: 'weiqi-lab.puzzle', schemaVersion: 1, id: 'problem:fixture', version: 1,
  problem: { size: 9, setup: { black: [point(2, 0), point(1, 1)], white: [point(1, 0)] }, toPlay: 'black',
    goal: { kind: 'capture', target: [point(1, 0)] },
    rules: { koRule: 'simple-ko', suicide: 'forbidden', pass: 'forbidden' },
    tree: [
      { id: 'wrong', point: point(3, 3), result: 'failure', main: false, refutation: [point(4, 3), point(5, 3)] },
      { id: 'win', point: point(0, 0), result: 'success', main: false },
      { id: 'continue', point: point(2, 1), result: 'continue', main: true, replies: [
        { id: 'alternate', point: point(4, 4), primary: false, next: [{ id: 'a', point: point(5, 5), result: 'success', main: true }] },
        { id: 'primary', point: point(3, 4), primary: true, next: [{ id: 'b', point: point(6, 5), result: 'success', main: true }] },
      ] },
    ] },
  difficulty: { source: { value: 'beginner' }, rank: null },
  source: { sourceName: 'Native fixture', origin: 'https://example.org/fixture', attribution: 'Original fixture' },
  review: { status: 'draft', publication: 'private' }, validation: { importer: { status: 'valid' }, analysis: { status: 'not-run' } },
};
assert.equal(isWeiqiLabPayload({ records: [record] }), true);
const converted = convertWeiqiLabPayload({ records: [record] });
assert.equal(converted.skipped.length, 0);
const p = converted.puzzles[0];
assert.equal(p.moves[0].x, 2); // main first, even before a terminal success
assert.equal(p.moves[0].children[0].x, 3); // primary reply first
assert.equal(p.moves[0].children.length, 2); // preserve alternative defense
assert.deepEqual(p.moves[2].captures, [[1, 0]]);
assert.equal(p.moves[1].outcome, 'wrong');
assert.equal(p.moves[1].children[0].children[0].color, 'B'); // linear refutation, not sibling replies
assert.equal(p.unlistedMoves, 'uncovered');
assert.equal(p.weiqiLab, record);
assert.equal(p.weiqiLab.validation.analysis.status, 'not-run');
assert.match(p.comment, /Black to capture/);
assert.match(p.comment, /AI verification pending/);
assert.equal(validatePuzzleSemantics(p).valid, true);

function rejects(change, pattern) {
  const invalid = structuredClone(record);
  change(invalid);
  const result = convertWeiqiLabPayload([invalid]);
  assert.equal(result.puzzles.length, 0); // whole-record rejection: never silently prune a branch
  assert.equal(result.skipped.length, 1);
  assert.match(result.skipped[0].reason, pattern);
}
rejects(r => { r.schemaVersion = 2; }, /schema version/);
rejects(r => { r.validation.importer.status = 'quarantined'; }, /quarantined/);
rejects(r => { r.problem.tree[2].replies[1].primary = false; }, /primary/);
rejects(r => { r.problem.tree[0].point = point(2, 0); }, /Illegal native move/);
rejects(r => { r.problem.tree[1].epilogue = [point(4, 4)]; }, /epilogue/);
rejects(r => { r.problem.rules.koRule = 'superko'; }, /Unsupported native rules/);
rejects(r => { r.problem.tree[2].replies[0].next = []; }, /Empty native continuation/);
const white = structuredClone(record);
white.problem.toPlay = 'white';
white.problem.setup = { black: record.problem.setup.white, white: record.problem.setup.black };
const whiteResult = convertWeiqiLabPayload(white);
assert.equal(whiteResult.skipped.length, 0);
assert.equal(whiteResult.puzzles[0].playerToMove, 'W');
assert.equal(whiteResult.puzzles[0].moves[0].children[0].color, 'B');
assert.match(whiteResult.puzzles[0].comment, /White to capture/);

// Installed-corpus regression: replay every branch with Fun's actual Go engine and load the real index.
const raw = JSON.parse(await fs.readFile('public/puzzles/weiqi-lab/puzzles.json', 'utf8'));
const index = parsePackIndex(JSON.parse(await fs.readFile('public/puzzles/manifest.json', 'utf8')));
const pack = index.packs.find(p => p.id === 'weiqi-lab');
assert.equal(pack.count, 619);
const installed = parsePuzzleArray(raw, pack.id);
assert.equal(installed.length, 619);
assert.deepEqual(['easy', 'intermediate', 'hard'].map(d => installed.filter(p => p.difficulty === d).length), [300, 199, 120]);
let solverNodes = 0, replies = 0, refutations = 0;
function compare(nodes, adapted, solver) {
  assert.equal(nodes.length, adapted.length);
  const sorted = [...nodes].sort((a, b) => Number(b.main) - Number(a.main));
  sorted.forEach((n, i) => {
    const a = adapted[i]; solverNodes++;
    assert.deepEqual([a.x, a.y], [n.point.x, n.point.y]);
    assert.equal(a.color, solver);
    assert.equal(a.outcome, n.result === 'failure' ? 'wrong' : 'right');
    if (n.result === 'success') assert.equal(a.children.length, 0);
    if (n.result === 'failure') {
      let line = a.children;
      for (const pt of n.refutation) { refutations++; assert.equal(line.length, 1); assert.deepEqual([line[0].x, line[0].y], [pt.x, pt.y]); line = line[0].children; }
      assert.equal(line.length, 0);
    }
    if (n.result === 'continue') {
      const rs = [...n.replies].sort((a, b) => Number(b.primary) - Number(a.primary));
      assert.equal(a.children.length, rs.length);
      rs.forEach((r, j) => { replies++; const ar = a.children[j]; assert.deepEqual([ar.x, ar.y], [r.point.x, r.point.y]); compare(r.next, ar.children, solver); });
    }
  });
}
for (const puzzle of installed) {
  assert.equal(puzzle.weiqiLab.source.licence, 'CC BY 4.0');
  assert.equal(puzzle.weiqiLab.review.status, 'draft');
  assert.equal(puzzle.aiRank, undefined);
  assert.equal(puzzle.unlistedMoves, 'uncovered');
  assert.equal(validatePuzzleSemantics(puzzle).valid, true);
  compare(puzzle.weiqiLab.problem.tree, puzzle.moves, puzzle.playerToMove);
  // Every puzzle's deterministic accepted line reaches a solver terminal, with legal alternating play.
  let board = createInitialBoard(puzzle), ko = null, cursor = puzzle.moves, color = puzzle.playerToMove, count = 0;
  while (cursor.length) {
    const move = cursor.find(n => n.outcome === 'right');
    assert.ok(move, puzzle.id); assert.equal(move.color, color);
    const result = playStone(board, color, move.x, move.y, ko);
    assert.equal(result.valid, true); board = result.board; ko = result.nextKo;
    if (!move.children.length) assert.equal(move.color, puzzle.playerToMove);
    cursor = move.children; color = color === 'B' ? 'W' : 'B'; assert.ok(++count < 128);
  }
}
assert.deepEqual([solverNodes, replies, refutations], [4208, 844, 2137]);
const html = renderToStaticMarkup(React.createElement(PuzzleRunner, {
  puzzle: installed[0], soundEnabled: false, showCoords: true, onToggleSound() {}, onToggleCoords() {},
}));
assert.match(html, /Unrated \(source level\)/);
assert.match(html, /AI verification pending/);
console.log('Native Weiqi Lab conversion and installed 619-puzzle branch preservation / legality / main-line / renderer checks passed.');
