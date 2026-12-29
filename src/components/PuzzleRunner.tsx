import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Compass,
  Eye,
  Grid,
  Hand,
  Maximize2,
  Minimize2,
  RotateCcw,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type { BoardGrid, Color, Point, Puzzle, PuzzleMoveNode } from '../utils/types';
import {
  computeCropBounds,
  createInitialBoard,
  formatCoord,
  oppositeColor,
  playStone,
} from '../utils/goEngine';
import { playStoneSound } from '../utils/sound';
import { GobanBoard } from './GobanBoard';
import { TurnBanner } from './TurnBanner';
import { recordMiss, type SourceMode } from '../utils/studyVault';

export type RunnerStatus = 'playing' | 'waiting_reply' | 'solved' | 'wrong' | 'showing_solution';

const folderRanks = { easy: '~15k–10k', intermediate: '~9k–4k', hard: '~3k–3d+' };

function rankLabel(puzzle: Puzzle): string {
  if (puzzle.weiqiLab && !puzzle.aiRank) return 'Unrated (source level)';
  return puzzle.aiRank ? `${puzzle.aiRank} (AI est.)` : folderRanks[puzzle.difficulty];
}

interface PuzzleRunnerProps {
  puzzle: Puzzle;
  puzzleIndexLabel?: string;
  soundEnabled: boolean;
  showCoords: boolean;
  tapConfirmMode?: 'double' | 'single';
  onToggleSound: () => void;
  onToggleCoords: () => void;
  onToggleTapMode?: () => void;
  focusMode?: boolean;
  focusHud?: React.ReactNode;
  onOpenCredits?: () => void;
  onSolved?: (puzzle: Puzzle, usedSolution: boolean, cleanFirstTry: boolean) => void;
  sourceMode?: SourceMode;
  onWrong?: (puzzle: Puzzle) => void;
  onNext?: () => void;
  nextLabel?: string;
  showNextAlways?: boolean;
  hideShowSolution?: boolean;
  allowSolveAfterRetry?: boolean;
  extraSideHeader?: React.ReactNode;
}

function getPreferredReply(children: PuzzleMoveNode[], mode: 'right' | 'wrong'): PuzzleMoveNode | null {
  if (children.length === 0) return null;
  if (mode === 'right') {
    return children.find((c) => c.outcome === 'right') ?? children[0];
  }
  return children.find((c) => c.outcome === 'wrong') ?? children[0];
}

function getMainSolutionLine(moves: PuzzleMoveNode[]): PuzzleMoveNode[] {
  const line: PuzzleMoveNode[] = [];
  let cursor = moves;
  while (cursor && cursor.length > 0) {
    const next = cursor.find((m) => m.outcome === 'right') ?? cursor[0];
    line.push(next);
    cursor = next.children;
  }
  return line;
}

