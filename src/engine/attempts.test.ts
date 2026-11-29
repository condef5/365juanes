import { expect, test } from 'bun:test';
import { ATTEMPTS_PER_DAY, isValidPlay, summarize } from './attempts';
import { type Action, BOARD_SIZE, type Figure, type Piece, POT_SIZE, type Puzzle } from './game';

const piece = (a: Figure, b: Figure): Piece => ({ figures: [a, b], orientation: 'horizontal' });
const h = (cell: number): Action => ({ type: 'place', cell, orientation: 'horizontal' });
const atCell = (row: number, col: number) => row * BOARD_SIZE + col;
const lima = (hour: number, minute = 0) => Date.UTC(2026, 10, 26, hour + 5, minute);

const puzzle: Puzzle = { day: 1, pieces: [piece(0, 0), piece(0, 1)] };
const clearsThree: Action[] = [h(atCell(0, 0)), h(atCell(0, 2))];
const clearsNothing: Action[] = [h(atCell(0, 0)), h(atCell(2, 0))];

test('starts on attempt 1 with nothing finished', () => {
  const day = summarize(puzzle, [], { now: lima(7), usedAt: [] });
  expect(day).toMatchObject({
    attempt: 1,
    best: null,
    dayOver: false,
    canRetry: false,
    attemptsLeft: 2,
    attemptsOver: false,
  });
});

test('allows a retry until the held attempts are used', () => {
  const firstAt = lima(7, 10);
  const first = summarize(puzzle, [clearsNothing], { now: lima(7, 11), usedAt: [firstAt] });
  expect(first).toMatchObject({ attempt: 1, canRetry: true, attemptsOver: false, attemptsLeft: 1 });

  const both = summarize(puzzle, [clearsNothing, clearsThree], {
    now: lima(7, 21),
    usedAt: [firstAt, lima(7, 20)],
  });
  expect(both.best?.remaining).toBe(POT_SIZE - 3);
  expect(both).toMatchObject({ attempt: 2, canRetry: false, attemptsOver: true, dayOver: false, attemptsLeft: 0 });
});

test('ends the day after the last window is used, but not after an earlier window', () => {
  const usedSix = [lima(1), lima(1, 10), lima(10), lima(10, 10), lima(20), lima(20, 10)];
  const evening = summarize(puzzle, [clearsNothing, clearsThree], {
    reserved: 4,
    now: lima(20, 11),
    usedAt: usedSix,
  });
  expect(evening).toMatchObject({
    attempt: 6,
    canRetry: false,
    attemptsOver: true,
    dayOver: true,
  });
  expect(evening.best?.remaining).toBe(POT_SIZE - 3);

  const afternoonUsed = [lima(1), lima(1, 10), lima(10), lima(10, 10)];
  const afternoon = summarize(puzzle, [clearsNothing, clearsThree], {
    reserved: 2,
    now: lima(10, 11),
    usedAt: afternoonUsed,
  });
  expect(afternoon).toMatchObject({ attempt: 4, attemptsOver: true, dayOver: false, lastWindow: false });
});

test('does not allow a retry while the current attempt is still going', () => {
  expect(summarize(puzzle, [[h(atCell(0, 0))]], { now: lima(7), usedAt: [] }).canRetry).toBe(false);
});

test('rejects stored play with too many attempts or an unfinished earlier attempt', () => {
  expect(isValidPlay(puzzle, [clearsNothing, [h(atCell(0, 0))]])).toBe(true);
  expect(isValidPlay(puzzle, [[h(atCell(0, 0))], clearsNothing])).toBe(false);
  expect(isValidPlay(puzzle, Array.from({ length: ATTEMPTS_PER_DAY + 1 }, () => clearsNothing))).toBe(false);
  expect(isValidPlay(puzzle, [clearsNothing, clearsNothing, clearsNothing, clearsNothing])).toBe(true);
});

test('counts attempts already used on another device against the held balance', () => {
  const empty = summarize(puzzle, [], { reserved: 1, now: lima(7, 10), usedAt: [lima(7)] });
  expect(empty).toMatchObject({ dayOver: false, canRetry: false, attempt: 2, reservedOver: false, attemptsLeft: 1 });

  const usedUp = summarize(puzzle, [], { reserved: 2, now: lima(7, 10), usedAt: [lima(7), lima(7, 5)] });
  expect(usedUp).toMatchObject({ dayOver: false, canRetry: false, reservedOver: true, attemptsOver: true });

  const eveningUsed = summarize(puzzle, [], {
    reserved: 4,
    now: lima(20),
    usedAt: [lima(16, 1), lima(16, 2), lima(16, 3), lima(16, 4)],
  });
  expect(eveningUsed).toMatchObject({ dayOver: true, reservedOver: true, attemptsOver: true, attemptsLeft: 0 });

  const emptied = summarize(puzzle, [], { reserved: 1, alreadyComplete: true, now: lima(7), usedAt: [lima(7)] });
  expect(emptied).toMatchObject({ dayOver: true, reservedOver: true });
});

test('a later window starts at the next sequential attempt and carries unused tries', () => {
  const afternoon = summarize(puzzle, [], { reserved: 0, now: lima(10), usedAt: [] });
  expect(afternoon).toMatchObject({
    attempt: 1,
    attemptsLeft: 4,
    attemptsOver: false,
    reservedOver: false,
    dayOver: false,
    countdownKind: 'full',
  });

  const afterTwoMorning = summarize(puzzle, [], {
    reserved: 2,
    now: lima(10),
    usedAt: [lima(1), lima(1, 10)],
  });
  expect(afterTwoMorning).toMatchObject({
    attempt: 3,
    attemptsLeft: 2,
    reservedOver: false,
    countdownKind: 'next',
  });
});

test('when no attempts are left, the HUD number is the last play, not a next attempt', () => {
  // Stale playBase 3 with the same 3 local finishes: usedAt is the truth, so this is attempt 3, not 6.
  const threeToday = [lima(16, 1), lima(16, 10), lima(16, 20)];
  const stale = summarize(puzzle, [clearsNothing, clearsNothing, clearsNothing], {
    reserved: 3,
    now: lima(16, 21),
    usedAt: threeToday,
  });
  expect(stale).toMatchObject({ attempt: 3, usedCount: 3, attemptsLeft: 1, attemptsOver: false, canRetry: true });

  const fourEvening = [lima(16, 1), lima(16, 5), lima(16, 10), lima(16, 15)];
  const spent = summarize(puzzle, [clearsNothing, clearsNothing], {
    reserved: 2,
    now: lima(16, 16),
    usedAt: fourEvening,
  });
  expect(spent).toMatchObject({ attempt: 4, usedCount: 4, attemptsLeft: 0, attemptsOver: true, canRetry: false, dayOver: true });

  const none = summarize(puzzle, [], {
    reserved: 0,
    now: lima(16),
    usedAt: [],
    alreadyComplete: true,
  });
  expect(none).toMatchObject({ attempt: 0, usedCount: 0, reservedOver: true, dayOver: true });
});

test('passing a later now into summarize restores retries after a window opens', () => {
  const usedAt = [lima(7, 10), lima(7, 20)];
  const play = [clearsNothing, clearsThree];
  const morning = summarize(puzzle, play, { now: lima(7, 21), usedAt });
  expect(morning).toMatchObject({ canRetry: false, attemptsOver: true, attemptsLeft: 0, dayOver: false });
  const afternoon = summarize(puzzle, play, { now: lima(10, 0), usedAt });
  expect(afternoon).toMatchObject({ canRetry: true, attemptsOver: false, attemptsLeft: 2, dayOver: false });
});
