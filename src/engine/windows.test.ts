import { expect, test } from 'bun:test';
import { dayNumber, dayStartUtc } from './day';
import {
  ATTEMPTS_PER_WINDOW,
  MAX_HELD_ATTEMPTS,
  attemptRejection,
  availableBalance,
  countdownKind,
  isAttemptSubmittable,
  limaDayStartUtc,
  msUntilNextWindow,
  nextSubmittableAttempt,
  nextWindowGrant,
  estimateUsedAt,
  mergeUsedAt,
  resolvePlayBase,
  windowEndUtc,
  windowIndex,
} from './windows';

/** 26 nov 2026 in Lima (UTC-5). */
const at = (hour: number, minute = 0, second = 0) => Date.UTC(2026, 10, 26, hour + 5, minute, second);
const dayStart = limaDayStartUtc(at(10));
const usedNums = (last: number) => Array.from({ length: last }, (_, i) => i + 1);

test('splits the Lima day into three 8-hour windows', () => {
  expect(windowIndex(at(0))).toBe(0);
  expect(windowIndex(at(7, 59, 59))).toBe(0);
  expect(windowIndex(at(8))).toBe(1);
  expect(windowIndex(at(15, 59, 59))).toBe(1);
  expect(windowIndex(at(16))).toBe(2);
  expect(windowIndex(at(23, 59, 59))).toBe(2);
});

test('dayStartUtc matches midnight Lima of that challenge day', () => {
  expect(dayStartUtc(dayNumber(at(10)))).toBe(dayStart);
  expect(dayNumber(dayStart)).toBe(dayNumber(at(10)));
  expect(dayNumber(dayStart - 1)).toBe(dayNumber(at(10)) - 1);
  expect(limaDayStartUtc(at(10)) + 8 * 3_600_000).toBe(windowEndUtc(0, at(10)));
  expect(msUntilNextWindow(at(7, 0, 0))).toBe(3_600_000);
});

test('grants 2 at each opening, caps the held balance at 4, and uses created_at to subtract', () => {
  expect(availableBalance([], at(7))).toBe(2);
  expect(availableBalance([], at(10))).toBe(4);
  expect(availableBalance([], at(20))).toBe(4);
  expect(MAX_HELD_ATTEMPTS).toBe(4);
  expect(ATTEMPTS_PER_WINDOW).toBe(2);

  // Never played until evening: cap keeps the day total at 4.
  expect(availableBalance([], at(16))).toBe(4);

  // Two uses in w1, then w2 grant: min(4, 2+2)=4, day total 6.
  const twoInW1 = [at(10, 0, 1), at(10, 5, 0)];
  expect(availableBalance(twoInW1, at(10, 6))).toBe(2);
  expect(availableBalance(twoInW1, at(16))).toBe(4);

  // Used both morning tries: afternoon starts at 2, not 4.
  const morning = [at(1, 0, 0), at(1, 10, 0)];
  expect(availableBalance(morning, at(7))).toBe(0);
  expect(availableBalance(morning, at(10))).toBe(2);
  expect(availableBalance(morning, at(16))).toBe(4);

  // One morning use, then wait until evening: cap yields 5 total (1 used + 4 held).
  const oneMorning = [at(2, 0, 0)];
  expect(availableBalance(oneMorning, at(7))).toBe(1);
  expect(availableBalance(oneMorning, at(10))).toBe(3);
  expect(availableBalance(oneMorning, at(16))).toBe(4);

  // Spent 2 in w1 after carrying 2, then can still receive 2 at 16:00? After 2 in w1, bal=2; w2 min(4,2+2)=4.
  const carriedThenSpent = [at(10, 0, 1), at(11, 0, 0)];
  expect(availableBalance(carriedThenSpent, at(15))).toBe(2);
  expect(availableBalance(carriedThenSpent, at(16))).toBe(4);
});

test('counts a late finish after a cutoff against the window it was submitted in', () => {
  // Started in the morning, submitted at 08:10: w0 grant 2 with no use, then w1 grant caps at 4 and subtracts 1.
  expect(availableBalance([at(8, 10)], at(8, 10, 1))).toBe(3);
  // Two late submits after 08:00, having used none before: still 2 left in the afternoon.
  expect(availableBalance([at(8, 5), at(8, 20)], at(10))).toBe(2);
});

test('attempts are numbered sequentially; leftover tries carry and the 1h grace is gone', () => {
  // Afternoon, never played: start at 1, not 3.
  expect(isAttemptSubmittable(1, [], [], at(10))).toBe(true);
  expect(isAttemptSubmittable(2, [], [], at(10))).toBe(false);
  expect(isAttemptSubmittable(3, [], [], at(10))).toBe(false);
  expect(isAttemptSubmittable(2, usedNums(1), [at(10)], at(10, 1))).toBe(true);

  // Evening, never played: still start at 1, but only 4 are available.
  expect(isAttemptSubmittable(1, [], [], at(16, 10))).toBe(true);
  expect(nextSubmittableAttempt([], [], at(16))).toBe(1);
  expect(isAttemptSubmittable(5, usedNums(4), [at(16, 1), at(16, 2), at(16, 3), at(16, 4)], at(16, 5))).toBe(false);
  expect(attemptRejection(5, usedNums(4), [at(16, 1), at(16, 2), at(16, 3), at(16, 4)], at(16, 5))?.error).toBe(
    'no attempt available yet',
  );

  // Used 2 in the afternoon, evening opens 4 more: attempts 3–6 are allowed in order.
  const twoInW1 = [at(10, 0, 1), at(11, 0, 0)];
  expect(isAttemptSubmittable(3, usedNums(2), twoInW1, at(16, 1))).toBe(true);
  expect(nextSubmittableAttempt(usedNums(2), twoInW1, at(16))).toBe(3);

  // A leftover morning try is submittable after 08:00 (carry, no grace window).
  expect(isAttemptSubmittable(2, usedNums(1), [at(7, 50)], at(10))).toBe(true);
  expect(isAttemptSubmittable(2, usedNums(1), [at(7, 50)], at(9, 0, 1))).toBe(true);
});

