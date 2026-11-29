import { describe, expect, test } from 'bun:test';
import { dayStartUtc } from './engine/day';
import { WINDOW_MS } from './engine/windows';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { detectPlatform, shouldShowPushNotification } from './pwa';
import {
  alreadyNotifiedForWindow,
  dispatchWindowNotifications,
  notificationForWindow,
  NOTIFY_DEDUPE_GRACE_MS,
} from '../worker/push';
import {
  buildVapidAuthHeader,
  encryptPushPayload,
  fromBase64Url,
  generateVapidKeys,
  PUSH_TTL_SECONDS,
  toBase64Url,
  type PushPayload,
  type PushSubscriptionRow,
  type VapidConfig,
} from '../worker/web-push';

describe('web-push crypto', () => {
  test('buildVapidAuthHeader produces a valid ES256 JWT verifiable with the public key', async () => {
    const keys = await generateVapidKeys();
    const header = await buildVapidAuthHeader(
      'https://web.push.apple.com/Q12345',
      { ...keys, subject: 'mailto:hola@tingo.pe' },
      1_700_000_000,
    );
    const match = header.match(/^vapid t=([^,]+), k=(.+)$/);
    expect(match).not.toBeNull();
    const [, jwt, pub] = match!;
    expect(pub).toBe(keys.publicKey);

    const [encodedHeader, encodedClaims, encodedSig] = jwt!.split('.');
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(encodedClaims!))) as {
      aud: string;
      exp: number;
      sub: string;
    };
    expect(claims.aud).toBe('https://web.push.apple.com');
    expect(claims.sub).toBe('mailto:hola@tingo.pe');
    expect(claims.exp).toBe(1_700_000_000 + 12 * 3600);

    const verifyKey = await crypto.subtle.importKey(
      'raw',
      fromBase64Url(keys.publicKey),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyKey,
      fromBase64Url(encodedSig!),
      new TextEncoder().encode(`${encodedHeader}.${encodedClaims}`),
    );
    expect(valid).toBe(true);
  });

  test('encryptPushPayload round-trips RFC 8291 aes128gcm decryption', async () => {
    const subscriber = (await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits'],
    )) as CryptoKeyPair;
    const subscriberPub = new Uint8Array(await crypto.subtle.exportKey('raw', subscriber.publicKey));
    const authSecret = new Uint8Array(16);
    crypto.getRandomValues(authSecret);

    const original = JSON.stringify({ title: '¡Tienes 2 intentos!', body: 'Vuelve a la mesa.' });
    const encrypted = await encryptPushPayload(original, toBase64Url(subscriberPub), toBase64Url(authSecret));

    // Parse RFC 8188 header: 16B salt | 4B rs | 1B idlen (65) | 65B ephemeral pubkey | ciphertext
    const salt = encrypted.slice(0, 16);
    const rs = new DataView(encrypted.buffer, encrypted.byteOffset + 16, 4).getUint32(0, false);
    const idLen = encrypted[20]!;
    const serverPub = encrypted.slice(21, 21 + idLen);
    const ciphertext = encrypted.slice(21 + idLen);
    expect(rs).toBe(4096);
    expect(idLen).toBe(65);

    const serverPubKey = await crypto.subtle.importKey(
      'raw',
      serverPub,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const ecdhSecret = new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'ECDH', public: serverPubKey }, subscriber.privateKey, 256),
    );
    const ecdhKey = await crypto.subtle.importKey('raw', ecdhSecret, 'HKDF', false, ['deriveBits']);
    const prefix = new TextEncoder().encode('WebPush: info\0');
    const info = new Uint8Array(prefix.length + subscriberPub.length + serverPub.length);
    info.set(prefix, 0);
    info.set(subscriberPub, prefix.length);
    info.set(serverPub, prefix.length + subscriberPub.length);

    const ikm = new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: authSecret, info }, ecdhKey, 256),
    );
    const ikmKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    const cek = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode('Content-Encoding: aes128gcm\0') },
        ikmKey,
        128,
      ),
    );
    const nonce = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode('Content-Encoding: nonce\0') },
        ikmKey,
        96,
      ),
    );
    const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
    const decrypted = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext));
    expect(decrypted[decrypted.length - 1]).toBe(0x02);
    expect(new TextDecoder().decode(decrypted.slice(0, -1))).toBe(original);
  });
});

