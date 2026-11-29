import type { DayPlay } from './engine/attempts';
import type { Action, Status } from './engine/game';

const PREFIX = 'selva:v1:';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {}
}

// Dev-only: wipes every saved key (including the player id) so the day can be replayed.
export function resetAll() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  } catch {}
}

export type DayResult = {
  eaten: number;
  bestCombo: number;
  attempts: number;
  submitted: number;
  status: Exclude<Status, 'playing'>;
  rank?: number;
  total?: number;
};

export type History = Record<number, DayResult>;

export type GameMode = 'daily' | 'free';

export type FreeRun = {
  seed: number;
  actions: Action[];
};

export type FreeBest = {
  eaten: number;
  pieces: number;
  rank?: number;
  total?: number;
};

export type TodaySnapshot = {
  day: number;
  attempts: number;
  lastAttempt: number;
  eaten: number;
  bestCombo: number;
  status: Exclude<Status, 'playing'> | null;
  /** created_at of each saved attempt today, in attempt order. */
  usedAt?: number[];
  /** Attempt numbers already on the server today, in order. */
  usedNumbers?: number[];
};

/**
 * This device's copy of today's server rows after the server saved `attempt` at `at`.
 * With no copy for this day (a new player's stats request 404s until their first save),
 * it starts from an empty day: leaving it unset made every later play reuse number 1,
 * which the server took as a resend of attempt 1 and silently dropped.
 */
export function withSavedAttempt(snap: TodaySnapshot | null, day: number, attempt: number, at: number): TodaySnapshot {
  const base: TodaySnapshot =
    snap?.day === day ? snap : { day, attempts: 0, lastAttempt: 0, eaten: 0, bestCombo: 0, status: null, usedAt: [], usedNumbers: [] };
  const numbers = base.usedNumbers ?? [];
  if (numbers.includes(attempt)) return base;
  const usedNumbers = [...numbers, attempt].sort((a, b) => a - b);
  return {
    ...base,
    attempts: usedNumbers.length,
    lastAttempt: Math.max(base.lastAttempt ?? 0, attempt),
    usedAt: [...(base.usedAt ?? []), at],
    usedNumbers,
  };
}


const count = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

// Older builds saved points instead of juanes, so stored days may lack today's fields.
export function parseHistory(raw: unknown): History {
  if (typeof raw !== 'object' || raw === null) return {};
  const history: History = {};
  for (const [day, value] of Object.entries(raw)) {
    if (!Number.isInteger(Number(day)) || typeof value !== 'object' || value === null) continue;
    const entry = value as Record<string, unknown>;
    history[Number(day)] = {
      eaten: count(entry.eaten, 0),
      bestCombo: count(entry.bestCombo, 0),
      attempts: count(entry.attempts, 1),
      submitted: count(entry.submitted, 0),
      status: entry.status === 'complete' ? 'complete' : 'blocked',
      ...(typeof entry.rank === 'number' ? { rank: entry.rank, total: count(entry.total, entry.rank) } : {}),
    };
  }
  return history;
}


export const HINT_IDS = ['combo', 'chili', 'rotate', 'attempt'] as const;
export type HintId = (typeof HINT_IDS)[number];
export type HintsSeen = Record<HintId, boolean>;

export function parseHintsSeen(raw: unknown): HintsSeen {
  const seen: HintsSeen = { combo: false, chili: false, rotate: false, attempt: false };
  if (typeof raw !== 'object' || raw === null) return seen;
  const entry = raw as Record<string, unknown>;
  for (const id of HINT_IDS) {
    if (entry[id] === true) seen[id] = true;
  }
  return seen;
}

