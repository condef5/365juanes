import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/solid/dialog';
import { toast } from '@ui-sdk/solid/toast';
import { createSignal } from 'solid-js';
import { resetAll } from '../storage';
import type { PlayableGame } from './game-controller';
import { CloseIcon } from './icons';

function DevAction(props: { label: string; detail: string; onClick: () => void }) {
  return (
    <button
      type="button"
      class="flex w-full flex-col items-start gap-0.5 rounded-lg border border-dashed border-line px-3 py-2 text-left hover:bg-raised"
      onClick={() => props.onClick()}
    >
      <span class="text-sm font-semibold">{props.label}</span>
      <span class="text-xs text-muted">{props.detail}</span>
    </button>
  );
}

const SKIN_KEY = 'selva:dev-skin';

function readDevSkin(): boolean {
  try {
    return localStorage.getItem(SKIN_KEY) === 'new';
  } catch {
    return false;
  }
}

function applyDevSkin(useSkin2: boolean) {
  if (useSkin2) document.documentElement.dataset.skin = 'new';
  else delete document.documentElement.dataset.skin;
  try {
    localStorage.setItem(SKIN_KEY, useSkin2 ? 'new' : 'old');
  } catch {}
}

// Only rendered under `import.meta.env.DEV`, so none of this reaches the production build.
export function DevPanel(props: { game: PlayableGame }) {
  const [open, setOpen] = createSignal(false);
  const [status, setStatus] = createSignal('');
  const [skin2, setSkin2] = createSignal(readDevSkin());
  applyDevSkin(skin2());

  function toggleSkin() {
    const next = !skin2();
    setSkin2(next);
    applyDevSkin(next);
    setStatus(next ? 'Usando skin-new.webp (stickers).' : 'Usando skin.webp (actual).');
  }

  async function addFakePlayer(kind: 'daily' | 'emptied' | 'free') {
    const url =
      kind === 'emptied'
        ? '/api/dev/fake-player?emptied=1'
        : kind === 'free'
          ? '/api/dev/fake-player?free=1'
          : '/api/dev/fake-player';
    const response = await fetch(url, { method: 'POST' }).catch(() => null);
    if (!response?.ok) return setStatus('No se pudo: ¿corre `bun run dev:server` con .dev.vars?');
    const { name, eaten } = (await response.json()) as { name: string; eaten: number };
    setStatus(`Agregado ${name} con ${eaten} juanes. Abre el ranking para verlo.`);
  }

  return (
    <>
      <button
        type="button"
        class="fixed bottom-1 left-1 z-50 rounded border border-dashed border-danger bg-bg/90 px-1.5 py-0.5 font-mono text-xs text-danger"
        onClick={() => setOpen(true)}
      >
        DEV
      </button>
      <Dialog open={open()} onOpenChange={setOpen}>
        <DialogBackdrop />
        <DialogContent>
          <div class="flex flex-col gap-3">
            <DialogTitle class="font-mono text-lg font-semibold text-danger">Herramientas DEV</DialogTitle>
            <DevAction
              label={skin2() ? 'Skin: skin-new (stickers)' : 'Skin: skin (actual)'}
              detail="Alterna entre public/images/skin.webp y public/images/skin-new.webp"
              onClick={toggleSkin}
            />
            <DevAction
              label="Mostrar toast"
              detail="El aviso de premio por combo x5"
              onClick={() => toast('¡Combo! Ganaste una charapita', { description: 'La encuentras abajo, en tus ayudas.' })}
            />
            <DevAction
              label="+1 Giro"
              detail="Este intento ya no podrá entrar al ranking"
              onClick={() => props.game.devGrant('rotate')}
            />
            <DevAction
              label="+1 Charapita"
              detail="Este intento ya no podrá entrar al ranking"
              onClick={() => props.game.devGrant('chili')}
            />
            <DevAction
              label="Agregar persona al ranking"
              detail="Alguien inventado con un intento de hoy"
              onClick={() => addFakePlayer('daily')}
            />
            <DevAction
              label="Agregar persona que vació la olla"
              detail="Aparece en Hoy con 365 y en la pestaña Olla vacía"
              onClick={() => addFakePlayer('emptied')}
            />
            <DevAction
              label="Agregar persona al ranking libre"
              detail="Aparece en la pestaña Libre con una marca aleatoria"
              onClick={() => addFakePlayer('free')}
            />
            <DevAction
              label="Reiniciar datos"
              detail="Borra intentos, historial, nombre e id de este navegador"
              onClick={() => {
                if (!confirm('¿Borrar todo lo guardado y empezar de cero?')) return;
                resetAll();
                location.reload();
              }}
            />
            <p class="min-h-4 text-xs text-muted" aria-live="polite">
              {status()}
            </p>
          </div>
          <DialogClose aria-label="Cerrar" class="push" data-shape="round">
            <CloseIcon size={18} />
          </DialogClose>
        </DialogContent>
      </Dialog>
    </>
  );
}
