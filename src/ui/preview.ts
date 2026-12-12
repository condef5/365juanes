import { MAX_HELD_ATTEMPTS } from '../engine/windows';
import { HINT_NEXT_WINDOW_WHEN_ONE } from './format';

/** DEV-only: `?previewLeft=0..4` lets us screenshot HUD states without touching play data. */
export function previewAttemptsLeft(): number | null {
  if (!import.meta.env.DEV) return null;
  if (typeof location === 'undefined') return null;
  const raw = new URL(location.href).searchParams.get('previewLeft');
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= MAX_HELD_ATTEMPTS ? n : null;
}

/** Enable variant B with `?hintNext=1`. Default remains A (`HINT_NEXT_WINDOW_WHEN_ONE`). */
export function previewHintNextWindow(): boolean {
  if (HINT_NEXT_WINDOW_WHEN_ONE) return true;
  if (!import.meta.env.DEV || typeof location === 'undefined') return false;
  return new URL(location.href).searchParams.get('hintNext') === '1';
}

export function previewResultsOpen(): boolean {
  return import.meta.env.DEV && typeof location !== 'undefined' && new URL(location.href).searchParams.has('previewResults');
}

export function isPreviewingAttempts(): boolean {
  return previewAttemptsLeft() !== null || previewResultsOpen();
}

/** DEV-only: `?previewWin` shows a finished daily attempt as an emptied pot, to check the win screens. */
export function previewWin(): boolean {
  return import.meta.env.DEV && typeof location !== 'undefined' && new URL(location.href).searchParams.has('previewWin');
}
