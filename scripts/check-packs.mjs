import { load } from './lib/register-ts.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
const { parsePackIndex, loadPuzzlePack, puzzleAssetPath } = await load('src/utils/puzzlePacks.ts');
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
  console.log(`${pack.id}: ${all.length} puzzles; ${pack.license}`);
}
console.log('Pack schema check passed. No inference, network access or file writes.');
