import { describe, expect, test } from 'bun:test';
import { dayLabel, dayNumber, msUntilNextDay } from './day';
import {
  type Action,
  applyAction,
  BOARD_SIZE,
  type Board,
  chiliArea,
  dealtOrientation,
  eaten,
  type Figure,
  findMatches,
  freePuzzle,
  initialState,
  ITEM_TURNS,
  MAX_PIECES,
  type Orientation,
  type Piece,
  pieceFor,
  POT_SIZE,
  type Puzzle,
  placementCells,
  puzzleFor,
  replay,
  STARTING_KIT,
  turnedPlacement,
} from './game';

const at = (row: number, col: number) => row * BOARD_SIZE + col;
const piece = (a: Figure, b: Figure, orientation: Orientation = 'horizontal'): Piece => ({
  figures: [a, b],
  orientation,
});
const puzzleOf = (...pieces: Piece[]): Puzzle => ({ day: 1, pieces });
const h = (cell: number): Action => ({ type: 'place', cell, orientation: 'horizontal' });
const v = (cell: number): Action => ({ type: 'place', cell, orientation: 'vertical' });

describe('puzzleFor', () => {
  test('gives everyone the same pieces and orientations on the same day', () => {
    expect(puzzleFor(12)).toEqual(puzzleFor(12));
    expect(puzzleFor(12).pieces).not.toEqual(puzzleFor(13).pieces);
  });
});

describe('placementCells', () => {
  test('flips a piece back onto the board at the right and bottom edges', () => {
    expect(placementCells(at(0, 5), 'horizontal')).toEqual([at(0, 4), at(0, 5)]);
    expect(placementCells(at(5, 0), 'vertical')).toEqual([at(4, 0), at(5, 0)]);
    expect(placementCells(36, 'vertical')).toBeNull();
  });
});

describe('findMatches', () => {
  test('finds three or more in a row and in a column', () => {
    const board: (Figure | null)[] = Array(36).fill(null);
    board[at(0, 0)] = board[at(0, 1)] = board[at(0, 2)] = board[at(0, 3)] = 1;
    board[at(1, 5)] = board[at(2, 5)] = board[at(3, 5)] = 2;
    expect(findMatches(board)).toEqual({
      cells: [at(0, 0), at(0, 1), at(0, 2), at(0, 3), at(1, 5), at(2, 5), at(3, 5)],
      lines: 2,
    });
  });

  test('ignores pairs and empty runs', () => {
    const board: Board = Array(36).fill(null).map((_, i) => (i < 2 ? 3 : null));
    expect(findMatches(board)).toEqual({ cells: [], lines: 0 });
  });
});

describe('placing pieces', () => {
  test('starts with the full pot and the daily kit', () => {
    expect(initialState().remaining).toBe(POT_SIZE);
    expect(initialState().inventory).toEqual(STARTING_KIT);
  });

  test('only accepts the dealt orientation without a rotate item', () => {
    const puzzle = puzzleOf(piece(0, 1, 'vertical'), piece(2, 3));
    expect(applyAction(initialState(), puzzle, h(0))).toBeNull();
    expect(applyAction(initialState(), puzzle, v(0))).not.toBeNull();
  });

  test('accepts either orientation for the next turns after activating rotate', () => {
    const puzzle = puzzleOf(...Array.from({ length: 8 }, () => piece(0, 1, 'vertical')));
    let state = applyAction(initialState(), puzzle, { type: 'activate', item: 'rotate' })!;
    expect(state.inventory.rotate).toBe(0);
    expect(state.rotateTurns).toBe(ITEM_TURNS);
    state = applyAction(state, puzzle, h(0))!;
    expect(state.rotateTurns).toBe(ITEM_TURNS - 1);
    expect(applyAction(state, puzzle, { type: 'activate', item: 'rotate' })).toBeNull();
  });

  test('turns the piece when its dealt orientation fits nowhere', () => {
    const board: (Figure | null)[] = Array(36).fill(null);
    for (let i = 0; i < 36; i++) if (i % 2 === 1) board[i] = ((i % 4) + Math.floor(i / 6)) % 4 as Figure;
    const state = { ...initialState(), board };
    expect(dealtOrientation(state, puzzleOf(piece(0, 1, 'horizontal')))).toBe('vertical');
  });

  test('eats cleared foods from the pot', () => {
    const puzzle = puzzleOf(piece(0, 0), piece(0, 1), piece(2, 3));
    const state = replay(puzzle, [h(at(0, 0)), h(at(0, 2))])!;
    expect(state.turns.at(-1)).toMatchObject({ kind: 'place', cleared: [0, 1, 2] });
    expect(state.remaining).toBe(POT_SIZE - 3);
  });

  test('counts back-to-back clears as a combo and resets it on a miss', () => {
    const puzzle = puzzleOf(piece(0, 0), piece(2, 2), piece(0, 1), piece(2, 3), piece(3, 3));
    let state = replay(puzzle, [h(at(0, 0)), h(at(2, 0)), h(at(0, 2)), h(at(2, 2))])!;
    expect(state.combo).toBe(2);
    state = applyAction(state, puzzle, h(at(4, 0)))!;
    expect(state.combo).toBe(0);
    expect(state.bestCombo).toBe(2);
  });

  test('clears a row and a column with one piece', () => {
    const puzzle = puzzleOf(piece(1, 1), piece(1, 1, 'vertical'), piece(1, 1, 'vertical'), piece(0, 2));
    const state = replay(puzzle, [h(at(0, 1)), v(at(2, 0)), v(at(0, 0))])!;
    expect(state.turns.at(-1)).toMatchObject({ lines: 2 });
    expect(state.remaining).toBe(POT_SIZE - 6);
  });

  test('awards an item on every fifth consecutive clear', () => {
    const rows: Figure[] = [0, 1, 2, 3, 0];
    const puzzle = puzzleOf(
      ...rows.map((f) => piece(f, f)),
      ...rows.map((f) => piece(f, ((f + 1) % 4) as Figure)),
    );
    const state = replay(puzzle, [...rows.map((_, r) => h(at(r, 0))), ...rows.map((_, r) => h(at(r, 2)))])!;
    expect(state.combo).toBe(5);
    expect(state.turns.at(-1)).toMatchObject({ kind: 'place', reward: expect.any(String) });
    const items = state.inventory.chili + state.inventory.rotate;
    expect(items).toBe(STARTING_KIT.chili + STARTING_KIT.rotate + 1);
  });
});

