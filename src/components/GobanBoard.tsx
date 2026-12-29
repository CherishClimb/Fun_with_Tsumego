import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { BoardGrid, Color, Point, ViewportBounds } from '../utils/types';
import { coordLetter, formatCoord, getStarPoints } from '../utils/goEngine';

interface GobanBoardProps {
  board: BoardGrid;
  boardSize: number;
  viewport: ViewportBounds;
  nextColor: Color;
  disabled?: boolean;
  showCoords?: boolean;
  tapConfirmMode?: 'double' | 'single';
  compactLayout?: boolean;
  lastMove?: Point | null;
  highlightPoints?: { x: number; y: number; kind: 'wrong' | 'right' | 'hint' }[];
  koPoint?: Point | null;
  onPlay: (x: number, y: number) => void;
  onPreviewChange?: (point: Point | null, isTouchConfirm: boolean) => void;
}

const CELL_SIZE = 44;

export const TAP_MODE_STORAGE_KEY = 'fun_with_tsumego_tap_mode_v1';

function readStoredTapMode(): 'double' | 'single' {
  try {
    return localStorage.getItem(TAP_MODE_STORAGE_KEY) === 'single' ? 'single' : 'double';
  } catch {
    return 'double';
  }
}

export const GobanBoard: React.FC<GobanBoardProps> = ({
  board,
  boardSize,
  viewport,
  nextColor,
  disabled = false,
  showCoords = false,
  tapConfirmMode,
  compactLayout = false,
  lastMove = null,
  highlightPoints = [],
  koPoint = null,
  onPlay,
  onPreviewChange,
}) => {
  const effectiveTapMode = tapConfirmMode ?? readStoredTapMode();
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const [hoverPoint, setHoverPoint] = useState<Point | null>(null);
  const [touchPreview, setTouchPreview] = useState<Point | null>(null);

  // Clear preview if board/disabled/turn changes
  useEffect(() => {
    setTouchPreview(null);
    setHoverPoint(null);
    onPreviewChange?.(null, false);
  }, [disabled, nextColor, lastMove, viewport.minX, viewport.minY, viewport.maxX, viewport.maxY, onPreviewChange]);

  const cols = viewport.maxX - viewport.minX + 1;
  const rows = viewport.maxY - viewport.minY + 1;

  // Extra margin for coordinates and thick outer board border
  const stoneRadius = CELL_SIZE * 0.46;
  const edgePadLeft = viewport.minX === 0 ? Math.ceil(stoneRadius + 6) : showCoords ? Math.ceil(stoneRadius + 4) : 12;
  const edgePadRight = viewport.maxX === boardSize - 1 ? Math.ceil(stoneRadius + 6) : 12;
  const edgePadTop = viewport.minY === 0 ? Math.ceil(stoneRadius + 6) : showCoords ? Math.ceil(stoneRadius + 4) : 12;
  const edgePadBottom = viewport.maxY === boardSize - 1 ? Math.ceil(stoneRadius + 6) : 12;

  const coordPad = showCoords ? 28 : 4;
  const padLeft = coordPad + edgePadLeft;
  const padRight = (showCoords ? 12 : 4) + edgePadRight;
  const padTop = coordPad + edgePadTop;
  const padBottom = (showCoords ? 12 : 4) + edgePadBottom;

  const gridW = (cols - 1) * CELL_SIZE;
  const gridH = (rows - 1) * CELL_SIZE;
  const viewW = gridW + padLeft + padRight;
  const viewH = gridH + padTop + padBottom;

  // Center grid inside a square viewBox so the SVG stays strictly aspect-square
  const squareSize = Math.max(viewW, viewH);
  const offsetX = padLeft + (squareSize - viewW) / 2;
  const offsetY = padTop + (squareSize - viewH) / 2;

  const toSvgX = useCallback((x: number) => offsetX + (x - viewport.minX) * CELL_SIZE, [offsetX, viewport.minX]);
  const toSvgY = useCallback((y: number) => offsetY + (y - viewport.minY) * CELL_SIZE, [offsetY, viewport.minY]);

  const starPoints = useMemo(() => {
    return getStarPoints(boardSize).filter(
      ([x, y]) =>
        x >= viewport.minX &&
        x <= viewport.maxX &&
        y >= viewport.minY &&
        y <= viewport.maxY
    );
  }, [boardSize, viewport]);

  const getIntersectionFromEvent = useCallback(
    (clientX: number, clientY: number): Point | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;

      const svgX = ((clientX - rect.left) / rect.width) * squareSize;
      const svgY = ((clientY - rect.top) / rect.height) * squareSize;

      const gx = Math.round((svgX - offsetX) / CELL_SIZE) + viewport.minX;
      const gy = Math.round((svgY - offsetY) / CELL_SIZE) + viewport.minY;

      if (gx < viewport.minX || gx > viewport.maxX || gy < viewport.minY || gy > viewport.maxY) {
        return null;
      }

      // Snap tolerance: half a cell
      const distX = Math.abs(svgX - toSvgX(gx));
      const distY = Math.abs(svgY - toSvgY(gy));
      if (distX > CELL_SIZE * 0.52 || distY > CELL_SIZE * 0.52) return null;

      return [gx, gy];
    },
    [offsetX, offsetY, squareSize, toSvgX, toSvgY, viewport]
  );

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    lastPointerTypeRef.current = e.pointerType;
    if (disabled || e.pointerType === 'touch') return;
    const pt = getIntersectionFromEvent(e.clientX, e.clientY);
    if (!pt || board[pt[1]]?.[pt[0]] !== null) {
      if (hoverPoint !== null) {
        setHoverPoint(null);
        onPreviewChange?.(null, false);
      }
      return;
    }
    if (!hoverPoint || hoverPoint[0] !== pt[0] || hoverPoint[1] !== pt[1]) {
      setHoverPoint(pt);
      onPreviewChange?.(pt, false);
    }
  };

  const handlePointerLeave = () => {
    if (hoverPoint !== null) {
      setHoverPoint(null);
      if (!touchPreview) onPreviewChange?.(null, false);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    lastPointerTypeRef.current = e.pointerType;
    if (disabled) return;
    const pt = getIntersectionFromEvent(e.clientX, e.clientY);
    if (!pt || board[pt[1]]?.[pt[0]] !== null) {
      if (e.pointerType === 'touch' && touchPreview) {
        setTouchPreview(null);
        onPreviewChange?.(null, false);
      }
      return;
    }

    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      // Prevent browser scrolling, panning, or magnifying glass while playing on the board
      e.preventDefault();
      if (effectiveTapMode === 'single') {
        setTouchPreview(null);
        setHoverPoint(null);
        onPreviewChange?.(null, false);
        onPlay(pt[0], pt[1]);
      } else if (touchPreview && touchPreview[0] === pt[0] && touchPreview[1] === pt[1]) {
        // Double-tap confirm mode: second tap on same intersection confirms placement
        setTouchPreview(null);
        onPreviewChange?.(null, false);
        onPlay(pt[0], pt[1]);
      } else {
        setTouchPreview(pt);
        onPreviewChange?.(pt, true);
      }
    } else if (e.button === 0) {
      // Desktop mouse: instant single click placement
      setHoverPoint(null);
      setTouchPreview(null);
      onPreviewChange?.(null, false);
      onPlay(pt[0], pt[1]);
    }
  };

  const activeGhost = touchPreview ?? hoverPoint;

  // Grid line extents (extend slightly past cut interior edges to visually signal continuation)
  const cutExtend = 10;
  const lineLeft = toSvgX(viewport.minX) - (viewport.minX > 0 ? cutExtend : 0);
  const lineRight = toSvgX(viewport.maxX) + (viewport.maxX < boardSize - 1 ? cutExtend : 0);
  const lineTop = toSvgY(viewport.minY) - (viewport.minY > 0 ? cutExtend : 0);
  const lineBottom = toSvgY(viewport.maxY) + (viewport.maxY < boardSize - 1 ? cutExtend : 0);

  const maxSizeClass = compactLayout
    ? 'max-w-[min(100vw-16px,660px,calc(100dvh-205px))] lg:max-w-[min(600px,calc(100dvh-160px))]'
    : 'max-w-[min(100vw-16px,640px,calc(100dvh-240px))] lg:max-w-[560px]';

  return (
    <div className={`goban-locked relative mx-auto w-full select-none ${maxSizeClass}`}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${squareSize} ${squareSize}`}
        className={`goban-locked block aspect-square w-full rounded-xl shadow-[0_8px_24px_rgba(40,26,10,0.22),0_2px_6px_rgba(40,26,10,0.14)] ring-1 ring-amber-950/25 ${
          disabled ? 'cursor-default' : 'cursor-pointer'
        }`}
        style={{ touchAction: 'none', overscrollBehavior: 'contain' }}
        role="img"
        aria-label={`Go board ${cols} by ${rows} view, ${nextColor === 'B' ? 'Black' : 'White'} to move${
          touchPreview ? `, previewing ${formatCoord(touchPreview[0], touchPreview[1], boardSize)}` : ''
        }`}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerDown={handlePointerDown}
        onTouchStart={(e) => {
          if (e.touches.length === 1) e.preventDefault();
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 1) e.preventDefault();
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          {/* Warm Kaya wood surface */}
          <linearGradient id={`wood-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e7c27d" />
            <stop offset="50%" stopColor="#dbb068" />
            <stop offset="100%" stopColor="#cf9e51" />
          </linearGradient>

          {/* Subtle wood grain lines */}
          <pattern
            id={`grain-${uid}`}
            width="120"
            height="120"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M0 15 Q 60 12 120 16 M0 42 Q 60 46 120 40 M0 74 Q 60 70 120 76 M0 103 Q 60 106 120 102"
              stroke="#9a6b2b"
              strokeWidth="0.9"
              strokeOpacity="0.11"
              fill="none"
            />
          </pattern>

          {/* Black slate stone */}
          <radialGradient id={`black-${uid}`} cx="34%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#5c5955" />
            <stop offset="38%" stopColor="#262422" />
            <stop offset="100%" stopColor="#0f0e0d" />
          </radialGradient>

          {/* White clamshell stone */}
          <radialGradient id={`white-${uid}`} cx="34%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="68%" stopColor="#f3efe7" />
            <stop offset="100%" stopColor="#d2cbc0" />
          </radialGradient>

          <filter id={`stone-shadow-${uid}`} x="-20%" y="-20%" width="145%" height="145%">
            <feDropShadow dx="1.1" dy="1.8" stdDeviation="1.5" floodColor="#2b1b08" floodOpacity="0.38" />
          </filter>
        </defs>

        {/* Board background */}
        <rect x="0" y="0" width={squareSize} height={squareSize} fill={`url(#wood-${uid})`} rx="12" />
        <rect x="0" y="0" width={squareSize} height={squareSize} fill={`url(#grain-${uid})`} rx="12" />

        {/* Subtle inner bevel */}
        <rect
          x="1.5"
          y="1.5"
          width={squareSize - 3}
          height={squareSize - 3}
          fill="none"
          stroke="#fff6e0"
          strokeOpacity="0.35"
          strokeWidth="1.5"
          rx="11"
        />

        {/* Grid lines */}
        <g stroke="#3d2c15" strokeOpacity="0.86" strokeLinecap="butt">
          {Array.from({ length: rows }).map((_, i) => {
            const gy = viewport.minY + i;
            const sy = toSvgY(gy);
            const isEdge = gy === 0 || gy === boardSize - 1;
            return (
              <line
                key={`h-${gy}`}
                x1={lineLeft}
                y1={sy}
                x2={lineRight}
                y2={sy}
                strokeWidth={isEdge ? 2.1 : 1.15}
              />
            );
          })}
          {Array.from({ length: cols }).map((_, i) => {
            const gx = viewport.minX + i;
            const sx = toSvgX(gx);
            const isEdge = gx === 0 || gx === boardSize - 1;
            return (
              <line
                key={`v-${gx}`}
                x1={sx}
                y1={lineTop}
                x2={sx}
                y2={lineBottom}
                strokeWidth={isEdge ? 2.1 : 1.15}
              />
            );
          })}
        </g>

        {/* Star points (hoshi) */}
        <g fill="#3a2811">
          {starPoints.map(([x, y]) => (
            <circle key={`star-${x}-${y}`} cx={toSvgX(x)} cy={toSvgY(y)} r={boardSize >= 13 ? 3.5 : 4} />
          ))}
        </g>

        {/* Optional coordinates */}
        {showCoords && (
          <g
            fill="#4d3719"
            fontSize={cols > 15 ? 11 : 12.5}
            fontWeight="600"
            textAnchor="middle"
            dominantBaseline="central"
          >
            {Array.from({ length: cols }).map((_, i) => {
              const gx = viewport.minX + i;
              const sx = toSvgX(gx);
              return (
                <text key={`cx-${gx}`} x={sx} y={toSvgY(viewport.minY) - stoneRadius - 13}>
                  {coordLetter(gx)}
                </text>
              );
            })}
            {Array.from({ length: rows }).map((_, i) => {
              const gy = viewport.minY + i;
              const sy = toSvgY(gy);
              return (
                <text key={`cy-${gy}`} x={toSvgX(viewport.minX) - stoneRadius - 15} y={sy}>
                  {boardSize - gy}
                </text>
              );
            })}
          </g>
        )}

        {/* Ko marker */}
        {koPoint &&
          koPoint[0] >= viewport.minX &&
          koPoint[0] <= viewport.maxX &&
          koPoint[1] >= viewport.minY &&
          koPoint[1] <= viewport.maxY && (
            <rect
              x={toSvgX(koPoint[0]) - 8}
              y={toSvgY(koPoint[1]) - 8}
              width="16"
              height="16"
              fill="none"
              stroke="#7f1d1d"
              strokeWidth="2"
              rx="1"
            />
          )}

        {/* Stones */}
        <g filter={`url(#stone-shadow-${uid})`}>
          {Array.from({ length: rows }).map((_, ry) => {
            const gy = viewport.minY + ry;
            return Array.from({ length: cols }).map((__, rx) => {
              const gx = viewport.minX + rx;
              const cell = board[gy]?.[gx];
              if (!cell) return null;
              const cx = toSvgX(gx);
              const cy = toSvgY(gy);
              return (
                <g key={`stone-${gx}-${gy}`} className="stone-pop">
                  <circle
                    cx={cx}
                    cy={cy}
                    r={stoneRadius}
                    fill={cell === 'B' ? `url(#black-${uid})` : `url(#white-${uid})`}
                    stroke={cell === 'W' ? '#8c8172' : '#090807'}
                    strokeWidth={cell === 'W' ? 0.9 : 0.6}
                  />
                </g>
              );
            });
          })}
        </g>

        {/* Last move indicator */}
        {lastMove &&
          lastMove[0] >= viewport.minX &&
          lastMove[0] <= viewport.maxX &&
          lastMove[1] >= viewport.minY &&
          lastMove[1] <= viewport.maxY &&
          board[lastMove[1]]?.[lastMove[0]] && (
            <circle
              cx={toSvgX(lastMove[0])}
              cy={toSvgY(lastMove[1])}
              r={stoneRadius * 0.42}
              fill="none"
              stroke={board[lastMove[1]][lastMove[0]] === 'B' ? '#f5efe6' : '#26211a'}
              strokeWidth="2.4"
            />
          )}

        {/* Highlight markers (wrong/right/hint) */}
        {highlightPoints.map((pt, idx) => {
          if (
            pt.x < viewport.minX ||
            pt.x > viewport.maxX ||
            pt.y < viewport.minY ||
            pt.y > viewport.maxY
          ) {
            return null;
          }
          const cx = toSvgX(pt.x);
          const cy = toSvgY(pt.y);
          if (pt.kind === 'wrong') {
            const d = stoneRadius * 0.42;
            return (
              <g key={`hl-${idx}`} stroke="#dc2626" strokeWidth="3.2" strokeLinecap="round">
                <line x1={cx - d} y1={cy - d} x2={cx + d} y2={cy + d} />
                <line x1={cx + d} y1={cy - d} x2={cx - d} y2={cy + d} />
              </g>
            );
          }
          if (pt.kind === 'right') {
            return (
              <circle
                key={`hl-${idx}`}
                cx={cx}
                cy={cy}
                r={stoneRadius * 0.54}
                fill="none"
                stroke="#059669"
                strokeWidth="3.2"
              />
            );
          }
          return (
            <circle
              key={`hl-${idx}`}
              cx={cx}
              cy={cy}
              r={stoneRadius * 0.35}
              fill="#059669"
              fillOpacity="0.82"
            />
          );
        })}

        {/* Ghost preview stone (hover on desktop, first tap on touch) */}
        {activeGhost && !disabled && board[activeGhost[1]]?.[activeGhost[0]] === null && (
          <g pointerEvents="none">
            <circle
              cx={toSvgX(activeGhost[0])}
              cy={toSvgY(activeGhost[1])}
              r={stoneRadius}
              fill={nextColor === 'B' ? '#171513' : '#fbf8f3'}
              fillOpacity={touchPreview ? 0.68 : 0.46}
              stroke={touchPreview ? (nextColor === 'B' ? '#fbbf24' : '#b45309') : nextColor === 'B' ? '#292524' : '#78716c'}
              strokeWidth={touchPreview ? 2.8 : 1.3}
              strokeDasharray={touchPreview ? '5 3' : undefined}
            />
          </g>
        )}
      </svg>

      {/* Subtle touch confirm pill overlay */}
      {touchPreview && !disabled && (
        <div
          className="pointer-events-none absolute left-1/2 top-2.5 -translate-x-1/2 rounded-full bg-stone-900/90 px-3 py-1 text-xs font-semibold tracking-wide text-amber-200 shadow-md"
          aria-live="polite"
        >
          Tap {formatCoord(touchPreview[0], touchPreview[1], boardSize)} again to play
        </div>
      )}
    </div>
  );
};
