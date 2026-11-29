import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { applyAction, dealtOrientation, freePuzzle, initialState, type Action } from './engine/game';
import {
  FREE_IP_HOUR_CAP,
  FREE_PLAYER_HOUR_CAP,
  FREE_TICKET_TTL_MS,
  MIN_MS_PER_PLACE,
  freeSubmitGate,
  issueTicket,
  minElapsedMs,
  placedMoveCount,
  readTicket,
  ticketSecret,
  ticketVerdict,
} from './free-ticket';
import { countRecentSubmits, gateFinishedFreeSubmit, issueFreeStart, type FreeLimitDb } from '../worker/free-scores';
import type { FreeRun } from './storage';

const SECRET = 'test-free-ticket-secret';
const PLAYER = 'ticketplayer00000000000000000001';
const OTHER = 'ticketplayer00000000000000000002';

function finish(seed: number): FreeRun {
  const puzzle = freePuzzle(seed);
  let state = initialState();
  const actions: Action[] = [];
  for (let i = 0; i < 400 && state.status === 'playing'; i++) {
    let placed = false;
    const orientation = dealtOrientation(state, puzzle);
    for (let cell = 0; cell < 36; cell++) {
      const action: Action = { type: 'place', cell, orientation };
      const next = applyAction(state, puzzle, action);
      if (next) {
        actions.push(action);
        state = next;
        placed = true;
        break;
      }
    }
    if (placed) continue;
    for (let cell = 0; cell < 36; cell++) {
      const action: Action = { type: 'chili', cell };
      const next = applyAction(state, puzzle, action);
      if (next) {
        actions.push(action);
        state = next;
        placed = true;
        break;
      }
    }
    if (!placed) break;
  }
  if (state.status === 'playing') throw new Error(`seed ${seed} did not finish`);
  return { seed, actions };
}

const finished = finish(99);
const places = placedMoveCount(finished.actions);

function open() {
  const db = new Database(':memory:');
  db.exec(readFileSync(join(dirname(import.meta.path), '../migrations/0005_free_submit_limits.sql'), 'utf8'));
  return db;
}

function d1(db: Database): FreeLimitDb {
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
          };
        },
      };
    },
  } as FreeLimitDb;
}

test('a ticket round-trips the player, seed and issued time', async () => {
  const issuedAt = 1_700_000_000_000;
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt }, SECRET);
  expect(await readTicket(ticket, SECRET)).toEqual({ playerId: PLAYER, seed: 99, issuedAt });
});

test('a tampered ticket or the wrong secret is rejected', async () => {
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt: 10 }, SECRET);
  const [body, mac] = [ticket.slice(0, ticket.lastIndexOf('.')), ticket.slice(ticket.lastIndexOf('.') + 1)];
  expect(await readTicket(`${body}0.${mac}`, SECRET)).toBeNull();
  expect(await readTicket(`${body}.${mac.replace(/[0-9a-f]/, (c) => (c === 'a' ? 'b' : 'a'))}`, SECRET)).toBeNull();
  expect(await readTicket(ticket, 'other-secret')).toBeNull();
});

test('a missing or mismatched ticket is not ranked, including leftover runs from before tickets', async () => {
  const now = 1_700_000_500_000;
  expect(
    ticketVerdict({ ticket: undefined, payload: null, playerId: PLAYER, seed: 99, actions: finished.actions, now }),
  ).toEqual({ ranked: false, reason: 'no_ticket' });
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt: now - 60_000 }, SECRET);
  const payload = await readTicket(ticket, SECRET);
  expect(
    ticketVerdict({ ticket, payload, playerId: OTHER, seed: 99, actions: finished.actions, now }),
  ).toEqual({ ranked: false, reason: 'mismatch' });
  expect(
    ticketVerdict({ ticket, payload, playerId: PLAYER, seed: 7, actions: finished.actions, now }),
  ).toEqual({ ranked: false, reason: 'mismatch' });
  expect(
    ticketVerdict({ ticket: 'not-a-ticket', payload: null, playerId: PLAYER, seed: 99, actions: finished.actions, now }),
  ).toEqual({ ranked: false, reason: 'invalid_ticket' });
});

test('a ticket older than the TTL expires', async () => {
  const issuedAt = 1_700_000_000_000;
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt }, SECRET);
  const payload = await readTicket(ticket, SECRET);
  expect(
    ticketVerdict({
      ticket,
      payload,
      playerId: PLAYER,
      seed: 99,
      actions: finished.actions,
      now: issuedAt + FREE_TICKET_TTL_MS + 1,
    }),
  ).toEqual({ ranked: false, reason: 'expired' });
});

test('a run faster than 0.5s per placed move is not ranked; chili and giro do not count', async () => {
  const actions: Action[] = [
    { type: 'place', cell: 0, orientation: 'horizontal' },
    { type: 'chili', cell: 5 },
    { type: 'activate', item: 'rotate' },
    { type: 'place', cell: 3, orientation: 'vertical' },
  ];
  expect(placedMoveCount(actions)).toBe(2);
  expect(minElapsedMs(actions)).toBe(2 * MIN_MS_PER_PLACE);
  const issuedAt = 1_700_000_000_000;
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt }, SECRET);
  const payload = await readTicket(ticket, SECRET);
  expect(
    ticketVerdict({ ticket, payload, playerId: PLAYER, seed: 99, actions, now: issuedAt + 2 * MIN_MS_PER_PLACE - 1 }),
  ).toEqual({ ranked: false, reason: 'too_fast' });
  expect(
    ticketVerdict({ ticket, payload, playerId: PLAYER, seed: 99, actions, now: issuedAt + 2 * MIN_MS_PER_PLACE }),
  ).toEqual({ ranked: true, issuedAt });
});

