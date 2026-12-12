import { Button } from '@ui-sdk/solid/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import { createMemo, For, Show } from 'solid-js';
import { type summarize } from '../engine/attempts';
import { eaten, POT_SIZE } from '../engine/game';
import { clicky } from '../sound';
import type { DayResult, History } from '../storage';
import { CloseIcon, RotateIcon, ShareIcon, TrophyIcon } from './icons';
import { attemptsLeftText, retryAttemptsCopy } from './format';
import { previewAttemptsLeft, previewWin } from './preview';
import { useCountUp } from './FinishPanel';
import { NameForm } from './NameForm';
import { PlayerChip, type PlayerIntent } from './Player';

/**
 * The day's result, built around one action: share it (or retry while attempts remain).
 * The wait clock, avisos and modo libre live on the card over the mesa, and the stats in the ranking.
 */
export function Results(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  day: number;
  summary: ReturnType<typeof summarize>;
  result: DayResult | undefined;
  history: History;
  playerName: string;
  onSaveName: (name: string) => Promise<void>;
  onOpenPlayer: (intent?: PlayerIntent) => void;
  onRetry: () => void;
  onShare: () => void;
  onShowRanking: () => void;
  onShowHall: () => void;
}) {
  const left = () => previewAttemptsLeft() ?? props.summary.attemptsLeft;
  const canRetry = () => (previewAttemptsLeft() !== null ? left() > 0 : props.summary.canRetry);

  const latest = createMemo(() => props.summary.finished.at(-1) ?? props.summary.current);
  const hero = createMemo(() => props.summary.best ?? latest());
  const heroEaten = createMemo(() =>
    previewWin() ? POT_SIZE : props.summary.reservedOver ? (props.result?.eaten ?? 0) : eaten(hero()),
  );
  const complete = () => previewWin() || hero().status === 'complete' || props.result?.status === 'complete';
  const shownEaten = useCountUp(heroEaten);
  // Record from earlier days only, so a first-ever game doesn't count as beating one.
  const previousRecord = createMemo(() => {
    const earlier = Object.entries(props.history).filter(([day]) => Number(day) !== props.day);
    return earlier.length > 0 ? Math.max(...earlier.map(([, result]) => result.eaten)) : null;
  });
  const isNewRecord = () => {
    const record = previousRecord();
    return record !== null && heroEaten() > record;
  };
  const attempts = createMemo(() => {
    const remote = Math.max(0, props.summary.usedCount - props.summary.finished.length);
    return [
      ...Array.from({ length: remote }, () => ({ eaten: null as number | null, best: false })),
      ...props.summary.finished.map((state) => ({ eaten: eaten(state), best: state === props.summary.best })),
    ];
  });

  const shareButton = (primary: boolean) => (
    <Button
      class={['push w-full', primary ? 'py-3' : 'py-2.5 text-sm']}
      data-tone={primary ? 'accent' : undefined}
      ref={clicky()}
      onClick={() => props.onShare()}
    >
      <ShareIcon size={primary ? 18 : 16} class={primary ? undefined : 'text-accent'} /> Compartir mi mesa
    </Button>
  );

  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="results">
        <div class="flex flex-col gap-4">
          <header class="flex flex-col gap-0.5 pr-10">
            <p class="text-xs font-bold uppercase tracking-widest text-muted">Reto #{props.day}</p>
            <DialogTitle class="text-2xl font-extrabold leading-tight">
              {complete() ? '¡Olla vacía!' : 'Tu mejor olla de hoy'}
            </DialogTitle>
            <DialogDescription class="text-sm text-muted">
              {canRetry() ? attemptsLeftText(left()) : complete() ? 'Vaciaste la olla. Ahora reta a tus amigos.' : '¿Quién de tus amigos come más?'}
            </DialogDescription>
          </header>

          <section class="results-hero" data-complete={complete() ? '' : undefined}>
            <div class="flex items-end justify-between gap-3">
              <span class="flex items-baseline gap-1">
                <span class="font-mono text-6xl leading-none font-semibold text-accent tabular-nums">{shownEaten()}</span>
                <span class="font-mono text-base text-muted">/{POT_SIZE}</span>
              </span>
              <Show when={isNewRecord()}>
                <span class="result-chip" data-this>
                  Récord · antes {previousRecord()}
                </span>
              </Show>
            </div>
            <ol class="flex flex-wrap gap-1.5" aria-label="Tus intentos de hoy">
              <For each={attempts()}>
                {(attempt, i) => (
                  <li class="attempt-pill" data-best={attempt.best ? '' : undefined}>
                    <span class="font-mono text-muted">#{i() + 1}</span>
                    <span class="font-mono font-semibold tabular-nums">{attempt.eaten ?? '—'}</span>
                  </li>
                )}
              </For>
            </ol>
            <Show when={complete()}>
              <button type="button" class="link flex items-center gap-1.5 text-sm font-semibold text-accent" onClick={() => props.onShowHall()}>
                <TrophyIcon size={16} /> Entraste al salón de la fama
              </button>
            </Show>
          </section>

          <div class="flex flex-col gap-2">
            <Show when={canRetry()} fallback={shareButton(true)}>
              <Button class="push w-full py-3" data-tone="accent" data-retry ref={clicky()} onClick={() => props.onRetry()}>
                <RotateIcon size={18} /> {retryAttemptsCopy(left())}
              </Button>
              {shareButton(false)}
            </Show>
          </div>

          <Show
            when={props.playerName}
            fallback={
              <NameForm
                name=""
                hint="Ponte un nombre para entrar al ranking de hoy."
                onSave={props.onSaveName}
                onEnterCode={() => props.onOpenPlayer('redeem')}
              />
            }
          >
            <div class="flex items-center justify-between gap-3 border-t border-line pt-3">
              <Show
                when={props.result?.rank !== undefined}
                fallback={<PlayerChip name={props.playerName} onClick={() => props.onOpenPlayer('home')} />}
              >
                <span class="text-sm">
                  Puesto <b class="font-mono text-accent">#{props.result?.rank}</b>{' '}
                  <span class="text-muted">de {props.result?.total}</span>
                </span>
              </Show>
              <button type="button" class="link flex items-center gap-1.5 text-sm font-semibold text-accent" onClick={() => props.onShowRanking()}>
                <TrophyIcon size={16} /> Ver ranking
              </button>
            </div>
          </Show>
        </div>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
