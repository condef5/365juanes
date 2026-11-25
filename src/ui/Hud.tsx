import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ATTEMPTS_PER_DAY } from '../engine/attempts';
import { ITEM_TURNS, POT_SIZE } from '../engine/game';
import type { DailyGame } from './daily-game';
import { ChiliIcon, EyeIcon, FlameIcon, LockIcon, PotIcon, RotateIcon } from './icons';
import { Piece } from './Piece';

function Stat(props: { label: string; children: JSX.Element; hot?: boolean }) {
  return (
    <div
      class="combo-meter flex items-center justify-center gap-1.5 rounded-lg bg-board px-2 py-1.5"
      data-hot={props.hot ? '' : undefined}
    >
      <span class="text-[10px] uppercase tracking-wide text-mist">{props.label}</span>
      <span class="flex items-center gap-1 text-lg font-bold leading-none tabular-nums">{props.children}</span>
    </div>
  );
}

export function Hud(props: { game: DailyGame }) {
  const game = props.game;
  return (
    <div class="flex w-full flex-col gap-1.5">
      <div class="grid grid-cols-3 gap-1.5">
        <Stat label="Intento">
          {game.summary().attempt}
          <span class="text-xs text-mist">/{ATTEMPTS_PER_DAY}</span>
        </Stat>
        <Stat label="Combo" hot={game.state().combo >= 3}>
          <Show when={game.state().combo > 0} fallback="—">
            <span class={['flex items-center gap-0.5', { 'text-ember': game.state().combo >= 2 }]}>
              <FlameIcon size={16} />x{game.state().combo}
            </span>
          </Show>
        </Stat>
        <Stat label="Quedan">
          <span class="flex items-center gap-1" aria-live="polite">
            <PotIcon size={16} class="text-corn" />
            {game.state().remaining}
          </span>
        </Stat>
      </div>
      <div
        class="h-1.5 overflow-hidden rounded-full bg-board"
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

function ItemButton(props: {
  name: string;
  label: string;
  icon: JSX.Element;
  count: number;
  activeTurns: number;
  tone?: 'leaf' | 'corn';
  pressed?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      class="push relative h-full flex-col gap-1 p-1"
      data-tone={props.tone ?? 'item'}
      disabled={props.disabled}
      aria-label={props.label}
      aria-pressed={props.pressed === undefined ? undefined : props.pressed ? 'true' : 'false'}
      onClick={() => props.onClick()}
    >
      {props.icon}
      <span class="text-xs font-bold leading-none">
        {props.activeTurns > 0 ? `${props.activeTurns} turnos` : props.name}
      </span>
      <span
        class="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-corn px-1 text-[11px] font-bold text-night shadow"
        aria-hidden="true"
      >
        {props.count}
      </span>
    </button>
  );
}

export function Hint(props: { game: DailyGame }) {
  return (
    <p
      class="flex h-5 w-full shrink-0 items-center justify-center text-center text-xs leading-none"
      aria-live="polite"
    >
      <Show when={props.game.hint()}>
        {(hint) => (
          <span
            class={{
              'text-mist': hint().tone === 'info',
              'font-bold text-corn': hint().tone === 'warn',
              'font-bold text-red-300': hint().tone === 'chili',
            }}
          >
            {hint().text}
          </span>
        )}
      </Show>
    </p>
  );
}

export function Dock(props: { game: DailyGame }) {
  const game = props.game;
  const inventory = () => game.state().inventory;
  return (
    <div class="flex h-[82px] w-full shrink-0 items-stretch gap-2 pt-1.5">
      <Show when={game.currentPiece()}>
        {(piece) => (
          <button
            type="button"
            class="push relative aspect-square h-full shrink-0 p-0"
            data-nudge={game.lockNudge() ? '' : undefined}
            aria-label={
              game.canRotate()
                ? `Girar ficha, ahora ${game.orientation()}`
                : `Ficha ${game.orientation()}, sin giro`
            }
            onClick={() => game.rotate()}
          >
            <Piece piece={piece()} orientation={game.orientation()} size="32px" />
            <Show
              when={game.canRotate()}
              fallback={<LockIcon size={12} class="absolute right-1.5 top-1.5 text-mist" />}
            >
              <RotateIcon size={12} class="absolute right-1.5 top-1.5 text-leaf-bright" />
            </Show>
          </button>
        )}
      </Show>
      <div
        class="flex w-12 shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-board/70"
        aria-label="Siguiente ficha"
      >
        <span class="text-[9px] uppercase tracking-wide text-mist">Sig.</span>
        <Show when={game.canPeek() && game.upcomingPiece()} fallback={<span class="text-xl font-bold text-mist">?</span>}>
          {(next) => <Piece piece={next().figures} orientation={next().orientation} size="18px" />}
        </Show>
      </div>
      <div class="grid flex-1 grid-cols-3 gap-2" role="group" aria-label="Ítems">
        <ItemButton
          name={game.chiliArmed() ? 'Cancelar' : 'Picante'}
          label={`Picante, quema 3x3. Te quedan ${inventory().chili}`}
          icon={<ChiliIcon size={28} />}
          count={inventory().chili}
          activeTurns={0}
          tone={game.chiliArmed() ? 'corn' : undefined}
          pressed={game.chiliArmed()}
          disabled={inventory().chili === 0 || game.busy()}
          onClick={() => game.toggleChili()}
        />
        <ItemButton
          name="Vista"
          label={`Ver la siguiente ficha por ${ITEM_TURNS} turnos. Te quedan ${inventory().peek}`}
          icon={<EyeIcon size={26} />}
          count={inventory().peek}
          activeTurns={game.state().peekTurns}
          tone={game.canPeek() ? 'leaf' : undefined}
          disabled={game.busy() || (inventory().peek === 0 && !game.canPeek())}
          onClick={() => game.activate('peek')}
        />
        <ItemButton
          name="Giro"
          label={`Girar fichas por ${ITEM_TURNS} turnos. Te quedan ${inventory().rotate}`}
          icon={<RotateIcon size={26} />}
          count={inventory().rotate}
          activeTurns={game.state().rotateTurns}
          tone={game.canRotate() ? 'leaf' : undefined}
          disabled={game.busy() || (inventory().rotate === 0 && !game.canRotate())}
          onClick={() => game.activate('rotate')}
        />
      </div>
    </div>
  );
}
