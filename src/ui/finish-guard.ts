/**
 * Tap guard for the end-of-game sheet. A tap meant for the mesa can still be on its way when the
 * attempt ends (the finger lifts, then the browser fires the click), and lands on whatever the
 * sheet put under it. For GUARD_MS after the sheet appears, its controls ignore input; a press
 * that began during the guard stays ignored until its click has fired, even after the guard ends.
 */
export const GUARD_MS = 500;

export type GuardState = {
  /** When the sheet appeared, same clock as the events. */
  openedAt: number;
  /** Presses that started inside the guard and have not completed their click yet. */
  blockedPresses: number;
  /** Set when a guarded press ends in pointercancel, so the next stray click is dropped too. */
  dropNextClick: boolean;
};

export function createGuard(openedAt: number): GuardState {
  return { openedAt, blockedPresses: 0, dropNextClick: false };
}

export function inGuard(state: GuardState, now: number, guardMs = GUARD_MS): boolean {
  return now - state.openedAt < guardMs;
}

/** A finger or mouse went down on the sheet. Returns true when the press must be ignored. */
export function guardPointerDown(state: GuardState, now: number, guardMs = GUARD_MS): boolean {
  if (!inGuard(state, now, guardMs)) return false;
  state.blockedPresses += 1;
  state.dropNextClick = false;
  return true;
}

export function guardPointerCancel(state: GuardState): void {
  if (state.blockedPresses > 0) {
    state.blockedPresses -= 1;
    state.dropNextClick = true;
  }
}

/**
 * A click reached the sheet. Returns true when it must be swallowed. `detail` is 0 for clicks
 * from the keyboard (Enter/Space), which are never leftovers from a tap and always go through.
 */
export function guardClick(state: GuardState, now: number, detail = 1, guardMs = GUARD_MS): boolean {
  if (detail === 0) return false;
  if (state.blockedPresses > 0) {
    state.blockedPresses -= 1;
    return true;
  }
  if (state.dropNextClick) {
    state.dropNextClick = false;
    return true;
  }
  // A click with no press on the sheet: the ghost click of a tap that began on the mesa.
  return inGuard(state, now, guardMs);
}

/**
 * Lets an action run once until `reset()`. A double tap on "Intentar de nuevo" calls it twice
 * before the new attempt renders; only the first call goes through.
 */
export function createOnceGate() {
  let used = false;
  return {
    tryEnter(): boolean {
      if (used) return false;
      used = true;
      return true;
    },
    reset() {
      used = false;
    },
    get used() {
      return used;
    },
  };
}
