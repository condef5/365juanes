import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { ATTEMPTS_PER_DAY } from '../engine/attempts';
import { ITEM_TURNS, POT_SIZE, REWARD_EVERY_COMBO } from '../engine/game';
import type { DailyGame } from './daily-game';
import { ChiliIcon, EyeIcon, LockIcon, PotIcon, RotateIcon } from './icons';
import { Piece } from './Piece';

function Stat(props: { label: string; children: JSX.Element; hot?: boolean; class?: string }) {
  return (
    <div
      class={['combo-meter flex flex-col justify-center gap-1 rounded-lg bg-surface px-3 py-1.5', props.class]}
      data-hot={props.hot ? '' : undefined}
    >
      <span class="text-xs font-medium uppercase leading-none tracking-wide text-muted">{props.label}</span>
      {props.children}
    </div>
  );
}

export function Hud(props: { game: DailyGame }) {
  const game = props.game;
  const comboStep = () => game.state().combo % REWARD_EVERY_COMBO;
  return (
    <div class="grid w-full grid-cols-[auto_1fr_1.4fr] gap-2">
      <Stat label="Intento">
        <span class="font-mono text-lg font-semibold leading-none tabular-nums">
          {game.summary().attempt}
          <span class="text-sm text-muted">/{ATTEMPTS_PER_DAY}</span>
        </span>
      </Stat>
      <Stat label="Combo" hot={game.state().combo >= 3}>
        <span
          class="flex h-[18px] items-center gap-1"
          aria-label={`Combo ${game.state().combo}. Al llegar a ${REWARD_EVERY_COMBO} ganas una ayuda.`}
        >
          <For each={Array.from({ length: REWARD_EVERY_COMBO }, (_, i) => i)}>
            {(i) => (
              <span
                class={[
                  'h-2.5 w-2.5 rounded-full border',
                  i < comboStep() ? 'border-accent bg-accent' : 'border-line bg-transparent',
                ]}
              />
            )}
          </For>
        </span>
      </Stat>
      <Stat label="Comidos">
        <span class="flex items-center gap-2">
          <PotIcon size={16} class="shrink-0 text-muted" />
          <span class="font-mono text-lg font-semibold leading-none tabular-nums" aria-live="polite">
            {game.eaten()}
            <span class="text-sm text-muted">/{POT_SIZE}</span>
          </span>
        </span>
        <span
          class="h-1 overflow-hidden rounded-full bg-raised"
          role="progressbar"
          aria-label="Juanes comidos"
          aria-valuemin={0}
          aria-valuemax={POT_SIZE}
          aria-valuenow={game.eaten()}
        >
          <span
            class="block h-full rounded-full bg-accent transition-[width] duration-200 ease-out"
            style={{ width: `${Math.max(2, (game.eaten() / POT_SIZE) * 100)}%` }}
          />
        </span>
      </Stat>
    </div>
  );
}

function ItemButton(props: {
  name: string;
  description: string;
  icon: JSX.Element;
  count: number;
  activeTurns: number;
  tone?: 'accent' | 'danger';
  pressed?: boolean;
  disabled: boolean;
  compact?: boolean;
  onClick: () => void;
}) {
  const spent = () => props.count === 0 && props.activeTurns === 0;
  return (
    <button
      type="button"
      class={['push h-full gap-1 p-1', props.compact ? 'flex-row gap-1.5 px-2' : 'flex-col']}
      data-tone={props.tone ?? 'item'}
      data-spent={spent() ? '' : undefined}
      disabled={props.disabled}
      title={props.description}
      aria-label={`${props.name}: ${props.description}. Te quedan ${props.count}`}
      aria-pressed={props.pressed === undefined ? undefined : props.pressed ? 'true' : 'false'}
      onClick={() => props.onClick()}
    >
      <span class="flex shrink-0">{props.icon}</span>
      <span class="text-xs font-semibold leading-none">{props.name}</span>
      <span class="font-mono text-xs leading-none opacity-80">
        {spent() ? 'Agotado' : props.activeTurns > 0 ? `${props.activeTurns} turnos` : `×${props.count}`}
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
              'text-muted': hint().tone === 'info',
              'font-semibold text-accent': hint().tone === 'warn',
              'font-semibold text-danger': hint().tone === 'chili',
            }}
          >
            {hint().text}
          </span>
        )}
      </Show>
    </p>
  );
}

type DockLayout = 'row' | 'stack' | 'grid' | 'grid4' | 'tetris';

// Temporary: compare dock layouts with ?dock=row|stack|grid|grid4|tetris.
export const dockLayout = (): DockLayout => {
  const value = new URLSearchParams(location.search).get('dock');
  return value === 'stack' || value === 'grid' || value === 'grid4' || value === 'tetris' ? value : 'row';
};

// Tetris-style: the platos wait above the mesa, the next ones queue beside them.
export function Tray(props: { game: DailyGame }) {
  const game = props.game;
  return (
    <div class="flex h-[84px] w-full shrink-0 items-stretch justify-center gap-2 pl-16">
      <CurrentPlatos game={game} class="w-36" size={{ horizontal: '48px', vertical: '28px' }} />
      <Upcoming game={game} class="w-20" size="22px" />
    </div>
  );
}

export function AyudasColumn(props: { game: DailyGame }) {
  return (
    <div class="flex w-14 shrink-0 flex-col gap-2 self-center" role="group" aria-label="Ayudas">
      <Ayudas game={props.game} />
    </div>
  );
}

