import type { JSX } from '@solidjs/web';
import { createSignal, onSettled, Show } from 'solid-js';
import { ATTEMPTS_PER_WINDOW, type CountdownKind, msUntilNextWindow, WINDOW_MS } from '../engine/windows';
import type { PwaController } from '../pwa';
import { clicky } from '../sound';
import { counted, nextAttemptsAtCopy, nextAttemptsCopy, windowCountdownParts } from './format';
import { EyeIcon, PotIcon, ShareIcon } from './icons';
import { NotifyPrompt } from './InstallGuide';

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Counts up from 0 to `target` once, like a score tally. */
export function useCountUp(target: () => number, duration = 700) {
  const [value, setValue] = createSignal(0);
  const [done, setDone] = createSignal(reducedMotion());
  onSettled(() => {
    if (done()) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      setValue(Math.round(target() * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
      else setDone(true);
    });
    return () => cancelAnimationFrame(frame);
  });
  return () => (done() ? target() : Math.min(value(), target()));
}

export function ResultStrip(props: {
  title: string;
  eaten: number;
  /** null in free mode: the pot has no bottom. */
  goal: number | null;
  note: string | null;
  /** "Tu mejor hoy: 337" or a highlighted "Tu mejor de hoy" when this attempt is the best. */
  best: string | null;
  bestIsThis?: boolean;
  complete?: boolean;
  /** Brings the mesa to the front so the player can look at it. */
  onPeek?: () => void;
  /** Extra rows inside the same card, such as the wait clock. */
  children?: JSX.Element;
}) {
  const shown = useCountUp(() => props.eaten);
  return (
    <section class="result-strip" data-complete={props.complete ? '' : undefined}>
      <div class="flex items-center justify-between gap-3">
        <span class="text-xs font-bold uppercase tracking-widest text-muted">{props.title}</span>
        <Show when={props.onPeek}>
          <button
            type="button"
            class="link flex items-center gap-1 text-xs font-semibold text-muted"
            ref={clicky()}
            onClick={() => props.onPeek?.()}
          >
            <EyeIcon size={14} /> Ver mi mesa
          </button>
        </Show>
      </div>
      <div class="flex items-end justify-between gap-3">
        <span class="flex shrink-0 items-baseline gap-1">
          <span class="result-score font-mono text-5xl leading-none font-semibold text-accent tabular-nums">{shown()}</span>
          <span class="font-mono text-sm text-muted tabular-nums">
            {props.goal === null ? 'juanes' : `/${props.goal}`}
          </span>
        </span>
        <div class="flex min-w-0 flex-col items-end gap-1.5 text-right">
          <Show when={props.best}>
            {(best) => (
              <span class="result-chip" data-this={props.bestIsThis ? '' : undefined}>
                {best()}
              </span>
            )}
          </Show>
          <Show when={props.note}>{(note) => <span class="text-xs font-semibold text-muted">{note()}</span>}</Show>
        </div>
      </div>
      <Show when={props.goal !== null}>
        <span class="result-bar" aria-hidden="true">
          <span style={{ width: `${Math.max(2, (Math.min(props.eaten, props.goal!) / props.goal!) * 100)}%` }} />
        </span>
      </Show>
      {props.children}
    </section>
  );
}

/** Ticks every second and reloads when a new turn opens, so fresh attempts and a new day show up. */
function useWindowClock() {
  const [now, setNow] = createSignal(Date.now());
  onSettled(() => {
    const id = setInterval(() => {
      const next = Date.now();
      if (msUntilNextWindow(next) > msUntilNextWindow(now())) location.reload();
      setNow(next);
    }, 1000);
    return () => clearInterval(id);
  });
  return now;
}

function waitCopy(now: number, kind: CountdownKind, dayOver: boolean) {
  const tomorrow = dayOver || kind === 'tomorrow';
  const at = nextAttemptsAtCopy(now);
  return {
    tomorrow,
    title: tomorrow ? 'Mañana hay olla nueva' : `Se cocinan ${counted(ATTEMPTS_PER_WINDOW, 'intento')} más`,
    when: tomorrow ? 'Platos nuevos a las 00:00' : `${at.charAt(0).toUpperCase()}${at.slice(1)}`,
  };
}

/**
 * The wait as one row inside the result card: steaming pot, the clock and the bar of the
 * current 8-hour turn. Fits over the mesa together with the score and the actions.
 */