describe('notificationForWindow', () => {
  const day = 5;
  const start = dayStartUtc(day);

  test('always notifies at window 0 (00:00 Lima) for the new daily challenge', () => {
    const payload = notificationForWindow({ day, now: start + 5_000, todayAttempts: [] });
    expect(payload?.title).toBe(`¡Nuevo reto #${day}!`);
    expect(payload?.body).toBe('2 intentos frescos. ¡A la olla!');
  });

  test('skips window 1/2 if player already emptied the pot today', () => {
    const payload = notificationForWindow({
      day,
      now: start + WINDOW_MS + 5_000,
      todayAttempts: [{ status: 'complete', createdAt: start + 1_000 }],
    });
    expect(payload).toBeNull();
  });

  test('skips window 2 if player was already at the held cap of 4', () => {
    const payload = notificationForWindow({
      day,
      now: start + 2 * WINDOW_MS + 5_000,
      todayAttempts: [],
    });
    expect(payload).toBeNull();
  });

  test('notifies at window 2 when player spent attempts and receives new ones', () => {
    const payload = notificationForWindow({
      day,
      now: start + 2 * WINDOW_MS + 5_000,
      todayAttempts: [
        { status: 'blocked', createdAt: start + 10_000 },
        { status: 'blocked', createdAt: start + 20_000 },
      ],
    });
    expect(payload?.title).toBe('¡Tienes 4 intentos!');
    expect(payload?.body).toBe('¡Vuelve a la mesa!');
  });
});

describe('detectPlatform', () => {
  test('recognizes iPhone Safari, iOS Chrome, in-app browsers, iPadOS and Android', () => {
    const iphoneSafari =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    expect(detectPlatform(iphoneSafari, false, 5)).toEqual({
      isIos: true,
      isIosChrome: false,
      isIosNonSafari: false,
      isInAppBrowser: false,
      standalone: false,
    });

    const iphoneIg = `${iphoneSafari} Instagram 300.0`;
    expect(detectPlatform(iphoneIg, false, 5).isInAppBrowser).toBe(true);

    const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    expect(detectPlatform(ipad, false, 5).isIos).toBe(true);
    expect(detectPlatform(ipad, false, 0).isIos).toBe(false);

    const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/128.0.0.0 Mobile Safari/537.36';
    expect(detectPlatform(android, false, 5)).toEqual({
      isIos: false,
      isIosChrome: false,
      isIosNonSafari: false,
      isInAppBrowser: false,
      standalone: false,
    });

    const iphoneChrome =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/128.0.0.0 Mobile/15E148 Safari/604.1';
    expect(detectPlatform(iphoneChrome, false, 5)).toMatchObject({
      isIos: true,
      isIosChrome: true,
      isIosNonSafari: true,
      isInAppBrowser: false,
    });
    const iphoneFirefox =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/128.0 Mobile/15E148 Safari/605.1.15';
    expect(detectPlatform(iphoneFirefox, false, 5).isIosNonSafari).toBe(true);
  });
});

test('a visible game window suppresses the banner; a background one does not', () => {
  expect(shouldShowPushNotification([])).toBe(true);
  expect(shouldShowPushNotification([{ visibilityState: 'hidden' }])).toBe(true);
  expect(shouldShowPushNotification([{ visibilityState: 'visible' }])).toBe(false);
  expect(
    shouldShowPushNotification([{ visibilityState: 'hidden' }, { visibilityState: 'visible' }]),
  ).toBe(false);
});

test('alreadyNotifiedForWindow ignores a previous window and a just-opened retry', () => {
  const openedAt = 1_700_000_000_000;
  expect(alreadyNotifiedForWindow(null, openedAt)).toBe(false);
  expect(alreadyNotifiedForWindow(openedAt - NOTIFY_DEDUPE_GRACE_MS - 1, openedAt)).toBe(false);
  expect(alreadyNotifiedForWindow(openedAt - NOTIFY_DEDUPE_GRACE_MS, openedAt)).toBe(true);
  expect(alreadyNotifiedForWindow(openedAt + 5_000, openedAt)).toBe(true);
});

test('push TTL covers several hours of the same window', () => {
  expect(PUSH_TTL_SECONDS).toBe(4 * 3600);
  expect(PUSH_TTL_SECONDS).toBeLessThan(8 * 3600);
});

describe('notificationForWindow window 1', () => {
  const day = 5;
  const start = dayStartUtc(day);
  const midMorning = start + WINDOW_MS + 5_000;

  test('notifies at 08:00 Lima when the player still had unused attempts and received more', () => {
    const payload = notificationForWindow({ day, now: midMorning, todayAttempts: [] });
    expect(payload?.title).toBe('¡Tienes 4 intentos!');
    expect(payload?.tag).toBe(`day-${day}-w1`);
  });

  test('notifies at 08:00 Lima when the player spent the first two and receives two more', () => {
    const payload = notificationForWindow({
      day,
      now: midMorning,
      todayAttempts: [
        { status: 'blocked', createdAt: start + 10_000 },
        { status: 'blocked', createdAt: start + 20_000 },
      ],
    });
    expect(payload?.title).toBe('¡Tienes 2 intentos!');
  });
});

