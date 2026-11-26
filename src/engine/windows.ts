import { DAY_MS, LIMA_OFFSET_MS } from './day';

export const WINDOWS_PER_DAY = 3;
export const ATTEMPTS_PER_WINDOW = 2;
export const WINDOW_MS = 8 * 3_600_000;
/** Late finish of an attempt started in the previous window, not leftover unused tries. */
export const LATE_SUBMIT_GRACE_MS = 60 * 60 * 1000;

export function limaMsIntoDay(now: number): number {
  const local = now + LIMA_OFFSET_MS;
  return ((local % DAY_MS) + DAY_MS) % DAY_MS;
}

export function limaDayStartUtc(now: number): number {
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

export function attemptWindow(attempt: number): 0 | 1 | 2 {
  return Math.min(2, Math.max(0, Math.floor((attempt - 1) / ATTEMPTS_PER_WINDOW))) as 0 | 1 | 2;
}

export function firstAttemptOf(index: number): number {
  return index * ATTEMPTS_PER_WINDOW + 1;
}

export function windowAttemptRange(index: number): { start: number; end: number } {
  const start = firstAttemptOf(index);
  return { start, end: start + ATTEMPTS_PER_WINDOW - 1 };
}

/** Highest attempt number whose window has already started (2, 4 or 6). */
export function attemptsAllowedSoFar(now = Date.now()): number {
  return (windowIndex(now) + 1) * ATTEMPTS_PER_WINDOW;
}

export function usedAttemptsInWindow(usedCount: number, index: number): number {
  if (usedCount <= 0) return 0;
  const { start, end } = windowAttemptRange(index);
  return Math.max(0, Math.min(usedCount, end) - start + 1);
}

/**
 * Offset before the first local play: earlier windows that have closed, and
 * attempts already stored on the server. When local plays already exist they
 * keep the base they were started with, so morning plays are not renumbered
 * in the afternoon.
 */
export function resolvePlayBase(opts: {
  serverLast: number;
  localLength: number;
  storedBase: number | null;
  now?: number;
}): number {
  const skip = firstAttemptOf(windowIndex(opts.now ?? Date.now())) - 1;
  if (opts.localLength === 0) return Math.max(opts.serverLast, skip);
  const stored = opts.storedBase ?? 0;
  return Math.max(stored, opts.serverLast - opts.localLength);
}

function wouldAllowAt(attempt: number, last: number, now: number, perDay: number): boolean {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > perDay) return false;
  const current = windowIndex(now);
  const w = attemptWindow(attempt);
  if (w > current) return false;
  const firstCurrent = firstAttemptOf(current);
  if (attempt === last + 1 && w === current) return true;
  if (attempt === firstCurrent && last < firstCurrent - 1) return true;
  return false;
}

export function isAttemptSubmittable(
  attempt: number,
  last: number,
  now = Date.now(),
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): boolean {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > perDay) return false;
  if (wouldAllowAt(attempt, last, now, perDay)) return true;
  const current = windowIndex(now);
  if (current === 0) return false;
  const prevEnd = windowEndUtc(current - 1, now);
  return now < prevEnd + LATE_SUBMIT_GRACE_MS && wouldAllowAt(attempt, last, prevEnd - 1, perDay);
}

export function nextSubmittableAttempt(
  last: number,
  now = Date.now(),
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): number | null {
  for (let attempt = last + 1; attempt <= perDay; attempt++) {
    if (isAttemptSubmittable(attempt, last, now, perDay)) return attempt;
  }
  return null;
}

export type AttemptReject = { error: 'window not open' | 'window closed' | 'attempt out of order'; next: number | null };

export function attemptRejection(
  attempt: number,
  last: number,
  now = Date.now(),
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): AttemptReject | null {
  if (isAttemptSubmittable(attempt, last, now, perDay)) return null;
  const next = nextSubmittableAttempt(last, now, perDay);
  if (attemptWindow(attempt) > windowIndex(now)) return { error: 'window not open', next };
  if (attempt > last + 1) return { error: 'attempt out of order', next };
  return { error: 'window closed', next };
}
