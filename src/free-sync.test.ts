import { expect, test } from 'bun:test';
import { applyAction, dealtOrientation, freePuzzle, initialState, type Action } from './engine/game';
import { isFreeNewRecord, replayFinishedFree, resolveFreePending } from './free-sync';
import type { FreeRun } from './storage';

function finish(seed: number): FreeRun {
  const puzzle = freePuzzle(seed);
  let state = initialState();
  const actions: Action[] = [];
  for (let i = 0; i < 400 && state.status === 'playing'; i++) {
    let placed = false;
    const orientation = dealtOrientation(state, puzzle);
    for (let cell = 0; cell < 36; cell++) {
      const action: Action = { type: 'place', cell, orientation };
      const next = applyAction(state, puzzle, action);
      if (next) {
        actions.push(action);
        state = next;
        placed = true;
        break;
      }
    }
    if (placed) continue;
    for (let cell = 0; cell < 36; cell++) {
      const action: Action = { type: 'chili', cell };
      const next = applyAction(state, puzzle, action);
      if (next) {
        actions.push(action);
        state = next;
        placed = true;
        break;
      }
    }
    if (!placed) break;
  }
  if (state.status === 'playing') throw new Error(`seed ${seed} did not finish`);
  return { seed, actions };
}

const finished = finish(99);
const prefix: FreeRun = { seed: finished.seed, actions: finished.actions.slice(0, -1) };

test('a finished free-run is pending even when free-pending was never written', () => {
  expect(resolveFreePending(null, prefix)).toBeNull();
  expect(resolveFreePending(null, finished)).toEqual(finished);
});

test('recovers a pending that is one move short of the finished free-run', () => {
  expect(replayFinishedFree(prefix)).toBeNull();
  expect(resolveFreePending(prefix, finished)).toEqual(finished);
});

test('keeps a better unsaved pending when the later run scores lower', () => {
  const other = finish(7);
  const a = replayFinishedFree(finished)!;
  const b = replayFinishedFree(other)!;
  if (a.eaten === b.eaten) {
    expect(resolveFreePending(finished, other)).toEqual(other);
    return;
  }
  const [best, worst] = a.eaten > b.eaten ? [finished, other] : [other, finished];
  expect(resolveFreePending(best, worst)).toEqual(best);
  expect(resolveFreePending(worst, best)).toEqual(best);
});

test('ignores a run that used a grant', () => {
  const granted: FreeRun = { seed: finished.seed, actions: [{ type: 'grant', item: 'chili' }, ...finished.actions] };
  expect(resolveFreePending(null, granted)).toBeNull();
});

test('the first free score counts as a new record', () => {
  expect(isFreeNewRecord(null, 3)).toBe(true);
  expect(isFreeNewRecord(3, 3)).toBe(false);
  expect(isFreeNewRecord(3, 4)).toBe(true);
  expect(isFreeNewRecord(4, 3)).toBe(false);
});
