import fs from 'node:fs';
import path from 'node:path';
export const LEGACY_PACK_ID = 'gogameguru';
/** Retain the old top-level API for the Python tagger and preserve custom entries. */
export function writeLegacyPack(directory, legacy) {
  const indexPath = path.join(directory, 'manifest.json');
  const previous = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : {};
  const metadata = { id: LEGACY_PACK_ID, title: 'GoGameGuru', license: legacy.attribution.license,
    count: legacy.totalPuzzles, path: '/puzzles/gogameguru.pack.json', attribution: legacy.attribution };
  const existing = previous.packs?.find(p => p.id === LEGACY_PACK_ID);
  const own = { ...existing, ...metadata };
  const ordered = Array.isArray(previous.packs) ? previous.packs.map(p => p.id === LEGACY_PACK_ID ? own : p) : [own];
  if (!ordered.some(p => p.id === LEGACY_PACK_ID)) ordered.unshift(own);
  const index = { ...legacy, schemaVersion: 2, defaultPackId: previous.defaultPackId ?? LEGACY_PACK_ID, packs: ordered };
  if (!index.packs.some(p => p.id === index.defaultPackId)) index.defaultPackId = LEGACY_PACK_ID;
  fs.writeFileSync(path.join(directory, 'gogameguru.pack.json'), JSON.stringify(legacy, null, 2) + '\n');
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n');
  return index;
}
