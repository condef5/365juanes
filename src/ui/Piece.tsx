import type { Figure, Orientation } from '../engine/game';
import { spriteStyle } from './sprite';

export function Piece(props: { piece: readonly [Figure, Figure]; orientation: Orientation; size: string }) {
  return (
    <div
      class="flex gap-1 transition-transform"
      style={{ 'flex-direction': props.orientation === 'horizontal' ? 'row' : 'column' }}
    >
      <div class="sprite" style={{ ...spriteStyle(props.piece[0]), width: props.size, height: props.size }} />
      <div class="sprite" style={{ ...spriteStyle(props.piece[1]), width: props.size, height: props.size }} />
    </div>
  );
}
