import { Toast, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast } from '@ui-sdk/solid/toast';
import { createEffect, createSignal, lazy, Loading, onSettled, Show } from 'solid-js';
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
import { ATTEMPTS_PER_DAY, summarize } from '../engine/attempts';
import { eaten, type Item, ITEM_TURNS, POT_SIZE } from '../engine/game';
import { createPwa } from '../pwa';
import { chilisUsed, shareCaption, shareFreeText, shareText } from '../share';
import { clicky, preload, setMuted } from '../sound';
import {
  CloseIcon,
  HelpIcon,
  InfinityIcon,
  PlayerIcon,
  RotateIcon,
  ShareIcon,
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
import { Dock, FreeHud, Hint, Hud } from './Hud';
import { CompactWait, FinishActions, ResultStrip } from './FinishPanel';
import { FinishSheet } from './FinishSheet';
import { NameForm } from './NameForm';
import { createOnceGate } from './finish-guard';
import { InstallGuide } from './InstallGuide';
import { Leaderboard, type RankingTab } from './Leaderboard';
import { Results } from './Results';
import { chiliHintCopy, comboHintCopy, rotateHintCopy, shouldShowComboHint } from './onboarding';
import { Tutorial, type TutorialMode } from './Tutorial';
import { ShareSheet, type ShareRequest } from './ShareSheet';
import { dailyFinishLines, PLAY_FREE_WHILE_WAITING, retryAttemptsCopy } from './format';
import { isPreviewingAttempts, previewAttemptsLeft, previewResultsOpen, previewWin } from './preview';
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

/** How long the finished mesa shows alone before the result sheet rises. */
const FINISH_BEAT_MS = 700;
/** On a win the stamp plays first (it lands at about 800ms). */
const FINISH_BEAT_WIN_MS = 1600;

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
  // Finished attempt: the mesa shows alone for a beat (longer on a win, so the stamp plays), then
  // the result rises as a bottom sheet. "Ver mi mesa" slides the sheet down to its handle.
  const [peek, setPeek] = createSignal(false);
  const [sheetReady, setSheetReady] = createSignal(false);
  createEffect(
    () => [mode(), activeGame().finished()] as const,
    ([, finished]) => {
      setPeek(false);
      setSheetReady(false);
      if (!finished) return;
      const won = mode() === 'daily' && game.state().status === 'complete';
      const timer = setTimeout(() => setSheetReady(true), won ? FINISH_BEAT_WIN_MS : FINISH_BEAT_MS);
      return () => clearTimeout(timer);
    },
  );
  const dailyCanRetry = () => (previewAttemptsLeft() !== null ? previewAttemptsLeft()! > 0 : game.summary().canRetry);
  const dailyWaiting = () =>
    game.summary().dayOver || (previewAttemptsLeft() !== null ? previewAttemptsLeft() === 0 : game.summary().attemptsOver);
  const [playerId, setPlayerId] = createSignal(storage.playerId());
  const pendingTransfer = normalizeCode(new URL(location.href).searchParams.get('transfer') ?? '');

  const [history, setHistory] = createSignal(storage.history());
  const dailyEaten = () => (previewWin() ? POT_SIZE : game.eaten());
  const bestToday = () =>
    Math.max(game.eaten(), history()[day]?.eaten ?? 0, game.summary().best ? eaten(game.summary().best!) : 0);
  // Comparisons for the finished card, from data already on the phone: the attempt before this
  // one today (replayed from the saved play), the best earlier day and yesterday's best (history).
  const previousAttemptEaten = () => {
    const before = game.summary().finished.slice(0, -1).at(-1);
    return before ? eaten(before) : null;
  };
  const recordBeforeToday = () => {
    const earlier = Object.entries(history()).filter(([d]) => Number(d) !== day);
    return earlier.length > 0 ? Math.max(...earlier.map(([, result]) => result.eaten)) : null;
  };
  const dailyComparisons = () => ({
    previousAttempt: previousAttemptEaten(),
    recordBefore: recordBeforeToday(),
    yesterday: history()[day - 1]?.eaten ?? null,
  });
  const dailyBestIsThis = () => bestToday() <= dailyEaten() && dailyEaten() > 0;
  const dailyComplete = () =>
    previewWin() ||
    game.state().status === 'complete' || (game.summary().reservedOver && history()[day]?.status === 'complete');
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
    // The sheet asks for a missing name itself; nothing else opens on its own.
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
    if (playerName() && !hasGrant) {
      submitFreePending(playerName()).catch(warnUnsaved);
    }
  }

  // Double-tap protection: the first tap locks the button until a new attempt is under way
  // (the game is no longer finished), so a second tap can't start or spend another attempt.
  const retryGate = createOnceGate();
  const [retryLocked, setRetryLocked] = createSignal(false);
  createEffect(
    () => activeGame().finished(),
    (finished) => {
      if (!finished) {
        retryGate.reset();
        setRetryLocked(false);
      }
    },
  );

  function playFreeAgain() {
    if (!retryGate.tryEnter()) return;
    setRetryLocked(true);
    setFreeResultsOpen(false);
    freeGame.newRun();
  }

  function retry() {
    if (!retryGate.tryEnter()) return;
    setRetryLocked(true);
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

  const [shareRequest, setShareRequest] = createSignal<ShareRequest | null>(null);
  const [shareOpen, setShareOpen] = createSignal(false);

  function openShare(request: ShareRequest) {
    setShareRequest(request);
    setShareOpen(true);
  }

  function share() {
    const { best, finished } = game.summary();
    if (!best) return;
    const ate = eaten(best);
    const complete = best.status === 'complete';
    const result = history()[day];
    openShare({
      card: {
        kicker: `Reto diario #${day}`,
        badge: `#${day}`,
        title: complete ? '¡Olla vacía!' : 'Mi mejor olla de hoy',
        eaten: ate,
        goal: POT_SIZE,
        board: best.board,
        stamp: complete ? '¡Olla vacía!' : undefined,
        stats: [
          { label: 'Combo máx', value: `x${best.bestCombo}` },
          { label: 'Charapitas', value: String(chilisUsed(best)) },
          result?.rank !== undefined
            ? { label: 'Puesto', value: `#${result.rank}` }
            : { label: 'Intentos', value: `${finished.length}/${ATTEMPTS_PER_DAY}` },
        ],
        host: location.host,
      },
      text: shareText(day, best, finished.length, location.origin),
      caption: shareCaption(`365 juanes #${day}: ${complete ? '¡vacié la olla!' : `me comí ${ate}/${POT_SIZE}`}.`, location.origin),
      filename: `365-juanes-${day}.png`,
    });
  }

  function shareFree() {
    const state = freeGame.state();
    const ate = eaten(state);
    const bestEaten = Math.max(freeGame.best()?.eaten ?? 0, ate);
    const url = `${location.origin}/?mode=free`;
    const rank = freeGame.best()?.rank;
    openShare({
      card: {
        kicker: 'Modo libre',
        badge: 'libre',
        title: freeGame.lastWasNewRecord() ? '¡Nuevo récord!' : 'Se llenó la mesa',
        eaten: ate,
        goal: null,
        board: state.board,
        stats: [
          { label: 'Platos', value: String(state.pieceIndex) },
          { label: 'Récord', value: String(bestEaten) },
          rank !== undefined
            ? { label: 'Puesto', value: `#${rank}` }
            : { label: 'Charapitas', value: String(chilisUsed(state)) },
        ],
        host: location.host,
      },
      text: shareFreeText(state, bestEaten, url),
      caption: shareCaption(`365 juanes libre: me comí ${ate} juanes.`, url),
      filename: '365-juanes-libre.png',
    });
  }

  onSettled(() => {
    if (import.meta.env.DEV) {
      const hint = new URL(location.href).searchParams.get('hint');
      if (hint === 'combo') toast(comboHintCopy.title, { description: comboHintCopy.description });
      else if (hint === 'chili') toast(chiliHintCopy.title, { description: chiliHintCopy.description });
      else if (hint === 'giro' || hint === 'rotate') toast(rotateHintCopy.title, { description: rotateHintCopy.description });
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
      <header class="above-finish flex h-10 w-full items-center justify-between gap-1.5">
        <div class="flex shrink-0 gap-2">
          <button
            type="button"
            class="push"
            data-shape="round"
            data-quiet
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
            data-quiet
            aria-label={muted() ? 'Activar sonido' : 'Silenciar'}
            onClick={() => {
              setMuted(!muted());
              setMutedSignal(!muted());
            }}
          >
            <Show when={muted()} fallback={<SoundOnIcon />}>
              <SoundOffIcon />
            </Show>
          </button>
        </div>
      </header>

      <nav
        aria-label="Modo de juego"
        class="above-finish grid w-full grid-cols-2 gap-1 rounded-lg bg-surface p-1"
      >
        <button
          type="button"
          aria-pressed={mode() === 'daily' ? 'true' : 'false'}
          class={[
            'flex items-center justify-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors',
            mode() === 'daily'
              ? 'bg-raised text-ink ring-1 ring-accent'
              : 'text-muted hover:bg-raised/50 hover:text-ink',
          ]}
          ref={clicky()}
          onClick={() => switchMode('daily')}
        >
          <span>Diario</span>
        </button>
        <button
          type="button"
          aria-pressed={mode() === 'free' ? 'true' : 'false'}
          class={[
            'flex items-center justify-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors',
            mode() === 'free'
              ? 'bg-raised text-ink ring-1 ring-accent'
              : 'text-muted hover:bg-raised/50 hover:text-ink',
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
          <div
            class="stage"
            data-finished={activeGame().finished() ? '' : undefined}
            data-peek={peek() ? '' : undefined}
            data-complete={mode() === 'daily' && dailyComplete() ? '' : undefined}
          >
            <Board game={activeGame()} />
            <Show when={mode() === 'daily' && activeGame().finished() && dailyComplete()}>
              <div class="win-stamp" aria-hidden="true">
                <span>¡Olla vacía!</span>
                <span class="win-stamp-count">{POT_SIZE}/{POT_SIZE}</span>
              </div>
            </Show>
          </div>
          {/* Keep the hint and dock's space while the attempt is over, so the mesa keeps its size and place. */}
          <Show when={activeGame().finished()}>
            <div class="play-reserve" aria-hidden="true" inert />
          </Show>
          <Show when={!activeGame().finished()}>
            <Hint game={activeGame()} />
            <Dock game={activeGame()} />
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
          playerName={playerName()}
          onSaveName={saveName}
          onOpenPlayer={openPlayer}
          onRetry={retry}
          onShare={share}
          onShowRanking={() => {
            setResultsOpen(false);
            openRanking('today');
          }}
          onShowHall={() => {
            setResultsOpen(false);
            openRanking('hall');
          }}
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
      <FinishSheet
        open={activeGame().finished() && sheetReady()}
        hidden={resultsOpen() || freeResultsOpen() || shareOpen() || rankingOpen() || playerOpen() || tutorialOpen() || installOpen()}
        label="Resultado"
        collapsed={peek()}
        onCollapsedChange={setPeek}
        footer={
          <Show when={!playerName()}>
            <NameForm
              name=""
              compact
              hint={mode() === 'free' ? 'Ponte un nombre para entrar al ranking libre.' : 'Ponte un nombre para entrar al ranking con tu mejor intento.'}
              onSave={saveName}
              onEnterCode={() => openPlayer('redeem')}
            />
          </Show>
        }
        secondary={
          <Show
            when={mode() === 'free'}
            fallback={
              <FinishActions
                slot="secondary"
                                      onShare={share}
                                      onResults={() => setResultsOpen(true)}
                                      emphasizeShare={dailyBestIsThis()}
                                      sharePrimary={!dailyCanRetry() && !dailyComplete()}
                                      alt={
                                        <Show when={!dailyCanRetry()}>
                                          <button type="button" class="push py-2.5 text-sm" ref={clicky()} onClick={() => switchMode('free')}>
                                            <InfinityIcon size={16} class="text-accent" /> Modo libre
                                          </button>
                                        </Show>
                                      }
                                      primary={
                                        <Show
                                          when={dailyCanRetry()}
                                          fallback={
                                            <Show
                                              when={!dailyComplete()}
                                              fallback={
                                                <button type="button" class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={() => switchMode('free')}>
                                                  <InfinityIcon size={18} /> {PLAY_FREE_WHILE_WAITING}
                                                </button>
                                              }
                                            >
                                              <button type="button" class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={share}>
                                                <ShareIcon size={18} /> Compartir mi resultado
                                              </button>
                                            </Show>
                                          }
                                        >
                                          <button type="button" class="push w-full py-3" data-tone="accent" data-retry ref={clicky()} onClick={retry}>
                                            <RotateIcon size={18} /> {retryAttemptsCopy(previewAttemptsLeft() ?? game.summary().attemptsLeft)}
                                          </button>
                                        </Show>
                                      }
                                    />
            }
          >
            <FinishActions
              slot="secondary"
                                onShare={shareFree}
                                onResults={() => setFreeResultsOpen(true)}
                                primary={
                                  <button type="button" class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={playFreeAgain}>
                                    <RotateIcon size={18} /> Jugar de nuevo
                                  </button>
                                }
                              />
          </Show>
        }
        primary={
          <Show
            when={mode() === 'free'}
            fallback={
              <FinishActions
                slot="primary"
                                      onShare={share}
                                      onResults={() => setResultsOpen(true)}
                                      emphasizeShare={dailyBestIsThis()}
                                      sharePrimary={!dailyCanRetry() && !dailyComplete()}
                                      alt={
                                        <Show when={!dailyCanRetry()}>
                                          <button type="button" class="push py-2.5 text-sm" ref={clicky()} onClick={() => switchMode('free')}>
                                            <InfinityIcon size={16} class="text-accent" /> Modo libre
                                          </button>
                                        </Show>
                                      }
                                      primary={
                                        <Show
                                          when={dailyCanRetry()}
                                          fallback={
                                            <Show
                                              when={!dailyComplete()}
                                              fallback={
                                                <button type="button" class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={() => switchMode('free')}>
                                                  <InfinityIcon size={18} /> {PLAY_FREE_WHILE_WAITING}
                                                </button>
                                              }
                                            >
                                              <button type="button" class="push w-full py-3" data-tone="accent" ref={clicky()} onClick={share}>
                                                <ShareIcon size={18} /> Compartir mi resultado
                                              </button>
                                            </Show>
                                          }
                                        >
                                          <button type="button" class="push w-full py-3" data-tone="accent" data-retry ref={clicky()} disabled={retryLocked()} onClick={retry}>
                                            <RotateIcon size={18} /> {retryAttemptsCopy(previewAttemptsLeft() ?? game.summary().attemptsLeft)}
                                          </button>
                                        </Show>
                                      }
                                    />
            }
          >
            <FinishActions
              slot="primary"
                                onShare={shareFree}
                                onResults={() => setFreeResultsOpen(true)}
                                primary={
                                  <button type="button" class="push w-full py-3" data-tone="accent" ref={clicky()} disabled={retryLocked()} onClick={playFreeAgain}>
                                    <RotateIcon size={18} /> Jugar de nuevo
                                  </button>
                                }
                              />
          </Show>
        }
      >
        <Show
          when={mode() === 'free'}
          fallback={
            <ResultStrip
              {...dailyFinishLines(dailyEaten(), bestToday(), dailyComplete(), dailyComparisons())}
              eaten={dailyEaten()}
              goal={POT_SIZE}
              bestIsThis={bestToday() <= dailyEaten()}
              complete={dailyComplete()}
            >
              <Show when={dailyWaiting()}>
                <CompactWait
                  kind={game.summary().countdownKind}
                  dayOver={game.summary().dayOver}
                  pwa={pwa}
                  onEnableNotifications={() => void enableNotifications()}
                />
              </Show>
            </ResultStrip>
          }
        >
          <ResultStrip
            title="Se llenó la mesa"
            eaten={freeGame.eaten()}
            goal={null}
            note={`${freeGame.state().pieceIndex} platos`}
            best={
              freeGame.lastWasNewRecord()
                ? '¡Nuevo récord!'
                : (freeGame.best()?.eaten ?? 0) > freeGame.eaten()
                  ? `Récord: ${freeGame.best()!.eaten}`
                  : freeGame.eaten() > 0
                    ? 'Tu récord'
                    : null
            }
            bestIsThis={freeGame.lastWasNewRecord() || (freeGame.best()?.eaten ?? 0) <= freeGame.eaten()}
          />
        </Show>
      </FinishSheet>
      <ShareSheet open={shareOpen()} onOpenChange={setShareOpen} request={shareRequest()} />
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
