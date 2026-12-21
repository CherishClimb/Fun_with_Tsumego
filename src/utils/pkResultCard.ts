import QRCode from 'qrcode';
import {
  formatDuration,
  formatTimeLimitLabel,
  getCreatorDisplayName,
  getPlayerPoints,
  getPrizeById,
  type PkMatchRecord,
  type PkPrize,
} from './pkChallenge';
import { formatRankRange } from './rankScale';

export interface RenderedResultCard {
  blob: Blob;
  dataUrl: string;
  fileName: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawGoStone(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  isBlack: boolean
) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 5;
  const g = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.32, r * 0.1, cx, cy, r);
  if (isBlack) {
    g.addColorStop(0, '#625d57');
    g.addColorStop(0.45, '#25211d');
    g.addColorStop(1, '#0d0c0b');
  } else {
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.68, '#f0ebe2');
    g.addColorStop(1, '#c8c0b3');
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTrophyMedal(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, isWin: boolean, isDraw: boolean) {
  ctx.save();

  // Outer glow ring
  const glow = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, r * 1.45);
  if (isWin) {
    glow.addColorStop(0, 'rgba(251, 191, 36, 0.45)');
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
  } else if (isDraw) {
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.32)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  } else {
    glow.addColorStop(0, 'rgba(248, 113, 113, 0.28)');
    glow.addColorStop(1, 'rgba(248, 113, 113, 0)');
  }
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Medal circle
  const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  if (isWin) {
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.45, '#f59e0b');
    grad.addColorStop(1, '#b45309');
  } else if (isDraw) {
    grad.addColorStop(0, '#bae6fd');
    grad.addColorStop(0.5, '#0ea5e9');
    grad.addColorStop(1, '#0369a1');
  } else {
    grad.addColorStop(0, '#e7e5e4');
    grad.addColorStop(0.5, '#a8a29e');
    grad.addColorStop(1, '#57534e');
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 6;
  ctx.strokeStyle = isWin ? '#fffbeb' : '#f5f5f4';
  ctx.stroke();

  if (isWin) {
    // Stylized crisp vector trophy cup (reliable across all OSes, no emoji font issues)
    ctx.fillStyle = '#451a03';
    // Handles
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#451a03';
    ctx.beginPath();
    ctx.arc(cx - 28, cy - 10, 16, Math.PI * 0.55, Math.PI * 1.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 28, cy - 10, 16, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.stroke();
    // Cup bowl
    ctx.beginPath();
    ctx.moveTo(cx - 28, cy - 30);
    ctx.lineTo(cx + 28, cy - 30);
    ctx.quadraticCurveTo(cx + 26, cy + 12, cx, cy + 16);
    ctx.quadraticCurveTo(cx - 26, cy + 12, cx - 28, cy - 30);
    ctx.closePath();
    ctx.fill();
    // Stem + base
    ctx.fillRect(cx - 6, cy + 14, 12, 18);
    drawRoundedRect(ctx, cx - 24, cy + 30, 48, 12, 5);
    ctx.fill();
  } else {
    // Pair of Go stones icon for Draw / Rematch
    drawGoStone(ctx, cx - 18, cy + 6, 22, true);
    drawGoStone(ctx, cx + 18, cy - 6, 22, false);
  }

  ctx.restore();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/**
 * Generates a 1080x1350 PNG score card entirely client-side with an offline
 * scannable QR code linking directly to the compact ?pr= PK result URL.
 */
export async function renderPkResultCard(
  record: PkMatchRecord,
  shareUrl: string,
  totalTrophies?: number
): Promise<RenderedResultCard> {
  if (!record.creator || !record.opponent || !record.outcome) {
    throw new Error('Match result is incomplete.');
  }

  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const isWin = record.outcome === 'win';
  const isDraw = record.outcome === 'draw';
  const prize: PkPrize | null = isWin ? getPrizeById(record.prizeId) : null;
  const creatorName = getCreatorDisplayName(record);
  const diffLabel = record.difficulty === 'mix' ? 'Mixed' : record.difficulty.charAt(0).toUpperCase() + record.difficulty.slice(1);
  const rangeLabel = formatRankRange(record.rankRange);

  // Rich dark wood-slate background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#1f1a14');
  bg.addColorStop(0.55, '#2c2318');
  bg.addColorStop(1, '#191510');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative goban grid lines in background
  ctx.save();
  ctx.strokeStyle = 'rgba(231, 194, 125, 0.08)';
  ctx.lineWidth = 2;
  const step = 90;
  for (let x = 0; x <= width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();

  // Subtle corner stones accent
  drawGoStone(ctx, 110, 110, 32, true);
  drawGoStone(ctx, 165, 130, 32, false);

  // Top brand label
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 32px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('FUN_WITH_TSUMEGO · PK RESULT', width / 2, 116);

  // Match meta pill
  const metaText = `${diffLabel} · ${rangeLabel} · ${formatTimeLimitLabel(record.timeLimitSec)} · ${record.puzzleIds.length} Puzzles`;
  ctx.font = '600 26px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  const metaW = ctx.measureText(metaText).width + 64;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
  drawRoundedRect(ctx, (width - metaW) / 2, 144, metaW, 52, 26);
  ctx.fill();
  ctx.strokeStyle = 'rgba(253, 230, 138, 0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#f5f0e8';
  ctx.fillText(metaText, width / 2, 179);

  // Trophy medal emblem
  drawTrophyMedal(ctx, width / 2, 330, 88, isWin, isDraw);

  // Headline
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 66px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  const headline = isWin ? 'WINNER!' : isDraw ? 'DRAW MATCH!' : 'REMATCH TIME!';
  ctx.fillText(headline, width / 2, 495);

  // Sub-banner: prize name + +1 trophy pill
  if (isWin && prize) {
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 36px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(prize.name, width / 2, 550);

    const trophyText =
      typeof totalTrophies === 'number' && totalTrophies > 0
        ? `🏆 +1 Trophy  ·  ${totalTrophies} Total`
        : '🏆 +1 Virtual Trophy';
    ctx.font = '700 26px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    const tw = ctx.measureText(trophyText).width + 56;
    ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
    drawRoundedRect(ctx, (width - tw) / 2, 574, tw, 50, 25);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(trophyText, width / 2, 608);
  } else {
    ctx.fillStyle = '#d6d3d1';
    ctx.font = '600 32px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(
      isDraw ? 'Identical score & time — settle it!' : 'You lost — scan below for a rematch!',
      width / 2,
      556
    );
  }

  // Two-player comparison cards
  const cardTop = 664;
  const cardH = 266;
  const cardW = 438;
  const gap = 36;
  const leftX = (width - cardW * 2 - gap) / 2;
  const rightX = leftX + cardW + gap;

  const creatorPts = getPlayerPoints(record.creator);
  const opponentPts = getPlayerPoints(record.opponent);
  const creatorWon =
    (record.opponent.gaveUp && !record.creator.gaveUp) ||
    (!record.creator.gaveUp &&
      !record.opponent.gaveUp &&
      (creatorPts > opponentPts || (creatorPts === opponentPts && record.creator.timeMs < record.opponent.timeMs)));
  const opponentWon =
    (record.creator.gaveUp && !record.opponent.gaveUp) ||
    (!record.creator.gaveUp &&
      !record.opponent.gaveUp &&
      (opponentPts > creatorPts || (opponentPts === creatorPts && record.opponent.timeMs < record.creator.timeMs)));

  const cards = [
    { x: leftX, role: 'CHALLENGER', name: creatorName, res: record.creator, pts: creatorPts, isWinner: creatorWon, isYou: record.role === 'creator' },
    { x: rightX, role: 'OPPONENT', name: record.opponent.name, res: record.opponent, pts: opponentPts, isWinner: opponentWon, isYou: record.role === 'opponent' },
  ];

  for (const c of cards) {
    ctx.fillStyle = c.isWinner ? 'rgba(254, 243, 199, 0.14)' : 'rgba(255, 255, 255, 0.06)';
    drawRoundedRect(ctx, c.x, cardTop, cardW, cardH, 28);
    ctx.fill();
    ctx.strokeStyle = c.isWinner ? '#fbbf24' : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = c.isWinner ? 4 : 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = c.isWinner ? '#fde68a' : '#a8a29e';
    ctx.font = '700 22px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(c.isYou ? `${c.role} (YOU)` : c.role, c.x + cardW / 2, cardTop + 50);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 34px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(truncateText(ctx, c.name, cardW - 44), c.x + cardW / 2, cardTop + 102);

    ctx.fillStyle = c.res.gaveUp ? '#fca5a5' : c.isWinner ? '#fde68a' : '#f5f5f4';
    ctx.font = c.res.gaveUp
      ? '800 44px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
      : '800 68px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(c.res.gaveUp ? 'GAVE UP' : `${c.pts} pts`, c.x + cardW / 2, cardTop + 184);

    ctx.fillStyle = '#d6d3d1';
    ctx.font = '600 24px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${c.res.solved}/${c.res.total} solved · ${formatDuration(c.res.timeMs)}`, c.x + cardW / 2, cardTop + 234);
  }

  // VS circle badge
  ctx.fillStyle = '#292524';
  ctx.beginPath();
  ctx.arc(width / 2, cardTop + cardH / 2, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#fef3c7';
  ctx.font = '800 24px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('VS', width / 2, cardTop + cardH / 2 + 8);

  // Bottom white QR footer panel
  const footerX = 84;
  const footerY = 980;
  const footerW = width - 168;
  const footerH = 290;
  ctx.fillStyle = '#fbf8f2';
  drawRoundedRect(ctx, footerX, footerY, footerW, footerH, 32);
  ctx.fill();

  // Offline QR code generated directly onto an offscreen canvas
  const qrSize = 218;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, shareUrl, {
    width: qrSize,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#1c1917', light: '#ffffff' },
  });
  ctx.fillStyle = '#ffffff';
  drawRoundedRect(ctx, footerX + 34, footerY + 34, qrSize + 8, qrSize + 8, 16);
  ctx.fill();
  ctx.drawImage(qrCanvas, footerX + 38, footerY + 38, qrSize, qrSize);

  // Footer text next to QR code
  ctx.textAlign = 'left';
  const textX = footerX + qrSize + 80;
  ctx.fillStyle = '#1c1917';
  ctx.font = '800 36px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('Scan to Open & Rematch', textX, footerY + 104);

  ctx.fillStyle = '#57534e';
  ctx.font = '500 25px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('Accept the PK challenge or claim', textX, footerY + 150);
  ctx.fillText('your winner trophy in the browser.', textX, footerY + 184);

  ctx.fillStyle = '#92400e';
  ctx.font = '700 21px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('Free · Zero Ads · CC BY-NC-SA 4.0', textX, footerY + 232);

  // Bottom attribution line
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(245, 240, 232, 0.65)';
  ctx.font = '500 20px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('Problems: GoGameGuru (Younggil An & David Ormerod) · Non-commercial', width / 2, 1314);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode PNG card.'))), 'image/png');
  });
  const fileName = `tsumego-pk-${record.id}.png`;
  return { blob, dataUrl, fileName };
}
