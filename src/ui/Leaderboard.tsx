import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/solid/tabs';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Errored, For, Loading, onSettled, Show } from 'solid-js';
import { fetchHall, fetchLeaderboard, fetchStats, type PlayerStats, type TransferRedeem } from '../api';
import { dayLabel, msUntilNextDay } from '../engine/day';
import { POT_SIZE } from '../engine/game';
import type { HallEntry, LeaderboardEntry } from '../leaderboard-types';
import { clicky } from '../sound';
import { betterThan, formatCountdown, hallCheer, ollasVaciadas } from './format';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, FlameIcon, PotIcon, TrophyIcon } from './icons';
import { type History, statsFrom } from '../storage';
import { NameForm } from './NameForm';
import { DeviceTransfer, RedeemForm } from './Transfer';
import { toast } from '@ui-sdk/solid/toast';

function Row(props: { rank: number; you: boolean; name: string; city: string | null; children: JSX.Element }) {
  return (
    <li
      class={[
        'grid grid-cols-[2rem_1fr_auto] items-center gap-3 rounded-md px-2 py-1.5',
        props.you ? 'bg-accent/15 ring-1 ring-accent' : 'bg-surface',
      ]}
    >
      <Show when={props.rank <= 3} fallback={<span class="text-center font-mono text-muted tabular-nums">{props.rank}</span>}>
        <span class="medal" data-rank={props.rank}>
          {props.rank}
        </span>
      </Show>
      <span class="min-w-0">
        <span class="block truncate">
          {props.name}
          <Show when={props.you}>
            <span class="sr-only"> (tú)</span>
          </Show>
        </span>
        <Show when={props.city}>{(city) => <span class="block truncate text-xs text-muted">{city()}</span>}</Show>
      </span>
      {props.children}
    </li>
  );
}

function RankingRow(props: { entry: LeaderboardEntry }) {
  return (
    <Row rank={props.entry.rank} you={props.entry.you} name={props.entry.name} city={props.entry.city}>
      <span class="flex items-baseline gap-2">
        <span class="flex items-center gap-0.5 text-xs text-muted">
          <FlameIcon size={11} />x{props.entry.bestCombo}
        </span>
        <span class="font-mono font-semibold tabular-nums">
          {props.entry.eaten}
          <span class="text-xs font-normal text-muted">/{POT_SIZE}</span>
        </span>
      </span>
    </Row>
  );
}

// The viewer's row when it falls below the top, pinned to the bottom of the dialog while the list scrolls.
function PinnedBelow(props: { children: JSX.Element }) {
  return (
    <div class="sticky -bottom-6 bg-surface pb-6 pt-1">
      <p class="py-1 text-center text-xs text-muted" aria-hidden="true">
        ···
      </p>
      <ol>{props.children}</ol>
    </div>
  );
}

function DayRanking(props: { today: number; day: number; onDayChange: (day: number) => void; playerId: string; playerName: string }) {
  const [countdown, setCountdown] = createSignal(msUntilNextDay());
  const ranking = createMemo(() => {
    props.playerName; // refetch after a rename
    return fetchLeaderboard(props.day, props.playerId);
  });
  const isToday = () => props.day === props.today;
  const percent = createMemo(() => {
    const standing = ranking().standing;
    return standing ? betterThan(standing) : null;
  });

  onSettled(() => {
    const id = setInterval(() => setCountdown(msUntilNextDay()), 1000);
    return () => clearInterval(id);
  });

  return (
    <div class="flex flex-col gap-3">
      <div class="flex items-center justify-between gap-2">
        <button
          type="button"
          class="rounded-md p-1.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-30"
          aria-label="Día anterior"
          disabled={props.day <= 1}
          onClick={() => props.onDayChange(props.day - 1)}
        >
          <ChevronLeftIcon size={18} />
        </button>
        <p class="text-center text-sm">
          <span class="font-mono font-semibold">Reto #{props.day}</span>
          <span class="text-muted">
            {isToday() ? ' · cierra en ' : ` · ${dayLabel(props.day)} · final`}
            <Show when={isToday()}>
              <span class="font-mono tabular-nums">{formatCountdown(countdown())}</span>
            </Show>
          </span>
        </p>
        <button
          type="button"
          class="rounded-md p-1.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-30"
          aria-label="Día siguiente"
          disabled={isToday()}
          onClick={() => props.onDayChange(props.day + 1)}
        >
          <ChevronRightIcon size={18} />
        </button>
      </div>
      <Errored fallback={<p class="py-6 text-center text-muted">No se pudo cargar el ranking.</p>}>
        <Loading fallback={<p class="py-6 text-center text-muted">Cargando…</p>}>
          <Show when={ranking().standing}>
            {(standing) => (
              <p class="rounded-lg bg-raised px-3 py-2 text-center text-sm">
                Puesto <b class="font-mono">#{standing().rank}</b> de {standing().total}
                <Show when={(percent() ?? 0) > 0}>
                  {' · '}
                  <b class="text-accent">Mejor que el {percent()}%</b> {isToday() ? 'de hoy' : 'de ese día'}
                </Show>
              </p>
            )}
          </Show>
          <Show
            when={ranking().top.length > 0}
            fallback={
              <p class="py-6 text-center text-muted">
                {isToday() ? `Nadie ha jugado el reto #${props.day} todavía.` : `Nadie jugó el reto #${props.day}.`}
              </p>
            }
          >
            <ol class="flex flex-col gap-1">
              <For each={ranking().top} keyed={false}>
                {(entry) => <RankingRow entry={entry()} />}
              </For>
            </ol>
            <Show when={ranking().you}>
              {(you) => (
                <PinnedBelow>
                  <RankingRow entry={you()} />
                </PinnedBelow>
              )}
            </Show>
          </Show>
        </Loading>
      </Errored>
    </div>
  );
}

