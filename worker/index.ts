import type {
  D1Database,
  ExecutionContext,
  IncomingRequestCfProperties,
  ScheduledController,
} from '@cloudflare/workers-types';
import { ATTEMPTS_PER_DAY } from '../src/engine/attempts';
import { attemptRejection } from '../src/engine/windows';
import { dayNumber, dayStartUtc } from '../src/engine/day';
import {
  type Action,
  CELL_COUNT,
  eaten as countEaten,
  freePuzzle,
  MAX_FREE_ACTIONS,
  MAX_PIECES,
  POT_SIZE,
  puzzleFor,
  replay,
} from '../src/engine/game';
import type {
  FreeLeaderboardEntry,
  FreeLeaderboardResponse,
  FreeSubmitResponse,
  HallEntry,
  HallResponse,
  LeaderboardEntry,
  LeaderboardResponse,
  Standing,
  SubmitResponse,
} from '../src/leaderboard-types';
import { cleanName, isAllowedName, NAME_RELEASE_MS, nameKey, RELEASED_NAME } from '../src/names';
import { gateFinishedFreeSubmit, issueFreeStart } from './free-scores';
import { dispatchWindowNotifications } from './push';
import { issueCode, loadStats, redeemCode } from './transfer';
import { fromBase64Url, sendWebPush, type VapidConfig } from './web-push';
import {
  FREE_STANDING,
  FREE_TOP,
  FREE_VIEWER_STANDING,
  HALL,
  INSERT_ATTEMPT,
  RELEASE_PLAYER,
  STANDING,
  TOP,
  UPSERT_FREE_BEST,
  VIEWER_STANDING,
  isSameResult,
  RAISE_BEST_COMBO,
  splitTop,
  type Listed,
} from './ranking';

// DEV comes from .dev.vars, which only `wrangler dev` reads, so production never has it.
type Env = {
  DB: D1Database;
  DEV?: string;
  FREE_TICKET_SECRET?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
};

function vapidConfig(env: Env): VapidConfig | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return {
    publicKey: env.VAPID_PUBLIC_KEY.trim(),
    privateKey: env.VAPID_PRIVATE_KEY.trim(),
    subject: (env.VAPID_SUBJECT || 'mailto:hola@tingo.pe').trim(),
  };
}

// Cloudflare geolocates every request by IP; only the city name is kept.
const cityOf = (request: Request) =>
  ((request as { cf?: IncomingRequestCfProperties }).cf?.city as string | undefined) ?? null;

type Submission = { playerId: string; name: string; day: number; attempt: number; actions: Action[] };
type FreeSubmission = { playerId: string; name: string; seed: number; actions: Action[]; ticket?: string };

const isCell = (cell: unknown): cell is number =>
  typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < CELL_COUNT;

const isPlayerId = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{8,64}$/.test(id);

function parseAction(raw: unknown): Action | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { type, cell, orientation, item, swapped } = raw as Record<string, unknown>;
  if (type === 'place' && isCell(cell) && (orientation === 'horizontal' || orientation === 'vertical')) {
    if (swapped !== undefined && typeof swapped !== 'boolean') return null;
    return swapped ? { type, cell, orientation, swapped } : { type, cell, orientation };
  }
  if (type === 'chili' && isCell(cell)) return { type, cell };
  if (type === 'activate' && item === 'rotate') return { type, item };
  return null;
}

function parseSubmission(body: unknown): Submission | null {
  if (typeof body !== 'object' || body === null) return null;
  const { playerId, name, day, attempt, actions } = body as Record<string, unknown>;
  const clean = cleanName(name);
  if (!isPlayerId(playerId) || !clean) return null;
  if (typeof day !== 'number' || !Array.isArray(actions) || actions.length > MAX_PIECES * 2) return null;
  if (typeof attempt !== 'number' || !Number.isInteger(attempt) || attempt < 1 || attempt > ATTEMPTS_PER_DAY) {
    return null;
  }
  const parsed: Action[] = [];
  for (const raw of actions) {
    const action = parseAction(raw);
    if (!action) return null;
    parsed.push(action);
  }
  return { playerId, name: clean, day, attempt, actions: parsed };
}

