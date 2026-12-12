import { expect, test } from 'bun:test';
import {
  attemptsLeftCopy,
  attemptsLeftText,
  finishNote,
  counted,
  formatWindowCountdown,
  HINT_NEXT_WINDOW_WHEN_ONE,
  intentosLabel,
  compactWaitCopy,
  dailyFinishLines,
  intentosSubline,
  PLAY_FREE_WHILE_WAITING,
  nextAttemptsAtCopy,
  nextAttemptsCopy,
  nextAttemptsLabel,
  nextAttemptsWaiting,
  pluralize,
  retryAttemptsCopy,
  showNextWindowHint,
  windowCountdownParts,
} from './format';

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
  expect(intentosLabel(4)).toBe('Intentos');
  expect(intentosSubline(4)).toBe('olla llena');
  expect(intentosLabel(3)).toBe('Intentos');
  expect(intentosSubline(3)).toBe('en la olla');
  expect(intentosLabel(1)).toBe('Intento');
  expect(intentosSubline(1)).toBe('el último en la olla');
  expect(intentosLabel(0)).toBe('Intentos');
  expect(intentosSubline(0)).toBe('la olla descansa');
  expect(intentosSubline(0, { ms: (1 * 3600 + 56 * 60) * 1000, kind: 'next' })).toBe('vuelve en 1h 56m');
  expect(intentosSubline(0, { ms: 45 * 1000, kind: 'next' })).toBe('vuelve en menos de 1m');
  expect(intentosSubline(0, { ms: 3 * 3600 * 1000, kind: 'tomorrow' })).toBe('vuelve mañana');
});

test('compactWaitCopy drops seconds so it fits the INTENTOS card', () => {
  expect(compactWaitCopy((2 * 3600 + 5 * 60) * 1000)).toBe('2h 5m');
  expect(compactWaitCopy(60 * 1000)).toBe('1m');
  expect(compactWaitCopy(2 * 3600 * 1000)).toBe('2h');
});

test('dailyFinishLines names the missing juanes and today\'s best', () => {
  expect(dailyFinishLines(235, 235, false)).toEqual({
    title: 'Se llenó la mesa',
    note: 'Tu récord: 235',
    best: 'Tu mejor de hoy',
  });
  expect(dailyFinishLines(364, 364, false).note).toBe('Tu récord: 364');
  expect(dailyFinishLines(200, 280, false)).toMatchObject({ note: 'Tu récord: 280', best: 'Tu mejor hoy: 280' });
  expect(dailyFinishLines(365, 365, true)).toEqual({
    title: 'Todos los juanes',
    note: null,
    best: 'Salón de la fama',
  });
  expect(PLAY_FREE_WHILE_WAITING).toBe('Jugar libre mientras esperas');
});

test('finishNote compares with the previous attempt, yesterday and the record, never the missing juanes', () => {
  expect(finishNote(300, 300, { recordBefore: 250 })).toBe('¡Nuevo récord! Antes 250.');
  expect(finishNote(14, 14, { previousAttempt: 6 })).toBe('+8 vs. tu intento anterior (6).');
  expect(finishNote(20, 20, { previousAttempt: 25, yesterday: 12 })).toBe('+8 vs. ayer (12).');
  expect(finishNote(6, 14, { previousAttempt: 14, recordBefore: 40 })).toBe('Tu récord: 40');
  expect(finishNote(6, 14, { yesterday: 30 })).toBe('Ayer: 30');
  expect(finishNote(14, 14)).toBe('Tu récord: 14');
  expect(finishNote(0, 0)).toBe('Tu récord: 0');
});

test('attemptsLeftCopy uses the same quedan/queda wording everywhere', () => {
  expect(attemptsLeftCopy(3)).toBe('quedan 3');
  expect(attemptsLeftCopy(1)).toBe('queda 1');
  expect(attemptsLeftCopy(0)).toBe('sin intentos');
  expect(intentosSubline(2, undefined, { finished: true })).toBe('quedan 2');
  expect(intentosSubline(2)).toBe('en la olla');
});

test('retryAttemptsCopy names how many tries are left, including the next board', () => {
  expect(retryAttemptsCopy(3)).toBe('Intentar de nuevo (quedan 3)');
  expect(retryAttemptsCopy(1)).toBe('Intentar de nuevo (queda 1)');
  expect(retryAttemptsCopy(0)).toBe('Intentar de nuevo');
});

test('pluralize and counted pick the singular only for 1', () => {
  expect(pluralize(1, 'intento')).toBe('intento');
  expect(pluralize(0, 'intento')).toBe('intentos');
  expect(pluralize(2, 'intento')).toBe('intentos');
  expect(pluralize(1, 'olla vaciada', 'ollas vaciadas')).toBe('olla vaciada');
  expect(pluralize(3, 'olla vaciada', 'ollas vaciadas')).toBe('ollas vaciadas');
  expect(counted(1, 'intento')).toBe('1 intento');
  expect(counted(4, 'intento')).toBe('4 intentos');
  expect(counted(1, 'olla vaciada', 'ollas vaciadas')).toBe('1 olla vaciada');
});

test('attemptsLeftText uses queda/quedan and intento/intentos', () => {
  expect(attemptsLeftText(1)).toBe('Te queda 1 intento con los mismos platos.');
  expect(attemptsLeftText(3)).toBe('Te quedan 3 intentos con los mismos platos.');
});

test('nextAttemptsAtCopy names the next Lima window opening', () => {
  // Lima is UTC-5: 10:00 Lima = 15:00 UTC, 18:00 Lima = 23:00 UTC, 03:00 Lima = 08:00 UTC.
  const lima = (hour: number) => Date.UTC(2026, 10, 26, hour + 5, 0, 0);
  expect(nextAttemptsAtCopy(lima(3))).toBe('más intentos a las 08:00');
  expect(nextAttemptsAtCopy(lima(10))).toBe('más intentos a las 16:00');
  expect(nextAttemptsAtCopy(lima(18))).toBe('más intentos mañana a las 00:00');
});

test('showNextWindowHint is variant B, only when exactly one remains, and defaults to A (off)', () => {
  expect(HINT_NEXT_WINDOW_WHEN_ONE).toBe(false);
  expect(showNextWindowHint(1)).toBe(false);
  expect(showNextWindowHint(1, true)).toBe(true);
  expect(showNextWindowHint(0, true)).toBe(false);
  expect(showNextWindowHint(4, true)).toBe(false);
});
