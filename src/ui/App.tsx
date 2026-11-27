import { Toast, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast } from '@ui-sdk/solid/toast';
import { createSignal, lazy, Loading, onSettled, Show } from 'solid-js';
import { AttemptOrderError, AttemptTakenError, fetchStats, NameError, redeemTransfer, saveName as claimName, submitScore, type TransferRedeem } from '../api';
import { cleanName, isAllowedName } from '../names';
import { dayNumber } from '../engine/day';
import { submissionAttemptNumber } from '../engine/windows';
import { summarize } from '../engine/attempts';
import { eaten, type Item, ITEM_TURNS, POT_SIZE } from '../engine/game';
import { shareText } from '../share';
import { clicky, preload, setMuted } from '../sound';
import { CloseIcon, HelpIcon, PlayerIcon, RotateIcon, SoundOffIcon, SoundOnIcon, TrophyIcon } from './icons';
import { type DayResult, type HintId, storage, withSavedAttempt } from '../storage';
import { normalizeCode } from '../transfer';
import { Board } from './Board';
import { createDailyGame } from './daily-game';
import { AttemptsCountdown, Dock, Hint, Hud } from './Hud';
import { Leaderboard } from './Leaderboard';
import { Results } from './Results';
import { attemptHintCopy, chiliHintCopy, comboHintCopy, rotateHintCopy, shouldShowComboHint } from './onboarding';
import { Tutorial, type TutorialMode } from './Tutorial';
import { copyText } from './copy';
import { retryAttemptsCopy } from './format';
import { isPreviewingAttempts, previewAttemptsLeft, previewResultsOpen } from './preview';
import { Player, type PlayerIntent } from './Player';

// Behind import.meta.env.DEV, so production builds drop the dev panel and its code entirely.
const DevPanel = import.meta.env.DEV ? lazy(() => import('./DevPanel'), { export: 'DevPanel' }) : null;

function maybeResetOnboarding() {
  if (!import.meta.env.DEV) return;
  const url = new URL(location.href);
  if (!url.searchParams.has('onboarding')) return;
  storage.resetOnboarding();
}

