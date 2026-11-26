import { ATTEMPTS_PER_WINDOW } from '../engine/attempts';
import { ITEM_TURNS, POT_SIZE, REWARD_EVERY_COMBO } from '../engine/game';
import type { HintId, HintsSeen } from '../storage';

export const introCopy = {
  title: `Vacía la olla de ${POT_SIZE} juanes`,
  how: 'Toca una casilla para servir tus platos; junta 3 iguales en fila o columna.',
  action: '¡A jugar!',
} as const;

export const helpCopy = {
  title: 'Cómo jugar',
  steps: [
    `Vacía la olla de ${POT_SIZE} juanes. Toca una casilla para servir tus platos; junta 3 iguales en fila o columna.`,
    `Cada turno seguido que limpies sube el combo. En ×${REWARD_EVERY_COMBO} ganas una ayuda.`,
    `Charapita: tócala y luego la mesa para quemar un área de 3×3. Giro: toca tus platos para girarlos durante ${ITEM_TURNS} turnos.`,
    `Tienes ${ATTEMPTS_PER_WINDOW} intentos cada 8 horas con los mismos platos. Al ranking va tu mejor intento del día.`,
  ],
  action: 'Listo',
} as const;

export const comboHintCopy = {
  title: '¡Combo ×2!',
  description: `Cada turno seguido que limpies sube el combo. En ×${REWARD_EVERY_COMBO} ganas una ayuda.`,
} as const;

export const chiliHintCopy = {
  title: 'Charapita',
  description: 'Tócala y luego la mesa: quema un área de 3×3.',
} as const;

export const rotateHintCopy = {
  title: 'Giro',
  description: `Toca tus platos para girarlos durante ${ITEM_TURNS} turnos.`,
} as const;

export function attemptHintCopy(
  remaining: number,
  emptied = false,
  lastWindow = false,
): { title: string; description: string } {
  if (emptied) {
    return {
      title: '¡Olla vacía!',
      description: 'Al ranking va tu mejor intento.',
    };
  }
  if (remaining > 1) {
    return {
      title: 'Aún te quedan intentos',
      description: `Te quedan ${remaining} intentos con los mismos platos. Al ranking va tu mejor intento.`,
    };
  }
  if (remaining === 1) {
    return {
      title: 'Te queda un intento',
      description: 'Te queda 1 intento con los mismos platos. Al ranking va tu mejor intento.',
    };
  }
  if (lastWindow) {
    return {
      title: 'Se acabaron los intentos',
      description: 'Al ranking va tu mejor intento. Vuelve mañana por otra olla.',
    };
  }
  return {
    title: 'Se acabaron los intentos de este turno',
    description: 'Nuevos intentos cuando abra el siguiente turno de 8 horas. Al ranking va tu mejor intento del día.',
  };
}

export function shouldShowHint(seen: HintsSeen, id: HintId): boolean {
  return !seen[id];
}

export function shouldShowComboHint(seen: HintsSeen, combo: number): boolean {
  return !seen.combo && combo >= 2;
}
