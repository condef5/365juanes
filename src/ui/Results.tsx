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
import { type summarize } from '../engine/attempts';
import { msUntilNextWindow } from '../engine/windows';
import { msUntilNextDay } from '../engine/day';
import { eaten, POT_SIZE } from '../engine/game';
import { clicky } from '../sound';
import type { PwaController } from '../pwa';
import type { DayResult, History } from '../storage';
import { CloseIcon, InfinityIcon, RotateIcon, ShareIcon, TrophyIcon } from './icons';
import { attemptsLeftText, formatCountdown, nextAttemptsWaiting, PLAY_FREE_WHILE_WAITING, retryAttemptsCopy } from './format';
import { previewAttemptsLeft } from './preview';
import { useCountUp, WaitCard } from './FinishPanel';
import { NotifyPrompt } from './InstallGuide';
import { StatsGrid } from './Leaderboard';
import { NameForm } from './NameForm';
import { PlayerChip, type PlayerIntent } from './Player';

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
  onPlayFree?: () => void;
  pwa?: PwaController;
  onEnableNotifications?: () => void;
}) {
  const [countdown, setCountdown] = createSignal(
    /* window-over mid-day uses the next window; the day-over footer uses the next day. */
    msUntilNextWindow(),
  );
  const [dayCountdown, setDayCountdown] = createSignal(msUntilNextDay());

  const left = () => previewAttemptsLeft() ?? props.summary.attemptsLeft;
  const canRetry = () => (previewAttemptsLeft() !== null ? left() > 0 : props.summary.canRetry);
  const attemptsOver = () => (previewAttemptsLeft() !== null ? left() === 0 : props.summary.attemptsOver);

  const latest = createMemo(() => props.summary.finished.at(-1) ?? props.summary.current);
  const hero = createMemo(() => (props.summary.dayOver ? (props.summary.best ?? latest()) : latest()));
  const heroEaten = createMemo(() => (props.summary.reservedOver ? (props.result?.eaten ?? 0) : eaten(hero())));
  const shownEaten = useCountUp(heroEaten);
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
  const attemptTiles = createMemo(() => {
    const used = props.summary.usedCount;
    const remote = Math.max(0, used - props.summary.finished.length);
    const slots = props.summary.dayOver ? used : used + props.summary.attemptsLeft;
    return Array.from({ length: Math.max(slots, used, 0) }, (_, i) => {
      const number = i + 1;
      if (i < remote) return { number, eaten: null as number | null, best: false };
      const state = props.summary.finished[i - remote];
      return {
        number,
        eaten: state ? eaten(state) : null,
        best: state !== undefined && state === props.summary.best,
      };
    });
  });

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
              365 juanes #{props.day}
            </p>
            <DialogTitle class="text-2xl font-extrabold leading-tight">
              {hero().status === 'complete'
                ? '¡Olla vacía!'
                : props.summary.dayOver
                  ? 'Tu mejor olla de hoy'
                  : 'Se llenó la mesa'}
            </DialogTitle>
            <DialogDescription class="text-sm text-muted">
              {canRetry()
                ? attemptsLeftText(left())
                : props.summary.dayOver
                  ? 'Vuelve mañana por otra olla.'
                  : props.summary.countdownKind === 'full'
                    ? nextAttemptsWaiting('full')
                    : 'Usaste los intentos de este turno.'}
            </DialogDescription>
          </header>

          <section class="results-hero" data-complete={hero().status === 'complete' ? '' : undefined}>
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
              <span class="results-score font-mono text-6xl font-semibold leading-none text-accent tabular-nums">{shownEaten()}</span>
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
                  <Show when={canRetry()}>
                    <Button class="push w-full py-3" data-tone="accent" data-retry ref={clicky()} onClick={() => props.onRetry()}>
                      <RotateIcon size={18} /> {retryAttemptsCopy(left())}
                    </Button>
                  </Show>
                  <Show when={attemptsOver() && !props.summary.dayOver}>
                    <WaitCard
                      kind={props.summary.countdownKind}
                      dayOver={false}
                      pwa={props.pwa}
                      onEnableNotifications={props.onEnableNotifications}
                    />
                  </Show>
                  <Show when={attemptsOver() && props.onPlayFree}>
                    <Button class="push w-full py-2.5 text-sm" data-tone="accent" ref={clicky()} onClick={() => props.onPlayFree?.()}>
                      <InfinityIcon size={16} /> {PLAY_FREE_WHILE_WAITING}
                    </Button>
                  </Show>
                  <Button class="push w-full py-2.5 text-sm" ref={clicky()} onClick={() => props.onShare()}>
                    <ShareIcon size={16} class="text-accent" /> Compartir mi mesa
                  </Button>
                </div>
              </>
            }
          >
            <section class="flex flex-col gap-2">
              <SectionLabel>Tus intentos</SectionLabel>
              <div class="grid grid-cols-3 gap-2">
                <For each={attemptTiles()} keyed={(tile) => tile.number}>
                  {(tile) => (
                    <div
                      class={[
                        'flex flex-col items-center gap-0.5 rounded-xl px-2 py-3',
                        tile().eaten === null ? 'border border-dashed border-line' : 'bg-surface',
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
                        class="link self-start text-sm font-semibold text-accent"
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

            <div class="flex flex-col gap-2">
              <Button class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={() => props.onShare()}>
                <ShareIcon size={18} /> Compartir resultado
              </Button>
              <Show when={props.pwa && props.onEnableNotifications}>
                <NotifyPrompt pwa={props.pwa!} onEnable={() => props.onEnableNotifications?.()} />
              </Show>
              <Show when={props.onPlayFree}>
                <Button class="push w-full py-2.5 text-sm" ref={clicky()} onClick={() => props.onPlayFree?.()}>
                  <InfinityIcon size={16} /> Jugar modo libre
                </Button>
              </Show>
            </div>

            <footer class="border-t border-line pt-4 text-center text-xs text-muted">
              Próximo reto en{' '}
              <span class="day-countdown text-ink">{formatCountdown(dayCountdown())}</span>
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
