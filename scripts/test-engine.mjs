import assert from 'node:assert/strict';
import { load } from './lib/register-ts.mjs';

const { parseSgfToPuzzle } = await load('src/utils/sgfParser.ts');
const { validatePuzzleSemantics } = await load('src/utils/puzzleValidator.ts');
const { isWeiqiLabPayload, convertWeiqiLabPayload } = await load('src/utils/weiqiLabAdapter.ts');
const {
  saveCustomPack,
  listCustomPacks,
  loadCustomPackData,
  deleteCustomPack,
  buildManifestSnippet,
  stripRuntimeFieldsForExport,
  slugifyPackId,
} = await load('src/utils/customPacks.ts');

// Mock localStorage for customPacks fallback in Node
const lsData = new Map();
globalThis.localStorage = {
  getItem: (k) => lsData.get(k) ?? null,
  setItem: (k, v) => lsData.set(k, String(v)),
  removeItem: (k) => lsData.delete(k),
};

// 1. SGF parser (BOM, escapes, capture, RIGHT/WRONG branches)
const sampleSgf = `\uFEFF(;FF[4]GM[1]SZ[9]GN[Capture Demo]PL[B]AB[ca][bb]AW[ba]C[Black to capture \\(easy\\).]
  (;B[aa]C[RIGHT! Captured the white stone.])
  (;B[cb]C[WRONG, white escapes.];W[aa]))`;
const { puzzle: sgfPuzzle, warnings: sgfWarnings } = parseSgfToPuzzle(sampleSgf, {
  sourceName: 'capture-demo.sgf',
  difficulty: 'easy',
});
assert.equal(sgfWarnings.length, 0);
assert.equal(sgfPuzzle.boardSize, 9);
assert.equal(sgfPuzzle.title, 'Capture Demo');
assert.equal(sgfPuzzle.moves.length, 2);
assert.equal(sgfPuzzle.moves[0].outcome, 'right');
assert.equal(sgfPuzzle.moves[0].captures?.length, 1);
assert.deepEqual(sgfPuzzle.moves[0].captures?.[0], [1, 0]);
assert.equal(sgfPuzzle.moves[1].outcome, 'wrong');

// Malformed SGF throws clearly
assert.throws(() => parseSgfToPuzzle('(;FF[4]SZ[9]', { sourceName: 'broken.sgf', difficulty: 'easy' }));
assert.throws(() => parseSgfToPuzzle('(;FF[4]SZ[9];B[aa])', { sourceName: 'empty.sgf', difficulty: 'easy' }));

// 2. Semantic Go-rules validator
const validCheck = validatePuzzleSemantics(sgfPuzzle);
assert.equal(validCheck.valid, true);
assert.equal(validCheck.stats.winningLeaves, 1);
assert.equal(validCheck.stats.wrongLeaves, 1);

// Illegal occupied move fails
const occupiedBad = {
  ...sgfPuzzle,
  moves: [{ color: 'B', x: 1, y: 0, outcome: 'right', children: [] }],
};
const occupiedRes = validatePuzzleSemantics(occupiedBad);
assert.equal(occupiedRes.valid, false);
assert.match(occupiedRes.errors[0], /occupied/);

// Illegal suicide move fails
const suicideBad = {
  id: 'suicide-1',
  difficulty: 'easy',
  title: 'Suicide test',
  source: 'test',
  boardSize: 9,
  playerToMove: 'B',
  comment: '',
  blackStones: [],
  whiteStones: [[1, 0], [0, 1]],
  moves: [{ color: 'B', x: 0, y: 0, outcome: 'right', children: [] }],
};
const suicideRes = validatePuzzleSemantics(suicideBad);
assert.equal(suicideRes.valid, false);
assert.match(suicideRes.errors[0], /suicide/);

// Illegal ko recapture fails
const koBad = {
  id: 'ko-1',
  difficulty: 'hard',
  title: 'Ko test',
  source: 'test',
  boardSize: 9,
  playerToMove: 'B',
  comment: '',
  blackStones: [[0, 1], [1, 0], [1, 2]],
  whiteStones: [[2, 0], [3, 1], [2, 2], [1, 1]],
  moves: [
    {
      color: 'B',
      x: 2,
      y: 1,
      children: [{ color: 'W', x: 1, y: 1, outcome: 'right', children: [] }],
    },
  ],
};
const koRes = validatePuzzleSemantics(koBad);
assert.equal(koRes.valid, false);
assert.match(koRes.errors[0], /ko/);

// Missing winning move fails
const noWin = {
  ...sgfPuzzle,
  moves: [{ color: 'B', x: 0, y: 0, outcome: 'wrong', children: [] }],
};
const noWinRes = validatePuzzleSemantics(noWin);
assert.equal(noWinRes.valid, false);
assert.match(noWinRes.errors[0], /winning move/);

