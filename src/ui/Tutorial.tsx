import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import { Button } from '@ui-sdk/solid/button';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { ATTEMPTS_PER_DAY } from '../engine/attempts';
import {
  type Figure,
  ITEM_TURNS,
  POT_SIZE,
  REWARD_EVERY_COMBO,
  STARTING_KIT,
} from '../engine/game';
import { clicky } from '../sound';
import { ChevronLeftIcon, ChevronRightIcon, ChiliIcon, CloseIcon, EyeIcon, PotIcon, RotateIcon } from './icons';

function MiniCell(props: { figure?: Figure; mark?: 'clear' | 'ghost' }) {
  return (
    <div
      class={[
        'relative h-9 w-9 rounded bg-cell',
        { 'ring-2 ring-corn': props.mark === 'clear', 'ring-2 ring-leaf-bright': props.mark === 'ghost' },
      ]}
    >
      <Show when={props.figure !== undefined}>
        <div
          class={['sprite absolute inset-0.5', { 'opacity-50': props.mark === 'ghost' }]}
          style={{ '--figure': props.figure }}
        />
      </Show>
    </div>
  );
}

type Step = { title: string; body: () => JSX.Element; visual: () => JSX.Element };

const steps: Step[] = [
  {
    title: `La olla de ${POT_SIZE}`,
    body: () => (
      <>
        Hoy hay {POT_SIZE} juanes en la olla y todos reciben las mismas fichas. Cada comida que eliminas del
        tablero es un juane menos. ¡Intenta vaciarla!
      </>
    ),
    visual: () => (
      <div class="flex items-center gap-3 text-3xl font-bold">
        <PotIcon size={40} class="text-corn" />
        {POT_SIZE}
      </div>
    ),
  },
  {
    title: 'Coloca la ficha',
    body: () => (
      <>
        Toca una casilla y la ficha doble se queda justo ahí: nada cae ni se acomoda solo. Si mantienes el dedo,
        ves dónde irá y puedes deslizarlo antes de soltar.
      </>
    ),
    visual: () => (
      <div class="flex gap-1">
        <MiniCell />
        <MiniCell figure={2} mark="ghost" />
        <MiniCell figure={0} mark="ghost" />
        <MiniCell />
      </div>
    ),
  },
  {
    title: 'Junta 3 o más',
    body: () => (
      <>
        Tres o más iguales en fila o columna desaparecen, y cada uno es un juane menos en la olla.
      </>
    ),
    visual: () => (
      <div class="flex gap-1">
        <MiniCell figure={2} mark="clear" />
        <MiniCell figure={2} mark="clear" />
        <MiniCell figure={2} mark="clear" />
        <MiniCell figure={1} />
      </div>
    ),
  },
  {
    title: 'Encadena combos',
    body: () => (
      <>
        Cada turno seguido en que limpias algo sube tu combo: x2, x3, x4… Al llegar a x{REWARD_EVERY_COMBO} ganas
        un ítem al azar. Si un turno no limpia nada, el combo vuelve a cero.
      </>
    ),
    visual: () => (
      <div class="flex items-end gap-2 font-bold">
        <span class="text-corn">x1</span>
        <span class="text-lg text-ember">x2</span>
        <span class="text-xl text-ember">x3</span>
        <span class="text-2xl text-red-400">x{REWARD_EVERY_COMBO}!</span>
      </div>
    ),
  },
  {
    title: 'Tus ítems del día',
    body: () => (
      <>
        Están abajo, junto a la ficha. <b>Picante</b> ({STARTING_KIT.chili}): tócalo y luego toca el tablero para
        quemar un área de 3x3 y hacer espacio. <b>Vista</b> ({STARTING_KIT.peek}): ves la siguiente ficha.{' '}
        <b>Giro</b> ({STARTING_KIT.rotate}): puedes girar la ficha tocándola. Vista y Giro duran {ITEM_TURNS} turnos.
      </>
    ),
    visual: () => (
      <div class="flex items-center gap-5">
        <ChiliIcon size={36} />
        <EyeIcon size={32} class="text-leaf-bright" />
        <RotateIcon size={32} class="text-leaf-bright" />
      </div>
    ),
  },
  {
    title: `${ATTEMPTS_PER_DAY} intentos al día`,
    body: () => (
      <>
        Si la ficha ya no entra en el tablero y no te quedan picantes, el intento termina. Tienes{' '}
        {ATTEMPTS_PER_DAY} intentos con las mismas fichas, cada uno con la olla llena y tu kit completo. Al ranking
        va el intento en que más juanes comiste.
      </>
    ),
    visual: () => (
      <div class="flex gap-1">
        <For each={Array.from({ length: ATTEMPTS_PER_DAY }, (_, i) => i + 1)}>
          {(n) => (
            <span class="flex h-10 w-10 items-center justify-center rounded-lg bg-cell font-bold text-leaf-bright">
              {n}
            </span>
          )}
        </For>
      </div>
    ),
  },
];

export function Tutorial(props: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [step, setStep] = createSignal(0);
  const current = () => steps[step()]!;
  const last = () => step() === steps.length - 1;

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (open) setStep(0);
        props.onOpenChange(open);
      }}
    >
      <DialogBackdrop />
      <DialogContent>
        <div class="flex flex-col gap-4">
          <div class="text-xs text-mist">
            Cómo jugar · {step() + 1}/{steps.length}
          </div>
          <div class="flex h-24 items-center justify-center rounded-lg bg-board">{current().visual()}</div>
          <DialogTitle class="text-lg font-bold">{current().title}</DialogTitle>
          <DialogDescription class="leading-relaxed text-mist">{current().body()}</DialogDescription>
          <div class="flex justify-center gap-1.5" aria-hidden="true">
            <For each={steps}>
              {(_, i) => (
                <span class={['h-1.5 w-6 rounded-full', i() === step() ? 'bg-leaf-bright' : 'bg-cell']} />
              )}
            </For>
          </div>
          <div class="flex justify-between gap-2">
            <Button class="push" disabled={step() === 0} ref={clicky()} onClick={() => setStep((s) => s - 1)}>
              <ChevronLeftIcon size={18} /> Atrás
            </Button>
            <Show
              when={!last()}
              fallback={
                <DialogClose class="push" data-tone="leaf" ref={clicky()}>
                  ¡A jugar!
                </DialogClose>
              }
            >
              <Button class="push" data-tone="leaf" ref={clicky()} onClick={() => setStep((s) => s + 1)}>
                Siguiente <ChevronRightIcon size={18} />
              </Button>
            </Show>
          </div>
        </div>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
