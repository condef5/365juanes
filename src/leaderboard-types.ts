import type { Status } from './engine/game';

// Player ids stay private: the server only flags the viewer's own row with `you`.
export type LeaderboardEntry = {
  name: string;
  city: string | null;
  eaten: number;
  bestCombo: number;
  attempts: number;
  status: Exclude<Status, 'playing'>;
  rank: number;
  you: boolean;
};

// `you` is the viewer's row when it falls below the top; inside the top it's flagged there instead.
export type LeaderboardResponse = { top: LeaderboardEntry[]; you: LeaderboardEntry | null };

export type SubmitResponse = { eaten: number; attempts: number; rank: number; total: number };
