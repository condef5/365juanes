import { expect, test } from 'bun:test';
import {
  ATTEMPTS_PER_WINDOW,
  attemptRejection,
  attemptsAllowedSoFar,
  attemptWindow,
  firstAttemptOf,
  isAttemptSubmittable,
  LATE_SUBMIT_GRACE_MS,
  limaDayStartUtc,
  msUntilNextWindow,
  nextSubmittableAttempt,
  resolvePlayBase,
  windowAttemptRange,
  windowEndUtc,
  windowIndex,
} from './windows';

/** 26 nov 2026 in Lima (UTC-5). */
const at = (hour: number, minute = 0, second = 0) => Date.UTC(2026, 10, 26, hour + 5, minute, second);

test('splits the Lima day into three 8-hour windows', () => {
  expect(windowIndex(at(0))).toBe(0);
  expect(windowIndex(at(7, 59, 59))).toBe(0);
  expect(windowIndex(at(8))).toBe(1);
  expect(windowIndex(at(15, 59, 59))).toBe(1);
  expect(windowIndex(at(16))).toBe(2);
  expect(windowIndex(at(23, 59, 59))).toBe(2);
});

test('maps attempt numbers to their window', () => {
  expect(attemptWindow(1)).toBe(0);
  expect(attemptWindow(2)).toBe(0);
  expect(attemptWindow(3)).toBe(1);
  expect(attemptWindow(4)).toBe(1);
  expect(attemptWindow(5)).toBe(2);
  expect(attemptWindow(6)).toBe(2);
  expect(windowAttemptRange(1)).toEqual({ start: 3, end: 4 });
  expect(firstAttemptOf(2)).toBe(5);
});

test('counts how many attempt numbers are already open and time to the next window', () => {
  expect(attemptsAllowedSoFar(at(7))).toBe(2);
  expect(attemptsAllowedSoFar(at(10))).toBe(4);
  expect(attemptsAllowedSoFar(at(20))).toBe(6);
  expect(msUntilNextWindow(at(7, 0, 0))).toBe(3_600_000);
  expect(msUntilNextWindow(at(16, 0, 0))).toBe(8 * 3_600_000);
  expect(limaDayStartUtc(at(10)) + 8 * 3_600_000).toBe(windowEndUtc(0, at(10)));
});

test('does not let unused earlier attempts carry over, but accepts a late finish within the grace period', () => {
  // Afternoon, never played: skip 1-2, start at 3.
  expect(isAttemptSubmittable(1, 0, at(10))).toBe(false);
  expect(isAttemptSubmittable(2, 0, at(10))).toBe(false);
  expect(isAttemptSubmittable(3, 0, at(10))).toBe(true);
  expect(isAttemptSubmittable(4, 0, at(10))).toBe(false);
  expect(isAttemptSubmittable(4, 3, at(10))).toBe(true);
  expect(isAttemptSubmittable(5, 0, at(10))).toBe(false);

  // First attempt of the day finished just after 08:00.
  expect(isAttemptSubmittable(1, 0, at(8, 10))).toBe(true);
  expect(isAttemptSubmittable(2, 1, at(8, 10))).toBe(true);
  // Same leftover at 10:00 is carry-over and is rejected.
  expect(isAttemptSubmittable(1, 0, at(10))).toBe(false);
  expect(isAttemptSubmittable(2, 1, at(10))).toBe(false);
  expect(isAttemptSubmittable(3, 1, at(10))).toBe(true);

  // Crossing 16:00 on a first play of the midday window.
  expect(isAttemptSubmittable(3, 0, at(16, 10))).toBe(true);
  expect(isAttemptSubmittable(3, 0, at(17, 10))).toBe(false);
  expect(isAttemptSubmittable(5, 0, at(16, 10))).toBe(true);

  // Grace is one hour, not more.
  expect(at(9) - windowEndUtc(0, at(8)) === LATE_SUBMIT_GRACE_MS).toBe(true);
  expect(isAttemptSubmittable(1, 0, at(8, 59))).toBe(true);
  expect(isAttemptSubmittable(1, 0, at(9, 0, 1))).toBe(false);
});

test('rejects a future window, skipping ahead, and filling a skipped gap', () => {
  expect(isAttemptSubmittable(5, 0, at(10))).toBe(false);
  expect(attemptRejection(5, 0, at(10))?.error).toBe('window not open');
  expect(attemptRejection(4, 0, at(10))?.error).toBe('attempt out of order');
  expect(attemptRejection(1, 0, at(10))?.error).toBe('window closed');
  expect(isAttemptSubmittable(3, 3, at(10))).toBe(false);
  expect(nextSubmittableAttempt(0, at(10))).toBe(3);
  expect(nextSubmittableAttempt(3, at(10))).toBe(4);
  expect(nextSubmittableAttempt(4, at(10))).toBeNull();
  expect(nextSubmittableAttempt(4, at(16))).toBe(5);
  expect(attemptRejection(2, 6, at(20))?.error).toBe('window closed');
});

test('resolvePlayBase skips closed windows only when there is no local play yet', () => {
  expect(resolvePlayBase({ serverLast: 0, localLength: 0, storedBase: null, now: at(10) })).toBe(2);
  expect(resolvePlayBase({ serverLast: 0, localLength: 2, storedBase: 0, now: at(10) })).toBe(0);
  expect(resolvePlayBase({ serverLast: 3, localLength: 0, storedBase: null, now: at(10) })).toBe(3);
  expect(resolvePlayBase({ serverLast: 3, localLength: 1, storedBase: 2, now: at(10) })).toBe(2);
  expect(resolvePlayBase({ serverLast: 0, localLength: 0, storedBase: null, now: at(7) })).toBe(0);
  expect(ATTEMPTS_PER_WINDOW).toBe(2);
});
