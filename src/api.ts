import type { Action } from './engine/game';
import type { LeaderboardEntry, SubmitResponse } from './leaderboard-types';

/** The server refused the ranking name: another active player holds it, or it isn't allowed. */
export class NameError extends Error {
  constructor(readonly reason: 'taken' | 'blocked') {
    super(`name ${reason}`);
  }
}

async function nameErrorFrom(response: Response): Promise<NameError | null> {
  if (response.status !== 409 && response.status !== 422) return null;
  const { error } = (await response.clone().json().catch(() => ({}))) as { error?: string };
  return error === 'name taken' ? new NameError('taken') : error === 'name not allowed' ? new NameError('blocked') : null;
}

export async function fetchLeaderboard(day: number, playerId: string): Promise<LeaderboardEntry[]> {
  const response = await fetch(`/api/leaderboard/${day}?me=${encodeURIComponent(playerId)}`);
  if (!response.ok) throw new Error(`leaderboard ${response.status}`);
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
  if (!response.ok) throw (await nameErrorFrom(response)) ?? new Error(`submit ${response.status}`);
  return response.json();
}

// Claims the name for this player (first time) or renames them.
export async function saveName(playerId: string, name: string): Promise<void> {
  const response = await fetch('/api/name', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, name }),
  });
  if (!response.ok) throw (await nameErrorFrom(response)) ?? new Error(`name ${response.status}`);
}