describe('items', () => {
  test('a chili burns the 3x3 area around a cell without eating what was there', () => {
    expect(chiliArea(at(0, 0))).toEqual([at(0, 0), at(0, 1), at(1, 0), at(1, 1)]);
    const puzzle = puzzleOf(piece(0, 1), piece(2, 3));
    let state = applyAction(initialState(), puzzle, h(at(0, 0)))!;
    state = applyAction(state, puzzle, { type: 'chili', cell: at(1, 1) })!;
    expect(state.board.every((c) => c === null)).toBe(true);
    expect(state.remaining).toBe(POT_SIZE);
    expect(state.inventory.chili).toBe(STARTING_KIT.chili - 1);
    expect(state.pieceIndex).toBe(1);
  });

  test('burning dishes does not empty the pot', () => {
    const puzzle = puzzleOf(piece(0, 1), piece(2, 3));
    const nearlyDone = { ...initialState(), remaining: 2 };
    let state = applyAction(nearlyDone, puzzle, h(at(0, 0)))!;
    expect(state.remaining).toBe(2);
    state = applyAction(state, puzzle, { type: 'chili', cell: at(1, 1) })!;
    expect(state.board.every((c) => c === null)).toBe(true);
    expect(state.remaining).toBe(2);
    expect(state.status).toBe('playing');
  });

  test('a chili on an empty area is rejected and not spent', () => {
    expect(applyAction(initialState(), puzzleOf(piece(0, 1)), { type: 'chili', cell: 0 })).toBeNull();
  });

  test('four Giro taps go through every turn and back', () => {
    expect([0, 1, 2, 3, 4].map((t) => turnedPlacement('horizontal', t))).toEqual([
      { orientation: 'horizontal', swapped: false },
      { orientation: 'vertical', swapped: false },
      { orientation: 'horizontal', swapped: true },
      { orientation: 'vertical', swapped: true },
      { orientation: 'horizontal', swapped: false },
    ]);
    expect(turnedPlacement('vertical', 1)).toEqual({ orientation: 'horizontal', swapped: true });
  });

  test('a swapped piece lands in reverse order, only with the Giro', () => {
    const puzzle = puzzleOf(piece(0, 1), piece(0, 1));
    const swap: Action = { type: 'place', cell: at(0, 0), orientation: 'horizontal', swapped: true };
    expect(applyAction(initialState(), puzzle, swap)).toBeNull();
    const turned = applyAction(applyAction(initialState(), puzzle, { type: 'activate', item: 'rotate' })!, puzzle, swap)!;
    expect([turned.board[at(0, 0)], turned.board[at(0, 1)]]).toEqual([1, 0]);
  });

  test('rotate lasts five placements', () => {
    const puzzle = puzzleOf(...Array.from({ length: 6 }, (_, i) => piece((i % 4) as Figure, ((i + 1) % 4) as Figure)));
    let state = applyAction(initialState(), puzzle, { type: 'activate', item: 'rotate' })!;
    for (let i = 0; i < 5; i++) state = applyAction(state, puzzle, h(at(i, 0)))!;
    expect(state.rotateTurns).toBe(0);
  });
});

