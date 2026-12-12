import { toast } from '@ui-sdk/solid/toast';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/solid/dialog';
import { createEffect, createSignal, Show } from 'solid-js';
import { clicky } from '../sound';
import { copyText } from './copy';
import { CheckIcon, CloseIcon, DownloadIcon, ShareIcon } from './icons';
import { renderShareCard, type ShareCard } from './share-card';

export type ShareRequest = {
  card: ShareCard;
  /** Full text with the emoji mesa, for chats that only take text. */
  text: string;
  /** Short line that rides along with the image. */
  caption: string;
  filename: string;
};

const canShareNatively = () => typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;

function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * Shows the score card the player is about to send, then hands it to the native share sheet
 * (image + caption), or copies the text and saves the image on desktop. The image renders as
 * soon as the sheet opens, so the tap on "Compartir" still counts as a user gesture on iOS.
 */
export function ShareSheet(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  request: ShareRequest | null;
}) {
  const [blob, setBlob] = createSignal<Blob | null>(null);
  const [preview, setPreview] = createSignal<string | null>(null);
  const [failed, setFailed] = createSignal(false);
  const [copied, setCopied] = createSignal(false);

  createEffect(
    () => (props.open ? props.request : null),
    (request) => {
      setBlob(null);
      setPreview(null);
      setFailed(false);
      setCopied(false);
      if (!request) return;
      let alive = true;
      let url: string | null = null;
      renderShareCard(request.card).then(
        (image) => {
          if (!alive) return;
          url = URL.createObjectURL(image);
          setBlob(image);
          setPreview(url);
        },
        () => alive && setFailed(true),
      );
      return () => {
        alive = false;
        if (url) URL.revokeObjectURL(url);
      };
    },
  );

  const file = () => {
    const image = blob();
    return image && props.request ? new File([image], props.request.filename, { type: 'image/png' }) : null;
  };

  async function copy() {
    if (!props.request) return;
    if (await copyText(props.request.text)) {
      setCopied(true);
      toast('¡Copiado!', { description: 'Pégalo en el chat con tus amigos.' });
    } else {
      toast('No se pudo copiar', { description: 'Tu navegador bloqueó el portapapeles.' });
    }
  }

  function download() {
    const url = preview();
    if (!url || !props.request) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = props.request.filename;
    link.click();
  }

  async function share() {
    const request = props.request;
    if (!request) return;
    if (canShareNatively()) {
      const image = file();
      try {
        if (image && navigator.canShare?.({ files: [image] })) {
          await navigator.share({ files: [image], text: request.caption });
        } else {
          await navigator.share({ text: request.text });
        }
        props.onOpenChange(false);
        return;
      } catch (error) {
        if (isAbort(error)) return;
      }
    }
    await copy();
  }

  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="share-sheet">
        <div class="flex flex-col gap-4">
          <header class="flex flex-col items-center gap-0.5 px-10 text-center">
            <DialogTitle class="text-lg font-extrabold">Reta a tus amigos</DialogTitle>
            <DialogDescription class="text-sm text-muted">Mándales tu mesa y a ver quién come más.</DialogDescription>
          </header>

          <div class="share-preview" data-ready={preview() ? '' : undefined}>
            <Show
              when={preview()}
              fallback={
                <span class="text-sm text-muted">{failed() ? 'No se pudo armar la imagen.' : 'Emplatando…'}</span>
              }
            >
              {(url) => <img src={url()} alt="Tarjeta con tu resultado y tu mesa final" />}
            </Show>
          </div>

          <div class="flex flex-col gap-2">
            <button
              type="button"
              class="push w-full py-3"
              data-tone="accent"
              disabled={!preview() && !failed()}
              ref={clicky()}
              onClick={() => void share()}
            >
              <ShareIcon size={18} /> {canShareNatively() ? 'Compartir' : 'Copiar resultado'}
            </button>
            <div class="grid grid-cols-2 gap-2">
              <Show when={canShareNatively()}>
                <button type="button" class="push py-2.5 text-sm" ref={clicky()} onClick={() => void copy()}>
                  <Show when={copied()} fallback="Copiar texto">
                    <CheckIcon size={16} class="text-accent" /> Copiado
                  </Show>
                </button>
              </Show>
              <button
                type="button"
                class={['push py-2.5 text-sm', canShareNatively() ? '' : 'col-span-2']}
                disabled={!preview()}
                ref={clicky()}
                onClick={download}
              >
                <DownloadIcon size={16} /> Guardar imagen
              </button>
            </div>
          </div>
        </div>
        <DialogClose aria-label="Cerrar" class="push" data-shape="round" ref={clicky()}>
          <CloseIcon size={18} />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
