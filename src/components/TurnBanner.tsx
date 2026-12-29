import type { Color } from '../utils/types';

export function TurnBanner({ color, replying = false, label }: { color: Color; replying?: boolean; label?: string }) {
  return <div className="turn-banner" role="status" aria-live="polite" aria-atomic="true">
    <span aria-hidden="true" className={`turn-stone ${color === 'B' ? 'turn-stone-black' : 'turn-stone-white'}`} />
    <span className="min-w-0">
      <span className="block text-lg font-extrabold leading-tight tracking-wide sm:text-xl">
        {label ?? `${color === 'B' ? 'BLACK' : 'WHITE'} ${replying ? 'REPLIES…' : 'TO PLAY'}`}
      </span>
      {replying && <span className="text-xs font-medium text-stone-500">Watch the response</span>}
    </span>
  </div>;
}
