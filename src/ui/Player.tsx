import { Button } from '@ui-sdk/solid/button';
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/solid/dialog';
import { createSignal, Show } from 'solid-js';
import type { TransferRedeem } from '../api';
import { clicky } from '../sound';
import { toast } from '@ui-sdk/solid/toast';
import { CloseIcon, PlayerIcon } from './icons';
import { NameForm } from './NameForm';
import { DeviceTransfer, RedeemForm, transferErrorText } from './Transfer';

export type PlayerIntent = 'home' | 'redeem';

export function Player(props: {
  open: boolean;
  intent: PlayerIntent;
  onOpenChange: (open: boolean) => void;
  playerId: string;
  playerName: string;
  onSaveName: (name: string) => Promise<void>;
  onAdoptIdentity: (result: TransferRedeem) => Promise<void> | void;
  confirmCode: string | null;
  onConfirmTransfer: () => Promise<void>;
  onCancelConfirm: () => void;
}) {
  const [redeemOverride, setRedeemOverride] = createSignal<boolean | null>(null);
  const confirming = () => !!props.confirmCode && props.open;
  const showRedeem = () => !props.playerName && (redeemOverride() ?? props.intent === 'redeem');

  function close() {
    setRedeemOverride(null);
    props.onOpenChange(false);
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) {
          setRedeemOverride(null);
          if (confirming()) props.onCancelConfirm();
        }
        props.onOpenChange(open);
      }}
    >
      <DialogBackdrop />
      <DialogContent initialFocus="content">
        <Show
          when={!confirming()}
          fallback={
            <ConfirmBody
              code={props.confirmCode ?? ''}
              onConfirm={props.onConfirmTransfer}
              onCancel={() => {
                props.onCancelConfirm();
                close();
              }}
            />
          }
        >
          <div class="flex flex-col gap-3">
            <DialogTitle class="flex items-center gap-2 text-lg font-bold">
              <PlayerIcon class="text-accent" /> Tu jugador
            </DialogTitle>
            <NameForm
              name={props.playerName}
              hint={props.playerName ? 'Este nombre aparece en el ranking.' : 'Con este nombre entras al ranking.'}
              onSave={props.onSaveName}
              onEnterCode={() => setRedeemOverride(true)}
            />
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
            <Show when={!props.playerName && !showRedeem()}>
              <button
                type="button"
                class="text-sm font-semibold text-accent"
                onClick={() => setRedeemOverride(true)}
              >
                Ya tengo un nombre
              </button>
            </Show>
            <Show when={showRedeem()}>
              <RedeemForm
                onRedeemed={async (result) => {
                  await props.onAdoptIdentity(result);
                  setRedeemOverride(null);
                }}
                onCancel={() => setRedeemOverride(false)}
              />
            </Show>
          </div>
        </Show>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmBody(props: { code: string; onConfirm: () => Promise<void>; onCancel: () => void }) {
  const [error, setError] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);

  async function confirm() {
    setSaving(true);
    setError(null);
    try {
      await props.onConfirm();
    } catch (failure) {
      setError(transferErrorText(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div class="flex flex-col gap-3">
      <DialogTitle class="text-lg font-bold">¿Seguir en este dispositivo?</DialogTitle>
      <p class="text-sm text-muted">
        Vas a jugar con el mismo nombre y con los intentos de hoy de tu otro dispositivo.
      </p>
      <p class="text-center font-mono text-xl font-semibold tracking-[0.18em]">{props.code}</p>
      <Show when={error()}>
        <p class="text-sm text-danger">{error()}</p>
      </Show>
      <Button class="push w-full py-2" data-tone="accent" disabled={saving()} ref={clicky()} onClick={() => void confirm()}>
        Sí, continuar
      </Button>
      <button type="button" class="text-sm font-semibold text-muted" onClick={() => props.onCancel()}>
        Ahora no
      </button>
    </div>
  );
}

export function PlayerChip(props: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      class="w-full rounded-xl bg-surface px-3 py-2.5 text-left text-sm leading-snug"
      onClick={props.onClick}
    >
      <span class="text-muted">
        Jugando como <b class="text-ink break-all">{props.name}</b>
        {' · '}
      </span>
      <span class="font-semibold text-accent">Otro dispositivo</span>
    </button>
  );
}
