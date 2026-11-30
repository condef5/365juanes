import { Toast, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast } from '@ui-sdk/solid/toast';
import { createSignal, lazy, Loading, onSettled, Show } from 'solid-js';
import {
  fetchStats,
  NameError,
  redeemTransfer,
  saveName as claimName,
  submitFreeScore,
  submitScore,
  type TransferRedeem,
} from '../api';
import { cleanName, isAllowedName } from '../names';
import { dayNumber } from '../engine/day';
import { isGrantRun, replayFinishedFree, resolveFreePending } from '../free-sync';
import { sendPendingPlays } from '../sync';
import { summarize } from '../engine/attempts';
import { eaten, type Item, ITEM_TURNS, POT_SIZE } from '../engine/game';
import { createPwa } from '../pwa';
import { shareFreeText, shareText } from '../share';
import { clicky, preload, setMuted } from '../sound';
import {
  CloseIcon,
  HelpIcon,
  InfinityIcon,
  PlayerIcon,
  RotateIcon,
  SoundOffIcon,
  SoundOnIcon,
  TrophyIcon,
} from './icons';
import { type DayResult, type GameMode, type HintId, storage, withSavedAttempt } from '../storage';
import { normalizeCode } from '../transfer';
import { Board } from './Board';
import { createDailyGame } from './daily-game';
import { createFreeGame, type FreeRunEnd } from './free-game';
import { FreeResults } from './FreeResults';
import { AttemptsCountdown, Dock, FreeHud, Hint, Hud } from './Hud';
import { InstallGuide, NotifyPrompt } from './InstallGuide';
import { Leaderboard, type RankingTab } from './Leaderboard';
import { Results } from './Results';
import { attemptHintCopy, chiliHintCopy, comboHintCopy, rotateHintCopy, shouldShowComboHint } from './onboarding';
import { Tutorial, type TutorialMode } from './Tutorial';
import { copyText } from './copy';
import { dailyFinishLines, PLAY_FREE_WHILE_WAITING, retryAttemptsCopy } from './format';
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

function initialMode(): GameMode {
  const param = new URL(location.href).searchParams.get('mode');
  if (param === 'free' || param === 'daily') return param;
  return storage.mode();
}

function DailyFinishMessage(props: { eaten: number; bestToday: number; complete: boolean }) {
  const copy = () => dailyFinishLines(props.eaten, props.bestToday, props.complete);
  return (
    <div class="flex flex-col gap-1 text-center text-sm text-muted">
      <p>{copy().headline}</p>
      <Show when={copy().detail}>{(detail) => <p>{detail()}</p>}</Show>
      <Show when={copy().best}>{(best) => <p>{best()}</p>}</Show>
    </div>
  );
}

