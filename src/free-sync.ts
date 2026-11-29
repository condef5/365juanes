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

/** Keep a start ticket that lived on the other copy of the same seed. */
export function withTicketFrom(run: FreeRun, other: FreeRun | null): FreeRun {
  if (run.ticket || !other?.ticket || other.seed !== run.seed) return run;
  return { ...run, ticket: other.ticket };
}

/** Pick the finished free run that should be sent to the server, if any. */
export function resolveFreePending(pending: FreeRun | null, current: FreeRun | null): FreeRun | null {
  const a = replayFinishedFree(pending);
  const b = replayFinishedFree(current);
  if (!a) return b ? withTicketFrom(b.run, pending) : null;
  if (!b) return withTicketFrom(a.run, current);
  const chosen = b.eaten >= a.eaten ? b.run : a.run;
  const other = chosen === b.run ? a.run : b.run;
  return withTicketFrom(chosen, other);
}
