import type { Figure, Orientation } from '../engine/game';

export function Piece(props: { piece: readonly [Figure, Figure]; orientation: Orientation; size: string }) {
  return (
    <div
      class="flex gap-1 transition-transform"
      style={{ 'flex-direction': props.orientation === 'horizontal' ? 'row' : 'column' }}
    >
      <div class="sprite scale-[1.18]" style={{ '--figure': props.piece[0], width: props.size, height: props.size }} />
      <div class="sprite scale-[1.18]" style={{ '--figure': props.piece[1], width: props.size, height: props.size }} />
    </div>
  );
}
