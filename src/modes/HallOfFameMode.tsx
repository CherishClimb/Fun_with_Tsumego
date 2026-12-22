import { useEffect, useState } from 'react';
import { Award, Cloud, Crown, HardDrive, Medal, Trophy, Zap } from 'lucide-react';
import { getNickname } from '../utils/hallOfFame';
import {
  fetchChallengeKings,
  fetchLeaderboard,
  getCurrentPlayerIdSync,
  isLiveFirestoreEnabled,
  type ChallengeKingEntry,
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
  const [tab, setTab] = useState<'kings' | 'knackers'>('kings');
  const [kings, setKings] = useState<ChallengeKingEntry[]>([]);
  const [kingsSource, setKingsSource] = useState<'firestore' | 'local'>('local');
  const [knackers, setKnackers] = useState<LeaderboardEntry[]>([]);
  const [knackersSource, setKnackersSource] = useState<'firestore' | 'local'>('local');
  const [loading, setLoading] = useState(true);

  const myNickname = getNickname().trim().toLowerCase();
  const myPlayerId = getCurrentPlayerIdSync();
  const firebaseOn = isLiveFirestoreEnabled();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([fetchChallengeKings(packId, 25), fetchLeaderboard(packId, 25)])
      .then(([kRes, sRes]) => {
        if (cancelled) return;
        setKings(kRes.entries);
        setKingsSource(kRes.source);
        setKnackers(sRes.entries);
        setKnackersSource(sRes.source);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [packId]);

  const activeSource = tab === 'kings' ? kingsSource : knackersSource;

  return (
    <section className="mx-auto w-full max-w-2xl min-w-0 space-y-3 px-1" aria-labelledby="hall-title">
      <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 id="hall-title" className="flex items-center gap-2 text-xl font-extrabold text-stone-900">
              <Crown className="h-5 w-5 text-amber-600" />
              PK Hall of Fame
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

        {/* Two PK leaderboards: Challenge Kings (Wins) & Problem Knackers (Score) */}
        <div
          className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-stone-100 p-1"
          role="tablist"
          aria-label="PK leaderboards"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'kings'}
            onClick={() => setTab('kings')}
            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition ${
              tab === 'kings' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Crown className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span className="truncate">Challenge Kings</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'knackers'}
            onClick={() => setTab('knackers')}
            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition ${
              tab === 'knackers' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Zap className="h-3.5 w-3.5 shrink-0 text-[#b83227]" />
            <span className="truncate">Problem Knackers</span>
          </button>
        </div>

        <p className="mt-2.5 text-xs text-stone-600">
          {tab === 'kings'
            ? 'Most PK rounds won! Tie-break by win rate, then total points.'
            : 'Highest PK scores! Faster time breaks ties.'}{' '}
          <span className="text-stone-500">
            {activeSource === 'firestore'
              ? 'Synced via Cloud Firestore.'
              : firebaseOn
              ? 'Could not reach Firestore right now — showing local data.'
              : 'Local fallback mode.'}
          </span>
        </p>
      </div>

      {loading ? (
        <p className="rounded-2xl border border-stone-200 bg-white p-5 text-center text-sm text-stone-600">
          Loading PK rankings…
        </p>
      ) : tab === 'kings' ? (
        !kings.length ? (
          <p className="rounded-2xl border border-stone-200 bg-white p-5 text-center text-sm text-stone-600">
            No crowned Challenge Kings yet. Finish a live 2-player PK match to claim the throne!
          </p>
        ) : (
          <ol className="space-y-2">
            {kings.map((entry, index) => {
              const rank = index + 1;
              const style = getPodiumStyle(rank);
              const isMe =
                entry.playerId === myPlayerId ||
                entry.name.trim().toLowerCase() === myNickname;
              const winPct = entry.played > 0 ? Math.round((entry.wins / entry.played) * 100) : 0;
              return (
                <li
                  key={entry.playerId}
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
                        {entry.wins}W · {entry.losses}L
                        {entry.draws > 0 ? ` · ${entry.draws}D` : ''} · {winPct}% win rate
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone-500">
                        {entry.totalScore} total pts · {entry.totalSolved} solved
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="block text-xl font-extrabold tabular-nums text-stone-900">
                        {entry.wins}
                      </span>
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                        {entry.wins === 1 ? 'win' : 'wins'}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )
      ) : !knackers.length ? (
        <p className="rounded-2xl border border-stone-200 bg-white p-5 text-center text-sm text-stone-600">
          No Problem Knackers on the board yet. Finish a live PK match to crack the list!
        </p>
      ) : (
        <ol className="space-y-2">
          {knackers.map((entry, index) => {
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
