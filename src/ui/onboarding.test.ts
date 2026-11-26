import { expect, test } from 'bun:test';
import { ATTEMPTS_PER_WINDOW } from '../engine/attempts';
import { REWARD_EVERY_COMBO } from '../engine/game';
import { parseHintsSeen } from '../storage';
import { attemptHintCopy, shouldShowComboHint, shouldShowHint } from './onboarding';

test('parseHintsSeen starts empty and only keeps known true flags', () => {
  expect(parseHintsSeen(null)).toEqual({ combo: false, chili: false, rotate: false, attempt: false });
  expect(parseHintsSeen({ combo: true, chili: 'yes', rotate: false, extra: true })).toEqual({
    combo: true,
    chili: false,
    rotate: false,
    attempt: false,
  });
});

test('combo hint waits for the first ×2 and then stays seen', () => {
  const unseen = parseHintsSeen(null);
  expect(shouldShowComboHint(unseen, 1)).toBe(false);
  expect(shouldShowComboHint(unseen, 2)).toBe(true);
  expect(shouldShowComboHint({ ...unseen, combo: true }, 5)).toBe(false);
});

test('attempt hint names how many tries are left', () => {
  expect(attemptHintCopy(ATTEMPTS_PER_WINDOW).description).toContain(`${ATTEMPTS_PER_WINDOW} intentos`);
  expect(attemptHintCopy(1).description).toContain('1 intento');
  expect(attemptHintCopy(0, false, true).title).toBe('Se acabaron los intentos');
  expect(attemptHintCopy(0, false, false)).toEqual({
    title: 'Se acabaron los intentos de este turno',
    description: 'En el próximo turno se cocinan 2 intentos más; puedes guardar hasta 4. Al ranking va tu mejor intento del día.',
  });
  expect(attemptHintCopy(2, true)).toEqual({
    title: '¡Olla vacía!',
    description: 'Al ranking va tu mejor intento.',
  });
  expect(shouldShowHint(parseHintsSeen({ attempt: true }), 'attempt')).toBe(false);
  expect(REWARD_EVERY_COMBO).toBe(5);
});
