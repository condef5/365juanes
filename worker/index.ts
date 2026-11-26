import type { D1Database, IncomingRequestCfProperties } from '@cloudflare/workers-types';
import { ATTEMPTS_PER_DAY } from '../src/engine/attempts';
import { dayNumber } from '../src/engine/day';
import { type Action, CELL_COUNT, MAX_PIECES, POT_SIZE, puzzleFor, replay } from '../src/engine/game';
import type { HallEntry, HallResponse, LeaderboardEntry, LeaderboardResponse, Standing, SubmitResponse } from '../src/leaderboard-types';
import { cleanName, isAllowedName, NAME_RELEASE_MS, nameKey } from '../src/names';

// DEV comes from .dev.vars, which only `wrangler dev` reads, so production never has it.
type Env = { DB: D1Database; DEV?: string };

const BEST_PER_PLAYER = `
  WITH ranked AS (
    SELECT player_id, eaten, best_combo, status, created_at, city,
           ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY eaten DESC, best_combo DESC, created_at) AS pick,
           COUNT(*) OVER (PARTITION BY player_id) AS attempts
    FROM attempts WHERE day = ?1
  ),
  best AS (
    SELECT *, RANK() OVER (ORDER BY eaten DESC, best_combo DESC) AS rank FROM ranked WHERE pick = 1
  )`;

const TOP_SIZE = 50;

// The top of the list plus the viewer's own row (?2), so a player below the top still sees their place.
const TOP = `${BEST_PER_PLAYER},
  listed AS (SELECT *, ROW_NUMBER() OVER (ORDER BY rank, created_at) AS position FROM best)
  SELECT p.name, l.city, l.eaten, l.best_combo AS bestCombo, l.status, l.attempts, l.rank, l.position,
         l.player_id = ?2 AS you
  FROM listed l JOIN players p ON p.player_id = l.player_id
  WHERE l.position <= ${TOP_SIZE} OR l.player_id = ?2
  ORDER BY l.position`;

const VIEWER_STANDING = `${BEST_PER_PLAYER}
  SELECT rank, (SELECT COUNT(*) FROM best) AS total, (SELECT COUNT(*) FROM best worse WHERE worse.rank > me.rank) AS below
  FROM best me WHERE player_id = ?2`;

// Everyone who emptied the olla, most times first, ties going to whoever did it first; plus the viewer's row.
const HALL = `
  WITH emptied AS (
    SELECT player_id, COUNT(DISTINCT day) AS times, MIN(day) AS first_day, MIN(created_at) AS first_at,
           MAX(city) AS city
    FROM attempts WHERE status = 'complete' GROUP BY player_id
  ),
  listed AS (SELECT *, ROW_NUMBER() OVER (ORDER BY times DESC, first_at) AS position FROM emptied)
  SELECT l.position AS rank, p.name, l.city, l.times, l.first_day AS firstDay, l.position, l.player_id = ?1 AS you
  FROM listed l JOIN players p ON p.player_id = l.player_id
  WHERE l.position <= ${TOP_SIZE} OR l.player_id = ?1
  ORDER BY l.position`;

// Highest attempt number already saved, so attempts must arrive in order: 1, then 2, then 3.
const LAST_ATTEMPT = 'SELECT COALESCE(MAX(attempt), 0) AS last FROM attempts WHERE player_id = ? AND day = ?';

const STANDING = `${BEST_PER_PLAYER}
  SELECT eaten, attempts, rank, (SELECT COUNT(*) FROM best) AS total FROM best WHERE player_id = ?2`;

// INSERT OR IGNORE makes a resent attempt (say, after a timeout) a no-op instead of a second attempt.
const INSERT_ATTEMPT = `INSERT OR IGNORE INTO attempts
  (player_id, day, attempt, eaten, best_combo, status, city, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

// Cloudflare geolocates every request by IP; only the city name is kept.
const cityOf = (request: Request) =>
  ((request as { cf?: IncomingRequestCfProperties }).cf?.city as string | undefined) ?? null;

type Submission = { playerId: string; name: string; day: number; attempt: number; actions: Action[] };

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

const json = (data: unknown, status = 200) => Response.json(data, { status });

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

type Listed = { you: number; position: number };

// Rows come back as the top plus, maybe, the viewer below it; SQLite booleans arrive as 0/1.
function splitTop<T extends Listed>(rows: T[]) {
  const entries = rows.map(({ position, ...row }) => ({ position, entry: { ...row, you: row.you === 1 } }));
  return {
    top: entries.filter((e) => e.position <= TOP_SIZE).map((e) => e.entry),
    you: entries.find((e) => e.position > TOP_SIZE)?.entry ?? null,
  };
}

async function hall(env: Env, request: Request) {
  const me = new URL(request.url).searchParams.get('me') ?? '';
  const { results } = await env.DB.prepare(HALL).bind(me).all<Omit<HallEntry, 'you'> & Listed>();
  return json(splitTop(results) satisfies HallResponse);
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

  // A resend of a saved attempt is fine (INSERT OR IGNORE keeps the first); skipping ahead is not.
  const { last } = (await env.DB.prepare(LAST_ATTEMPT).bind(submission.playerId, submission.day).first<{ last: number }>())!;
  if (submission.attempt > last + 1) return json({ error: 'attempt out of order', next: last + 1 }, 409);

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
  const standing = await env.DB.prepare(STANDING).bind(submission.day, submission.playerId).first<SubmitResponse>();
  return json(standing);
}

const FAKE_NAMES = ['Lucía', 'Mateo', 'Valeria', 'Diego', 'Camila', 'Renzo', 'Ximena', 'Piero', 'Daniela', 'Joaquín'];
const FAKE_CITIES = ['Lima', 'Tingo María', 'Huánuco', 'Iquitos', 'Pucallpa', 'Tarapoto', null];

// Dev panel: a made-up player with one attempt today, written straight to the table (no replay).
async function addFakePlayer(env: Env, emptied: boolean) {
  const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;
  const suffix = crypto.getRandomValues(new Uint16Array(1))[0]! % 1000;
  const name = `${pick(FAKE_NAMES)} ${suffix}`;
  const playerId = `dev-${crypto.randomUUID()}`;
  const eaten = emptied ? POT_SIZE : 10 + Math.floor(Math.random() * 190);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO players (player_id, name, name_key, last_seen) VALUES (?, ?, ?, ?)').bind(
      playerId,
      name,
      nameKey(name),
      now,
    ),
    env.DB.prepare(INSERT_ATTEMPT).bind(playerId, dayNumber(), 1, eaten, Math.floor(Math.random() * 7), emptied ? 'complete' : 'blocked', pick(FAKE_CITIES), now),
  ]);
  return json({ name, eaten });
}

// Static files are served by Workers Assets; only /api/* reaches this handler (see run_worker_first).
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const board = pathname.match(/^\/api\/leaderboard\/(-?\d+)$/);
    if (board && request.method === 'GET') return leaderboard(env, request, Number(board[1]));
    if (pathname === '/api/hall' && request.method === 'GET') return hall(env, request);
    if (pathname === '/api/scores' && request.method === 'POST') return submitScore(env, request);
    if (pathname === '/api/name' && request.method === 'POST') return saveName(env, request);
    if (env.DEV === '1' && pathname === '/api/dev/fake-player' && request.method === 'POST') {
      return addFakePlayer(env, new URL(request.url).searchParams.get('emptied') === '1');
    }
    return json({ error: 'not found' }, 404);
  },
};
