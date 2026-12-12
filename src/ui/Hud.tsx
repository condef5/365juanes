import type { JSX } from '@solidjs/web';
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js';
import { MAX_HELD_ATTEMPTS, type CountdownKind, msUntilNextWindow } from '../engine/windows';
import { ITEM_TURNS, POT_SIZE, REWARD_EVERY_COMBO } from '../engine/game';
import type { DailyGame } from './daily-game';
import type { FreeGame } from './free-game';
import type { PlayableGame } from './game-controller';
import { CharapitaIcon, LockIcon, PotIcon, RotateIcon, TrophyIcon } from './icons';
import {
  counted,
  intentosLabel,
  intentosSubline,
  nextAttemptsAtCopy,
  nextAttemptsCopy,
  nextAttemptsLabel,
  pluralize,
  showNextWindowHint,
  windowCountdownParts,
} from './format';
import { previewAttemptsLeft, previewHintNextWindow } from './preview';
import { Piece } from './Piece';

function Stat(props: { label: string; children: JSX.Element; hot?: boolean; class?: string }) {
  return (
    <div
      class={['combo-meter stat-card flex flex-col justify-center gap-1 rounded-xl px-3 py-1.5', props.class]}
      data-hot={props.hot ? '' : undefined}
    >
      <span class="text-xs font-medium uppercase leading-none tracking-wide text-muted">{props.label}</span>
      {props.children}
    </div>
  );
}

function CountdownUnit(props: { value: string; unit: string; pulse?: boolean }) {
  return (
    <span class="attempts-unit">
      <span class={props.pulse ? 'attempts-digits attempts-digits-tick' : 'attempts-digits'}>{props.value}</span>
      <span class="attempts-suffix">{props.unit}</span>
    </span>
  );
}

export function AttemptsCountdown(props: {
  kind: CountdownKind;
  reloadWhen?: boolean;
  class?: string;
  capitalize?: boolean;
}) {
  const [now, setNow] = createSignal(Date.now());
  onSettled(() => {
    const id = setInterval(() => {
      const next = Date.now();
      const previous = msUntilNextWindow(now());
      const upcoming = msUntilNextWindow(next);
      setNow(next);
      if (props.reloadWhen && upcoming > previous) location.reload();
    }, 1000);
    return () => clearInterval(id);
  });
  const remaining = () => msUntilNextWindow(now());
  const parts = () => windowCountdownParts(remaining());
  const announced = () => nextAttemptsCopy(remaining(), props.kind);
  const label = () => {
    const text = nextAttemptsLabel(props.kind);
    if (!props.capitalize) return text.charAt(0).toLowerCase() + text.slice(1);
    return text;
  };
  return (
    <div class={['attempts-countdown', props.class]} role="status" aria-live="polite" aria-label={announced()}>
      <span class="attempts-lead">
        <span class="attempts-pot">
          <PotIcon size={14} />
        </span>
        <span class="attempts-label">{label()}</span>
      </span>
      <Show when={props.kind !== 'full'}>
        <span class="attempts-clock" aria-hidden="true">
          <CountdownUnit value={parts().hours} unit="h" />
          <CountdownUnit value={parts().minutes} unit="min" />
          <CountdownUnit value={parts().seconds} unit="s" pulse />
        </span>
      </Show>
    </div>
  );
}

