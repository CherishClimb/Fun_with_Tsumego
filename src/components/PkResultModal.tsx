import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Mail,
  MessageCircle,
  RotateCcw,
  Share2,
  Trophy,
  X,
} from 'lucide-react';
import type { PkMatchRecord } from '../utils/pkChallenge';
import {
  buildEmailUrl,
  buildResultMessage,
  buildResultShortText,
  buildResultUrl,
  buildWhatsAppUrl,
  formatDuration,
  formatTimeLimitLabel,
  getCreatorDisplayName,
  getPlayerPoints,
  getPrizeById,
  isLocalShareHost,
  PRODUCTION_SHARE_URL,
} from '../utils/pkChallenge';
import { formatRankRange, type RankRange } from '../utils/rankScale';
import { renderPkResultCard, type RenderedResultCard } from '../utils/pkResultCard';

interface PkResultModalProps {
  record: PkMatchRecord | null;
  totalTrophies: number;
  onClose: () => void;
  onBackToPkRoom: () => void;
  onPkAgain: (
    difficulty: PkMatchRecord['difficulty'],
    count: number,
    rankRange?: RankRange,
    timeLimitSec?: number
  ) => void;
  onWeChatShare: (shortText: string, url: string) => void;
  onCopyText: (text: string, label: string) => void;
}

