import { createMemo, createSignal, onSettled } from 'solid-js';
import { type DayPlay, isValidPlay, summarize } from '../engine/attempts';
import { availableBalance, mergeUsedAt, resolvePlayBase } from '../engine/windows';
import {
  type Action,
  applyAction,
  dealtOrientation,
  eaten,
  type GameState,
  type Item,
  ITEM_TURNS,
  type Orientation,
  orderedFigures,
  pieceFits,
  puzzleFor,
  type Turn,
  turnedPlacement,
} from '../engine/game';
import { click, comboChime, play } from '../sound';
import { storage } from '../storage';

/** How long cleared platos pop before the next move; matches the `pop` animation in index.css. */
export const CLEAR_ANIMATION_MS = 280;

function restorePlay(day: number): DayPlay {
  const saved = storage.play(day);
  return isValidPlay(puzzleFor(day), saved) ? saved : [];
}

export function createDailyGame(
  day: number,
  events: {
    onAttemptEnd: (state: GameState) => void;
    onReward: (item: Item) => void;
    onCombo?: (combo: number) => void;
    onStuck?: () => void;
    onRotateLocked?: () => void;
    onActivateRotate?: () => void;
  },
) {
  const puzzle = puzzleFor(day);
  const [dayPlay, setDayPlay] = createSignal<DayPlay>(restorePlay(day));
  const snap = storage.serverToday();
  const serverLast = snap?.day === day ? (snap.lastAttempt ?? snap.attempts) : 0;
  const serverUsedNumbers = snap?.day === day ? (snap.usedNumbers ?? []) : [];
  const serverUsedAt = snap?.day === day ? (snap.usedAt ?? []) : [];
  const serverCount = snap?.day === day ? (snap.attempts ?? serverUsedAt.length) : 0;
  const initialReserved = resolvePlayBase({
    serverLast,
    localLength: dayPlay().length,
    storedBase: storage.playBase(day),
    serverCount,
    usedNumbers: serverUsedNumbers,
  });
  storage.setPlayBase(day, initialReserved);
  const [reserved, setReserved] = createSignal(initialReserved);
  const [alreadyComplete, setAlreadyComplete] = createSignal(
    snap?.day === day &&
      snap.status === 'complete' &&
      serverCount > summarize(puzzle, dayPlay()).finished.length,
  );

  function localFinishTimes(play: DayPlay): number[] {
    const finished = summarize(puzzle, play).finished.length;
    const saved = storage.playTimes(day);
    if (saved.length >= finished) return saved.slice(0, finished);
    const times = saved.slice();
    // Missing stamps are placed "now", not in earlier windows: that keeps remaining conservative
    // so we do not open a board the server would reject.
    const now = Date.now();
    while (times.length < finished) times.push(now - (finished - times.length));
    storage.setPlayTimes(day, times);
    return times;
  }

  function combinedUsedAt(
    base: number,
    play: DayPlay,
    serverTimes: readonly number[] = [],
    usedNumbers: readonly number[] = [],
  ): number[] {
    return mergeUsedAt({
      serverUsedAt: serverTimes,
      localTimes: localFinishTimes(play),
      reserved: base,
      usedNumbers,
    });
  }

  const [usedNumbers, setUsedNumbers] = createSignal<readonly number[]>(serverUsedNumbers);
  const [usedAt, setUsedAt] = createSignal(combinedUsedAt(initialReserved, dayPlay(), serverUsedAt, serverUsedNumbers));
  // Quarter turns the player added with the Giro, starting from how the piece was dealt.
  const [quarterTurns, setQuarterTurns] = createSignal(0);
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

  const [now, setNow] = createSignal(Date.now());
  const summary = createMemo(() =>
    summarize(puzzle, dayPlay(), {
      reserved: reserved(),
      alreadyComplete: alreadyComplete(),
      usedAt: usedAt(),
      now: now(),
    }),
  );

  function syncWindows(at = Date.now()) {
    setNow(at);
  }

  onSettled(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  });
  const state = createMemo(() => summary().current);
  const board = createMemo(() => clearing()?.boardBeforeClear ?? state().board);
  const canRotate = createMemo(() => state().rotateTurns > 0);
  const placement = createMemo(() =>
    turnedPlacement(dealtOrientation(state(), puzzle), canRotate() ? quarterTurns() : 0),
  );
  const orientation = createMemo<Orientation>(() => placement().orientation);
  const currentPiece = createMemo(() => {
    const figures = puzzle.pieces[state().pieceIndex]?.figures;
    return figures ? orderedFigures(figures, placement().swapped) : null;
  });
  const eatenNow = createMemo(() => (summary().reservedOver ? (storage.serverToday()?.eaten ?? 0) : eaten(state())));
  const finished = createMemo(() => summary().reservedOver || (state().status !== 'playing' && clearing() === null));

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

  function recordFinish(play: DayPlay, at = Date.now()) {
    const finished = summarize(puzzle, play).finished.length;
    const times = storage.playTimes(day).slice();
    while (times.length < finished) times.push(at);
    storage.setPlayTimes(day, times);
    const server = storage.serverToday();
    const numbers = server?.day === day ? (server.usedNumbers ?? usedNumbers()) : usedNumbers();
    setUsedAt(combinedUsedAt(reserved(), play, server?.day === day ? (server.usedAt ?? []) : [], numbers));
  }

  function commit(action: Action): GameState | null {
    const next = applyAction(state(), puzzle, action);
    if (!next) return null;
    const attempts = dayPlay().length === 0 ? [[]] : dayPlay();
    const play = [...attempts.slice(0, -1), [...attempts.at(-1)!, action]];
    savePlay(play);
    if (next.status !== 'playing') recordFinish(play);
    return next;
  }

  function settleTurn(next: GameState) {
    setClearing(null);
    if (next.status === 'playing') {
      if (!pieceFits(next.board) && next.inventory.chili > 0) events.onStuck?.();
      return;
    }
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

  function applyLimits(limits: {
    lastAttempt: number;
    alreadyComplete: boolean;
    usedAt?: readonly number[];
    usedNumbers?: readonly number[];
    attempts?: number;
  }) {
    const numbers = limits.usedNumbers ?? usedNumbers();
    const base = resolvePlayBase({
      serverLast: limits.lastAttempt,
      localLength: dayPlay().length,
      storedBase: storage.playBase(day),
      serverCount: limits.attempts ?? numbers.length,
      usedNumbers: numbers,
    });
    storage.setPlayBase(day, base);
    setReserved(base);
    setUsedNumbers(numbers);
    setAlreadyComplete(limits.alreadyComplete);
    setUsedAt(combinedUsedAt(base, dayPlay(), limits.usedAt ?? [], numbers));
    const left = availableBalance(combinedUsedAt(base, dayPlay(), limits.usedAt ?? [], numbers));
    const play = dayPlay();
    if (left === 0 && play.length > 0 && play.at(-1)!.length === 0) {
      savePlay(play.slice(0, -1));
    }
  }

  function newAttempt() {
    if (!summary().canRetry) return;
    click('soundOn');
    setQuarterTurns(0);
    setChiliArmed(false);
    savePlay([...dayPlay(), []]);
  }

  function rotate() {
    if (busy()) return;
    if (!canRotate()) {
      setLockNudge(true);
      setTimeout(() => setLockNudge(false), 400);
      say('Estos platos no giran: usa el Giro');
      events.onRotateLocked?.();
      return;
    }
    click('rotate');
    setQuarterTurns((turns) => (turns + 1) % 4);
  }

  function activate(item: 'rotate') {
    if (busy() || !commit({ type: 'activate', item })) return;
    click('soundOn');
    say(`Giro: toca tus platos para girarlos, ${ITEM_TURNS} turnos`);
    events.onActivateRotate?.();
  }

  // Dev panel only: the play stops being valid for the ranking (the server rejects grants).
  function devGrant(item: Item) {
    if (busy() || !commit({ type: 'grant', item })) return;
    click('soundOn');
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
    if (!pieceFits(state().board)) return { text: '¡No entran! Usa una charapita para hacer espacio', tone: 'warn' };
    if (summary().finished.length === 0 && state().turns.length === 0) {
      return { text: 'Toca una casilla', tone: 'info' };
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

    const { orientation: placed, swapped } = placement();
    const next = commit({ type: 'place', cell, orientation: placed, ...(swapped ? { swapped } : {}) });
    if (!next) return reject([cell]);
    setQuarterTurns(0);
    click('place', 'release');
    const turn = next.turns.at(-1)!;
    if (turn.kind === 'place' && turn.cleared.length > 0) {
      play('match');
      comboChime(turn.combo + turn.lines - 1);
    }
    if (turn.kind === 'place' && turn.combo >= 2) events.onCombo?.(turn.combo);
    if (turn.kind === 'place' && turn.reward) events.onReward(turn.reward);
    animate(next, turn);
  }

  if (
    availableBalance(usedAt()) === 0 &&
    dayPlay().length > 0 &&
    dayPlay().at(-1)!.length === 0
  ) {
    savePlay(dayPlay().slice(0, -1));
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
    chiliArmed,
    clearing,
    rejected,
    lockNudge,
    hint,
    currentPiece,
    eaten: eatenNow,
    finished,
    busy,
    newAttempt,
    applyLimits,
    syncWindows,
    rotate,
    activate,
    toggleChili,
    tapCell,
    devGrant,
  };
}

export type DailyGame = ReturnType<typeof createDailyGame>;
