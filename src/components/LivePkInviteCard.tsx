import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Mail,
  MessageCircle,
  Play,
  Swords,
  Timer,
  AlertCircle,
  ArrowLeft,
} from 'lucide-react';
import {
  buildLiveChallengeInviteUrl,
  formatExpiryCountdown,
  getInviteRemainingMs,
  isChallengeExpired,
  type LiveChallengeDoc,
} from '../services/pkService';
import { buildEmailUrl, buildWhatsAppUrl, formatTimeLimitLabel } from '../utils/pkChallenge';

interface LivePkInviteCardProps {
  challenge: LiveChallengeDoc;
  nickname: string;
  onNicknameChange: (name: string) => void;
  onAccept: () => void;
  onDecline: () => void;
  onExpired: (challengeId: string) => void;
  busy?: boolean;
  errorMsg?: string;
}

export const LivePkInviteCard: React.FC<LivePkInviteCardProps> = ({
  challenge,
  nickname,
  onNicknameChange,
  onAccept,
  onDecline,
  onExpired,
  busy = false,
  errorMsg = '',
}) => {
  const [now, setNow] = useState(() => Date.now());
  const expired = isChallengeExpired(challenge, now);
  const remainingMs = getInviteRemainingMs(challenge.expiresAt, now);

  useEffect(() => {
    if (challenge.status !== 'waiting' || expired) return;
    const id = window.setInterval(() => {
      const next = Date.now();
      setNow(next);
      if (next > challenge.expiresAt) {
        window.clearInterval(id);
        onExpired(challenge.id);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [challenge.expiresAt, challenge.id, challenge.status, expired, onExpired]);

  const timeMinutes = `${Math.round(challenge.timeLimitSec / 60)} min`;
  const lowExpiry = remainingMs <= 30_000;
  const alreadyTaken = challenge.status === 'accepted' || challenge.status === 'completed';

  return (
    <section className="mx-auto w-full max-w-md px-2 py-4" aria-labelledby="live-invite-title">
      <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col items-center text-center">
          <div
            className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
              expired
                ? 'bg-red-100 text-red-700'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {expired ? <AlertCircle className="h-6 w-6" /> : <Swords className="h-6 w-6" />}
          </div>
          <p className="mt-2.5 text-[11px] font-bold uppercase tracking-widest text-amber-800">
            Live PK Challenge
          </p>
          <h1 id="live-invite-title" className="mt-1 text-xl font-extrabold text-stone-900 sm:text-2xl">
            {challenge.creatorName} challenged you
          </h1>
        </div>

        {/* Crisp essentials-only grid */}
        <dl className="mt-4 divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-stone-50/80 text-sm">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5">
            <dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">Difficulty</dt>
            <dd className="font-bold capitalize text-stone-900">
              {challenge.difficulty === 'mix' ? 'Mixed (Easy–Hard)' : challenge.difficulty}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5">
            <dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">Puzzles</dt>
            <dd className="font-bold text-stone-900">{challenge.puzzleCount} puzzles</dd>
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5">
            <dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">Time</dt>
            <dd className="font-bold text-stone-900">
              {timeMinutes}
              <span className="ml-1.5 text-xs font-medium text-stone-500">
                ({formatTimeLimitLabel(challenge.timeLimitSec).split(' ')[0]})
              </span>
            </dd>
          </div>
        </dl>

        {/* 1-line How to win */}
        <p className="mt-3 text-center text-xs font-medium text-stone-600">
          <strong className="text-stone-800">How to win:</strong> Most solved wins (faster time breaks ties).
        </p>

        {/* Live 3-minute invite expiry countdown */}
        {challenge.status === 'waiting' && (
          <div
            role="status"
            aria-live="polite"
            className={`mt-3 flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${
              expired
                ? 'border-red-200 bg-red-50 text-red-800'
                : lowExpiry
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            <Clock className="h-4 w-4 shrink-0" />
            {expired ? (
              <span>This invitation has expired. Ask your friend for a new link.</span>
            ) : (
              <span className="tabular-nums">
                Invite expires in <span className="font-mono">{formatExpiryCountdown(remainingMs)}</span>
              </span>
            )}
          </div>
        )}

        {alreadyTaken && !expired && (
          <div className="mt-3 rounded-xl border border-stone-200 bg-stone-100 px-3 py-2 text-center text-xs font-semibold text-stone-700">
            This challenge has already been accepted{challenge.opponentName ? ` by ${challenge.opponentName}` : ''}.
          </div>
        )}

        {!expired && !alreadyTaken && (
          <label className="mt-4 block text-left text-xs font-semibold text-stone-700">
            Your Nickname
            <input
              value={nickname}
              maxLength={24}
              placeholder="Anonymous Stone"
              onChange={(e) => onNicknameChange(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-base"
              autoComplete="off"
            />
          </label>
        )}

        {errorMsg && (
          <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-center text-xs font-semibold text-red-800">
            {errorMsg}
          </p>
        )}

        <button
          type="button"
          onClick={onAccept}
          disabled={expired || alreadyTaken || busy}
          className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-5 text-base font-bold text-white transition hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Play className="h-5 w-5" />
          {expired ? 'Invitation Expired' : busy ? 'Joining…' : 'Accept Challenge'}
        </button>

        <button
          type="button"
          onClick={onDecline}
          className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-700 hover:bg-stone-50"
        >
          Back to PK Room
        </button>

        {challenge.backend === 'local' && (
          <p className="mt-3 text-center text-[11px] text-stone-500">
            Running in local fallback mode (Firebase env vars not set).
          </p>
        )}
      </div>
    </section>
  );
};

interface LivePkWaitingCardProps {
  challenge: LiveChallengeDoc;
  shareBaseUrl?: string;
  onStartNow: () => void;
  onBack: () => void;
  onExpired: (challengeId: string) => void;
  onWeChatShare: (shortText: string, url: string) => void;
  onCopyText: (text: string, label: string) => void;
}

export const LivePkWaitingCard: React.FC<LivePkWaitingCardProps> = ({
  challenge,
  shareBaseUrl,
  onStartNow,
  onBack,
  onExpired,
  onWeChatShare,
  onCopyText,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const expired = isChallengeExpired(challenge, now);
  const remainingMs = getInviteRemainingMs(challenge.expiresAt, now);

  useEffect(() => {
    if (challenge.status !== 'waiting' || expired) return;
    const id = window.setInterval(() => {
      const next = Date.now();
      setNow(next);
      if (next > challenge.expiresAt) {
        window.clearInterval(id);
        onExpired(challenge.id);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [challenge.expiresAt, challenge.id, challenge.status, expired, onExpired]);

  const inviteUrl = buildLiveChallengeInviteUrl(challenge.id, shareBaseUrl);
  const timeMin = `${Math.round(challenge.timeLimitSec / 60)} min`;
  const diffLabel = challenge.difficulty === 'mix' ? 'Mixed' : challenge.difficulty;
  const shortText = `${challenge.creatorName} invited you to a live PK match! (${diffLabel} · ${challenge.puzzleCount} puzzles · ${timeMin}) Click the link within 3 min:`;
  const fullMessage = `${shortText}\n${inviteUrl}`;
  const emailSubject = `${challenge.creatorName} invited you to PK tsumego!`;
  const accepted = challenge.status === 'accepted';
  const lowExpiry = remainingMs <= 30_000;

  return (
    <section className="mx-auto w-full max-w-lg px-2 py-4" aria-labelledby="live-waiting-title">
      <div className="rounded-2xl border border-stone-200 bg-white p-5 text-center shadow-sm sm:p-6">
        <div
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ${
            accepted
              ? 'bg-emerald-100 text-emerald-700'
              : expired
              ? 'bg-red-100 text-red-700'
              : 'bg-amber-100 text-amber-800'
          }`}
        >
          {accepted ? (
            <Check className="h-6 w-6" />
          ) : expired ? (
            <AlertCircle className="h-6 w-6" />
          ) : (
            <Timer className="h-6 w-6" />
          )}
        </div>

        <h1 id="live-waiting-title" className="mt-2.5 text-xl font-extrabold text-stone-900 sm:text-2xl">
          {accepted
            ? `${challenge.opponentName ?? 'Opponent'} accepted!`
            : expired
            ? 'Invitation Expired'
            : 'Waiting for Friend…'}
        </h1>
        <p className="mt-1 text-xs text-stone-600">
          {challenge.difficulty === 'mix' ? 'Mixed' : challenge.difficulty} · {challenge.puzzleCount} puzzles · {timeMin}
        </p>

        {/* Status / live countdown banner */}
        <div
          role="status"
          aria-live="polite"
          className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
            accepted
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : expired
              ? 'border-red-200 bg-red-50 text-red-800'
              : lowExpiry
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-stone-200 bg-stone-50 text-stone-800'
          }`}
        >
          {accepted ? (
            <span>{challenge.opponentName ?? 'Your friend'} accepted your challenge! Starting now…</span>
          ) : expired ? (
            <span>This invitation has expired. Ask your friend for a new link or create a new challenge.</span>
          ) : (
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Clock className="h-4 w-4 shrink-0" />
              Link expires in <span className="font-mono">{formatExpiryCountdown(remainingMs)}</span>
            </span>
          )}
        </div>

        {challenge.backend === 'local' && (
          <p className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            <strong>Local fallback mode:</strong> Add <code>VITE_FIREBASE_*</code> variables in{' '}
            <code>.env</code> for cross-device live invites. Same-browser tabs sync automatically!
          </p>
        )}

        {!expired && !accepted && (
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <a
              href={buildWhatsAppUrl(fullMessage)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-sm font-bold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp
            </a>
            <a
              href={buildEmailUrl(emailSubject, fullMessage)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 text-sm font-bold text-white hover:bg-sky-700"
            >
              <Mail className="h-4 w-4" />
              Email
            </a>
            <button
              type="button"
              onClick={() => onWeChatShare(shortText, inviteUrl)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-green-700 px-3 text-sm font-bold text-white hover:bg-green-800"
            >
              <Check className="h-4 w-4" />
              WeChat
            </button>
            <button
              type="button"
              onClick={() => onCopyText(fullMessage, 'Live invite copied!')}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3 text-sm font-bold text-stone-800 hover:bg-stone-50"
            >
              <Copy className="h-4 w-4" />
              Copy Link
            </button>
          </div>
        )}

        {!expired && (
          <button
            type="button"
            onClick={onStartNow}
            className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-5 text-sm font-bold text-white hover:bg-stone-800"
          >
            <Play className="h-4 w-4" />
            {accepted ? 'Start Match Now' : 'Play My Turn Now'}
          </button>
        )}

        <button
          type="button"
          onClick={onBack}
          className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-4 text-sm font-semibold text-stone-800 hover:bg-stone-100"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to PK Room
        </button>
      </div>
    </section>
  );
};