export const PuzzleRunner: React.FC<PuzzleRunnerProps> = ({
  puzzle,
  puzzleIndexLabel,
  soundEnabled,
  showCoords,
  tapConfirmMode = 'double',
  onToggleSound,
  onToggleCoords,
  onToggleTapMode,
  focusMode = false,
  focusHud,
  onOpenCredits,
  onSolved,
  onWrong,
  onNext,
  nextLabel = 'Next',
  showNextAlways = false,
  hideShowSolution = false,
  allowSolveAfterRetry = false,
  extraSideHeader,
  sourceMode,
}) => {
  const [board, setBoard] = useState<BoardGrid>(() => createInitialBoard(puzzle));
  const [currentMoves, setCurrentMoves] = useState<PuzzleMoveNode[]>(puzzle.moves);
  const [nextColor, setNextColor] = useState<Color>(puzzle.playerToMove);
  const [lastMove, setLastMove] = useState<Point | null>(null);
  const [koPoint, setKoPoint] = useState<Point | null>(null);
  const [status, setStatus] = useState<RunnerStatus>('playing');
  const [comment, setComment] = useState<string>(puzzle.comment);
  const [notice, setNotice] = useState<string | null>(null);
  const [isCropped, setIsCropped] = useState<boolean>(true);
  const [capturesTotal, setCapturesTotal] = useState<{ B: number; W: number }>({ B: 0, W: 0 });
  const [usedSolution, setUsedSolution] = useState<boolean>(false);
  const [reportedOutcome, setReportedOutcome] = useState<boolean>(false);
  const [highlightPoints, setHighlightPoints] = useState<
    { x: number; y: number; kind: 'wrong' | 'right' | 'hint' }[]
  >([]);

  const timersRef = useRef<number[]>([]);
  const usedSolutionRef = useRef<boolean>(false);
  const dirtyReviewRef = useRef(false);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const resetPuzzle = useCallback(() => {
    dirtyReviewRef.current = true;
    clearTimers();
    setBoard(createInitialBoard(puzzle));
    setCurrentMoves(puzzle.moves);
    setNextColor(puzzle.playerToMove);
    setLastMove(null);
    setKoPoint(null);
    setStatus('playing');
    setComment(puzzle.comment);
    setNotice(null);
    setCapturesTotal({ B: 0, W: 0 });
    setHighlightPoints([]);
    if (allowSolveAfterRetry && !usedSolutionRef.current) {
      setReportedOutcome(false);
    }
  }, [allowSolveAfterRetry, clearTimers, puzzle]);

  // Reset completely when a new puzzle loads
  useEffect(() => {
    usedSolutionRef.current = false;
    setUsedSolution(false);
    setReportedOutcome(false);
    setIsCropped(true);
    resetPuzzle();
    dirtyReviewRef.current = false;
    return clearTimers;
  }, [puzzle.id, resetPuzzle, clearTimers]);

  const cropBounds = useMemo(() => computeCropBounds(puzzle, 2), [puzzle]);
  const fullBounds = useMemo(
    () => ({ minX: 0, maxX: puzzle.boardSize - 1, minY: 0, maxY: puzzle.boardSize - 1 }),
    [puzzle.boardSize]
  );
  const activeViewport = isCropped ? cropBounds : fullBounds;
  const canCrop =
    cropBounds.minX > 0 ||
    cropBounds.minY > 0 ||
    cropBounds.maxX < puzzle.boardSize - 1 ||
    cropBounds.maxY < puzzle.boardSize - 1;

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  const handlePreviewChange = useCallback((_point: Point | null, _isTouchConfirm: boolean) => {
    // Handled visually inside GobanBoard; callback kept for future extensibility
  }, []);

  const handleWrongFinish = useCallback(
    (msg?: string, markPoint?: Point | null) => {
      setStatus('wrong');
      if (msg) setComment(msg);
      if (markPoint) {
        setHighlightPoints([{ x: markPoint[0], y: markPoint[1], kind: 'wrong' }]);
      }
      if (soundEnabled) playStoneSound('wrong');
      if (!reportedOutcome) {
        setReportedOutcome(true);
        onWrong?.(puzzle);
      }
    },
    [onWrong, puzzle, reportedOutcome, soundEnabled]
  );

  const handleSolvedFinish = useCallback(
    (msg?: string, markPoint?: Point | null) => {
      setStatus('solved');
      if (msg) setComment(msg);
      if (markPoint) {
        setHighlightPoints([{ x: markPoint[0], y: markPoint[1], kind: 'right' }]);
      }
      if (soundEnabled) playStoneSound('solve');
      if (!reportedOutcome) {
        setReportedOutcome(true);
        onSolved?.(puzzle, usedSolution, !dirtyReviewRef.current && !usedSolutionRef.current);
      }
    },
    [onSolved, puzzle, reportedOutcome, soundEnabled, usedSolution]
  );

  const applyTreeReply = useCallback(
    (
      baseBoard: BoardGrid,
      baseKo: Point | null,
      replyNode: PuzzleMoveNode,
      mode: 'right' | 'wrong',
      depth = 0
    ) => {
      if (replyNode.pass) {
        setComment(replyNode.comment || (mode === 'right' ? 'Correct!' : 'Wrong variation.'));
        if (mode === 'wrong') {
          handleWrongFinish(replyNode.comment || 'Opponent passes — wrong move.');
        } else {
          setCurrentMoves(replyNode.children);
          setNextColor(oppositeColor(replyNode.color));
          setStatus('playing');
        }
        return;
      }

      const res = playStone(baseBoard, replyNode.color, replyNode.x, replyNode.y, baseKo);
      if (!res.valid) {
        if (mode === 'wrong') {
          handleWrongFinish(replyNode.comment || 'Wrong move.');
        } else {
          handleSolvedFinish(replyNode.comment || 'Solved!');
        }
        return;
      }

      setBoard(res.board);
      setLastMove([replyNode.x, replyNode.y]);
      setKoPoint(res.nextKo);
      if (res.captured.length > 0) {
        setCapturesTotal((prev) => ({
          ...prev,
          [replyNode.color]: prev[replyNode.color] + res.captured.length,
        }));
      }
      if (soundEnabled) {
        playStoneSound(res.captured.length > 0 ? 'capture' : 'place');
      }
      if (replyNode.comment) {
        setComment(replyNode.comment);
      }

      if (mode === 'wrong') {
        // Automatically step through a short refutation sequence (max 3 opponent/reply plies)
        if (replyNode.children.length > 0 && depth < 2) {
          const nextRefute = getPreferredReply(replyNode.children, 'wrong');
          if (nextRefute && nextRefute.color !== puzzle.playerToMove) {
            schedule(() => {
              applyTreeReply(res.board, res.nextKo, nextRefute, 'wrong', depth + 1);
            }, 340);
            return;
          }
        }
        handleWrongFinish(
          replyNode.comment ||
            'Wrong move. The opponent refutes this sequence. Tap Retry or Show Solution.',
          [replyNode.x, replyNode.y]
        );
        return;
      }

      // Winning line: continue if player still has moves to find
      if (replyNode.children.length === 0) {
        handleSolvedFinish(
          replyNode.comment || 'Correct! You solved the problem.',
          [replyNode.x, replyNode.y]
        );
      } else {
        setCurrentMoves(replyNode.children);
        setNextColor(oppositeColor(replyNode.color));
        setStatus('playing');
      }
    },
    [handleSolvedFinish, handleWrongFinish, puzzle.playerToMove, schedule, soundEnabled]
  );

  const handleBoardPlay = useCallback(
    (x: number, y: number) => {
      if (status !== 'playing') return;
      setNotice(null);

      const res = playStone(board, nextColor, x, y, koPoint);
      if (!res.valid) {
        if (res.reason === 'ko') setNotice('Ko rule: you cannot recapture immediately.');
        else if (res.reason === 'suicide') setNotice('Illegal move: self-capture (suicide) is not allowed.');
        return;
      }

      const matched = currentMoves.find((m) => !m.pass && m.x === x && m.y === y);
      if (puzzle.unlistedMoves === 'uncovered' && (!matched || matched.outcome === 'unknown')) {
        setNotice('This legal move is not covered by the provided solution. No mistake counted.');
        return;
      }

      // Place player's stone immediately
      setBoard(res.board);
      setLastMove([x, y]);
      setKoPoint(res.nextKo);
      setHighlightPoints([]);
      if (res.captured.length > 0) {
        setCapturesTotal((prev) => ({
          ...prev,
          [nextColor]: prev[nextColor] + res.captured.length,
        }));
      }
      if (soundEnabled) {
        playStoneSound(res.captured.length > 0 ? 'capture' : 'place');
      }

      if (!matched || matched.outcome !== 'right') {
        dirtyReviewRef.current = true;
        if (sourceMode) recordMiss(puzzle, sourceMode);
      }

      if (!matched) {
        // Off-tree move counts as wrong
        handleWrongFinish(
          `${formatCoord(x, y, puzzle.boardSize)} is not the right move. Try another spot or view the solution.`,
          [x, y]
        );
        return;
      }

      if (matched.comment) {
        setComment(matched.comment);
      }

      if (matched.outcome === 'right') {
        if (matched.children.length === 0) {
          handleSolvedFinish(matched.comment || 'Correct! You found the vital move.', [x, y]);
          return;
        }
        const reply = getPreferredReply(matched.children, 'right');
        if (!reply) {
          handleSolvedFinish(matched.comment || 'Correct!', [x, y]);
          return;
        }
        setStatus('waiting_reply');
        setNextColor(reply.color);
        schedule(() => {
          applyTreeReply(res.board, res.nextKo, reply, 'right', 0);
        }, 280);
      } else {
        // Explicit wrong variation: play refutation automatically when available
        const refute = getPreferredReply(matched.children, 'wrong');
        if (!refute) {
          handleWrongFinish(
            matched.comment || 'Wrong move. Try again or check the solution.',
            [x, y]
          );
          return;
        }
        setStatus('waiting_reply');
        setNextColor(refute.color);
        schedule(() => {
          applyTreeReply(res.board, res.nextKo, refute, 'wrong', 0);
        }, 320);
      }
    },
    [
      applyTreeReply,
      board,
      currentMoves,
      handleSolvedFinish,
      handleWrongFinish,
      koPoint,
      nextColor,
      puzzle.boardSize,
      schedule,
      soundEnabled,
      status,
      sourceMode,
      puzzle,
    ]
  );

  const handleShowSolution = useCallback(() => {
    dirtyReviewRef.current = true;
    if (status !== 'solved' && status !== 'wrong' && !usedSolutionRef.current) {
      if (sourceMode) recordMiss(puzzle, sourceMode);
      if (!reportedOutcome) onWrong?.(puzzle);
    }
    clearTimers();
    usedSolutionRef.current = true;
    setUsedSolution(true);
    setReportedOutcome(true);
    const baseBoard = createInitialBoard(puzzle);
    setBoard(baseBoard);
    setLastMove(null);
    setKoPoint(null);
    setHighlightPoints([]);
    setCapturesTotal({ B: 0, W: 0 });
    setNextColor(puzzle.playerToMove);
    setStatus('showing_solution');
    setNotice(null);

    const line = getMainSolutionLine(puzzle.moves);
    if (line.length === 0) {
      setComment('No solution line recorded for this puzzle.');
      return;
    }

    setComment('Playing the solution sequence...');

    let runningBoard = baseBoard;
    let runningKo: Point | null = null;
    line.forEach((step, idx) => {
      schedule(() => {
        if (step.pass) {
          if (step.comment) setComment(step.comment);
          return;
        }
        const res = playStone(runningBoard, step.color, step.x, step.y, runningKo);
        if (res.valid) {
          runningBoard = res.board;
          runningKo = res.nextKo;
          setBoard(res.board);
          setLastMove([step.x, step.y]);
          setKoPoint(res.nextKo);
          if (res.captured.length > 0) {
            setCapturesTotal((prev) => ({
              ...prev,
              [step.color]: prev[step.color] + res.captured.length,
            }));
          }
          if (soundEnabled) {
            playStoneSound(res.captured.length > 0 ? 'capture' : 'place');
          }
          if (step.comment) {
            setComment(step.comment);
          }
          if (idx === line.length - 1) {
            setHighlightPoints([{ x: step.x, y: step.y, kind: 'right' }]);
            setComment(step.comment || 'Solution complete. Tap Retry to practice it yourself.');
          }
        }
      }, 420 * (idx + 1));
    });
  }, [clearTimers, puzzle, schedule, soundEnabled, sourceMode, status, reportedOutcome, onWrong]);

  // Desktop keyboard shortcuts: R (retry), N (next), C (crop toggle)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'r') {
        e.preventDefault();
        resetPuzzle();
      } else if (key === 'c' && canCrop) {
        e.preventDefault();
        setIsCropped((prev) => !prev);
      } else if (key === 'n' && onNext && (status === 'solved' || status === 'wrong' || status === 'showing_solution' || showNextAlways)) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canCrop, onNext, resetPuzzle, showNextAlways, status]);

  const toMoveLabel = puzzle.playerToMove === 'B' ? 'Black to play' : 'White to play';
  const showNextButton =
    Boolean(onNext) && (status === 'solved' || status === 'wrong' || status === 'showing_solution' || showNextAlways);

  return (
    <div
      className={`mx-auto flex w-full max-w-6xl flex-col lg:flex-row lg:items-start lg:justify-center lg:gap-8 lg:px-6 ${
        focusMode ? 'h-full justify-between gap-1.5 lg:py-2' : 'gap-3 lg:py-4'
      }`}
    >
      {/* Left column: Board + compact mobile status strip */}
      <div
        className={`flex w-full flex-col items-center lg:w-auto lg:flex-1 ${
          focusMode ? 'max-w-[660px] mx-auto lg:max-w-[600px]' : 'lg:max-w-[560px]'
        }`}
      >
        {focusMode ? (
          <div className="mb-1 flex w-full max-w-[min(100vw-16px,660px)] items-center justify-center gap-2 px-1 lg:hidden">
            {focusHud}
            <div className="flex shrink-0 items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-stone-800 shadow-xs ring-1 ring-stone-200">
              <span
                className={`inline-block h-3 w-3 rounded-full ${
                  (status === 'waiting_reply' ? nextColor : puzzle.playerToMove) === 'B'
                    ? 'bg-stone-900'
                    : 'border border-stone-400 bg-white'
                }`}
              />
              <span>
                {status === 'waiting_reply'
                  ? 'Reply…'
                  : puzzle.playerToMove === 'B'
                  ? 'Black'
                  : 'White'}
              </span>
            </div>
          </div>
        ) : (
          <div className="mb-1 w-full max-w-[min(100vw-16px,640px)] px-1">
            <TurnBanner color={status === 'waiting_reply' ? nextColor : puzzle.playerToMove}
              replying={status === 'waiting_reply'} label={status === 'solved' ? 'WELL PLAYED' : status === 'showing_solution' ? 'WATCH THE SOLUTION' : undefined} />
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-medium text-stone-500">
              <span>{puzzleIndexLabel}</span><span className="capitalize">{puzzle.difficulty} · {rankLabel(puzzle)}</span>
              {(capturesTotal.B > 0 || capturesTotal.W > 0) && <span>Captured B:{capturesTotal.B} W:{capturesTotal.W}</span>}
            </div>
          </div>
        )}

        {/* SVG Goban Board */}
        <GobanBoard
          board={board}
          boardSize={puzzle.boardSize}
          viewport={activeViewport}
          nextColor={nextColor}
          disabled={status !== 'playing'}
          showCoords={showCoords}
          tapConfirmMode={tapConfirmMode}
          compactLayout={focusMode}
          lastMove={lastMove}
          highlightPoints={highlightPoints}
          koPoint={koPoint}
          onPlay={handleBoardPlay}
          onPreviewChange={handlePreviewChange}
        />

        {/* Inline feedback banner on mobile (fixed min-height in focusMode so board NEVER shifts!) */}
        <div
          className={`w-full max-w-[min(100vw-16px,660px)] px-1 lg:hidden ${
            focusMode ? 'mt-1.5 min-h-[48px]' : 'mt-2.5'
          }`}
          aria-live="polite"
        >
          {status === 'solved' && (
            <div className="animate-subtle-pop flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-emerald-900 shadow-sm">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                <span className="truncate text-sm font-bold">Solved!</span>
              </div>
              {onNext && (
                <button
                  type="button"
                  onClick={onNext}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3.5 text-sm font-semibold text-white active:bg-emerald-700"
                >
                  {nextLabel}
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          {status === 'wrong' && (
            <div className="animate-subtle-pop flex items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-red-900 shadow-sm">
              <div className="flex items-center gap-2 min-w-0">
                <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                <span className="truncate text-sm font-bold">Wrong move</span>
              </div>
              <button
                type="button"
                onClick={resetPuzzle}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1 rounded-lg bg-red-600 px-3.5 text-sm font-semibold text-white active:bg-red-700"
              >
                <RotateCcw className="h-4 w-4" />
                Retry
              </button>
            </div>
          )}

          {notice && (
            <p className="mt-1.5 rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-medium text-amber-900">
              {notice}
            </p>
          )}

          {!focusMode && comment && (
            <details className="mt-2 rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-700" open={status === 'solved' || status === 'wrong' || undefined}>
              <summary className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center font-semibold">Explanation</summary>
              <p className="whitespace-pre-line pb-3 leading-relaxed">{comment}</p>
            </details>
          )}
          {focusMode && status === 'playing' && !notice && (
            <p className="flex min-h-[44px] items-center justify-center text-xs font-medium text-stone-500">
              {tapConfirmMode === 'single' ? '1-Tap mode: tap any point to play' : '2-Tap mode: tap once to preview, again to play'}
            </p>
          )}
          {focusMode && onOpenCredits && (
            <div className="mt-0.5 text-center">
              <button
                type="button"
                onClick={onOpenCredits}
                className="text-[10px] font-medium text-stone-400 underline decoration-stone-300 underline-offset-2"
              >
                GoGameGuru · CC BY-NC-SA 4.0
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right column on Desktop (lg+): Details, comments, controls, keyboard shortcuts */}
      <aside className={`hidden lg:flex lg:w-[360px] lg:shrink-0 lg:flex-col ${focusMode ? 'lg:max-h-[calc(100dvh-76px)] lg:overflow-y-auto lg:gap-2.5' : 'lg:gap-4'}`}>
        {extraSideHeader}

        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-bold leading-snug text-stone-900">{puzzle.title}</h2>
              <p className="mt-0.5 text-xs text-stone-500">
                {puzzle.boardSize}×{puzzle.boardSize} board · {toMoveLabel}
              </p>
            </div>
            <span className="max-w-[50%] rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
              {puzzle.difficulty}
              <span className="block">{rankLabel(puzzle)}</span>
            </span>
          </div>

          {/* Outcome status card */}
          <div className="mt-4" aria-live="polite">
            {status === 'solved' ? (
              <div className="animate-subtle-pop flex items-center gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-3 text-emerald-900">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                <span className="text-sm font-bold">Solved! Great reading.</span>
              </div>
            ) : status === 'wrong' ? (
              <div className="animate-subtle-pop flex items-center gap-2.5 rounded-xl border border-red-300 bg-red-50 px-3.5 py-3 text-red-900">
                <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                <span className="text-sm font-bold">Not quite — see the refutation.</span>
              </div>
            ) : status === 'showing_solution' ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-amber-900">
                <Eye className="h-5 w-5 shrink-0 text-amber-700" />
                <span className="text-sm font-semibold">Showing solution sequence</span>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-3 text-stone-700">
                <Compass className="h-4 w-4 shrink-0 text-stone-500" />
                <span className="text-sm">
                  {status === 'waiting_reply'
                    ? 'Watch the response…'
                    : 'Click an intersection to play.'}
                </span>
              </div>
            )}
          </div>

          {notice && (
            <p className="mt-3 rounded-lg bg-amber-100 px-3 py-2 text-xs font-medium text-amber-900">
              {notice}
            </p>
          )}

          {/* SGF Comment */}
          <div className="mt-4 rounded-xl border border-stone-100 bg-stone-50/80 p-3.5">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              Commentary
            </div>
            <p className="whitespace-pre-line text-sm leading-relaxed text-stone-700">
              {comment || 'Find the best move for ' + (puzzle.playerToMove === 'B' ? 'Black' : 'White') + '.'}
            </p>
          </div>

          {/* Primary action buttons */}
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={resetPuzzle}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-800 transition hover:bg-stone-50 active:bg-stone-100"
            >
              <RotateCcw className="h-4 w-4" />
              Retry
            </button>

            {!hideShowSolution && (
              <button
                type="button"
                onClick={handleShowSolution}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-800 transition hover:bg-stone-50 active:bg-stone-100"
              >
                <Eye className="h-4 w-4" />
                Solution
              </button>
            )}

          {showNextButton && (
              <button
                type="button"
                onClick={onNext}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-4 text-sm font-semibold text-white transition hover:bg-stone-800 active:bg-stone-950 ${
                  hideShowSolution ? '' : 'col-span-2'
                }`}
              >
                {nextLabel}
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Board view toggles */}
          <div className="mt-3 flex items-center gap-2 border-t border-stone-100 pt-3">
            {canCrop && (
              <button
                type="button"
                onClick={() => setIsCropped((prev) => !prev)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-2.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-100"
              >
                {isCropped ? <Maximize2 className="h-4 w-4" /> : <Minimize2 className="h-4 w-4" />}
                {isCropped ? 'Full Board' : 'Auto-Crop'}
              </button>
            )}
            <button
              type="button"
              onClick={onToggleCoords}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition ${
                showCoords
                  ? 'border-amber-400 bg-amber-50 text-amber-900'
                  : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
              }`}
              title="Toggle coordinates"
              aria-label="Toggle coordinates"
              aria-pressed={showCoords}
            >
              <Grid className="h-4 w-4" />
              <span className="sr-only sm:not-sr-only">Coords</span>
            </button>
            <button
              type="button"
              onClick={onToggleSound}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-2.5 transition ${
                soundEnabled
                  ? 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                  : 'border-stone-200 bg-stone-100 text-stone-400'
              }`}
              title={soundEnabled ? 'Mute stone sound' : 'Enable stone sound'}
              aria-label={soundEnabled ? 'Mute stone sound' : 'Enable stone sound'}
              aria-pressed={soundEnabled}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            {onToggleTapMode && (
              <button
                type="button"
                onClick={onToggleTapMode}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition ${
                  tapConfirmMode === 'single'
                    ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                    : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                }`}
                title="Switch touch tap mode (1-Tap instant vs 2-Tap confirm)"
                aria-label="Toggle single or double tap to place stone"
                aria-pressed={tapConfirmMode === 'single'}
              >
                <Hand className="h-4 w-4" />
                <span>{tapConfirmMode === 'single' ? '1-Tap' : '2-Tap'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Keyboard shortcuts legend */}
        <div className="rounded-xl border border-stone-200/80 bg-stone-50/90 px-4 py-3 text-xs text-stone-600">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span>
              <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-stone-800">
                R
              </kbd>{' '}
              Retry
            </span>
            {onNext && (
              <span>
                <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-stone-800">
                  N
                </kbd>{' '}
                Next
              </span>
            )}
            {canCrop && (
              <span>
                <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-stone-800">
                  C
                </kbd>{' '}
                Crop / Full
              </span>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile sticky bottom action bar (safe-area aware, all buttons >= 44x44px) */}
      <nav
        aria-label="Puzzle actions"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 px-2 pt-2 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto flex max-w-[560px] items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={resetPuzzle}
            className="inline-flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center rounded-xl border border-stone-200 bg-stone-50 px-1.5 text-[11px] font-semibold text-stone-800 active:bg-stone-200"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Retry</span>
          </button>

          {!hideShowSolution && (
            <button
              type="button"
              onClick={handleShowSolution}
              className="inline-flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center rounded-xl border border-stone-200 bg-stone-50 px-1.5 text-[11px] font-semibold text-stone-800 active:bg-stone-200"
            >
              <Eye className="h-4 w-4" />
              <span>Solution</span>
            </button>
          )}

          {canCrop && (
            <button
              type="button"
              onClick={() => setIsCropped((prev) => !prev)}
              className="inline-flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center rounded-xl border border-stone-200 bg-stone-50 px-1.5 text-[11px] font-semibold text-stone-800 active:bg-stone-200"
            >
              {isCropped ? <Maximize2 className="h-4 w-4" /> : <Minimize2 className="h-4 w-4" />}
              <span>{isCropped ? 'Full' : 'Crop'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleCoords}
            className={`inline-flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded-xl border px-2 text-[11px] font-semibold ${
              showCoords
                ? 'border-amber-400 bg-amber-50 text-amber-900'
                : 'border-stone-200 bg-stone-50 text-stone-700'
            }`}
            aria-label="Toggle coordinates"
            aria-pressed={showCoords}
          >
            <Grid className="h-4 w-4" />
            <span>ABC</span>
          </button>

          {!focusMode && (
            <button
              type="button"
              onClick={onToggleSound}
              className={`inline-flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded-xl border px-2 text-[11px] font-semibold ${
                soundEnabled
                  ? 'border-stone-200 bg-stone-50 text-stone-700'
                  : 'border-stone-200 bg-stone-100 text-stone-400'
              }`}
              aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'}
              aria-pressed={soundEnabled}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              <span>{soundEnabled ? 'On' : 'Off'}</span>
            </button>
          )}

          {onToggleTapMode && (
            <button
              type="button"
              onClick={onToggleTapMode}
              className={`inline-flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded-xl border px-1.5 text-[10px] font-semibold ${
                tapConfirmMode === 'single'
                  ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                  : 'border-stone-200 bg-stone-50 text-stone-700'
              }`}
              aria-label="Toggle single or double tap to place stone"
              aria-pressed={tapConfirmMode === 'single'}
            >
              <Hand className="h-4 w-4" />
              <span>{tapConfirmMode === 'single' ? '1-Tap' : '2-Tap'}</span>
            </button>
          )}

          {showNextButton && (
            <button
              type="button"
              onClick={onNext}
              className="inline-flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center rounded-xl bg-stone-900 px-2 text-[11px] font-semibold text-white active:bg-stone-800"
            >
              <ChevronRight className="h-4 w-4" />
              <span>{nextLabel}</span>
            </button>
          )}
        </div>
      </nav>
    </div>
  );
};
