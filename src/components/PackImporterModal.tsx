import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  FileUp,
  FolderOpen,
  Pencil,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { Difficulty, PackCategory, Puzzle, PuzzlePack } from '../utils/types';
import { parsePuzzleArray } from '../utils/puzzlePacks';
import { parseSgfToPuzzle } from '../utils/sgfParser';
import { validatePuzzleSemantics, type PuzzleValidationResult } from '../utils/puzzleValidator';
import { convertWeiqiLabPayload, isWeiqiLabPayload } from '../utils/weiqiLabAdapter';
import {
  buildManifestSnippet,
  deleteCustomPack,
  loadCustomPackData,
  saveCustomPack,
  slugifyPackId,
  stripRuntimeFieldsForExport,
} from '../utils/customPacks';

import {
  deleteCloudPack,
  inferPackCategory,
  loadCloudPackData,
  publishCloudPack,
} from '../services/cloudPacks';

type DetectedFormat = 'none' | 'sgf' | 'canonical' | 'weiqi-lab' | 'mixed';

interface PreviewEntry {
  puzzle: Puzzle;
  validation: PuzzleValidationResult;
  parserWarnings: string[];
}

interface SkippedFile {
  name: string;
  reason: string;
}

interface PackImporterModalProps {
  open: boolean;
  onClose: () => void;
  builtInPackIds: string[];
  customPacks: PuzzlePack[];
  cloudPacks?: PuzzlePack[];
  isAdmin?: boolean;
  onPackSaved: (pack: PuzzlePack, openNow: boolean) => void;
  onPackDeleted: (packId: string) => void;
  onCloudPackPublished?: (pack: PuzzlePack, openNow: boolean) => void;
  onCloudPackDeleted?: (packId: string) => void;
  onCopyText: (text: string, label: string) => void;
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const PackImporterModal: React.FC<PackImporterModalProps> = ({
  open,
  onClose,
  builtInPackIds,
  customPacks,
  cloudPacks = [],
  isAdmin = false,
  onPackSaved,
  onPackDeleted,
  onCloudPackPublished,
  onCloudPackDeleted,
  onCopyText,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [format, setFormat] = useState<DetectedFormat>('none');
  const [entries, setEntries] = useState<PreviewEntry[]>([]);
  const [skipped, setSkipped] = useState<SkippedFile[]>([]);
  const [defaultDifficulty, setDefaultDifficulty] = useState<Difficulty>('intermediate');
  const [strictValidation, setStrictValidation] = useState(true);
  const [showDetails, setShowDetails] = useState(false);

  // Pack metadata
  const [title, setTitle] = useState('');
  const [packId, setPackId] = useState('');
  const [idEdited, setIdEdited] = useState(false);
  const [license, setLicense] = useState('Local / Personal');
  const [source, setSource] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [licenseUrl, setLicenseUrl] = useState('');
  const [unlistedMoves, setUnlistedMoves] = useState<'wrong' | 'uncovered'>('wrong');
  const [category, setCategory] = useState<PackCategory>('life-and-death');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const effectivePackId = useMemo(() => {
    const base = slugifyPackId(idEdited ? packId : title || 'custom-pack');
    return base;
  }, [idEdited, packId, title]);

  const idConflictsBuiltIn = builtInPackIds.includes(effectivePackId);

  const importablePuzzles = useMemo(() => {
    const seen = new Set<string>();
    const out: Puzzle[] = [];
    for (const e of entries) {
      if (strictValidation && !e.validation.valid) continue;
      let id = e.puzzle.id;
      if (seen.has(id)) {
        let n = 2;
        while (seen.has(`${id}-${n}`)) n += 1;
        id = `${id}-${n}`;
      }
      seen.add(id);
      out.push({ ...e.puzzle, id, unlistedMoves });
    }
    return out;
  }, [entries, strictValidation, unlistedMoves]);

  const summary = useMemo(() => {
    let validCount = 0;
    let errorCount = 0;
    let warningCount = 0;
    for (const e of entries) {
      if (e.validation.valid) validCount += 1;
      else errorCount += 1;
      if (e.validation.warnings.length > 0 || e.parserWarnings.length > 0) warningCount += 1;
    }
    return { validCount, errorCount, warningCount };
  }, [entries]);

  if (!open) return null;

  const resetImport = () => {
    setFormat('none');
    setEntries([]);
    setSkipped([]);
    setErrorMsg('');
    setShowDetails(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setBusy(true);
    setErrorMsg('');
    const nextEntries: PreviewEntry[] = [];
    const nextSkipped: SkippedFile[] = [];
    const formatsSeen = new Set<DetectedFormat>();

    try {
      for (const file of files) {
        const lower = file.name.toLowerCase();
        const text = await file.text();

        if (lower.endsWith('.sgf')) {
          formatsSeen.add('sgf');
          try {
            const { puzzle, warnings } = parseSgfToPuzzle(text, {
              sourceName: file.name,
              difficulty: defaultDifficulty,
            });
            const validation = validatePuzzleSemantics(puzzle);
            nextEntries.push({ puzzle, validation, parserWarnings: warnings });
          } catch (err) {
            nextSkipped.push({
              name: file.name,
              reason: err instanceof Error ? err.message : 'Invalid SGF file.',
            });
          }
        } else if (lower.endsWith('.json')) {
          let parsedJson: unknown;
          try {
            parsedJson = JSON.parse(text);
          } catch {
            nextSkipped.push({ name: file.name, reason: 'Invalid JSON syntax.' });
            continue;
          }

          if (isWeiqiLabPayload(parsedJson)) {
            formatsSeen.add('weiqi-lab');
            const conv = convertWeiqiLabPayload(parsedJson, {
              defaultDifficulty,
              sourceLabel: file.name,
            });
            for (const s of conv.skipped) {
              nextSkipped.push({ name: `${file.name} (${s.id ?? `#${s.index + 1}`})`, reason: s.reason });
            }
            for (const p of conv.puzzles) {
              const validation = validatePuzzleSemantics(p);
              nextEntries.push({ puzzle: p, validation, parserWarnings: conv.warnings });
            }
            setUnlistedMoves('uncovered');
          } else {
            formatsSeen.add('canonical');
            try {
              const arr = Array.isArray(parsedJson)
                ? parsedJson
                : parsedJson && typeof parsedJson === 'object' && Array.isArray((parsedJson as { puzzles?: unknown }).puzzles)
                ? (parsedJson as { puzzles: unknown[] }).puzzles
                : null;
              if (!arr) {
                throw new Error('Expected a JSON array of puzzles or Weiqi Lab records.');
              }
              const parsed = parsePuzzleArray(arr, effectivePackId || 'preview');
              for (const p of parsed) {
                const { packId: _pid, localId, ...rest } = p;
                void _pid;
                const clean: Puzzle = { ...rest, id: localId ?? p.id };
                const validation = validatePuzzleSemantics(clean);
                nextEntries.push({ puzzle: clean, validation, parserWarnings: [] });
              }
            } catch (err) {
              nextSkipped.push({
                name: file.name,
                reason: err instanceof Error ? err.message : 'Unsupported JSON puzzle format.',
              });
            }
          }
        } else {
          nextSkipped.push({ name: file.name, reason: 'Unsupported file type (use .sgf or .json).' });
        }
      }

      const detected: DetectedFormat =
        formatsSeen.size === 0 ? 'none' : formatsSeen.size === 1 ? Array.from(formatsSeen)[0] : 'mixed';
      setFormat(detected);
      setEntries(nextEntries);
      setSkipped(nextSkipped);

      if (!title && files.length > 0) {
        const suggested =
          files.length === 1
            ? files[0].name.replace(/\.(sgf|json)$/i, '').replace(/[-_]+/g, ' ').trim()
            : `Imported Pack (${files.length} files)`;
        setTitle(suggested);
        setCategory(inferPackCategory({ id: suggested, title: suggested }));
      }
      if (detected === 'weiqi-lab' && !source) {
        setSource('Weiqi Lab export');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to read selected files.');
    } finally {
      setBusy(false);
    }
  };

  const buildPackMeta = (): PuzzlePack | null => {
    const cleanTitle = title.trim();
    const cleanLicense = license.trim();
    if (!cleanTitle) {
      setErrorMsg('Please enter a pack title.');
      return null;
    }
    if (!cleanLicense) {
      setErrorMsg('Please enter a license label (e.g., CC BY 4.0 or Local / Personal).');
      return null;
    }
    if (idConflictsBuiltIn) {
      setErrorMsg(`Pack ID "${effectivePackId}" is reserved by a built-in pack. Pick a different title or ID.`);
      return null;
    }
    const cleanRepo = repoUrl.trim();
    const cleanLicUrl = licenseUrl.trim();
    if (cleanRepo && !/^https:\/\//.test(cleanRepo)) {
      setErrorMsg('Repository URL must start with https://');
      return null;
    }
    if (cleanLicUrl && !/^https:\/\//.test(cleanLicUrl)) {
      setErrorMsg('License URL must start with https://');
      return null;
    }
    if (importablePuzzles.length === 0) {
      setErrorMsg('No valid puzzles ready to import.');
      return null;
    }
    return {
      id: effectivePackId,
      title: cleanTitle,
      license: cleanLicense,
      count: importablePuzzles.length,
      path: `/puzzles/${effectivePackId}.json`,
      category,
      storage: 'local',
      unlistedMoves,
      attribution: {
        source: source.trim() || cleanTitle,
        ...(cleanRepo ? { repoUrl: cleanRepo } : {}),
        ...(cleanLicUrl ? { licenseUrl: cleanLicUrl } : {}),
      },
    };
  };

  const handleSaveAndOpen = async () => {
    const pack = buildPackMeta();
    if (!pack) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const saved = await saveCustomPack(pack, importablePuzzles);
      resetImport();
      setTitle('');
      setPackId('');
      setIdEdited(false);
      setSource('');
      setRepoUrl('');
      setLicenseUrl('');
      onPackSaved(saved, true);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save pack locally.');
    } finally {
      setBusy(false);
    }
  };

  const handlePublishToCloud = async () => {
    const pack = buildPackMeta();
    if (!pack) return;
    setBusy(true);
    setErrorMsg('');
    setUploadProgress('Preparing chunks…');
    try {
      const { pack: published } = await publishCloudPack(
        pack,
        importablePuzzles,
        (done, total) => setUploadProgress(`Uploading chunk ${done}/${total}…`)
      );
      resetImport();
      setTitle('');
      setPackId('');
      setIdEdited(false);
      setSource('');
      setRepoUrl('');
      setLicenseUrl('');
      onCloudPackPublished?.(published, true);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish pack to Cloud Firestore.');
    } finally {
      setBusy(false);
      setUploadProgress('');
    }
  };

  const handleExportCloud = async (pack: PuzzlePack) => {
    try {
      const data = await loadCloudPackData(pack);
      downloadJson(`${pack.id}.json`, stripRuntimeFieldsForExport(data.all));
      onCopyText(buildManifestSnippet(pack, data.all.length), 'Cloud pack exported & manifest snippet copied!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export cloud pack.');
    }
  };

  const handleDeleteCloud = async (pack: PuzzlePack) => {
    if (!window.confirm(`Delete published cloud pack "${pack.title}" for ALL users?`)) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await deleteCloudPack(pack.id);
      onCloudPackDeleted?.(pack.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete cloud pack.');
    } finally {
      setBusy(false);
    }
  };

  const handleEditPack = async (pack: PuzzlePack, kind: 'cloud' | 'local') => {
    setBusy(true);
    setErrorMsg('');
    try {
      const data = kind === 'cloud' ? await loadCloudPackData(pack) : await loadCustomPackData(pack);
      const loadedEntries: PreviewEntry[] = data.all.map((p) => {
        const { packId: _pid, localId, ...rest } = p;
        void _pid;
        const clean: Puzzle = { ...rest, id: localId ?? p.id };
        return {
          puzzle: clean,
          validation: validatePuzzleSemantics(clean),
          parserWarnings: [],
        };
      });
      setFormat('canonical');
      setEntries(loadedEntries);
      setSkipped([]);
      setTitle(pack.title);
      setPackId(pack.id);
      setIdEdited(true);
      setLicense(pack.license);
      setSource(pack.attribution?.source ?? '');
      setRepoUrl(pack.attribution?.repoUrl ?? '');
      setLicenseUrl(pack.attribution?.licenseUrl ?? '');
      setUnlistedMoves(pack.unlistedMoves ?? 'wrong');
      setCategory(inferPackCategory(pack));
      setShowDetails(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load pack for editing.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetAllDifficulty = (diff: Difficulty) => {
    setEntries((prev) =>
      prev.map((e) => ({
        ...e,
        puzzle: { ...e.puzzle, difficulty: diff },
      }))
    );
  };

  const handleSetPuzzleDifficulty = (idx: number, diff: Difficulty) => {
    setEntries((prev) =>
      prev.map((e, i) => (i === idx ? { ...e, puzzle: { ...e.puzzle, difficulty: diff } } : e))
    );
  };

  const handleRemovePuzzle = (idx: number) => {
    setEntries((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleExportCurrent = () => {
    const pack = buildPackMeta();
    if (!pack) return;
    downloadJson(`${pack.id}.json`, stripRuntimeFieldsForExport(importablePuzzles));
    onCopyText(buildManifestSnippet(pack, importablePuzzles.length), 'Pack downloaded & manifest snippet copied!');
  };

  const handleExportSaved = async (pack: PuzzlePack) => {
    try {
      const data = await loadCustomPackData(pack);
      downloadJson(`${pack.id}.json`, stripRuntimeFieldsForExport(data.all));
      onCopyText(buildManifestSnippet(pack, data.all.length), 'Pack exported & manifest snippet copied!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export local pack.');
    }
  };

  const handleDeleteSaved = async (pack: PuzzlePack) => {
    if (!window.confirm(`Delete local pack "${pack.title}" from this device?`)) return;
    await deleteCustomPack(pack.id);
    onPackDeleted(pack.id);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="importer-title"
      onClick={onClose}
    >
      <div
        className="animate-subtle-pop relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="importer-title" className="text-xl font-extrabold text-stone-900">
              Import Puzzle Pack
            </h2>
            <p className="mt-0.5 text-xs text-stone-600">
              Load <strong>.sgf</strong>, canonical pack <strong>.json</strong>, or{' '}
              <strong>Weiqi Lab</strong> JSON locally in your browser (zero upload, stored on this device).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
            aria-label="Close importer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* File Drop Zone */}
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="flex items-center gap-2 font-semibold text-stone-700">
              Default difficulty:
              <select
                value={defaultDifficulty}
                onChange={(e) => setDefaultDifficulty(e.target.value as Difficulty)}
                className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-2 text-xs font-semibold text-stone-900"
              >
                <option value="easy">Easy</option>
                <option value="intermediate">Intermediate</option>
                <option value="hard">Hard</option>
              </select>
            </label>
            {entries.length > 0 && (
              <button
                type="button"
                onClick={resetImport}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-100"
              >
                Clear preview
              </button>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files?.length) {
                void processFiles(e.dataTransfer.files);
              }
            }}
            className={`rounded-2xl border-2 border-dashed p-5 text-center transition ${
              dragging ? 'border-amber-500 bg-amber-50' : 'border-stone-300 bg-stone-50'
            }`}
          >
            <FileUp className="mx-auto h-7 w-7 text-stone-500" />
            <p className="mt-2 text-sm font-semibold text-stone-800">
              Drop .sgf or .json files here
            </p>
            <p className="mt-0.5 text-xs text-stone-500">
              Supports multiple SGFs, canonical puzzle arrays, or Weiqi Lab exports.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".sgf,.json"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) void processFiles(e.target.files);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-stone-900 px-4 text-sm font-bold text-white hover:bg-stone-800 disabled:opacity-50"
            >
              <FolderOpen className="h-4 w-4" />
              {busy ? 'Reading files…' : 'Choose Files'}
            </button>
          </div>
        </div>

        {/* Validation Preview */}
        {(entries.length > 0 || skipped.length > 0) && (
          <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wide text-stone-600">
                Detected:{' '}
                <span className="text-stone-900">
                  {format === 'weiqi-lab'
                    ? 'Weiqi Lab JSON'
                    : format === 'canonical'
                    ? 'Canonical JSON Array'
                    : format === 'sgf'
                    ? 'SGF Puzzle(s)'
                    : format === 'mixed'
                    ? 'Mixed (SGF + JSON)'
                    : 'Unknown'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowDetails((s) => !s)}
                className="inline-flex min-h-[44px] items-center rounded-xl px-2.5 text-xs font-semibold text-amber-800 underline underline-offset-2"
              >
                {showDetails ? 'Hide puzzles' : 'Inspect / Edit puzzles'}
              </button>
            </div>

            <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl bg-white p-2 ring-1 ring-emerald-200">
                <div className="flex items-center justify-center gap-1 font-extrabold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {summary.validCount}
                </div>
                <div className="text-[11px] text-stone-500">Valid</div>
              </div>
              <div className="rounded-xl bg-white p-2 ring-1 ring-amber-200">
                <div className="flex items-center justify-center gap-1 font-extrabold text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {summary.warningCount}
                </div>
                <div className="text-[11px] text-stone-500">Warnings</div>
              </div>
              <div className="rounded-xl bg-white p-2 ring-1 ring-red-200">
                <div className="flex items-center justify-center gap-1 font-extrabold text-red-700">
                  <XCircle className="h-3.5 w-3.5" />
                  {summary.errorCount + skipped.length}
                </div>
                <div className="text-[11px] text-stone-500">Errors / Skipped</div>
              </div>
            </div>

            <label className="mt-2.5 flex items-center gap-2 text-xs text-stone-700">
              <input
                type="checkbox"
                checked={strictValidation}
                onChange={(e) => setStrictValidation(e.target.checked)}
                className="h-4 w-4 rounded border-stone-400"
              />
              Skip puzzles with Go-rules / missing-answer errors ({summary.errorCount} affected)
            </label>

            {entries.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-stone-600">Set all level:</span>
                {(['easy', 'intermediate', 'hard'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleSetAllDifficulty(d)}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold capitalize text-stone-800 hover:bg-stone-100"
                  >
                    {d === 'intermediate' ? 'Med' : d}
                  </button>
                ))}
              </div>
            )}

            {showDetails && (
              <div className="mt-3 max-h-60 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {skipped.map((s, idx) => (
                  <div key={`skip-${idx}`} className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-red-900">
                    <strong>SKIP {s.name}:</strong> {s.reason}
                  </div>
                ))}
                {entries.map((e, idx) => (
                  <div
                    key={`${e.puzzle.id}-${idx}`}
                    className={`rounded-lg border px-2.5 py-1.5 ${
                      e.validation.valid
                        ? 'border-emerald-200 bg-white text-stone-800'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                      <span className="min-w-0 flex-1 truncate">{e.puzzle.title}</span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="text-[11px] font-normal text-stone-500">
                          {e.puzzle.boardSize}×{e.puzzle.boardSize}
                        </span>
                        <select
                          aria-label={`Difficulty for ${e.puzzle.title}`}
                          value={e.puzzle.difficulty}
                          onChange={(ev) => handleSetPuzzleDifficulty(idx, ev.target.value as Difficulty)}
                          className="min-h-[44px] rounded-lg border border-stone-300 bg-white px-2 text-xs font-semibold text-stone-800"
                        >
                          <option value="easy">Easy</option>
                          <option value="intermediate">Med</option>
                          <option value="hard">Hard</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRemovePuzzle(idx)}
                          aria-label={`Remove ${e.puzzle.title}`}
                          title="Remove question"
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {e.validation.errors.length > 0 && (
                      <div className="mt-0.5 text-[11px] text-red-800">
                        Errors: {e.validation.errors.slice(0, 2).join(' ')}
                      </div>
                    )}
                    {(e.validation.warnings.length > 0 || e.parserWarnings.length > 0) && (
                      <div className="mt-0.5 text-[11px] text-amber-800">
                        Warnings: {[...e.parserWarnings, ...e.validation.warnings].slice(0, 2).join(' ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Pack Metadata */}
        {entries.length > 0 && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-stone-700">
                Pack Title *
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="My Tsumego Pack"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Pack ID (kebab-case)
                <input
                  value={idEdited ? packId : effectivePackId}
                  onChange={(e) => {
                    setIdEdited(true);
                    setPackId(e.target.value);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 font-mono text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="text-xs font-semibold text-stone-700">
                Category
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PackCategory)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-2 text-sm"
                >
                  <option value="life-and-death">Life &amp; Death</option>
                  <option value="endgame">Endgame</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-stone-700">
                License *
                <input
                  value={license}
                  onChange={(e) => setLicense(e.target.value)}
                  placeholder="CC BY 4.0 / Public Domain"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Unlisted Moves Policy
                <select
                  value={unlistedMoves}
                  onChange={(e) => setUnlistedMoves(e.target.value as 'wrong' | 'uncovered')}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-2 text-sm"
                >
                  <option value="wrong">wrong (strict — like GoGameGuru)</option>
                  <option value="uncovered">uncovered (neutral — like Weiqi Lab / Guanzipu)</option>
                </select>
              </label>
            </div>

            <label className="block text-xs font-semibold text-stone-700">
              Attribution Source
              <input
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="Author / collection credit"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-stone-700">
                Source Repo URL (optional, https://)
                <input
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-stone-700">
                License URL (optional, https://)
                <input
                  value={licenseUrl}
                  onChange={(e) => setLicenseUrl(e.target.value)}
                  placeholder="https://creativecommons.org/..."
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
                />
              </label>
            </div>

            {errorMsg && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {errorMsg}
              </p>
            )}

            {uploadProgress && (
              <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                {uploadProgress}
              </p>
            )}

            <div className="flex flex-col gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => void handlePublishToCloud()}
                  disabled={busy || importablePuzzles.length === 0 || idConflictsBuiltIn}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
                >
                  <Cloud className="h-4 w-4" />
                  {busy ? uploadProgress || 'Publishing…' : `Publish for All Users (${importablePuzzles.length})`}
                </button>
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={handleSaveAndOpen}
                  disabled={busy || importablePuzzles.length === 0 || idConflictsBuiltIn}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 text-sm font-bold text-white hover:bg-stone-800 disabled:opacity-45"
                >
                  Save Private — Admin Only ({importablePuzzles.length})
                </button>
                <button
                  type="button"
                  onClick={handleExportCurrent}
                  disabled={importablePuzzles.length === 0 || idConflictsBuiltIn}
                  className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 text-sm font-bold text-stone-800 hover:bg-stone-50 disabled:opacity-45"
                >
                  <Download className="h-4 w-4" />
                  Export JSON
                </button>
              </div>
            </div>
          </div>
        )}

        {entries.length === 0 && errorMsg && (
          <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            {errorMsg}
          </p>
        )}

        {/* Published Cloud Packs Manager (Admin only) */}
        {isAdmin && cloudPacks.length > 0 && (
          <div className="mt-5 border-t border-stone-200 pt-4">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
              <Cloud className="h-4 w-4 text-emerald-700" />
              Published Cloud Packs (visible to all users)
            </h3>
            <ul className="mt-2 space-y-2">
              {cloudPacks.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-stone-900">{p.title}</div>
                    <div className="text-xs text-stone-600">
                      {inferPackCategory(p) === 'endgame' ? 'Endgame' : 'Life & Death'} · {p.count} puzzles · {p.license} · {p.unlistedMoves ?? 'wrong'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleEditPack(p, 'cloud')}
                      disabled={busy}
                      aria-label={`Edit ${p.title}`}
                      title="Edit pack (level & questions)"
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-300 bg-white text-stone-700 hover:bg-stone-100 disabled:opacity-45"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportCloud(p)}
                      aria-label={`Export ${p.title}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCloud(p)}
                      disabled={busy}
                      aria-label={`Delete ${p.title}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-45"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Saved Private Admin-Only Packs Manager */}
        {customPacks.length > 0 && (
          <div className="mt-5 border-t border-stone-200 pt-4">
            <h3 className="text-sm font-bold text-stone-900">Private Packs (Admin Only · this device)</h3>
            <ul className="mt-2 space-y-2">
              {customPacks.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-stone-900">{p.title}</div>
                    <div className="text-xs text-stone-600">
                      {inferPackCategory(p) === 'endgame' ? 'Endgame' : 'Life & Death'} · {p.count} puzzles · {p.license} · {p.unlistedMoves ?? 'wrong'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleEditPack(p, 'local')}
                      disabled={busy}
                      aria-label={`Edit ${p.title}`}
                      title="Edit pack (level & questions)"
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-300 bg-white text-stone-700 hover:bg-stone-100 disabled:opacity-45"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportSaved(p)}
                      aria-label={`Export ${p.title}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSaved(p)}
                      aria-label={`Delete ${p.title}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
