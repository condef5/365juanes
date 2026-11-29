import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ATTEMPTS_PER_DAY } from './engine/attempts';
import { statsFrom } from './storage';
import {
  afterFailedRedeem,
  generateCode,
  hashCode,
  hashIp,
  isLocked,
  normalizeCode,
  REDEEM_LOCK_MS,
  REDEEM_MAX_FAILURES,
  TRANSFER_TTL_MS,
} from './transfer';
import { HALL, LAST_ATTEMPT, TOP } from '../worker/ranking';
import { issueCode, loadStats, redeemCode, type TransferDb } from '../worker/transfer';

const schema =
  readFileSync(join(dirname(import.meta.path), '../migrations/0001_init.sql'), 'utf8') +
  '\n' +
  readFileSync(join(dirname(import.meta.path), '../migrations/0002_transfer.sql'), 'utf8');

function open() {
  const db = new Database(':memory:');
  db.exec(schema);
  return db;
}

function d1(db: Database): TransferDb {
  return {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          const values = args as (string | number | null)[];
          return {
            first: async () => (db.query(sql).get(...values) ?? null) as never,
            run: async () => {
              db.run(sql, values);
              return { success: true };
            },
            all: async () => ({ results: db.query(sql).all(...values) }),
          };
        },
      };
    },
  } as TransferDb;
}

function addPlayer(db: Database, id: string, name: string, lastSeen = 1) {
  db.run('INSERT INTO players (player_id, name, name_key, last_seen) VALUES (?, ?, ?, ?)', [
    id,
    name,
    name.toLowerCase().replace(/[^a-z0-9]/g, ''),
    lastSeen,
  ]);
}

