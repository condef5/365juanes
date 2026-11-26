import { Toast, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast } from '@ui-sdk/solid/toast';
import { createSignal, lazy, Loading, onSettled, Show } from 'solid-js';
import { AttemptOrderError, NameError, saveName as claimName, submitScore } from '../api';
import { cleanName, isAllowedName } from '../names';
import { dayNumber } from '../engine/day';
import { ATTEMPTS_PER_DAY, summarize } from '../engine/attempts';
import { eaten, type Item, ITEM_TURNS, POT_SIZE } from '../engine/game';
import { shareText } from '../share';
import { clicky, preload, setMuted } from '../sound';
import { CloseIcon, HelpIcon, RotateIcon, SoundOffIcon, SoundOnIcon, TrophyIcon } from './icons';
import { type DayResult, storage } from '../storage';
import { Board } from './Board';
import { createDailyGame } from './daily-game';
import { Dock, Hint, Hud } from './Hud';
import { Leaderboard } from './Leaderboard';
import { Results } from './Results';
import { Tutorial } from './Tutorial';

// Behind import.meta.env.DEV, so production builds drop the dev panel and its code entirely.
const DevPanel = import.meta.env.DEV ? lazy(() => import('./DevPanel'), { export: 'DevPanel' }) : null;

// navigator.share and navigator.clipboard only exist on https; the textarea fallback also works on plain http.
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    // Inside an open dialog, its focus trap would block selecting a textarea placed outside it.
    (document.activeElement?.closest('[role=dialog]') ?? document.body).append(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  }
}

