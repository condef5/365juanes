import type { Accessor } from 'solid-js';
import type { Board, Figure, GameState, Item, Orientation, Turn } from '../engine/game';

export type HintMessage = { text: string; tone: 'info' | 'warn' | 'chili' } | null;

/** Shared surface consumed by Board, Hint, Dock and DevPanel for both daily and free modes. */
export type PlayableGame = {
  readonly state: Accessor<GameState>;
  readonly board: Accessor<Board>;
  readonly orientation: Accessor<Orientation>;
  readonly canRotate: Accessor<boolean>;
  readonly chiliArmed: Accessor<boolean>;
  readonly clearing: Accessor<Turn | null>;
  readonly rejected: Accessor<readonly number[]>;
  readonly lockNudge: Accessor<boolean>;
  readonly hint: Accessor<HintMessage>;
  readonly currentPiece: Accessor<readonly [Figure, Figure] | null>;
  readonly eaten: Accessor<number>;
  readonly finished: Accessor<boolean>;
  readonly busy: () => boolean;
  readonly rotate: () => void;
  readonly activate: (item: 'rotate') => void;
  readonly toggleChili: () => void;
  readonly tapCell: (cell: number) => void;
  readonly devGrant: (item: Item) => void;
};