function HallRow(props: { entry: HallEntry }) {
  const place = props.entry.rank <= 3 ? props.entry.rank : undefined;
  return (
    <li
      class={[
        'hall-row grid grid-cols-[2rem_1fr_auto] items-center gap-3 rounded-md px-2 py-1.5',
        props.entry.you || place ? '' : 'bg-surface',
      ]}
      data-place={place}
      data-you={props.entry.you ? 'true' : undefined}
    >
      <Show when={props.entry.rank <= 3} fallback={<span class="text-center font-mono text-muted tabular-nums">{props.entry.rank}</span>}>
        <span class="medal" data-rank={props.entry.rank}>
          {props.entry.rank}
        </span>
      </Show>
      <span class="min-w-0">
        <span class="block truncate">
          {props.entry.name}
          <Show when={props.entry.you}>
            <span class="sr-only"> (tú)</span>
          </Show>
        </span>
        <Show when={props.entry.city}>{(city) => <span class="block truncate text-xs text-muted">{city()}</span>}</Show>
      </span>
      <span class="flex flex-col items-end leading-tight">
        <span class="font-mono font-semibold tabular-nums whitespace-nowrap">{ollasVaciadas(props.entry.times)}</span>
        <span class="text-xs text-muted whitespace-nowrap">primera el {dayLabel(props.entry.firstDay)}</span>
      </span>
    </li>
  );
}

function HallInvite(props: { inHall: boolean; times: number; onPlay?: () => void }) {
  return (
    <div class="hall-invite" data-in={props.inHall ? '' : undefined}>
      <p>
        {props.inHall
          ? hallCheer(props.times)
          : 'Tu nombre aún no está aquí. Cómete los 365 en un intento y entra al salón.'}
      </p>
      <Show when={!props.inHall && props.onPlay}>
        <button type="button" class="push px-3 py-1.5 text-sm" data-tone="gold" ref={clicky()} onClick={() => props.onPlay?.()}>
          ¡Intentar ahora!
        </button>
      </Show>
    </div>
  );
}

function HallOfFame(props: { playerId: string; onPlay?: () => void }) {
  const hall = createMemo(() => fetchHall(props.playerId));
  const yours = () => hall().you ?? hall().top.find((entry) => entry.you) ?? null;
  return (
    <div class="flex flex-col gap-3">
      <div class="hall-header">
        <div class="hall-trophy" aria-hidden="true">
          <TrophyIcon size={28} />
          <span class="hall-sparkle" />
          <span class="hall-sparkle" />
          <span class="hall-sparkle" />
        </div>
        <p class="hall-title">Salón de la fama</p>
        <p class="hall-subtitle">
          Los únicos que se comieron los {POT_SIZE} juanes en una sola partida. La hazaña más difícil del juego.
        </p>
      </div>
      <Errored fallback={<p class="py-6 text-center text-muted">No se pudo cargar.</p>}>
        <Loading fallback={<p class="py-6 text-center text-muted">Cargando…</p>}>
          <Show
            when={hall().top.length > 0}
            fallback={
              <div class="hall-empty flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-6 text-center">
                <PotIcon size={32} class="text-gold" />
                <p class="hall-empty-title font-semibold">Nadie ha vaciado la olla todavía.</p>
                <p class="text-sm text-muted">¿Serás el primero?</p>
                <Show when={props.onPlay}>
                  <button type="button" class="push px-3 py-1.5 text-sm" data-tone="gold" ref={clicky()} onClick={() => props.onPlay?.()}>
                    ¡Intentar ahora!
                  </button>
                </Show>
              </div>
            }
          >
            <ol class="flex flex-col gap-1.5">
              <For each={hall().top} keyed={false}>
                {(entry) => <HallRow entry={entry()} />}
              </For>
            </ol>
            <Show when={hall().you}>
              {(you) => (
                <PinnedBelow>
                  <HallRow entry={you()} />
                </PinnedBelow>
              )}
            </Show>
            <HallInvite inHall={!!yours()} times={yours()?.times ?? 0} onPlay={props.onPlay} />
          </Show>
        </Loading>
      </Errored>
    </div>
  );
}