function parseFreeSubmission(body: unknown): FreeSubmission | null {
  if (typeof body !== 'object' || body === null) return null;
  const { playerId, name, seed, actions, ticket } = body as Record<string, unknown>;
  const clean = cleanName(name);
  if (!isPlayerId(playerId) || !clean) return null;
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) return null;
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > MAX_FREE_ACTIONS) return null;
  if (ticket !== undefined && (typeof ticket !== 'string' || ticket.length === 0 || ticket.length > 256)) return null;
  const parsed: Action[] = [];
  for (const raw of actions) {
    const action = parseAction(raw);
    if (!action) return null;
    parsed.push(action);
  }
  return { playerId, name: clean, seed, actions: parsed, ...(ticket ? { ticket } : {}) };
}

const json = (data: unknown, status = 200) => Response.json(data, { status });

const clientIp = (request: Request) =>
  request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'local';

async function issueTransfer(env: Env, request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const playerId = body?.playerId;
  if (!isPlayerId(playerId)) return json({ error: 'invalid player' }, 400);
  const result = await issueCode(env.DB, playerId);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ code: result.code, expiresAt: result.expiresAt });
}

async function redeemTransfer(env: Env, request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const result = await redeemCode(env.DB, body?.code, clientIp(request));
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({
    playerId: result.playerId,
    name: result.name,
    today: result.today,
    history: result.history,
    ...(result.freeBest !== undefined ? { freeBest: result.freeBest } : {}),
  });
}

async function playerStats(env: Env, request: Request): Promise<Response> {
  const playerId = new URL(request.url).searchParams.get('me');
  if (!isPlayerId(playerId)) return json({ error: 'invalid player' }, 400);
  const stats = await loadStats(env.DB, playerId, dayNumber());
  if (!stats) return json({ error: 'unknown player' }, 404);
  return json(stats);
}


async function leaderboard(env: Env, request: Request, day: number) {
  if (!Number.isInteger(day)) return json({ error: 'invalid day' }, 400);
  const me = new URL(request.url).searchParams.get('me') ?? '';
  const [rows, standing] = await env.DB.batch([
    env.DB.prepare(TOP).bind(day, me),
    env.DB.prepare(VIEWER_STANDING).bind(day, me),
  ]);
  const { top, you } = splitTop((rows!.results ?? []) as (Omit<LeaderboardEntry, 'you'> & Listed)[]);
  return json({ top, you, standing: (standing!.results?.[0] as Standing | undefined) ?? null } satisfies LeaderboardResponse);
}

async function hall(env: Env, request: Request) {
  const me = new URL(request.url).searchParams.get('me') ?? '';
  const { results } = await env.DB.prepare(HALL).bind(me).all<Omit<HallEntry, 'you'> & Listed>();
  return json(splitTop(results) satisfies HallResponse);
}

async function freeLeaderboard(env: Env, request: Request) {
  const me = new URL(request.url).searchParams.get('me') ?? '';
  const [rows, standing] = await env.DB.batch([
    env.DB.prepare(FREE_TOP).bind(me),
    env.DB.prepare(FREE_VIEWER_STANDING).bind(me),
  ]);
  const { top, you } = splitTop((rows!.results ?? []) as (Omit<FreeLeaderboardEntry, 'you'> & Listed)[]);
  return json({
    top,
    you,
    standing: (standing!.results?.[0] as Standing | undefined) ?? null,
  } satisfies FreeLeaderboardResponse);
}

type Claim = 'ok' | 'taken' | 'blocked';

const claimError = (claim: Exclude<Claim, 'ok'>) =>
  claim === 'taken' ? json({ error: 'name taken' }, 409) : json({ error: 'name not allowed' }, 422);

// Gives the player this name if nobody active holds it. A holder idle for NAME_RELEASE_MS loses it: their
// key is parked as "released:<id>" and their public name becomes "Jugador retirado", and they're asked for a new name next time.
async function claimName(env: Env, playerId: string, name: string): Promise<Claim> {
  if (!isAllowedName(name)) return 'blocked';
  const key = nameKey(name);
  const now = Date.now();
  const holder = await env.DB.prepare('SELECT player_id AS playerId, last_seen AS lastSeen FROM players WHERE name_key = ?')
    .bind(key)
    .first<{ playerId: string; lastSeen: number }>();
  if (holder && holder.playerId !== playerId) {
    if (holder.lastSeen > now - NAME_RELEASE_MS) return 'taken';
    await env.DB.prepare(RELEASE_PLAYER).bind(RELEASED_NAME, holder.playerId).run();
  }
  try {
    await env.DB.prepare(
      `INSERT INTO players (player_id, name, name_key, last_seen) VALUES (?, ?, ?, ?)
       ON CONFLICT (player_id) DO UPDATE SET name = excluded.name, name_key = excluded.name_key, last_seen = excluded.last_seen`,
    )
      .bind(playerId, name, key, now)
      .run();
  } catch (error) {
    // Two players claiming the same name at once: the unique index lets only one through.
    if (String(error).includes('UNIQUE')) return 'taken';
    throw error;
  }
  return 'ok';
}

