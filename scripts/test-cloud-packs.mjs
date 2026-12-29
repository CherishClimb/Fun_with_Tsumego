import assert from 'node:assert/strict';
import { load } from './lib/register-ts.mjs';

const { isAdminEmailMatch, isAdminUser } = await load('src/services/firebase.ts');
const { splitPuzzlesIntoChunks, reassemblePuzzleChunks, inferPackCategory } = await load('src/services/cloudPacks.ts');

// 1. Admin email matching & strict verified non-anonymous check
assert.equal(isAdminEmailMatch('Owner@Gmail.com', 'owner@gmail.com'), true);
assert.equal(isAdminEmailMatch('  owner@gmail.com ', 'OWNER@gmail.com'), true);
assert.equal(isAdminEmailMatch('other@gmail.com', 'owner@gmail.com'), false);
assert.equal(isAdminEmailMatch('owner@gmail.com', ''), false);
assert.equal(isAdminEmailMatch(null, 'owner@gmail.com'), false);

// Anonymous or unverified users can never be admin
assert.equal(isAdminUser(null), false);
assert.equal(isAdminUser({ isAnonymous: true, email: 'owner@gmail.com', emailVerified: true }), false);
assert.equal(isAdminUser({ isAnonymous: false, email: 'owner@gmail.com', emailVerified: false }), false);

// 2. Chunk splitting & reassembly (keeps every chunk under limits & preserves IDs)
const makePuzzle = (i, padLen = 0) => ({
  id: `p-${i}`,
  localId: `p-${i}`,
  packId: 'old-pack',
  difficulty: i % 2 === 0 ? 'easy' : 'hard',
  title: `Puzzle #${i}`,
  source: 'unit-test',
  boardSize: 9,
  playerToMove: 'B',
  comment: 'x'.repeat(padLen),
  blackStones: [[0, 0]],
  whiteStones: [[1, 0]],
  moves: [{ color: 'B', x: 0, y: 1, outcome: 'right', children: [] }],
});

const many = Array.from({ length: 125 }, (_, i) => makePuzzle(i));
const chunksByCount = splitPuzzlesIntoChunks(many, 350_000, 60);
assert.equal(chunksByCount.length, 3);
assert.deepEqual(
  chunksByCount.map((c) => c.count),
  [60, 60, 5]
);

// Size-limited splitting
const large = Array.from({ length: 10 }, (_, i) => makePuzzle(i, 1200));
const chunksBySize = splitPuzzlesIntoChunks(large, 4000, 60);
assert.ok(chunksBySize.length >= 4);
assert.ok(chunksBySize.every((c) => c.itemsJson.length <= 4000));

// Reassembly (even out of order) scopes IDs properly & applies unlistedMoves
const reassembled = reassemblePuzzleChunks([...chunksByCount].reverse(), 'weiqi-cloud', 'uncovered');
assert.equal(reassembled.length, 125);
assert.equal(reassembled[0].id, 'weiqi-cloud:p-0');
assert.equal(reassembled[0].localId, 'p-0');
assert.equal(reassembled[0].packId, 'weiqi-cloud');
assert.equal(reassembled[0].unlistedMoves, 'uncovered');
assert.equal(reassembled[124].id, 'weiqi-cloud:p-124');

// Single puzzle exceeding max chunk size fails loudly
assert.throws(() => splitPuzzlesIntoChunks([makePuzzle(0, 5000)], 2000, 60), /exceeds/);

// 3. Pack category inference (Life & Death default, Guanzipu / Endgame auto-categorized)
assert.equal(inferPackCategory({ id: 'gogameguru', title: 'GoGameGuru' }), 'life-and-death');
assert.equal(inferPackCategory({ id: 'guanzipu', title: 'Guanzipu' }), 'endgame');
assert.equal(inferPackCategory({ id: 'custom-1', title: '官子谱' }), 'endgame');
assert.equal(inferPackCategory({ id: 'custom-2', title: 'My Set', category: 'endgame' }), 'endgame');
assert.equal(inferPackCategory({ id: 'guanzipu', title: 'Guanzipu', category: 'life-and-death' }), 'life-and-death');

console.log('Cloud pack chunking, reassembly, runtime ID scoping, category inference, and admin auth checks passed.');
