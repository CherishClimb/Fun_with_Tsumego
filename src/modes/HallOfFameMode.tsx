import { useState } from 'react';
import { clearRuns, getRuns } from '../utils/hallOfFame';

export function HallOfFameMode({ packId }: { packId: string }) {
  const [runs, setRuns] = useState(() => getRuns(packId));
  const [notice, setNotice] = useState('');
  return <section className="mx-auto w-full max-w-2xl min-w-0 space-y-3" aria-labelledby="hall-title">
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <h1 id="hall-title" className="text-xl font-bold">Blitz Hall of Fame</h1>
      <p className="mt-1 text-sm text-stone-600">Local best runs for this pack on this device</p>
      <p className="mt-2 text-xs text-stone-600">Easy: 1 · Intermediate: 3 · Hard: 5 points. +1 every 5 consecutive first-try solves. Top 25 runs. Only <strong>All</strong>-rank runs qualify for this standard leaderboard.</p>
      <button type="button" disabled={!runs.length}
        className="mt-3 min-h-[44px] min-w-[44px] rounded-xl border border-stone-300 px-3 text-sm font-semibold"
        onClick={() => {
          if (window.confirm('Clear Hall of Fame scores for this puzzle pack?')) {
            if (clearRuns(packId)) { setRuns([]); setNotice('Local scores cleared'); }
            else setNotice('Could not clear local storage.');
          }
        }}>Clear Local Scores</button>
      <p role="status" className="mt-2 text-sm">{notice}</p>
    </div>
    {!runs.length && <p className="rounded-2xl bg-white p-5 text-sm text-stone-600">No runs yet. Play Rush to set your first score.</p>}
    <ol className="space-y-2">
      {runs.map((run, index) => <li key={run.id} className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="font-bold text-amber-800">#{index + 1}</span>
          <div className="min-w-0 flex-1">
            <h2 className="break-words font-bold">{run.nickname}</h2>
            <p className="mt-1 text-xs text-stone-600">{run.solvedCount}/{run.attemptedCount} solved · {Math.round(run.accuracy * 100)}% accuracy</p>
            <p className="mt-1 text-xs text-stone-600">{run.hardSolved} hard · Best streak {run.streakBest}{run.rankRange ? ` · ${run.rankRange}` : ''}</p>
            <time className="mt-1 block text-xs text-stone-500" dateTime={run.finishedAt}>{new Date(run.finishedAt).toLocaleString()}</time>
          </div>
          <span className="shrink-0 text-lg font-bold tabular-nums">{run.score}<span className="block text-xs font-normal">points</span></span>
        </div>
      </li>)}
    </ol>
  </section>;
}
