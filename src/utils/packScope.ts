export const DEFAULT_PACK_ID = 'gogameguru';
export const PACK_SELECTION_KEY = 'fun_with_tsumego_selected_pack_v1';
// ':' plus URL-encoded local IDs is unambiguous even when both IDs contain hyphens.
export const scopedPuzzleId = (packId: string, localId: string): string => `${packId}:${encodeURIComponent(localId)}`;
export const packStorageKey = (key: string, packId = DEFAULT_PACK_ID): string => `${key}:pack:${encodeURIComponent(packId)}`;
export function readPackStorage(key: string, packId = DEFAULT_PACK_ID): { raw: string | null; legacy: boolean } {
  const raw = localStorage.getItem(packStorageKey(key, packId));
  if (raw !== null) return { raw, legacy: false };
  return { raw: packId === DEFAULT_PACK_ID ? localStorage.getItem(key) : null, legacy: true };
}
export const runtimePuzzleId = (id: string, packId = DEFAULT_PACK_ID): string =>
  id.startsWith(`${packId}:`) ? id : scopedPuzzleId(packId, id);