export function App() {
  const day = dayNumber();
  const game = createDailyGame(day, { onAttemptEnd: endAttempt, onReward: announceReward });
  const playerId = storage.playerId();

  const [history, setHistory] = createSignal(storage.history());
  const [playerName, setPlayerName] = createSignal(storage.playerName());
  const [tutorialOpen, setTutorialOpen] = createSignal(!storage.tutorialSeen());
  const [resultsOpen, setResultsOpen] = createSignal(false);
  const [rankingOpen, setRankingOpen] = createSignal(false);
  const [muted, setMutedSignal] = createSignal(storage.muted());

  function saveResult(patch: Partial<DayResult>) {
    const { best, finished } = summarize(game.puzzle, storage.play(day));
    if (!best) return;
    const previous = history()[day];
    const result: DayResult = {
      submitted: 0,
      ...previous,
      eaten: eaten(best),
      bestCombo: best.bestCombo,
      status: best.status === 'complete' ? 'complete' : 'blocked',
      attempts: finished.length,
      ...patch,
    };
    const next = { ...history(), [day]: result };
    setHistory(next);
    storage.setHistory(next);
  }

  function setName(name: string) {
    setPlayerName(name);
    storage.setPlayerName(name);
  }

  async function submitPending(name: string) {
    const play = storage.play(day);
    const { finished } = summarize(game.puzzle, play);
    let sent = history()[day]?.submitted ?? 0;
    let resynced = false;
    try {
      while (sent < finished.length) {
        try {
          const response = await submitScore({ playerId, name, day, attempt: sent + 1, actions: play[sent]! });
          sent++;
          saveResult({ submitted: sent, rank: response.rank, total: response.total });
        } catch (error) {
          // The server lost or never got earlier attempts: every finished play is on this phone, so resend from there.
          if (!(error instanceof AttemptOrderError) || resynced || error.next > sent) throw error;
          resynced = true;
          sent = error.next - 1;
        }
      }
    } catch (error) {
      // The saved name was taken over (its 30 days ran out) or refused: forget it so the form asks again.
      if (error instanceof NameError) setName('');
      throw error;
    }
  }

  // Claims or changes the name on the server, then sends any finished attempt that was waiting for it.
  async function saveName(raw: string) {
    const name = cleanName(raw);
    if (!name || !isAllowedName(name)) throw new NameError('blocked');
    await claimName(playerId, name);
    setName(name);
    await submitPending(name);
  }

  function endAttempt() {
    saveResult({});
    setTimeout(() => setResultsOpen(true), 700);
    if (playerName()) {
      submitPending(playerName()).catch((error) => {
        if (error instanceof NameError) {
          toast('Elige otro nombre', { description: 'Tu nombre ya no está disponible para el ranking.' });
        }
      });
    }
  }

  function retry() {
    setResultsOpen(false);
    game.newAttempt();
  }

  function announceReward(item: Item) {
    const names: Record<Item, string> = {
      chili: 'una charapita',
      rotate: `un giro ×${ITEM_TURNS}`,
    };
    toast(`¡Combo! Ganaste ${names[item]}`, { description: 'La encuentras abajo, en tus ayudas.' });
  }

  async function share() {
    const { best } = game.summary();
    if (!best) return;
    const text = shareText(day, best, game.summary().finished.length, location.origin);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return; // the player closed the sheet
      }
    }
    if (await copyText(text)) {
      toast('¡Copiado!', { description: 'Pégalo en tu grupo y reta a tus amigos.' });
    } else {
      toast('No se pudo copiar', { description: 'Tu navegador bloqueó el portapapeles.' });
    }
  }

  onSettled(() => {
    addEventListener('pointerdown', preload, { once: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === 'r' || event.key === 'R') game.rotate();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  return (
    <>
    <main class="mx-auto flex h-dvh max-w-xl flex-col items-center gap-1.5 px-3 pt-2 pb-[max(10px,env(safe-area-inset-bottom))]">
      <header class="flex w-full items-center justify-between">
        <button
          type="button"
          class="push"
          data-shape="round"
          aria-label="Cómo jugar"
          ref={clicky()}
          onClick={() => setTutorialOpen(true)}
        >
          <HelpIcon />
        </button>
        <h1 class="font-mono text-xl font-semibold tracking-tight">
          365 juanes <span class="text-accent">#{day}</span>
        </h1>
        <div class="flex gap-2">
          <button
            type="button"
            class="push"
            data-shape="round"
            aria-label="Ranking"
            ref={clicky()}
            onClick={() => setRankingOpen(true)}
          >
            <TrophyIcon />
          </button>
          <button
            type="button"
            class="push"
            data-shape="round"
            aria-label={muted() ? 'Activar sonido' : 'Silenciar'}
            onClick={() => {
              setMuted(!muted());
              setMutedSignal(!muted());
            }}
          >
            <Show when={muted()} fallback={<SoundOnIcon />}>
              <SoundOffIcon class="text-muted" />
            </Show>
          </button>
        </div>
      </header>

      <Hud game={game} />
      <div class="board-area">
        <div class="play">
          <Board game={game} />
          <Show
            when={game.finished()}
            fallback={
              <>
                <Hint game={game} />
                <Dock game={game} />
              </>
            }
          >
            <div class="flex w-full flex-col gap-3">
              <p class="text-center text-sm text-muted">
                {game.state().status === 'complete'
                  ? `¡Te comiste los ${POT_SIZE} juanes!`
                  : `Se llenó la mesa. Comiste ${game.eaten()} juanes.`}
              </p>
              <Show when={game.summary().canRetry}>
                <button type="button" class="push w-full" data-tone="accent" ref={clicky()} onClick={retry}>
                  <RotateIcon size={18} /> Intentar de nuevo ({game.summary().attempt + 1} de {ATTEMPTS_PER_DAY})
                </button>
              </Show>
              <button type="button" class="push w-full" ref={clicky()} onClick={() => setResultsOpen(true)}>
                Ver resultados
              </button>
            </div>
          </Show>
        </div>
      </div>

      <Tutorial
        open={tutorialOpen()}
        onOpenChange={(open) => {
          setTutorialOpen(open);
          if (!open) storage.setTutorialSeen();
        }}
      />
      <Leaderboard
        open={rankingOpen()}
        onOpenChange={setRankingOpen}
        day={day}
        playerId={playerId}
        playerName={playerName()}
        onSaveName={saveName}
        history={history()}
      />
      <Show when={game.finished()}>
        <Results
          open={resultsOpen()}
          onOpenChange={setResultsOpen}
          day={day}
          summary={game.summary()}
          result={history()[day]}
          history={history()}
          playerName={playerName()}
          onSaveName={saveName}
          onRetry={retry}
          onShare={share}
          onShowRanking={() => {
            setResultsOpen(false);
            setRankingOpen(true);
          }}
        />
      </Show>
    </main>
      {DevPanel && (
        <Loading fallback={null}>
          <DevPanel game={game} />
        </Loading>
      )}
      <ToastRegion side="top" align="center">
        {() => (
          <Toast class="pr-10">
            <ToastTitle />
            <ToastDescription />
            <ToastClose aria-label="Cerrar aviso" class="absolute top-1.5 right-1.5 rounded-md p-2 text-muted hover:bg-raised hover:text-ink">
              <CloseIcon size={16} />
            </ToastClose>
          </Toast>
        )}
      </ToastRegion>
    </>
  );
}