async function saveName(env: Env, request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const name = cleanName(body?.name);
  const playerId = body?.playerId;
  if (!isPlayerId(playerId) || !name) return json({ error: 'invalid name' }, 400);
  const claim = await claimName(env, playerId, name);
  return claim === 'ok' ? json({ name }) : claimError(claim);
}

// A first submission registers the name it carries; later ones keep the stored name and refresh last_seen.
async function ensurePlayer(env: Env, playerId: string, name: string): Promise<Claim> {
  const player = await env.DB.prepare('SELECT name_key AS nameKey FROM players WHERE player_id = ?')
    .bind(playerId)
    .first<{ nameKey: string }>();
  if (!player) return claimName(env, playerId, name);
  if (player.nameKey.startsWith('released:')) return 'taken';
  await env.DB.prepare('UPDATE players SET last_seen = ? WHERE player_id = ?').bind(Date.now(), playerId).run();
  return 'ok';
}

async function submitScore(env: Env, request: Request) {
  const submission = parseSubmission(await request.json().catch(() => null));
  if (!submission) return json({ error: 'invalid submission' }, 400);

  const today = dayNumber();
  if (submission.day !== today && submission.day !== today - 1) return json({ error: 'day closed' }, 409);

  // The client never sends a score: replaying its moves through the engine is the only source of truth.
  const state = replay(puzzleFor(submission.day), submission.actions);
  if (!state) return json({ error: 'illegal action' }, 422);
  if (state.status === 'playing') return json({ error: 'game not finished' }, 422);

  // Reject before claiming a name, so a player with no attempts left is not registered.
  // A resend of a saved row is fine (INSERT OR IGNORE keeps the first); filling a gap
  // is not. Attempt numbers are sequential; unused tries carry to the next 8-hour window
  // up to 4 held. Balance is rebuilt from created_at of today's rows.
  const rows = (
    await env.DB.prepare(
      'SELECT attempt, eaten, best_combo AS bestCombo, status, created_at AS createdAt FROM attempts WHERE player_id = ? AND day = ? ORDER BY attempt',
    )
      .bind(submission.playerId, submission.day)
      .all<{ attempt: number; eaten: number; bestCombo: number; status: string; createdAt: number }>()
  ).results ?? [];
  const saved = rows.find((row) => row.attempt === submission.attempt);
  const alreadySaved = saved !== undefined;
  // Same number, different result: not a resend but a new play under a reused number. Refuse it
  // instead of letting INSERT OR IGNORE drop it, so the client resyncs and sends it as the next one.
  if (saved && !isSameResult(saved, POT_SIZE - state.remaining, state.status)) {
    return json({ error: 'attempt taken', attempt: submission.attempt }, 409);
  }
  if (!alreadySaved) {
    const usedNumbers = rows.map((row) => row.attempt);
    const usedAt = rows.map((row) => row.createdAt);
    const rejection = attemptRejection(submission.attempt, usedNumbers, usedAt, Date.now(), dayStartUtc(submission.day));
    if (rejection) return json({ error: rejection.error, next: rejection.next }, 409);
  }

  const claim = await ensurePlayer(env, submission.playerId, submission.name);
  if (claim !== 'ok') return claimError(claim);

  await env.DB.prepare(INSERT_ATTEMPT)
    .bind(
      submission.playerId,
      submission.day,
      submission.attempt,
      POT_SIZE - state.remaining,
      state.bestCombo,
      state.status,
      cityOf(request),
      Date.now(),
    )
    .run();
  if (saved && state.bestCombo > saved.bestCombo) {
    await env.DB.prepare(RAISE_BEST_COMBO).bind(submission.playerId, submission.day, submission.attempt, state.bestCombo).run();
  }
  const standing = await env.DB.prepare(STANDING).bind(submission.day, submission.playerId).first<SubmitResponse>();
  return json(standing);
}

