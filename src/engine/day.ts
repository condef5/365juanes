const DAY_MS = 86_400_000;
const LIMA_OFFSET_MS = -5 * 3_600_000;
const LAUNCH_DAY = Math.floor((Date.UTC(2026, 10, 25) - LIMA_OFFSET_MS) / DAY_MS);

export function dayNumber(now = Date.now()): number {
  return Math.floor((now + LIMA_OFFSET_MS) / DAY_MS) - LAUNCH_DAY + 1;
}

export function msUntilNextDay(now = Date.now()): number {
  const local = now + LIMA_OFFSET_MS;
  return DAY_MS - (local % DAY_MS);
}
