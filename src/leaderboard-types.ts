import type { Status } from './engine/game';

export type LeaderboardEntry = {
  playerId: string;
  name: string;
  eaten: number;
  bestCombo: number;
  attempts: number;
  status: Exclude<Status, 'playing'>;
  rank: number;
};

export type SubmitResponse = { eaten: number; attempts: number; rank: number; total: number };
