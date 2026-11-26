import type { CountdownKind } from '../engine/windows';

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
  return times === 1 ? '1 olla vaciada' : `${times} ollas vaciadas`;
}

/** "¡Estás en el salón! Vas 1 olla." / "… Vas 3 ollas." */
export function hallCheer(times: number): string {
  return times === 1 ? '¡Estás en el salón! Vas 1 olla.' : `¡Estás en el salón! Vas ${times} ollas.`;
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

/** "1 disponible" / "3 disponibles" */
export function disponiblesLabel(n: number): string {
  return n === 1 ? '1 disponible' : `${n} disponibles`;
}
