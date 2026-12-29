// Reproducible, offline installation of Weiqi Lab's pinned Touch Licorice collection.
// Preview by default. Pass --write to install into the normal built-in pack index.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { load } from './lib/register-ts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const { convertWeiqiLabPayload } = await load('src/utils/weiqiLabAdapter.ts');
const { parsePackIndex, parsePuzzleArray } = await load('src/utils/puzzlePacks.ts');
const { validatePuzzleSemantics } = await load('src/utils/puzzleValidator.ts');
const args = process.argv.slice(2);
const write = args.includes('--write');
const inputs = args.filter(a => a !== '--write');
if (inputs.length !== 1 || inputs[0].startsWith('--')) throw new Error('Usage: node scripts/install-touch-licorice.mjs <full-import.json> [--write]');
const bytes = await fs.readFile(inputs[0]);
const imported = JSON.parse(bytes.toString('utf8'));
const commit = '0f91deb3c8519254251ecc58e54a06afa644b68c';
if (!Array.isArray(imported.records) || !Array.isArray(imported.rows) || imported.rows.length !== 620 || imported.records.length !== 619) {
  throw new Error('Expected the pinned 620-row / 619-record Weiqi Lab import.');
}
const hashes = {
  'apps/tsumego/data/beginner.txt': '9714793c832a8242c458bbfc138c637bd0f6e2c4ff7e323729e67615ed7e70ec',
  'apps/tsumego/data/intermediate.txt': 'c5da0e0282d389816cab649a5114853660ee1f5a55a22b42710de87c177037b3',
  'apps/tsumego/data/advanced.txt': '395f774d5fae1127e87c8b42b04a7fa84468990dbd1d0a50ecd400d3108b799a',
};
for (const rec of imported.records) {
  const s = rec.source;
  if (s?.commit !== commit || s?.collection !== 'touch-licorice-tsumego' || s?.licence !== 'CC BY 4.0' || s?.fileSha256 !== hashes[s?.file]) {
    throw new Error(`Unexpected provenance: ${rec.id}`);
  }
}
const converted = convertWeiqiLabPayload(imported);
if (converted.skipped.length || converted.warnings.length || converted.puzzles.length !== 619) throw new Error(JSON.stringify(converted));
const pack = {
  id: 'weiqi-lab', title: 'Weiqi Lab — Touch Licorice', license: 'CC BY 4.0', count: converted.puzzles.length,
  path: '/puzzles/weiqi-lab/puzzles.json', unlistedMoves: 'uncovered', difficultyRange: 'Source levels: beginner–advanced (unrated)',
  attribution: { source: 'Touch Licorice tsumego by omer-faruq; adapted through Weiqi Lab',
    repoUrl: `https://github.com/omer-faruq-xteink/touch-licorice-apps/tree/${commit}/apps/tsumego`,
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' },
};
const puzzles = parsePuzzleArray(converted.puzzles, pack.id);
const counts = {};
for (const puzzle of puzzles) {
  const result = validatePuzzleSemantics(puzzle);
  if (!result.valid || result.warnings.length) throw new Error(`Invalid conversion ${puzzle.localId}: ${JSON.stringify(result)}`);
  counts[puzzle.difficulty] = (counts[puzzle.difficulty] ?? 0) + 1;
}
const validRows = imported.rows.filter(r => r.status === 'valid');
const originalIds = new Set(imported.records.map(r => r.id));
if (validRows.length !== 619 || originalIds.size !== 619 || validRows.some(r => !originalIds.has(r.id))) throw new Error('Import rows/record identities disagree.');
const skipped = imported.rows.filter(r => r.status !== 'valid');
if (skipped.length !== 1 || skipped[0].level !== 'intermediate' || skipped[0].line !== 93 || !skipped[0].reasons.includes('pass-move-unsupported')) {
  throw new Error('Unexpected quarantine; inspect the source before installing.');
}
const report = {
  packId: pack.id, sourceCommit: commit, normalizedImportSha256: createHash('sha256').update(bytes).digest('hex'),
  rawRecords: 620, installed: puzzles.length, counts, skipped,
  checks: { structure: 'passed', goLegality: 'passed', sourceAnswersPreserved: true },
  solutionVerification: 'AI verification pending. Import and legality checks do not certify life/death answers.',
  notes: [
    'Normal puzzle pack; no teacher-review mode or teacher approval is inferred.',
    'Original source, goal, viewport, review and validation metadata retained in each puzzle.weiqiLab.',
    'Snapshot validation metadata is unchanged; existing separate KataGo reports are not superseded.',
    'No framing or KataGo analysis is performed by this installer. Unlisted legal moves remain uncovered.',
    'Source levels describe solution length, not kyu/dan rank. No AI rank is invented.',
  ],
};
const manifestPath = path.join(root, 'public/puzzles/manifest.json');
const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
parsePackIndex(manifest);
if (manifest.packs.some(p => p.id !== pack.id && p.path === pack.path)) throw new Error('Pack path conflict.');
manifest.packs = [...manifest.packs.filter(p => p.id !== pack.id), pack];
parsePackIndex(manifest);
if (write) {
  await fs.mkdir(path.join(root, 'public/puzzles/weiqi-lab'), { recursive: true });
  const json = data => JSON.stringify(data, null, 2) + '\n';
  await fs.writeFile(path.join(root, 'public/puzzles/weiqi-lab/puzzles.json'), JSON.stringify(converted.puzzles) + '\n', 'utf8');
  await fs.writeFile(path.join(root, 'public/puzzles/weiqi-lab/import-report.json'), json(report), 'utf8');
  await fs.writeFile(manifestPath, json(manifest), 'utf8');
}
console.log(JSON.stringify({ mode: write ? 'installed' : 'preview', pack: pack.id, count: puzzles.length, counts, skipped: skipped.length, aiVerification: 'pending' }, null, 2));
