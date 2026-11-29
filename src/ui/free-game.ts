import { createMemo, createSignal } from 'solid-js';
import {
  type Action,
  applyAction,
  dealtOrientation,
  eaten,
  freePuzzle,
  type GameState,
  initialState,
  type Item,
  ITEM_TURNS,
  type Orientation,
  orderedFigures,
  pieceFits,
  pieceFor,
  randomFreeSeed,
  replay,
  type Turn,
  turnedPlacement,
} from '../engine/game';
import { click, comboChime, play } from '../sound';
import { startFreeRun } from '../api';
import { isFreeNewRecord, replayFinishedFree } from '../free-sync';
import { type FreeBest, type FreeRun, storage } from '../storage';
import { CLEAR_ANIMATION_MS } from './daily-game';
import type { HintMessage, PlayableGame } from './game-controller';

export type FreeRunEnd = {
  seed: number;
  actions: readonly Action[];
  state: GameState;
  previousBest: number | null;
  isNewRecord: boolean;
  ticket?: string;
};

function restoreFreeRun(): { run: FreeRun; state: GameState } {
  const saved = storage.freeRun();
  if (saved) {
    const state = replay(freePuzzle(saved.seed), saved.actions);
    if (state) return { run: saved, state };
  }
  const fresh: FreeRun = { seed: randomFreeSeed(), actions: [] };
  storage.setFreeRun(fresh);
  return { run: fresh, state: initialState() };
}

