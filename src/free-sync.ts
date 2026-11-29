import { type Action, eaten, freePuzzle, replay } from './engine/game';
import type { FreeRun } from './storage';

export function isGrantRun(actions: readonly Action[]): boolean {
  return actions.some((action) => action.type === 'grant');
}

export function isFreeNewRecord(previousBest: number | null, score: number): boolean {
  return previousBest === null || score > previousBest;
}

export function replayFinishedFree(run: FreeRun | null): { run: FreeRun; eaten: number; pieces: number } | null {
  if (!run || isGrantRun(run.actions)) return null;
  const state = replay(freePuzzle(run.seed), run.actions, { keepTurns: false });
  if (!state || state.status === 'playing') return null;
  return { run, eaten: eaten(state), pieces: state.pieceIndex };
}

/** Pick the finished free run that should be sent to the server, if any. */
export function resolveFreePending(pending: FreeRun | null, current: FreeRun | null): FreeRun | null {
  const a = replayFinishedFree(pending);
  const b = replayFinishedFree(current);
  if (!a) return b?.run ?? null;
  if (!b) return a.run;
  return b.eaten >= a.eaten ? b.run : a.run;
}
