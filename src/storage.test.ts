import { expect, test } from 'bun:test';
import { submissionAttemptNumber } from './engine/windows';
import { type DayResult, parseHistory, statsFrom, storage, type TodaySnapshot, withSavedAttempt } from './storage';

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

// A new player has no server copy of today until their first save (stats 404s), like luis on day 3:
// his second play went out as attempt 1 again and the server dropped its 246.
test('a new player\'s second play is sent as attempt 2, not as a resend of attempt 1', () => {
  let snap: TodaySnapshot | null = null;
  const sentNumbers: number[] = [];
  for (const [index, at] of [[0, 1000], [1, 2000]] as const) {
    // submitPending resends every finished play from the first one.
    for (let i = 0; i <= index; i++) {
      const attempt = submissionAttemptNumber(i, 0, snap?.usedNumbers ?? [])!;
      if (i === index) sentNumbers.push(attempt);
      snap = withSavedAttempt(snap, 3, attempt, at);
    }
  }
  expect(sentNumbers).toEqual([1, 2]);
  expect(snap!.usedNumbers).toEqual([1, 2]);
  expect(snap!.usedAt).toEqual([1000, 2000]);
});

test('a stale copy from yesterday is replaced, and a resend changes nothing', () => {
  const yesterday: TodaySnapshot = { day: 2, attempts: 3, lastAttempt: 3, eaten: 9, bestCombo: 1, status: 'blocked', usedAt: [1, 2, 3], usedNumbers: [1, 2, 3] };
  const today = withSavedAttempt(yesterday, 3, 1, 50);
  expect(today).toMatchObject({ day: 3, attempts: 1, lastAttempt: 1, usedAt: [50], usedNumbers: [1] });
  expect(withSavedAttempt(today, 3, 1, 99)).toBe(today);
});

test('free mode keys stay off the daily history and can be read back', () => {
  const store = new Map<string, string>();
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  try {
    storage.setMode('free');
    const run = {
      seed: 99,
      actions: [{ type: 'place' as const, cell: 0, orientation: 'horizontal' as const }],
      ticket: 'player.99.1.deadbeef',
    };
    storage.setFreeRun(run);
    storage.setFreePending(run);
    storage.setFreeBest({ eaten: 12, pieces: 8, rank: 3, total: 10 });
    expect(storage.mode()).toBe('free');
    expect(storage.freeRun()).toEqual(run);
    expect(storage.freePending()).toEqual(run);
    storage.setFreeRun({ seed: 99, actions: run.actions });
    expect(storage.freeRun()).toEqual({ seed: 99, actions: run.actions });
    expect(storage.freeBest()).toEqual({ eaten: 12, pieces: 8, rank: 3, total: 10 });
    storage.setMode('daily');
    storage.setFreeRun(null);
    storage.setFreePending(null);
    storage.setFreeBest(null);
    expect(storage.mode()).toBe('daily');
    expect(storage.freeRun()).toBeNull();
    expect(storage.freePending()).toBeNull();
    expect(storage.freeBest()).toBeNull();
  } finally {
    if (previous) globalThis.localStorage = previous;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
});
