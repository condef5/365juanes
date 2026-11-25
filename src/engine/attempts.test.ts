import { expect, test } from 'bun:test';
import { ATTEMPTS_PER_DAY, isValidPlay, summarize } from './attempts';
import { type Action, BOARD_SIZE, type Figure, type Piece, POT_SIZE, type Puzzle } from './game';

const piece = (a: Figure, b: Figure): Piece => ({ figures: [a, b], orientation: 'horizontal' });
const h = (cell: number): Action => ({ type: 'place', cell, orientation: 'horizontal' });
const at = (row: number, col: number) => row * BOARD_SIZE + col;

const puzzle: Puzzle = { day: 1, pieces: [piece(0, 0), piece(0, 1)] };
const clearsThree: Action[] = [h(at(0, 0)), h(at(0, 2))];
const clearsNothing: Action[] = [h(at(0, 0)), h(at(2, 0))];

test('starts on attempt 1 with nothing finished', () => {
  const day = summarize(puzzle, []);
  expect(day).toMatchObject({ attempt: 1, best: null, dayOver: false, canRetry: false });
});

test('keeps the attempt that ate the most and allows a retry until three are used', () => {
  const day = summarize(puzzle, [clearsNothing, clearsThree]);
  expect(day.best?.remaining).toBe(POT_SIZE - 3);
  expect(day).toMatchObject({ attempt: 2, canRetry: true, dayOver: false });

  const done = summarize(puzzle, [clearsNothing, clearsThree, clearsNothing]);
  expect(done).toMatchObject({ attempt: ATTEMPTS_PER_DAY, canRetry: false, dayOver: true });
  expect(done.best?.remaining).toBe(POT_SIZE - 3);
});

test('does not allow a retry while the current attempt is still going', () => {
  expect(summarize(puzzle, [[h(at(0, 0))]]).canRetry).toBe(false);
});

test('rejects stored play with too many attempts or an unfinished earlier attempt', () => {
  expect(isValidPlay(puzzle, [clearsNothing, [h(at(0, 0))]])).toBe(true);
  expect(isValidPlay(puzzle, [[h(at(0, 0))], clearsNothing])).toBe(false);
  expect(isValidPlay(puzzle, [clearsNothing, clearsNothing, clearsNothing, clearsNothing])).toBe(false);
});