export function StatsGrid(props: { history: History; today: number; playerId?: string; named?: boolean }) {
  const [remote, setRemote] = createSignal<PlayerStats | null>(null);
  const [offline, setOffline] = createSignal(false);
  onSettled(() => {
    if (!props.playerId) return;
    fetchStats(props.playerId)
      .then((stats) => {
        setRemote(stats);
        setOffline(false);
      })
      .catch(() => {
        setRemote(null);
        setOffline(true);
      });
  });
  const stats = createMemo(() => remote() ?? statsFrom(props.history, props.today));
  const items = () => [
    { label: 'Jugados', value: stats().played },
    { label: 'Racha', value: stats().currentStreak },
    { label: 'Mejor racha', value: stats().maxStreak },
    { label: 'Récord', value: stats().bestEaten },
  ];
  return (
    <div class="flex flex-col gap-2">
      <Show
        when={stats().played > 0}
        fallback={
          <div class="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line px-4 py-6 text-center">
            <p class="font-semibold">Aún no tienes stats.</p>
            <p class="text-sm text-muted">Juega un reto para ver tus marcas. Con un nombre, te siguen a otros dispositivos.</p>
          </div>
        }
      >
        <dl class="grid grid-cols-4 divide-x divide-line rounded-xl bg-surface py-3 text-center">
          <For each={items()} keyed={(i) => i.label}>
            {(item) => (
              <div class="flex flex-col-reverse gap-0.5 px-1">
                <dt class="text-xs leading-tight text-muted whitespace-nowrap">{item().label}</dt>
                <dd class="font-mono text-2xl font-semibold tabular-nums">{item().value}</dd>
              </div>
            )}
          </For>
        </dl>
        <Show when={stats().bestDay}>
          {(bestDay) => (
            <p class="text-center text-sm text-muted">
              Tu récord: <b class="font-mono text-ink">{stats().bestEaten}</b> juanes · reto #{bestDay()} ({dayLabel(bestDay())})
            </p>
          )}
        </Show>
        <p class="text-center text-xs text-muted">
          {offline() && props.named
            ? 'Sin conexión: estas marcas son las de este dispositivo.'
            : props.named
              ? 'Van con tu nombre, en cualquier dispositivo.'
              : 'Cuando pongas tu nombre, tus marcas te siguen a otros dispositivos.'}
        </p>
      </Show>
    </div>
  );
}

export function Leaderboard(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  day: number;
  playerId: string;
  playerName: string;
  onSaveName: (name: string) => Promise<void>;
  onAdoptIdentity: (result: TransferRedeem) => Promise<void> | void;
  history: History;
}) {
  const [day, setDay] = createSignal(props.day);
  const [enterCode, setEnterCode] = createSignal(false);
  // Reopening the dialog (or rolling over at midnight) returns the daily tab to today.
  const viewed = createMemo(() => (props.open ? day() : props.day));
  return (
    <Dialog open={props.open} onOpenChange={(open) => {
      if (open) setDay(props.day);
      props.onOpenChange(open);
    }}>
      <DialogBackdrop />
      <DialogContent initialFocus="content">
        <div class="flex flex-col gap-3">
          <DialogTitle class="flex items-center gap-2 text-lg font-bold">
            <TrophyIcon class="text-accent" /> Ranking
          </DialogTitle>
          <NameForm
            name={props.playerName}
            hint="Con este nombre entras al ranking."
            compact
            onSave={props.onSaveName}
            onEnterCode={() => setEnterCode(true)}
          />
          <Show when={enterCode() && !props.playerName}>
            <RedeemForm
              onRedeemed={async (result) => {
                await props.onAdoptIdentity(result);
                setEnterCode(false);
              }}
              onCancel={() => setEnterCode(false)}
            />
          </Show>
          <Show when={props.playerName}>
            <DeviceTransfer
              playerId={props.playerId}
              onCopied={(kind) =>
                toast(kind === 'code' ? 'Código copiado' : 'Enlace copiado', {
                  description: kind === 'code' ? 'Ábrelo en tu otro dispositivo.' : 'Pégalo en el otro teléfono.',
                })
              }
            />
          </Show>
          <Tabs defaultValue="today">
            <TabsList aria-label="Rankings">
              <TabsTab value="today">{viewed() === props.day ? 'Hoy' : `Reto #${viewed()}`}</TabsTab>
              <TabsTab value="hall">
                <span class="inline-flex items-center gap-1">
                  <TrophyIcon size={13} class="text-gold-bright" />
                  Olla vacía
                </span>
              </TabsTab>
              <TabsTab value="stats">Tus stats</TabsTab>
            </TabsList>
            <TabsPanel value="today" class="pt-3">
              <Show when={props.open}>
                <DayRanking today={props.day} day={day()} onDayChange={setDay} playerId={props.playerId} playerName={props.playerName} />
              </Show>
            </TabsPanel>
            <TabsPanel value="hall" class="pt-3">
              <Show when={props.open}>
                <HallOfFame playerId={props.playerId} onPlay={() => props.onOpenChange(false)} />
              </Show>
            </TabsPanel>
            <TabsPanel value="stats" class="pt-3">
              <StatsGrid history={props.history} today={props.day} playerId={props.playerId} named={!!props.playerName} />
            </TabsPanel>
          </Tabs>
        </div>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
