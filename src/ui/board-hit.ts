/** Hit-test a point in the board's content box (origin just inside the padding). */
export function cellAtBoardLocal(
  x: number,
  y: number,
  layout: { cell: number; gap: number; size: number },
): number | null {
  if (layout.cell <= 0 || layout.size <= 0) return null;
  if (x < 0 || y < 0) return null;
  const stride = layout.cell + layout.gap;
  const col = Math.floor(x / stride);
  const row = Math.floor(y / stride);
  if (col < 0 || col >= layout.size || row < 0 || row >= layout.size) return null;
  const localX = x - col * stride;
  const localY = y - row * stride;
  // The gap between cells is nobody's: keep the previous hover instead of jumping.
  if (localX >= layout.cell || localY >= layout.cell) return null;
  return row * layout.size + col;
}