test('rejects a skip ahead and has no window-closed error', () => {
  expect(attemptRejection(5, [], [], at(10))?.error).toBe('attempt out of order');
  expect(attemptRejection(4, [], [], at(10))?.error).toBe('attempt out of order');
  expect(attemptRejection(1, [], [], at(10))).toBeNull();
  expect(attemptRejection(2, [], [], at(10))?.next).toBe(1);
  expect(nextSubmittableAttempt([], [], at(10))).toBe(1);
  expect(nextSubmittableAttempt(usedNums(2), [at(10), at(10, 1)], at(10, 2))).toBe(3);
  expect(nextSubmittableAttempt(usedNums(4), [at(10), at(10, 1), at(10, 2), at(10, 3)], at(10, 4))).toBeNull();
  expect(nextSubmittableAttempt(usedNums(4), [at(10), at(10, 1), at(10, 2), at(10, 3)], at(16))).toBe(5);
  expect(attemptRejection(5, usedNums(4), [at(16, 1), at(16, 2), at(16, 3), at(16, 4)], at(20))?.error).toBe(
    'no attempt available yet',
  );
});

test('after a skipped-window 5–6 numbering, the next hole is 1 if balance remains', () => {
  const eveningTwo = [at(16, 1), at(16, 2)];
  expect(nextSubmittableAttempt([5, 6], eveningTwo, at(16, 3))).toBe(1);
  expect(isAttemptSubmittable(1, [5, 6], eveningTwo, at(16, 3))).toBe(true);
  expect(isAttemptSubmittable(7, [5, 6], eveningTwo, at(16, 3))).toBe(false);
  expect(attemptRejection(7, [5, 6], eveningTwo, at(16, 3))?.error).toBe('attempt out of order');
  expect(attemptRejection(7, [5, 6], eveningTwo, at(16, 3))?.next).toBe(1);
});

test('old 3-per-day rows 1–3 continue at 4 when there is remaining balance', () => {
  const times = [at(1), at(10), at(15, 59)];
  expect(nextSubmittableAttempt(usedNums(3), times, at(16, 10))).toBe(4);
  expect(isAttemptSubmittable(4, usedNums(3), times, at(16, 10))).toBe(true);
});

test('countdownKind does not promise more attempts when the cap already holds 4', () => {
  expect(countdownKind(2, at(7))).toBe('next');
  expect(countdownKind(4, at(10))).toBe('full');
  expect(nextWindowGrant(4, at(10))).toBe(0);
  expect(nextWindowGrant(3, at(10))).toBe(1);
  expect(nextWindowGrant(0, at(10))).toBe(2);
  expect(countdownKind(4, at(20))).toBe('tomorrow');
  expect(nextWindowGrant(0, at(20))).toBe(0);
});

test('resolvePlayBase no longer skips closed windows and ignores a stale dense playBase', () => {
  expect(resolvePlayBase({ serverLast: 0, localLength: 0, storedBase: null })).toBe(0);
  expect(resolvePlayBase({ serverLast: 0, localLength: 2, storedBase: 0 })).toBe(0);
  expect(resolvePlayBase({ serverLast: 3, localLength: 0, storedBase: null, serverCount: 3, usedNumbers: [1, 2, 3] })).toBe(3);
  expect(resolvePlayBase({ serverLast: 3, localLength: 1, storedBase: 2, serverCount: 3, usedNumbers: [1, 2, 3] })).toBe(2);
  expect(resolvePlayBase({ serverLast: 0, localLength: 0, storedBase: 4 })).toBe(0);
  // Same 3 local plays as the dense server rows, but playBase was saved as 3: do not double-count.
  expect(
    resolvePlayBase({ serverLast: 3, localLength: 3, storedBase: 3, serverCount: 3, usedNumbers: [1, 2, 3] }),
  ).toBe(0);
  // Evening plays saved as 5–6 under the old skip keep their offset.
  expect(
    resolvePlayBase({ serverLast: 6, localLength: 2, storedBase: 4, serverCount: 2, usedNumbers: [5, 6] }),
  ).toBe(4);
});

test('mergeUsedAt does not invent times or double-count local finishes already on the server', () => {
  expect(estimateUsedAt(0, at(10))).toEqual([]);
  expect(estimateUsedAt(3, at(10))).toEqual([dayStart + 1, dayStart + 2, dayStart + 8 * 3_600_000 + 1]);
  // Other device used 2; this device has one new local finish.
  expect(
    mergeUsedAt({
      serverUsedAt: [at(1), at(2)],
      localTimes: [at(10)],
      reserved: 2,
      usedNumbers: [1, 2],
    }),
  ).toEqual([at(1), at(2), at(10)]);
  // Stale playBase 3 with the same 3 local finishes: still 3 times, not 6.
  expect(
    mergeUsedAt({
      serverUsedAt: [at(1), at(10), at(15)],
      localTimes: [at(1), at(10), at(15)],
      reserved: 3,
      usedNumbers: [1, 2, 3],
    }),
  ).toEqual([at(1), at(10), at(15)]);
  // Skipped 5–6 on the server, two local finishes of those same attempts: do not pad 1–4.
  expect(
    mergeUsedAt({
      serverUsedAt: [at(16, 1), at(16, 2)],
      localTimes: [at(16, 1), at(16, 2)],
      reserved: 4,
      usedNumbers: [5, 6],
    }),
  ).toEqual([at(16, 1), at(16, 2)]);
});
