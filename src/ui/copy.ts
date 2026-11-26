// navigator.clipboard only exists on https; the textarea fallback also works on plain http.
export async function copyText(text: string): Promise<boolean> {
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