// Winning ancestor with explanatory continuation comment leaf is valid (like seki/miai notes)
const ancestorWin = {
  ...sgfPuzzle,
  moves: [
    {
      color: 'B',
      x: 0,
      y: 0,
      outcome: 'right',
      children: [{ color: 'W', x: 5, y: 5, outcome: 'wrong', comment: 'Note: already alive.', children: [] }],
    },
  ],
};
const ancestorWinRes = validatePuzzleSemantics(ancestorWin);
assert.equal(ancestorWinRes.valid, true);
assert.equal(ancestorWinRes.stats.winningNodes, 1);

// Capture mismatch & duplicate sibling & non-alternation trigger warnings
const noisy = {
  ...sgfPuzzle,
  moves: [
    {
      color: 'B',
      x: 0,
      y: 0,
      outcome: 'right',
      captures: [],
      children: [{ color: 'B', x: 5, y: 5, outcome: 'right', children: [] }],
    },
    { color: 'B', x: 0, y: 0, outcome: 'right', children: [] },
  ],
};
const noisyRes = validatePuzzleSemantics(noisy);
assert.equal(noisyRes.valid, true);
assert.ok(noisyRes.warnings.some((w) => w.includes('Capture list mismatch')));
assert.ok(noisyRes.warnings.some((w) => w.includes('Non-alternating')));
assert.ok(noisyRes.warnings.some((w) => w.includes('Duplicate sibling')));

// 3. Weiqi Lab adapter
const wlBundle = {
  puzzles: [
    {
      schema: 'weiqi-lab.puzzle',
      id: 'wl_cap_01',
      difficulty: 'beginner',
      problem: { size: 9, title: 'Capture Corner', goal: 'Capture the White stone' },
      setup: { black: [[2, 0], [1, 1]], white: [[1, 0]] },
      toPlay: 'B',
      reviewStatus: 'verified',
      branches: [
        { at: [2, 1], verdict: 'incorrect', note: 'Wrong move', refutation: { at: [0, 0], verdict: 'wrong' } },
        { at: [0, 0], verdict: 'correct', note: 'Clean capture' },
      ],
    },
    { schema: 'weiqi-lab.puzzle', id: 'wl_bad', problem: { size: 9 }, setup: { black: [], white: [] }, branches: [] },
  ],
};
assert.equal(isWeiqiLabPayload(wlBundle), true);
const wlConv = convertWeiqiLabPayload(wlBundle, { sourceLabel: 'weiqi-lab-test.json' });
assert.equal(wlConv.puzzles.length, 1);
assert.equal(wlConv.skipped.length, 1);
assert.equal(wlConv.puzzles[0].unlistedMoves, 'uncovered');
assert.equal(wlConv.puzzles[0].difficulty, 'easy');
assert.equal(wlConv.puzzles[0].moves[0].outcome, 'right'); // sorted first deterministically
assert.equal(wlConv.puzzles[0].moves[0].captures?.length, 1);
assert.match(wlConv.puzzles[0].comment, /Goal: Capture the White stone/);
assert.match(wlConv.puzzles[0].comment, /Review: verified/);
assert.equal(validatePuzzleSemantics(wlConv.puzzles[0]).valid, true);

// 4. Custom pack local storage round-trip
assert.equal(slugifyPackId('  My Weiqi Lab Pack!  '), 'my-weiqi-lab-pack');
const savedMeta = await saveCustomPack(
  {
    id: 'test-pack',
    title: 'Test Pack',
    license: 'CC BY 4.0',
    count: 1,
    path: '/puzzles/test-pack.json',
    unlistedMoves: 'uncovered',
    attribution: { source: 'Local test' },
  },
  wlConv.puzzles
);
assert.equal(savedMeta.storage, 'local');
const listed = await listCustomPacks();
assert.equal(listed.length, 1);
assert.equal(listed[0].id, 'test-pack');
const loaded = await loadCustomPackData(savedMeta);
assert.equal(loaded.all.length, 1);
assert.equal(loaded.all[0].id, 'test-pack:wl-cap-01');
assert.equal(loaded.all[0].localId, 'wl-cap-01');
const exported = stripRuntimeFieldsForExport(loaded.all);
assert.equal(exported[0].id, 'wl-cap-01');
assert.equal('packId' in exported[0], false);
const snippet = JSON.parse(buildManifestSnippet(savedMeta, 1));
assert.equal(snippet.id, 'test-pack');
assert.equal(snippet.count, 1);
await deleteCustomPack('test-pack');
assert.equal((await listCustomPacks()).length, 0);

console.log('Shared SGF parser, Go semantic validator, Weiqi Lab adapter, and local custom pack store checks passed.');
