import { BOARD_SIZE, type Board, type Figure } from '../engine/game';

/** What the share image shows. Rendered to a 1080×1350 PNG (4:5, fits feeds, chats and stories). */
export type ShareCard = {
  /** "Reto diario #18" or "Modo libre". */
  kicker: string;
  /** "#18" or "LIBRE": the badge next to the logo. */
  badge: string;
  title: string;
  eaten: number;
  /** null in free mode, where the pot has no bottom. */
  goal: number | null;
  board: Board;
  /** Stamped over the mesa, e.g. "¡Olla vacía!" when a win left it empty. */
  stamp?: string;
  stats: readonly { label: string; value: string }[];
  host: string;
};

const WIDTH = 1080;
const HEIGHT = 1350;
// Same per-figure scale as sprite.ts, so every dish reads the same size.
const SPRITE_SCALE: Record<Figure, number> = { 0: 1.12, 1: 1.3, 2: 1.09, 3: 1.26 };
const FRAME = 200;

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();
}

let skin: Promise<HTMLImageElement> | null = null;
function loadSkin(): Promise<HTMLImageElement> {
  skin ??= new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => {
      skin = null;
      reject(new Error('skin did not load'));
    };
    image.src = '/images/skin.webp';
  });
  return skin;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export async function renderShareCard(card: ShareCard): Promise<Blob> {
  const [image] = await Promise.all([loadSkin(), document.fonts.load('64px FiraCode').catch(() => [])]);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');

  const c = {
    bg: token('bg'),
    surface: token('surface'),
    raised: token('raised'),
    line: token('line'),
    ink: token('ink'),
    muted: token('muted'),
    accent: token('accent'),
    accentInk: token('accent-ink'),
  };
  const mono = 'FiraCode, ui-monospace, monospace';
  const sans = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  // Flat background, like the game.
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  // Header: logo + badge.
  const pad = 72;
  ctx.textBaseline = 'middle';
  ctx.font = `600 52px ${mono}`;
  ctx.fillStyle = c.ink;
  ctx.textAlign = 'left';
  ctx.fillText('365 juanes', pad, 96);
  const logoWidth = ctx.measureText('365 juanes').width;
  ctx.font = `700 34px ${mono}`;
  const badgeWidth = ctx.measureText(card.badge).width + 40;
  roundRect(ctx, pad + logoWidth + 20, 70, badgeWidth, 52, 26);
  ctx.fillStyle = `${c.accent}26`;
  ctx.fill();
  ctx.strokeStyle = `${c.accent}80`;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = c.accent;
  ctx.textAlign = 'center';
  ctx.fillText(card.badge, pad + logoWidth + 20 + badgeWidth / 2, 97);

  // Kicker + title.
  ctx.textAlign = 'center';
  ctx.font = `700 28px ${sans}`;
  ctx.fillStyle = c.muted;
  ctx.fillText(card.kicker.toUpperCase().split('').join(String.fromCharCode(8202)), WIDTH / 2, 182);
  ctx.font = `800 64px ${sans}`;
  ctx.fillStyle = c.ink;
  ctx.fillText(card.title, WIDTH / 2, 240);

  // Score.
  const score = String(card.eaten);
  const suffix = card.goal === null ? 'juanes' : `/${card.goal}`;
  ctx.font = `600 180px ${mono}`;
  const scoreWidth = ctx.measureText(score).width;
  ctx.font = `600 56px ${mono}`;
  const suffixWidth = ctx.measureText(suffix).width;
  const scoreLeft = (WIDTH - scoreWidth - suffixWidth - 12) / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 180px ${mono}`;
  ctx.fillStyle = c.accent;
  ctx.fillText(score, scoreLeft, 424);
  ctx.font = `600 56px ${mono}`;
  ctx.fillStyle = c.muted;
  ctx.fillText(suffix, scoreLeft + scoreWidth + 12, 424);

  // Pot bar (daily only).
  let y = 458;
  if (card.goal !== null) {
    const barWidth = 640;
    const barX = (WIDTH - barWidth) / 2;
    roundRect(ctx, barX, y, barWidth, 20, 10);
    ctx.fillStyle = c.raised;
    ctx.fill();
    const filled = Math.max(20, (Math.min(card.eaten, card.goal) / card.goal) * barWidth);
    roundRect(ctx, barX, y, filled, 20, 10);
    ctx.fillStyle = c.accent;
    ctx.fill();
  }
  y += 20;

  // The final mesa.
  const boardSize = 540;
  const gap = 10;
  const cell = (boardSize - gap * (BOARD_SIZE + 1)) / BOARD_SIZE;
  const boardX = (WIDTH - boardSize) / 2;
  const boardY = y + 40;
  roundRect(ctx, boardX, boardY, boardSize, boardSize, 28);
  ctx.fillStyle = c.surface;
  ctx.fill();
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i++) {
    const col = i % BOARD_SIZE;
    const row = Math.floor(i / BOARD_SIZE);
    const x = boardX + gap + col * (cell + gap);
    const cy = boardY + gap + row * (cell + gap);
    roundRect(ctx, x, cy, cell, cell, 12);
    ctx.fillStyle = c.raised;
    ctx.fill();
    const figure = card.board[i];
    if (figure === null || figure === undefined) continue;
    const size = cell * SPRITE_SCALE[figure];
    ctx.drawImage(image, figure * FRAME, 0, FRAME, FRAME, x + (cell - size) / 2, cy + (cell - size) / 2, size, size);
  }

  if (card.stamp) {
    ctx.save();
    ctx.translate(WIDTH / 2, boardY + boardSize / 2);
    ctx.rotate((-6 * Math.PI) / 180);
    ctx.font = `900 72px ${sans}`;
    const text = card.stamp.toUpperCase();
    const stampWidth = ctx.measureText(text).width + 64;
    roundRect(ctx, -stampWidth / 2, -64, stampWidth, 128, 20);
    ctx.fillStyle = c.bg;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = c.accent;
    ctx.stroke();
    ctx.fillStyle = c.accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 4);
    ctx.restore();
  }

  // Stat chips.
  const chipsY = boardY + boardSize + 36;
  const chipGap = 16;
  const chipWidth = (WIDTH - pad * 2 - chipGap * (card.stats.length - 1)) / Math.max(1, card.stats.length);
  card.stats.forEach((stat, i) => {
    const x = pad + i * (chipWidth + chipGap);
    roundRect(ctx, x, chipsY, chipWidth, 108, 24);
    ctx.fillStyle = c.surface;
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 24px ${sans}`;
    ctx.fillStyle = c.muted;
    ctx.fillText(stat.label.toUpperCase(), x + chipWidth / 2, chipsY + 34);
    ctx.font = `600 44px ${mono}`;
    ctx.fillStyle = c.ink;
    ctx.fillText(stat.value, x + chipWidth / 2, chipsY + 76);
  });

  // Footer call to action.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 36px ${sans}`;
  ctx.fillStyle = c.ink;
  ctx.fillText('¿Me ganas?', WIDTH / 2, HEIGHT - 104);
  ctx.font = `600 30px ${mono}`;
  ctx.fillStyle = c.accent;
  ctx.fillText(card.host, WIDTH / 2, HEIGHT - 56);

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))), 'image/png'),
  );
}
