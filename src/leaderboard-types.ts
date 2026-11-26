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

export type SubmitResponse = { eaten: number; attempts: number; rank: number; total: number };
