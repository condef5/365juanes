import { ATTEMPTS_PER_DAY } from './engine/attempts';
import { eaten, type GameState, POT_SIZE } from './engine/game';

const BAR_CELLS = 10;

export function potBar(ate: number): string {
  const filled = Math.floor((ate / POT_SIZE) * BAR_CELLS);
  return '🟩'.repeat(filled) + '⬛'.repeat(BAR_CELLS - filled);
}

export function shareText(day: number, best: GameState, attemptsUsed: number, url: string): string {
  const ate = eaten(best);
  const chilis = best.turns.filter((t) => t.kind === 'chili').length;
  const headline = best.status === 'complete' ? '¡Olla vacía! 🏆' : `🫔 ${ate}/${POT_SIZE}`;
  return [
    `365 juanes #${day} · ${headline}`,
    potBar(ate),
    `🔥 combo x${best.bestCombo}${chilis > 0 ? ` · 🌶️ x${chilis}` : ''} · intentos ${attemptsUsed}/${ATTEMPTS_PER_DAY}`,
    '',
    url,
  ].join('\n');
}

export function shareFreeText(state: GameState, bestEaten: number, url: string): string {
  const ate = eaten(state);
  const chilis = state.turns.filter((t) => t.kind === 'chili').length;
  const record = bestEaten > ate ? ` · récord ${bestEaten}` : '';
  return [
    '365 juanes · Modo libre',
    `🫔 ${ate} juanes comidos${record}`,
    `${state.pieceIndex} platos${chilis > 0 ? ` · 🌶️ x${chilis}` : ''} · sin combos`,
    '',
    url,
  ].join('\n');
}
