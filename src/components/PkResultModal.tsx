import React, { useEffect } from 'react';
import { Check, Copy, Mail, MessageCircle, RotateCcw, Send, X } from 'lucide-react';
import type { PkMatchRecord } from '../utils/pkChallenge';
import {
  buildEmailUrl,
  buildResultMessage,
  buildResultShortText,
  buildResultUrl,
  buildWhatsAppUrl,
  formatDuration,
  getPrizeById,
  isLocalShareHost,
  PRODUCTION_SHARE_URL,
} from '../utils/pkChallenge';
import { formatRankRange, type RankRange } from '../utils/rankScale';

interface PkResultModalProps {
  record: PkMatchRecord | null;
  onClose: () => void;
  onPkAgain: (difficulty: PkMatchRecord['difficulty'], count: number, rankRange?: RankRange) => void;
  onWeChatShare: (shortText: string, url: string) => void;
  onCopyText: (text: string, label: string) => void;
}

export const PkResultModal: React.FC<PkResultModalProps> = ({
  record,
  onClose,
  onPkAgain,
  onWeChatShare,
  onCopyText,
}) => {
  useEffect(() => {
    if (!record) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [record, onClose]);

  if (!record || !record.creator || !record.opponent || !record.outcome) return null;

  const isWin = record.outcome === 'win';
  const isLoss = record.outcome === 'loss';
  const prize = isWin ? getPrizeById(record.prizeId) : null;

  const resultPayload = {
    v: 1 as const,
    id: record.id,
    difficulty: record.difficulty,
    ...(record.rankRange ? { rankRange: record.rankRange } : {}),
    puzzleIds: record.puzzleIds,
    creatorName: record.creator.name,
    creator: record.creator,
    opponent: record.opponent,
  };
  const resultUrl = buildResultUrl(resultPayload, isLocalShareHost() ? PRODUCTION_SHARE_URL : undefined);
  const resultShortText = buildResultShortText(resultPayload);
  const resultMessage = buildResultMessage(resultPayload, resultUrl);
  const subject = isWin
    ? `PK Result: I won on Fun_with_Tsumego!`
    : isLoss
    ? `PK Result: You won! Rematch?`
    : `PK Result: Draw on Fun_with_Tsumego!`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pk-result-title"
      onClick={onClose}
    >
      <div
        className="animate-subtle-pop relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
          aria-label="Close result popup"
        >
          <X className="h-5 w-5" />
        </button>

        {isWin && prize ? (
          <>
            <div
              className={`mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br ${prize.accent} text-4xl shadow-md ring-4 ring-amber-100`}
              aria-hidden="true"
            >
              {prize.symbol}
            </div>
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
              Virtual Prize Unlocked
            </p>
            <h2 id="pk-result-title" className="mt-1 text-2xl font-extrabold text-stone-900">
              You Won!
            </h2>
            <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5">
              <div className="text-base font-bold text-amber-950">{prize.name}</div>
              <div className="text-xs text-amber-800">{prize.subtitle}</div>
            </div>
          </>
        ) : isLoss ? (
          <>
            <div
              className="mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-stone-100 text-4xl ring-4 ring-stone-200"
              aria-hidden="true"
            >
              ⚔️
            </div>
            <p className="text-xs font-bold uppercase tracking-widest text-red-700">
              Match Result
            </p>
            <h2 id="pk-result-title" className="mt-1 text-2xl font-extrabold text-stone-900">
              You lost! PK again?
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              Close match! Review your moves or start a fresh rematch right now.
            </p>
          </>
        ) : (
          <>
            <div
              className="mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-sky-100 text-4xl ring-4 ring-sky-200"
              aria-hidden="true"
            >
              🤝
            </div>
            <h2 id="pk-result-title" className="mt-1 text-2xl font-extrabold text-stone-900">
              It’s a Draw! PK again?
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              Identical score and time — settle it with a rematch!
            </p>
          </>
        )}

        <p className="mt-2 text-xs font-medium text-stone-500">
          {record.difficulty === 'mix' ? 'Mixed' : record.difficulty} · {formatRankRange(record.rankRange)} · {record.puzzleIds.length} puzzles
        </p>

        {/* Score comparison table */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 text-left">
          {[
            { label: 'Challenger', data: record.creator, highlight: record.role === 'creator' },
            { label: 'Opponent', data: record.opponent, highlight: record.role === 'opponent' },
          ].map(({ label, data, highlight }) => (
            <div
              key={label}
              className={`rounded-xl border p-3 ${
                highlight ? 'border-stone-900 bg-stone-50' : 'border-stone-200 bg-white'
              }`}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                {highlight ? `${label} (You)` : label}
              </div>
              <div className="mt-0.5 truncate text-sm font-bold text-stone-900">{data.name}</div>
              <div className="mt-1 text-lg font-extrabold tabular-nums text-stone-900">
                {data.solved}
                <span className="text-xs font-semibold text-stone-500"> / {data.total}</span>
              </div>
              <div className="text-xs tabular-nums text-stone-600">
                Time: {formatDuration(data.timeMs)}
              </div>
            </div>
          ))}
        </div>

        {/* Send result back (so the challenger gets their popup when returning!) */}
        {record.role === 'opponent' && (
          <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3 text-left">
            <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
              <Send className="h-3.5 w-3.5 text-amber-700" />
              Send result back to {record.creator.name}
            </div>
            <p className="mt-0.5 text-[11px] text-stone-500">
              So they see their prize or defeat popup when they return (no backend).
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <a
                href={buildWhatsAppUrl(resultMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </a>
              <a
                href={buildEmailUrl(subject, resultMessage)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-2.5 text-xs font-bold text-white hover:bg-sky-700"
              >
                <Mail className="h-4 w-4" />
                Email
              </a>
              <button
                type="button"
                onClick={() => onWeChatShare(resultShortText, resultUrl)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-green-700 px-2.5 text-xs font-bold text-white hover:bg-green-800"
              >
                <Check className="h-4 w-4" />
                WeChat
              </button>
              <button
                type="button"
                onClick={() => onCopyText(resultMessage, 'Result invite copied!')}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-2.5 text-xs font-bold text-stone-800 hover:bg-stone-100"
              >
                <Copy className="h-4 w-4" />
                Copy Invite
              </button>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => onPkAgain(record.difficulty, record.puzzleIds.length, record.rankRange)}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-4 text-sm font-bold text-white hover:bg-stone-800"
          >
            <RotateCcw className="h-4 w-4" />
            PK Again
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 hover:bg-stone-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