describe('dispatchWindowNotifications', () => {
  const schema =
    readFileSync(join(dirname(import.meta.path), '../migrations/0001_init.sql'), 'utf8') +
    '\n' +
    readFileSync(join(dirname(import.meta.path), '../migrations/0006_push_subscriptions.sql'), 'utf8');

  function open() {
    const db = new Database(':memory:');
    db.exec(schema);
    return db;
  }

  function exec(db: Database, sql: string, values: (string | number | null)[] = []) {
    return {
      first: async () => (db.query(sql).get(...values) ?? null) as never,
      run: async () => {
        db.run(sql, values);
        return { success: true };
      },
      all: async () => ({ results: db.query(sql).all(...values) }),
    };
  }

  function d1(db: Database) {
    return {
      prepare(sql: string) {
        return {
          ...exec(db, sql),
          bind(...args: unknown[]) {
            return exec(db, sql, args as (string | number | null)[]);
          },
        };
      },
    };
  }

  const vapid: VapidConfig = { publicKey: 'test', privateKey: 'test', subject: 'mailto:hola@tingo.pe' };
  const day = 5;
  const start = dayStartUtc(day);

  function addPlayer(db: Database, playerId: string) {
    db.run('INSERT OR IGNORE INTO players (player_id, name, name_key, last_seen) VALUES (?, ?, ?, ?)', [
      playerId,
      playerId,
      playerId,
      start,
    ]);
  }

  function addSub(db: Database, playerId: string, endpoint: string, lastNotifiedAt: number | null = null) {
    addPlayer(db, playerId);
    db.run(
      'INSERT INTO push_subscriptions (endpoint, player_id, p256dh, auth, created_at, last_notified_at) VALUES (?, ?, ?, ?, ?, ?)',
      [endpoint, playerId, 'p256', 'auth', start, lastNotifiedAt],
    );
  }

  test('sends at midnight, skips a retry in the same window, and drops a 410 subscription', async () => {
    const db = open();
    addSub(db, 'player-keep000000000000000000000001', 'https://push.example/ok');
    addSub(db, 'player-gone000000000000000000000001', 'https://push.example/gone');
    addSub(db, 'player-already00000000000000000001', 'https://push.example/done', start + 1_000);

    const sentTo: string[] = [];
    const send = async (sub: PushSubscriptionRow, _payload: PushPayload) => {
      sentTo.push(sub.endpoint);
      if (sub.endpoint.endsWith('/gone')) return { ok: false, status: 410, gone: true };
      return { ok: true, status: 201, gone: false };
    };

    const first = await dispatchWindowNotifications(d1(db) as never, vapid, start + 5_000, send);
    expect(first).toEqual({ checked: 3, sent: 1, removed: 1 });
    expect(sentTo.sort()).toEqual(['https://push.example/gone', 'https://push.example/ok']);
    const remaining = db.query('SELECT endpoint, last_notified_at AS at FROM push_subscriptions ORDER BY endpoint').all() as {
      endpoint: string;
      at: number | null;
    }[];
    expect(remaining.map((r) => r.endpoint)).toEqual(['https://push.example/done', 'https://push.example/ok']);
    expect(remaining[1]?.at).toBe(start + 5_000);

    sentTo.length = 0;
    const retry = await dispatchWindowNotifications(d1(db) as never, vapid, start + 30_000, send);
    expect(retry).toEqual({ checked: 2, sent: 0, removed: 0 });
    expect(sentTo).toEqual([]);
  });

  test('does not notify a player who already emptied the pot when the 16:00 window opens', async () => {
    const db = open();
    addSub(db, 'player-done000000000000000000000001', 'https://push.example/done');
    db.run(
      `INSERT INTO attempts (player_id, day, attempt, eaten, best_combo, status, city, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ['player-done000000000000000000000001', day, 1, 365, 4, 'complete', 'Lima', start + 1_000],
    );
    const sentTo: string[] = [];
    const send = async (sub: PushSubscriptionRow) => {
      sentTo.push(sub.endpoint);
      return { ok: true, status: 201, gone: false };
    };
    const result = await dispatchWindowNotifications(d1(db) as never, vapid, start + 2 * WINDOW_MS + 5_000, send);
    expect(result).toEqual({ checked: 1, sent: 0, removed: 0 });
    expect(sentTo).toEqual([]);
  });
});
