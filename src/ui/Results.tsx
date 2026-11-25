import { Button } from '@ui-sdk/solid/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import { Field, FieldDescription, FieldLabel } from '@ui-sdk/solid/field';
import { Input } from '@ui-sdk/solid/input';
import { createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import { ATTEMPTS_PER_DAY, type summarize } from '../engine/attempts';
import { msUntilNextDay } from '../engine/day';
import { eaten, POT_SIZE } from '../engine/game';
import { clicky } from '../sound';
import type { DayResult, History } from '../storage';
import { CloseIcon, RotateIcon, ShareIcon, TrophyIcon } from './icons';
import { StatsGrid } from './Leaderboard';

function formatCountdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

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
  playerName: string;
  onSubmit: (name: string) => Promise<void>;
  onRetry: () => void;
  onShare: () => void;
  onShowRanking: () => void;
}) {
  const [countdown, setCountdown] = createSignal(msUntilNextDay());
  const [draftName, setDraftName] = createSignal(() => props.playerName);
  const [submitError, setSubmitError] = createSignal(false);

  const latest = createMemo(() => props.summary.finished.at(-1) ?? props.summary.current);
  const hero = createMemo(() => (props.summary.dayOver ? (props.summary.best ?? latest()) : latest()));
  const heroEaten = createMemo(() => eaten(hero()));
  const isNewBest = createMemo(
    () => props.summary.finished.length > 1 && !props.summary.dayOver && props.summary.best === latest(),
  );
  const attemptTiles = createMemo(() =>
    Array.from({ length: ATTEMPTS_PER_DAY }, (_, i) => {
      const state = props.summary.finished[i];
      return { number: i + 1, eaten: state ? eaten(state) : null, best: state !== undefined && state === props.summary.best };
    }),
  );

  onSettled(() => {
    const id = setInterval(() => {
      const left = msUntilNextDay();
      if (left > countdown()) location.reload();
      setCountdown(left);
    }, 1000);
    return () => clearInterval(id);
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setSubmitError(false);
    await props.onSubmit(draftName().trim()).catch(() => setSubmitError(true));
  }

  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="results">
        <div class="flex flex-col gap-5">
          <header class="flex flex-col items-center gap-1 px-10 pt-1 text-center">
            <p class="text-xs font-medium uppercase tracking-wide text-muted">
              {props.summary.dayOver ? `365 juanes #${props.day}` : `Intento ${props.summary.finished.length} de ${ATTEMPTS_PER_DAY}`}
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
                ? attemptsLeftText(ATTEMPTS_PER_DAY - props.summary.finished.length)
                : 'Vuelve mañana por otra olla.'}
            </DialogDescription>
          </header>

          <section class="flex flex-col items-center gap-3 rounded-2xl bg-surface px-5 py-5">
            <Show when={isNewBest()}>
              <span class="rounded-full bg-accent px-3 py-0.5 text-xs font-semibold text-accent-ink">
                ¡Tu mejor intento!
              </span>
            </Show>
            <div class="flex items-baseline gap-1.5">
              <span class="font-mono text-6xl font-semibold leading-none text-accent tabular-nums">{heroEaten()}</span>
              <span class="font-mono text-lg text-muted">/{POT_SIZE}</span>
            </div>
            <span class="text-sm text-muted">juanes comidos</span>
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
                <div class="flex flex-col gap-2">
                  <Button class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={() => props.onRetry()}>
                    <RotateIcon size={18} /> Intentar de nuevo
                  </Button>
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
                <For each={attemptTiles()} keyed={(t) => t.number}>
                  {(tile) => (
                    <div
                      class={[
                        'flex flex-col items-center gap-1 rounded-xl px-2 py-3',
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
              <StatsGrid history={props.history} today={props.day} />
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
                <form class="flex flex-col gap-2" onSubmit={submit}>
                  <Field>
                    <FieldLabel class="sr-only">Tu nombre en el ranking</FieldLabel>
                    <div class="flex gap-2">
                      <Input
                        class="h-11 flex-1"
                        placeholder="Tu nombre"
                        value={draftName()}
                        onValueChange={(value) => setDraftName(value)}
                        minlength={2}
                        maxlength={16}
                        required
                        autocomplete="nickname"
                      />
                      <Button type="submit" class="push px-4 py-2 text-sm" ref={clicky()}>
                        Publicar
                      </Button>
                    </div>
                    <FieldDescription class={submitError() ? 'text-danger' : 'text-muted'}>
                      {submitError()
                        ? 'No se pudo publicar. Revisa tu conexión e inténtalo otra vez.'
                        : 'Cuenta tu mejor intento del día.'}
                    </FieldDescription>
                  </Field>
                </form>
              </Show>
            </section>

            <Button class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={() => props.onShare()}>
              <ShareIcon size={18} /> Compartir resultado
            </Button>

            <footer class="border-t border-line pt-4 text-center text-xs text-muted">
              Próximo reto en{' '}
              <span class="font-mono font-semibold tabular-nums text-ink">{formatCountdown(countdown())}</span>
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
