import type { Status } from './engine/game';

export type LeaderboardEntry = {
  playerId: string;
  name: string;
  eaten: number;
  bestCombo: number;
  attempts: number;
  status: Exclude<Status, 'playing'>;
  rank: number;
  city: string | null;
};

// `city` is the viewer's approximate city; with `?near=1` the entries are only players from it.
export type LeaderboardResponse = { city: string | null; entries: LeaderboardEntry[] };

export type SubmitResponse = { eaten: number; attempts: number; rank: number; total: number };