export const PkResultModal: React.FC<PkResultModalProps> = ({
  record,
  totalTrophies,
  onClose,
  onBackToPkRoom,
  onPkAgain,
  onWeChatShare,
  onCopyText,
}) => {
  const [card, setCard] = useState<RenderedResultCard | null>(null);
  const [cardError, setCardError] = useState(false);

  useEffect(() => {
    if (!record) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [record, onClose]);

  useEffect(() => {
    if (!record || !record.creator || !record.opponent || !record.outcome) {
      setCard(null);
      return;
    }
    let cancelled = false;
    setCard(null);
    setCardError(false);

  const payload = {
    v: 1 as const,
    id: record.id,
    difficulty: record.difficulty,
    ...(record.rankRange ? { rankRange: record.rankRange } : {}),
    ...(record.timeLimitSec ? { timeLimitSec: record.timeLimitSec } : {}),
    puzzleIds: record.puzzleIds,
    creatorName: getCreatorDisplayName(record),
    creator: record.creator,
    opponent: record.opponent,
  };
    const url = buildResultUrl(payload, isLocalShareHost() ? PRODUCTION_SHARE_URL : undefined);

    renderPkResultCard(record, url, totalTrophies)
      .then((rendered) => {
        if (!cancelled) setCard(rendered);
      })
      .catch(() => {
        if (!cancelled) setCardError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [record, totalTrophies]);

  if (!record || !record.creator || !record.opponent || !record.outcome) return null;

  const isWin = record.outcome === 'win';
  const isLoss = record.outcome === 'loss';
  const prize = isWin ? getPrizeById(record.prizeId) : null;
  const creatorName = getCreatorDisplayName(record);

  const resultPayload = {
    v: 1 as const,
    id: record.id,
    difficulty: record.difficulty,
    ...(record.rankRange ? { rankRange: record.rankRange } : {}),
    ...(record.timeLimitSec ? { timeLimitSec: record.timeLimitSec } : {}),
    puzzleIds: record.puzzleIds,
    creatorName,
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

  const handleShareCard = async () => {
    if (!card) {
      onWeChatShare(resultShortText, resultUrl);
      return;
    }
    try {
      const file = new File([card.blob], card.fileName, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Fun_with_Tsumego PK Result',
          text: resultShortText,
          url: resultUrl,
        });
        return;
      }
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Fun_with_Tsumego PK Result',
          text: resultShortText,
          url: resultUrl,
        });
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
    // Desktop / unsupported fallback: download PNG + copy text
    handleDownloadCard();
    onCopyText(resultMessage, 'Card saved & result text copied — paste into WeChat/WhatsApp!');
  };

  const handleDownloadCard = () => {
    if (!card) return;
    const link = document.createElement('a');
    link.href = card.dataUrl;
    link.download = card.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/70 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pk-result-title"
      onClick={onClose}
    >
      <div
        className="animate-subtle-pop relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 text-center shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-white/95 text-stone-700 hover:bg-stone-100"
          aria-label="Close result popup"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Winner badge + virtual prize + +1 Trophy counter */}
        <div className="pr-10 text-left">
          {isWin && prize ? (
            <div className="flex items-center gap-3">
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${prize.accent} text-2xl shadow-sm ring-2 ring-amber-200`}
                aria-hidden="true"
              >
                {prize.symbol}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span id="pk-result-title" className="text-lg font-extrabold text-stone-900">
                    You Won!
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900 ring-1 ring-amber-300">
                    <Trophy className="h-3 w-3" />
                    +1 Trophy ({totalTrophies})
                  </span>
                </div>
                <p className="truncate text-xs font-semibold text-amber-800">
                  {prize.name} · {prize.subtitle}
                </p>
              </div>
            </div>
          ) : isLoss ? (
            <div>
              <h2 id="pk-result-title" className="text-lg font-extrabold text-stone-900">
                You lost! PK again?
              </h2>
              <p className="text-xs text-stone-600">
                {creatorName} ({record.creator.gaveUp ? 'Gave up' : `${getPlayerPoints(record.creator)} pts`}) vs{' '}
                {record.opponent.name} ({record.opponent.gaveUp ? 'Gave up' : `${getPlayerPoints(record.opponent)} pts`}) ·{' '}
                {formatRankRange(record.rankRange)} · {formatTimeLimitLabel(record.timeLimitSec)}
              </p>
            </div>
          ) : (
            <div>
              <h2 id="pk-result-title" className="text-lg font-extrabold text-stone-900">
                It’s a Draw! PK again?
              </h2>
              <p className="text-xs text-stone-600">
                {record.creator.gaveUp && record.opponent.gaveUp
                  ? 'Both players gave up'
                  : `Identical score (${getPlayerPoints(record.creator)} pts) & time (${formatDuration(record.creator.timeMs)})`}{' '}
                · {formatRankRange(record.rankRange)} · {formatTimeLimitLabel(record.timeLimitSec)}
              </p>
            </div>
          )}
        </div>

        {/* Rendered PNG Trophy Card with offline scannable QR code */}
        <div className="mt-3 overflow-hidden rounded-xl border border-stone-200 bg-stone-900 shadow-md">
          {card ? (
            <img
              src={card.dataUrl}
              alt={`PK result card showing ${creatorName} vs ${record.opponent.name}`}
              className="block w-full h-auto"
            />
          ) : cardError ? (
            <div className="grid grid-cols-2 gap-2.5 bg-stone-50 p-4 text-left">
              {[
                { label: 'Challenger', data: record.creator, highlight: record.role === 'creator' },
                { label: 'Opponent', data: record.opponent, highlight: record.role === 'opponent' },
              ].map(({ label, data, highlight }) => (
                <div
                  key={label}
                  className={`rounded-xl border p-3 ${highlight ? 'border-stone-900 bg-white' : 'border-stone-200 bg-white'}`}
                >
                  <div className="text-[10px] font-bold uppercase text-stone-500">{label}</div>
                  <div className="truncate text-sm font-bold text-stone-900">{data.name}</div>
                  <div className={`text-lg font-extrabold tabular-nums ${data.gaveUp ? 'text-red-700' : 'text-stone-900'}`}>
                    {data.gaveUp ? 'Gave up' : `${getPlayerPoints(data)} pts`}
                  </div>
                  <div className="text-xs text-stone-600">
                    {data.solved}/{data.total} solved · {formatDuration(data.timeMs)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex aspect-[4/5] w-full items-center justify-center text-xs font-semibold text-amber-200">
              Generating Trophy Card…
            </div>
          )}
        </div>

        {/* Primary CTA directly under the trophy card: Rematch + Back to PK Room */}
        <div className="mt-3.5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => onPkAgain(record.difficulty, record.puzzleIds.length, record.rankRange, record.timeLimitSec)}
            className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 text-sm font-bold text-white shadow-sm hover:bg-stone-800"
          >
            <RotateCcw className="h-4 w-4" />
            Rematch (PK Again)
          </button>
          <button
            type="button"
            onClick={onBackToPkRoom}
            className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-4 text-sm font-bold text-stone-800 hover:bg-stone-100"
          >
            <ArrowLeft className="h-4 w-4" />
            PK Room
          </button>
        </div>

        {/* Share Card & Save PNG row */}
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleShareCard}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 text-sm font-bold text-white hover:bg-amber-700"
          >
            <Share2 className="h-4 w-4" />
            Share Card
          </button>
          <button
            type="button"
            onClick={handleDownloadCard}
            disabled={!card}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-sm font-bold text-stone-800 hover:bg-stone-50 disabled:opacity-45"
          >
            <Download className="h-4 w-4" />
            Save PNG
          </button>
        </div>

        {/* Direct app handoffs */}
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          <a
            href={buildWhatsAppUrl(resultMessage)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] flex-col items-center justify-center rounded-xl bg-emerald-600 px-1 text-[11px] font-bold text-white hover:bg-emerald-700"
          >
            <MessageCircle className="h-4 w-4" />
            <span>WhatsApp</span>
          </a>
          <button
            type="button"
            onClick={() => onWeChatShare(resultShortText, resultUrl)}
            className="inline-flex min-h-[44px] flex-col items-center justify-center rounded-xl bg-green-700 px-1 text-[11px] font-bold text-white hover:bg-green-800"
          >
            <Check className="h-4 w-4" />
            <span>WeChat</span>
          </button>
          <a
            href={buildEmailUrl(subject, resultMessage)}
            className="inline-flex min-h-[44px] flex-col items-center justify-center rounded-xl bg-sky-600 px-1 text-[11px] font-bold text-white hover:bg-sky-700"
          >
            <Mail className="h-4 w-4" />
            <span>Email</span>
          </a>
          <button
            type="button"
            onClick={() => onCopyText(resultMessage, 'Result invite copied!')}
            className="inline-flex min-h-[44px] flex-col items-center justify-center rounded-xl border border-stone-300 bg-white px-1 text-[11px] font-bold text-stone-800 hover:bg-stone-50"
          >
            <Copy className="h-4 w-4" />
            <span>Copy</span>
          </button>
        </div>

        <p className="mt-2.5 text-[11px] text-stone-500">
          Trophies are saved locally on this device (no login required).
        </p>
      </div>
    </div>
  );
};
