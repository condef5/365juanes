import type { Action } from './engine/game';
import type { HallResponse, LeaderboardResponse, SubmitResponse } from './leaderboard-types';

/** The server refused the ranking name: another active player holds it, or it isn't allowed. */
export class NameError extends Error {
  constructor(readonly reason: 'taken' | 'blocked') {
    super(`name ${reason}`);
  }
}

/** The server has fewer attempts saved than this phone thinks; `next` is the one it expects. */
export class AttemptOrderError extends Error {
  constructor(readonly next: number) {
    super(`attempt out of order, expected ${next}`);
  }
}

async function apiErrorFrom(response: Response): Promise<Error> {
  const body = (await response.json().catch(() => ({}))) as { error?: string; next?: number };
  if (body.error === 'name taken') return new NameError('taken');
  if (body.error === 'name not allowed') return new NameError('blocked');
  if (body.error === 'attempt out of order' && typeof body.next === 'number') return new AttemptOrderError(body.next);
  return new Error(`${response.url} ${response.status}`);
}

export async function fetchLeaderboard(day: number, playerId: string): Promise<LeaderboardResponse> {
  const response = await fetch(`/api/leaderboard/${day}?me=${encodeURIComponent(playerId)}`);
  if (!response.ok) throw new Error(`leaderboard ${response.status}`);
  return response.json();
}

export async function fetchHall(playerId: string): Promise<HallResponse> {
  const response = await fetch(`/api/hall?me=${encodeURIComponent(playerId)}`);
  if (!response.ok) throw new Error(`hall ${response.status}`);
  return response.json();
}

export async function submitScore(input: {
  playerId: string;
  name: string;
  day: number;
  attempt: number;
  actions: readonly Action[];
}): Promise<SubmitResponse> {
  const response = await fetch('/api/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw await apiErrorFrom(response);
  return response.json();
}

// Claims the name for this player (first time) or renames them.
export async function saveName(playerId: string, name: string): Promise<void> {
  const response = await fetch('/api/name', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, name }),
  });
  if (!response.ok) throw await apiErrorFrom(response);
}
