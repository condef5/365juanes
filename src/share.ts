import { ATTEMPTS_PER_DAY } from './engine/attempts';
import { BOARD_SIZE, type Board, eaten, type Figure, type GameState, POT_SIZE } from './engine/game';

const BAR_CELLS = 10;

// patarashca, inchicapi, juane, tacacho — the order of FIGURES.
const FIGURE_EMOJI: Record<Figure, string> = { 0: '🐟', 1: '🍲', 2: '🫔', 3: '🧆' };
const EMPTY_EMOJI = '⬛';

export function potBar(ate: number): string {
  const filled = Math.floor((ate / POT_SIZE) * BAR_CELLS);
  return '🟩'.repeat(filled) + '⬛'.repeat(BAR_CELLS - filled);
}

/** The final mesa as a 6×6 emoji grid, Wordle-style. */
export function boardMosaic(board: Board): string {
  const rows: string[] = [];
  for (let row = 0; row < BOARD_SIZE; row++) {
    const cells = board.slice(row * BOARD_SIZE, (row + 1) * BOARD_SIZE);
    rows.push(cells.map((cell) => (cell === null ? EMPTY_EMOJI : FIGURE_EMOJI[cell])).join(''));
  }
  return rows.join('\n');
}

export function chilisUsed(state: GameState): number {
  return state.turns.filter((t) => t.kind === 'chili').length;
}

export function shareText(day: number, best: GameState, attemptsUsed: number, url: string): string {
  const ate = eaten(best);
  const chilis = chilisUsed(best);
  const headline = best.status === 'complete' ? '¡Olla vacía! 🏆' : `🫔 ${ate}/${POT_SIZE}`;
  return [
    `365 juanes #${day} · ${headline}`,
    potBar(ate),
    `🔥 combo x${best.bestCombo}${chilis > 0 ? ` · 🌶️ x${chilis}` : ''} · intentos ${attemptsUsed}/${ATTEMPTS_PER_DAY}`,
    '',
    boardMosaic(best.board),
    '',
    best.status === 'complete' ? `¿Tú también vacías la olla? ${url}` : `¿Me ganas? ${url}`,
  ].join('\n');
}

export function shareFreeText(state: GameState, bestEaten: number, url: string): string {
  const ate = eaten(state);
  const chilis = chilisUsed(state);
  const record = bestEaten > ate ? ` · récord ${bestEaten}` : '';
  return [
    '365 juanes · Modo libre',
    `🫔 ${ate} juanes comidos${record}`,
    `${state.pieceIndex} platos${chilis > 0 ? ` · 🌶️ x${chilis}` : ''} · sin combos`,
    '',
    boardMosaic(state.board),
    '',
    `¿Me ganas? ${url}`,
  ].join('\n');
}

/** Short text that rides along with the share image, which already shows the mesa and stats. */
export function shareCaption(headline: string, url: string): string {
  return `${headline} ¿Me ganas? ${url}`;
}
