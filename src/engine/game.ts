export const BOARD_SIZE = 6;
export const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;
export const POT_SIZE = 365;
export const MAX_PIECES = 1000;
export const MAX_FREE_ACTIONS = 10_000;
export const MIN_MATCH = 3;
export const ITEM_TURNS = 5;
export const REWARD_EVERY_COMBO = 5;

export const FIGURES = ['patarashca', 'inchicapi', 'juane', 'tacacho'] as const;
export type Figure = 0 | 1 | 2 | 3;
export type Cell = Figure | null;
export type Board = readonly Cell[];
export type Orientation = 'horizontal' | 'vertical';
export type Piece = { readonly figures: readonly [Figure, Figure]; readonly orientation: Orientation };

export const ITEMS = ['chili', 'rotate'] as const;
export type Item = (typeof ITEMS)[number];
export type Inventory = Readonly<Record<Item, number>>;
export const STARTING_KIT: Inventory = { chili: 2, rotate: 1 };

export type Action =
  // `swapped` puts the second dish first: the 180° and 270° turns. Only allowed while the Giro is active.
  | { readonly type: 'place'; readonly cell: number; readonly orientation: Orientation; readonly swapped?: boolean }
  | { readonly type: 'chili'; readonly cell: number }
  | { readonly type: 'activate'; readonly item: 'rotate' }
  // Dev panel only: adds an ayuda. The server never accepts it, so a play that used it can't reach the ranking.
  | { readonly type: 'grant'; readonly item: Item };

export type Turn =
  | {
      readonly kind: 'place';
      readonly cells: readonly number[];
      readonly boardBeforeClear: Board;
      readonly cleared: readonly number[];
      readonly lines: number;
      readonly combo: number;
      readonly reward: Item | null;
    }
  | { readonly kind: 'chili'; readonly cells: readonly number[]; readonly boardBeforeClear: Board; readonly cleared: readonly number[] };

export type Status = 'playing' | 'complete' | 'blocked';

export type GameState = {
  readonly board: Board;
  readonly pieceIndex: number;
  readonly remaining: number;
  readonly combo: number;
  readonly bestCombo: number;
  readonly inventory: Inventory;
  readonly rotateTurns: number;
  readonly turns: readonly Turn[];
  readonly status: Status;
};