test('a finished run of N moves played at a realistic human pace is accepted', async () => {
  expect(places).toBeGreaterThan(2);
  const now = 1_700_010_000_000;
  const issuedAt = now - places * 800;
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt }, SECRET);
  const verdict = await freeSubmitGate({
    ticket,
    secret: SECRET,
    playerId: PLAYER,
    seed: 99,
    actions: finished.actions,
    now,
    playerCount: 0,
    ipCount: 0,
  });
  expect(minElapsedMs(finished.actions)).toBe(places * MIN_MS_PER_PLACE);
  expect(now - issuedAt).toBeGreaterThanOrEqual(minElapsedMs(finished.actions));
  expect(verdict).toEqual({ ranked: true, issuedAt });
});

test('the same run submitted immediately after the ticket is issued is too fast', async () => {
  const now = 1_700_010_000_000;
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt: now }, SECRET);
  expect(
    await freeSubmitGate({
      ticket,
      secret: SECRET,
      playerId: PLAYER,
      seed: 99,
      actions: finished.actions,
      now,
      playerCount: 0,
      ipCount: 0,
    }),
  ).toEqual({ ranked: false, reason: 'too_fast' });
});

test('the 31st submit by one player and the 61st from one IP in an hour are not ranked', async () => {
  const now = 1_700_010_000_000;
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt: now - places * 800 }, SECRET);
  const base = {
    ticket,
    secret: SECRET,
    playerId: PLAYER,
    seed: 99,
    actions: finished.actions,
    now,
  };
  expect(await freeSubmitGate({ ...base, playerCount: FREE_PLAYER_HOUR_CAP - 1, ipCount: 0 })).toMatchObject({
    ranked: true,
  });
  expect(await freeSubmitGate({ ...base, playerCount: FREE_PLAYER_HOUR_CAP, ipCount: 0 })).toEqual({
    ranked: false,
    reason: 'rate_limited',
  });
  expect(await freeSubmitGate({ ...base, playerCount: 0, ipCount: FREE_IP_HOUR_CAP - 1 })).toMatchObject({ ranked: true });
  expect(await freeSubmitGate({ ...base, playerCount: 0, ipCount: FREE_IP_HOUR_CAP })).toEqual({
    ranked: false,
    reason: 'rate_limited',
  });
});

test('D1 counts only the last hour and the gate records every finished submit', async () => {
  const db = open();
  const env = { DB: d1(db), FREE_TICKET_SECRET: SECRET };
  const now = 1_700_020_000_000;
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt: now - places * 800 }, SECRET);
  for (let i = 0; i < FREE_PLAYER_HOUR_CAP; i++) {
    db.run('INSERT INTO free_submits (kind, key_hash, submitted_at) VALUES (?, ?, ?)', [
      'player',
      PLAYER,
      now - 60_000 + i,
    ]);
  }
  db.run('INSERT INTO free_submits (kind, key_hash, submitted_at) VALUES (?, ?, ?)', [
    'player',
    PLAYER,
    now - 60 * 60 * 1000 - 1,
  ]);
  expect(await countRecentSubmits(env.DB, 'player', PLAYER, now)).toBe(FREE_PLAYER_HOUR_CAP);
  const over = await gateFinishedFreeSubmit(env, {
    playerId: PLAYER,
    seed: 99,
    ticket,
    actions: finished.actions,
    ip: '203.0.113.8',
    now,
  });
  expect(over).toEqual({ ranked: false, reason: 'rate_limited' });
  expect(await countRecentSubmits(env.DB, 'player', PLAYER, now)).toBe(FREE_PLAYER_HOUR_CAP + 1);
});

test('a paced ticketed run is ranked through the D1 gate', async () => {
  const db = open();
  const env = { DB: d1(db), FREE_TICKET_SECRET: SECRET };
  const now = 1_700_030_000_000;
  const ticket = await issueTicket({ playerId: PLAYER, seed: 99, issuedAt: now - places * 800 }, SECRET);
  const ok = await gateFinishedFreeSubmit(env, {
    playerId: PLAYER,
    seed: 99,
    ticket,
    actions: finished.actions,
    ip: '203.0.113.8',
    now,
  });
  expect(ok).toEqual({ ranked: true });
  expect(await countRecentSubmits(env.DB, 'player', PLAYER, now)).toBe(1);
  expect(await countRecentSubmits(env.DB, 'ip', 'unused', now)).toBe(0);
});

test('issueFreeStart signs a ticket and refuses a missing production secret', async () => {
  const now = 1_700_040_000_000;
  const started = await issueFreeStart({ DB: d1(open()), FREE_TICKET_SECRET: SECRET }, PLAYER, 99, now);
  expect(started).toMatchObject({ ok: true, issuedAt: now });
  if (started.ok) expect(await readTicket(started.ticket, SECRET)).toEqual({ playerId: PLAYER, seed: 99, issuedAt: now });
  expect(await issueFreeStart({ DB: d1(open()) }, PLAYER, 99, now)).toEqual({
    ok: false,
    status: 503,
    error: 'unavailable',
  });
  expect(await issueFreeStart({ DB: d1(open()), DEV: '1' }, PLAYER, 99, now)).toMatchObject({ ok: true });
  expect(ticketSecret({})).toBeNull();
  expect(typeof ticketSecret({ DEV: '1' })).toBe('string');
});