export function CompactWait(props: {
  kind: CountdownKind;
  dayOver: boolean;
  pwa?: PwaController;
  onEnableNotifications?: () => void;
}) {
  const now = useWindowClock();
  const remaining = () => msUntilNextWindow(now());
  const parts = () => windowCountdownParts(remaining());
  const copy = () => waitCopy(now(), props.kind, props.dayOver);
  const progress = () => Math.min(100, Math.max(0, (1 - remaining() / WINDOW_MS) * 100));
  return (
    <div
      class="compact-wait"
      role="status"
      aria-label={`${copy().title}. ${nextAttemptsCopy(remaining(), copy().tomorrow ? 'tomorrow' : props.kind)}`}
    >
      <div class="flex items-center gap-3">
        <span class="wait-pot" aria-hidden="true">
          <span class="wait-steam" />
          <PotIcon size={22} />
        </span>
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="text-xs font-bold text-muted">{copy().title}</span>
          <span class="compact-clock" aria-hidden="true">
            {parts().hours}
            <span class="wait-colon">:</span>
            {parts().minutes}
            <span class="wait-colon">:</span>
            {parts().seconds}
          </span>
          <span class="text-xs text-muted">{copy().when}</span>
        </div>
        <Show when={props.pwa && props.onEnableNotifications}>
          <NotifyPrompt compact pwa={props.pwa!} onEnable={() => props.onEnableNotifications?.()} />
        </Show>
      </div>
      <span class="wait-progress" aria-hidden="true">
        <span style={{ width: `${progress()}%` }} />
      </span>
    </div>
  );
}

function ClockUnit(props: { value: string; unit: string }) {
  return (
    <span class="wait-unit">
      <span class="wait-digits">{props.value}</span>
      <span class="wait-suffix">{props.unit}</span>
    </span>
  );
}

/**
 * The waiting state as its own moment: a pot that keeps cooking, a big clock and the bar of the
 * current 8-hour turn filling up. Dashed border: nothing to play here yet.
 */
export function WaitCard(props: {
  kind: CountdownKind;
  dayOver: boolean;
  pwa?: PwaController;
  onEnableNotifications?: () => void;
}) {
  const now = useWindowClock();
  const remaining = () => msUntilNextWindow(now());
  const parts = () => windowCountdownParts(remaining());
  const copy = () => waitCopy(now(), props.kind, props.dayOver);
  const tomorrow = () => copy().tomorrow;
  const progress = () => Math.min(100, Math.max(0, (1 - remaining() / WINDOW_MS) * 100));

  return (
    <section class="wait-card" role="status" aria-label={nextAttemptsCopy(remaining(), tomorrow() ? 'tomorrow' : props.kind)}>
      <div class="flex items-center gap-3">
        <span class="wait-pot" aria-hidden="true">
          <span class="wait-steam" />
          <PotIcon size={24} />
        </span>
        <div class="flex min-w-0 flex-col gap-0.5">
          <span class="text-sm font-bold">{copy().title}</span>
          <span class="text-xs text-muted">{copy().when}</span>
        </div>
      </div>
      <div class="wait-clock" aria-hidden="true">
        <ClockUnit value={parts().hours} unit="h" />
        <span class="wait-colon">:</span>
        <ClockUnit value={parts().minutes} unit="min" />
        <span class="wait-colon">:</span>
        <ClockUnit value={parts().seconds} unit="s" />
      </div>
      <span class="wait-progress" aria-hidden="true">
        <span style={{ width: `${progress()}%` }} />
      </span>
      <Show when={props.pwa && props.onEnableNotifications}>
        <NotifyPrompt pwa={props.pwa!} onEnable={() => props.onEnableNotifications?.()} />
      </Show>
    </section>
  );
}

/**
 * The actions of the end-of-game sheet, split in two slots so the sheet can pin the main action
 * to its bottom edge: `secondary` is the row above (Compartir / Resultados, or Modo libre /
 * Resultados) and `primary` is the main action at the bottom.
 * `emphasizeShare` outlines Compartir in the accent (this attempt is today's best);
 * `sharePrimary` drops the Compartir button because the primary action already is sharing,
 * and `alt` (e.g. modo libre) takes its place next to Resultados.
 */
export function FinishActions(props: {
  slot: 'primary' | 'secondary';
  primary: JSX.Element;
  onShare: () => void;
  onResults: () => void;
  emphasizeShare?: boolean;
  sharePrimary?: boolean;
  alt?: JSX.Element;
}) {
  return (
    <Show
      when={props.slot === 'secondary'}
      fallback={<div class="flex w-full flex-col">{props.primary}</div>}
    >
      <div class="grid w-full grid-cols-2 gap-2">
        <Show when={!props.sharePrimary} fallback={props.alt ?? <span />}>
          <button
            type="button"
            class="push py-2.5 text-sm"
            data-share
            data-emphasis={props.emphasizeShare ? '' : undefined}
            ref={clicky()}
            onClick={() => props.onShare()}
          >
            <ShareIcon size={16} class="text-accent" /> Compartir
          </button>
        </Show>
        <button type="button" class="push py-2.5 text-sm" ref={clicky()} onClick={() => props.onResults()}>
          Resultados
        </button>
      </div>
    </Show>
  );
}
