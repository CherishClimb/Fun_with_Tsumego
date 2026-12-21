import { useEffect, useMemo, useState } from 'react';
import { PuzzleRunner } from '../components/PuzzleRunner';
import type { Puzzle } from '../utils/types';
import { clearVault, getVaultItems, markMastered, removeItem, subscribeVault, unmarkMastered } from '../utils/studyVault';

interface Props {
  packId: string;
  allPuzzles: Puzzle[];
  soundEnabled: boolean;
  showCoords: boolean;
  onToggleSound: () => void;
  onToggleCoords: () => void;
}
const button = 'min-h-[44px] min-w-[44px] rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-stone-100';

export function StudyVaultMode({ allPuzzles, packId, ...runnerProps }: Props) {
  const [items, setItems] = useState(() => getVaultItems(packId));
  const [filter, setFilter] = useState<'active' | 'mastered' | 'all'>('active');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  useEffect(() => subscribeVault(() => setItems(getVaultItems(packId)), packId), [packId]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const puzzles = useMemo(() => new Map(allPuzzles.map(p => [p.id, p])), [allPuzzles]);
  const visible = items.filter(p => filter === 'all' || p.mastered === (filter === 'mastered'));
  const selected = visible.find(p => p.id === selectedId);
  const puzzle = selected && puzzles.get(selected.id);
  function master(id: string) {
    const saved = markMastered(id, packId);
    setToast(saved ? 'Moved to Mastered' : 'Could not save. Local storage may be full or disabled.');
    if (saved) setSelectedId(null);
  }
  return (
    <section className="mx-auto w-full max-w-6xl min-w-0 space-y-3" aria-labelledby="vault-title">
      <div className="mx-auto max-w-2xl space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h1 id="vault-title" className="text-xl font-bold">Study Vault</h1>
        <p className="text-sm text-stone-600">Missed puzzles, saved on this device. Mark any puzzle Mastered whenever you’re ready.</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Vault filter">
          {(['active', 'mastered', 'all'] as const).map(f => (
            <button key={f} type="button" className={button} aria-pressed={filter === f}
              onClick={() => { setFilter(f); setSelectedId(null); }}>
              {f === 'active' ? 'Active (Unmastered)' : f === 'mastered' ? 'Mastered' : 'All'}
            </button>
          ))}
        </div>
        <button type="button" className={button} disabled={!items.length} onClick={() => {
          if (window.confirm('Clear all Study Vault entries for this pack, including Mastered puzzles?')) {
            const saved = clearVault(packId);
            setToast(saved ? 'Study Vault cleared' : 'Could not clear local storage.');
            if (saved) setSelectedId(null);
          }
        }}>Clear All</button>
      </div>
      <p role="status" aria-live="polite" className="mx-auto max-w-2xl text-sm font-semibold text-emerald-800">{toast}</p>
      {puzzle && selected ? (
        <>
          <div className="mx-auto flex max-w-2xl flex-wrap gap-2">
            <button type="button" className={button} onClick={() => setSelectedId(null)}>Back to list</button>
            <button type="button" className={button} onClick={() => selected.mastered
              ? setToast(unmarkMastered(selected.id, packId) ? 'Returned to Active' : 'Could not save.')
              : master(selected.id)}>{selected.mastered ? 'Undo Mastered' : 'Mastered'}</button>
          </div>
          <PuzzleRunner key={puzzle.id} puzzle={puzzle} {...runnerProps} allowSolveAfterRetry
            onSolved={(p, usedSolution, cleanFirstTry) => {
              if (!usedSolution && cleanFirstTry) master(p.id);
            }} />
        </>
      ) : (
        <ul className="mx-auto max-w-2xl space-y-3">
          {!visible.length && <li className="rounded-2xl bg-white p-5 text-sm text-stone-600">{filter === 'active' ? 'Your active vault is empty. Missed puzzles will appear here.' : 'No puzzles in this view.'}</li>}
          {visible.map(item => {
            const p = puzzles.get(item.id);
            return <li key={item.id} className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4">
              <h2 className="break-words font-bold">{p?.title ?? item.id}</h2>
              <p className="mt-1 text-xs text-stone-600">{item.difficulty} · {item.wrongCount} misses · {item.sourceMode} · {new Date(item.lastWrongAt).toLocaleDateString()}</p>
              {!p && <p className="mt-1 text-xs">Puzzle unavailable in the current collection.</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={!p} className={button} onClick={() => setSelectedId(item.id)}>Review</button>
                <button type="button" className={button} onClick={() => item.mastered
                  ? setToast(unmarkMastered(item.id, packId) ? 'Returned to Active' : 'Could not save.')
                  : master(item.id)}>{item.mastered ? 'Undo Mastered' : 'Mastered'}</button>
                <button type="button" className={button} onClick={() => setToast(removeItem(item.id, packId) ? 'Removed from vault' : 'Could not save.')}>Remove</button>
              </div>
            </li>;
          })}
        </ul>
      )}
    </section>
  );
}
