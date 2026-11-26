import { expect, test } from 'bun:test';
import { formatWindowCountdown, hallCheer, nextAttemptsCopy, ollasVaciadas } from './format';

test('ollasVaciadas uses the singular and the plural', () => {
  expect(ollasVaciadas(1)).toBe('1 olla vaciada');
  expect(ollasVaciadas(2)).toBe('2 ollas vaciadas');
});

test('hallCheer uses the singular and the plural', () => {
  expect(hallCheer(1)).toBe('¡Estás en el salón! Vas 1 olla.');
  expect(hallCheer(3)).toBe('¡Estás en el salón! Vas 3 ollas.');
});

test('formatWindowCountdown speaks hours, minutes and seconds', () => {
  expect(formatWindowCountdown(3 * 3_600_000 + 12 * 60_000 + 5_000)).toBe('3 h 12 min 05 s');
  expect(formatWindowCountdown(2 * 3_600_000)).toBe('2 h 00 min 00 s');
  expect(formatWindowCountdown(12 * 60_000 + 30_400)).toBe('12 min 30 s');
  expect(formatWindowCountdown(45_000)).toBe('45 s');
});

test('nextAttemptsCopy points at the next window or at tomorrow\'s olla', () => {
  expect(nextAttemptsCopy(3 * 3_600_000 + 12 * 60_000, false)).toBe('nuevos intentos en 3 h 12 min 00 s');
  expect(nextAttemptsCopy(90 * 60_000, true)).toBe('la próxima olla abre en 1 h 30 min 00 s');
});