export function App() {
  maybeResetOnboarding();
  const day = dayNumber();
  const [mode, setMode] = createSignal<GameMode>(initialMode());
  const game = createDailyGame(day, {
    onAttemptEnd: endAttempt,
    onReward: announceReward,
    onCombo: teachCombo,
    onStuck: () => teachHint('chili', chiliHintCopy),
    onRotateLocked: () => teachHint('rotate', rotateHintCopy),
    onActivateRotate: () => teachHint('rotate', rotateHintCopy),
  });
  const freeGame = createFreeGame({
    onRunEnd: endFreeRun,
    onStuck: () => teachHint('chili', chiliHintCopy),
    onRotateLocked: () => teachHint('rotate', rotateHintCopy),
    onActivateRotate: () => teachHint('rotate', rotateHintCopy),
  });
  const activeGame = () => (mode() === 'free' ? freeGame : game);
  const [playerId, setPlayerId] = createSignal(storage.playerId());
  const pendingTransfer = normalizeCode(new URL(location.href).searchParams.get('transfer') ?? '');

  const [history, setHistory] = createSignal(storage.history());
  const [playerName, setPlayerName] = createSignal(storage.playerName());
  const [tutorialMode, setTutorialMode] = createSignal<TutorialMode>('intro');
  const [tutorialOpen, setTutorialOpen] = createSignal(
    !storage.tutorialSeen() && !pendingTransfer && !isPreviewingAttempts(),
  );
  const [resultsOpen, setResultsOpen] = createSignal(previewResultsOpen());
  const [freeResultsOpen, setFreeResultsOpen] = createSignal(false);
  const [rankingOpen, setRankingOpen] = createSignal(false);
  const [rankingTab, setRankingTab] = createSignal<RankingTab>('today');
  const [playerOpen, setPlayerOpen] = createSignal(!!pendingTransfer);
  const [playerIntent, setPlayerIntent] = createSignal<PlayerIntent>('home');
  const [muted, setMutedSignal] = createSignal(storage.muted());
  const [transferPrompt, setTransferPrompt] = createSignal<string | null>(pendingTransfer);
  const [installOpen, setInstallOpen] = createSignal(false);
  const [installPreviewIos, setInstallPreviewIos] = createSignal(false);
  const pwa = createPwa(playerId);

  function openInstallGuide(forceIos = false) {
    setInstallPreviewIos(forceIos);
    setPlayerOpen(false);
    setResultsOpen(false);
    setFreeResultsOpen(false);
    setInstallOpen(true);
  }

  async function installApp() {
    const outcome = await pwa.promptInstall();
    if (outcome === 'ios-guide') {
      openInstallGuide(false);
      return;
    }
    if (outcome === 'accepted') {
      toast('¡App instalada!', { description: 'Ya puedes abrir 365 juanes desde tu inicio.' });
    }
  }

  async function enableNotifications() {
    const result = await pwa.enableNotifications(playerId());
    if (result.status === 'ios-install') {
      openInstallGuide(false);
      return;
    }
    if (result.status === 'subscribed') {
      toast('¡Avisos activos!', { description: 'Te avisamos al abrir intentos.' });
      return;
    }
    if (result.status === 'denied') {
      toast('Avisos bloqueados', { description: 'Actívalos en Ajustes.' });
      return;
    }
    if (result.status === 'unconfigured') {
      toast('Avisos no disponibles', { description: 'Aún no se pueden activar.' });
      return;
    }
    toast('No se activaron los avisos', { description: 'Prueba otra vez.' });
  }

  async function disableNotifications() {
    if (await pwa.disableNotifications()) {
      toast('Avisos desactivados', { description: 'Ya no te avisamos en este teléfono.' });
    }
  }

  function switchMode(next: GameMode) {
    if (mode() === next) return;
    setResultsOpen(false);
    setFreeResultsOpen(false);
    if (next === 'daily') game.syncWindows();
    setMode(next);
    storage.setMode(next);
  }

  function openRanking(tab?: RankingTab) {
    setRankingTab(tab ?? (mode() === 'free' ? 'free' : 'today'));
    setRankingOpen(true);
  }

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
    setFreeResultsOpen(false);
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
    storage.setFreeRun(null);
    storage.setFreePending(null);
    storage.setFreeBest(result.freeBest !== undefined ? { eaten: result.freeBest, pieces: 0 } : null);
    setPlayerId(result.playerId);
    setPlayerName(result.name);
    setHistory(nextHistory);
    storage.setTutorialSeen();
    await pwa.resyncPlayer(result.playerId);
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
    try {
      await sendPendingPlays({
        play: play.slice(0, finished.length),
        reserved,
        usedNumbers: () => {
          const today = storage.serverToday();
          return today?.day === day ? (today.usedNumbers ?? []) : [];
        },
        send: (attempt, actions) => submitScore({ playerId: playerId(), name, day, attempt, actions: [...actions] }),
        refresh: async () => storage.setServerToday((await fetchStats(playerId())).today),
        onSent: (attempt, sent, response) => {
          saveResult({ submitted: reserved + sent, rank: response.rank, total: response.total });
          storage.setServerToday(withSavedAttempt(storage.serverToday(), day, attempt, Date.now()));
        },
      });
    } catch (error) {
      // The saved name was taken over (its 30 days ran out) or refused: forget it so the form asks again.
      if (error instanceof NameError) setName('');
      throw error;
    }
  }

  // Never fail silently: a finished play that the server refused stays on this phone and retries on reload.
  function warnUnsaved(error: unknown) {
    if (error instanceof NameError) {
      toast('Elige otro nombre', { description: 'Tu nombre ya no está disponible para el ranking.' });
      return;
    }
    toast('No se pudo guardar tu resultado', {
      description: 'Sigue en este teléfono. Recarga la página para reintentar.',
    });
  }

  function validFinishedPending() {
    const pending = resolveFreePending(storage.freePending(), storage.freeRun());
    if (!pending) {
      storage.setFreePending(null);
      return null;
    }
    storage.setFreePending(pending);
    const finished = replayFinishedFree(pending);
    if (finished) freeGame.updateBest({ eaten: finished.eaten, pieces: finished.pieces });
    return pending;
  }

  async function submitFreePending(name: string) {
    const pending = validFinishedPending();
    if (!pending) return;
    try {
      const response = await submitFreeScore({
        playerId: playerId(),
        name,
        seed: pending.seed,
        actions: pending.actions,
        ticket: pending.ticket,
      });
      storage.setFreePending(null);
      if (!response.ranked) {
        toast('Esta partida no entra al ranking libre');
        return;
      }
      freeGame.updateBest({ eaten: response.bestEaten, rank: response.rank, total: response.total });
    } catch (error) {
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
    await submitFreePending(name);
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
      submitPending(playerName()).catch(warnUnsaved);
    }
  }

  function endFreeRun(result: FreeRunEnd) {
    const hasGrant = isGrantRun(result.actions);
    if (!hasGrant) {
      const prevPending = replayFinishedFree(resolveFreePending(storage.freePending(), storage.freeRun()));
      const prevPendingEaten = prevPending?.eaten ?? -1;
      if (eaten(result.state) >= prevPendingEaten) {
        storage.setFreePending({
          seed: result.seed,
          actions: [...result.actions],
          ...(result.ticket ? { ticket: result.ticket } : {}),
        });
      }
    }
    setTimeout(() => setFreeResultsOpen(true), 700);
    if (playerName() && !hasGrant) {
      submitFreePending(playerName()).catch(warnUnsaved);
    }
  }

  function playFreeAgain() {
    setFreeResultsOpen(false);
    freeGame.newRun();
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

  async function shareTextWithFallback(text: string) {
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

  async function share() {
    const { best } = game.summary();
    if (!best) return;
    await shareTextWithFallback(shareText(day, best, game.summary().finished.length, location.origin));
  }

  async function shareFree() {
    const state = freeGame.state();
    const bestEaten = Math.max(freeGame.best()?.eaten ?? 0, eaten(state));
    const url = `${location.origin}/?mode=free`;
    await shareTextWithFallback(shareFreeText(state, bestEaten, url));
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
        if (stats.freeBest !== undefined) {
          freeGame.updateBest({ eaten: stats.freeBest });
        }
        // Finished plays this phone has that the server lacks (an older build sent them under a
        // reused number and they were dropped): send them now, replayed and checked as usual.
        const onServer = stats.today.usedNumbers?.length ?? stats.today.attempts;
        if (playerName() && game.summary().reserved + localFinished > onServer) {
          submitPending(playerName()).catch(warnUnsaved);
        }
      })
      .catch(() => {});
    validFinishedPending();
    if (playerName() && storage.freePending()) {
      submitFreePending(playerName()).catch(warnUnsaved);
    }
    const retryPending = () => {
      if (!playerName()) return;
      submitPending(playerName()).catch(warnUnsaved);
      if (storage.freePending()) submitFreePending(playerName()).catch(warnUnsaved);
    };
    addEventListener('online', retryPending);
    addEventListener('pointerdown', preload, { once: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === 'r' || event.key === 'R') activeGame().rotate();
    };
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('online', retryPending);
    };
  });

  return (
    <>
    <main class="app-shell mx-auto flex h-dvh max-w-xl flex-col items-center gap-1.5">
      <header class="flex h-10 w-full items-center justify-between gap-1.5">
        <div class="flex shrink-0 gap-2">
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
        <h1 class="app-title">
          <span>365 juanes</span>
          <span class="app-title-badge">
            {mode() === 'free' ? 'libre' : `#${day}`}
          </span>
        </h1>
        <div class="flex shrink-0 gap-2">
          <button
            type="button"
            class="push"
            data-shape="round"
            aria-label="Ranking"
            ref={clicky()}
            onClick={() => openRanking()}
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

      <nav
        aria-label="Modo de juego"
        class="grid w-full grid-cols-2 gap-1 rounded-lg bg-surface p-1"
      >
        <button
          type="button"
          aria-pressed={mode() === 'daily' ? 'true' : 'false'}
          class={[
            'flex items-center justify-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors',
            mode() === 'daily'
              ? 'bg-raised text-ink ring-1 ring-accent'
              : 'text-muted hover:text-ink',
          ]}
          ref={clicky()}
          onClick={() => switchMode('daily')}
        >
          <span>Diario</span>
          <span class="font-mono opacity-80">#{day}</span>
        </button>
        <button
          type="button"
          aria-pressed={mode() === 'free' ? 'true' : 'false'}
          class={[
            'flex items-center justify-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors',
            mode() === 'free'
              ? 'bg-raised text-ink ring-1 ring-accent'
              : 'text-muted hover:text-ink',
          ]}
          ref={clicky()}
          onClick={() => switchMode('free')}
        >
          <InfinityIcon size={14} class={mode() === 'free' ? 'text-accent' : 'text-muted'} />
          <span>Libre</span>
        </button>
      </nav>

      <Show when={mode() === 'free'} fallback={<Hud game={game} />}>
        <FreeHud game={freeGame} />
      </Show>
      <div class="board-area">
        <div class="play" data-finished={activeGame().finished() ? '' : undefined}>
          <Board game={activeGame()} />
          <Show
            when={activeGame().finished()}
            fallback={
              <>
                <Hint game={activeGame()} />
                <Dock game={activeGame()} />
              </>
            }
          >
            <Show
              when={mode() === 'free'}
              fallback={
                <div class="flex w-full flex-col gap-3">
                  <DailyFinishMessage
                    eaten={game.eaten()}
                    bestToday={Math.max(
                      game.eaten(),
                      history()[day]?.eaten ?? 0,
                      game.summary().best ? eaten(game.summary().best!) : 0,
                    )}
                    complete={
                      game.state().status === 'complete' ||
                      (game.summary().reservedOver && history()[day]?.status === 'complete')
                    }
                  />
                  <Show when={previewAttemptsLeft() !== null ? previewAttemptsLeft()! > 0 : game.summary().canRetry}>
                    <button type="button" class="push w-full" data-tone="accent" data-retry ref={clicky()} onClick={retry}>
                      <RotateIcon size={18} /> {retryAttemptsCopy(previewAttemptsLeft() ?? game.summary().attemptsLeft)}
                    </button>
                  </Show>
                  <Show when={(previewAttemptsLeft() !== null ? previewAttemptsLeft() === 0 : game.summary().attemptsOver) && !game.summary().dayOver}>
                    <AttemptsCountdown kind={game.summary().countdownKind} reloadWhen capitalize />
                  </Show>
                  <Show when={(previewAttemptsLeft() !== null ? previewAttemptsLeft() === 0 : game.summary().attemptsOver) || game.summary().dayOver}>
                    <NotifyPrompt pwa={pwa} onEnable={() => void enableNotifications()} />
                  </Show>
                  <Show when={(previewAttemptsLeft() !== null ? previewAttemptsLeft() === 0 : game.summary().attemptsOver) || game.summary().dayOver}>
                    <button
                      type="button"
                      class="push w-full"
                      data-tone="accent"
                      ref={clicky()}
                      onClick={() => switchMode('free')}
                    >
                      <InfinityIcon size={18} /> {PLAY_FREE_WHILE_WAITING}
                    </button>
                  </Show>
                  <button type="button" class="push w-full" ref={clicky()} onClick={() => setResultsOpen(true)}>
                    Ver resultados
                  </button>
                </div>
              }
            >
              <div class="flex w-full flex-col gap-3">
                <p class="text-center text-sm text-muted">
                  Se llenó la mesa. Comiste <b class="font-mono text-ink">{freeGame.eaten()}</b> juanes.
                </p>
                <button type="button" class="push w-full" data-tone="accent" ref={clicky()} onClick={playFreeAgain}>
                  <RotateIcon size={18} /> Jugar de nuevo
                </button>
                <button type="button" class="push w-full" ref={clicky()} onClick={() => setFreeResultsOpen(true)}>
                  Ver resultados
                </button>
              </div>
            </Show>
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
        defaultTab={rankingTab()}
        day={day}
        playerId={playerId()}
        playerName={playerName()}
        onSaveName={saveName}
        onOpenPlayer={openPlayer}
        onPlayFree={() => {
          setRankingOpen(false);
          switchMode('free');
        }}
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
        pwa={pwa}
        onEnableNotifications={() => void enableNotifications()}
        onDisableNotifications={() => void disableNotifications()}
        onInstallApp={() => void installApp()}
      />
      <InstallGuide
        open={installOpen()}
        onOpenChange={(open) => {
          setInstallOpen(open);
          if (!open) setInstallPreviewIos(false);
        }}
        pwa={pwa}
        playerName={playerName()}
        forceIosPreview={installPreviewIos()}
        onOpenPlayer={() => openPlayer('home')}
        onInstallNative={async () => {
          await installApp();
          setInstallOpen(false);
        }}
      />
      <Show when={mode() === 'daily' && (game.finished() || previewResultsOpen())}>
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
            openRanking('today');
          }}
          onPlayFree={() => {
            setResultsOpen(false);
            switchMode('free');
          }}
          pwa={pwa}
          onEnableNotifications={() => void enableNotifications()}
        />
      </Show>
      <Show when={mode() === 'free' && freeGame.finished()}>
        <FreeResults
          open={freeResultsOpen()}
          onOpenChange={setFreeResultsOpen}
          eaten={freeGame.eaten()}
          pieces={freeGame.state().pieceIndex}
          best={freeGame.best()}
          previousBest={freeGame.lastRecordBefore()}
          isNewRecord={freeGame.lastWasNewRecord()}
          playerName={playerName()}
          onSaveName={saveName}
          onOpenPlayer={openPlayer}
          onPlayAgain={playFreeAgain}
          onShare={shareFree}
          onShowRanking={() => {
            setFreeResultsOpen(false);
            openRanking('free');
          }}
        />
      </Show>
    </main>
      {DevPanel && (
        <Loading fallback={null}>
          <DevPanel
            game={activeGame()}
            playerId={playerId()}
            onPreviewIosInstall={() => openInstallGuide(true)}
          />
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
