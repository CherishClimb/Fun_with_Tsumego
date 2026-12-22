import {
  formatDuration,
  formatTimeLimitLabel,
  getCreatorDisplayName,
  getPlayerPoints,
  getPrizeById,
  type PkMatchRecord,
  type PkPrize,
} from './pkChallenge';

export interface RenderedResultCard {
  blob: Blob;
  dataUrl: string;
  fileName: string;
}

const WIN_QUIPS = [
  { zh: '妙手回春', en: "Opponent's stones are still looking for liberties." },
  { zh: '险胜半目', en: 'Calculated 17 moves ahead (mostly luck, shh).' },
  { zh: '算无遗策', en: 'Even the corner dragon nodded in respect.' },
  { zh: '落子生风', en: 'Smooth reading, zero panic, pure tea-house elegance.' },
];

const LOSS_QUIPS = [
  { zh: '只差一气', en: 'My finger slipped on the intersection, definitely.' },
  { zh: '手下留情', en: 'I was just busy admiring the wood grain.' },
  { zh: '甘拜下风', en: 'Fine, you win the tea today. Next round is mine!' },
  { zh: '再战三百', en: 'Strategic tactical defeat to boost your confidence.' },
];

const DRAW_QUIPS = [
  { zh: '共活双赢', en: 'Two great minds, peaceful seki achieved.' },
  { zh: '棋逢对手', en: 'Both sides stared at the board with equal panic.' },
];

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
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

function drawCornerOrnament(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  sx: number,
  sy: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);
  ctx.strokeStyle = '#9c362a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 34);
  ctx.lineTo(0, 0);
  ctx.lineTo(34, 0);
  ctx.stroke();

  ctx.strokeStyle = '#b48844';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(10, 26);
  ctx.lineTo(10, 10);
  ctx.lineTo(26, 10);
  ctx.stroke();

  ctx.fillStyle = '#9c362a';
  ctx.fillRect(0, 0, 7, 7);
  ctx.restore();
}

function drawInkMountains(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.save();

  // Far misty mountain ridge
  ctx.beginPath();
  ctx.moveTo(0, height - 290);
  ctx.bezierCurveTo(width * 0.16, height - 410, width * 0.34, height - 360, width * 0.52, height - 300);
  ctx.bezierCurveTo(width * 0.68, height - 250, width * 0.84, height - 380, width, height - 315);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  const farGrad = ctx.createLinearGradient(0, height - 420, 0, height);
  farGrad.addColorStop(0, 'rgba(72, 66, 58, 0.085)');
  farGrad.addColorStop(0.65, 'rgba(72, 66, 58, 0.025)');
  farGrad.addColorStop(1, 'rgba(72, 66, 58, 0)');
  ctx.fillStyle = farGrad;
  ctx.fill();

  // Near softer ink wash ridge
  ctx.beginPath();
  ctx.moveTo(0, height - 210);
  ctx.bezierCurveTo(width * 0.22, height - 275, width * 0.44, height - 200, width * 0.64, height - 245);
  ctx.bezierCurveTo(width * 0.8, height - 285, width * 0.92, height - 225, width, height - 240);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  const nearGrad = ctx.createLinearGradient(0, height - 290, 0, height);
  nearGrad.addColorStop(0, 'rgba(54, 46, 38, 0.075)');
  nearGrad.addColorStop(1, 'rgba(54, 46, 38, 0)');
  ctx.fillStyle = nearGrad;
  ctx.fill();

  ctx.restore();
}

function drawGoStone(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  isBlack: boolean
) {
  ctx.save();
  ctx.shadowColor = 'rgba(42, 31, 20, 0.28)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 4;
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.32, r * 0.08, cx, cy, r);
  if (isBlack) {
    g.addColorStop(0, '#6a6258');
    g.addColorStop(0.45, '#2b251f');
    g.addColorStop(1, '#14110e');
  } else {
    g.addColorStop(0, '#fffdf9');
    g.addColorStop(0.65, '#f2eadb');
    g.addColorStop(1, '#cfc2aa');
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  if (!isBlack) {
    ctx.strokeStyle = 'rgba(130, 112, 88, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
}

function drawSubtleGobanAccent(ctx: CanvasRenderingContext2D, width: number) {
  ctx.save();
  const originX = width - 350;
  const originY = 58;
  const step = 46;
  ctx.strokeStyle = 'rgba(116, 87, 52, 0.11)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.moveTo(originX + i * step, originY);
    ctx.lineTo(originX + i * step, originY + 6 * step);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(originX, originY + i * step);
    ctx.lineTo(originX + 6 * step, originY + i * step);
    ctx.stroke();
  }
  // Star point (hoshi)
  ctx.fillStyle = 'rgba(116, 87, 52, 0.22)';
  ctx.beginPath();
  ctx.arc(originX + 3 * step, originY + 3 * step, 4, 0, Math.PI * 2);
  ctx.fill();

  // Playful little corner tsumego shape
  drawGoStone(ctx, originX + 3 * step, originY + 2 * step, 17, true);
  drawGoStone(ctx, originX + 4 * step, originY + 3 * step, 17, true);
  drawGoStone(ctx, originX + 3 * step, originY + 3 * step, 17, false);
  ctx.restore();
}

function drawChineseSealStamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  char: string,
  color: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.07);

  // Outer soft halo
  ctx.shadowColor = 'rgba(140, 42, 32, 0.22)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;

  // Vermilion square seal with slightly rounded carved edges
  const half = size / 2;
  ctx.fillStyle = color;
  drawRoundedRect(ctx, -half, -half, size, size, 18);
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // Inner carved ivory border line
  ctx.strokeStyle = 'rgba(248, 240, 226, 0.78)';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, -half + 10, -half + 10, size - 20, size - 20, 10);
  ctx.stroke();

  // Crisp classical serif glyph
  ctx.fillStyle = '#fbf5e9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(size * 0.6)}px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", "SimSun", Georgia, serif`;
  ctx.fillText(char, 0, 5);

  ctx.restore();
}

function drawSmallSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  char: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(0.08);
  ctx.fillStyle = '#b43528';
  drawRoundedRect(ctx, -size / 2, -size / 2, size, size, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 245, 233, 0.75)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, -size / 2 + 4, -size / 2 + 4, size - 8, size - 8, 3);
  ctx.stroke();
  ctx.fillStyle = '#fbf5e9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(size * 0.62)}px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", Georgia, serif`;
  ctx.fillText(char, 0, 2);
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
 * Generates an elegant 1080x1320 Chinese ink-and-paper (国风宣纸) Go PK result card
 * entirely client-side with zero QR code.
 */
