import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import { For, Show } from 'solid-js';
import { POT_SIZE, type Figure } from '../engine/game';
import { clicky } from '../sound';
import { CloseIcon, PotIcon } from './icons';
import { helpCopy, introCopy } from './onboarding';
import { spriteStyle } from './sprite';

function MiniCell(props: { figure?: Figure; mark?: 'clear' | 'ghost' }) {
  return (
    <div
      class={[
        'relative h-9 w-9 rounded bg-raised',
        { 'ring-2 ring-accent': props.mark === 'clear', 'outline-2 outline-dashed outline-accent': props.mark === 'ghost' },
      ]}
    >
      <Show when={props.figure !== undefined}>
        <div
          class={['sprite absolute inset-0.5', { 'opacity-50': props.mark === 'ghost' }]}
          style={spriteStyle(props.figure ?? 0)}
        />
      </Show>
    </div>
  );
}

function MatchRow() {
  return (
    <div class="flex gap-1">
      <MiniCell figure={2} mark="clear" />
      <MiniCell figure={2} mark="clear" />
      <MiniCell figure={2} mark="clear" />
    </div>
  );
}

export type TutorialMode = 'intro' | 'help';

export function Tutorial(props: { open: boolean; mode: TutorialMode; onOpenChange: (open: boolean) => void }) {
  const intro = () => props.mode === 'intro';

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <div class="flex flex-col gap-4">
          <div class="flex flex-col items-center gap-3 rounded-lg bg-surface py-5">
            <div class="flex items-center gap-3 font-mono text-3xl font-bold tabular-nums">
              <PotIcon size={40} class="text-accent" />
              {POT_SIZE}
            </div>
            <MatchRow />
          </div>
          <DialogTitle class="text-lg font-bold">{intro() ? introCopy.title : helpCopy.title}</DialogTitle>
          <Show
            when={intro()}
            fallback={
              <div class="flex flex-col gap-3">
                <For each={helpCopy.steps}>
                  {(step, i) => {
                    const body = () => (
                      <>
                        <span class="font-mono font-semibold text-ink">{i() + 1}.</span> {step}
                      </>
                    );
                    return i() === 0 ? (
                      <DialogDescription class="leading-relaxed text-muted">{body()}</DialogDescription>
                    ) : (
                      <p class="leading-relaxed text-muted">{body()}</p>
                    );
                  }}
                </For>
              </div>
            }
          >
            <DialogDescription class="leading-relaxed text-muted">{introCopy.how}</DialogDescription>
          </Show>
          <DialogClose class="push w-full" data-tone="accent" ref={clicky()}>
            {intro() ? introCopy.action : helpCopy.action}
          </DialogClose>
        </div>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
