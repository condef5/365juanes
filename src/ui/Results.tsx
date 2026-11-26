import { Button } from '@ui-sdk/solid/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import { createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import { ATTEMPTS_PER_WINDOW, WINDOWS_PER_DAY, type summarize } from '../engine/attempts';
import { msUntilNextWindow, windowAttemptRange } from '../engine/windows';
import { msUntilNextDay } from '../engine/day';
import { eaten, POT_SIZE } from '../engine/game';
import { clicky } from '../sound';
import type { DayResult, History } from '../storage';
import { CloseIcon, RotateIcon, ShareIcon, TrophyIcon } from './icons';
import { formatCountdown, nextAttemptsCopy } from './format';
import { AttemptsCountdown } from './Hud';
import { StatsGrid } from './Leaderboard';
import { NameForm } from './NameForm';
import { PlayerChip, type PlayerIntent } from './Player';

function attemptsLeftText(left: number) {
  return left === 1
    ? 'Te queda 1 intento con los mismos platos.'
    : `Te quedan ${left} intentos con los mismos platos.`;
}

function SectionLabel(props: { children: string }) {
  return <h3 class="text-xs font-bold uppercase tracking-widest text-muted">{props.children}</h3>;
}

export function Results(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  day: number;
  summary: ReturnType<typeof summarize>;
  result: DayResult | undefined;
  history: History;
  playerId: string;
  playerName: string;
  onSaveName: (name: string) => Promise<void>;
  onOpenPlayer: (intent?: PlayerIntent) => void;
  onRetry: () => void;
  onShare: () => void;
  onShowRanking: () => void;
}) {
  const [countdown, setCountdown] = createSignal(
    /* window-over mid-day uses the next window; the day-over footer uses the next day. */
    msUntilNextWindow(),
  );
  const [dayCountdown, setDayCountdown] = createSignal(msUntilNextDay());

  const latest = createMemo(() => props.summary.finished.at(-1) ?? props.summary.current);
  const hero = createMemo(() => (props.summary.dayOver ? (props.summary.best ?? latest()) : latest()));
  const heroEaten = createMemo(() => (props.summary.reservedOver ? (props.result?.eaten ?? 0) : eaten(hero())));
  const isNewBest = createMemo(
    () => props.summary.finished.length > 1 && !props.summary.dayOver && props.summary.best === latest(),
  );
  // Record from earlier days only, so a first-ever game doesn't count as beating one.
  const previousRecord = createMemo(() => {
    const earlier = Object.entries(props.history).filter(([day]) => Number(day) !== props.day);
    return earlier.length > 0 ? Math.max(...earlier.map(([, result]) => result.eaten)) : null;
  });
  const isNewRecord = createMemo(() => {
    const record = previousRecord();
    return record !== null && heroEaten() > record;
  });
  const attemptTiles = createMemo(() =>
    Array.from({ length: WINDOWS_PER_DAY }, (_, window) => {
      const { start, end } = windowAttemptRange(window);
      const reserved = props.summary.reserved;
      const tiles = Array.from({ length: ATTEMPTS_PER_WINDOW }, (_, offset) => {
        const number = start + offset;
        const localIndex = number - reserved - 1;
        const state = localIndex >= 0 ? props.summary.finished[localIndex] : undefined;
        return {
          number,
          eaten: state ? eaten(state) : null,
          best: state !== undefined && state === props.summary.best,
        };
      });
      return { window, start, end, tiles };
    }),
  );

  onSettled(() => {
    const id = setInterval(() => {
      const nextWindow = msUntilNextWindow();
      const nextDay = msUntilNextDay();
      if (nextWindow > countdown() || nextDay > dayCountdown()) location.reload();
      setCountdown(nextWindow);
      setDayCountdown(nextDay);
    }, 1000);
    return () => clearInterval(id);
  });

  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="results">
        <div class="flex flex-col gap-5">
          <header class="flex flex-col items-center gap-1 px-10 pt-1 text-center">
            <p class="text-xs font-medium uppercase tracking-wide text-muted">
              {props.summary.dayOver
                ? `365 juanes #${props.day}`
                : `Intento ${props.summary.windowAttempt} de ${ATTEMPTS_PER_WINDOW}`}
            </p>
            <DialogTitle class="text-2xl font-semibold leading-tight">
              {hero().status === 'complete'
                ? '¡Olla vacía!'
                : props.summary.dayOver
                  ? 'Tu mejor olla de hoy'
                  : 'Se llenó la mesa'}
            </DialogTitle>
            <DialogDescription class="text-sm text-muted">
              {props.summary.canRetry
                ? attemptsLeftText(props.summary.windowLeft)
                : props.summary.dayOver && !props.summary.windowOver
                  ? 'Vuelve mañana por otra olla.'
                  : `${nextAttemptsCopy(countdown(), props.summary.lastWindow).charAt(0).toUpperCase()}${nextAttemptsCopy(countdown(), props.summary.lastWindow).slice(1)}.`}
            </DialogDescription>
          </header>

          <section class="flex flex-col items-center gap-3 rounded-2xl bg-surface px-5 py-5">
            <Show
              when={isNewRecord()}
              fallback={
                <Show when={isNewBest()}>
                  <span class="rounded-full bg-accent px-3 py-0.5 text-xs font-semibold text-accent-ink">
                    ¡Tu mejor intento!
                  </span>
                </Show>
              }
            >
              <span class="rounded-full bg-accent px-3 py-0.5 text-xs font-semibold text-accent-ink">
                ¡Nuevo récord! Antes: {previousRecord()}
              </span>
            </Show>
            <div class="flex items-baseline gap-1.5">
              <span class="font-mono text-6xl font-semibold leading-none text-accent tabular-nums">{heroEaten()}</span>
              <span class="font-mono text-lg text-muted">/{POT_SIZE}</span>
            </div>
            <span class="text-sm text-muted">juanes comidos</span>
            <Show when={hero().status === 'complete'}>
              <span class="text-center text-sm font-semibold text-accent">
                Entraste al salón de la fama: mira la pestaña “Olla vacía” del ranking.
              </span>
            </Show>
            <div class="h-2 w-full overflow-hidden rounded-full bg-raised">
              <div class="h-full rounded-full bg-accent" style={{ width: `${(heroEaten() / POT_SIZE) * 100}%` }} />
            </div>
          </section>

          <Show
            when={props.summary.dayOver}
            fallback={
              <>
                <Show when={props.summary.best && !isNewBest() && props.summary.best !== latest()}>
                  <p class="text-center text-sm text-muted">
                    Tu mejor de hoy:{' '}
                    <b class="font-mono text-ink">{props.summary.best ? eaten(props.summary.best) : 0}</b> juanes
                  </p>
                </Show>
                <Show when={!props.playerName}>
                  <NameForm
                    name=""
                    hint="Ponte un nombre para entrar al ranking de hoy."
                    onSave={props.onSaveName}
                  />
                </Show>
                <div class="flex flex-col gap-2">
                  <Show when={props.summary.canRetry}>
                    <Button class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={() => props.onRetry()}>
                      <RotateIcon size={18} /> Intentar de nuevo
                    </Button>
                  </Show>
                  <Show when={props.summary.windowOver && !props.summary.dayOver}>
                    <AttemptsCountdown reloadWhen capitalize class="py-1" />
                  </Show>
                  <Button class="push w-full py-2.5 text-sm" ref={clicky()} onClick={() => props.onShare()}>
                    <ShareIcon size={16} /> Compartir
                  </Button>
                </div>
              </>
            }
          >
            <section class="flex flex-col gap-2">
              <SectionLabel>Tus intentos</SectionLabel>
              <div class="grid grid-cols-3 gap-2">
                <For each={attemptTiles()} keyed={(group) => group.window}>
                  {(group) => (
                    <div class="flex flex-col gap-1 rounded-xl bg-surface px-2 py-2">
                      <span class="text-center text-xs font-medium uppercase tracking-wide text-muted">
                        {['00–8 h', '8–16 h', '16–24 h'][group().window]}
                      </span>
                      <For each={group().tiles} keyed={(tile) => tile.number}>
                        {(tile) => (
                          <div
                            class={[
                              'flex flex-col items-center gap-0.5 rounded-lg px-1 py-2',
                              tile().eaten === null ? 'border border-dashed border-line' : 'bg-raised',
                              { 'ring-2 ring-accent': tile().best },
                            ]}
                          >
                            <span class="text-xs text-muted">Intento {tile().number}</span>
                            <span class="font-mono text-xl font-semibold tabular-nums">{tile().eaten ?? '—'}</span>
                            <span class={['h-4 text-xs font-semibold', tile().best ? 'text-accent' : 'text-transparent']}>
                              mejor
                            </span>
                          </div>
                        )}
                      </For>
                    </div>
                  )}
                </For>
              </div>
            </section>

            <section class="flex flex-col gap-2">
              <SectionLabel>Tus estadísticas</SectionLabel>
              <StatsGrid history={props.history} today={props.day} playerId={props.playerId} named={!!props.playerName} />
            </section>

            <section class="flex flex-col gap-2">
              <SectionLabel>Ranking de hoy</SectionLabel>
              <Show
                when={props.result?.rank === undefined}
                fallback={
                  <div class="flex items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3">
                    <span class="text-sm">
                      Puesto <b class="font-mono text-lg text-accent">#{props.result?.rank}</b>{' '}
                      <span class="text-muted">de {props.result?.total}</span>
                    </span>
                    <Button class="push px-3 py-2 text-sm" ref={clicky()} onClick={() => props.onShowRanking()}>
                      <TrophyIcon size={16} /> Ver
                    </Button>
                  </div>
                }
              >
                <Show
                  when={props.playerName}
                  fallback={
                    <div class="flex flex-col gap-1.5">
                      <NameForm
                        name=""
                        hint="Cuenta tu mejor intento del día."
                        onSave={props.onSaveName}
                        onEnterCode={() => props.onOpenPlayer('redeem')}
                      />
                      <button
                        type="button"
                        class="self-start text-sm font-semibold text-accent"
                        onClick={() => props.onOpenPlayer('redeem')}
                      >
                        ¿Juegas en otro dispositivo?
                      </button>
                    </div>
                  }
                >
                  <PlayerChip name={props.playerName} onClick={() => props.onOpenPlayer('home')} />
                </Show>
              </Show>
            </section>

            <Button class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={() => props.onShare()}>
              <ShareIcon size={18} /> Compartir resultado
            </Button>

            <footer class="border-t border-line pt-4 text-center text-xs text-muted">
              Próximo reto en{' '}
              <span class="font-mono font-semibold tabular-nums text-ink">{formatCountdown(dayCountdown())}</span>
            </footer>
          </Show>
        </div>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