export type Puzzle = {
  readonly day: number;
  readonly pieces: readonly Piece[];
  /** Endless mode generates pieces on demand by index instead of capping at `pieces.length`. */
  readonly pieceAt?: (index: number) => Piece;
  /** Target juanes to complete the game; `null` for endless free mode (ends only when blocked). */
  readonly goal?: number | null;
  /** Whether back-to-back clears count as combos and award items every 5 clears (defaults to true). */
  readonly combos?: boolean;
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function puzzleFor(day: number): Puzzle {
  const random = mulberry32(day * 2654435761);
  const figure = () => Math.floor(random() * FIGURES.length) as Figure;
  const pieces = Array.from({ length: MAX_PIECES }, (): Piece => ({
    figures: [figure(), figure()],
    orientation: random() < 0.5 ? 'horizontal' : 'vertical',
  }));
  return { day, pieces };
}

export function freePieceAt(seed: number, index: number): Piece {
  const random = mulberry32(((seed >>> 0) ^ Math.imul(index + 1, 2654435761)) >>> 0);
  const figure = () => Math.floor(random() * FIGURES.length) as Figure;
  return {
    figures: [figure(), figure()],
    orientation: random() < 0.5 ? 'horizontal' : 'vertical',
  };
}

export function freePuzzle(seed: number): Puzzle {
  const normalized = seed >>> 0;
  return {
    day: normalized,
    pieces: [],
    pieceAt: (index) => freePieceAt(normalized, index),
    goal: null,
    combos: false,
  };
}

export function randomFreeSeed(): number {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return (bytes[0]! % 0x7fffffff) + 1;
}

export function pieceFor(puzzle: Puzzle, index: number): Piece | undefined {
  return puzzle.pieceAt ? puzzle.pieceAt(index) : puzzle.pieces[index];
}

function rewardFor(day: number, turnNumber: number): Item {
  const random = mulberry32((day * 7919) ^ (turnNumber * 104729));
  return ITEMS[Math.floor(random() * ITEMS.length)]!;
}

export function initialState(): GameState {
  return {
    board: Array.from({ length: CELL_COUNT }, () => null),
    pieceIndex: 0,
    remaining: POT_SIZE,
    combo: 0,
    bestCombo: 0,
    inventory: STARTING_KIT,
    rotateTurns: 0,
    turns: [],
    status: 'playing',
  };
}

// Mirrors the original game: a piece hovering the last row/column flips back onto the board.
export function placementCells(cell: number, orientation: Orientation): readonly [number, number] | null {
  if (!Number.isInteger(cell) || cell < 0 || cell >= CELL_COUNT) return null;
  const row = Math.floor(cell / BOARD_SIZE);
  const col = cell % BOARD_SIZE;
  if (orientation === 'horizontal') {
    return col === BOARD_SIZE - 1 ? [cell - 1, cell] : [cell, cell + 1];
  }
  return row === BOARD_SIZE - 1 ? [cell - BOARD_SIZE, cell] : [cell, cell + BOARD_SIZE];
}

export function canPlace(board: Board, cell: number, orientation: Orientation): boolean {
  const cells = placementCells(cell, orientation);
  return cells !== null && board[cells[0]] === null && board[cells[1]] === null;
}

function fitsSomewhere(board: Board, orientation: Orientation): boolean {
  for (let cell = 0; cell < CELL_COUNT; cell++) if (canPlace(board, cell, orientation)) return true;
  return false;
}

export function pieceFits(board: Board): boolean {
  return fitsSomewhere(board, 'horizontal') || fitsSomewhere(board, 'vertical');
}

const flip = (o: Orientation): Orientation => (o === 'horizontal' ? 'vertical' : 'horizontal');

// The piece arrives in its seeded orientation, turned only when that one no longer fits, as in the original.
export function dealtOrientation(state: GameState, puzzle: Puzzle): Orientation {
  const preferred = pieceFor(puzzle, state.pieceIndex)?.orientation ?? 'horizontal';
  return fitsSomewhere(state.board, preferred) ? preferred : flip(preferred);
}

// A Giro turns the piece a quarter clockwise each tap: [a b] → a over b → [b a] → b over a → back to the start.
export function turnedPlacement(dealt: Orientation, quarterTurns: number): { orientation: Orientation; swapped: boolean } {
  const index = ((dealt === 'horizontal' ? 0 : 1) + quarterTurns) % 4;
  return { orientation: index % 2 === 0 ? 'horizontal' : 'vertical', swapped: index >= 2 };
}

export function orderedFigures(figures: readonly [Figure, Figure], swapped: boolean): readonly [Figure, Figure] {
  return swapped ? [figures[1], figures[0]] : figures;
}

export function chiliArea(cell: number): number[] {
  const row = Math.floor(cell / BOARD_SIZE);
  const col = cell % BOARD_SIZE;
  const area: number[] = [];
  for (let r = row - 1; r <= row + 1; r++) {
    for (let c = col - 1; c <= col + 1; c++) {
      if (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE) area.push(r * BOARD_SIZE + c);
    }
  }
  return area;
}

const LINES: readonly (readonly number[])[] = [
  ...Array.from({ length: BOARD_SIZE }, (_, row) =>
    Array.from({ length: BOARD_SIZE }, (_, col) => row * BOARD_SIZE + col),
  ),
  ...Array.from({ length: BOARD_SIZE }, (_, col) =>
    Array.from({ length: BOARD_SIZE }, (_, row) => row * BOARD_SIZE + col),
  ),
];

export function findMatches(board: Board): { cells: number[]; lines: number } {
  const matched = new Set<number>();
  let lines = 0;
  for (const line of LINES) {
    let start = 0;
    for (let i = 1; i <= line.length; i++) {
      const runFigure = board[line[start]!];
      if (i < line.length && board[line[i]!] === runFigure) continue;
      if (runFigure !== null && i - start >= MIN_MATCH) {
        lines++;
        for (let j = start; j < i; j++) matched.add(line[j]!);
      }
      start = i;
    }
  }
  return { cells: [...matched].sort((a, b) => a - b), lines };
}

function settle(state: GameState, puzzle: Puzzle): GameState {
  const goal = puzzle.goal === undefined ? POT_SIZE : puzzle.goal;
  if (goal !== null && POT_SIZE - state.remaining >= goal) {
    return { ...state, remaining: Math.max(0, POT_SIZE - goal), status: 'complete' };
  }
  if (!pieceFor(puzzle, state.pieceIndex)) return { ...state, status: 'blocked' };
  const stuck = !pieceFits(state.board);
  return { ...state, status: stuck && state.inventory.chili === 0 ? 'blocked' : 'playing' };
}

function place(
  state: GameState,
  puzzle: Puzzle,
  cell: number,
  orientation: Orientation,
  swapped: boolean,
  keepTurns: boolean,
  turnNumber: number,
): GameState | null {
  const piece = pieceFor(puzzle, state.pieceIndex);
  if (!piece) return null;
  if (state.rotateTurns === 0 && (swapped || orientation !== dealtOrientation(state, puzzle))) return null;
  const cells = placementCells(cell, orientation);
  if (!cells || state.board[cells[0]] !== null || state.board[cells[1]] !== null) return null;

  const figures = orderedFigures(piece.figures, swapped);
  const boardBeforeClear = [...state.board];
  boardBeforeClear[cells[0]] = figures[0];
  boardBeforeClear[cells[1]] = figures[1];

  const { cells: cleared, lines } = findMatches(boardBeforeClear);
  const board = [...boardBeforeClear];
  for (const c of cleared) board[c] = null;

  const combosEnabled = puzzle.combos !== false;
  const combo = combosEnabled && cleared.length > 0 ? state.combo + 1 : 0;
  const reward =
    combosEnabled && combo > 0 && combo % REWARD_EVERY_COMBO === 0 ? rewardFor(puzzle.day, turnNumber) : null;

  return {
    ...state,
    board,
    pieceIndex: state.pieceIndex + 1,
    remaining: state.remaining - cleared.length,
    combo,
    bestCombo: Math.max(state.bestCombo, combo),
    inventory: reward ? { ...state.inventory, [reward]: state.inventory[reward] + 1 } : state.inventory,
    rotateTurns: Math.max(0, state.rotateTurns - 1),
    turns: keepTurns
      ? [...state.turns, { kind: 'place', cells, boardBeforeClear, cleared, lines, combo, reward }]
      : state.turns,
  };
}

function burn(state: GameState, cell: number, keepTurns: boolean): GameState | null {
  if (state.inventory.chili === 0 || !Number.isInteger(cell) || cell < 0 || cell >= CELL_COUNT) return null;
  const cells = chiliArea(cell);
  const cleared = cells.filter((c) => state.board[c] !== null);
  if (cleared.length === 0) return null;
  const board = [...state.board];
  for (const c of cleared) board[c] = null;
  // Burns only clear space; line clears are what count as eaten.
  return {
    ...state,
    board,
    inventory: { ...state.inventory, chili: state.inventory.chili - 1 },
    turns: keepTurns
      ? [...state.turns, { kind: 'chili', cells, boardBeforeClear: state.board, cleared }]
      : state.turns,
  };
}

function activate(state: GameState, item: 'rotate'): GameState | null {
  if (state.inventory[item] === 0) return null;
  const inventory = { ...state.inventory, [item]: state.inventory[item] - 1 };
  return { ...state, inventory, rotateTurns: state.rotateTurns + ITEM_TURNS };
}

function step(
  state: GameState,
  puzzle: Puzzle,
  action: Action,
  keepTurns: boolean,
  turnNumber: number,
): GameState | null {
  if (state.status !== 'playing') return null;
  const next =
    action.type === 'place'
      ? place(state, puzzle, action.cell, action.orientation, action.swapped === true, keepTurns, turnNumber)
      : action.type === 'chili'
        ? burn(state, action.cell, keepTurns)
        : action.type === 'activate'
          ? activate(state, action.item)
          : { ...state, inventory: { ...state.inventory, [action.item]: state.inventory[action.item] + 1 } };
  return next && settle(next, puzzle);
}

export function applyAction(state: GameState, puzzle: Puzzle, action: Action): GameState | null {
  return step(state, puzzle, action, true, state.turns.length + 1);
}

export const eaten = (state: GameState) => POT_SIZE - state.remaining;

export function replay(
  puzzle: Puzzle,
  actions: readonly Action[],
  options?: { keepTurns?: boolean },
): GameState | null {
  const keepTurns = options?.keepTurns ?? true;
  let state = initialState();
  let turnNumber = 0;
  for (const action of actions) {
    if (action.type === 'place' || action.type === 'chili') turnNumber += 1;
    const next = step(state, puzzle, action, keepTurns, turnNumber);
    if (!next) return null;
    state = next;
  }
  return state;
}
