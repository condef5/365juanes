import { Show } from 'solid-js';
import { ATTEMPTS_PER_DAY } from '../engine/attempts';
import { ITEM_TURNS, POT_SIZE } from '../engine/game';
import type { DailyGame } from './daily-game';
import { ChiliIcon, EyeIcon, FlameIcon, LockIcon, PotIcon, RotateIcon } from './icons';
import { Piece } from './Piece';

export function Hud(props: { game: DailyGame }) {
  const game = props.game;
  return (
    <div class="flex w-full flex-col gap-2">
      <div class="grid grid-cols-3 gap-2 text-center">
        <div class="rounded-lg bg-board px-2 py-1.5">
          <div class="text-[11px] uppercase tracking-wide text-mist">Intento</div>
          <div class="text-xl font-bold tabular-nums">
            {game.summary().attempt}
            <span class="text-sm text-mist">/{ATTEMPTS_PER_DAY}</span>
          </div>
        </div>
        <div class="combo-meter rounded-lg bg-board px-2 py-1.5" data-hot={game.state().combo >= 3 ? '' : undefined}>
          <div class="text-[11px] uppercase tracking-wide text-mist">Combo</div>
          <div
            class={[
              'flex items-center justify-center gap-1 text-xl font-bold tabular-nums',
              { 'text-ember': game.state().combo >= 2 },
            ]}
          >
            <Show when={game.state().combo > 0} fallback="—">
              <FlameIcon size={18} />x{game.state().combo}
            </Show>
          </div>
        </div>
        <div class="rounded-lg bg-board px-2 py-1.5">
          <div class="text-[11px] uppercase tracking-wide text-mist">Quedan</div>
          <div class="flex items-center justify-center gap-1 text-xl font-bold tabular-nums" aria-live="polite">
            <PotIcon size={18} class="text-corn" />
            {game.state().remaining}
          </div>
        </div>
      </div>
      <div
        class="h-2 overflow-hidden rounded-full bg-board"
        role="progressbar"
        aria-label="Juanes comidos"
        aria-valuemin={0}
        aria-valuemax={POT_SIZE}
        aria-valuenow={game.eaten()}
      >
        <div
          class="h-full rounded-full bg-leaf-bright transition-[width] duration-500"
          style={{ width: `${(game.eaten() / POT_SIZE) * 100}%` }}
        />
      </div>
    </div>
  );
}

export function Tray(props: { game: DailyGame }) {
  const game = props.game;
  return (
    <div class="flex w-full items-center justify-center gap-4">
      <Show when={game.currentPiece()}>
        {(piece) => (
          <button
            type="button"
            class="push relative h-[min(132px,17dvh)] w-[min(132px,17dvh)] shrink-0 p-0"
            data-nudge={game.lockNudge() ? '' : undefined}
            aria-label={
              game.canRotate()
                ? `Girar ficha, ahora ${game.orientation()}`
                : `Ficha ${game.orientation()}, sin giro`
            }
            onClick={() => game.rotate()}
          >
            <Piece piece={piece()} orientation={game.orientation()} size="min(56px, 7dvh)" />
            <Show when={!game.canRotate()}>
              <LockIcon size={14} class="absolute right-2 top-2 text-mist" />
            </Show>
          </button>
        )}
      </Show>
      <div class="flex w-24 flex-col items-center gap-1 text-xs text-mist" aria-label="Siguiente ficha">
        <span>Siguiente</span>
        <div class="flex h-[min(80px,10dvh)] w-24 items-center justify-center rounded-lg bg-board/70">
          <Show when={game.canPeek() && game.upcomingPiece()} fallback={<span class="text-2xl font-bold">?</span>}>
            {(next) => <Piece piece={next().figures} orientation={next().orientation} size="min(32px, 4dvh)" />}
          </Show>
        </div>
        <Show when={game.canRotate()}>
          <button type="button" class="push mt-1 px-2 py-1 text-xs" onClick={() => game.rotate()}>
            <RotateIcon size={14} /> Girar <kbd class="text-mist">R</kbd>
          </button>
        </Show>
      </div>
    </div>
  );
}

export function ItemBar(props: { game: DailyGame }) {
  const game = props.game;
  const inventory = () => game.state().inventory;
  return (
    <div class="grid w-full grid-cols-3 gap-2" role="group" aria-label="Ítems">
      <button
        type="button"
        class="push flex-col gap-0.5 px-1 py-2"
        data-tone={game.chiliArmed() ? 'corn' : undefined}
        disabled={inventory().chili === 0 || game.busy()}
        aria-label={`Picante, quema 3x3. Te quedan ${inventory().chili}`}
        aria-pressed={game.chiliArmed() ? 'true' : 'false'}
        onClick={() => game.toggleChili()}
      >
        <ChiliIcon size={26} />
        <span class="text-xs">{game.chiliArmed() ? 'Elige casilla' : `Picante ×${inventory().chili}`}</span>
      </button>
      <button
        type="button"
        class="push flex-col gap-0.5 px-1 py-2"
        data-tone={game.canPeek() ? 'leaf' : undefined}
        disabled={game.busy() || (inventory().peek === 0 && !game.canPeek())}
        aria-label={`Ver la siguiente ficha por ${ITEM_TURNS} turnos. Te quedan ${inventory().peek}`}
        onClick={() => game.activate('peek')}
      >
        <EyeIcon size={24} />
        <span class="text-xs">
          {game.canPeek() ? `Activo ${game.state().peekTurns}` : `Vista ×${inventory().peek}`}
        </span>
      </button>
      <button
        type="button"
        class="push flex-col gap-0.5 px-1 py-2"
        data-tone={game.canRotate() ? 'leaf' : undefined}
        disabled={game.busy() || (inventory().rotate === 0 && !game.canRotate())}
        aria-label={`Girar fichas por ${ITEM_TURNS} turnos. Te quedan ${inventory().rotate}`}
        onClick={() => game.activate('rotate')}
      >
        <RotateIcon size={24} />
        <span class="text-xs">
          {game.canRotate() ? `Activo ${game.state().rotateTurns}` : `Giro ×${inventory().rotate}`}
        </span>
      </button>
    </div>
  );
}
