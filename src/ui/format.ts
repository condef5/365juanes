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

/** "1 olla vaciada" / "3 ollas vaciadas" */
export function ollasVaciadas(times: number): string {
  return counted(times, 'olla vaciada', 'ollas vaciadas');
}

/** "¡Estás en el salón! Vas 1 olla." / "… Vas 3 ollas." */
export function hallCheer(times: number): string {
  return `¡Estás en el salón! Vas ${counted(times, 'olla')}.`;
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

/** Subline under the remaining count. */
export function intentosSubline(left: number, wait?: { ms: number; kind: CountdownKind }): string {
  if (left > 0) {
    if (left === 1) return 'el último en la olla';
    if (left >= MAX_HELD_ATTEMPTS) return 'olla llena';
    return 'en la olla';
  }
  if (wait?.kind === 'full') return 'la olla está llena';
  if (wait?.kind === 'tomorrow') return 'vuelve mañana';
  if (wait) return `vuelve en ${compactWaitCopy(wait.ms)}`;
  return 'la olla descansa';
}

export const PLAY_FREE_WHILE_WAITING = 'Jugar libre mientras esperas';

/** Board overlay (and tests) for a finished daily attempt. */
export function dailyFinishLines(eatenNow: number, bestToday: number, complete: boolean, pot = POT_SIZE) {
  if (complete) return { headline: `¡Te comiste los ${pot} juanes!`, detail: null as string | null, best: null as string | null };
  const missing = Math.max(0, pot - eatenNow);
  const missingText =
    missing === 1 ? 'Te faltó 1 juane para vaciar la olla' : `Te faltaron ${missing} juanes para vaciar la olla`;
  return {
    headline: `Se llenó la mesa. Comiste ${eatenNow} juanes.`,
    detail: `${missingText}.`,
    best: `Tu mejor hoy: ${bestToday}.`,
  };
}

/** "Intentar de nuevo (te quedan 2)" — `left` already includes the next board. */
export function retryAttemptsCopy(left: number): string {
  if (left <= 0) return 'Intentar de nuevo';
  return `Intentar de nuevo (te ${pluralize(left, 'queda', 'quedan')} ${left})`;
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
