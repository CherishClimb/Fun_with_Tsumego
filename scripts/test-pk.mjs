// Run with: node scripts/test-pk.mjs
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
const pk = await import(pkUrl);

// 1. UTF-8 / Chinese nickname compact ?p= invite link round-trip
const invite = {
  v: 1,
  id: 'match-abc123',
  difficulty: 'easy',
  timeLimitSec: 180,
  puzzleIds: ['easy-ggg-easy-01', 'easy-ggg-easy-02', 'easy-ggg-easy-03'],
  creatorName: '围棋高手',
  creator: {
    name: '围棋高手',
    solved: 2,
    total: 3,
    points: 2,
    timeMs: 45200,
    finishedAt: '2026-12-20T22:00:00.000Z',
  },
};
const inviteUrl = pk.buildInviteUrl(invite, 'https://tsumegochallenge.curigrove.com/');
assert.ok(inviteUrl.includes('?p='), 'Expected compact ?p= query URL for WeChat safety');
assert.ok(inviteUrl.length < 220, `Expected compact URL (<220 chars), got ${inviteUrl.length}`);
const inviteSearch = inviteUrl.slice(inviteUrl.indexOf('?'));
const parsedInvite = pk.parseChallengeFromLocation(inviteSearch, '');
assert.equal(parsedInvite?.kind, 'invite');
assert.deepEqual(parsedInvite?.payload, invite);
// Trailing Chinese/English punctuation glued by WeChat auto-linker
assert.equal(pk.parseChallengeFromLocation(`${inviteSearch}。！`, '')?.kind, 'invite');

// 2. Result ?pr= link round-trip + legacy #pk= backward compat
const resultPayload = {
  ...invite,
  opponent: {
    name: 'Alex',
    solved: 3,
    total: 3,
    points: 3,
    timeMs: 60000,
    finishedAt: '2026-12-20T22:10:00.000Z',
  },
};
const resultUrl = pk.buildResultUrl(resultPayload, 'https://tsumegochallenge.curigrove.com/');
assert.ok(resultUrl.includes('?pr='));
const parsedResult = pk.parseChallengeFromLocation(resultUrl.slice(resultUrl.indexOf('?')), '');
assert.equal(parsedResult?.kind, 'result');
assert.deepEqual(parsedResult?.payload, resultPayload);

const legacyHash = `#pk=${pk.encodeBase64Url(invite)}`;
assert.equal(pk.parseChallengeFromLocation('', legacyHash)?.kind, 'invite');

// 3. Reject malformed hashes gracefully
assert.equal(pk.parseChallengeHash('#pk=not-valid-base64!!!'), null);
assert.equal(pk.parseChallengeHash('#pkr=' + pk.encodeBase64Url({ v: 2 })), null);
assert.equal(pk.parseChallengeHash('#other=1'), null);

// 4. Winner judgment (solved count first, time tie-break, draw)
assert.deepEqual(pk.judgePkMatch(invite.creator, resultPayload.opponent), {
  creatorOutcome: 'loss',
  opponentOutcome: 'win',
});
assert.deepEqual(
  pk.judgePkMatch(invite.creator, { ...invite.creator, timeMs: 40000 }),
  { creatorOutcome: 'loss', opponentOutcome: 'win' }
);
assert.deepEqual(pk.judgePkMatch(invite.creator, invite.creator), {
  creatorOutcome: 'draw',
  opponentOutcome: 'draw',
});

// 5. Share URLs
const wa = pk.buildWhatsAppUrl(pk.buildInviteMessage(invite, inviteUrl));
assert.ok(wa.startsWith('https://wa.me/?text='));
const em = pk.buildEmailUrl('Go PK!', pk.buildInviteMessage(invite, inviteUrl));
assert.ok(em.startsWith('mailto:?subject=Go%20PK!&body='));

// 6. Store, pending return popup queue, and prize collection
let store = pk.loadPkStore();
store = pk.recordCreatedChallenge(store, invite);
assert.equal(store.matches.length, 1);
assert.equal(store.pendingPopupIds.length, 0);

