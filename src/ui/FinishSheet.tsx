import type { JSX } from "@solidjs/web";
import { Show, onSettled } from "solid-js";
import { clicky } from "../sound";
import {
  createGuard,
  guardClick,
  guardPointerCancel,
  guardPointerDown,
} from "./finish-guard";

/**
 * The end-of-game result as a bottom sheet over the mesa, with a backdrop that swallows every
 * pointer event meant for what is behind it. The main action is always the last row, pinned to
 * the bottom edge (thumb zone), so it sits in the same spot whether or not the wait clock shows.
 * Taps that arrive in the first moments after it opens are ignored (see finish-guard.ts).
 * "Ver mi mesa" slides it down to its handle (no backdrop) and the handle brings it back up.
 */
export function FinishSheet(props: {
  open: boolean;
  /** Another dialog is on top: hide the sheet but keep it mounted, so it doesn't replay its entrance or score count. */
  hidden?: boolean;
  label: string;
  /** Result card (score, comparisons, wait clock). */
  children: JSX.Element;
  /** Secondary row: Compartir / Resultados, or Modo libre / Resultados. */
  secondary: JSX.Element;
  /** Main action, fixed at the bottom of the sheet. */
  primary: JSX.Element;
  /** Below the main action, such as the name form for players without one. */
  footer?: JSX.Element;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  let guard = createGuard(0);
  let sheet: HTMLElement | undefined;

  // Capture phase on the sheet, so a guarded press never reaches the buttons (nor their sounds).
  const listen = (el: HTMLElement) => {
    sheet = el;
    // Start the guard when the sheet enters the DOM, before any leftover tap can land.
    guard = createGuard(performance.now());
    // Don't preventDefault: a cancelled pointerdown may skip the click, and the guard needs that
    // click to know the blocked press is over. Nothing here has a default action anyway.
    const swallow = (event: Event) => {
      event.stopPropagation();
    };
    el.addEventListener(
      "pointerdown",
      (event) => {
        if (guardPointerDown(guard, performance.now())) swallow(event);
      },
      true,
    );
    el.addEventListener("pointercancel", () => guardPointerCancel(guard), true);
    el.addEventListener(
      "click",
      (event) => {
        if (guardClick(guard, performance.now(), event.detail)) swallow(event);
      },
      true,
    );
  };

  onSettled(() => {
    guard = createGuard(performance.now());
    sheet?.focus({ preventScroll: true });
  });

  return (
    <Show when={props.open}>
      <div
        class="finish-layer"
        data-collapsed={props.collapsed ? "" : undefined}
        data-hidden={props.hidden ? "" : undefined}
        inert={props.hidden}
      >
        <div class="finish-backdrop" aria-hidden="true" />
        <div
          class="finish-sheet"
          role="dialog"
          aria-label={props.label}
          tabindex="-1"
          ref={listen}
        >
          <button
            type="button"
            class="finish-handle"
            aria-expanded={props.collapsed ? "false" : "true"}
            ref={clicky()}
            onClick={() => props.onCollapsedChange(!props.collapsed)}
          >
            <span class="finish-handle-bar" aria-hidden="true" />
            <span>{props.collapsed ? "Ver resultado" : "Ver mi mesa"}</span>
          </button>
          <div class="finish-sheet-content" inert={props.collapsed}>
            <div class="finish-sheet-body">{props.children}</div>
            <div class="finish-sheet-secondary">{props.secondary}</div>
            <div class="finish-sheet-primary">{props.primary}</div>
            <Show when={props.footer}>
              <div class="finish-sheet-footer">{props.footer}</div>
            </Show>
          </div>
        </div>
      </div>
    </Show>
  );
}
