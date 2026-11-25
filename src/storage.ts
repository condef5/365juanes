import type { DayPlay } from './engine/attempts';
import type { Status } from './engine/game';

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

export const storage = {
  playerId(): string {
    const existing = read<string | null>('player-id', null);
    if (existing) return existing;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    write('player-id', id);
    return id;
  },
  playerName: () => read<string>('player-name', ''),
  setPlayerName: (name: string) => write('player-name', name),
  play: (day: number) => read<DayPlay>(`play:${day}`, []),
  setPlay: (day: number, play: DayPlay) => write(`play:${day}`, play),
  history: () => read<History>('history', {}),
  setHistory: (history: History) => write('history', history),
  tutorialSeen: () => read('tutorial-seen', false),
  setTutorialSeen: () => write('tutorial-seen', true),
  muted: () => read('muted', false),
  setMuted: (muted: boolean) => write('muted', muted),
};

export type Stats = {
  played: number;
  completed: number;
  bestEaten: number;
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
  return {
    played: results.length,
    completed: results.filter((r) => r.status === 'complete').length,
    bestEaten: Math.max(0, ...results.map((r) => r.eaten)),
    currentStreak,
    maxStreak,
  };
}
