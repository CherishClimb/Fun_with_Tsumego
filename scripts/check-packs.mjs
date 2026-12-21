import { load } from './lib/register-ts.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
const { parsePackIndex, loadPuzzlePack, puzzleAssetPath } = await load('src/utils/puzzlePacks.ts');
const { validatePuzzleSemantics } = await load('src/utils/puzzleValidator.ts');
const root = path.resolve(process.argv[2] ?? 'public/puzzles');
globalThis.fetch = async asset => {
  try {
    const bytes = await fs.readFile(path.join(root, puzzleAssetPath(asset).slice('/puzzles/'.length)), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(bytes) };
  } catch { return { ok: false, status: 404 }; }
};
const index = parsePackIndex(JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8')));
for (const pack of index.packs) {
  const { all } = await loadPuzzlePack(pack);
  let semanticErrors = 0;
  let semanticWarnings = 0;
  const sampleErrors = [];
  for (const puzzle of all) {
    const res = validatePuzzleSemantics(puzzle);
    if (!res.valid) {
      semanticErrors += 1;
      if (sampleErrors.length < 5) sampleErrors.push(`${puzzle.localId ?? puzzle.id}: ${res.errors[0]}`);
    }
    if (res.warnings.length > 0) semanticWarnings += res.warnings.length;
  }
  console.log(`${pack.id}: ${all.length} puzzles; ${pack.license}; semantic errors=${semanticErrors}, warnings=${semanticWarnings}`);
  for (const s of sampleErrors) console.log(`  ! ${s}`);
}
console.log('Pack schema & semantic check completed. No inference, network access or file writes.');
