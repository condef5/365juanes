import type { Action } from './engine/game';
import type {
  FreeLeaderboardResponse,
  FreeSubmitResponse,
  HallResponse,
  LeaderboardResponse,
  SubmitResponse,
} from './leaderboard-types';
import type { History, TodaySnapshot } from './storage';
import type { Stats } from './storage';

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

/** The server already holds this attempt number with a different result; this phone's copy of today is stale. */
export class AttemptTakenError extends Error {
  constructor(readonly attempt: number) {
    super(`attempt ${attempt} already saved with another result`);
  }
}

async function apiErrorFrom(response: Response): Promise<Error> {
  const body = (await response.json().catch(() => ({}))) as { error?: string; next?: number };
  if (body.error === 'name taken') return new NameError('taken');
  if (body.error === 'name not allowed') return new NameError('blocked');
  if (body.error === 'attempt out of order' && typeof body.next === 'number') return new AttemptOrderError(body.next);
  if (body.error === 'attempt taken' && typeof (body as { attempt?: number }).attempt === 'number') {
    return new AttemptTakenError((body as { attempt: number }).attempt);
  }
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

export async function fetchFreeLeaderboard(playerId: string): Promise<FreeLeaderboardResponse> {
  const response = await fetch(`/api/free/leaderboard?me=${encodeURIComponent(playerId)}`);
  if (!response.ok) throw new Error(`free leaderboard ${response.status}`);
  return response.json();
}

export async function startFreeRun(playerId: string, seed: number): Promise<{ ticket: string; issuedAt: number }> {
  const response = await fetch('/api/free/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, seed }),
  });
  if (!response.ok) throw new Error(`free start ${response.status}`);
  return response.json();
}

export async function submitFreeScore(input: {
  playerId: string;
  name: string;
  seed: number;
  actions: readonly Action[];
  ticket?: string;
}): Promise<FreeSubmitResponse> {
  const response = await fetch('/api/free/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw await apiErrorFrom(response);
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

export class TransferError extends Error {
  constructor(readonly reason: 'invalid' | 'expired' | 'locked' | 'offline') {
    super(`transfer ${reason}`);
  }
}

export type TransferIssue = { code: string; expiresAt: number };
export type TransferRedeem = {
  playerId: string;
  name: string;
  today: TodaySnapshot;
  history: History;
  freeBest?: number;
};
export type PlayerStats = Stats & { today: TodaySnapshot; history: History; freeBest?: number };

async function transferErrorFrom(response: Response): Promise<Error> {
  if (response.status === 429) return new TransferError('locked');
  if (response.status === 410) return new TransferError('expired');
  if (response.status === 404 || response.status === 400) return new TransferError('invalid');
  return new Error(`${response.url} ${response.status}`);
}

export async function issueTransfer(playerId: string): Promise<TransferIssue> {
  const response = await fetch('/api/transfer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId }),
  });
  if (!response.ok) throw await transferErrorFrom(response);
  return response.json();
}

export async function redeemTransfer(code: string): Promise<TransferRedeem> {
  const response = await fetch('/api/transfer/redeem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!response.ok) throw await transferErrorFrom(response);
  return response.json();
}

export async function fetchStats(playerId: string): Promise<PlayerStats> {
  const response = await fetch(`/api/stats?me=${encodeURIComponent(playerId)}`);
  if (!response.ok) throw new Error(`stats ${response.status}`);
  return response.json();
}

export type PushConfig = { enabled: boolean; publicKey: string | null };

export async function fetchPushConfig(): Promise<PushConfig> {
  const response = await fetch('/api/push/config');
  if (!response.ok) throw new Error(`push config ${response.status}`);
  return response.json();
}

export async function savePushSubscription(input: {
  playerId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}): Promise<void> {
  const response = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(`push subscribe ${response.status}`);
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  const response = await fetch('/api/push/unsubscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  });
  if (!response.ok) throw new Error(`push unsubscribe ${response.status}`);
}
