const DAY_MS = 86_400_000;
const LIMA_OFFSET_MS = -5 * 3_600_000;
const LAUNCH_DAY = Math.floor((Date.UTC(2026, 10, 25) - LIMA_OFFSET_MS) / DAY_MS);

export { DAY_MS, LIMA_OFFSET_MS };

export function dayNumber(now = Date.now()): number {
  return Math.floor((now + LIMA_OFFSET_MS) / DAY_MS) - LAUNCH_DAY + 1;
}

/** UTC timestamp of midnight in Lima for the given challenge day. */
export function dayStartUtc(day: number): number {
  return (LAUNCH_DAY + day - 1) * DAY_MS - LIMA_OFFSET_MS;
}

export function msUntilNextDay(now = Date.now()): number {
  const local = now + LIMA_OFFSET_MS;
  return DAY_MS - (local % DAY_MS);
}

/** Short Spanish date of a challenge, like "26 nov" for #2. */
export function dayLabel(day: number): string {
  const date = new Date((LAUNCH_DAY + day - 1) * DAY_MS);
  return date.toLocaleDateString('es-PE', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');
}