function CurrentPlatos(props: { game: DailyGame; class?: string; size: { horizontal: string; vertical: string } }) {
  const game = props.game;
  return (
    <Show when={game.currentPiece()}>
      {(piece) => (
        <button
          type="button"
          class={['push relative h-full flex-col gap-1 p-1 ring-2 ring-accent', props.class]}
          data-nudge={game.lockNudge() ? '' : undefined}
          aria-label={
            game.canRotate()
              ? `Tus platos, en ${game.orientation()}. Toca para girarlos`
              : `Tus platos, en ${game.orientation()}, no se pueden girar`
          }
          onClick={() => game.rotate()}
        >
          <span class="flex flex-1 items-center justify-center">
            <Piece piece={piece()} orientation={game.orientation()} size={props.size[game.orientation()]} />
          </span>
          <span class="flex items-center gap-1 text-xs font-medium leading-none text-muted">
            <Show when={game.canRotate()} fallback={<LockIcon size={11} />}>
              <RotateIcon size={11} class="text-accent" />
            </Show>
            {game.canRotate() ? 'Toca: girar' : 'Fijos'}
          </span>
        </button>
      )}
    </Show>
  );
}

function Upcoming(props: { game: DailyGame; class?: string; size: string }) {
  const game = props.game;
  return (
    <div
      class={['flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line', props.class]}
      aria-label="Siguientes platos"
    >
      <span class="flex flex-1 items-center">
        <Show
          when={game.canPeek() && game.upcomingPiece()}
          fallback={<EyeIcon size={18} class="text-muted opacity-60" />}
        >
          {(next) => <Piece piece={next().figures} orientation={next().orientation} size={props.size} />}
        </Show>
      </span>
      <span class="pb-1 text-xs leading-none text-muted">Siguen</span>
    </div>
  );
}

export function Ayudas(props: { game: DailyGame; compact?: boolean }) {
  const game = props.game;
  const inventory = () => game.state().inventory;
  return (
    <>
      <ItemButton
        name={game.chiliArmed() ? 'Cancelar' : 'Picante'}
        description="Quema un área de 3×3 para hacer espacio"
        icon={<ChiliIcon size={props.compact ? 20 : 24} class={game.chiliArmed() ? undefined : 'text-danger'} />}
        count={inventory().chili}
        activeTurns={0}
        tone={game.chiliArmed() ? 'danger' : undefined}
        pressed={game.chiliArmed()}
        disabled={inventory().chili === 0 || game.busy()}
        compact={props.compact}
        onClick={() => game.toggleChili()}
      />
      <ItemButton
        name="Vista"
        description={`Muestra los platos que siguen por ${ITEM_TURNS} turnos`}
        icon={<EyeIcon size={props.compact ? 18 : 22} />}
        count={inventory().peek}
        activeTurns={game.state().peekTurns}
        tone={game.canPeek() ? 'accent' : undefined}
        disabled={game.busy() || (inventory().peek === 0 && !game.canPeek())}
        compact={props.compact}
        onClick={() => game.activate('peek')}
      />
      <ItemButton
        name="Giro"
        description={`Permite girar tus platos por ${ITEM_TURNS} turnos`}
        icon={<RotateIcon size={props.compact ? 18 : 22} />}
        count={inventory().rotate}
        activeTurns={game.state().rotateTurns}
        tone={game.canRotate() ? 'accent' : undefined}
        disabled={game.busy() || (inventory().rotate === 0 && !game.canRotate())}
        compact={props.compact}
        onClick={() => game.activate('rotate')}
      />
    </>
  );
}

export function Dock(props: { game: DailyGame }) {
  const game = props.game;
  const layout = dockLayout();
  if (layout === 'stack') {
    return (
      <div class="flex w-full shrink-0 flex-col gap-2 pt-1">
        <div class="flex h-[84px] gap-2">
          <CurrentPlatos game={game} class="flex-1" size={{ horizontal: '44px', vertical: '28px' }} />
          <Upcoming game={game} class="w-24" size="24px" />
        </div>
        <div class="grid h-11 grid-cols-3 gap-2" role="group" aria-label="Ayudas">
          <Ayudas game={game} compact />
        </div>
      </div>
    );
  }
  if (layout === 'grid') {
    return (
      <div class="grid h-[128px] w-full shrink-0 grid-cols-2 grid-rows-2 gap-2 pt-1">
        <div class="row-span-2 flex">
          <CurrentPlatos game={game} class="flex-1" size={{ horizontal: '48px', vertical: '40px' }} />
        </div>
        <div class="row-span-2 grid grid-cols-2 grid-rows-2 gap-2" role="group" aria-label="Ayudas">
          <Upcoming game={game} size="18px" />
          <Ayudas game={game} />
        </div>
      </div>
    );
  }
  if (layout === 'grid4') {
    return (
      <div class="grid h-[120px] w-full shrink-0 grid-cols-2 grid-rows-2 gap-2 pt-1">
        <div class="flex gap-2">
          <CurrentPlatos game={game} class="flex-1" size={{ horizontal: '30px', vertical: '18px' }} />
          <Upcoming game={game} class="w-12" size="14px" />
        </div>
        <Ayudas game={game} compact />
      </div>
    );
  }
  return (
    <div class="flex h-[88px] w-full shrink-0 items-stretch gap-2 pt-1">
      <CurrentPlatos game={game} class="w-[104px] shrink-0" size={{ horizontal: '40px', vertical: '28px' }} />
      <Upcoming game={game} class="w-14" size="18px" />
      <div class="grid flex-1 grid-cols-3 gap-2" role="group" aria-label="Ayudas">
        <Ayudas game={game} />
      </div>
    </div>
  );
}
