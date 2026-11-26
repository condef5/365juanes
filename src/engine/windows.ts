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

/**
 * Real server timestamps, plus only local finishes that are not already on the server.
 * Never invents times for skipped attempt numbers: doing so inflates the used count
 * and can show "intento 6 / 0 disponibles" for a player who only finished 3 today.
 */
export function mergeUsedAt(opts: {
  serverUsedAt: readonly number[];
  localTimes: readonly number[];
  reserved?: number;
  usedNumbers?: readonly number[];
}): number[] {
  const reserved = opts.reserved ?? 0;
  const usedNumbers = opts.usedNumbers ?? [];
  let alreadySynced = 0;
  if (usedNumbers.length > 0) {
    for (let i = 0; i < opts.localTimes.length; i++) {
      if (usedNumbers.includes(reserved + i + 1)) alreadySynced += 1;
      else break;
    }
    // Stale playBase from the 3/day era (offset equals the dense 1..n rows that are also local).
    if (
      alreadySynced === 0 &&
      isDensePrefix(usedNumbers) &&
      opts.localTimes.length === opts.serverUsedAt.length &&
      reserved >= opts.serverUsedAt.length
    ) {
      alreadySynced = opts.localTimes.length;
    }
  } else {
    alreadySynced = Math.max(0, opts.serverUsedAt.length - reserved);
  }
  alreadySynced = Math.min(alreadySynced, opts.localTimes.length, opts.serverUsedAt.length);
  return [...opts.serverUsedAt, ...opts.localTimes.slice(alreadySynced)];
}

function isDensePrefix(usedNumbers: readonly number[]): boolean {
  return usedNumbers.every((n, i) => n === i + 1);
}

/**
 * Offset before the first local play: server attempts that are not this device's plays.
 * A stale playBase from the old 3/day or skipped-window numbering is ignored when
 * the local plays clearly are the dense 1..n rows already on the server.
 */
export function resolvePlayBase(opts: {
  serverLast: number;
  localLength: number;
  storedBase: number | null;
  serverCount?: number;
  usedNumbers?: readonly number[];
}): number {
  const count = opts.serverCount ?? (opts.usedNumbers?.length ?? opts.serverLast);
  const usedNumbers = opts.usedNumbers ?? (opts.serverLast > 0 ? Array.from({ length: count }, (_, i) => i + 1) : []);
  if (opts.localLength === 0) return count;
  const stored = opts.storedBase ?? 0;
  const assumedOnServer = opts.localLength > 0 && Array.from({ length: opts.localLength }, (_, i) => stored + i + 1).every((n) => usedNumbers.includes(n));
  if (assumedOnServer) return stored;
  if (isDensePrefix(usedNumbers) && opts.localLength >= count) return 0;
  return Math.max(stored, count - opts.localLength, 0);
}

/** Lowest missing number in 1..perDay, or null if the day is full. */
export function firstMissingAttempt(
  usedNumbers: readonly number[],
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): number | null {
  for (let n = 1; n <= perDay; n++) {
    if (!usedNumbers.includes(n)) return n;
  }
  return null;
}

export function isAttemptSubmittable(
  attempt: number,
  usedNumbers: readonly number[] = [],
  usedAt: readonly number[] = [],
  now = Date.now(),
  dayStart = limaDayStartUtc(now),
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): boolean {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > perDay) return false;
  if (attempt !== firstMissingAttempt(usedNumbers, perDay)) return false;
  return availableBalance(usedAt, now, dayStart) > 0;
}

export function nextSubmittableAttempt(
  usedNumbers: readonly number[] = [],
  usedAt: readonly number[] = [],
  now = Date.now(),
  dayStart = limaDayStartUtc(now),
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): number | null {
  const next = firstMissingAttempt(usedNumbers, perDay);
  if (next === null) return null;
  return isAttemptSubmittable(next, usedNumbers, usedAt, now, dayStart, perDay) ? next : null;
}

export type AttemptReject = { error: 'no attempt available yet' | 'attempt out of order'; next: number | null };

export function attemptRejection(
  attempt: number,
  usedNumbers: readonly number[] = [],
  usedAt: readonly number[] = [],
  now = Date.now(),
  dayStart = limaDayStartUtc(now),
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): AttemptReject | null {
  if (isAttemptSubmittable(attempt, usedNumbers, usedAt, now, dayStart, perDay)) return null;
  const hole = firstMissingAttempt(usedNumbers, perDay);
  const next = nextSubmittableAttempt(usedNumbers, usedAt, now, dayStart, perDay);
  if (attempt !== hole) return { error: 'attempt out of order', next };
  return { error: 'no attempt available yet', next };
}

/** Number to send for local finished play `index` (0-based). Resends use the stored number when it already exists. */
export function submissionAttemptNumber(
  index: number,
  reserved: number,
  usedNumbers: readonly number[],
  perDay = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW,
): number | null {
  const assumed = reserved + index + 1;
  if (usedNumbers.includes(assumed)) return assumed;
  return firstMissingAttempt(usedNumbers, perDay);
}
