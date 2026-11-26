import { expect, test } from 'bun:test';
import { ATTEMPTS_PER_DAY, ATTEMPTS_PER_WINDOW, isValidPlay, summarize } from './attempts';
import { type Action, BOARD_SIZE, type Figure, type Piece, POT_SIZE, type Puzzle } from './game';

const piece = (a: Figure, b: Figure): Piece => ({ figures: [a, b], orientation: 'horizontal' });
const h = (cell: number): Action => ({ type: 'place', cell, orientation: 'horizontal' });
const atCell = (row: number, col: number) => row * BOARD_SIZE + col;
const lima = (hour: number) => Date.UTC(2026, 10, 26, hour + 5);

const puzzle: Puzzle = { day: 1, pieces: [piece(0, 0), piece(0, 1)] };
const clearsThree: Action[] = [h(atCell(0, 0)), h(atCell(0, 2))];
const clearsNothing: Action[] = [h(atCell(0, 0)), h(atCell(2, 0))];

test('starts on attempt 1 with nothing finished', () => {
  const day = summarize(puzzle, [], { now: lima(7) });
  expect(day).toMatchObject({
    attempt: 1,
    best: null,
    dayOver: false,
    canRetry: false,
    windowAttempt: 1,
    windowLeft: 2,
    windowOver: false,
  });
});

test('allows a retry until the two attempts of the current window are used', () => {
  const morning = { now: lima(7) };
  const day = summarize(puzzle, [clearsNothing, clearsThree], morning);
  expect(day.best?.remaining).toBe(POT_SIZE - 3);
  expect(day).toMatchObject({ attempt: 2, canRetry: false, windowOver: true, dayOver: false, windowLeft: 0 });

  const first = summarize(puzzle, [clearsNothing], morning);
  expect(first).toMatchObject({ attempt: 1, canRetry: true, windowOver: false, windowLeft: 1, windowAttempt: 1 });
});

test('ends the day after the last window is used, but not after an earlier window', () => {
  const evening = summarize(puzzle, [clearsNothing, clearsThree], { reserved: 4, now: lima(20) });
  expect(evening).toMatchObject({
    attempt: 6,
    canRetry: false,
    windowOver: true,
    dayOver: true,
    windowAttempt: ATTEMPTS_PER_WINDOW,
  });
  expect(evening.best?.remaining).toBe(POT_SIZE - 3);

  const afternoon = summarize(puzzle, [clearsNothing, clearsThree], { reserved: 2, now: lima(10) });
  expect(afternoon).toMatchObject({ attempt: 4, windowOver: true, dayOver: false, lastWindow: false });
});

test('does not allow a retry while the current attempt is still going', () => {
  expect(summarize(puzzle, [[h(atCell(0, 0))]], { now: lima(7) }).canRetry).toBe(false);
});

test('rejects stored play with too many attempts or an unfinished earlier attempt', () => {
  expect(isValidPlay(puzzle, [clearsNothing, [h(atCell(0, 0))]])).toBe(true);
  expect(isValidPlay(puzzle, [[h(atCell(0, 0))], clearsNothing])).toBe(false);
  expect(isValidPlay(puzzle, Array.from({ length: ATTEMPTS_PER_DAY + 1 }, () => clearsNothing))).toBe(false);
  expect(isValidPlay(puzzle, [clearsNothing, clearsNothing, clearsNothing, clearsNothing])).toBe(true);
});

test('counts attempts already used on another device against the current window', () => {
  const empty = summarize(puzzle, [], { reserved: 1, now: lima(7) });
  expect(empty).toMatchObject({ dayOver: false, canRetry: false, attempt: 2, reservedOver: false, windowLeft: 1 });

  const usedUp = summarize(puzzle, [], { reserved: 2, now: lima(7) });
  expect(usedUp).toMatchObject({ dayOver: false, canRetry: false, reservedOver: true, windowOver: true });

  const eveningUsed = summarize(puzzle, [], { reserved: 6, now: lima(20) });
  expect(eveningUsed).toMatchObject({ dayOver: true, reservedOver: true, windowOver: true });

  const emptied = summarize(puzzle, [], { reserved: 1, alreadyComplete: true, now: lima(7) });
  expect(emptied).toMatchObject({ dayOver: true, reservedOver: true });
});

test('starts a later window at its first attempt when earlier ones were skipped', () => {
  const afternoon = summarize(puzzle, [], { reserved: 2, now: lima(10) });
  expect(afternoon).toMatchObject({
    attempt: 3,
    windowAttempt: 1,
    windowLeft: 2,
    windowOver: false,
    reservedOver: false,
    dayOver: false,
  });
});
