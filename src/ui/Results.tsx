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
import { ChiliIcon, CloseIcon, FlameIcon, RotateIcon, ShareIcon, TrophyIcon } from './icons';
import { StatsGrid } from './Leaderboard';

function formatCountdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

function attemptsLeftText(left: number) {
  return left === 1
    ? 'Te queda 1 intento con las mismas fichas.'
    : `Te quedan ${left} intentos con las mismas fichas.`;
}

function SectionLabel(props: { children: string }) {
  return <h3 class="text-[11px] font-bold uppercase tracking-widest text-mist">{props.children}</h3>;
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
  const chilis = createMemo(() => hero().turns.filter((t) => t.kind === 'chili').length);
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
        <div class="flex flex-col gap-6">
          <header class="flex flex-col items-center gap-1.5 px-10 pt-1 text-center">
            <p class="text-[11px] font-bold uppercase tracking-widest text-mist">
              365 juanes #{props.day} ·{' '}
              {props.summary.dayOver ? 'resultado del día' : `intento ${props.summary.finished.length}/${ATTEMPTS_PER_DAY}`}
            </p>
            <DialogTitle class="text-2xl font-bold leading-tight">
              {hero().status === 'complete'
                ? '¡Olla vacía!'
                : props.summary.dayOver
                  ? 'Tu mejor olla de hoy'
                  : 'Sin espacio en la selva'}
            </DialogTitle>
            <DialogDescription class="text-sm text-mist">
              {props.summary.canRetry
                ? attemptsLeftText(ATTEMPTS_PER_DAY - props.summary.finished.length)
                : 'Vuelve mañana por otra olla.'}
            </DialogDescription>
          </header>

          <section class="flex flex-col items-center gap-3 rounded-2xl bg-board px-5 py-5">
            <Show when={isNewBest()}>
              <span class="rounded-full bg-corn px-3 py-0.5 text-xs font-bold text-night">¡Nuevo mejor intento!</span>
            </Show>
            <div class="flex items-baseline gap-1.5">
              <span class="text-6xl font-bold leading-none text-leaf-bright tabular-nums">{heroEaten()}</span>
              <span class="text-lg text-mist">/{POT_SIZE}</span>
            </div>
            <span class="text-sm text-mist">juanes comidos</span>
            <div class="h-2.5 w-full overflow-hidden rounded-full bg-night/70">
              <div
                class="h-full rounded-full bg-leaf-bright"
                style={{ width: `${(heroEaten() / POT_SIZE) * 100}%` }}
              />
            </div>
            <div class="flex items-center gap-4 text-sm">
              <span class="flex items-center gap-1 text-ember">
                <FlameIcon size={16} /> combo x{hero().bestCombo}
              </span>
              <Show when={chilis() > 0}>
                <span class="flex items-center gap-1 text-mist">
                  <ChiliIcon size={16} /> ×{chilis()}
                </span>
              </Show>
            </div>
          </section>

          <section class="flex flex-col gap-2.5">
            <SectionLabel>Tus intentos</SectionLabel>
            <div class="grid grid-cols-3 gap-2">
              <For each={attemptTiles()} keyed={(t) => t.number}>
                {(tile) => (
                  <div
                    class={[
                      'flex flex-col items-center gap-0.5 rounded-xl px-2 py-3',
                      tile().eaten === null ? 'border border-dashed border-cell' : 'bg-board',
                      { 'ring-2 ring-corn': tile().best },
                    ]}
                  >
                    <span class="text-[11px] text-mist">Intento {tile().number}</span>
                    <span class="text-xl font-bold tabular-nums">{tile().eaten ?? '—'}</span>
                    <span class={['h-4 text-[10px] font-bold uppercase', tile().best ? 'text-corn' : 'text-transparent']}>
                      mejor
                    </span>
                  </div>
                )}
              </For>
            </div>
          </section>

          <section class="flex flex-col gap-2.5">
            <SectionLabel>Tus estadísticas</SectionLabel>
            <StatsGrid history={props.history} today={props.day} />
          </section>

          <section class="flex flex-col gap-2.5">
            <SectionLabel>Ranking de hoy</SectionLabel>
            <Show
              when={props.result?.rank === undefined}
              fallback={
                <div class="flex items-center justify-between gap-3 rounded-xl bg-board px-4 py-3">
                  <span class="text-sm">
                    Puesto <b class="text-lg text-corn">#{props.result?.rank}</b>{' '}
                    <span class="text-mist">de {props.result?.total}</span>
                  </span>
                  <Button class="push px-3 py-2 text-sm" ref={clicky()} onClick={() => props.onShowRanking()}>
                    <TrophyIcon size={16} class="text-corn" /> Ver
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
                  <FieldDescription class={submitError() ? 'text-ember' : 'text-mist'}>
                    {submitError()
                      ? 'No se pudo publicar. ¿Está corriendo el servidor del ranking?'
                      : 'Cuenta tu mejor intento del día.'}
                  </FieldDescription>
                </Field>
              </form>
            </Show>
          </section>

          <div class="flex flex-col gap-3">
            <Show when={props.summary.canRetry}>
              <Button class="push w-full py-3" data-tone="leaf" ref={clicky()} onClick={() => props.onRetry()}>
                <RotateIcon size={18} /> Intentar de nuevo ({props.summary.finished.length + 1} de {ATTEMPTS_PER_DAY})
              </Button>
            </Show>
            <Button
              class="push w-full py-3"
              data-tone={props.summary.canRetry ? undefined : 'leaf'}
              ref={clicky()}
              onClick={() => props.onShare()}
            >
              <ShareIcon size={18} /> Compartir resultado
            </Button>
          </div>

          <footer class="border-t border-cell pt-4 text-center text-xs text-mist">
            Próximo reto en <span class="font-bold tabular-nums text-white">{formatCountdown(countdown())}</span>
          </footer>
        </div>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
