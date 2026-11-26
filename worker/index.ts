import type { D1Database, IncomingRequestCfProperties } from '@cloudflare/workers-types';
import { ATTEMPTS_PER_DAY } from '../src/engine/attempts';
import { dayNumber } from '../src/engine/day';
import { type Action, CELL_COUNT, MAX_PIECES, POT_SIZE, puzzleFor, replay } from '../src/engine/game';
import type { LeaderboardEntry, SubmitResponse } from '../src/leaderboard-types';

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
  SELECT name, city, eaten, best_combo AS bestCombo, status, attempts, rank, player_id = ?2 AS you
  FROM best ORDER BY rank, created_at LIMIT 50`;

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

const cleanName = (name: unknown) => {
  if (typeof name !== 'string') return null;
  const clean = name.trim().slice(0, 16);
  return clean.length >= 2 ? clean : null;
};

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

// Renames every attempt of the player, so the ranking shows the new name on past days too.
async function rename(env: Env, request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const name = cleanName(body?.name);
  const playerId = body?.playerId;
  if (!isPlayerId(playerId) || !name) return json({ error: 'invalid name' }, 400);
  await env.DB.prepare('UPDATE attempts SET name = ? WHERE player_id = ?').bind(name, playerId).run();
  return json({ name });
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
    if (pathname === '/api/name' && request.method === 'POST') return rename(env, request);
    return json({ error: 'not found' }, 404);
  },
};
