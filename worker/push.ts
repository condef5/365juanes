import type { D1Database } from '@cloudflare/workers-types';
import { dayNumber } from '../src/engine/day';
import {
  availableBalance,
  limaDayStartUtc,
  windowIndex,
  windowStartUtc,
} from '../src/engine/windows';
import { type PushPayload, type PushSubscriptionRow, sendWebPush, type VapidConfig } from './web-push';

export const NOTIFY_DEDUPE_GRACE_MS = 60_000;

export type SendWebPushFn = typeof sendWebPush;

/** True if this subscription already got a push for the window that opened at `openedAt`. */
export function alreadyNotifiedForWindow(lastNotifiedAt: number | null, openedAt: number): boolean {
  return lastNotifiedAt !== null && lastNotifiedAt >= openedAt - NOTIFY_DEDUPE_GRACE_MS;
}

export type AttemptSummaryRow = {
  status: string;
  createdAt: number;
};

/**
 * Decide whether a player gained new attempts at the current Lima window opening,
 * and build the notification message if so.
 * - Window 0 (00:00 Lima): brand-new daily challenge, always notifies.
 * - Windows 1 & 2 (08:00, 16:00 Lima): notifies only if the player has not emptied today's pot
 *   and actually received at least 1 new attempt (was not already at the held cap of 4).
 */
export function notificationForWindow(opts: {
  day: number;
  now: number;
  todayAttempts: readonly AttemptSummaryRow[];
}): PushPayload | null {
  const win = windowIndex(opts.now);
  if (win === 0) {
    return {
      title: `¡Nuevo reto #${opts.day}!`,
      body: 'Ya tienes 2 intentos nuevos en la olla de hoy.',
      url: '/',
      tag: `day-${opts.day}-w0`,
    };
  }

  if (opts.todayAttempts.some((a) => a.status === 'complete')) return null;

  const dayStart = limaDayStartUtc(opts.now);
  const openedAt = windowStartUtc(win, opts.now);
  const usedAt = opts.todayAttempts.map((a) => a.createdAt);
  const before = availableBalance(usedAt, openedAt - 1, dayStart);
  const after = availableBalance(usedAt, openedAt + 1, dayStart);
  const gained = after - before;
  if (gained <= 0) return null;

  return {
    title: after === 1 ? '¡Tienes 1 intento disponible!' : `¡Tienes ${after} intentos disponibles!`,
    body: `Se abrió una nueva ventana del reto #${opts.day}. ¡Vuelve a la mesa!`,
    url: '/',
    tag: `day-${opts.day}-w${win}`,
  };
}

export async function dispatchWindowNotifications(
  db: D1Database,
  vapid: VapidConfig,
  now = Date.now(),
  send: SendWebPushFn = sendWebPush,
): Promise<{ checked: number; sent: number; removed: number }> {
  const day = dayNumber(now);
  const win = windowIndex(now);
  const openedAt = windowStartUtc(win, now);

  const subs = (
    await db
      .prepare(
        `SELECT endpoint, player_id AS playerId, p256dh, auth, last_notified_at AS lastNotifiedAt
         FROM push_subscriptions`,
      )
      .all<PushSubscriptionRow & { playerId: string; lastNotifiedAt: number | null }>()
  ).results ?? [];

  if (subs.length === 0) return { checked: 0, sent: 0, removed: 0 };

  const attemptsByPlayer = new Map<string, AttemptSummaryRow[]>();
  if (win > 0) {
    const rows = (
      await db
        .prepare('SELECT player_id AS playerId, status, created_at AS createdAt FROM attempts WHERE day = ?')
        .bind(day)
        .all<{ playerId: string; status: string; createdAt: number }>()
    ).results ?? [];
    for (const row of rows) {
      const list = attemptsByPlayer.get(row.playerId) ?? [];
      list.push({ status: row.status, createdAt: row.createdAt });
      attemptsByPlayer.set(row.playerId, list);
    }
  }

  let sent = 0;
  let removed = 0;
  const BATCH = 15;

  for (let i = 0; i < subs.length; i += BATCH) {
    const chunk = subs.slice(i, i + BATCH);
    await Promise.all(
      chunk.map(async (sub) => {
        // Avoid double-notifying in the same window if cron retries.
        if (alreadyNotifiedForWindow(sub.lastNotifiedAt, openedAt)) return;
        const payload = notificationForWindow({
          day,
          now,
          todayAttempts: attemptsByPlayer.get(sub.playerId) ?? [],
        });
        if (!payload) return;
        try {
          const result = await send(sub, payload, vapid);
          if (result.ok) {
            sent += 1;
            await db
              .prepare('UPDATE push_subscriptions SET last_notified_at = ? WHERE endpoint = ?')
              .bind(now, sub.endpoint)
              .run();
          } else if (result.gone) {
            removed += 1;
            await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(sub.endpoint).run();
          }
        } catch {
          // Transient push network errors should not abort the rest of the batch.
        }
      }),
    );
  }

  return { checked: subs.length, sent, removed };
}
