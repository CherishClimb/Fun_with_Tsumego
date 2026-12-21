// Run with: node scripts/test-rank-scale.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const values = new Map();
globalThis.localStorage = {
  getItem: (k) => values.get(k) ?? null,
  setItem: (k, v) => values.set(k, v),
  removeItem: (k) => values.delete(k),
};

async function loadModule(filePath, replacements = {}) {
  let code = fs.readFileSync(filePath, 'utf8');
  for (const [from, to] of Object.entries(replacements)) {
    code = code.replace(from, to);
  }
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
}

const packScopeUrl = await loadModule('src/utils/packScope.ts');
const rankScaleUrl = await loadModule('src/utils/rankScale.ts', {
  "'./packScope'": `'${packScopeUrl}'`,
});
const pkUrl = await loadModule('src/utils/pkChallenge.ts', {
  "'./rankScale'": `'${rankScaleUrl}'`,
});

const rs = await import(rankScaleUrl);
const pk = await import(pkUrl);

// 1. Rank parsing & formatting
assert.equal(rs.parseRank('30k'), -29);
assert.equal(rs.parseRank('15k'), -14);
assert.equal(rs.parseRank('~10k'), -9);
assert.equal(rs.parseRank('1k'), 0);
assert.equal(rs.parseRank('1d'), 1);
assert.equal(rs.parseRank('~3d+'), 3);
assert.equal(rs.parseRank('9D'), 9);
assert.equal(rs.parseRank('0k'), null);
assert.equal(rs.parseRank('31k'), null);
assert.equal(rs.parseRank('10d'), null);
assert.equal(rs.parseRank('invalid'), null);
assert.equal(rs.parseRank(''), null);

assert.equal(rs.formatRank(-29), '30k');
assert.equal(rs.formatRank(-14), '15k');
assert.equal(rs.formatRank(0), '1k');
assert.equal(rs.formatRank(1), '1d');
assert.equal(rs.formatRank(5), '5d');

// 2. Min/max auto-swap & clamping
assert.deepEqual(rs.normalizeRankRange(3, -10), { minRank: -10, maxRank: 3 });
assert.deepEqual(rs.normalizeRankRange(-100, 100), { minRank: -29, maxRank: 9 });
assert.equal(rs.formatRankRange(rs.DEFAULT_RANK_RANGE), 'All');
assert.equal(rs.formatRankRange({ minRank: -14, maxRank: -9 }), '15k–10k');
assert.equal(rs.formatRankRange({ minRank: -7, maxRank: -7 }), '8k');

// 3. Effective rank: aiRank preferred, safe difficulty fallback when missing/invalid
assert.deepEqual(rs.getEffectiveRank({ aiRank: '~8k', difficulty: 'easy' }), {
  value: -7,
  label: '8k',
  source: 'ai',
});
assert.deepEqual(rs.getEffectiveRank({ aiRank: undefined, difficulty: 'easy' }), {
  value: -11,
  label: '12k',
  source: 'fallback',
});
assert.deepEqual(rs.getEffectiveRank({ aiRank: 'bad', difficulty: 'intermediate' }), {
  value: -6,
  label: '7k',
  source: 'fallback',
});
assert.deepEqual(rs.getEffectiveRank({ difficulty: 'hard' }), {
  value: 0,
  label: '1k',
  source: 'fallback',
});

// 4. Strict range filtering & All preset
const samplePuzzles = [
  { id: 'p1', difficulty: 'easy', aiRank: '~11k' }, // -10
  { id: 'p2', difficulty: 'easy', aiRank: '~10k' }, // -9
  { id: 'p3', difficulty: 'easy', aiRank: '~4k' }, // -3
  { id: 'p4', difficulty: 'intermediate' }, // fallback -6 (7k)
  { id: 'p5', difficulty: 'hard', aiRank: '~1d' }, // 1
  { id: 'p6', difficulty: 'hard', aiRank: '~20k' }, // -19 (outside 15k..5d)
];

assert.deepEqual(
  rs.filterPuzzlesByRankRange(samplePuzzles, rs.DEFAULT_RANK_RANGE).map((p) => p.id),
  ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
);
assert.deepEqual(
  rs.filterPuzzlesByRankRange(samplePuzzles, { minRank: -14, maxRank: -9 }).map((p) => p.id),
  ['p1', 'p2']
);
assert.deepEqual(
  rs.filterPuzzlesByRankRange(samplePuzzles, { minRank: -8, maxRank: -1 }).map((p) => p.id),
  ['p3', 'p4']
);
// Auto-swap works inside filter too
assert.deepEqual(
  rs.filterPuzzlesByRankRange(samplePuzzles, { minRank: 1, maxRank: -3 }).map((p) => p.id),
  ['p3', 'p5']
);

// 5. Leaderboard fairness check
assert.equal(rs.isLeaderboardEligibleRange(rs.DEFAULT_RANK_RANGE), true);
assert.equal(rs.isLeaderboardEligibleRange({ minRank: -14, maxRank: -9 }), false);
assert.equal(rs.isLeaderboardEligibleRange({ minRank: -14, maxRank: 1 }), false);

// 6. Per-mode & per-pack persistence
rs.saveRankRange('rush', { minRank: -8, maxRank: -1 }, 'gogameguru');
rs.saveRankRange('pk', { minRank: -14, maxRank: -9 }, 'gogameguru');
assert.deepEqual(rs.loadSavedRankRange('rush', 'gogameguru'), { minRank: -8, maxRank: -1 });
assert.deepEqual(rs.loadSavedRankRange('pk', 'gogameguru'), { minRank: -14, maxRank: -9 });
assert.deepEqual(rs.loadSavedRankRange('rush', 'other-pack'), rs.DEFAULT_RANK_RANGE);

// 7. PK invite/result payload with rankRange (and backward compat without it)
const inviteWithRange = {
  v: 1,
  id: 'pk-range-1',
  difficulty: 'mix',
  rankRange: { minRank: -8, maxRank: -1 },
  puzzleIds: ['p3', 'p4'],
  creator: { name: 'Mei', solved: 2, total: 2, timeMs: 30000, finishedAt: '2026-12-20T22:00:00.000Z' },
};
const url = pk.buildInviteUrl(inviteWithRange, 'https://tsumegochallenge.curigrove.com/');
const parsed = pk.parseChallengeFromLocation(url.slice(url.indexOf('?')), '');
assert.equal(parsed?.kind, 'invite');
assert.deepEqual(parsed?.payload.rankRange, { minRank: -8, maxRank: -1 });
assert.match(pk.buildInviteMessage(inviteWithRange, url), /9k–2k/);

// Backward compatibility: no rankRange field
const legacyInvite = { ...inviteWithRange };
delete legacyInvite.rankRange;
const legacyUrl = pk.buildInviteUrl(legacyInvite, 'https://tsumegochallenge.curigrove.com/');
assert.equal(pk.parseChallengeFromLocation(legacyUrl.slice(legacyUrl.indexOf('?')), '')?.kind, 'invite');

console.log('Rank scale parsing, fallback, auto-swap, filtering, fairness, persistence, and PK range checks passed.');