async function startFree(env: Env, request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const result = await issueFreeStart(env, body?.playerId, body?.seed, Date.now());
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ ticket: result.ticket, issuedAt: result.issuedAt });
}

async function submitFreeScore(env: Env, request: Request) {
  const submission = parseFreeSubmission(await request.json().catch(() => null));
  if (!submission) return json({ error: 'invalid submission' }, 400);

  // Server replays every move through the endless combo-free engine; the client never sends a score.
  const state = replay(freePuzzle(submission.seed), submission.actions, { keepTurns: false });
  if (!state) return json({ error: 'illegal action' }, 422);
  if (state.status === 'playing') return json({ error: 'game not finished' }, 422);

  const gate = await gateFinishedFreeSubmit(env, {
    playerId: submission.playerId,
    seed: submission.seed,
    ticket: submission.ticket,
    actions: submission.actions,
    ip: clientIp(request),
    now: Date.now(),
  });
  if ('error' in gate) return json({ error: gate.error }, gate.status);

  const runEaten = countEaten(state);
  if (!gate.ranked) {
    const standing = await env.DB.prepare(FREE_STANDING)
      .bind(submission.playerId)
      .first<{ eaten: number; pieces: number; rank: number; total: number }>();
    return json({
      eaten: runEaten,
      bestEaten: standing?.eaten ?? runEaten,
      rank: standing?.rank ?? 0,
      total: standing?.total ?? 0,
      improved: false,
      ranked: false,
      reason: gate.reason,
    } satisfies FreeSubmitResponse);
  }

  const claim = await ensurePlayer(env, submission.playerId, submission.name);
  if (claim !== 'ok') return claimError(claim);

  const existing = await env.DB.prepare('SELECT eaten FROM free_best WHERE player_id = ?')
    .bind(submission.playerId)
    .first<{ eaten: number }>();
  const improved = existing === null || runEaten > existing.eaten;

  await env.DB.prepare(UPSERT_FREE_BEST)
    .bind(submission.playerId, runEaten, state.pieceIndex, submission.seed, cityOf(request), Date.now())
    .run();

  const standing = await env.DB.prepare(FREE_STANDING)
    .bind(submission.playerId)
    .first<{ eaten: number; pieces: number; rank: number; total: number }>();
  return json({
    eaten: runEaten,
    bestEaten: standing?.eaten ?? runEaten,
    rank: standing?.rank ?? 1,
    total: standing?.total ?? 1,
    improved,
    ranked: true,
  } satisfies FreeSubmitResponse);
}

const FAKE_NAMES = ['Lucía', 'Mateo', 'Valeria', 'Diego', 'Camila', 'Renzo', 'Ximena', 'Piero', 'Daniela', 'Joaquín'];
const FAKE_CITIES = ['Lima', 'Tingo María', 'Huánuco', 'Iquitos', 'Pucallpa', 'Tarapoto', null];

// Dev panel: a made-up player with one attempt today (or a free-mode best), written straight to the table (no replay).
async function addFakePlayer(env: Env, opts: { emptied: boolean; free: boolean }) {
  const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;
  const suffix = crypto.getRandomValues(new Uint16Array(1))[0]! % 1000;
  const name = `${pick(FAKE_NAMES)} ${suffix}`;
  const playerId = `dev-${crypto.randomUUID()}`;
  const now = Date.now();
  if (opts.free) {
    const eaten = 40 + Math.floor(Math.random() * 520);
    const pieces = Math.max(20, Math.round(eaten * 0.65));
    await env.DB.batch([
      env.DB.prepare('INSERT INTO players (player_id, name, name_key, last_seen) VALUES (?, ?, ?, ?)').bind(
        playerId,
        name,
        nameKey(name),
        now,
      ),
      env.DB.prepare(UPSERT_FREE_BEST).bind(playerId, eaten, pieces, 1 + (suffix % 999), pick(FAKE_CITIES), now),
    ]);
    return json({ name, eaten });
  }
  const eaten = opts.emptied ? POT_SIZE : 10 + Math.floor(Math.random() * 190);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO players (player_id, name, name_key, last_seen) VALUES (?, ?, ?, ?)').bind(
      playerId,
      name,
      nameKey(name),
      now,
    ),
    env.DB.prepare(INSERT_ATTEMPT).bind(playerId, dayNumber(), 1, eaten, Math.floor(Math.random() * 7), opts.emptied ? 'complete' : 'blocked', pick(FAKE_CITIES), now),
  ]);
  return json({ name, eaten });
}

