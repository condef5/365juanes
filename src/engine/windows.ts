import { DAY_MS, LIMA_OFFSET_MS } from './day';

export const WINDOWS_PER_DAY = 3;
export const ATTEMPTS_PER_WINDOW = 2;
export const MAX_HELD_ATTEMPTS = 4;
export const WINDOW_MS = 8 * 3_600_000;

export function limaMsIntoDay(now: number): number {
  const local = now + LIMA_OFFSET_MS;
  return ((local % DAY_MS) + DAY_MS) % DAY_MS;
}

export function limaDayStartUtc(now = Date.now()): number {
  return now - limaMsIntoDay(now);
}

export function windowIndex(now = Date.now()): 0 | 1 | 2 {
  return Math.min(2, Math.floor(limaMsIntoDay(now) / WINDOW_MS)) as 0 | 1 | 2;
}

export function windowStartUtc(index: number, now = Date.now()): number {
  return limaDayStartUtc(now) + index * WINDOW_MS;
}

export function windowEndUtc(index: number, now = Date.now()): number {
  return limaDayStartUtc(now) + (index + 1) * WINDOW_MS;
}

export function msUntilNextWindow(now = Date.now()): number {
  return windowEndUtc(windowIndex(now), now) - now;
}

/**
 * Unused attempts carry into the next window, but a player can hold at most
 * MAX_HELD_ATTEMPTS at a time. Each window opening grants ATTEMPTS_PER_WINDOW,
 * then the cap is applied, then uses in that window (by created_at) are subtracted.
 *
 * Example: play 0 in w0 and w1 → balance 4 at w1; at w2 the grant is capped
 * (min(4, 4+2)=4), so a player who waits until evening can use at most 4 today.
 * If they used 2 in w1, w2 starts at min(4, 2+2)=4 and the day total can be 6.
 */
export function availableBalance(
  usedAt: readonly number[],
  now = Date.now(),
  dayStart = limaDayStartUtc(now),
): number {
  const opened = now < dayStart ? -1 : Math.min(2, Math.floor((Math.min(now, dayStart + DAY_MS - 1) - dayStart) / WINDOW_MS));
  if (opened < 0) return 0;
  let balance = 0;
  for (let w = 0; w <= opened; w++) {
    balance = Math.min(MAX_HELD_ATTEMPTS, balance + ATTEMPTS_PER_WINDOW);
    const start = dayStart + w * WINDOW_MS;
    const end = w < opened ? dayStart + (w + 1) * WINDOW_MS : now;
    let used = 0;
    for (const at of usedAt) {
      if (at >= start && at < end) used += 1;
    }
    balance = Math.max(0, balance - used);
  }
  return balance;
}

/** How many attempts the next window today would add (0 on the last window, or at the cap). */
export function nextWindowGrant(balance: number, now = Date.now()): number {
  if (windowIndex(now) === WINDOWS_PER_DAY - 1) return 0;
  return Math.min(MAX_HELD_ATTEMPTS, balance + ATTEMPTS_PER_WINDOW) - balance;
}

export function willGrantMoreToday(balance: number, now = Date.now()): boolean {
  return nextWindowGrant(balance, now) > 0;
}

export type CountdownKind = 'next' | 'tomorrow' | 'full';

export function countdownKind(balance: number, now = Date.now()): CountdownKind {
  if (windowIndex(now) === WINDOWS_PER_DAY - 1) return 'tomorrow';
  return willGrantMoreToday(balance, now) ? 'next' : 'full';
}

/**
 * Fallback timestamps when the server has not sent created_at: place uses
 * as early as possible (2 per opened window) so later grants stay conservative
 * only when more uses than early windows can hold spill into the current one.
 */
export function estimateUsedAt(count: number, now = Date.now(), dayStart = limaDayStartUtc(now)): number[] {
  const times: number[] = [];
  if (count <= 0) return times;
  const opened = now < dayStart ? -1 : Math.min(2, Math.floor((Math.min(now, dayStart + DAY_MS - 1) - dayStart) / WINDOW_MS));
  for (let w = 0; w <= opened && times.length < count; w++) {
    const start = dayStart + w * WINDOW_MS;
    for (let i = 0; i < ATTEMPTS_PER_WINDOW && times.length < count; i++) {
      times.push(start + i + 1);
    }
  }
  while (times.length < count) times.push(now - (count - times.length));
  return times;
}

/** Server times for attempts 1..n, then local finish times starting at reserved. */
export function mergeUsedAt(opts: {
  serverUsedAt: readonly number[];
  localTimes: readonly number[];
  reserved: number;
  now?: number;
  dayStart?: number;
}): number[] {
  const now = opts.now ?? Date.now();
  const dayStart = opts.dayStart ?? limaDayStartUtc(now);
  const times = opts.serverUsedAt.slice();
  if (times.length < opts.reserved) {
    const guessed = estimateUsedAt(opts.reserved, now, dayStart);
    while (times.length < opts.reserved) times.push(guessed[times.length] ?? now - 1);
  }
  for (let i = 0; i < opts.localTimes.length; i++) {
    const index = opts.reserved + i;
    if (times[index] == null) times[index] = opts.localTimes[i]!;
  }
  return times;
}

/**
 * Offset before the first local play: attempts already stored on the server.
 * When local plays already exist they keep the base they were started with.
 */
export function resolvePlayBase(opts: {
  serverLast: number;
  localLength: number;
  storedBase: number | null;
}): number {
  if (opts.localLength === 0) return Math.max(0, opts.serverLast);
  const stored = opts.storedBase ?? 0;
  return Math.max(stored, opts.serverLast - opts.localLength);
}

export function isAttemptSubmittable(
  attempt: number,
  last: number,
  usedAt: readonly number[] = [],
  now = Date.now(),
  dayStart = limaDayStartUtc(now),
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): boolean {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > perDay) return false;
  if (attempt !== last + 1) return false;
  return availableBalance(usedAt, now, dayStart) > 0;
}

export function nextSubmittableAttempt(
  last: number,
  usedAt: readonly number[] = [],
  now = Date.now(),
  dayStart = limaDayStartUtc(now),
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): number | null {
  const next = last + 1;
  return isAttemptSubmittable(next, last, usedAt, now, dayStart, perDay) ? next : null;
}

export type AttemptReject = { error: 'no attempt available yet' | 'attempt out of order'; next: number | null };

export function attemptRejection(
  attempt: number,
  last: number,
  usedAt: readonly number[] = [],
  now = Date.now(),
  dayStart = limaDayStartUtc(now),
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): AttemptReject | null {
  if (isAttemptSubmittable(attempt, last, usedAt, now, dayStart, perDay)) return null;
  const next = nextSubmittableAttempt(last, usedAt, now, dayStart, perDay);
  if (attempt !== last + 1) return { error: 'attempt out of order', next };
  return { error: 'no attempt available yet', next };
}
