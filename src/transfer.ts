/** Transfer codes let a player continue on another device under the same player_id. */

export const TRANSFER_TTL_MS = 15 * 60 * 1000;
export const REDEEM_WINDOW_MS = 15 * 60 * 1000;
export const REDEEM_MAX_FAILURES = 5;
export const REDEEM_LOCK_MS = 15 * 60 * 1000;

// No 0/O, 1/I/L, 5/S — hard to read aloud or type from a second phone.
const LETTERS = 'ABCDEFGHJKMNPQRTUVWXY';
const MIXED = 'ABCDEFGHJKMNPQRTUVWXY2346789';

export type TransferTry = { failures: number; windowStart: number; lockedUntil: number };

export function pickChars(alphabet: string, count: number, bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < count; i++) out += alphabet[bytes[i]! % alphabet.length];
  return out;
}

export function generateCode(randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return `${pickChars(LETTERS, 4, randomBytes(4))}-${pickChars(MIXED, 4, randomBytes(4))}`;
}

/** Uppercases, strips punctuation, and reinserts the dash. Null if the shape or alphabet is wrong. */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (compact.length !== 8) return null;
  for (let i = 0; i < 8; i++) {
    const alphabet = i < 4 ? LETTERS : MIXED;
    if (!alphabet.includes(compact[i]!)) return null;
  }
  return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const hashCode = (code: string) => sha256Hex(code);
export const hashIp = (ip: string) => sha256Hex(`transfer-ip:${ip}`);

export function isLocked(tryRow: TransferTry | null, now: number): boolean {
  return !!tryRow && tryRow.lockedUntil > now;
}

/** Count a failed redeem inside the current window; lock after REDEEM_MAX_FAILURES. */
export function afterFailedRedeem(tryRow: TransferTry | null, now: number): TransferTry {
  const inWindow = tryRow && now - tryRow.windowStart < REDEEM_WINDOW_MS;
  const base = inWindow ? tryRow : { failures: 0, windowStart: now, lockedUntil: 0 };
  if (base.lockedUntil > now) return base;
  const failures = base.failures + 1;
  return {
    failures,
    windowStart: base.windowStart,
    lockedUntil: failures >= REDEEM_MAX_FAILURES ? now + REDEEM_LOCK_MS : 0,
  };
}

export function transferUrl(origin: string, code: string): string {
  return `${origin.replace(/\/$/, '')}/?transfer=${encodeURIComponent(code)}`;
}