export function createFreeGame(events: {
  onRunEnd: (result: FreeRunEnd) => void;
  onStuck?: () => void;
  onRotateLocked?: () => void;
  onActivateRotate?: () => void;
}) {
  const initial = restoreFreeRun();
  let latestRun: FreeRun = initial.run;
  let latestState: GameState = initial.state;
  const [run, setRun] = createSignal<FreeRun>(initial.run);
  const [state, setState] = createSignal<GameState>(initial.state);
  const restoredBest = (() => {
    const finished = replayFinishedFree(initial.run);
    const current = storage.freeBest();
    if (!finished) return current;
    if (current && finished.eaten <= current.eaten) return current;
    const next = { eaten: finished.eaten, pieces: finished.pieces };
    storage.setFreeBest(next);
    return next;
  })();
  const [best, setBest] = createSignal<FreeBest | null>(restoredBest);
  const [lastRecordBefore, setLastRecordBefore] = createSignal<number | null>(null);
  const [lastWasNewRecord, setLastWasNewRecord] = createSignal(false);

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

  const puzzle = createMemo(() => freePuzzle(run().seed));
  const board = createMemo(() => clearing()?.boardBeforeClear ?? state().board);
  const canRotate = createMemo(() => state().rotateTurns > 0);
  const placement = createMemo(() =>
    turnedPlacement(dealtOrientation(state(), puzzle()), canRotate() ? quarterTurns() : 0),
  );
  const orientation = createMemo<Orientation>(() => placement().orientation);
  const currentPiece = createMemo(() => {
    const figures = pieceFor(puzzle(), state().pieceIndex)?.figures;
    return figures ? orderedFigures(figures, placement().swapped) : null;
  });
  const eatenNow = createMemo(() => eaten(state()));
  const finished = createMemo(() => state().status !== 'playing' && clearing() === null);
  const busy = () => clearing() !== null || state().status !== 'playing' || latestState.status !== 'playing';

  function attachTicket(seed: number, ticket: string) {
    if (latestRun.seed !== seed || latestRun.ticket) return;
    const updated: FreeRun = { ...latestRun, ticket };
    latestRun = updated;
    setRun(updated);
    storage.setFreeRun(updated);
  }

  async function requestTicketIfNeeded() {
    const current = latestRun;
    if (current.ticket || current.actions.length > 0) return;
    try {
      const { ticket } = await startFreeRun(storage.playerId(), current.seed);
      attachTicket(current.seed, ticket);
    } catch {
      // Play without a ticket; a finish stays on this phone and does not enter the ranking.
    }
  }

  void requestTicketIfNeeded();

  function reject(cells: readonly number[]) {
    click('invalid');
    setRejected(cells);
    setTimeout(() => setRejected([]), 400);
  }

  function updateBest(patch: Partial<FreeBest> & { eaten?: number }) {
    const current = best();
    const nextEaten = Math.max(current?.eaten ?? 0, patch.eaten ?? 0);
    const next: FreeBest = {
      eaten: nextEaten,
      pieces: patch.eaten !== undefined && patch.eaten >= (current?.eaten ?? 0)
        ? (patch.pieces ?? current?.pieces ?? 0)
        : (current?.pieces ?? patch.pieces ?? 0),
      ...(patch.rank !== undefined
        ? { rank: patch.rank, total: patch.total ?? patch.rank }
        : current?.rank !== undefined
          ? { rank: current.rank, total: current.total }
          : {}),
    };
    setBest(next);
    storage.setFreeBest(next);
  }

  function commit(action: Action): { state: GameState; run: FreeRun } | null {
    const next = applyAction(latestState, freePuzzle(latestRun.seed), action);
    if (!next) return null;
    const updatedRun: FreeRun = {
      seed: latestRun.seed,
      actions: [...latestRun.actions, action],
      ...(latestRun.ticket ? { ticket: latestRun.ticket } : {}),
    };
    latestRun = updatedRun;
    latestState = next;
    setRun(updatedRun);
    setState(next);
    storage.setFreeRun(updatedRun);
    return { state: next, run: updatedRun };
  }

  function settleTurn(next: GameState, finishedRun: FreeRun) {
    setClearing(null);
    if (next.status === 'playing') {
      if (!pieceFits(next.board) && next.inventory.chili > 0) events.onStuck?.();
      return;
    }
    play('lose');
    const score = eaten(next);
    const prev = best()?.eaten ?? null;
    const isNewRecord = isFreeNewRecord(prev, score);
    setLastRecordBefore(prev);
    setLastWasNewRecord(isNewRecord);
    if (prev === null || score > prev) {
      updateBest({ eaten: score, pieces: next.pieceIndex });
    }
    events.onRunEnd({
      seed: finishedRun.seed,
      actions: finishedRun.actions,
      state: next,
      previousBest: prev,
      isNewRecord,
      ...(finishedRun.ticket ? { ticket: finishedRun.ticket } : {}),
    });
  }

  function animate(next: GameState, turn: Turn, finishedRun: FreeRun) {
    if (turn.cleared.length === 0) {
      settleTurn(next, finishedRun);
      return;
    }
    setClearing(turn);
    setTimeout(() => settleTurn(next, finishedRun), CLEAR_ANIMATION_MS);
  }

  function newRun() {
    click('soundOn');
    clearTimeout(flashTimer);
    setFlash(null);
    setQuarterTurns(0);
    setChiliArmed(false);
    setClearing(null);
    setLastRecordBefore(null);
    setLastWasNewRecord(false);
    const fresh: FreeRun = { seed: randomFreeSeed(), actions: [] };
    const freshState = initialState();
    latestRun = fresh;
    latestState = freshState;
    setRun(fresh);
    setState(freshState);
    storage.setFreeRun(fresh);
    void requestTicketIfNeeded();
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

  function devGrant(item: Item) {
    if (busy() || !commit({ type: 'grant', item })) return;
    click('soundOn');
  }

  function toggleChili() {
    if (busy() || state().inventory.chili === 0) return;
    click(chiliArmed() ? 'ui' : 'rotate');
    setChiliArmed(!chiliArmed());
  }

  const hint = createMemo<HintMessage>(() => {
    if (state().status !== 'playing') return null;
    if (chiliArmed()) return { text: 'Toca dónde quemar (3×3) o cancela abajo', tone: 'chili' };
    const message = flash();
    if (message) return { text: message, tone: 'info' };
    if (!pieceFits(state().board)) return { text: '¡No entran! Usa una charapita para hacer espacio', tone: 'warn' };
    if (state().turns.length === 0) return { text: 'Sin combos ni límite · come todos los que puedas', tone: 'info' };
    return null;
  });

  function tapCell(cell: number) {
    if (busy()) return;
    if (chiliArmed()) {
      const committed = commit({ type: 'chili', cell });
      if (!committed) return reject([cell]);
      setChiliArmed(false);
      play('match', 0.7);
      animate(committed.state, committed.state.turns.at(-1)!, committed.run);
      return;
    }

    const { orientation: placed, swapped } = placement();
    const committed = commit({ type: 'place', cell, orientation: placed, ...(swapped ? { swapped } : {}) });
    if (!committed) return reject([cell]);
    setQuarterTurns(0);
    click('place', 'release');
    const turn = committed.state.turns.at(-1)!;
    if (turn.kind === 'place' && turn.cleared.length > 0) {
      play('match');
      if (turn.lines > 1) comboChime(turn.lines);
    }
    animate(committed.state, turn, committed.run);
  }

  const controller = {
    run,
    puzzle,
    best,
    lastRecordBefore,
    lastWasNewRecord,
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
    newRun,
    updateBest,
    rotate,
    activate,
    toggleChili,
    tapCell,
    devGrant,
  } satisfies PlayableGame & Record<string, unknown>;

  return controller;
}

export type FreeGame = ReturnType<typeof createFreeGame>;
