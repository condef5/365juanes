import { Button } from '@ui-sdk/solid/button';
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/solid/dialog';
import { Field, FieldDescription, FieldLabel } from '@ui-sdk/solid/field';
import { Input } from '@ui-sdk/solid/input';
import { createMemo, createSignal, onSettled, Show } from 'solid-js';
import { issueTransfer, redeemTransfer, TransferError, type TransferRedeem } from '../api';
import { qrSvg } from '../qr';
import { clicky } from '../sound';
import { normalizeCode, transferUrl } from '../transfer';
import { copyText } from './copy';

function transferErrorText(error: unknown) {
  if (error instanceof TransferError) {
    if (error.reason === 'expired') return 'Ese código ya venció. Genera uno nuevo en el otro dispositivo.';
    if (error.reason === 'locked') return 'Demasiados intentos. Espera un rato y vuelve a probar.';
    if (error.reason === 'invalid') return 'Ese código no sirve. Revisa que esté bien escrito.';
  }
  return 'No se pudo conectar. Revisa tu conexión e inténtalo otra vez.';
}

const CACHE_PREFIX = 'selva:v1:transfer-code:';

function readCached(playerId: string): { code: string; expiresAt: number } | null {
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + playerId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { code: string; expiresAt: number };
    if (typeof parsed.code !== 'string' || typeof parsed.expiresAt !== 'number') return null;
    if (parsed.expiresAt <= Date.now() + 5_000) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCached(playerId: string, issued: { code: string; expiresAt: number }) {
  try {
    sessionStorage.setItem(CACHE_PREFIX + playerId, JSON.stringify(issued));
  } catch {}
}

function minutesLeft(expiresAt: number, now: number) {
  const ms = expiresAt - now;
  if (ms <= 0) return 0;
  return Math.max(1, Math.floor(ms / 60_000));
}

export function DeviceTransfer(props: { playerId: string; onCopied?: (kind: 'code' | 'link') => void }) {
  const [issued, setIssued] = createSignal<{ code: string; expiresAt: number } | null>(readCached(props.playerId));
  const [open, setOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [now, setNow] = createSignal(Date.now());
  const link = createMemo(() => (issued() ? transferUrl(location.origin, issued()!.code) : ''));
  const qr = createMemo(() => (link() ? qrSvg(link()) : ''));

  onSettled(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  });

  async function create(force = false) {
    if (busy()) return;
    if (!force) {
      const cached = issued() ?? readCached(props.playerId);
      if (cached && cached.expiresAt > Date.now() + 5_000) {
        setIssued(cached);
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      const next = await issueTransfer(props.playerId);
      setIssued(next);
      writeCached(props.playerId, next);
    } catch (failure) {
      setError(transferErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function copy(kind: 'code' | 'link') {
    const value = kind === 'code' ? issued()?.code : link();
    if (!value) return;
    if (await copyText(value)) props.onCopied?.(kind);
  }

  return (
    <div class="rounded-xl bg-surface px-4 py-3">
      <button
        type="button"
        class="flex w-full items-center justify-between gap-3 text-left text-sm font-semibold text-ink"
        onClick={() => {
          const next = !open();
          setOpen(next);
          if (next) void create(false);
        }}
      >
        Juega en otro dispositivo
        <span class="text-muted">{open() ? '–' : '+'}</span>
      </button>
      <Show when={open()}>
        <div class="mt-2 flex flex-col gap-2">
          <p class="text-xs text-muted">Genera un código. Dura 15 minutos y sirve una sola vez.</p>
          <Show when={issued()} fallback={<p class="text-sm text-muted">{busy() ? 'Creando tu código…' : (error() ?? '')}</p>}>
            {(code) => (
              <>
                <p class="text-center font-mono text-2xl font-semibold tracking-[0.2em] text-ink">{code().code}</p>
                <p class="text-center text-xs text-muted">
                  Expira en {minutesLeft(code().expiresAt, now())} min
                </p>
                <Show when={qr()}>
                  <div class="mx-auto w-36 overflow-hidden rounded-lg bg-white p-1" innerHTML={qr()} />
                </Show>
                <p class="break-all text-center text-[11px] leading-snug text-muted">{link()}</p>
                <div class="flex gap-2">
                  <Button type="button" class="push flex-1 py-1.5 text-sm" ref={clicky()} onClick={() => copy('code')}>
                    Copiar código
                  </Button>
                  <Button type="button" class="push flex-1 py-1.5 text-sm" ref={clicky()} onClick={() => copy('link')}>
                    Copiar enlace
                  </Button>
                </div>
                <button
                  type="button"
                  class="text-center text-xs font-semibold text-accent"
                  disabled={busy()}
                  onClick={() => void create(true)}
                >
                  Generar otro código
                </button>
                <p class="text-center text-[11px] text-muted">El código anterior deja de servir.</p>
              </>
            )}
          </Show>
          <Show when={error() && issued()}>
            <p class="text-xs text-danger">{error()}</p>
          </Show>
        </div>
      </Show>
    </div>
  );
}

export function RedeemForm(props: { onRedeemed: (result: TransferRedeem) => Promise<void> | void; onCancel?: () => void }) {
  const [draft, setDraft] = createSignal('');
  const [error, setError] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const code = normalizeCode(draft());
    if (!code) {
      setError('Ese código no sirve. Revisa que esté bien escrito.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await redeemTransfer(code);
      await props.onRedeemed(result);
    } catch (failure) {
      setError(transferErrorText(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form class="flex flex-col gap-2 rounded-xl bg-surface px-4 py-3" onSubmit={submit}>
      <Field>
        <FieldLabel class="text-sm">Tu código</FieldLabel>
        <div class="flex gap-2">
          <Input
            class="h-9 flex-1 font-mono text-sm tracking-wider uppercase"
            placeholder="JUAN-7K2P"
            value={draft()}
            onValueChange={(value) => setDraft(value)}
            maxlength={12}
            autocapitalize="characters"
            autocomplete="off"
            spellcheck={false}
            required
          />
          <Button type="submit" class="push px-3 py-1.5 text-sm" disabled={saving()} ref={clicky()}>
            Usar
          </Button>
        </div>
        <FieldDescription class={error() ? 'text-danger' : 'text-muted'}>
          {error() ?? 'Escribe el código de tu otro dispositivo.'}
        </FieldDescription>
      </Field>
      <Show when={props.onCancel}>
        <button type="button" class="text-xs font-semibold text-muted" onClick={() => props.onCancel?.()}>
          Cancelar
        </button>
      </Show>
    </form>
  );
}

export function TransferConfirm(props: {
  code: string;
  open: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}) {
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
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onCancel();
      }}
    >
      <DialogBackdrop />
      <DialogContent initialFocus="content">
        <div class="flex flex-col gap-3">
          <DialogTitle class="text-lg font-bold">¿Seguir en este dispositivo?</DialogTitle>
          <p class="text-sm text-muted">
            Vas a jugar con el mismo nombre y con los intentos de hoy de tu otro dispositivo.
          </p>
          <p class="text-center font-mono text-xl font-semibold tracking-[0.2em]">{props.code}</p>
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
      </DialogContent>
    </Dialog>
  );
}
