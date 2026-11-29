import {
  FREE_RATE_WINDOW_MS,
  type UnrankedReason,
  freeSubmitGate,
  isPlayerId,
  issueTicket,
  ticketSecret,
} from '../src/free-ticket';
import { hashIp } from '../src/transfer';

export type FreeLimitDb = {
  prepare(sql: string): {
    bind(...args: unknown[]): {
      first<T>(col?: string): Promise<T | null>;
      run(): Promise<unknown>;
    };
  };
};

export type FreeScoreEnv = { DB: FreeLimitDb; DEV?: string; FREE_TICKET_SECRET?: string };

const COUNT_WINDOW =
  'SELECT COUNT(*) AS n FROM free_submits WHERE kind = ? AND key_hash = ? AND submitted_at > ?';
const INSERT_SUBMIT = 'INSERT INTO free_submits (kind, key_hash, submitted_at) VALUES (?, ?, ?)';
const PURGE = 'DELETE FROM free_submits WHERE submitted_at <= ?';

export async function countRecentSubmits(db: FreeLimitDb, kind: 'player' | 'ip', keyHash: string, now: number): Promise<number> {
  const row = await db.prepare(COUNT_WINDOW).bind(kind, keyHash, now - FREE_RATE_WINDOW_MS).first<{ n: number }>();
  return Number(row?.n ?? 0);
}

export async function recordFreeSubmit(
  db: FreeLimitDb,
  playerId: string,
  ipHash: string,
  now: number,
): Promise<void> {
  await db.prepare(PURGE).bind(now - FREE_RATE_WINDOW_MS).run();
  await db.prepare(INSERT_SUBMIT).bind('player', playerId, now).run();
  await db.prepare(INSERT_SUBMIT).bind('ip', ipHash, now).run();
}

export async function issueFreeStart(
  env: FreeScoreEnv,
  playerId: unknown,
  seed: unknown,
  now: number,
): Promise<{ ok: true; ticket: string; issuedAt: number } | { ok: false; status: number; error: string }> {
  const secret = ticketSecret(env);
  if (!secret) return { ok: false, status: 503, error: 'unavailable' };
  if (!isPlayerId(playerId)) return { ok: false, status: 400, error: 'invalid player' };
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) {
    return { ok: false, status: 400, error: 'invalid seed' };
  }
  const ticket = await issueTicket({ playerId, seed, issuedAt: now }, secret);
  return { ok: true, ticket, issuedAt: now };
}

export async function gateFinishedFreeSubmit(
  env: FreeScoreEnv,
  input: { playerId: string; seed: number; ticket: string | undefined; actions: readonly { type: string }[]; ip: string; now: number },
): Promise<{ ranked: true } | { ranked: false; reason: UnrankedReason } | { error: 'unavailable'; status: 503 }> {
  const secret = ticketSecret(env);
  if (!secret) return { error: 'unavailable', status: 503 };
  const ipHash = await hashIp(input.ip);
  const [playerCount, ipCount] = await Promise.all([
    countRecentSubmits(env.DB, 'player', input.playerId, input.now),
    countRecentSubmits(env.DB, 'ip', ipHash, input.now),
  ]);
  const verdict = await freeSubmitGate({
    ticket: input.ticket,
    secret,
    playerId: input.playerId,
    seed: input.seed,
    actions: input.actions,
    now: input.now,
    playerCount,
    ipCount,
  });
  await recordFreeSubmit(env.DB, input.playerId, ipHash, input.now);
  return verdict.ranked ? { ranked: true } : { ranked: false, reason: verdict.reason };
}
