import type { PuzzlePack } from '../utils/types';
import React, { useEffect } from 'react';
import { ExternalLink, ShieldCheck, X } from 'lucide-react';

interface CreditsModalProps {
  pack?: PuzzlePack;
  open: boolean;
  onClose: () => void;
  totalPuzzles: number;
}

export const CreditsModal: React.FC<CreditsModalProps> = ({ open, onClose, totalPuzzles, pack }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="credits-title"
      onClick={onClose}
    >
      <div
        className="animate-subtle-pop relative flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-stone-100 px-5 py-4">
          <div className="min-w-0">
            <h2 id="credits-title" className="text-lg font-bold text-stone-900 sm:text-xl">
              Credits &amp; License
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Open-licensed Go / Weiqi tsumego collection ({totalPuzzles} puzzles loaded)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
            aria-label="Close credits"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm leading-relaxed text-stone-700">
          {pack && <div className="break-words rounded-xl border border-stone-200 bg-stone-50 p-3">
            <h3 className="font-bold">Active pack: {pack.title}</h3>
            <p>{pack.attribution?.source ?? pack.title} · {pack.license}</p>
            {pack.attribution?.repoUrl && <a className="inline-flex min-h-[44px] items-center underline" href={pack.attribution.repoUrl} target="_blank" rel="noopener noreferrer">Pack source</a>}
            {pack.attribution?.licenseUrl && <a className="ml-3 inline-flex min-h-[44px] items-center underline" href={pack.attribution.licenseUrl} target="_blank" rel="noopener noreferrer">Pack license</a>}
          </div>}
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <h3 className="font-bold text-stone-900">Problem Collection Attribution</h3>
            <p className="mt-1">
              The included GoGameGuru problems are sourced from the{' '}
              <strong>GoGameGuru problem collection</strong> by{' '}
              <strong>Younggil An &amp; David Ormerod</strong>.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <a
                href="https://github.com/gogameguru/go-problems"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-stone-800 hover:bg-amber-50"
              >
                <span className="truncate">github.com/gogameguru/go-problems</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
              <a
                href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-stone-800 hover:bg-amber-50"
              >
                <span className="truncate">CC BY-NC-SA 4.0 License</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs text-stone-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <p>
              <strong>Strictly Non-Commercial &amp; Privacy-First:</strong> Zero ads, zero paywalls,
              zero cookies, zero analytics, and zero backend. All streaks, solved puzzle IDs, and
              personal bests are stored exclusively in your browser&apos;s{' '}
              <code className="rounded bg-stone-200/80 px-1 py-0.5">localStorage</code>.
            </p>
          </div>

          <p className="text-xs text-stone-500">
            Rank tags are AI-estimated approximations via KataGo, not official human ratings.
          </p>
          <p className="text-xs text-stone-500">
            Personal Endgame lectures retain their own source attribution, shown in the Endgame
            screen. The supplied lecture-379.sgf credits Zhao YuHong 7p and Guo Juan 5p.
            Its exercises follow the lecture comments and recorded lines.
          </p>
          <p className="text-xs text-stone-500">
            Tip for touch screens: tap an intersection once to preview a ghost stone, then tap the
            same intersection again to confirm your move. On desktop, hover previews and a single
            click places immediately.
          </p>
        </div>

        <div className="shrink-0 border-t border-stone-100 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-stone-900 px-4 text-sm font-semibold text-white hover:bg-stone-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