function addAttempt(
  db: Database,
  id: string,
  day: number,
  attempt: number,
  eaten: number,
  combo: number,
  status: 'complete' | 'blocked' = 'blocked',
) {
  db.run(
    `INSERT INTO attempts (player_id, day, attempt, eaten, best_combo, status, city, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, day, attempt, eaten, combo, status, 'Lima', attempt * 100],
  );
}

test('codes are 4 letters, a dash, then 4 unambiguous characters', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 80; i++) {
    const code = generateCode();
    expect(normalizeCode(code)).toBe(code);
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRTUVWXY]{4}-[ABCDEFGHJKMNPQRTUVWXY2346789]{4}$/);
    expect(code).not.toMatch(/[01ILO5S]/);
    seen.add(code);
  }
  expect(seen.size).toBe(80);
});

test('normalize accepts lowercase, spaces, and a missing dash', () => {
  expect(normalizeCode('juan-7k2p')).toBe('JUAN-7K2P');
  expect(normalizeCode('  juan 7k2p ')).toBe('JUAN-7K2P');
  expect(normalizeCode('JUAN7K2P')).toBe('JUAN-7K2P');
  expect(normalizeCode('JUAN-7K2')).toBeNull();
  expect(normalizeCode('JUAN-0K2P')).toBeNull();
  expect(normalizeCode('')).toBeNull();
});

test('only a hash of the code is stored, never the plaintext', async () => {
  const db = open();
  addPlayer(db, 'p1', 'Camila');
  const issued = await issueCode(d1(db), 'p1', 1_000);
  expect(issued.ok).toBe(true);
  if (!issued.ok) return;
  expect(issued.code).toMatch(/^[A-Z]{4}-[A-Z0-9]{4}$/);
  const row = db.query('SELECT code_hash AS hash, expires_at AS expiresAt FROM transfer_codes').get() as {
    hash: string;
    expiresAt: number;
  };
  expect(row.hash).toBe(await hashCode(issued.code));
  expect(row.hash).not.toContain(issued.code);
  expect(row.hash).not.toBe(issued.code);
  expect(row.expiresAt).toBe(1_000 + TRANSFER_TTL_MS);
  const dumped = db.query('SELECT * FROM transfer_codes').all() as Record<string, unknown>[];
  expect(JSON.stringify(dumped)).not.toContain(issued.code);
  db.close();
});

test('issuing a new code invalidates the previous one', async () => {
  const db = open();
  addPlayer(db, 'p1', 'Camila');
  const first = await issueCode(d1(db), 'p1', 1_000);
  const second = await issueCode(d1(db), 'p1', 2_000);
  expect(first.ok && second.ok).toBe(true);
  if (!first.ok || !second.ok) return;
  expect(first.code).not.toBe(second.code);
  expect(db.query('SELECT COUNT(*) AS n FROM transfer_codes').get() as { n: number }).toEqual({ n: 1 });
  const expired = await redeemCode(d1(db), first.code, '10.0.0.1', 3_000, 2);
  expect(expired).toMatchObject({ ok: false, status: 404 });
  const ok = await redeemCode(d1(db), second.code, '10.0.0.1', 3_000, 2);
  expect(ok.ok).toBe(true);
  if (ok.ok) expect(ok.playerId).toBe('p1');
  db.close();
});

test('a code is single-use and expires after 15 minutes', async () => {
  const db = open();
  addPlayer(db, 'p1', 'Camila');
  addAttempt(db, 'p1', 2, 1, 120, 3);
  const issued = await issueCode(d1(db), 'p1', 1_000);
  expect(issued.ok).toBe(true);
  if (!issued.ok) return;

  const expired = await redeemCode(d1(db), issued.code, '10.0.0.1', 1_000 + TRANSFER_TTL_MS, 2);
  expect(expired).toMatchObject({ ok: false, status: 410 });

  const fresh = await issueCode(d1(db), 'p1', 20_000);
  expect(fresh.ok).toBe(true);
  if (!fresh.ok) return;
  const first = await redeemCode(d1(db), fresh.code, '10.0.0.1', 21_000, 2);
  expect(first.ok).toBe(true);
  if (first.ok) {
    expect(first.playerId).toBe('p1');
    expect(first.name).toBe('Camila');
    expect(first.today.attempts).toBe(1);
    expect(first.today.eaten).toBe(120);
  }
  const second = await redeemCode(d1(db), fresh.code, '10.0.0.1', 22_000, 2);
  expect(second).toMatchObject({ ok: false, status: 404 });
  db.close();
});

test('repeated failed redeems lock the client for 15 minutes', async () => {
  const now = 50_000;
  let row = afterFailedRedeem(null, now);
  for (let i = 1; i < REDEEM_MAX_FAILURES; i++) row = afterFailedRedeem(row, now + i);
  expect(row.failures).toBe(REDEEM_MAX_FAILURES);
  expect(isLocked(row, now + REDEEM_MAX_FAILURES)).toBe(true);
  expect(row.lockedUntil).toBe(now + REDEEM_MAX_FAILURES - 1 + REDEEM_LOCK_MS);
  expect(isLocked(row, row.lockedUntil)).toBe(false);

  const db = open();
  addPlayer(db, 'p1', 'Camila');
  const issued = await issueCode(d1(db), 'p1', now);
  expect(issued.ok).toBe(true);
  if (!issued.ok) return;
  const env = d1(db);
  for (let i = 0; i < REDEEM_MAX_FAILURES; i++) {
    const fail = await redeemCode(env, 'XXXX-2346', '203.0.113.8', now + i, 2);
    expect(fail.ok).toBe(false);
    expect(fail.ok ? 0 : fail.status).toBe(i + 1 < REDEEM_MAX_FAILURES ? 404 : 404);
  }
  const locked = await redeemCode(env, issued.code, '203.0.113.8', now + REDEEM_MAX_FAILURES, 2);
  expect(locked).toMatchObject({ ok: false, status: 429 });
  const otherIp = await redeemCode(env, issued.code, '203.0.113.9', now + REDEEM_MAX_FAILURES, 2);
  expect(otherIp.ok).toBe(true);
  const stored = db.query('SELECT ip_hash AS hash FROM transfer_tries').all() as { hash: string }[];
  expect(stored.every((row) => row.hash !== '203.0.113.8')).toBe(true);
  expect(stored[0]?.hash).toBe(await hashIp('203.0.113.8'));
  db.close();
});

test('redeeming adopts the same player and shares their attempts', async () => {
  const db = open();
  addPlayer(db, 'p-phone', 'Camila');
  addAttempt(db, 'p-phone', 2, 1, 80, 2);
  addAttempt(db, 'p-phone', 2, 2, 140, 4);
  const issued = await issueCode(d1(db), 'p-phone', 1_000);
  expect(issued.ok).toBe(true);
  if (!issued.ok) return;
  const redeemed = await redeemCode(d1(db), issued.code, '10.0.0.2', 2_000, 2);
  expect(redeemed.ok).toBe(true);
  if (!redeemed.ok) return;
  expect(redeemed.playerId).toBe('p-phone');
  expect(redeemed.today.attempts).toBe(2);
  expect(redeemed.today.eaten).toBe(140);

  addAttempt(db, redeemed.playerId, 2, 3, 90, 1);
  const last = db.query(LAST_ATTEMPT).get(redeemed.playerId, 2) as { last: number };
  expect(last.last).toBe(3);
  expect(last.last < ATTEMPTS_PER_DAY).toBe(true);

  const counts = db
    .query('SELECT player_id AS id, COUNT(*) AS n FROM attempts WHERE day = 2 GROUP BY player_id')
    .all() as { id: string; n: number }[];
  expect(counts).toEqual([{ id: 'p-phone', n: 3 }]);
  db.close();
});

test('server stats are computed from the attempts table', async () => {
  const db = open();
  addPlayer(db, 'p1', 'Camila');
  addAttempt(db, 'p1', 1, 1, 100, 2);
  addAttempt(db, 'p1', 2, 1, 200, 5, 'complete');
  addAttempt(db, 'p1', 2, 2, 40, 1);
  const stats = await loadStats(d1(db), 'p1', 2);
  expect(stats).not.toBeNull();
  expect(stats?.played).toBe(2);
  expect(stats?.completed).toBe(1);
  expect(stats?.bestEaten).toBe(200);
  expect(stats?.bestDay).toBe(2);
  expect(stats?.currentStreak).toBe(2);
  expect(stats?.maxStreak).toBe(2);
  expect(stats?.today.attempts).toBe(2);
  expect(stats?.today.eaten).toBe(200);
  expect(stats?.today.status).toBe('complete');
  expect(statsFrom(stats!.history, 2)).toMatchObject({
    played: 2,
    completed: 1,
    bestEaten: 200,
    currentStreak: 2,
  });
  db.close();
});

test('leaderboard and hall responses never include a transfer code or hash', async () => {
  const db = open();
  addPlayer(db, 'p1', 'Camila');
  addAttempt(db, 'p1', 2, 1, 365, 8, 'complete');
  const issued = await issueCode(d1(db), 'p1', 1_000);
  expect(issued.ok).toBe(true);
  if (!issued.ok) return;
  const top = db.query(TOP).all(2, 'p1');
  const hall = db.query(HALL).all('p1');
  const blob = JSON.stringify({ top, hall });
  expect(blob).not.toContain(issued.code);
  expect(blob).not.toContain('code_hash');
  expect(blob).not.toContain(await hashCode(issued.code));
  expect(blob.toLowerCase()).not.toContain('transfer');
  db.close();
});

test('a released name cannot issue a transfer code', async () => {
  const db = open();
  addPlayer(db, 'old', 'Ana');
  db.run("UPDATE players SET name_key = 'released:old', name = 'Jugador retirado' WHERE player_id = 'old'");
  const issued = await issueCode(d1(db), 'old', 1_000);
  expect(issued).toMatchObject({ ok: false, status: 404 });
  db.close();
});

function openWithFree() {
  const db = new Database(':memory:');
  db.exec(
    schema +
      '\n' +
      readFileSync(join(dirname(import.meta.path), '../migrations/0004_free_mode.sql'), 'utf8'),
  );
  return db;
}

test('loadStats and redeem include the free-mode best when the table exists', async () => {
  const db = openWithFree();
  addPlayer(db, 'p1', 'Camila');
  addAttempt(db, 'p1', 2, 1, 200, 3);
  db.run(
    'INSERT INTO free_best (player_id, eaten, pieces, seed, city, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ['p1', 410, 180, 42, 'Lima', 50],
  );
  const stats = await loadStats(d1(db), 'p1', 2);
  expect(stats?.freeBest).toBe(410);
  const issued = await issueCode(d1(db), 'p1', 1_000);
  expect(issued.ok).toBe(true);
  if (!issued.ok) return;
  const redeemed = await redeemCode(d1(db), issued.code, '1.1.1.1', 1_100, 2);
  expect(redeemed.ok).toBe(true);
  if (!redeemed.ok) return;
  expect(redeemed.freeBest).toBe(410);
  db.close();
});
