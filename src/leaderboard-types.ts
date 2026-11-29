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

// The viewer's place among everyone that day: `below` players did strictly worse.
export type Standing = { rank: number; total: number; below: number };

// `you` is the viewer's row when it falls below the top; inside the top it's flagged there instead.
export type LeaderboardResponse = { top: LeaderboardEntry[]; you: LeaderboardEntry | null; standing: Standing | null };

// Hall of fame: players who emptied the olla at least once. Fair across days, since every day the goal is the same.
export type HallEntry = { rank: number; name: string; city: string | null; times: number; firstDay: number; you: boolean };
export type HallResponse = { top: HallEntry[]; you: HallEntry | null };

export type SubmitResponse = { eaten: number; attempts: number; rank: number; total: number };

// Free mode: endless, no combos, unlimited attempts. Keeps each player's personal best.
export type FreeLeaderboardEntry = {
  name: string;
  city: string | null;
  eaten: number;
  pieces: number;
  rank: number;
  you: boolean;
};

export type FreeLeaderboardResponse = {
  top: FreeLeaderboardEntry[];
  you: FreeLeaderboardEntry | null;
  standing: Standing | null;
};

export type FreeUnrankedReason =
  | 'no_ticket'
  | 'invalid_ticket'
  | 'expired'
  | 'mismatch'
  | 'too_fast'
  | 'rate_limited';

export type FreeSubmitResponse = {
  eaten: number;
  bestEaten: number;
  rank: number;
  total: number;
  improved: boolean;
  ranked: boolean;
  reason?: FreeUnrankedReason;
};
