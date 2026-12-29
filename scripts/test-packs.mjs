import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from './lib/register-ts.mjs';
import { writeLegacyPack } from './lib/pack-manifest.mjs';

const values = new Map();
globalThis.localStorage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) };
globalThis.window = new EventTarget();
const packs = await load('src/utils/puzzlePacks.ts');
const scope = await load('src/utils/packScope.ts');
const progress = await load('src/utils/storage.ts');
const vault = await load('src/utils/studyVault.ts');
const hall = await load('src/utils/hallOfFame.ts');
const original = {
  id: 'one', title: 'Original capture fixture', source: 'original test', comment: 'Black to capture.', difficulty: 'easy',
  boardSize: 9, playerToMove: 'B', blackStones: [[2, 0], [1, 1]], whiteStones: [[1, 0]],
  moves: [{ color: 'B', x: 0, y: 0, outcome: 'right', children: [] }],
};
const pack = (id, count = 1) => ({ id, title: id, license: 'CC-BY-4.0', count, path: `/puzzles/${id}.json` });
const index = { schemaVersion: 2, defaultPackId: 'a', packs: [pack('a'), pack('b')] };
assert.deepEqual(packs.parsePackIndex(index), index);
for (const bad of [
  { ...index, packs: [pack('a'), pack('a')] }, { ...index, defaultPackId: 'missing' },
  { ...index, packs: [{ ...pack('a'), count: -1 }] }, { ...index, packs: [{ ...pack('a'), license: '' }] },
  { ...index, packs: [{ ...pack('a'), languages: 'en' }] },
  { ...index, packs: [{ ...pack('a'), attribution: { source: 'x', repoUrl: 'javascript:bad' } }] },
]) assert.throws(() => packs.parsePackIndex(bad));
for (const bad of ['https://tracker.test/a.json', '/puzzles/../data.json', '/puzzles/%2e%2e/data.json', '/puzzles/a.json?track=1', '/other/a.json']) assert.throws(() => packs.puzzleAssetPath(bad));
const [a] = packs.parsePuzzleArray([original], 'a');
const [b] = packs.parsePuzzleArray([original], 'b');
assert.equal(a.localId, 'one');
assert.notEqual(a.id, b.id);
assert.equal(original.id, 'one'); // Offline data is never rewritten by loading.
assert.notEqual(scope.scopedPuzzleId('a-b', 'c'), scope.scopedPuzzleId('a', 'b-c'));
assert.notEqual(scope.scopedPuzzleId('a', 'x:y'), scope.scopedPuzzleId('a', 'x%3Ay'));
for (const bad of [
  [original, original], [{ ...original, boardSize: 0 }], [{ ...original, blackStones: [[9, 0]] }],
  [{ ...original, whiteStones: [[2, 0]] }], [{ ...original, moves: [{ color: 'B', x: 0, y: 0 }] }],
  [{ ...original, moves: [{ ...original.moves[0], outcome: 'fabricated' }] }],
  [{ ...original, aiTagging: { dryRun: true } }],
]) assert.throws(() => packs.parsePuzzleArray(bad, 'a'));

let assets = new Map([['/puzzles/a.json', [original]], ['/puzzles/b.json', [original]]]);
const requested = [];
globalThis.fetch = async (url, options) => {
  requested.push(url);
  if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  return { ok: assets.has(url), status: assets.has(url) ? 200 : 404, json: async () => structuredClone(assets.get(url)) };
};
assert.equal((await packs.loadPuzzlePack(pack('a'))).all[0].id, a.id);
assert.equal((await packs.loadPuzzlePack(pack('b'))).all[0].id, b.id);
assert.equal((await packs.loadPuzzlePack({ ...pack('b'), unlistedMoves: 'uncovered' })).all[0].unlistedMoves, 'uncovered');
assert.equal((await packs.loadPuzzlePack(pack('a'))).all[0].unlistedMoves, 'wrong');
await assert.rejects(() => packs.loadPuzzlePack(pack('a', 2)), /count/);
const legacy = {
  generatedAt: '', attribution: { source: 'test', license: 'CC BY-NC-SA 4.0' }, totalPuzzles: 1, totalSkipped: 0,
  difficulties: { easy: { count: 1, file: '/puzzles/tagged/easy.json', fallbackFile: '/puzzles/easy.json' }, intermediate: { count: 0 }, hard: { count: 0 } },
};
assets = new Map([['/puzzles/manifest.json', legacy], ['/puzzles/tagged/easy.json', [original, original]], ['/puzzles/easy.json', [original]]]);
assert.equal((await packs.loadAllPuzzles()).all[0].id, scope.scopedPuzzleId(scope.DEFAULT_PACK_ID, 'one'));
assert.ok(requested.includes('/puzzles/easy.json')); // Invalid tagged data falls back to original.
assets.delete('/puzzles/easy.json');
await assert.rejects(() => packs.loadAllPuzzles(), /valid easy bundle/);
assets.set('/puzzles/a.json', [original]);
const controller = new AbortController(); controller.abort();
await assert.rejects(() => packs.loadPuzzlePack(pack('a'), controller.signal), /Aborted/);

