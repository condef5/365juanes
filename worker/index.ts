import type { D1Database, IncomingRequestCfProperties } from '@cloudflare/workers-types';
import { ATTEMPTS_PER_DAY } from '../src/engine/attempts';
import { dayNumber } from '../src/engine/day';
import { type Action, CELL_COUNT, MAX_PIECES, POT_SIZE, puzzleFor, replay } from '../src/engine/game';
import type { LeaderboardEntry, SubmitResponse } from '../src/leaderboard-types';
import { cleanName, isAllowedName, NAME_RELEASE_MS, nameKey } from '../src/names';

type Env = { DB: D1Database };

const BEST_PER_PLAYER = `
  WITH ranked AS (
    SELECT player_id, name, eaten, best_combo, status, created_at, city,
           ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY eaten DESC, best_combo DESC, created_at) AS pick,
           COUNT(*) OVER (PARTITION BY player_id) AS attempts
    FROM attempts WHERE day = ?1
  ),
  best AS (
    SELECT *, RANK() OVER (ORDER BY eaten DESC, best_combo DESC) AS rank FROM ranked WHERE pick = 1
  )`;

const TOP = `${BEST_PER_PLAYER}
  SELECT COALESCE(p.name, b.name) AS name, b.city, b.eaten, b.best_combo AS bestCombo, b.status, b.attempts, b.rank,
         b.player_id = ?2 AS you
  FROM best b LEFT JOIN players p ON p.player_id = b.player_id
  ORDER BY b.rank, b.created_at LIMIT 50`;

const STANDING = `${BEST_PER_PLAYER}
  SELECT eaten, attempts, rank, (SELECT COUNT(*) FROM best) AS total FROM best WHERE player_id = ?2`;

// INSERT OR IGNORE makes a resent attempt (say, after a timeout) a no-op instead of a second attempt.
const INSERT_ATTEMPT = `INSERT OR IGNORE INTO attempts
  (player_id, day, attempt, name, eaten, best_combo, status, created_at, city) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;

// Cloudflare geolocates every request by IP; only the city name is kept.
const cityOf = (request: Request) =>
  ((request as { cf?: IncomingRequestCfProperties }).cf?.city as string | undefined) ?? null;

type Submission = { playerId: string; name: string; day: number; attempt: number; actions: Action[] };

const isCell = (cell: unknown): cell is number =>
  typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < CELL_COUNT;

const isPlayerId = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{8,64}$/.test(id);

function parseAction(raw: unknown): Action | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { type, cell, orientation, item } = raw as Record<string, unknown>;
  if (type === 'place' && isCell(cell) && (orientation === 'horizontal' || orientation === 'vertical')) {
    return { type, cell, orientation };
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

const json = (data: unknown, status = 200) => Response.json(data, { status });

async function leaderboard(env: Env, request: Request, day: number) {
  if (!Number.isInteger(day)) return json({ error: 'invalid day' }, 400);
  const me = new URL(request.url).searchParams.get('me') ?? '';
  const { results } = await env.DB.prepare(TOP).bind(day, me).all<Omit<LeaderboardEntry, 'you'> & { you: number }>();
  return json(results.map((row): LeaderboardEntry => ({ ...row, you: row.you === 1 })));
}

type Claim = 'ok' | 'taken' | 'blocked';

const claimError = (claim: Exclude<Claim, 'ok'>) =>
  claim === 'taken' ? json({ error: 'name taken' }, 409) : json({ error: 'name not allowed' }, 422);

// Gives the player this name if nobody active holds it. A holder idle for NAME_RELEASE_MS loses it: their
// key is parked as "released:<id>" so the unique index stops blocking, and they're asked for a new name next time.
async function claimName(env: Env, playerId: string, name: string): Promise<Claim> {
  if (!isAllowedName(name)) return 'blocked';
  const key = nameKey(name);
  const now = Date.now();
  const holder = await env.DB.prepare('SELECT player_id AS playerId, last_seen AS lastSeen FROM players WHERE name_key = ?')
    .bind(key)
    .first<{ playerId: string; lastSeen: number }>();
  if (holder && holder.playerId !== playerId) {
    if (holder.lastSeen > now - NAME_RELEASE_MS) return 'taken';
    await env.DB.prepare("UPDATE players SET name_key = 'released:' || player_id WHERE player_id = ?")
      .bind(holder.playerId)
      .run();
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

  const claim = await ensurePlayer(env, submission.playerId, submission.name);
  if (claim !== 'ok') return claimError(claim);

  await env.DB.prepare(INSERT_ATTEMPT)
    .bind(
      submission.playerId,
      submission.day,
      submission.attempt,
      submission.name,
      POT_SIZE - state.remaining,
      state.bestCombo,
      state.status,
      Date.now(),
      cityOf(request),
    )
    .run();
  const standing = await env.DB.prepare(STANDING).bind(submission.day, submission.playerId).first<SubmitResponse>();
  return json(standing);
}

// Static files are served by Workers Assets; only /api/* reaches this handler (see run_worker_first).
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const board = pathname.match(/^\/api\/leaderboard\/(-?\d+)$/);
    if (board && request.method === 'GET') return leaderboard(env, request, Number(board[1]));
    if (pathname === '/api/scores' && request.method === 'POST') return submitScore(env, request);
    if (pathname === '/api/name' && request.method === 'POST') return saveName(env, request);
    return json({ error: 'not found' }, 404);
  },
};
