import { Button } from '@ui-sdk/solid/button';
import { Field, FieldDescription, FieldLabel } from '@ui-sdk/solid/field';
import { Input } from '@ui-sdk/solid/input';
import { createSignal, Show } from 'solid-js';
import { NameError } from '../api';
import { clicky } from '../sound';

function errorText(error: unknown) {
  if (error instanceof NameError) {
    return error.reason === 'taken'
      ? 'Ese nombre ya lo usa otra persona. Prueba con otro.'
      : 'Ese nombre no está permitido. Prueba con otro.';
  }
  return 'No se pudo guardar. Revisa tu conexión e inténtalo otra vez.';
}

// Sets or changes the name shown in the ranking. With a name saved it collapses to "Juegas como X · Cambiar".
export function NameForm(props: { name: string; hint: string; onSave: (name: string) => Promise<void>; compact?: boolean; onEnterCode?: () => void }) {
  const [editing, setEditing] = createSignal(false);
  const [draft, setDraft] = createSignal(() => props.name);
  const [error, setError] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);
  const [taken, setTaken] = createSignal(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setTaken(false);
    setSaving(true);
    try {
      await props.onSave(draft());
      setEditing(false);
    } catch (failure) {
      setError(errorText(failure));
      setTaken(failure instanceof NameError && failure.reason === 'taken');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Show
      when={!props.name || editing()}
      fallback={
        <div class="flex items-center justify-between gap-3 rounded-xl bg-surface px-4 py-2.5 text-sm">
          <span class="min-w-0 truncate text-muted">
            Juegas como <b class="text-ink">{props.name}</b>
          </span>
          <button type="button" class="shrink-0 font-semibold text-accent" onClick={() => setEditing(true)}>
            Cambiar
          </button>
        </div>
      }
    >
      <form class={props.compact ? "flex flex-col gap-1" : "flex flex-col gap-2"} onSubmit={submit}>
        <Field>
          <FieldLabel class="sr-only">Tu nombre en el ranking</FieldLabel>
          <div class="flex gap-2">
            <Input
              class={props.compact ? 'h-9 flex-1 text-sm' : 'h-11 flex-1'}
              placeholder="Tu nombre"
              value={draft()}
              onValueChange={(value) => setDraft(value)}
              minlength={2}
              maxlength={16}
              required
              autocomplete="nickname"
              autocapitalize="words"
              autofocus={false}
            />
            <Button type="submit" class={props.compact ? 'push px-3 py-1.5 text-sm' : 'push px-4 py-2 text-sm'} disabled={saving()} ref={clicky()}>
              Guardar
            </Button>
          </div>
          <FieldDescription class={[error() ? 'text-danger' : 'text-muted', props.compact ? 'text-xs' : '']}>{error() ?? props.hint}</FieldDescription>
        </Field>
      </form>
      <Show when={props.onEnterCode && !props.name}>
        <button type="button" class="text-sm font-semibold text-accent" onClick={() => props.onEnterCode?.()}>
          Ya tengo un nombre
        </button>
      </Show>
      <Show when={props.onEnterCode && taken()}>
        <button type="button" class="text-sm font-semibold text-accent" onClick={() => props.onEnterCode?.()}>
          ¿Es tuyo? Ingresa tu código
        </button>
      </Show>
    </Show>
  );
}
