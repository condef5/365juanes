import { expect, test } from 'bun:test';
import {
  formatWindowCountdown,
  hallCheer,
  nextAttemptsCopy,
  nextAttemptsLabel,
  nextAttemptsWaiting,
  ollasVaciadas,
  windowCountdownParts,
  intentosLabel,
  intentosSubline,
  retryAttemptsCopy,
} from './format';

test('ollasVaciadas uses the singular and the plural', () => {
  expect(ollasVaciadas(1)).toBe('1 olla vaciada');
  expect(ollasVaciadas(2)).toBe('2 ollas vaciadas');
});

test('hallCheer uses the singular and the plural', () => {
  expect(hallCheer(1)).toBe('¡Estás en el salón! Vas 1 olla.');
  expect(hallCheer(3)).toBe('¡Estás en el salón! Vas 3 ollas.');
});

test('windowCountdownParts always pads hours, minutes and seconds', () => {
  expect(windowCountdownParts(3 * 3_600_000 + 12 * 60_000 + 5_000)).toEqual({
    hours: '03',
    minutes: '12',
    seconds: '05',
  });
  expect(windowCountdownParts(45_000)).toEqual({ hours: '00', minutes: '00', seconds: '45' });
});

test('formatWindowCountdown keeps a stable hours-minutes-seconds shape', () => {
  expect(formatWindowCountdown(3 * 3_600_000 + 12 * 60_000 + 5_000)).toBe('03 h 12 min 05 s');
  expect(formatWindowCountdown(2 * 3_600_000)).toBe('02 h 00 min 00 s');
  expect(formatWindowCountdown(12 * 60_000 + 30_400)).toBe('00 h 12 min 30 s');
  expect(formatWindowCountdown(45_000)).toBe('00 h 00 min 45 s');
  expect(formatWindowCountdown(8 * 3_600_000).length).toBe(formatWindowCountdown(0).length);
});

test('nextAttemptsCopy points at the next window, tomorrow, or a full olla', () => {
  expect(nextAttemptsCopy(3 * 3_600_000 + 12 * 60_000, 'next')).toBe(
    'se cocinan más intentos en 03 h 12 min 00 s',
  );
  expect(nextAttemptsCopy(90 * 60_000, 'tomorrow')).toBe('la olla vuelve a hervir en 01 h 30 min 00 s');
  expect(nextAttemptsCopy(90 * 60_000, 'full')).toBe('la olla está llena');
});

test('nextAttemptsLabel and nextAttemptsWaiting stay in sentence case', () => {
  expect(nextAttemptsLabel('next')).toBe('Se cocinan más intentos en');
  expect(nextAttemptsLabel('tomorrow')).toBe('La olla vuelve a hervir en');
  expect(nextAttemptsLabel('full')).toBe('La olla está llena');
  expect(nextAttemptsWaiting('next')).toBe('Se cocinan más intentos en el próximo turno.');
  expect(nextAttemptsWaiting('tomorrow')).toBe('La olla vuelve a hervir mañana.');
  expect(nextAttemptsWaiting('full')).toBe(
    'La olla está llena: usa un intento para que el próximo turno sume más.',
  );
});

test('intentosLabel and intentosSubline describe remaining tries, including the current board', () => {
  expect(intentosLabel(3)).toBe('Intentos');
  expect(intentosSubline(3)).toBe('te quedan hoy');
  expect(intentosLabel(1)).toBe('Intento');
  expect(intentosSubline(1)).toBe('te queda este');
  expect(intentosLabel(0)).toBe('Intentos');
  expect(intentosSubline(0)).toBe('Sin intentos');
});

test('retryAttemptsCopy names how many tries are left, including the next board', () => {
  expect(retryAttemptsCopy(3)).toBe('Intentar de nuevo (te quedan 3)');
  expect(retryAttemptsCopy(1)).toBe('Intentar de nuevo (te queda 1)');
  expect(retryAttemptsCopy(0)).toBe('Intentar de nuevo');
});
