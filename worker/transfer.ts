import { dayNumber } from '../src/engine/day';
import type { Stats } from '../src/storage';
import { statsFrom, type History } from '../src/storage';
import {
  afterFailedRedeem,
  generateCode,
  hashCode,
  hashIp,
  isLocked,
  normalizeCode,
  TRANSFER_TTL_MS,
  type TransferTry,
} from '../src/transfer';

type Statement = {
  first: <T>(this: void) => Promise<T | null>;
  run: (this: void) => Promise<unknown>;
  all?: <T>(this: void) => Promise<{ results: T[] } | T[]>;
};

export type TransferDb = {
  prepare: (sql: string) => { bind: (...args: unknown[]) => Statement };
};

export type TodaySnapshot = {
  day: number;
  attempts: number;
  lastAttempt: number;
  eaten: number;
  bestCombo: number;
  status: 'complete' | 'blocked' | null;
  usedAt?: number[];
  usedNumbers?: number[];
};

export type PlayerStats = Stats & { today: TodaySnapshot; history: History; freeBest?: number };

export type TransferIssue = { code: string; expiresAt: number };
export type TransferRedeem = { playerId: string; name: string; today: TodaySnapshot; history: History; freeBest?: number };

const GET_PLAYER = 'SELECT player_id AS playerId, name, name_key AS nameKey FROM players WHERE player_id = ?';
const DELETE_CODE = 'DELETE FROM transfer_codes WHERE player_id = ?';
const INSERT_CODE = 'INSERT INTO transfer_codes (player_id, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)';
const GET_BY_HASH =
  'SELECT c.player_id AS playerId, c.expires_at AS expiresAt, p.name FROM transfer_codes c JOIN players p ON p.player_id = c.player_id WHERE c.code_hash = ?';
const GET_TRY =
  'SELECT failures, window_start AS windowStart, locked_until AS lockedUntil FROM transfer_tries WHERE ip_hash = ?';
const UPSERT_TRY = `INSERT INTO transfer_tries (ip_hash, failures, window_start, locked_until) VALUES (?, ?, ?, ?)
  ON CONFLICT (ip_hash) DO UPDATE SET failures = excluded.failures, window_start = excluded.window_start, locked_until = excluded.locked_until`;
const DELETE_TRY = 'DELETE FROM transfer_tries WHERE ip_hash = ?';
const DAY_ATTEMPTS =
  'SELECT eaten, best_combo AS bestCombo, status, attempt, created_at AS createdAt FROM attempts WHERE player_id = ? AND day = ? ORDER BY eaten DESC, best_combo DESC';
const ALL_ATTEMPTS =
  'SELECT day, eaten, best_combo AS bestCombo, status, attempt, created_at AS createdAt FROM attempts WHERE player_id = ? ORDER BY day, eaten DESC, best_combo DESC';
const GET_FREE_BEST = 'SELECT eaten FROM free_best WHERE player_id = ?';

export function todayFromRows(
  rows: {
    eaten: number;
    bestCombo: number;
    status: 'complete' | 'blocked';
    attempt?: number;
    createdAt?: number;
  }[],
  day: number,
): TodaySnapshot {
  if (!rows.length) return { day, attempts: 0, lastAttempt: 0, eaten: 0, bestCombo: 0, status: null, usedAt: [], usedNumbers: [] };
  const best = rows[0]!;
  const status = rows.some((r) => r.status === 'complete') ? 'complete' : 'blocked';
  const lastAttempt = Math.max(0, ...rows.map((row) => (typeof row.attempt === 'number' ? row.attempt : 0)));
  const ordered = rows.slice().sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0));
  const usedAt = ordered
    .map((row) => row.createdAt)
    .filter((at): at is number => typeof at === 'number' && Number.isFinite(at));
  const usedNumbers = ordered
    .map((row) => row.attempt)
    .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0);
  return {
    day,
    attempts: rows.length,
    lastAttempt: lastAttempt || rows.length,
    eaten: best.eaten,
    bestCombo: best.bestCombo,
    status,
    usedAt,
    usedNumbers,
  };
}

export function historyFromRows(
  rows: { day: number; eaten: number; bestCombo: number; status: 'complete' | 'blocked' }[],
): History {
  const history: History = {};
  for (const row of rows) {
    const current = history[row.day];
    if (!current) {
      history[row.day] = {
        eaten: row.eaten,
        bestCombo: row.bestCombo,
        attempts: 1,
        submitted: 1,
        status: row.status,
      };
      continue;
    }
    current.attempts += 1;
    current.submitted += 1;
    if (row.eaten > current.eaten || (row.eaten === current.eaten && row.bestCombo > current.bestCombo)) {
      current.eaten = row.eaten;
      current.bestCombo = row.bestCombo;
    }
    if (row.status === 'complete') current.status = 'complete';
  }
  return history;
}