function AttemptsMeter(props: { left: number; countdownKind?: CountdownKind; attempt?: number; finished?: boolean }) {
  const [bump, setBump] = createSignal(false);
  const [now, setNow] = createSignal(Date.now());
  onSettled(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  });
  let last = props.left;
  createEffect(
    () => props.left,
    (left) => {
      if (left === last) return;
      last = left;
      setBump(false);
      requestAnimationFrame(() => setBump(true));
    },
  );
  const showAttempt = () => props.finished === true && (props.attempt ?? 0) > 0;
  const announced = () =>
    props.left <= 0
      ? 'Sin intentos'
      : `Te ${pluralize(props.left, 'queda', 'quedan')} ${counted(props.left, 'intento')}`;
  return (
    <Stat label={showAttempt() ? 'Intento' : intentosLabel(props.left)} class="attempts-stat">
      <span class="attempts-meter" aria-label={showAttempt() ? `Intento ${props.attempt} de hoy. ${announced()}` : announced()}>
        <span class="flex items-center gap-2">
          <span
            class="attempts-count font-mono text-lg font-semibold leading-none tabular-nums"
            data-bump={bump() ? '' : undefined}
          >
            {showAttempt() ? props.attempt : props.left}
          </span>
          <span class="attempts-pips" aria-hidden="true">
            <For each={Array.from({ length: MAX_HELD_ATTEMPTS }, (_, i) => i)}>
              {(i) => <span class="attempts-pip" data-on={i < props.left ? '' : undefined} />}
            </For>
          </span>
        </span>
        <span class="attempts-subline text-[11px] font-semibold leading-none text-muted">
          {intentosSubline(
            props.left,
            props.left <= 0
              ? { ms: msUntilNextWindow(now()), kind: props.countdownKind ?? 'next' }
              : undefined,
            { finished: props.finished },
          )}
        </span>
      </span>
    </Stat>
  );
}

export function Hud(props: { game: DailyGame; hintNextWindow?: boolean }) {
  const game = props.game;
  const left = () => previewAttemptsLeft() ?? game.summary().attemptsLeft;
  const comboStep = () => game.state().combo % REWARD_EVERY_COMBO;
  const playing = () => game.state().status === 'playing' && !game.finished();
  const finished = () => game.finished();
  return (
    <div class="flex w-full flex-col gap-1.5" data-hud data-finished={finished() ? '' : undefined}>
      <div class={['grid w-full gap-2', finished() ? 'grid-cols-2' : 'grid-cols-[auto_1fr_1.4fr]']}>
      <AttemptsMeter
        left={left()}
        countdownKind={game.summary().countdownKind}
        attempt={game.summary().attempt}
        finished={finished()}
      />
      <Stat label={finished() ? 'Mejor combo' : 'Combo'} hot={!finished() && game.state().combo >= 3}>
        <Show
          when={finished()}
          fallback={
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
          }
        >
          {/* The attempt is over: the running combo is always 0, so show the best streak it reached. */}
          <span
            class="flex h-[18px] items-baseline gap-1 font-mono text-lg font-semibold leading-none tabular-nums"
            aria-label={`Mejor combo del intento: ${game.state().bestCombo}`}
          >
            <span class="text-sm text-muted">×</span>
            {game.state().bestCombo}
          </span>
        </Show>
      </Stat>
      {/* Once the attempt ends the result card owns the score, so COMIDOS leaves the HUD. */}
      <Show when={!finished()}>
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
      </Show>
      </div>
      <Show when={showNextWindowHint(left(), props.hintNextWindow ?? previewHintNextWindow())}>
        <p class="attempts-next-hint">{nextAttemptsAtCopy()}</p>
      </Show>
      {/* Once the attempt ends, the wait card under the mesa owns the countdown. */}
      <Show when={left() === 0 && !game.finished()}>
        <AttemptsCountdown kind={game.summary().countdownKind} reloadWhen={!playing()} capitalize />
      </Show>
    </div>
  );
}

