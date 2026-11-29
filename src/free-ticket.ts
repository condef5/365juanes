/** Start tickets and pacing rules so a scripted free run cannot walk onto the ranking. */

export const MIN_MS_PER_PLACE = 500;
export const FREE_PLAYER_HOUR_CAP = 30;
export const FREE_IP_HOUR_CAP = 60;
export const FREE_RATE_WINDOW_MS = 60 * 60 * 1000;
export const FREE_TICKET_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Only used by `wrangler dev` when DEV=1 and no secret is set. Production must set FREE_TICKET_SECRET. */
export const DEV_FREE_TICKET_SECRET = 'dev-only-free-ticket-secret';

export type UnrankedReason = 'no_ticket' | 'invalid_ticket' | 'expired' | 'mismatch' | 'too_fast' | 'rate_limited';

export type TicketPayload = { playerId: string; seed: number; issuedAt: number };

export type TicketVerdict =
  | { ranked: true; issuedAt: number }
  | { ranked: false; reason: UnrankedReason };

const PLAYER_ID = /^[\w-]{8,64}$/;

export const isPlayerId = (id: unknown): id is string => typeof id === 'string' && PLAYER_ID.test(id);

export function placedMoveCount(actions: readonly { type: string }[]): number {
  return actions.reduce((count, action) => count + (action.type === 'place' ? 1 : 0), 0);
}

export function minElapsedMs(actions: readonly { type: string }[]): number {
  return placedMoveCount(actions) * MIN_MS_PER_PLACE;
}

export function overHourCap(count: number, cap: number): boolean {
  return count >= cap;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

async function hmacHex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function issueTicket(payload: TicketPayload, secret: string): Promise<string> {
  const body = `${payload.playerId}.${payload.seed}.${payload.issuedAt}`;
  return `${body}.${await hmacHex(secret, body)}`;
}

export async function readTicket(ticket: string, secret: string): Promise<TicketPayload | null> {
  const lastDot = ticket.lastIndexOf('.');
  if (lastDot <= 0) return null;
  const body = ticket.slice(0, lastDot);
  const mac = ticket.slice(lastDot + 1);
  if (!timingSafeEqual(mac, await hmacHex(secret, body))) return null;
  const parts = body.split('.');
  if (parts.length !== 3) return null;
  const playerId = parts[0]!;
  const seed = Number(parts[1]);
  const issuedAt = Number(parts[2]);
  if (!isPlayerId(playerId)) return null;
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) return null;
  if (!Number.isInteger(issuedAt) || issuedAt <= 0) return null;
  return { playerId, seed, issuedAt };
}

export function ticketVerdict(input: {
  ticket: string | undefined;
  payload: TicketPayload | null;
  playerId: string;
  seed: number;
  actions: readonly { type: string }[];
  now: number;
}): TicketVerdict {
  if (!input.ticket) return { ranked: false, reason: 'no_ticket' };
  if (!input.payload) return { ranked: false, reason: 'invalid_ticket' };
  if (input.payload.playerId !== input.playerId || input.payload.seed !== input.seed) {
    return { ranked: false, reason: 'mismatch' };
  }
  const age = input.now - input.payload.issuedAt;
  if (age < 0 || age > FREE_TICKET_TTL_MS) return { ranked: false, reason: 'expired' };
  if (age < minElapsedMs(input.actions)) return { ranked: false, reason: 'too_fast' };
  return { ranked: true, issuedAt: input.payload.issuedAt };
}

/** Decide whether a finished free run may enter the ranking. Caps are checked first. */
export async function freeSubmitGate(input: {
  ticket: string | undefined;
  secret: string;
  playerId: string;
  seed: number;
  actions: readonly { type: string }[];
  now: number;
  playerCount: number;
  ipCount: number;
}): Promise<TicketVerdict> {
  if (overHourCap(input.playerCount, FREE_PLAYER_HOUR_CAP) || overHourCap(input.ipCount, FREE_IP_HOUR_CAP)) {
    return { ranked: false, reason: 'rate_limited' };
  }
  const payload = input.ticket ? await readTicket(input.ticket, input.secret) : null;
  return ticketVerdict({
    ticket: input.ticket,
    payload,
    playerId: input.playerId,
    seed: input.seed,
    actions: input.actions,
    now: input.now,
  });
}

export function ticketSecret(env: { FREE_TICKET_SECRET?: string; DEV?: string }): string | null {
  if (env.FREE_TICKET_SECRET) return env.FREE_TICKET_SECRET;
  if (env.DEV === '1') return DEV_FREE_TICKET_SECRET;
  return null;
}
