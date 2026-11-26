import { type Action, eaten, type GameState, initialState, type Puzzle, replay } from './game';
import {
  ATTEMPTS_PER_WINDOW,
  usedAttemptsInWindow,
  windowIndex,
  WINDOWS_PER_DAY,
  windowAttemptRange,
} from './windows';

export { ATTEMPTS_PER_WINDOW, WINDOWS_PER_DAY } from './windows';

export const ATTEMPTS_PER_DAY = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW;

export type DayPlay = readonly (readonly Action[])[];

export function isBetter(a: GameState, b: GameState): boolean {
  return eaten(a) !== eaten(b) ? eaten(a) > eaten(b) : a.bestCombo > b.bestCombo;
}

export type PlayLimits = { reserved?: number; alreadyComplete?: boolean; now?: number };

export function summarize(puzzle: Puzzle, play: DayPlay, limits: PlayLimits = {}) {
  const reserved = limits.reserved ?? 0;
  const now = limits.now ?? Date.now();
  const states = play.map((actions) => replay(puzzle, actions) ?? initialState());
  const finished = states.filter((s) => s.status !== 'playing');
  const best = finished.reduce<GameState | null>((top, s) => (top === null || isBetter(s, top) ? s : top), null);
  const current = states.at(-1) ?? initialState();
  const potEmptied = limits.alreadyComplete || finished.some((s) => s.status === 'complete');
  const used = finished.length + reserved;
  const currentWindow = windowIndex(now);
  const range = windowAttemptRange(currentWindow);
  const windowUsed = usedAttemptsInWindow(used, currentWindow);
  const windowLeft = Math.max(0, ATTEMPTS_PER_WINDOW - windowUsed);
  const windowOver = windowLeft === 0;
  const lastWindow = currentWindow === WINDOWS_PER_DAY - 1;
  const reservedOver = play.length === 0 && (windowOver || !!limits.alreadyComplete);
  const dayOver = potEmptied || (lastWindow && windowOver);
  const canRetry = !dayOver && !windowOver && current.status !== 'playing' && play.length > 0;
  const attempt = reserved + Math.max(play.length, 1);
  const windowAttempt = windowOver
    ? ATTEMPTS_PER_WINDOW
    : Math.min(ATTEMPTS_PER_WINDOW, Math.max(1, attempt - range.start + 1));
  return {
    states,
    finished,
    best,
    current,
    attempt,
    dayOver,
    canRetry,
    reserved,
    reservedOver,
    windowIndex: currentWindow,
    windowUsed,
    windowLeft,
    windowOver,
    windowAttempt,
    lastWindow,
  };
}

export function isValidPlay(puzzle: Puzzle, play: DayPlay): boolean {
  if (play.length > ATTEMPTS_PER_DAY) return false;
  return play.every((actions, i) => {
    const state = replay(puzzle, actions);
    return state !== null && (i === play.length - 1 || state.status !== 'playing');
  });
}
