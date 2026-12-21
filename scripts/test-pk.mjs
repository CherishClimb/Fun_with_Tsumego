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

// 1. UTF-8 / Chinese nickname invite link round-trip
const invite = {
  v: 1,
  id: 'match-abc123',
  difficulty: 'easy',
  puzzleIds: ['easy-ggg-easy-01', 'easy-ggg-easy-02', 'easy-ggg-easy-03'],
  creator: {
    name: '围棋高手',
    solved: 2,
    total: 3,
    timeMs: 45200,
    finishedAt: '2026-12-20T22:00:00.000Z',
  },
};
const inviteUrl = pk.buildInviteUrl(invite, 'https://example.com/');
const inviteHash = inviteUrl.slice(inviteUrl.indexOf('#'));
const parsedInvite = pk.parseChallengeHash(inviteHash);
assert.equal(parsedInvite?.kind, 'invite');
assert.deepEqual(parsedInvite?.payload, invite);

// 2. Result link round-trip
const resultPayload = {
  ...invite,
  opponent: {
    name: 'Alex',
    solved: 3,
    total: 3,
    timeMs: 60000,
    finishedAt: '2026-12-20T22:10:00.000Z',
  },
};
const resultUrl = pk.buildResultUrl(resultPayload, 'https://example.com/');
const parsedResult = pk.parseChallengeHash(resultUrl.slice(resultUrl.indexOf('#')));
assert.equal(parsedResult?.kind, 'result');
assert.deepEqual(parsedResult?.payload, resultPayload);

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
const unplayedUrl = pk.buildInviteUrl(unplayedInvite, 'https://example.com/');
const parsedUnplayed = pk.parseChallengeHash(unplayedUrl.slice(unplayedUrl.indexOf('#')));
assert.equal(parsedUnplayed?.kind, 'invite');
assert.equal(parsedUnplayed?.payload.creatorName, 'Mei');
assert.equal(parsedUnplayed?.payload.creator, undefined);
assert.match(pk.buildInviteMessage(unplayedInvite, unplayedUrl), /Mei invited you/);

let s2 = pk.recordCreatedChallenge({ matches: [], pendingPopupIds: [], prizesEarned: [] }, unplayedInvite);
const oppOnlyResult = {
  ...unplayedInvite,
  opponent: { name: 'Ken', solved: 1, total: 2, timeMs: 30000, finishedAt: '2026-12-21T08:00:00.000Z' },
};
const pkrUrl = pk.buildResultUrl(oppOnlyResult, 'https://example.com/');
assert.equal(pk.parseChallengeHash(pkrUrl.slice(pkrUrl.indexOf('#')))?.kind, 'result');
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

console.log('PK challenge round-trip, create-before-play, malformed hash, judging, share URLs, and popup persistence checks passed.');
