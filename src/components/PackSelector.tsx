import { Upload } from 'lucide-react';
import type { PuzzlePack } from '../utils/types';
interface Props {
  packs: PuzzlePack[];
  value: string;
  disabled: boolean;
  disabledReason?: string;
  onChange: (id: string) => void;
  onOpenImporter?: () => void;
}
export function PackSelector({ packs, value, disabled, disabledReason, onChange, onOpenImporter }: Props) {
  const pack = packs.find(p => p.id === value);
  return <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-wrap items-center gap-2 px-3 py-2 lg:px-6">
    <label htmlFor="puzzle-pack" className="text-xs font-semibold text-stone-700">Puzzle pack</label>
    <select id="puzzle-pack" value={value} disabled={disabled} onChange={e => onChange(e.target.value)}
      className="min-h-[44px] min-w-[160px] max-w-full flex-1 rounded-xl border border-stone-300 bg-white px-2 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-amber-700 disabled:opacity-60 sm:flex-none sm:max-w-sm">
      {packs.map(p => <option key={p.id} value={p.id}>{p.title} · {p.count}{p.storage === 'local' ? ' (private)' : ''}</option>)}
    </select>
    {onOpenImporter && (
      <button
        type="button"
        onClick={onOpenImporter}
        disabled={disabled}
        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-50 disabled:opacity-60"
      >
        <Upload className="h-3.5 w-3.5" />
        Import
      </button>
    )}
    {pack && <span className="min-w-0 break-words text-xs text-stone-600">{pack.license}</span>}
    {disabled && <span className="text-xs text-stone-600">{disabledReason ?? 'Finish the Rush run to switch packs.'}</span>}
  </div>;
}