export function App() {
  maybeResetOnboarding();
  const day = dayNumber();
  const game = createDailyGame(day, {
    onAttemptEnd: endAttempt,
    onReward: announceReward,
    onCombo: teachCombo,
    onStuck: () => teachHint('chili', chiliHintCopy),
    onRotateLocked: () => teachHint('rotate', rotateHintCopy),
    onActivateRotate: () => teachHint('rotate', rotateHintCopy),
  });
  const [playerId, setPlayerId] = createSignal(storage.playerId());
  const pendingTransfer = normalizeCode(new URL(location.href).searchParams.get('transfer') ?? '');

  const [history, setHistory] = createSignal(storage.history());
  const [playerName, setPlayerName] = createSignal(storage.playerName());
  const [tutorialMode, setTutorialMode] = createSignal<TutorialMode>('intro');
  const [tutorialOpen, setTutorialOpen] = createSignal(
    !storage.tutorialSeen() && !pendingTransfer && !isPreviewingAttempts(),
  );
  const [resultsOpen, setResultsOpen] = createSignal(previewResultsOpen());
  const [rankingOpen, setRankingOpen] = createSignal(false);
  const [playerOpen, setPlayerOpen] = createSignal(!!pendingTransfer);
  const [playerIntent, setPlayerIntent] = createSignal<PlayerIntent>('home');
  const [muted, setMutedSignal] = createSignal(storage.muted());
  const [transferPrompt, setTransferPrompt] = createSignal<string | null>(pendingTransfer);

  function saveResult(patch: Partial<DayResult>) {
    const { best, finished, reserved } = summarize(game.puzzle, storage.play(day), { reserved: game.summary().reserved });
    if (!best && !game.summary().reservedOver) return;
    const previous = history()[day];
    const result: DayResult = {
      submitted: 0,
      ...previous,
      eaten: best ? eaten(best) : (previous?.eaten ?? 0),
      bestCombo: best ? best.bestCombo : (previous?.bestCombo ?? 0),
      status: best ? (best.status === 'complete' ? 'complete' : 'blocked') : (previous?.status ?? 'blocked'),
      attempts: finished.length + reserved,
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

  function openPlayer(intent: PlayerIntent = 'home') {
    setPlayerIntent(intent);
    setRankingOpen(false);
    setResultsOpen(false);
    setPlayerOpen(true);
  }

  function clearTransferQuery() {
    const url = new URL(location.href);
    if (!url.searchParams.has('transfer')) return;
    url.searchParams.delete('transfer');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }

  async function adoptIdentity(result: TransferRedeem, reload = true) {
    storage.setPlayerId(result.playerId);
    storage.setPlayerName(result.name);
    storage.setPlay(day, []);
    storage.setPlayTimes(day, []);
    const nextHistory = { ...result.history };
    if (nextHistory[day]) nextHistory[day] = { ...nextHistory[day]!, submitted: 0 };
    storage.setHistory(nextHistory);
    storage.setServerToday({ ...result.today, day: result.today.day || day });
    setPlayerId(result.playerId);
    setPlayerName(result.name);
    setHistory(nextHistory);
    storage.setTutorialSeen();
    if (reload) {
      clearTransferQuery();
      location.reload();
    }
  }

  async function confirmTransfer() {
    const code = transferPrompt();
    if (!code) return;
    const result = await redeemTransfer(code);
    toast('Listo', { description: `Juegas como ${result.name} en este dispositivo.` });
    await adoptIdentity(result);
  }


  async function submitPending(name: string) {
    const play = storage.play(day);
    const reserved = game.summary().reserved;
    const { finished } = summarize(game.puzzle, play, { reserved });
    let sent = 0;
    let resynced = false;
    let retaken = false;
    try {
      while (sent < finished.length) {
        try {
          const today = storage.serverToday();
          const usedNumbers = today?.day === day ? (today.usedNumbers ?? []) : [];
          const attempt = submissionAttemptNumber(sent, reserved, usedNumbers);
          if (attempt === null) break;
          const response = await submitScore({
            playerId: playerId(),
            name,
            day,
            attempt,
            actions: play[sent]!,
          });
          sent++;
          saveResult({ submitted: reserved + sent, rank: response.rank, total: response.total });
          storage.setServerToday(withSavedAttempt(today, day, attempt, Date.now()));
        } catch (error) {
          // This phone's copy of today is behind the server: reload it and send the same play again.
          if (error instanceof AttemptTakenError && !retaken) {
            retaken = true;
            const stats = await fetchStats(playerId());
            storage.setServerToday(stats.today);
            continue;
          }
          // The server lost or never got earlier attempts: every finished play is on this phone, so resend from there.
          if (!(error instanceof AttemptOrderError) || resynced || error.next > reserved + sent) throw error;
          resynced = true;
          sent = error.next - 1 - reserved;
          if (sent < 0) throw error;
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
    await claimName(playerId(), name);
    setName(name);
    await submitPending(name);
  }

  function teachHint(id: HintId, copy: { title: string; description: string }) {
    if (storage.hintsSeen()[id]) return;
    storage.markHintSeen(id);
    toast(copy.title, { description: copy.description });
  }

  function teachCombo(combo: number) {
    if (!shouldShowComboHint(storage.hintsSeen(), combo)) return;
    teachHint('combo', comboHintCopy);
  }

  function endAttempt() {
    saveResult({});
    const remaining = game.summary().attemptsLeft;
    const lastWindow = game.summary().lastWindow;
    teachHint('attempt', attemptHintCopy(remaining, game.state().status === 'complete', lastWindow));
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
    const where =
      item === 'chili' ? 'La encuentras abajo, en tus ayudas.' : 'Lo encuentras abajo, en tus ayudas.';
    const firstHint = item === 'chili' ? chiliHintCopy : rotateHintCopy;
    const hintId: HintId = item;
    if (!storage.hintsSeen()[hintId]) {
      storage.markHintSeen(hintId);
      toast(`¡Combo! Ganaste ${names[item]}`, { description: `${where} ${firstHint.description}` });
      return;
    }
    toast(`¡Combo! Ganaste ${names[item]}`, { description: where });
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
    if (import.meta.env.DEV) {
      const hint = new URL(location.href).searchParams.get('hint');
      if (hint === 'combo') toast(comboHintCopy.title, { description: comboHintCopy.description });
      else if (hint === 'chili') toast(chiliHintCopy.title, { description: chiliHintCopy.description });
      else if (hint === 'giro' || hint === 'rotate') toast(rotateHintCopy.title, { description: rotateHintCopy.description });
      else if (hint === 'attempt') {
        const copy = attemptHintCopy(2);
        toast(copy.title, { description: copy.description });
      }
    }
    fetchStats(playerId())
      .then((stats) => {
        storage.setHistory(stats.history);
        setHistory(stats.history);
        storage.setServerToday(stats.today);
        const lastAttempt = stats.today.lastAttempt ?? stats.today.attempts;
        const localFinished = summarize(game.puzzle, storage.play(day)).finished.length;
        game.applyLimits({
          lastAttempt,
          alreadyComplete: stats.today.status === 'complete' && lastAttempt > localFinished,
          usedAt: stats.today.usedAt ?? [],
          usedNumbers: stats.today.usedNumbers ?? [],
          attempts: stats.today.attempts,
        });
        // Finished plays this phone has that the server lacks (an older build sent them under a
        // reused number and they were dropped): send them now, replayed and checked as usual.
        const onServer = stats.today.usedNumbers?.length ?? stats.today.attempts;
        if (playerName() && game.summary().reserved + localFinished > onServer) {
          submitPending(playerName()).catch(() => {});
        }
      })
      .catch(() => {});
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
        <div class="flex gap-2">
          <button
            type="button"
            class="push"
            data-shape="round"
            aria-label="Cómo jugar"
            ref={clicky()}
            onClick={() => {
              setTutorialMode('help');
              setTutorialOpen(true);
            }}
          >
            <HelpIcon />
          </button>
          <button
            type="button"
            class={['push', playerName() ? 'text-accent' : '']}
            data-shape="round"
            aria-label="Tu jugador"
            ref={clicky()}
            onClick={() => openPlayer('home')}
          >
            <PlayerIcon />
          </button>
        </div>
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
                {game.state().status === 'complete' || (game.summary().reservedOver && history()[day]?.status === 'complete')
                  ? `¡Te comiste los ${POT_SIZE} juanes!`
                  : `Se llenó la mesa. Comiste ${game.eaten()} juanes.`}
              </p>
              <Show when={previewAttemptsLeft() !== null ? previewAttemptsLeft()! > 0 : game.summary().canRetry}>
                <button type="button" class="push w-full" data-tone="accent" data-retry ref={clicky()} onClick={retry}>
                  <RotateIcon size={18} /> {retryAttemptsCopy(previewAttemptsLeft() ?? game.summary().attemptsLeft)}
                </button>
              </Show>
              <Show when={(previewAttemptsLeft() !== null ? previewAttemptsLeft() === 0 : game.summary().attemptsOver) && !game.summary().dayOver}>
                <AttemptsCountdown kind={game.summary().countdownKind} reloadWhen capitalize />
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
        mode={tutorialMode()}
        onOpenChange={(open) => {
          setTutorialOpen(open);
          if (!open) storage.setTutorialSeen();
        }}
      />
      <Leaderboard
        open={rankingOpen()}
        onOpenChange={setRankingOpen}
        day={day}
        playerId={playerId()}
        playerName={playerName()}
        onSaveName={saveName}
        onOpenPlayer={openPlayer}
        history={history()}
      />
      <Player
        open={playerOpen()}
        intent={playerIntent()}
        onOpenChange={setPlayerOpen}
        playerId={playerId()}
        playerName={playerName()}
        onSaveName={saveName}
        onAdoptIdentity={adoptIdentity}
        confirmCode={transferPrompt()}
        onConfirmTransfer={confirmTransfer}
        onCancelConfirm={() => {
          setTransferPrompt(null);
          clearTransferQuery();
        }}
      />
      <Show when={game.finished() || previewResultsOpen()}>
        <Results
          open={resultsOpen()}
          onOpenChange={setResultsOpen}
          day={day}
          summary={game.summary()}
          result={history()[day]}
          history={history()}
          playerId={playerId()}
          playerName={playerName()}
          onSaveName={saveName}
          onOpenPlayer={openPlayer}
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
