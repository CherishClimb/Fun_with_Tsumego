import { useEffect, useState } from 'react';
import { Award, Cloud, HardDrive, Medal, Trophy } from 'lucide-react';
import { clearRuns, getNickname, getRuns } from '../utils/hallOfFame';
import {
  fetchLeaderboard,
  getCurrentPlayerIdSync,
  isLiveFirestoreEnabled,
  type LeaderboardEntry,
} from '../services/pkService';

function formatTimeSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function getPodiumStyle(rank: number): {
  card: string;
  badge: string;
  label: string;
  icon: 'gold' | 'silver' | 'bronze' | null;
} {
  if (rank === 1) {
    return {
      card: 'border-amber-300/90 bg-gradient-to-r from-amber-50/90 via-yellow-50/70 to-white ring-1 ring-amber-200/80',
      badge: 'bg-gradient-to-br from-amber-300 via-yellow-400 to-amber-500 text-amber-950 shadow-xs ring-1 ring-amber-500/40',
      label: 'Gold',
      icon: 'gold',
    };
  }
  if (rank === 2) {
    return {
      card: 'border-slate-300/90 bg-gradient-to-r from-slate-50 via-stone-50 to-white ring-1 ring-slate-200/80',
      badge: 'bg-gradient-to-br from-slate-200 via-slate-300 to-slate-400 text-slate-900 shadow-xs ring-1 ring-slate-400/40',
      label: 'Silver',
      icon: 'silver',
    };
  }
  if (rank === 3) {
    return {
      card: 'border-orange-300/80 bg-gradient-to-r from-orange-50/80 via-amber-50/40 to-white ring-1 ring-orange-200/70',
      badge: 'bg-gradient-to-br from-orange-200 via-amber-300 to-orange-400 text-orange-950 shadow-xs ring-1 ring-orange-500/35',
      label: 'Bronze',
      icon: 'bronze',
    };
  }
  return {
    card: 'border-stone-200 bg-white',
    badge: 'bg-stone-100 text-stone-700',
    label: `#${rank}`,
    icon: null,
  };
}

function RankBadge({ rank }: { rank: number }) {
  const style = getPodiumStyle(rank);
  return (
    <div
      className={`flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl text-xs font-extrabold tabular-nums ${style.badge}`}
      aria-label={`Rank ${rank}${rank <= 3 ? ` (${style.label})` : ''}`}
    >
      {style.icon === 'gold' ? (
        <Trophy className="h-4 w-4" aria-hidden="true" />
      ) : style.icon === 'silver' ? (
        <Medal className="h-4 w-4" aria-hidden="true" />
      ) : style.icon === 'bronze' ? (
        <Award className="h-4 w-4" aria-hidden="true" />
      ) : (
        <span>#{rank}</span>
      )}
      {style.icon && <span className="text-[9px] leading-none font-black">{rank}</span>}
    </div>
  );
}

