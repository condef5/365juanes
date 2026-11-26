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
