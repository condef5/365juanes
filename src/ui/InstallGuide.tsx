import { Button } from '@ui-sdk/solid/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PwaController } from '../pwa';
import { clicky } from '../sound';
import {
  BellIcon,
  BellOffIcon,
  CheckIcon,
  CloseIcon,
  DownloadIcon,
  IosShareIcon,
  PlusSquareIcon,
} from './icons';

function StepRow(props: { number: number; icon?: JSX.Element; children: JSX.Element }) {
  return (
    <li class="flex items-start gap-3 rounded-xl bg-surface px-3.5 py-3 text-sm leading-snug">
      <span class="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-raised font-mono text-xs font-semibold text-accent">
        {props.number}
      </span>
      <span class="flex-1 text-ink">{props.children}</span>
      <Show when={props.icon}>
        <span class="mt-0.5 shrink-0 text-accent">{props.icon}</span>
      </Show>
    </li>
  );
}

export function InstallGuide(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pwa: PwaController;
  playerName: string;
  forceIosPreview?: boolean;
  onOpenPlayer: () => void;
  onInstallNative: () => Promise<void>;
}) {
  const showIos = () => props.forceIosPreview || props.pwa.needsIosInstall() || !props.pwa.hasNativeInstallPrompt();
  const useSafari = () => !props.forceIosPreview && (props.pwa.isInAppBrowser() || props.pwa.isIosNonSafari());

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogBackdrop />
      <DialogContent initialFocus="content">
        <div class="flex flex-col gap-4">
          <header class="flex flex-col items-center gap-2 pt-1 text-center">
            <img
              src="/images/icon-192.png"
              alt=""
              width={56}
              height={56}
              class="rounded-2xl ring-1 ring-line"
              draggable={false}
            />
            <DialogTitle class="text-lg font-bold leading-tight">Instala 365 juanes</DialogTitle>
            <DialogDescription class="text-sm text-muted">
              {showIos()
                ? 'Instálala en tu inicio para jugar a pantalla completa y recibir avisos.'
                : 'Agrégala a tu inicio y te avisamos con más intentos.'}
            </DialogDescription>
          </header>

          <Show
            when={showIos()}
            fallback={
              <Button
                type="button"
                class="push w-full py-3"
                data-tone="accent"
                ref={clicky()}
                onClick={() => void props.onInstallNative()}
              >
                <DownloadIcon size={18} /> Instalar app
              </Button>
            }
          >
            <ol class="flex flex-col gap-2">
              <Show when={useSafari()}>
                <StepRow number={1}>
                  Abre este enlace en <b>Safari</b> (toca el menú <b>⋯</b> o el ícono de Safari). En
                  Chrome u otra app de iPhone los avisos no funcionan.
                </StepRow>
              </Show>
              <StepRow number={useSafari() ? 2 : 1} icon={<IosShareIcon size={18} />}>
                Toca el botón <b>Compartir</b> <span class="text-muted">(abajo en Safari)</span>.
              </StepRow>
              <StepRow number={useSafari() ? 3 : 2} icon={<PlusSquareIcon size={18} />}>
                Elige <b>Agregar a inicio</b> y toca <b>Agregar</b>.
              </StepRow>
              <StepRow number={useSafari() ? 4 : 3} icon={<BellIcon size={18} />}>
                Abre <b>365 juanes</b> desde tu pantalla de inicio y activa los avisos.
              </StepRow>
            </ol>

            <Show when={props.playerName}>
              <div class="flex flex-col gap-2 rounded-xl border border-dashed border-line bg-surface/60 px-3.5 py-3 text-xs text-muted">
                <p class="leading-relaxed">
                  En iPhone, la app instalada empieza como un dispositivo nuevo. Si quieres conservar tu nombre{' '}
                  <b class="text-ink">{props.playerName}</b> y tu racha, copia tu código antes de abrirla.
                </p>
                <button
                  type="button"
                  class="link self-start font-semibold text-accent"
                  onClick={() => {
                    props.onOpenChange(false);
                    props.onOpenPlayer();
                  }}
                >
                  Ver mi código de transferencia
                </button>
              </div>
            </Show>
          </Show>

          <DialogClose class="push w-full py-2.5 text-sm" ref={clicky()}>
            Entendido
          </DialogClose>
        </div>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Contextual push opt-in shown when the player runs out of daily attempts.
 * Always pairs color with icon/border shape so state reads clearly.
 */
/** `compact`: a round bell next to the wait clock instead of a full-width button. */
export function NotifyPrompt(props: { pwa: PwaController; onEnable: () => void; compact?: boolean }) {
  const visible = () => {
    if (props.pwa.needsIosInstall()) return true;
    if (!props.pwa.pushSupported()) return false;
    return props.pwa.serverEnabled() !== false;
  };

  return (
    <Show when={visible()}>
      <Show when={props.compact} fallback={<NotifyButton {...props} />}>
        <Show
          when={!props.pwa.subscribed()}
          fallback={
            <span class="notify-badge" data-on title="Avisos activos" aria-label="Avisos activos">
              <CheckIcon size={16} />
            </span>
          }
        >
          <Show
            when={props.pwa.permission() !== 'denied' || props.pwa.needsIosInstall()}
            fallback={
              <span class="notify-badge" title="Avisos bloqueados en tu navegador" aria-label="Avisos bloqueados en tu navegador">
                <BellOffIcon size={16} />
              </span>
            }
          >
            <button
              type="button"
              class="push shrink-0"
              data-shape="round"
              disabled={props.pwa.busy()}
              aria-label={props.pwa.needsIosInstall() ? 'Instalar para recibir avisos' : 'Avísame con más intentos'}
              title={props.pwa.needsIosInstall() ? 'Instalar para recibir avisos' : 'Avísame con más intentos'}
              ref={clicky()}
              onClick={() => props.onEnable()}
            >
              <BellIcon size={16} class="text-accent" />
            </button>
          </Show>
        </Show>
      </Show>
    </Show>
  );
}

function NotifyButton(props: { pwa: PwaController; onEnable: () => void }) {
  return (
    <Show
      when={!props.pwa.subscribed()}
      fallback={
        <p class="flex items-center justify-center gap-1.5 rounded-xl bg-accent/15 px-3 py-2 text-center text-xs font-semibold text-accent ring-1 ring-accent">
          <CheckIcon size={14} /> Avisos activos
        </p>
      }
    >
      <Show
        when={props.pwa.permission() !== 'denied' || props.pwa.needsIosInstall()}
        fallback={
          <p class="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-line px-3 py-2 text-center text-xs text-muted">
            <BellOffIcon size={14} /> Avisos bloqueados en tu navegador
          </p>
        }
      >
        <button
          type="button"
          class="push w-full py-2.5 text-sm"
          disabled={props.pwa.busy()}
          ref={clicky()}
          onClick={() => props.onEnable()}
        >
          <BellIcon size={16} class="text-accent" />
          {props.pwa.needsIosInstall() ? 'Instalar para recibir avisos' : 'Avísame con más intentos'}
        </button>
      </Show>
    </Show>
  );
}