// Non-destructive v1 migration belongs only to the original collection.
values.clear();
const legacyProgress = { ...progress.loadProgress(), solvedIds: ['one'], rushBestScore: 7,
  dailyProgress: { date: progress.getTodayDateKey(), solvedIds: ['one'], failedIds: [] } };
values.set('fun_with_tsumego_progress_v1', JSON.stringify(legacyProgress));
const inherited = progress.loadProgress();
assert.deepEqual(inherited.solvedIds, ['gogameguru:one']);
assert.deepEqual(inherited.dailyProgress.solvedIds, ['gogameguru:one']);
assert.equal(inherited.rushBestScore, 7);
assert.deepEqual(progress.loadProgress('b').solvedIds, []);
progress.recordRushScore(progress.loadProgress('b'), 2, 1, 'b');
assert.equal(progress.loadProgress('b').rushBestScore, 2);
assert.equal(progress.loadProgress().rushBestScore, 7);
progress.saveProgress(inherited);
assert.deepEqual(progress.loadProgress().solvedIds, inherited.solvedIds); // Never double-prefix.
assert.equal(values.get('fun_with_tsumego_progress_v1'), JSON.stringify(legacyProgress));
progress.recordDailyPuzzleOutcome(progress.loadProgress('a'), a.id, true, 1, 'a');
assert.equal(progress.loadProgress('a').dailyCompletedDates.length, 1);
assert.equal(progress.loadProgress('b').dailyCompletedDates.length, 0);

values.set(vault.VAULT_KEY, JSON.stringify({ one: { id: 'one', difficulty: 'easy', sourceMode: 'rush', wrongCount: 2, lastWrongAt: '2026-01-01T00:00:00Z', mastered: true } }));
assert.equal(vault.getVaultItems()[0].id, 'gogameguru:one');
assert.equal(vault.getVaultItems('a').length, 0);
vault.recordMiss(a, 'daily'); vault.recordMiss(b, 'rush');
vault.markMastered(a.id, 'a');
assert.equal(vault.getVaultItems('a')[0].mastered, true);
assert.equal(vault.getVaultItems('b')[0].mastered, false);
vault.clearVault('a');
assert.equal(vault.getVaultItems('b').length, 1);
vault.clearVault();
assert.deepEqual(vault.getVaultItems(), []); // Clearing must not resurrect the v1 backup.
assert.ok(values.has(vault.VAULT_KEY));

const run = { id: 'same-run', nickname: 'Stone', score: 2, solvedCount: 1, attemptedCount: 1, accuracy: 1, hardSolved: 0, streakBest: 1, finishedAt: '2026-01-01T00:00:00Z' };
values.set('fun_with_tsumego_hall_of_fame_v1', JSON.stringify([run]));
assert.equal(hall.getRuns().length, 1);
assert.equal(hall.getRuns('a').length, 0);
hall.saveRun(run, 'a'); hall.saveRun({ ...run, score: 9 }, 'b');
assert.equal(hall.getRuns('a')[0].score, 2);
assert.equal(hall.getRuns('b')[0].score, 9);
hall.clearRuns('a'); assert.equal(hall.getRuns('b').length, 1);
hall.clearRuns(); assert.deepEqual(hall.getRuns(), []);
assert.ok(values.has('fun_with_tsumego_hall_of_fame_v1'));

const many = Array.from({ length: 20 }, (_, i) => ({ ...a, id: `a:${i}` }));
assert.deepEqual(progress.selectDailyPuzzles(many, '2026-01-01', 5, 'a'), progress.selectDailyPuzzles(many, '2026-01-01', 5, 'a'));
assert.notDeepEqual(progress.selectDailyPuzzles(many, '2026-01-01', 5, 'a'), progress.selectDailyPuzzles(many, '2026-01-01', 5, 'b'));
const setItem = localStorage.setItem;
localStorage.setItem = () => { throw new Error('Storage disabled'); };
assert.equal(vault.recordMiss(a, 'rush'), false);
assert.equal(hall.saveRun(run, 'a'), false);
assert.doesNotThrow(() => progress.saveProgress(inherited, 'a'));
localStorage.setItem = setItem;

const { PackSelector } = await load('src/components/PackSelector.tsx');
const html = renderToStaticMarkup(React.createElement(PackSelector, { packs: index.packs, value: 'a', disabled: true, onChange: () => {} }));
assert.match(html, /disabled=""/);
assert.match(html, /min-h-\[44px\]/);
assert.match(html, /max-w-full/);
assert.match(html, /Life &amp; Death/);
assert.match(html, /Endgame/);
assert.match(html, /Finish the Rush run/);

