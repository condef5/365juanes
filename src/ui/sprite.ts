import type { Figure } from '../engine/game';

// Only used by the DEV skin-old.webp: each frame is 200px; the art inside is 146, 126, 150 and 130px at its widest
// (measured with `magick ... -trim`). Scaling to a shared 164px makes every dish read the same size.
const SCALE: Record<Figure, number> = { 0: 1.12, 1: 1.3, 2: 1.09, 3: 1.26 };

export function spriteStyle(figure: Figure) {
  return { '--figure': figure, '--sprite-scale': SCALE[figure] };
}