const winRes = pk.recordResolvedMatch(store, resultPayload, 'opponent', true);
assert.equal(winRes.record.outcome, 'win');
assert.ok(winRes.record.prizeId);
assert.deepEqual(winRes.store.pendingPopupIds, ['match-abc123']);
assert.deepEqual(winRes.store.prizesEarned, ['match-abc123']);

store = pk.dismissPendingPopup(winRes.store, 'match-abc123');
assert.equal(store.pendingPopupIds.length, 0);
assert.equal(pk.loadPkStore().prizesEarned.length, 1);

// 7. Create-before-play flow: invite with creatorName only -> opponent plays first -> creator finishes second
const unplayedInvite = {
  v: 1,
  id: 'create-first-1',
  difficulty: 'easy',
  puzzleIds: ['easy-ggg-easy-01', 'easy-ggg-easy-02'],
  creatorName: 'Mei',
};
const unplayedUrl = pk.buildInviteUrl(unplayedInvite, 'https://tsumegochallenge.curigrove.com/');
assert.ok(unplayedUrl.length < 150, `Expected ultra-short unplayed invite (<150 chars), got ${unplayedUrl.length}`);
const parsedUnplayed = pk.parseChallengeFromLocation(unplayedUrl.slice(unplayedUrl.indexOf('?')), '');
assert.equal(parsedUnplayed?.kind, 'invite');
assert.equal(parsedUnplayed?.payload.creatorName, 'Mei');
assert.equal(parsedUnplayed?.payload.creator, undefined);
assert.match(pk.buildInviteMessage(unplayedInvite, unplayedUrl), /Mei invited you to PK tsumego/);
assert.match(pk.buildInviteMessage(unplayedInvite, unplayedUrl), /Click the link to accept the challenge/);

let s2 = pk.recordCreatedChallenge({ matches: [], pendingPopupIds: [], prizesEarned: [] }, unplayedInvite);
const oppOnlyResult = {
  ...unplayedInvite,
  opponent: { name: 'Ken', solved: 1, total: 2, timeMs: 30000, finishedAt: '2026-12-21T08:00:00.000Z' },
};
const pkrUrl = pk.buildResultUrl(oppOnlyResult, 'https://tsumegochallenge.curigrove.com/');
assert.equal(pk.parseChallengeFromLocation(pkrUrl.slice(pkrUrl.indexOf('?')), '')?.kind, 'result');
// Opponent result arrives before creator plays
const arrivedEarly = pk.recordResolvedMatch(s2, oppOnlyResult, 'creator', true);
assert.equal(arrivedEarly.record.outcome, undefined);
assert.equal(arrivedEarly.store.pendingPopupIds.length, 0);
// Now creator finishes -> resolves immediately & queues winner popup!
const creatorDone = pk.recordCreatorFinished(arrivedEarly.store, {
  ...unplayedInvite,
  creator: { name: 'Mei', solved: 2, total: 2, timeMs: 25000, finishedAt: '2026-12-21T08:05:00.000Z' },
});
assert.equal(creatorDone.resolved, true);
assert.equal(creatorDone.record.outcome, 'win');
assert.deepEqual(creatorDone.store.pendingPopupIds, ['create-first-1']);
assert.deepEqual(pk.getTrophyStats(creatorDone.store), {
  totalTrophies: 1,
  wins: 1,
  losses: 0,
  draws: 0,
  uniquePrizes: 1,
});

// 8. Time control (Lightning 60s / Fast 180s / Thinker 300s), weighted points, and Give Up forfeit
const timedInvite = {
  v: 1,
  id: 'timed-1',
  difficulty: 'mix',
  timeLimitSec: 60,
  puzzleIds: ['easy-ggg-easy-01', 'hard-ggg-hard-01'],
  creatorName: 'Mei',
  creator: { name: 'Mei', solved: 1, total: 2, points: 5, timeMs: 30000, finishedAt: '2026-12-21T09:00:00.000Z' },
};
const timedUrl = pk.buildInviteUrl(timedInvite, 'https://tsumegochallenge.curigrove.com/');
const timedParsed = pk.parseChallengeFromLocation(timedUrl.slice(timedUrl.indexOf('?')), '');
assert.equal(timedParsed?.payload.timeLimitSec, 60);
assert.equal(timedParsed?.payload.creator?.points, 5);
assert.match(pk.buildInviteMessage(timedInvite, timedUrl), /Lightning \(1 min\)/);
assert.match(pk.buildInviteMessage(timedInvite, timedUrl), /5 pts/);

