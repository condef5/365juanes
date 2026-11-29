// Pure Web Crypto Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID ES256).
// Zero Node/Bun APIs so it runs natively inside Cloudflare Workers.

export type PushSubscriptionRow = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
};

/** Keep a missed attempt-window alert until later in the same 8-hour window, not into the next one. */
export const PUSH_TTL_SECONDS = 4 * 3600;

const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function concat(...chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function utf8(text: string): Uint8Array<ArrayBuffer> {
  const encoded = encoder.encode(text);
  const out = new Uint8Array(encoded.length);
  out.set(encoded);
  return out;
}

/** Generate a fresh VAPID P-256 keypair in standard Web Push base64url raw format. */
export async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const rawPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwkPrivate = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  if (!jwkPrivate.d) throw new Error('missing private key scalar');
  return {
    publicKey: toBase64Url(rawPublic),
    privateKey: jwkPrivate.d,
  };
}

/** Build the RFC 8292 `Authorization: vapid t=..., k=...` header for a push endpoint. */
export async function buildVapidAuthHeader(
  endpoint: string,
  vapid: VapidConfig,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string> {
  const publicBytes = fromBase64Url(vapid.publicKey);
  if (publicBytes.length !== 65 || publicBytes[0] !== 0x04) {
    throw new Error('invalid VAPID public key');
  }
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x: toBase64Url(publicBytes.subarray(1, 33)),
    y: toBase64Url(publicBytes.subarray(33, 65)),
    d: vapid.privateKey,
    ext: true,
  };
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );

  const header = toBase64Url(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = toBase64Url(
    utf8(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: nowSec + 12 * 3600,
        sub: vapid.subject,
      }),
    ),
  );
  const signingInput = `${header}.${claims}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, utf8(signingInput)),
  );
  const jwt = `${signingInput}.${toBase64Url(signature)}`;
  return `vapid t=${jwt}, k=${vapid.publicKey}`;
}

/** Encrypt a UTF-8 push payload per RFC 8291 (`aes128gcm`). */
export async function encryptPushPayload(
  plaintext: string,
  p256dh: string,
  auth: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const userPublicBytes = fromBase64Url(p256dh);
  const authSecret = fromBase64Url(auth);
  if (userPublicBytes.length !== 65 || userPublicBytes[0] !== 0x04) {
    throw new Error('invalid subscriber p256dh key');
  }
  if (authSecret.length !== 16) {
    throw new Error('invalid subscriber auth secret');
  }

  const ephemeral = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  )) as CryptoKeyPair;
  const serverPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  const userPublicKey = await crypto.subtle.importKey(
    'raw',
    userPublicBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: userPublicKey }, ephemeral.privateKey, 256),
  );
  const ecdhKey = await crypto.subtle.importKey('raw', ecdhSecret, 'HKDF', false, ['deriveBits']);
  const keyInfo = concat(utf8('WebPush: info\0'), userPublicBytes, serverPublicBytes);
  const ikm = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: keyInfo },
      ecdhKey,
      256,
    ),
  );

  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);

  const ikmKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const cekBytes = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info: utf8('Content-Encoding: aes128gcm\0') },
      ikmKey,
      128,
    ),
  );
  const nonce = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info: utf8('Content-Encoding: nonce\0') },
      ikmKey,
      96,
    ),
  );

  const aesKey = await crypto.subtle.importKey('raw', cekBytes, 'AES-GCM', false, ['encrypt']);
  const padded = concat(utf8(plaintext), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, padded),
  );

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  const header = concat(salt, rs, new Uint8Array([serverPublicBytes.length]), serverPublicBytes);
  return concat(header, ciphertext);
}

export async function sendWebPush(
  subscription: PushSubscriptionRow,
  payload: PushPayload,
  vapid: VapidConfig,
): Promise<{ ok: boolean; status: number; gone: boolean }> {
  const [authorization, body] = await Promise.all([
    buildVapidAuthHeader(subscription.endpoint, vapid),
    encryptPushPayload(JSON.stringify(payload), subscription.p256dh, subscription.auth),
  ]);

  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(PUSH_TTL_SECONDS),
      Urgency: 'normal',
    },
    body,
  });

  return {
    ok: response.ok,
    status: response.status,
    gone: response.status === 404 || response.status === 410,
  };
}
