import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import { PuzzleRunner } from '../components/PuzzleRunner';
import type { Puzzle } from '../utils/types';
import {
  clearVault,
  getVaultItems,
  markMastered,
  removeItem,
  subscribeVault,
  unmarkMastered,
} from '../utils/studyVault';

interface Props {
  packId: string;
  allPuzzles: Puzzle[];
  soundEnabled: boolean;
  showCoords: boolean;
  onToggleSound: () => void;
  onToggleCoords: () => void;
}

const baseBtn =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-800 transition hover:bg-stone-100 disabled:opacity-45';

export function StudyVaultMode({ allPuzzles, packId, ...runnerProps }: Props) {
  const [items, setItems] = useState(() => getVaultItems(packId));
  const [filter, setFilter] = useState<'active' | 'mastered' | 'all'>('active');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Snapshot queue IDs when starting a review session so mastering a puzzle
  // inside "Active" does not yank the board away or skip the next puzzle.
  const [sessionIds, setSessionIds] = useState<string[] | null>(null);
  const [toast, setToast] = useState('');

  useEffect(() => subscribeVault(() => setItems(getVaultItems(packId)), packId), [packId]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const puzzles = useMemo(() => new Map(allPuzzles.map((p) => [p.id, p])), [allPuzzles]);
  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const visible = useMemo(
    () => items.filter((p) => filter === 'all' || p.mastered === (filter === 'mastered')),
    [items, filter]
  );

  const activeCount = useMemo(() => items.filter((p) => !p.mastered).length, [items]);
  const masteredCount = useMemo(() => items.filter((p) => p.mastered).length, [items]);

  // Resolve active review queue
  const reviewQueue = useMemo(() => {
    if (!sessionIds) return [];
    return sessionIds.filter((id) => puzzles.has(id) && itemsById.has(id));
  }, [itemsById, puzzles, sessionIds]);

  const currentIdx = selectedId ? reviewQueue.indexOf(selectedId) : -1;
  const selected = selectedId ? itemsById.get(selectedId) : undefined;
  const puzzle = selectedId ? puzzles.get(selectedId) : undefined;
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < reviewQueue.length - 1;

  const startReview = useCallback(
    (id: string) => {
      const playableIds = visible.filter((item) => puzzles.has(item.id)).map((item) => item.id);
      setSessionIds(playableIds.includes(id) ? playableIds : [id]);
      setSelectedId(id);
    },
    [puzzles, visible]
  );

  const exitReview = useCallback(() => {
    setSelectedId(null);
    setSessionIds(null);
  }, []);

  const goPrev = useCallback(() => {
    if (hasPrev) setSelectedId(reviewQueue[currentIdx - 1]);
  }, [currentIdx, hasPrev, reviewQueue]);

  const goNext = useCallback(() => {
    if (hasNext) {
      setSelectedId(reviewQueue[currentIdx + 1]);
    } else {
      // Find next unmastered puzzle if any remain, else return to list
      const nextActive = items.find((i) => !i.mastered && i.id !== selectedId && puzzles.has(i.id));
      if (nextActive) {
        setSelectedId(nextActive.id);
        setSessionIds((prev) =>
          prev && prev.includes(nextActive.id) ? prev : [...(prev ?? []), nextActive.id]
        );
      } else {
        setToast('All active vault puzzles reviewed!');
        exitReview();
      }
    }
  }, [currentIdx, exitReview, hasNext, items, puzzles, reviewQueue, selectedId]);

  function master(id: string, closeAfter = false) {
    const saved = markMastered(id, packId);
    setToast(saved ? 'Marked as reviewed ✓' : 'Could not save. Local storage may be full or disabled.');
    if (saved && closeAfter) exitReview();
  }

  function unmaster(id: string) {
    setToast(unmarkMastered(id, packId) ? 'Returned to Active' : 'Could not save.');
  }

  return (
    <section className="mx-auto w-full max-w-6xl min-w-0 space-y-3" aria-labelledby="vault-title">
      <div className="mx-auto max-w-2xl space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 id="vault-title" className="text-xl font-bold text-stone-900">
              Study Vault
            </h1>
            <p className="text-sm text-stone-600">
              Missed puzzles saved on this device. Review straight through with Next, and mastered items get a green checkmark.
            </p>
          </div>
          {masteredCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {masteredCount} done
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Vault filter">
            {(
              [
                { id: 'active', label: `Active (${activeCount})` },
                { id: 'mastered', label: `Mastered (${masteredCount})` },
                { id: 'all', label: `All (${items.length})` },
              ] as const
            ).map(({ id: f, label }) => {
              const active = filter === f;
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFilter(f);
                    exitReview();
                  }}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                    active
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-45"
            disabled={!items.length}
            onClick={() => {
              if (window.confirm('Clear all Study Vault entries for this pack, including Mastered puzzles?')) {
                const saved = clearVault(packId);
                setToast(saved ? 'Study Vault cleared' : 'Could not clear local storage.');
                if (saved) exitReview();
              }
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear All
          </button>
        </div>
      </div>

      {toast && (
        <p
          role="status"
          aria-live="polite"
          className="mx-auto max-w-2xl rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-900"
        >
          {toast}
        </p>
      )}

      {puzzle && selected ? (
        <div className="space-y-3">
          {/* Compact Review Navigation Bar: Back, Prev/Next, Progress, Reviewed Checkmark Toggle */}
          <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-2.5 shadow-sm">
            <button type="button" className={baseBtn} onClick={exitReview}>
              <ArrowLeft className="h-4 w-4" />
              <span>List</span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={baseBtn}
                disabled={!hasPrev}
                onClick={goPrev}
                aria-label="Previous problem"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[48px] text-center text-xs font-bold tabular-nums text-stone-700">
                {currentIdx >= 0 ? `${currentIdx + 1} / ${reviewQueue.length}` : '1 / 1'}
              </span>
              <button
                type="button"
                className={baseBtn}
                disabled={!hasNext && activeCount === 0}
                onClick={goNext}
                aria-label="Next problem"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => (selected.mastered ? unmaster(selected.id) : master(selected.id, false))}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-bold transition ${
                selected.mastered
                  ? 'border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-100'
              }`}
              aria-pressed={selected.mastered}
            >
              <CheckCircle2 className={`h-4 w-4 ${selected.mastered ? 'text-emerald-600' : 'text-stone-400'}`} />
              <span>{selected.mastered ? 'Reviewed' : 'Mark Done'}</span>
            </button>
          </div>

          <PuzzleRunner
            key={puzzle.id}
            puzzle={puzzle}
            puzzleIndexLabel={
              selected.mastered
                ? `✓ ${currentIdx >= 0 ? `${currentIdx + 1}/${reviewQueue.length}` : 'Reviewed'}`
                : currentIdx >= 0
                ? `${currentIdx + 1}/${reviewQueue.length}`
                : undefined
            }
            {...runnerProps}
            allowSolveAfterRetry
            showNextAlways
            onNext={goNext}
            nextLabel={hasNext ? 'Next Problem' : activeCount > 0 ? 'Next Unreviewed' : 'Finish'}
            onSolved={(p, usedSolution, cleanFirstTry) => {
              if (!usedSolution && cleanFirstTry && !selected.mastered) {
                // Keep board open so user sees "Solved!" + green checkmark + SGF comment,
                // then clicks "Next Problem" (or presses N) when ready.
                master(p.id, false);
              }
            }}
          />
        </div>
      ) : (
        <ul className="mx-auto max-w-2xl space-y-2.5">
          {!visible.length && (
            <li className="rounded-2xl border border-stone-200 bg-white p-5 text-sm text-stone-600">
              {filter === 'active'
                ? 'Your active vault is empty. Missed puzzles will appear here.'
                : 'No puzzles in this view.'}
            </li>
          )}
          {visible.map((item) => {
            const p = puzzles.get(item.id);
            return (
              <li
                key={item.id}
                className={`min-w-0 rounded-2xl border p-4 shadow-xs transition ${
                  item.mastered
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : 'border-stone-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    {item.mastered && (
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
                        aria-label="Reviewed"
                      />
                    )}
                    <div className="min-w-0">
                      <h2 className="break-words font-bold text-stone-900">
                        {p?.title ?? item.id}
                      </h2>
                      <p className="mt-1 text-xs text-stone-600">
                        {item.difficulty} · {item.wrongCount} {item.wrongCount === 1 ? 'miss' : 'misses'} ·{' '}
                        {item.sourceMode} · {new Date(item.lastWrongAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                  {item.mastered && (
                    <span className="shrink-0 rounded-full border border-emerald-300 bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                      Reviewed
                    </span>
                  )}
                </div>

                {!p && (
                  <p className="mt-1 text-xs text-stone-500">
                    Puzzle unavailable in the current collection.
                  </p>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!p}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-stone-900 px-4 py-2 text-sm font-bold text-white hover:bg-stone-800 disabled:opacity-45"
                    onClick={() => startReview(item.id)}
                  >
                    {item.mastered ? 'Review Again' : 'Review'}
                  </button>
                  <button
                    type="button"
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                      item.mastered
                        ? 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50'
                        : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-100'
                    }`}
                    onClick={() => (item.mastered ? unmaster(item.id) : master(item.id, false))}
                  >
                    <CheckCircle2 className={`h-4 w-4 ${item.mastered ? 'text-emerald-600' : 'text-stone-400'}`} />
                    {item.mastered ? 'Undo' : 'Mark Done'}
                  </button>
                  <button
                    type="button"
                    className={baseBtn}
                    onClick={() =>
                      setToast(removeItem(item.id, packId) ? 'Removed from vault' : 'Could not save.')
                    }
                  >
                    Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
