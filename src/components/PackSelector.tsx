import { Check, Upload } from 'lucide-react';
import type { PackCategory, PuzzlePack } from '../utils/types';
import { inferPackCategory } from '../services/cloudPacks';

interface Props {
  packs: PuzzlePack[];
  value: string;
  disabled: boolean;
  disabledReason?: string;
  onChange: (id: string) => void;
  onOpenImporter?: () => void;
}

const CATEGORY_SECTIONS: { key: PackCategory; label: string; emptyText: string }[] = [
  { key: 'life-and-death', label: 'Life & Death', emptyText: 'No life & death packs available.' },
  { key: 'endgame', label: 'Endgame', emptyText: 'No endgame packs yet.' },
];

export function PackSelector({ packs, value, disabled, disabledReason, onChange, onOpenImporter }: Props) {
  const grouped = CATEGORY_SECTIONS.map((sec) => ({
    ...sec,
    items: packs.filter((p) => inferPackCategory(p) === sec.key),
  }));

  return (
    <div className="w-full max-w-full min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
          Choose a collection
        </span>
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
      </div>

      {disabled && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          {disabledReason ?? 'Finish the Rush run to switch packs.'}
        </p>
      )}

      <div className="space-y-4">
        {grouped.map((section) => (
          <div key={section.key} className="space-y-2">
            <h3 className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-stone-700">
              <span>{section.label}</span>
              <span className="font-semibold text-stone-400">{section.items.length}</span>
            </h3>
            {section.items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-200 bg-stone-50 px-3 py-2.5 text-xs text-stone-500">
                {section.emptyText}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {section.items.map((p) => {
                  const active = p.id === value;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => onChange(p.id)}
                      aria-pressed={active}
                      className={`flex min-h-[44px] w-full max-w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition disabled:opacity-60 ${
                        active
                          ? 'border-stone-900 bg-stone-900 text-white shadow-xs'
                          : 'border-stone-200 bg-stone-50 text-stone-900 hover:bg-stone-100'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
                          <span className="truncate">{p.title}</span>
                          {p.storage === 'local' && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                active ? 'bg-amber-300/20 text-amber-200' : 'bg-stone-200 text-stone-700'
                              }`}
                            >
                              private
                            </span>
                          )}
                        </div>
                        <div
                          className={`mt-0.5 truncate text-[11px] ${
                            active ? 'text-stone-300' : 'text-stone-500'
                          }`}
                        >
                          {p.count} puzzles · {p.license}
                        </div>
                      </div>
                      {active && <Check className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
