import { type Action, eaten, type GameState, initialState, type Puzzle, replay } from './game';
import {
  ATTEMPTS_PER_WINDOW,
  availableBalance,
  countdownKind,
  limaDayStartUtc,
  nextWindowGrant,
  windowIndex,
  WINDOWS_PER_DAY,
} from './windows';

export { ATTEMPTS_PER_WINDOW, MAX_HELD_ATTEMPTS, WINDOWS_PER_DAY } from './windows';

export const ATTEMPTS_PER_DAY = WINDOWS_PER_DAY * ATTEMPTS_PER_WINDOW;

export type DayPlay = readonly (readonly Action[])[];

export function isBetter(a: GameState, b: GameState): boolean {
  return eaten(a) !== eaten(b) ? eaten(a) > eaten(b) : a.bestCombo > b.bestCombo;
}

export type PlayLimits = {
  reserved?: number;
  alreadyComplete?: boolean;
  now?: number;
  usedAt?: readonly number[];
};

export function summarize(puzzle: Puzzle, play: DayPlay, limits: PlayLimits = {}) {
  const reserved = limits.reserved ?? 0;
  const now = limits.now ?? Date.now();
  const states = play.map((actions) => replay(puzzle, actions) ?? initialState());
  const finished = states.filter((s) => s.status !== 'playing');
  const best = finished.reduce<GameState | null>((top, s) => (top === null || isBetter(s, top) ? s : top), null);
  const current = states.at(-1) ?? initialState();
  const potEmptied = limits.alreadyComplete || finished.some((s) => s.status === 'complete');
  const usedAt = limits.usedAt ?? [];
  const attemptsLeft = availableBalance(usedAt, now, limaDayStartUtc(now));
  const attemptsOver = attemptsLeft === 0;
  const lastWindow = windowIndex(now) === WINDOWS_PER_DAY - 1;
  const reservedOver = play.length === 0 && (attemptsOver || !!limits.alreadyComplete);
  const dayOver = potEmptied || (attemptsOver && nextWindowGrant(attemptsLeft, now) === 0 && lastWindow);
  const canRetry = !dayOver && !attemptsOver && current.status !== 'playing' && play.length > 0;
  const usedCount = usedAt.length > 0 ? usedAt.length : reserved + finished.length;
  const inProgress = current.status === 'playing' && play.length > 0 && !reservedOver;
  const boardOpen = !attemptsOver && !potEmptied && (inProgress || play.length === 0);
  // When nothing is left, show the last played attempt (0 = "Sin intentos"), never a next number.
  const attempt = boardOpen ? usedCount + 1 : usedCount;
  return {
    states,
    finished,
    best,
    current,
    attempt,
    usedCount,
    dayOver,
    canRetry,
    reserved,
    reservedOver,
    attemptsLeft,
    attemptsOver,
    lastWindow,
    countdownKind: countdownKind(attemptsLeft, now),
    windowIndex: windowIndex(now),
  };
}

export function isValidPlay(puzzle: Puzzle, play: DayPlay): boolean {
  if (play.length > ATTEMPTS_PER_DAY) return false;
  return play.every((actions, i) => {
    const state = replay(puzzle, actions);
    return state !== null && (i === play.length - 1 || state.status !== 'playing');
  });
}