export function FreeHud(props: { game: FreeGame }) {
  const game = props.game;
  const bestEaten = () => Math.max(game.best()?.eaten ?? 0, game.eaten());
  const beatingRecord = () => {
    const prev = game.best()?.eaten ?? 0;
    return prev > 0 && game.eaten() > prev;
  };
  return (
    <div class="flex w-full flex-col gap-1.5" data-hud>
      <div class="grid w-full grid-cols-2 gap-2">
        <Stat label="Récord" hot={beatingRecord()}>
          <span class="flex items-center gap-2">
            <TrophyIcon size={16} class={beatingRecord() ? 'shrink-0 text-accent' : 'shrink-0 text-muted'} />
            <span class="font-mono text-lg font-semibold leading-none tabular-nums">
              {bestEaten() > 0 ? bestEaten() : '—'}
            </span>
            <Show when={game.best()?.rank !== undefined}>
              <span class="font-mono text-xs text-muted tabular-nums">#{game.best()?.rank}</span>
            </Show>
          </span>
          <span class="text-xs leading-none text-muted">
            {beatingRecord() ? '¡Nuevo récord!' : 'Sin combos · libre'}
          </span>
        </Stat>
        <Stat label="Comidos">
          <span class="flex items-center gap-2">
            <PotIcon size={16} class="shrink-0 text-accent" />
            <span class="font-mono text-lg font-semibold leading-none tabular-nums" aria-live="polite">
              {game.eaten()}
            </span>
          </span>
          <span class="font-mono text-xs leading-none text-muted tabular-nums">
            {game.state().pieceIndex} {pluralize(game.state().pieceIndex, 'plato', 'platos')}
          </span>
        </Stat>
      </div>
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
  onClick: () => void;
}) {
  const spent = () => props.count === 0 && props.activeTurns === 0;
  return (
    <button
      type="button"
      class="push h-full flex-col gap-1.5 p-1"
      data-tone={props.tone ?? 'item'}
      data-spent={spent() ? '' : undefined}
      disabled={props.disabled}
      title={props.description}
      aria-label={`${props.name}: ${props.description}. Te ${pluralize(props.count, 'queda', 'quedan')} ${props.count}`}
      aria-pressed={props.pressed === undefined ? undefined : props.pressed ? 'true' : 'false'}
      onClick={() => props.onClick()}
    >
      <span class="flex shrink-0">{props.icon}</span>
      <span class="text-sm font-semibold leading-none">{props.name}</span>
      <span class="font-mono text-xs leading-none opacity-80">
        {spent()
          ? 'Agotado'
          : props.activeTurns > 0
            ? `${props.activeTurns} turnos${props.count > 0 ? ` ×${props.count}` : ''}`
            : `×${props.count}`}
      </span>
    </button>
  );
}

export function Hint(props: { game: PlayableGame }) {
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

// The waiting platos use the mesa's own --cell-size, so they look exactly like what lands on it.
function CurrentPlatos(props: { game: PlayableGame }) {
  const game = () => props.game;
  return (
    <Show when={game().currentPiece()}>
      {(piece) => (
        <button
          type="button"
          class="push relative h-full p-1 ring-2 ring-accent"
          data-nudge={game().lockNudge() ? '' : undefined}
          aria-label={
            game().canRotate()
              ? `Tus platos, en ${game().orientation()}. Toca para girarlos`
              : `Tus platos, en ${game().orientation()}, no se pueden girar`
          }
          onClick={() => game().rotate()}
        >
          <Piece piece={piece()} orientation={game().orientation()} size="var(--cell-size)" />
          <span class="absolute top-1.5 left-1.5 flex text-muted">
            <Show when={game().canRotate()} fallback={<LockIcon size={14} />}>
              <RotateIcon size={14} class="text-accent" />
            </Show>
          </span>
        </button>
      )}
    </Show>
  );
}

export function Dock(props: { game: PlayableGame }) {
  const game = () => props.game;
  const inventory = () => game().state().inventory;
  return (
    <div class="dock">
      <CurrentPlatos game={props.game} />
      <ItemButton
        name={game().chiliArmed() ? 'Cancelar' : 'Charapita'}
        description="Quema un área de 3×3 para hacer espacio"
        icon={<CharapitaIcon size={34} />}
        count={inventory().chili}
        activeTurns={0}
        tone={game().chiliArmed() ? 'danger' : undefined}
        pressed={game().chiliArmed()}
        disabled={inventory().chili === 0 || game().busy()}
        onClick={() => game().toggleChili()}
      />
      <ItemButton
        name="Giro"
        description={`Permite girar tus platos por ${ITEM_TURNS} turnos`}
        icon={<RotateIcon size={24} />}
        count={inventory().rotate}
        activeTurns={game().state().rotateTurns}
        tone={game().canRotate() ? 'accent' : undefined}
        disabled={game().busy() || (inventory().rotate === 0 && !game().canRotate())}
        onClick={() => game().activate('rotate')}
      />
    </div>
  );
}