export const storage = {
  playerId(): string {
    const existing = read<string | null>('player-id', null);
    if (existing) return existing;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    write('player-id', id);
    return id;
  },
  setPlayerId: (id: string) => write('player-id', id),
  playerName: () => read<string>('player-name', ''),
  setPlayerName: (name: string) => write('player-name', name),
  serverToday: () => read<TodaySnapshot | null>('server-today', null),
  setServerToday: (snap: TodaySnapshot | null) => write('server-today', snap),
  play: (day: number) => read<DayPlay>(`play:${day}`, []),
  setPlay: (day: number, play: DayPlay) => write(`play:${day}`, play),
  playTimes(day: number): number[] {
    const value = read<unknown>(`play-times:${day}`, []);
    if (!Array.isArray(value)) return [];
    return value.filter((at): at is number => typeof at === 'number' && Number.isFinite(at) && at > 0);
  },
  setPlayTimes: (day: number, times: number[]) => write(`play-times:${day}`, times),
  playBase(day: number): number | null {
    const value = read<number | null>(`play-base:${day}`, null);
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
  },
  setPlayBase: (day: number, base: number) => write(`play-base:${day}`, base),
  history: () => parseHistory(read<unknown>('history', {})),
  setHistory: (history: History) => write('history', history),
  tutorialSeen: () => read('tutorial-seen', false),
  setTutorialSeen: () => write('tutorial-seen', true),
  hintsSeen: () => parseHintsSeen(read<unknown>('hints-seen', null)),
  markHintSeen: (id: HintId) => write('hints-seen', { ...storage.hintsSeen(), [id]: true }),
  // Dev-only: replay the intro and contextual hints without wiping the player.
  resetOnboarding: () => {
    write('tutorial-seen', false);
    write('hints-seen', parseHintsSeen(null));
  },
  muted: () => read('muted', false),
  setMuted: (muted: boolean) => write('muted', muted),
  mode: (): GameMode => (read<string>('mode', 'daily') === 'free' ? 'free' : 'daily'),
  setMode: (mode: GameMode) => write('mode', mode),
  freeRun(): FreeRun | null {
    const raw = read<unknown>('free-run', null);
    if (typeof raw !== 'object' || raw === null) return null;
    const { seed, actions } = raw as Record<string, unknown>;
    if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 1 || !Array.isArray(actions)) return null;
    return { seed, actions: actions as Action[] };
  },
  setFreeRun: (run: FreeRun | null) => write('free-run', run),
  freeBest(): FreeBest | null {
    const raw = read<unknown>('free-best', null);
    if (typeof raw !== 'object' || raw === null) return null;
    const entry = raw as Record<string, unknown>;
    if (typeof entry.eaten !== 'number' || !Number.isFinite(entry.eaten)) return null;
    return {
      eaten: entry.eaten,
      pieces: count(entry.pieces, 0),
      ...(typeof entry.rank === 'number' ? { rank: entry.rank, total: count(entry.total, entry.rank) } : {}),
    };
  },
  setFreeBest: (best: FreeBest | null) => write('free-best', best),
  freePending(): FreeRun | null {
    const raw = read<unknown>('free-pending', null);
    if (typeof raw !== 'object' || raw === null) return null;
    const { seed, actions } = raw as Record<string, unknown>;
    if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 1 || !Array.isArray(actions)) return null;
    return { seed, actions: actions as Action[] };
  },
  setFreePending: (run: FreeRun | null) => write('free-pending', run),
};

export type Stats = {
  played: number;
  completed: number;
  bestEaten: number;
  /** Challenge where the record was set, the earliest one on a tie; null before any finished day. */
  bestDay: number | null;
  currentStreak: number;
  maxStreak: number;
};

export function statsFrom(history: History, today: number): Stats {
  const days = Object.keys(history).map(Number).sort((a, b) => a - b);
  let maxStreak = 0;
  let run = 0;
  let previous = Number.NaN;
  for (const day of days) {
    run = day === previous + 1 ? run + 1 : 1;
    maxStreak = Math.max(maxStreak, run);
    previous = day;
  }
  const last = days.at(-1);
  const currentStreak = last === today || last === today - 1 ? run : 0;
  const results = Object.values(history);
  const bestEaten = Math.max(0, ...results.map((r) => r.eaten));
  const bestDay = days.find((day) => history[day]!.eaten === bestEaten && bestEaten > 0) ?? null;
  return {
    played: results.length,
    completed: results.filter((r) => r.status === 'complete').length,
    bestEaten,
    bestDay,
    currentStreak,
    maxStreak,
  };
}
