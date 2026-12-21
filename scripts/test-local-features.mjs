// Run with node scripts/test-local-features.mjs (uses the project's TypeScript dependency).
import assert from 'node:assert/strict';
import { load } from './lib/register-ts.mjs';

const values = new Map();
globalThis.localStorage = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, value),
  removeItem: key => values.delete(key),
};
globalThis.window = new EventTarget();
const vault = await load('src/utils/studyVault.ts');
let events = 0;
const unsubscribe = vault.subscribeVault(() => events++);
const puzzle = { id: 'one', difficulty: 'easy' };
assert.equal(vault.recordMiss(puzzle, 'rush'), true);
vault.markMastered('one');
assert.equal(vault.getVaultItems()[0].mastered, true);
vault.recordMiss(puzzle, 'daily');
let [entry] = vault.getVaultItems();
assert.equal(entry.wrongCount, 2);
assert.equal(entry.mastered, false);
assert.equal(entry.sourceMode, 'daily');
assert.ok(Number.isFinite(Date.parse(entry.lastWrongAt)));
vault.markMastered('one');
vault.unmarkMastered('one');
assert.equal(vault.getVaultItems()[0].mastered, false);
vault.recordMiss({ id: '__proto__', difficulty: 'hard' }, 'practice');
assert.equal(vault.getVaultItems().length, 2);
vault.removeItem('one');
assert.equal(vault.getVaultItems().length, 1);
vault.clearVault();
assert.deepEqual(vault.getVaultItems(), []);
assert.ok(events >= 8);
unsubscribe();
values.set(vault.VAULT_KEY, '{broken');
assert.deepEqual(vault.getVaultItems(), []);
values.set(vault.VAULT_KEY, JSON.stringify({ bad: { id: 'bad', wrongCount: 'invalid' } }));
assert.deepEqual(vault.getVaultItems(), []);

const hall = await load('src/utils/hallOfFame.ts');
assert.equal(hall.normalizeNickname('   '), 'Anonymous Stone');
assert.equal(hall.normalizeNickname('x'.repeat(30)).length, 24);
hall.rememberNickname('  Sneaky Stone  ');
assert.equal(hall.getNickname(), 'Sneaky Stone');
assert.equal(hall.runPoints('easy', 1), 1);
assert.equal(hall.runPoints('intermediate', 5), 4);
assert.equal(hall.runPoints('hard', 10), 6);
assert.equal(hall.runPoints('hard', 0), 5);
const run = { id: 'baseline', nickname: 'Stone', score: 5, solvedCount: 2,
  attemptedCount: 4, accuracy: 0.5, hardSolved: 0, streakBest: 2,
  finishedAt: '2026-01-02T00:00:00.000Z' };
const variants = [
  { ...run, id: 'baseline' },
  { ...run, id: 'earlier', finishedAt: '2026-01-01T00:00:00.000Z' },
  { ...run, id: 'hard', hardSolved: 1 },
  { ...run, id: 'accurate', accuracy: 0.75 },
  { ...run, id: 'points', score: 6 },
];
assert.deepEqual(hall.sortRuns(variants).map(p => p.id), ['points', 'accurate', 'hard', 'earlier', 'baseline']);
for (let i = 0; i < 30; i++) hall.saveRun({ ...run, id: String(i), score: i });
assert.equal(hall.getRuns().length, 25);
assert.equal(hall.getRuns()[0].score, 29);
hall.saveRun({ ...run, id: '29', score: 40 });
assert.equal(hall.getRuns().filter(p => p.id === '29').length, 1);
hall.clearRuns();
assert.deepEqual(hall.getRuns(), []);
const setItem = localStorage.setItem;
localStorage.setItem = () => { throw new Error('Storage disabled'); };
assert.equal(hall.saveRun(run), false);
assert.equal(vault.recordMiss(puzzle, 'rush'), false);
localStorage.setItem = setItem;
console.log('Study Vault lifecycle, storage errors, nickname, weighted points, tie-breaks, deduplication, and top-25 checks passed.');
