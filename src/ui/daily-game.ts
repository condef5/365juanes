import { createMemo, createSignal } from 'solid-js';
import { type DayPlay, isValidPlay, summarize } from '../engine/attempts';
import {
  type Action,
  applyAction,
  dealtOrientation,
  eaten,
  type GameState,
  type Item,
  ITEM_TURNS,
  type Orientation,
  pieceFits,
  puzzleFor,
  type Turn,
} from '../engine/game';
import { click, comboChime, play } from '../sound';
import { storage } from '../storage';

export const CLEAR_ANIMATION_MS = 550;

function restorePlay(day: number): DayPlay {
  const saved = storage.play(day);
  return isValidPlay(puzzleFor(day), saved) ? saved : [];
}

export function createDailyGame(
  day: number,
  events: { onAttemptEnd: (state: GameState) => void; onReward: (item: Item) => void },
) {
  const puzzle = puzzleFor(day);
  const [dayPlay, setDayPlay] = createSignal<DayPlay>(restorePlay(day));
  const [chosenOrientation, setChosenOrientation] = createSignal<Orientation | null>(null);
  const [chiliArmed, setChiliArmed] = createSignal(false);
  const [clearing, setClearing] = createSignal<Turn | null>(null);
  const [rejected, setRejected] = createSignal<readonly number[]>([]);
  const [lockNudge, setLockNudge] = createSignal(false);
  const [flash, setFlash] = createSignal<string | null>(null);
  let flashTimer: ReturnType<typeof setTimeout> | undefined;

  function say(message: string) {
    clearTimeout(flashTimer);
    setFlash(message);
    flashTimer = setTimeout(() => setFlash(null), 2800);
  }

  const summary = createMemo(() => summarize(puzzle, dayPlay()));
  const state = createMemo(() => summary().current);
  const board = createMemo(() => clearing()?.boardBeforeClear ?? state().board);
  const canRotate = createMemo(() => state().rotateTurns > 0);
  const canPeek = createMemo(() => state().peekTurns > 0);
  const orientation = createMemo<Orientation>(() => {
    const dealt = dealtOrientation(state(), puzzle);
    return canRotate() ? (chosenOrientation() ?? dealt) : dealt;
  });
  const currentPiece = createMemo(() => puzzle.pieces[state().pieceIndex]?.figures ?? null);
  const upcomingPiece = createMemo(() => puzzle.pieces[state().pieceIndex + 1] ?? null);
  const eatenNow = createMemo(() => eaten(state()));
  const finished = createMemo(() => state().status !== 'playing' && clearing() === null);
  const busy = () => clearing() !== null || state().status !== 'playing';

  function savePlay(next: DayPlay) {
    setDayPlay(next);
    storage.setPlay(day, next);
  }

  function reject(cells: readonly number[]) {
    click('invalid');
    setRejected(cells);
    setTimeout(() => setRejected([]), 400);
  }

  function commit(action: Action): GameState | null {
    const next = applyAction(state(), puzzle, action);
    if (!next) return null;
    const attempts = dayPlay().length === 0 ? [[]] : dayPlay();
    savePlay([...attempts.slice(0, -1), [...attempts.at(-1)!, action]]);
    return next;
  }

  function settleTurn(next: GameState) {
    setClearing(null);
    if (next.status === 'playing') return;
    play(next.status === 'complete' ? 'win' : 'lose');
    events.onAttemptEnd(next);
  }

  function animate(next: GameState, turn: Turn) {
    if (turn.cleared.length === 0) {
      settleTurn(next);
      return;
    }
    setClearing(turn);
    setTimeout(() => settleTurn(next), CLEAR_ANIMATION_MS);
  }

  function newAttempt() {
    if (!summary().canRetry) return;
    click('soundOn');
    setChosenOrientation(null);
    setChiliArmed(false);
    savePlay([...dayPlay(), []]);
  }

  function rotate() {
    if (busy()) return;
    if (!canRotate()) {
      setLockNudge(true);
      setTimeout(() => setLockNudge(false), 400);
      say('Estos platos no giran: usa el Giro');
      return;
    }
    click('rotate');
    setChosenOrientation(orientation() === 'horizontal' ? 'vertical' : 'horizontal');
  }

  function activate(item: 'peek' | 'rotate') {
    if (busy() || !commit({ type: 'activate', item })) return;
    click('soundOn');
    say(
      item === 'peek'
        ? `Vista: ves los próximos platos ${ITEM_TURNS} turnos`
        : `Giro: toca tus platos para girarlos, ${ITEM_TURNS} turnos`,
    );
  }

  function toggleChili() {
    if (busy() || state().inventory.chili === 0) return;
    click(chiliArmed() ? 'ui' : 'rotate');
    setChiliArmed(!chiliArmed());
  }

  const hint = createMemo<{ text: string; tone: 'info' | 'warn' | 'chili' } | null>(() => {
    if (state().status !== 'playing') return null;
    if (chiliArmed()) return { text: 'Toca dónde quemar (3×3) o cancela abajo', tone: 'chili' };
    const message = flash();
    if (message) return { text: message, tone: 'info' };
    if (!pieceFits(state().board)) return { text: '¡No entran! Usa un picante para hacer espacio', tone: 'warn' };
    if (summary().attempt === 1 && state().turns.length === 0) {
      return { text: 'Toca una casilla para servir los platos', tone: 'info' };
    }
    return null;
  });

  function tapCell(cell: number) {
    if (busy()) return;
    if (chiliArmed()) {
      const next = commit({ type: 'chili', cell });
      if (!next) return reject([cell]);
      setChiliArmed(false);
      play('match', 0.7);
      animate(next, next.turns.at(-1)!);
      return;
    }

    const next = commit({ type: 'place', cell, orientation: orientation() });
    if (!next) return reject([cell]);
    setChosenOrientation(null);
    click('place', 'release');
    const turn = next.turns.at(-1)!;
    if (turn.kind === 'place' && turn.cleared.length > 0) {
      play('match');
      comboChime(turn.combo + turn.lines - 1);
    }
    if (turn.kind === 'place' && turn.reward) events.onReward(turn.reward);
    animate(next, turn);
  }

  return {
    day,
    puzzle,
    dayPlay,
    summary,
    state,
    board,
    orientation,
    canRotate,
    canPeek,
    chiliArmed,
    clearing,
    rejected,
    lockNudge,
    hint,
    currentPiece,
    upcomingPiece,
    eaten: eatenNow,
    finished,
    busy,
    newAttempt,
    rotate,
    activate,
    toggleChili,
    tapCell,
  };
}

export type DailyGame = ReturnType<typeof createDailyGame>;