// Render the existing modes with pack-scoped state; no browser/device claims.
const noop = () => {};
const runner = { soundEnabled: false, showCoords: false, onToggleSound: noop, onToggleCoords: noop };
const { RushMode } = await load('src/modes/RushMode.tsx');
const { DailyMode } = await load('src/modes/DailyMode.tsx');
const { StudyVaultMode } = await load('src/modes/StudyVaultMode.tsx');
const { HallOfFameMode } = await load('src/modes/HallOfFameMode.tsx');
const rushHtml = renderToStaticMarkup(React.createElement(RushMode, { ...runner, packId: 'a',
  allPuzzles: [a], byDifficulty: { easy: [a], intermediate: [], hard: [] }, progress: progress.loadProgress('a'),
  onUpdateRushBest: noop, onPuzzleSolved: noop }));
assert.match(rushHtml, /Start Puzzle Rush/);
const dailyHtml = renderToStaticMarkup(React.createElement(DailyMode, { ...runner, packId: 'a', allPuzzles: [a],
  progress: progress.loadProgress('a'), onRecordDailyOutcome: noop }));
assert.match(dailyHtml, /Daily Set/);
vault.recordMiss(a, 'practice');
const vaultHtml = renderToStaticMarkup(React.createElement(StudyVaultMode, { ...runner, packId: 'a', allPuzzles: [a] }));
assert.match(vaultHtml, /Original capture fixture/);
assert.match(vaultHtml, /Study Vault/);
hall.saveRun({ ...run, nickname: 'Only pack A' }, 'a');
hall.saveRun({ ...run, nickname: 'Only pack B' }, 'b');
const hallHtml = renderToStaticMarkup(React.createElement(HallOfFameMode, { packId: 'a' }));
assert.match(hallHtml, /PK Hall of Fame/);
assert.match(hallHtml, /Challenge Kings/);
assert.match(hallHtml, /Problem Knackers/);
assert.doesNotMatch(hallHtml, /Blitz/);
assert.equal(hall.getRuns('a').some(r => r.nickname === 'Only pack A'), true);
assert.equal(hall.getRuns('a').some(r => r.nickname === 'Only pack B'), false);
const example = JSON.parse(fs.readFileSync('docs/examples/puzzle-pack.json', 'utf8'));
assert.equal(packs.parsePuzzleArray(example, 'example').length, 1);

const { default: App } = await load('src/App.tsx');
const appHtml = renderToStaticMarkup(React.createElement(App));
assert.match(appHtml, />PK</);
assert.match(appHtml, /Main navigation/);
assert.equal((appHtml.match(/>Endgame</g) ?? []).length, 0, 'Endgame removed from top-level navigation');
assert.match(appHtml, />Play</);
assert.match(appHtml, />More</);
assert.match(appHtml, /GoGameGuru/);
assert.match(appHtml, /CC BY-NC-SA 4.0/);

// A real compiler rebuild must preserve custom index entries and their raw IDs.
const temp = fs.mkdtempSync(path.join(process.cwd(), '.pack-test-'));
try {
  const pub = path.join(temp, 'public/puzzles'); fs.mkdirSync(pub, { recursive: true });
  fs.mkdirSync(path.join(temp, 'scripts/lib'), { recursive: true });
  fs.mkdirSync(path.join(temp, 'data/sgf/easy'), { recursive: true });
  for (const name of ['sgf-to-json.mjs', 'lib/pack-manifest.mjs']) fs.copyFileSync(path.join('scripts', name), path.join(temp, 'scripts', name));
  fs.writeFileSync(path.join(temp, 'data/sgf/easy/original.sgf'), '(;GM[1]FF[4]SZ[9]PL[B]AB[ca][bb]AW[ba];B[aa]C[RIGHT])');
  fs.writeFileSync(path.join(pub, 'manifest.json'), JSON.stringify(index));
  const built = spawnSync(process.execPath, [path.join(temp, 'scripts/sgf-to-json.mjs')], { encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr);
  const next = JSON.parse(fs.readFileSync(path.join(pub, 'manifest.json')));
  assert.deepEqual(next.packs.filter(p => p.id !== 'gogameguru'), index.packs);
  assert.equal(next.defaultPackId, 'a');
  assert.equal(next.packs.find(p => p.id === 'gogameguru').count, 1);
  const descriptor = JSON.parse(fs.readFileSync(path.join(pub, 'gogameguru.pack.json')));
  assert.equal(descriptor.difficulties.easy.count, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(pub, 'easy.json')))[0].id, 'easy-original');
  writeLegacyPack(pub, descriptor);
  assert.equal(JSON.parse(fs.readFileSync(path.join(pub, 'manifest.json'))).packs.length, 3);
} finally {
  assert.ok(path.resolve(temp).startsWith(path.resolve(process.cwd()) + path.sep + '.pack-test-'));
  fs.rmSync(temp, { recursive: true, force: true });
}
console.log('Pack loading, fallback, validation, identity, migrations, score isolation, daily seeds, mobile selector and compiler compatibility checks passed.');
