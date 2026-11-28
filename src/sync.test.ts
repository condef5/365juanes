import { expect, test } from 'bun:test';
import { AttemptOrderError, AttemptTakenError } from './api';
import type { Action } from './engine/game';
import { sendPendingPlays } from './sync';

const plays: Action[][] = [[], [], [], []].map((_, i) => [{ type: 'place', cell: i, orientation: 'horizontal' }]);

// A fake server: it holds `saved` attempts and refuses a number it already holds with a different result.
function harness(saved: number[], opts: { taken?: number[] } = {}) {
  const used = [...saved];
  const sent: number[] = [];
  const taken = new Set(opts.taken ?? []);
  return {
    sent,
    run: () =>
      sendPendingPlays({
        play: plays,
        reserved: 0,
        usedNumbers: () => used,
        send: async (attempt) => {
          if (taken.has(attempt)) throw new AttemptTakenError(attempt);
          sent.push(attempt);
          used.push(attempt);
        },
        refresh: async () => {},
        onSent: () => {},
      }),
  };
}

test('plays the server already holds with another score do not block the new ones', async () => {
  // Attempts 1 and 2 were saved under the old burn rule, so replaying them now scores differently.
  const h = harness([1, 2], { taken: [1, 2] });
  await h.run();
  expect(h.sent).toEqual([3, 4]);
});

test('a phone that is in sync sends only what is missing', async () => {
  const h = harness([]);
  await h.run();
  expect(h.sent).toEqual([1, 2, 3, 4]);
});

test('an order error resends from the number the server expects', async () => {
  const sent: number[] = [];
  let used: number[] = [];
  let calls = 0;
  await sendPendingPlays({
    play: plays,
    reserved: 0,
    usedNumbers: () => used,
    send: async (attempt) => {
      calls++;
      if (calls === 2) {
        used = []; // the server lost attempt 1
        throw new AttemptOrderError(1);
      }
      sent.push(attempt);
      used.push(attempt);
    },
    refresh: async () => {},
    onSent: () => {},
  });
  expect(sent).toEqual([1, 1, 2, 3, 4]);
});

test('any other rejection reaches the caller so the player can be told', async () => {
  await expect(
    sendPendingPlays({
      play: plays,
      reserved: 0,
      usedNumbers: () => [],
      send: async () => {
        throw new Error('/api/scores 422');
      },
      refresh: async () => {},
      onSent: () => {},
    }),
  ).rejects.toThrow('422');
});
