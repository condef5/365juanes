import { expect, test } from 'bun:test';
import { type DayResult, statsFrom } from './storage';

const played = (eaten: number): DayResult => ({ eaten, bestCombo: 1, attempts: 1, submitted: 0, status: 'complete' });

test('counts the current streak only while it reaches today or yesterday', () => {
  const history = { 1: played(100), 2: played(300), 3: played(200), 5: played(50), 6: played(80) };
  expect(statsFrom(history, 6)).toEqual({
    played: 5,
    completed: 5,
    bestEaten: 300,
    currentStreak: 2,
    maxStreak: 3,
  });
  expect(statsFrom(history, 7).currentStreak).toBe(2);
  expect(statsFrom(history, 8).currentStreak).toBe(0);
});

test('starts empty', () => {
  expect(statsFrom({}, 4)).toEqual({ played: 0, completed: 0, bestEaten: 0, currentStreak: 0, maxStreak: 0 });
});