async function allFromD1<T>(db: TransferDb, sql: string, ...args: unknown[]): Promise<T[]> {
  const stmt = db.prepare(sql).bind(...args) as {
    first: <R>() => Promise<R | null>;
    run: () => Promise<unknown>;
    all?: () => Promise<{ results: T[] } | T[]>;
  };
  if (typeof stmt.all === 'function') {
    const result = await stmt.all();
    return Array.isArray(result) ? result : (result.results ?? []);
  }
  // Fallback isn't used: both D1 and the test shim expose all().
  return [];
}

export async function issueCode(db: TransferDb, playerId: string, now = Date.now()): Promise<
  { ok: true; code: string; expiresAt: number } | { ok: false; error: string; status: number }
> {
  const player = await db.prepare(GET_PLAYER).bind(playerId).first<{ playerId: string; name: string; nameKey: string }>();
  if (!player || player.nameKey.startsWith('released:')) {
    return { ok: false, error: 'unknown player', status: 404 };
  }
  const expiresAt = now + TRANSFER_TTL_MS;
  let code = generateCode();
  let hash = await hashCode(code);
  for (let i = 0; i < 5; i++) {
    try {
      await db.prepare(DELETE_CODE).bind(playerId).run();
      await db.prepare(INSERT_CODE).bind(playerId, hash, expiresAt, now).run();
      return { ok: true, code, expiresAt };
    } catch (error) {
      if (!String(error).includes('UNIQUE')) throw error;
      code = generateCode();
      hash = await hashCode(code);
    }
  }
  return { ok: false, error: 'could not issue code', status: 500 };
}

export async function redeemCode(
  db: TransferDb,
  raw: unknown,
  ip: string,
  now = Date.now(),
  today = dayNumber(now),
): Promise<({ ok: true } & TransferRedeem) | { ok: false; error: string; status: number }> {
  const ipHash = await hashIp(ip);
  const tryRow = await db.prepare(GET_TRY).bind(ipHash).first<TransferTry>();
  if (isLocked(tryRow, now)) return { ok: false, error: 'too many attempts', status: 429 };

  const code = normalizeCode(raw);
  const fail = async (error: string, status: number) => {
    const next = afterFailedRedeem(tryRow, now);
    await db.prepare(UPSERT_TRY).bind(ipHash, next.failures, next.windowStart, next.lockedUntil).run();
    return { ok: false as const, error, status };
  };
  if (!code) return fail('invalid code', 400);

  const row = await db
    .prepare(GET_BY_HASH)
    .bind(await hashCode(code))
    .first<{ playerId: string; expiresAt: number; name: string }>();
  if (!row) return fail('invalid code', 404);
  if (row.expiresAt <= now) {
    await db.prepare(DELETE_CODE).bind(row.playerId).run();
    return fail('expired code', 410);
  }

  await db.prepare(DELETE_CODE).bind(row.playerId).run();
  await db.prepare(DELETE_TRY).bind(ipHash).run();
  const stats = await loadStats(db, row.playerId, today);
  const todaySnap = stats?.today ?? { day: today, attempts: 0, lastAttempt: 0, eaten: 0, bestCombo: 0, status: null, usedAt: [], usedNumbers: [] };
  return {
    ok: true,
    playerId: row.playerId,
    name: row.name,
    today: todaySnap,
    history: stats?.history ?? {},
    ...(stats?.freeBest !== undefined ? { freeBest: stats.freeBest } : {}),
  };
}

export async function loadStats(db: TransferDb, playerId: string, today: number): Promise<PlayerStats | null> {
  const player = await db.prepare(GET_PLAYER).bind(playerId).first<{ playerId: string }>();
  if (!player) return null;
  const rows = await allFromD1<{
    day: number;
    eaten: number;
    bestCombo: number;
    status: 'complete' | 'blocked';
    attempt?: number;
    createdAt?: number;
  }>(db, ALL_ATTEMPTS, playerId);
  const history = historyFromRows(rows);
  const todaySnap = todayFromRows(rows.filter((r) => r.day === today), today);
  let freeBest: number | undefined;
  try {
    const row = await db.prepare(GET_FREE_BEST).bind(playerId).first<{ eaten: number }>();
    if (row && typeof row.eaten === 'number') freeBest = row.eaten;
  } catch {
    // Older test DBs without the free_mode migration simply omit freeBest.
  }
  return {
    ...statsFrom(history, today),
    today: todaySnap,
    history,
    ...(freeBest !== undefined ? { freeBest } : {}),
  };
}

