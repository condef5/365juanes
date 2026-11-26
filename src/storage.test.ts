import { expect, test } from 'bun:test';
import { type DayResult, parseHistory, statsFrom } from './storage';

const played = (eaten: number): DayResult => ({ eaten, bestCombo: 1, attempts: 1, submitted: 0, status: 'complete' });

test('counts the current streak only while it reaches today or yesterday', () => {
  const history = { 1: played(100), 2: played(300), 3: played(200), 5: played(50), 6: played(80) };
  expect(statsFrom(history, 6)).toEqual({
    played: 5,
    completed: 5,
    bestEaten: 300,
    bestDay: 2,
    currentStreak: 2,
    maxStreak: 3,
  });
  expect(statsFrom(history, 7).currentStreak).toBe(2);
  expect(statsFrom(history, 8).currentStreak).toBe(0);
});

test('starts empty', () => {
  expect(statsFrom({}, 4)).toEqual({ played: 0, completed: 0, bestEaten: 0, bestDay: null, currentStreak: 0, maxStreak: 0 });
});

test('reads days saved by older builds without producing NaN', () => {
  const history = parseHistory({ 1: { score: 420, bestCombo: 2, status: 'blocked' }, 2: played(80), junk: 5 });
  expect(history[1]).toEqual({ eaten: 0, bestCombo: 2, attempts: 1, submitted: 0, status: 'blocked' });
  expect(statsFrom(history, 2).bestEaten).toBe(80);
  expect(parseHistory(null)).toEqual({});
});
