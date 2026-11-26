import { type Action, eaten, type GameState, initialState, type Puzzle, replay } from './game';

export const ATTEMPTS_PER_DAY = 3;

export type DayPlay = readonly (readonly Action[])[];

export function isBetter(a: GameState, b: GameState): boolean {
  return eaten(a) !== eaten(b) ? eaten(a) > eaten(b) : a.bestCombo > b.bestCombo;
}

export type PlayLimits = { reserved?: number; alreadyComplete?: boolean };

export function summarize(puzzle: Puzzle, play: DayPlay, limits: PlayLimits = {}) {
  const reserved = limits.reserved ?? 0;
  const states = play.map((actions) => replay(puzzle, actions) ?? initialState());
  const finished = states.filter((s) => s.status !== 'playing');
  const best = finished.reduce<GameState | null>((top, s) => (top === null || isBetter(s, top) ? s : top), null);
  const current = states.at(-1) ?? initialState();
  const potEmptied = limits.alreadyComplete || finished.some((s) => s.status === 'complete');
  const used = finished.length + reserved;
  const reservedOver = play.length === 0 && (reserved >= ATTEMPTS_PER_DAY || !!limits.alreadyComplete);
  const dayOver = potEmptied || used >= ATTEMPTS_PER_DAY;
  const canRetry = !dayOver && current.status !== 'playing' && play.length > 0;
  return {
    states,
    finished,
    best,
    current,
    attempt: Math.max(play.length + reserved, 1),
    dayOver,
    canRetry,
    reserved,
    reservedOver,
  };
}

export function isValidPlay(puzzle: Puzzle, play: DayPlay): boolean {
  if (play.length > ATTEMPTS_PER_DAY) return false;
  return play.every((actions, i) => {
    const state = replay(puzzle, actions);
    return state !== null && (i === play.length - 1 || state.status !== 'playing');
  });
}
