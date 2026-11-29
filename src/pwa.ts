import { createSignal, onSettled } from 'solid-js';
import { fetchPushConfig, removePushSubscription, savePushSubscription } from './api';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export type PlatformInfo = {
  isIos: boolean;
  isIosChrome: boolean;
  /** Chrome, Firefox, Edge and similar on iOS — Web Push only works after installing from Safari. */
  isIosNonSafari: boolean;
  isInAppBrowser: boolean;
  standalone: boolean;
};

export function detectPlatform(ua: string, standalone: boolean, maxTouchPoints = 0): PlatformInfo {
  const isIos = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  const isIosChrome = isIos && /CriOS/i.test(ua);
  const isIosNonSafari = isIos && /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\//i.test(ua);
  const isInAppBrowser = /FBAN|FBAV|Instagram|Line\/|TikTok|WhatsApp|Twitter/i.test(ua);
  return { isIos, isIosChrome, isIosNonSafari, isInAppBrowser, standalone };
}

/** Matches the service worker: suppress a banner when the game is already in the foreground. */
export function shouldShowPushNotification(clients: readonly { visibilityState?: string }[]): boolean {
  return !clients.some((client) => client.visibilityState === 'visible');
}

function readBrowserPlatform(): PlatformInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isIos: false, isIosChrome: false, isIosNonSafari: false, isInAppBrowser: false, standalone: false };
  }
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return detectPlatform(navigator.userAgent, standalone, navigator.maxTouchPoints ?? 0);
}

function urlBase64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export type EnablePushResult =
  | { status: 'subscribed' }
  | { status: 'ios-install' }
  | { status: 'denied' }
  | { status: 'unsupported' }
  | { status: 'unconfigured' }
  | { status: 'error' };

export function createPwa(getPlayerId: () => string) {
  const initial = readBrowserPlatform();
  const [standalone, setStandalone] = createSignal(initial.standalone);
  const [deferredPrompt, setDeferredPrompt] = createSignal<BeforeInstallPromptEvent | null>(null);
  const [serverEnabled, setServerEnabled] = createSignal<boolean | null>(null);
  const [publicKey, setPublicKey] = createSignal<string | null>(null);
  const [permission, setPermission] = createSignal<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );
  const [subscribed, setSubscribed] = createSignal(false);
  const [busy, setBusy] = createSignal(false);

  const isIos = () => initial.isIos;
  const isIosChrome = () => initial.isIosChrome;
  const isInAppBrowser = () => initial.isInAppBrowser;
  const needsIosInstall = () => initial.isIos && !standalone();
  const hasNativeInstallPrompt = () => deferredPrompt() !== null;
  const canInstall = () => !standalone() && (deferredPrompt() !== null || initial.isIos);
  const pushSupported = () =>
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  let swPromise: Promise<ServiceWorkerRegistration | null> | null = null;

  function ensureServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return Promise.resolve(null);
    if (!swPromise) {
      swPromise = navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then(() => navigator.serviceWorker.ready)
        .catch(() => null);
    }
    return swPromise;
  }

  async function ensureConfig(): Promise<{ enabled: boolean; publicKey: string | null }> {
    // Only reuse a successful "enabled" read. A 404, a timeout, or "not configured yet"
    // must not lock the prompt off for the rest of the session.
    if (serverEnabled() === true && publicKey()) {
      return { enabled: true, publicKey: publicKey() };
    }
    try {
      const cfg = await fetchPushConfig();
      setServerEnabled(cfg.enabled);
      setPublicKey(cfg.publicKey);
      return cfg;
    } catch {
      return { enabled: serverEnabled() === true, publicKey: publicKey() };
    }
  }

  async function syncExistingSubscription(playerId: string) {
    const reg = await ensureServiceWorker();
    if (!reg || !('pushManager' in reg)) return;
    const sub = await reg.pushManager.getSubscription().catch(() => null);
    if (!sub) {
      setSubscribed(false);
      return;
    }
    setSubscribed(true);
    const json = sub.toJSON();
    if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
      await savePushSubscription({
        playerId,
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      }).catch(() => {});
    }
  }

  onSettled(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    void ensureConfig();
    void syncExistingSubscription(getPlayerId());

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  });

  async function promptInstall(): Promise<'accepted' | 'dismissed' | 'ios-guide' | 'unsupported'> {
    if (needsIosInstall()) return 'ios-guide';
    const prompt = deferredPrompt();
    if (!prompt) return 'unsupported';
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
      setStandalone(true);
    }
    return choice.outcome;
  }

  async function enableNotifications(playerId = getPlayerId()): Promise<EnablePushResult> {
    if (needsIosInstall()) return { status: 'ios-install' };
    if (!pushSupported()) return { status: 'unsupported' };
    setBusy(true);
    try {
      const cfg = await ensureConfig();
      if (!cfg.enabled || !cfg.publicKey) return { status: 'unconfigured' };

      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') return { status: 'denied' };

      const reg = await ensureServiceWorker();
      if (!reg) return { status: 'unsupported' };

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToBytes(cfg.publicKey),
        });
      }
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return { status: 'error' };

      await savePushSubscription({
        playerId,
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      });
      setSubscribed(true);
      return { status: 'subscribed' };
    } catch {
      return { status: 'error' };
    } finally {
      setBusy(false);
    }
  }

  async function disableNotifications(): Promise<boolean> {
    setBusy(true);
    try {
      const reg = await ensureServiceWorker();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        await removePushSubscription(endpoint).catch(() => {});
      }
      setSubscribed(false);
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    standalone,
    isIos,
    isIosChrome,
    isIosNonSafari: () => initial.isIosNonSafari,
    isInAppBrowser,
    needsIosInstall,
    hasNativeInstallPrompt,
    canInstall,
    pushSupported,
    serverEnabled,
    permission,
    subscribed,
    busy,
    promptInstall,
    enableNotifications,
    disableNotifications,
    resyncPlayer: syncExistingSubscription,
  };
}

export type PwaController = ReturnType<typeof createPwa>;
