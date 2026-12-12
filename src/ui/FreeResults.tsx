import { Button } from '@ui-sdk/solid/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import { Show } from 'solid-js';
import { clicky } from '../sound';
import type { FreeBest } from '../storage';
import { pluralize } from './format';
import { CloseIcon, RotateIcon, ShareIcon, TrophyIcon } from './icons';
import { useCountUp } from './FinishPanel';
import { NameForm } from './NameForm';
import { PlayerChip, type PlayerIntent } from './Player';

function SectionLabel(props: { children: string }) {
  return <h3 class="text-xs font-bold uppercase tracking-widest text-muted">{props.children}</h3>;
}

export function FreeResults(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eaten: number;
  pieces: number;
  best: FreeBest | null;
  previousBest: number | null;
  isNewRecord: boolean;
  playerName: string;
  onSaveName: (name: string) => Promise<void>;
  onOpenPlayer: (intent?: PlayerIntent) => void;
  onPlayAgain: () => void;
  onShare: () => void;
  onShowRanking: () => void;
}) {
  const shownEaten = useCountUp(() => props.eaten);
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="results">
        <div class="flex flex-col gap-5">
          <header class="flex flex-col items-center gap-1 px-10 pt-1 text-center">
            <p class="text-xs font-medium uppercase tracking-wide text-muted">365 juanes · Modo libre</p>
            <DialogTitle class="text-2xl font-extrabold leading-tight">
              {props.isNewRecord ? '¡Nuevo récord!' : 'Se llenó la mesa'}
            </DialogTitle>
            <DialogDescription class="text-sm text-muted">
              Sin límite de intentos · sin combos
            </DialogDescription>
          </header>

          <section class="results-hero" data-centered>
            <Show when={props.isNewRecord && props.previousBest !== null}>
              <span class="rounded-full bg-accent px-3 py-0.5 text-xs font-semibold text-accent-ink">
                Antes: {props.previousBest}
              </span>
            </Show>
            <span class="font-mono text-6xl font-semibold leading-none text-accent tabular-nums">
              {shownEaten()}
            </span>
            <span class="text-sm text-muted">juanes comidos</span>
            <span class="font-mono text-xs text-muted tabular-nums">
              {props.pieces} {pluralize(props.pieces, 'plato', 'platos')} en la mesa
            </span>
          </section>

          <Show when={props.best && props.best.eaten > props.eaten}>
            <p class="text-center text-sm text-muted">
              Tu récord en libre: <b class="font-mono text-ink">{props.best?.eaten}</b> juanes
            </p>
          </Show>

          <section class="flex flex-col gap-2">
            <SectionLabel>Ranking libre</SectionLabel>
            <Show
              when={props.best?.rank !== undefined}
              fallback={
                <Show
                  when={props.playerName}
                  fallback={
                    <div class="flex flex-col gap-1.5">
                      <NameForm
                        name=""
                        hint="Ponte un nombre para entrar al ranking libre."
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
                  <div class="flex items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3">
                    <PlayerChip name={props.playerName} onClick={() => props.onOpenPlayer('home')} />
                    <Button class="push px-3 py-2 text-sm" ref={clicky()} onClick={() => props.onShowRanking()}>
                      <TrophyIcon size={16} /> Ver
                    </Button>
                  </div>
                </Show>
              }
            >
              <div class="flex items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3">
                <span class="text-sm">
                  Puesto <b class="font-mono text-lg text-accent">#{props.best?.rank}</b>{' '}
                  <span class="text-muted">de {props.best?.total}</span>
                </span>
                <Button class="push px-3 py-2 text-sm" ref={clicky()} onClick={() => props.onShowRanking()}>
                  <TrophyIcon size={16} /> Ver
                </Button>
              </div>
            </Show>
          </section>

          <div class="flex flex-col gap-2">
            <Button class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={() => props.onPlayAgain()}>
              <RotateIcon size={18} /> Jugar de nuevo
            </Button>
            <Button class="push w-full py-2.5 text-sm" ref={clicky()} onClick={() => props.onShare()}>
              <ShareIcon size={16} class="text-accent" /> Compartir mi mesa
            </Button>
          </div>
        </div>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
