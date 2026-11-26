import type { Action } from './engine/game';
import type { LeaderboardResponse, SubmitResponse } from './leaderboard-types';

export async function fetchLeaderboard(day: number, near = false): Promise<LeaderboardResponse> {
  const response = await fetch(`/api/leaderboard/${day}${near ? '?near=1' : ''}`);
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
  if (!response.ok) throw new Error(`submit ${response.status}`);
  return response.json();
}
