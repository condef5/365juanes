import { expect, test } from 'bun:test';
import { initialState, POT_SIZE } from './engine/game';
import { potBar, shareText } from './share';

test('fills one bar cell per tenth of the pot eaten', () => {
  expect(potBar(0)).toBe('⬛'.repeat(10));
  expect(potBar(110)).toBe('🟩🟩🟩' + '⬛'.repeat(7));
  expect(potBar(POT_SIZE)).toBe('🟩'.repeat(10));
});

test('summarizes the best attempt with juanes eaten, combo, chilis and attempts used', () => {
  const best = {
    ...initialState(),
    remaining: POT_SIZE - 120,
    bestCombo: 5,
    status: 'blocked' as const,
    turns: [{ kind: 'chili' as const, cells: [], boardBeforeClear: [], cleared: [] }],
  };
  expect(shareText(4, best, 2, 'https://365.test')).toBe(
    ['365 juanes #4 · 🫔 120/365', `🟩🟩🟩${'⬛'.repeat(7)}`, '🔥 combo x5 · 🌶️ x1 · intentos 2/6', '', 'https://365.test'].join('\n'),
  );
});

test('celebrates an empty pot', () => {
  const best = { ...initialState(), remaining: 0, status: 'complete' as const };
  expect(shareText(4, best, 1, 'u')).toContain('¡Olla vacía!');
});
