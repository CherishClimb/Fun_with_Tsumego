import assert from 'node:assert/strict';
import { load } from './lib/register-ts.mjs';

const ls = new Map();
globalThis.localStorage = {
  getItem: (k) => ls.get(k) ?? null,
  setItem: (k, v) => ls.set(k, String(v)),
  removeItem: (k) => ls.delete(k),
};

const {
  PK_INVITE_TTL_MS,
  createLiveChallenge,
  getLiveChallenge,
  acceptLiveChallenge,
  submitChallengeResult,
  isChallengeExpired,
  formatExpiryCountdown,
  buildLiveChallengeInviteUrl,
  parseLiveChallengeIdFromLocation,
  selectSeededPuzzles,
  saveLeaderboardEntry,
  fetchLeaderboard,
  sortLeaderboardEntries,
} = await load('src/services/pkService.ts');

// 1. Exact 3-minute TTL & countdown formatting
assert.equal(PK_INVITE_TTL_MS, 3 * 60 * 1000);
assert.equal(formatExpiryCountdown(180_000), '3:00');
assert.equal(formatExpiryCountdown(65_000), '1:05');
assert.equal(formatExpiryCountdown(0), '0:00');

// 2. Invite URL round-trip (?pk=<challengeId>)
const url = buildLiveChallengeInviteUrl('pkabc12345', 'https://tsumegochallenge.curigrove.com/');
assert.equal(url, 'https://tsumegochallenge.curigrove.com/?pk=pkabc12345');
assert.equal(parseLiveChallengeIdFromLocation('?pk=pkabc12345'), 'pkabc12345');
assert.equal(parseLiveChallengeIdFromLocation('?pk=pkabc12345.'), 'pkabc12345');
assert.equal(parseLiveChallengeIdFromLocation('?p=legacy'), null);

// 3. Deterministic seeded puzzle selection
const fakePool = Array.from({ length: 20 }, (_, i) => ({ id: `p${String(i).padStart(2, '0')}` }));
const seqA = selectSeededPuzzles(fakePool, 5, 42).map((p) => p.id);
const seqB = selectSeededPuzzles(fakePool, 5, 42).map((p) => p.id);
const seqC = selectSeededPuzzles(fakePool, 5, 99).map((p) => p.id);
assert.deepEqual(seqA, seqB);
assert.equal(seqA.length, 5);
assert.notDeepEqual(seqA, seqC);

// 4. Local fallback lifecycle: create -> accept -> submit both results -> completed
const created = await createLiveChallenge({
  creatorName: 'Mei',
  packId: 'gogameguru',
  difficulty: 'mix',
  rankRange: { minRank: -14, maxRank: 1 },
  puzzleCount: 10,
  timeLimitSec: 180,
  seed: 12345,
});
assert.equal(created.status, 'waiting');
assert.equal(created.backend, 'local');
assert.equal(created.expiresAt - created.createdAt, 180_000);
assert.equal(created.rankRange, '15k–1d');

const fetched = await getLiveChallenge(created.id);
assert.ok(fetched);
assert.equal(fetched.seed, 12345);

const accepted = await acceptLiveChallenge(created.id, 'Ken');
assert.equal(accepted.ok, true);
assert.equal(accepted.challenge?.status, 'accepted');
assert.equal(accepted.challenge?.opponentName, 'Ken');

const afterCreator = await submitChallengeResult(created.id, {
  playerId: 'creator-uid',
  name: 'Mei',
  score: 12,
  correctCount: 8,
  timeUsedSec: 112.4,
});
assert.equal(afterCreator?.status, 'accepted');
assert.equal(afterCreator?.results.length, 1);

const afterOpponent = await submitChallengeResult(created.id, {
  playerId: 'opponent-uid',
  name: 'Ken',
  score: 12,
  correctCount: 8,
  timeUsedSec: 98.2,
});
assert.equal(afterOpponent?.status, 'completed');
assert.equal(afterOpponent?.results.length, 2);

// 5. Expiration check marks waiting challenge as expired & blocks accept
const expiredCandidate = await createLiveChallenge({
  creatorName: 'Alice',
  packId: 'gogameguru',
  rankRange: '15k–10k',
  puzzleCount: 5,
  timeLimitSec: 60,
});
assert.equal(isChallengeExpired(expiredCandidate, expiredCandidate.expiresAt + 1000), true);
const rawAll = JSON.parse(ls.get('fun_with_tsumego_live_challenges_v1'));
rawAll[expiredCandidate.id].expiresAt = Date.now() - 1000;
ls.set('fun_with_tsumego_live_challenges_v1', JSON.stringify(rawAll));
const rejected = await acceptLiveChallenge(expiredCandidate.id, 'Bob');
assert.equal(rejected.ok, false);
assert.equal(rejected.reason, 'expired');
assert.equal(rejected.challenge?.status, 'expired');

// 6. Leaderboard save, fetch, and sorting (score desc -> correct desc -> time asc)
await saveLeaderboardEntry({ name: 'Slow', packId: 'gogameguru', score: 15, correctCount: 5, totalCount: 5, timeUsedSec: 120 });
await saveLeaderboardEntry({ name: 'Fast', packId: 'gogameguru', score: 15, correctCount: 5, totalCount: 5, timeUsedSec: 80 });
await saveLeaderboardEntry({ name: 'Top', packId: 'gogameguru', score: 20, correctCount: 6, totalCount: 6, timeUsedSec: 140 });
const lb = await fetchLeaderboard('gogameguru', 10);
assert.equal(lb.source, 'local');
assert.deepEqual(
  lb.entries.map((e) => e.name),
  ['Top', 'Fast', 'Slow']
);
assert.equal(sortLeaderboardEntries(lb.entries)[0].name, 'Top');

console.log('Live PK service (3-min TTL, seeded set, accept/complete/expire, ?pk= URL, leaderboard) checks passed.');
