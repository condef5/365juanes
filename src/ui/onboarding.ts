import { ATTEMPTS_PER_WINDOW, MAX_HELD_ATTEMPTS } from '../engine/windows';
import { ITEM_TURNS, POT_SIZE, REWARD_EVERY_COMBO } from '../engine/game';
import type { HintId, HintsSeen } from '../storage';
import { counted } from './format';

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
    `Cada 8 horas se cocinan ${counted(ATTEMPTS_PER_WINDOW, 'intento')} más; puedes guardar hasta ${MAX_HELD_ATTEMPTS}. Al ranking va tu mejor intento del día.`,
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

export function shouldShowHint(seen: HintsSeen, id: HintId): boolean {
  return !seen[id];
}

export function shouldShowComboHint(seen: HintsSeen, combo: number): boolean {
  return !seen.combo && combo >= 2;
}
