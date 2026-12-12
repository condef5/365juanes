import { POT_SIZE } from '../engine/game';
import {
  limaMsIntoDay,
  MAX_HELD_ATTEMPTS,
  windowEndUtc,
  windowIndex,
  WINDOWS_PER_DAY,
  type CountdownKind,
} from '../engine/windows';

/** Variant B: when exactly 1 attempt remains, hint the next window time. Default is A (off). */
export const HINT_NEXT_WINDOW_WHEN_ONE = false;

/** Singular when n === 1, otherwise the plural. */
export function pluralize(n: number, singular: string, plural = `${singular}s`): string {
  return n === 1 ? singular : plural;
}

/** "1 intento" / "3 intentos" */
export function counted(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${pluralize(n, singular, plural)}`;
}

export function formatCountdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** "Mejor que el 82%": share of the other players who did strictly worse; null when you played alone. */
export function betterThan(standing: { total: number; below: number }): number | null {
  return standing.total > 1 ? Math.round((100 * standing.below) / (standing.total - 1)) : null;
}

export type WindowCountdownParts = {
  hours: string;
  minutes: string;
  seconds: string;
};

/** Always two digits per unit so the clock keeps a stable width as time ticks down. */
export function windowCountdownParts(ms: number): WindowCountdownParts {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    hours: pad(Math.floor(total / 3600)),
    minutes: pad(Math.floor((total % 3600) / 60)),
    seconds: pad(total % 60),
  };
}

/** "03 h 12 min 05 s" — hours stay on screen even at 00, so the string never shrinks. */
export function formatWindowCountdown(ms: number): string {
  const { hours, minutes, seconds } = windowCountdownParts(ms);
  return `${hours} h ${minutes} min ${seconds} s`;
}

export function nextAttemptsLabel(kind: CountdownKind): string {
  if (kind === 'full') return 'La olla está llena';
  if (kind === 'tomorrow') return 'La olla vuelve a hervir en';
  return 'Se cocinan más intentos en';
}

/** Static header line; the live clock lives in AttemptsCountdown so this text does not jitter. */
export function nextAttemptsWaiting(kind: CountdownKind): string {
  if (kind === 'full') return 'La olla está llena: usa un intento para que el próximo turno sume más.';
  if (kind === 'tomorrow') return 'La olla vuelve a hervir mañana.';
  return 'Se cocinan más intentos en el próximo turno.';
}

export function nextAttemptsCopy(ms: number, kind: CountdownKind): string {
  if (kind === 'full') return 'la olla está llena';
  const when = formatWindowCountdown(ms);
  const lead = kind === 'tomorrow' ? 'la olla vuelve a hervir en' : 'se cocinan más intentos en';
  return `${lead} ${when}`;
}

/** Remaining tries, including the board in play or the one you can start now. */
export function intentosLabel(left: number): string {
  return pluralize(left, 'Intento', 'Intentos');
}

/** Compact wait, e.g. "1h 56m", for the tight INTENTOS card. */
export function compactWaitCopy(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return 'menos de 1m';
}

/**
 * Subline under the INTENTOS card. Once the attempt ends it says "quedan 2", the same words as
 * the retry button, instead of "en la olla".
 */
export function intentosSubline(
  left: number,
  wait?: { ms: number; kind: CountdownKind },
  opts?: { finished?: boolean },
): string {
  if (left > 0) {
    if (opts?.finished) return attemptsLeftCopy(left);
    if (left === 1) return 'el último en la olla';
    if (left >= MAX_HELD_ATTEMPTS) return 'olla llena';
    return 'en la olla';
  }
  if (wait?.kind === 'full') return 'la olla está llena';
  if (wait?.kind === 'tomorrow') return 'vuelve mañana';
  if (wait) return 'vuelve en ' + compactWaitCopy(wait.ms);
  return 'la olla descansa';
}

export const PLAY_FREE_WHILE_WAITING = 'Jugar libre mientras esperas';

/** Comparisons the finished card can make, all from data already stored on the phone. */
export type FinishComparisons = {
  /** Juanes eaten in the attempt just before this one today; null on the day's first attempt. */
  previousAttempt?: number | null;
  /** Best day before today; null before any earlier finished day. */
  recordBefore?: number | null;
  /** Best of yesterday's challenge; null if yesterday was not played. */
  yesterday?: number | null;
};

/** "quedan 2" / "queda 1" / "sin intentos": the same wording in the INTENTOS card and on the retry button. */
export function attemptsLeftCopy(left: number): string {
  if (left <= 0) return 'sin intentos';
  return pluralize(left, 'queda', 'quedan') + ' ' + left;
}

/**
 * Positive or neutral line under the score: new record, gain over the previous attempt today,
 * gain over yesterday, otherwise the record. Never counts what was missing.
 */
export function finishNote(eatenNow: number, bestToday: number, c: FinishComparisons = {}): string {
  const prev = c.previousAttempt ?? null;
  const record = c.recordBefore ?? null;
  const yesterday = c.yesterday ?? null;
  if (record !== null && eatenNow > record) return '¡Nuevo récord! Antes ' + record + '.';
  if (prev !== null && eatenNow > prev) return '+' + (eatenNow - prev) + ' vs. tu intento anterior (' + prev + ').';
  if (yesterday !== null && eatenNow > yesterday) return '+' + (eatenNow - yesterday) + ' vs. ayer (' + yesterday + ').';
  if (record !== null) return 'Tu récord: ' + Math.max(record, bestToday);
  if (yesterday !== null) return 'Ayer: ' + yesterday;
  return 'Tu récord: ' + Math.max(bestToday, eatenNow);
}

/** Result strip under the mesa when a daily attempt ends. */
export function dailyFinishLines(
  eatenNow: number,
  bestToday: number,
  complete: boolean,
  comparisons: FinishComparisons = {},
) {
  if (complete) return { title: 'Todos los juanes', note: null as string | null, best: 'Salón de la fama' as string | null };
  return {
    title: 'Se llenó la mesa',
    note: finishNote(eatenNow, bestToday, comparisons) as string | null,
    best: bestToday > eatenNow ? 'Tu mejor hoy: ' + bestToday : eatenNow > 0 ? 'Tu mejor de hoy' : null,
  };
}

/** "Intentar de nuevo (quedan 2)" — left already includes the next board. */
export function retryAttemptsCopy(left: number): string {
  if (left <= 0) return 'Intentar de nuevo';
  return 'Intentar de nuevo (' + attemptsLeftCopy(left) + ')';
}

/** "Te queda 1 intento con los mismos platos." */
export function attemptsLeftText(left: number): string {
  return `Te ${pluralize(left, 'queda', 'quedan')} ${counted(left, 'intento')} con los mismos platos.`;
}

/** Lima clock of the next window opening, e.g. "más intentos a las 16:00". */
export function nextAttemptsAtCopy(now = Date.now()): string {
  const at = windowEndUtc(windowIndex(now), now);
  const hour = Math.floor(limaMsIntoDay(at) / 3_600_000);
  const time = `${String(hour).padStart(2, '0')}:00`;
  return windowIndex(now) === WINDOWS_PER_DAY - 1
    ? `más intentos mañana a las ${time}`
    : `más intentos a las ${time}`;
}

/** Variant B: a next-window hint only when exactly one attempt remains. */
export function showNextWindowHint(left: number, enabled = HINT_NEXT_WINDOW_WHEN_ONE): boolean {
  return enabled && left === 1;
}