// Higher points beats more easy solves
const opponentEasy = { name: 'Ken', solved: 2, total: 2, points: 2, timeMs: 10000, finishedAt: '2026-12-21T09:05:00.000Z' };
assert.deepEqual(pk.judgePkMatch(timedInvite.creator, opponentEasy), {
  creatorOutcome: 'win',
  opponentOutcome: 'loss',
});

// Forfeit (gaveUp) loses automatically regardless of points
const gaveUpResult = { name: 'Mei', solved: 2, total: 2, points: 10, gaveUp: true, timeMs: 15000, finishedAt: '2026-12-21T09:05:00.000Z' };
const stayedResult = { name: 'Ken', solved: 0, total: 2, points: 0, timeMs: 60000, finishedAt: '2026-12-21T09:06:00.000Z' };
assert.deepEqual(pk.judgePkMatch(gaveUpResult, stayedResult), {
  creatorOutcome: 'loss',
  opponentOutcome: 'win',
});
const forfeitUrl = pk.buildResultUrl({ ...timedInvite, timeLimitSec: 300, creator: gaveUpResult, opponent: stayedResult }, 'https://tsumegochallenge.curigrove.com/');
const forfeitParsed = pk.parseChallengeFromLocation(forfeitUrl.slice(forfeitUrl.indexOf('?')), '');
assert.equal(forfeitParsed?.payload.timeLimitSec, 300);
assert.equal(forfeitParsed?.payload.creator?.gaveUp, true);

// 9. Delete / clear PK matches only removes creator-owned matches & preserves earned trophies
const storeWithCreatorAndInvite = pk.recordResolvedMatch(
  pk.recordCreatedChallenge(creatorDone.store, {
    ...unplayedInvite,
    id: 'create-second-2',
  }),
  {
    ...unplayedInvite,
    id: 'invited-match-3',
    opponent: { name: 'Ken', solved: 1, total: 2, timeMs: 30000, finishedAt: '2026-12-21T08:10:00.000Z' },
  },
  'opponent',
  false
).store;
assert.equal(storeWithCreatorAndInvite.matches.length, 3);

// Deleting an invited (opponent) match is ignored
const afterDeleteInvited = pk.deletePkMatch(storeWithCreatorAndInvite, 'invited-match-3');
assert.equal(afterDeleteInvited.matches.length, 3);

// Deleting a creator match removes it and its pending popup, preserving trophies and other rows
const afterDeleteOne = pk.deletePkMatch(storeWithCreatorAndInvite, 'create-first-1');
assert.deepEqual(
  afterDeleteOne.matches.map((m) => m.id),
  ['invited-match-3', 'create-second-2']
);
assert.deepEqual(afterDeleteOne.pendingPopupIds, []);
assert.deepEqual(afterDeleteOne.prizesEarned, ['create-first-1']);
assert.equal(pk.getTrophyStats(afterDeleteOne).totalTrophies, 1);

// Clear mine removes all creator-owned matches while keeping invited matches & trophies
const afterClearMine = pk.clearCreatedPkMatches(storeWithCreatorAndInvite);
assert.deepEqual(
  afterClearMine.matches.map((m) => m.id),
  ['invited-match-3']
);
assert.deepEqual(afterClearMine.pendingPopupIds, []);
assert.deepEqual(afterClearMine.prizesEarned, ['create-first-1']);

console.log('PK challenge round-trip, create-before-play, time controls, points, forfeit, delete/clear, judging, share URLs, and popup persistence checks passed.');