const isPushEndpoint = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length < 16 || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:';
  } catch {
    return false;
  }
};

function isValidKey(value: unknown, expectedBytes: number): value is string {
  if (typeof value !== 'string' || value.length < 10 || value.length > 200) return false;
  try {
    return fromBase64Url(value).length === expectedBytes;
  } catch {
    return false;
  }
}

async function pushConfig(env: Env) {
  const vapid = vapidConfig(env);
  return json({ enabled: vapid !== null, publicKey: vapid?.publicKey ?? null });
}

async function subscribePush(env: Env, request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const playerId = body?.playerId;
  const endpoint = body?.endpoint;
  const keys = body?.keys as Record<string, unknown> | undefined;
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  if (
    !isPlayerId(playerId) ||
    !isPushEndpoint(endpoint) ||
    !isValidKey(p256dh, 65) ||
    !isValidKey(auth, 16)
  ) {
    return json({ error: 'invalid subscription' }, 400);
  }
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (endpoint, player_id, p256dh, auth, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET
       player_id = excluded.player_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth`,
  )
    .bind(endpoint, playerId, p256dh, auth, Date.now())
    .run();
  return json({ ok: true });
}

async function unsubscribePush(env: Env, request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const endpoint = body?.endpoint;
  if (!isPushEndpoint(endpoint)) return json({ error: 'invalid endpoint' }, 400);
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return json({ ok: true });
}

async function sendTestPush(env: Env, request: Request) {
  const vapid = vapidConfig(env);
  if (!vapid) return json({ error: 'vapid not configured' }, 503);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const playerId = body?.playerId;
  if (!isPlayerId(playerId)) return json({ error: 'invalid player' }, 400);
  const rows = (
    await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE player_id = ?')
      .bind(playerId)
      .all<{ endpoint: string; p256dh: string; auth: string }>()
  ).results ?? [];
  if (rows.length === 0) return json({ error: 'no subscription' }, 404);
  const results = await Promise.all(
    rows.map((sub) =>
      sendWebPush(
        sub,
        {
          title: '¡Tienes 2 intentos nuevos!',
          body: 'Notificación de prueba de 365 juanes.',
          url: '/',
          tag: 'dev-test',
        },
        vapid,
      ),
    ),
  );
  return json({ sent: results.filter((r) => r.ok).length, results });
}

// Static files are served by Workers Assets; only /api/* reaches this handler (see run_worker_first).
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const board = pathname.match(/^\/api\/leaderboard\/(-?\d+)$/);
    if (board && request.method === 'GET') return leaderboard(env, request, Number(board[1]));
    if (pathname === '/api/hall' && request.method === 'GET') return hall(env, request);
    if (pathname === '/api/free/leaderboard' && request.method === 'GET') return freeLeaderboard(env, request);
    if (pathname === '/api/free/start' && request.method === 'POST') return startFree(env, request);
    if (pathname === '/api/free/scores' && request.method === 'POST') return submitFreeScore(env, request);
    if (pathname === '/api/scores' && request.method === 'POST') return submitScore(env, request);
    if (pathname === '/api/name' && request.method === 'POST') return saveName(env, request);
    if (pathname === '/api/transfer' && request.method === 'POST') return issueTransfer(env, request);
    if (pathname === '/api/transfer/redeem' && request.method === 'POST') return redeemTransfer(env, request);
    if (pathname === '/api/stats' && request.method === 'GET') return playerStats(env, request);
    if (pathname === '/api/push/config' && request.method === 'GET') return pushConfig(env);
    if (pathname === '/api/push/subscribe' && request.method === 'POST') return subscribePush(env, request);
    if (pathname === '/api/push/unsubscribe' && request.method === 'POST') return unsubscribePush(env, request);
    if (env.DEV === '1' && pathname === '/api/dev/fake-player' && request.method === 'POST') {
      return addFakePlayer(env, {
        emptied: searchParams.get('emptied') === '1',
        free: searchParams.get('free') === '1',
      });
    }
    if (env.DEV === '1' && pathname === '/api/dev/test-push' && request.method === 'POST') {
      return sendTestPush(env, request);
    }
    return json({ error: 'not found' }, 404);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const vapid = vapidConfig(env);
    if (!vapid) return;
    ctx.waitUntil(dispatchWindowNotifications(env.DB, vapid));
  },
};