export function HallOfFameMode({ packId }: { packId: string }) {
  const [tab, setTab] = useState<'local' | 'shared'>(() =>
    isLiveFirestoreEnabled() ? 'shared' : 'local'
  );
  const [runs, setRuns] = useState(() => getRuns(packId));
  const [cloudEntries, setCloudEntries] = useState<LeaderboardEntry[]>([]);
  const [cloudSource, setCloudSource] = useState<'firestore' | 'local'>('local');
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [notice, setNotice] = useState('');

  const myNickname = getNickname().trim().toLowerCase();
  const myPlayerId = getCurrentPlayerIdSync();
  const firebaseOn = isLiveFirestoreEnabled();

  useEffect(() => {
    setRuns(getRuns(packId));
  }, [packId]);

  useEffect(() => {
    if (tab !== 'shared') return;
    let cancelled = false;
    setLoadingCloud(true);
    fetchLeaderboard(packId, 25)
      .then((res) => {
        if (!cancelled) {
          setCloudEntries(res.entries);
          setCloudSource(res.source);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCloud(false);
      });
    return () => {
      cancelled = true;
    };
  }, [packId, tab]);

  return (
    <section className="mx-auto w-full max-w-2xl min-w-0 space-y-3 px-1" aria-labelledby="hall-title">
      <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 id="hall-title" className="flex items-center gap-2 text-xl font-extrabold text-stone-900">
              <Trophy className="h-5 w-5 text-amber-600" />
              Blitz Hall of Fame
            </h1>
            <p className="mt-0.5 text-xs text-stone-600">
              Top 3 podium: <strong className="text-amber-700">Gold</strong> ·{' '}
              <strong className="text-slate-600">Silver</strong> ·{' '}
              <strong className="text-orange-700">Bronze</strong>
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              firebaseOn
                ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                : 'bg-stone-100 text-stone-600 ring-1 ring-stone-200'
            }`}
          >
            {firebaseOn ? <Cloud className="h-3 w-3" /> : <HardDrive className="h-3 w-3" />}
            {firebaseOn ? 'Firestore Live' : 'Local Mode'}
          </span>
        </div>

        {/* Mode toggle: Blitz Local vs Shared PK Leaderboard */}
        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-stone-100 p-1" role="tablist" aria-label="Leaderboard scope">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'local'}
            onClick={() => setTab('local')}
            className={`min-h-[44px] rounded-lg px-2 text-xs font-bold transition ${
              tab === 'local' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            Blitz (This Device)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'shared'}
            onClick={() => setTab('shared')}
            className={`min-h-[44px] rounded-lg px-2 text-xs font-bold transition ${
              tab === 'shared' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            PK Leaderboard
          </button>
        </div>

        <p className="mt-2.5 text-xs text-stone-600">
          {tab === 'local'
            ? 'Easy: 1 · Med: 3 · Hard: 5 pts (+1 every 5-solve streak). Only All-rank runs qualify for this standard leaderboard.'
            : cloudSource === 'firestore'
            ? 'Shared challenge scores synced via Cloud Firestore (no account required).'
            : firebaseOn
            ? 'Could not reach Cloud Firestore leaderboard right now — showing local scores.'
            : 'Showing local PK leaderboard scores. Set VITE_FIREBASE_* env vars to share globally.'}
        </p>

        {tab === 'local' && (
          <button
            type="button"
            disabled={!runs.length}
            className="mt-3 min-h-[44px] min-w-[44px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-45"
            onClick={() => {
              if (window.confirm('Clear Hall of Fame scores for this puzzle pack?')) {
                if (clearRuns(packId)) {
                  setRuns([]);
                  setNotice('Local scores cleared');
                } else {
                  setNotice('Could not clear local storage.');
                }
              }
            }}
          >
            Clear Local Scores
          </button>
        )}
        {notice && (
          <p role="status" className="mt-2 text-xs font-semibold text-emerald-700">
            {notice}
          </p>
        )}
      </div>

      {tab === 'local' ? (
        !runs.length ? (
          <p className="rounded-2xl border border-stone-200 bg-white p-5 text-center text-sm text-stone-600">
            No runs yet. Play Rush to set your first score.
          </p>
        ) : (
          <ol className="space-y-2">
            {runs.map((run, index) => {
              const rank = index + 1;
              const style = getPodiumStyle(rank);
              const isMe = run.nickname.trim().toLowerCase() === myNickname;
              return (
                <li
                  key={run.id}
                  className={`min-w-0 rounded-2xl border p-3.5 shadow-xs transition sm:p-4 ${style.card} ${
                    isMe ? 'outline-2 outline-offset-1 outline-amber-600/70' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <RankBadge rank={rank} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="truncate font-bold text-stone-900">{run.nickname}</h2>
                        {rank <= 3 && (
                          <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-stone-700 ring-1 ring-stone-200/80">
                            {style.label}
                          </span>
                        )}
                        {isMe && (
                          <span className="rounded-full bg-stone-900 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                            You
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-stone-600">
                        {run.solvedCount}/{run.attemptedCount} solved · {Math.round(run.accuracy * 100)}% accuracy · {run.hardSolved} hard
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone-500">
                        Best streak {run.streakBest}
                        {run.rankRange ? ` · ${run.rankRange}` : ''} ·{' '}
                        <time dateTime={run.finishedAt}>
                          {new Date(run.finishedAt).toLocaleDateString()}
                        </time>
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="block text-xl font-extrabold tabular-nums text-stone-900">
                        {run.score}
                      </span>
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                        pts
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )
      ) : loadingCloud ? (
        <p className="rounded-2xl border border-stone-200 bg-white p-5 text-center text-sm text-stone-600">
          Loading leaderboard…
        </p>
      ) : !cloudEntries.length ? (
        <p className="rounded-2xl border border-stone-200 bg-white p-5 text-center text-sm text-stone-600">
          No PK leaderboard scores yet. Finish a live PK challenge to appear on the podium!
        </p>
      ) : (
        <ol className="space-y-2">
          {cloudEntries.map((entry, index) => {
            const rank = index + 1;
            const style = getPodiumStyle(rank);
            const isMe =
              entry.playerId === myPlayerId ||
              entry.name.trim().toLowerCase() === myNickname;
            return (
              <li
                key={entry.id}
                className={`min-w-0 rounded-2xl border p-3.5 shadow-xs transition sm:p-4 ${style.card} ${
                  isMe ? 'outline-2 outline-offset-1 outline-amber-600/70' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <RankBadge rank={rank} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="truncate font-bold text-stone-900">{entry.name}</h2>
                      {rank <= 3 && (
                        <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-stone-700 ring-1 ring-stone-200/80">
                          {style.label}
                        </span>
                      )}
                      {isMe && (
                        <span className="rounded-full bg-stone-900 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                          You
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-stone-600">
                      {entry.correctCount}/{entry.totalCount} solved ·{' '}
                      <span className="font-mono font-semibold">{formatTimeSec(entry.timeUsedSec)}</span>
                    </p>
                    <time className="mt-0.5 block text-[11px] text-stone-500" dateTime={entry.finishedAt}>
                      {new Date(entry.finishedAt).toLocaleString()}
                    </time>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="block text-xl font-extrabold tabular-nums text-stone-900">
                      {entry.score}
                    </span>
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                      pts
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