describe('ending', () => {
  test('stays playing while a chili can free a full board, then blocks', () => {
    const pieces: Piece[] = Array.from({ length: 18 }, (_, i) => {
      const row = Math.floor(i / 3);
      const a = ((row % 2) * 2) as Figure;
      const b = ((row % 2) * 2 + 1) as Figure;
      return piece(i % 3 === 1 ? b : a, i % 3 === 1 ? a : b);
    });
    pieces.push(piece(0, 0), piece(0, 0));
    const fill = Array.from({ length: 18 }, (_, i) => h(Math.floor(i / 3) * 6 + (i % 3) * 2));
    const full = replay(puzzleOf(...pieces), fill)!;
    expect(full.status).toBe('playing');

    const noChili = replay(puzzleOf(...pieces), [...fill])!;
    const drained = { ...noChili, inventory: { ...noChili.inventory, chili: 0 } };
    expect(applyAction(drained, puzzleOf(...pieces), { type: 'activate', item: 'rotate' })!.status).toBe('blocked');
  });

  test('emptying the pot completes the attempt', () => {
    const puzzle = puzzleOf(piece(0, 0), piece(0, 1), piece(2, 3));
    const nearlyDone = { ...initialState(), remaining: 3 };
    let state = applyAction(nearlyDone, puzzle, h(at(0, 0)))!;
    state = applyAction(state, puzzle, h(at(0, 2)))!;
    expect(state.status).toBe('complete');
    expect(state.remaining).toBe(0);
  });
});

describe('replay', () => {
  test('rebuilds the same state from the same actions and rejects illegal ones', () => {
    const puzzle = puzzleFor(3);
    const first = puzzle.pieces[0]!.orientation;
    const actions: Action[] = [{ type: 'place', cell: 0, orientation: first }];
    expect(replay(puzzle, actions)).toEqual(replay(puzzle, actions));
    expect(replay(puzzle, [...actions, ...actions])).toBeNull();
  });

  test('keepTurns: false matches full replay state except empty turns list', () => {
    const puzzle = puzzleFor(7);
    const actions: Action[] = [];
    let state = initialState();
    for (let i = 0; i < 10 && state.status === 'playing'; i++) {
      const orientation = dealtOrientation(state, puzzle);
      let placed = false;
      for (let cell = 0; cell < 36; cell++) {
        const action: Action = { type: 'place', cell, orientation };
        const next = applyAction(state, puzzle, action);
        if (next) {
          actions.push(action);
          state = next;
          placed = true;
          break;
        }
      }
      if (!placed) break;
    }
    const full = replay(puzzle, actions)!;
    const fast = replay(puzzle, actions, { keepTurns: false })!;
    expect(fast.turns).toEqual([]);
    expect({ ...fast, turns: full.turns }).toEqual(full);
  });
});

describe('free mode', () => {
  test('freePuzzle generates deterministic pieces past MAX_PIECES', () => {
    const a = freePuzzle(42);
    const b = freePuzzle(42);
    const other = freePuzzle(43);
    expect(pieceFor(a, 0)).toEqual(pieceFor(b, 0));
    expect(pieceFor(a, MAX_PIECES + 500)).toEqual(pieceFor(b, MAX_PIECES + 500));
    expect(pieceFor(a, MAX_PIECES + 500)).toBeDefined();
    expect(Array.from({ length: 10 }, (_, i) => pieceFor(a, i))).not.toEqual(
      Array.from({ length: 10 }, (_, i) => pieceFor(other, i)),
    );
  });

  test('free mode has no combos and awards no extra items on consecutive clears', () => {
    const puzzle: Puzzle = {
      day: 1,
      pieces: [],
      pieceAt: () => piece(0, 0),
      goal: null,
      combos: false,
    };
    let state = initialState();
    // Place two [0, 0] horizontally on row 0 -> clears 4, then repeat 5 times.
    for (let i = 0; i < 6; i++) {
      state = applyAction(state, puzzle, h(at(0, 0)))!;
      state = applyAction(state, puzzle, h(at(0, 2)))!;
      expect(state.combo).toBe(0);
      expect(state.bestCombo).toBe(0);
    }
    expect(state.inventory).toEqual(STARTING_KIT);
    expect(eaten(state)).toBe(24);
  });

  test('free mode keeps playing past 365 juanes without completing', () => {
    const puzzle: Puzzle = {
      day: 1,
      pieces: [],
      pieceAt: () => piece(0, 0),
      goal: null,
      combos: false,
    };
    const almost365 = { ...initialState(), remaining: 2 };
    let state = applyAction(almost365, puzzle, h(at(0, 0)))!;
    state = applyAction(state, puzzle, h(at(0, 2)))!;
    expect(state.status).toBe('playing');
    expect(eaten(state)).toBe(POT_SIZE + 2);
  });
});

describe('dayLabel', () => {
  test('names the date of each challenge', () => {
    expect(dayLabel(1)).toBe('25 nov');
    expect(dayLabel(2)).toBe('26 nov');
    expect(dayLabel(7)).toBe('1 dic');
  });
});

describe('dayNumber', () => {
  test('starts at 1 on launch day in Lima and rolls over at Lima midnight', () => {
    const launchMidnightLima = Date.UTC(2026, 10, 25, 5);
    expect(dayNumber(launchMidnightLima)).toBe(1);
    expect(dayNumber(launchMidnightLima - 1)).toBe(0);
    expect(dayNumber(launchMidnightLima + 86_400_000)).toBe(2);
    expect(msUntilNextDay(launchMidnightLima + 1000)).toBe(86_400_000 - 1000);
  });
});
