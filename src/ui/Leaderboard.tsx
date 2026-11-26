import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/solid/tabs';
import { createMemo, Errored, For, Loading, Show } from 'solid-js';
import { fetchLeaderboard } from '../api';
import type { LeaderboardEntry } from '../leaderboard-types';
import { clicky } from '../sound';
import { CloseIcon, FlameIcon, PotIcon, TrophyIcon } from './icons';
import { type History, resetAll, statsFrom } from '../storage';
import { NameForm } from './NameForm';

function RankingRow(props: { entry: LeaderboardEntry }) {
  const entry = () => props.entry;
  return (
    <li
      class={[
        'grid grid-cols-[2rem_1fr_auto_auto] items-center gap-3 rounded-md px-2 py-1.5',
        entry().you ? 'bg-accent/15 ring-1 ring-accent' : 'bg-surface',
      ]}
    >
      <Show when={entry().rank <= 3} fallback={<span class="text-center font-mono text-muted tabular-nums">{entry().rank}</span>}>
        <span class="medal" data-rank={entry().rank}>
          {entry().rank}
        </span>
      </Show>
      <span class="flex min-w-0 items-baseline gap-1.5">
        <span class="truncate">
          {entry().name}
          <Show when={entry().you}>
            <span class="sr-only"> (tú)</span>
          </Show>
        </span>
        <Show when={entry().city}>
          {(city) => <span class="shrink-0 truncate text-xs text-muted">{city()}</span>}
        </Show>
      </span>
      <span class="flex items-center gap-0.5 text-xs text-accent">
        <FlameIcon size={12} />x{entry().bestCombo}
      </span>
      <span class="flex items-center justify-end gap-1 font-mono font-semibold tabular-nums">
        <PotIcon size={14} class="text-accent" />
        {entry().eaten}
      </span>
    </li>
  );
}

function Ranking(props: { day: number; playerId: string; playerName: string }) {
  const ranking = createMemo(() => {
    props.playerName; // refetch after a rename
    return fetchLeaderboard(props.day, props.playerId);
  });
  return (
    <Errored fallback={<p class="py-6 text-center text-muted">No se pudo cargar el ranking.</p>}>
      <Loading fallback={<p class="py-6 text-center text-muted">Cargando…</p>}>
        <Show
          when={ranking().top.length > 0}
          fallback={<p class="py-6 text-center text-muted">Nadie ha jugado el #{props.day} todavía.</p>}
        >
          <ol class="flex flex-col gap-1">
            <For each={ranking().top} keyed={false}>
              {(entry) => <RankingRow entry={entry()} />}
            </For>
          </ol>
          <Show when={ranking().you}>
            {(you) => (
              <div class="sticky -bottom-6 bg-surface pb-6 pt-1">
                <p class="py-1 text-center text-xs text-muted" aria-hidden="true">
                  ···
                </p>
                <ol>
                  <RankingRow entry={you()} />
                </ol>
              </div>
            )}
          </Show>
        </Show>
      </Loading>
    </Errored>
  );
}

export function StatsGrid(props: { history: History; today: number }) {
  const stats = createMemo(() => statsFrom(props.history, props.today));
  const items = () => [
    { label: 'Jugados', value: stats().played },
    { label: 'Racha', value: stats().currentStreak },
    { label: 'Mejor racha', value: stats().maxStreak },
    { label: 'Récord', value: stats().bestEaten },
  ];
  return (
    <dl class="grid grid-cols-4 divide-x divide-line rounded-xl bg-surface py-3 text-center">
      <For each={items()} keyed={(i) => i.label}>
        {(item) => (
          <div class="flex flex-col-reverse gap-0.5 px-1">
            <dt class="text-xs leading-tight text-muted">{item().label}</dt>
            <dd class="font-mono text-2xl font-semibold tabular-nums">{item().value}</dd>
          </div>
        )}
      </For>
    </dl>
  );
}

export function Leaderboard(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  day: number;
  playerId: string;
  playerName: string;
  onSaveName: (name: string) => Promise<void>;
  history: History;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent>
        <div class="flex flex-col gap-4">
          <DialogTitle class="flex items-center gap-2 text-lg font-bold">
            <TrophyIcon class="text-accent" /> Ranking
          </DialogTitle>
          <NameForm
            name={props.playerName}
            hint="Tus intentos terminados entran al ranking con este nombre."
            onSave={props.onSaveName}
          />
          <Tabs defaultValue="today">
            <TabsList aria-label="Ranking por día">
              <TabsTab value="today">Hoy #{props.day}</TabsTab>
              <Show when={props.day > 1}>
                <TabsTab value="yesterday">Ayer</TabsTab>
              </Show>
              <TabsTab value="stats">Tus stats</TabsTab>
            </TabsList>
            <TabsPanel value="today" class="pt-3">
              <Show when={props.open}>
                <Ranking day={props.day} playerId={props.playerId} playerName={props.playerName} />
              </Show>
            </TabsPanel>
            <TabsPanel value="yesterday" class="pt-3">
              <Show when={props.open && props.day > 1}>
                <Ranking day={props.day - 1} playerId={props.playerId} playerName={props.playerName} />
              </Show>
            </TabsPanel>
            <TabsPanel value="stats" class="pt-3">
              <StatsGrid history={props.history} today={props.day} />
              <Show when={import.meta.env.DEV}>
                <button
                  type="button"
                  class="mt-4 w-full rounded-lg border border-dashed border-danger px-3 py-2 font-mono text-xs text-danger"
                  onClick={() => {
                    if (!confirm('¿Borrar todo lo guardado (intentos, historial, nombre) y empezar de cero?')) return;
                    resetAll();
                    location.reload();
                  }}
                >
                  DEV · reiniciar datos
                </button>
              </Show>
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