export async function renderPkResultCard(
  record: PkMatchRecord,
  _shareUrl: string,
  totalTrophies?: number
): Promise<RenderedResultCard> {
  void _shareUrl;
  if (!record.creator || !record.opponent || !record.outcome) {
    throw new Error('Match result is incomplete.');
  }

  const width = 1080;
  const height = 1320;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const isWin = record.outcome === 'win';
  const isDraw = record.outcome === 'draw';
  const prize: PkPrize | null = isWin ? getPrizeById(record.prizeId) : null;
  const creatorName = getCreatorDisplayName(record);
  const diffLabel =
    record.difficulty === 'mix'
      ? 'Mixed'
      : record.difficulty.charAt(0).toUpperCase() + record.difficulty.slice(1);
  const seedHash = hashString(record.id);
  const quipPool = isWin ? WIN_QUIPS : isDraw ? DRAW_QUIPS : LOSS_QUIPS;
  const quip = quipPool[seedHash % quipPool.length];

  // Warm Xuan paper (宣纸) gradient background
  const bg = ctx.createLinearGradient(0, 0, width * 0.6, height);
  bg.addColorStop(0, '#f9f4e9');
  bg.addColorStop(0.55, '#f2e8d5');
  bg.addColorStop(1, '#e8dac0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle deterministic paper grain flecks
  ctx.save();
  for (let i = 0; i < 420; i++) {
    const px = (hashString(`x${i}-${record.id}`) % width);
    const py = (hashString(`y${i}-${record.id}`) % height);
    const pr = 1 + (i % 2);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(130, 102, 68, 0.05)' : 'rgba(92, 74, 52, 0.035)';
    ctx.fillRect(px, py, pr, pr);
  }
  ctx.restore();

  // Ink-wash mountains & subtle corner goban motif
  drawInkMountains(ctx, width, height);
  drawSubtleGobanAccent(ctx, width);

  // Outer classical scroll double-frame
  const m = 42;
  ctx.strokeStyle = '#4a3a2d';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, m, m, width - m * 2, height - m * 2, 10);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(163, 62, 46, 0.45)';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, m + 12, m + 12, width - (m + 12) * 2, height - (m + 12) * 2, 6);
  ctx.stroke();

  // Four traditional corner ornaments
  drawCornerOrnament(ctx, m + 22, m + 22, 1, 1);
  drawCornerOrnament(ctx, width - m - 22, m + 22, -1, 1);
  drawCornerOrnament(ctx, m + 22, height - m - 22, 1, -1);
  drawCornerOrnament(ctx, width - m - 22, height - m - 22, -1, -1);

  // Header brand calligraphy
  ctx.textAlign = 'center';
  ctx.fillStyle = '#3a2c22';
  ctx.font = '700 42px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", Georgia, serif';
  ctx.fillText('弈 趣 · 死 活 挑 战', width / 2, 146);

  ctx.fillStyle = '#8b6f4e';
  ctx.font = '700 22px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('FUN_WITH_TSUMEGO · PK RESULT', width / 2, 186);

  // Match meta pill (clean — no confusing AI rank estimate)
  const metaText = `${diffLabel} · ${formatTimeLimitLabel(record.timeLimitSec)} · ${record.puzzleIds.length} Puzzles`;
  ctx.font = '600 24px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  const metaW = ctx.measureText(metaText).width + 58;
  ctx.fillStyle = 'rgba(116, 87, 52, 0.08)';
  drawRoundedRect(ctx, (width - metaW) / 2, 212, metaW, 46, 23);
  ctx.fill();
  ctx.strokeStyle = 'rgba(156, 114, 64, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#4f3d2d';
  ctx.fillText(metaText, width / 2, 243);

  // Centerpiece vermilion Chinese seal stamp (胜 / 负 / 和)
  const sealChar = isWin ? '胜' : isDraw ? '和' : '负';
  const sealColor = isWin ? '#b83227' : isDraw ? '#2f6d63' : '#6c2f2a';
  drawChineseSealStamp(ctx, width / 2, 390, 174, sealChar, sealColor);

  // Headline + funny Chinese idiom & witty line
  ctx.textAlign = 'center';
  ctx.fillStyle = '#241b15';
  ctx.font = '800 58px "Songti SC", Georgia, "Times New Roman", serif';
  const headline = isWin ? 'Victory! · 棋高一着' : isDraw ? 'Draw! · 和气生财' : 'Rematch! · 胜负乃常事';
  ctx.fillText(headline, width / 2, 558);

  ctx.fillStyle = isWin ? '#9c362a' : isDraw ? '#2c665d' : '#7b4a2e';
  ctx.font = '700 32px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", Georgia, serif';
  ctx.fillText(`「 ${quip.zh} 」`, width / 2, 616);

  ctx.fillStyle = '#5c4b3b';
  ctx.font = 'italic 500 26px Georgia, ui-serif, serif';
  ctx.fillText(quip.en, width / 2, 662);

  // Optional prize ribbon on Win
  if (isWin && prize) {
    const badgeText =
      typeof totalTrophies === 'number' && totalTrophies > 0
        ? `✦ ${prize.name} · +1 Trophy (${totalTrophies} total) ✦`
        : `✦ ${prize.name} · +1 Virtual Trophy ✦`;
    ctx.font = '700 23px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    const bw = ctx.measureText(badgeText).width + 52;
    ctx.fillStyle = 'rgba(184, 50, 39, 0.1)';
    drawRoundedRect(ctx, (width - bw) / 2, 690, bw, 46, 23);
    ctx.fill();
    ctx.strokeStyle = 'rgba(184, 50, 39, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#8e281f';
    ctx.fillText(badgeText, width / 2, 721);
  }

  // Two-player score panels (scroll style)
  const cardTop = isWin && prize ? 774 : 736;
  const cardH = 304;
  const cardW = 424;
  const gap = 46;
  const leftX = (width - cardW * 2 - gap) / 2;
  const rightX = leftX + cardW + gap;

  const creatorPts = getPlayerPoints(record.creator);
  const opponentPts = getPlayerPoints(record.opponent);
  const creatorWon =
    (record.opponent.gaveUp && !record.creator.gaveUp) ||
    (!record.creator.gaveUp &&
      !record.opponent.gaveUp &&
      (creatorPts > opponentPts ||
        (creatorPts === opponentPts && record.creator.timeMs < record.opponent.timeMs)));
  const opponentWon =
    (record.creator.gaveUp && !record.opponent.gaveUp) ||
    (!record.creator.gaveUp &&
      !record.opponent.gaveUp &&
      (opponentPts > creatorPts ||
        (opponentPts === creatorPts && record.opponent.timeMs < record.creator.timeMs)));

  const cards = [
    {
      x: leftX,
      role: 'CHALLENGER',
      isBlack: true,
      name: creatorName,
      res: record.creator,
      pts: creatorPts,
      isWinner: creatorWon,
      isYou: record.role === 'creator',
    },
    {
      x: rightX,
      role: 'OPPONENT',
      isBlack: false,
      name: record.opponent.name,
      res: record.opponent,
      pts: opponentPts,
      isWinner: opponentWon,
      isYou: record.role === 'opponent',
    },
  ];

  for (const c of cards) {
    ctx.save();
    ctx.shadowColor = 'rgba(58, 42, 26, 0.1)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = c.isWinner ? '#fffdf7' : 'rgba(255, 252, 245, 0.8)';
    drawRoundedRect(ctx, c.x, cardTop, cardW, cardH, 22);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = c.isWinner ? '#b83227' : 'rgba(116, 87, 52, 0.28)';
    ctx.lineWidth = c.isWinner ? 3.5 : 2;
    drawRoundedRect(ctx, c.x, cardTop, cardW, cardH, 22);
    ctx.stroke();

    // Small Go stone representing Black / White
    drawGoStone(ctx, c.x + cardW / 2, cardTop + 44, 19, c.isBlack);

    ctx.textAlign = 'center';
    ctx.fillStyle = c.isWinner ? '#9c362a' : '#85715c';
    ctx.font = '700 19px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(c.isYou ? `${c.role} · YOU` : c.role, c.x + cardW / 2, cardTop + 92);

    ctx.fillStyle = '#241b15';
    ctx.font = '700 32px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(truncateText(ctx, c.name, cardW - 44), c.x + cardW / 2, cardTop + 140);

    ctx.fillStyle = c.res.gaveUp ? '#a63329' : c.isWinner ? '#9c362a' : '#3a2e24';
    ctx.font = c.res.gaveUp
      ? '800 42px "Songti SC", Georgia, serif'
      : '800 68px "Songti SC", Georgia, serif';
    ctx.fillText(c.res.gaveUp ? 'Gave Up' : `${c.pts} pts`, c.x + cardW / 2, cardTop + 216);

    ctx.fillStyle = '#6c5845';
    ctx.font = '600 23px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      `${c.res.solved}/${c.res.total} solved · ${formatDuration(c.res.timeMs)}`,
      c.x + cardW / 2,
      cardTop + 266
    );

    if (c.isWinner) {
      drawSmallSeal(ctx, c.x + cardW - 44, cardTop + 44, 46, '胜');
    }
  }

  // Center calligraphic 對 medallion
  ctx.save();
  ctx.fillStyle = '#3a2c22';
  ctx.beginPath();
  ctx.arc(width / 2, cardTop + cardH / 2, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d4b483';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#fbf5e9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 30px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", Georgia, serif';
  ctx.fillText('對', width / 2, cardTop + cardH / 2 + 2);
  ctx.restore();

  // Elegant bottom hairline divider & poetic sign-off (NO QR code)
  const divY = 1148;
  ctx.strokeStyle = 'rgba(116, 87, 52, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(140, divY);
  ctx.lineTo(width / 2 - 28, divY);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(width / 2 + 28, divY);
  ctx.lineTo(width - 140, divY);
  ctx.stroke();
  ctx.fillStyle = '#a33b2e';
  ctx.beginPath();
  ctx.moveTo(width / 2, divY - 8);
  ctx.lineTo(width / 2 + 8, divY);
  ctx.lineTo(width / 2, divY + 8);
  ctx.lineTo(width / 2 - 8, divY);
  ctx.closePath();
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#4a3a2d';
  ctx.font = '600 28px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", Georgia, serif';
  ctx.fillText('弈棋如饮茶 · 一局解千愁', width / 2, 1196);

  ctx.fillStyle = '#7b654e';
  ctx.font = '600 20px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('tsumegochallenge.curigrove.com  ·  Free · Zero Ads · CC BY-NC-SA 4.0', width / 2, 1236);

  ctx.fillStyle = 'rgba(92, 74, 52, 0.72)';
  ctx.font = '500 18px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('Problems: GoGameGuru (Younggil An & David Ormerod) · Non-commercial', width / 2, 1268);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode PNG card.'))), 'image/png');
  });
  const fileName = `tsumego-pk-${record.id}.png`;
  return { blob, dataUrl, fileName };
}
