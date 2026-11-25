import { Database } from 'bun:sqlite';
import { dayNumber } from '../src/engine/day';
import { ATTEMPTS_PER_DAY } from '../src/engine/attempts';
import { type Action, CELL_COUNT, MAX_PIECES, POT_SIZE, puzzleFor, replay } from '../src/engine/game';
import type { LeaderboardEntry, SubmitResponse } from '../src/leaderboard-types';

const PORT = Number(process.env.PORT ?? 8787);
const db = new Database(process.env.DB_PATH ?? 'selva.sqlite', { create: true });

db.run(`CREATE TABLE IF NOT EXISTS attempts (
  player_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  attempt INTEGER NOT NULL CHECK (attempt BETWEEN 1 AND ${ATTEMPTS_PER_DAY}),
  name TEXT NOT NULL,
  eaten INTEGER NOT NULL,
  best_combo INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, day, attempt)
)`);

const BEST_PER_PLAYER = `
  WITH ranked AS (
    SELECT player_id, name, eaten, best_combo, status, created_at,
           ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY eaten DESC, best_combo DESC, created_at) AS pick,
           COUNT(*) OVER (PARTITION BY player_id) AS attempts
    FROM attempts WHERE day = ?1
  ),
  best AS (
    SELECT *, RANK() OVER (ORDER BY eaten DESC, best_combo DESC) AS rank FROM ranked WHERE pick = 1
  )`;

const topQuery = db.query<LeaderboardEntry, [number]>(
  `${BEST_PER_PLAYER}
   SELECT player_id AS playerId, name, eaten, best_combo AS bestCombo, status, attempts, rank
   FROM best ORDER BY rank, created_at LIMIT 50`,
);
const standingQuery = db.query<SubmitResponse, [number, string]>(
  `${BEST_PER_PLAYER}
   SELECT eaten, attempts, rank, (SELECT COUNT(*) FROM best) AS total FROM best WHERE player_id = ?2`,
);
const insertAttempt = db.query(
  `INSERT OR IGNORE INTO attempts (player_id, day, attempt, name, eaten, best_combo, status, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
);

type Submission = { playerId: string; name: string; day: number; attempt: number; actions: Action[] };

const isCell = (cell: unknown): cell is number =>
  typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < CELL_COUNT;

function parseAction(raw: unknown): Action | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { type, cell, orientation, item } = raw as Record<string, unknown>;
  if (type === 'place' && isCell(cell) && (orientation === 'horizontal' || orientation === 'vertical')) {
    return { type, cell, orientation };
  }
  if (type === 'chili' && isCell(cell)) return { type, cell };
  if (type === 'activate' && (item === 'peek' || item === 'rotate')) return { type, item };
  return null;
}

function parseSubmission(body: unknown): Submission | null {
  if (typeof body !== 'object' || body === null) return null;
  const { playerId, name, day, attempt, actions } = body as Record<string, unknown>;
  if (typeof playerId !== 'string' || !/^[\w-]{8,64}$/.test(playerId)) return null;
  if (typeof name !== 'string') return null;
  const cleanName = name.trim().slice(0, 16);
  if (cleanName.length < 2) return null;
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
  return { playerId, name: cleanName, day, attempt, actions: parsed };
}

const json = (data: unknown, status = 200) => Response.json(data, { status });

Bun.serve({
  port: PORT,
  routes: {
    '/api/leaderboard/:day': (req) => {
      const day = Number(req.params.day);
      if (!Number.isInteger(day)) return json({ error: 'invalid day' }, 400);
      return json(topQuery.all(day));
    },
    '/api/scores': {
      POST: async (req) => {
        const submission = parseSubmission(await req.json().catch(() => null));
        if (!submission) return json({ error: 'invalid submission' }, 400);

        const today = dayNumber();
        if (submission.day !== today && submission.day !== today - 1) {
          return json({ error: 'day closed' }, 409);
        }

        const state = replay(puzzleFor(submission.day), submission.actions);
        if (!state) return json({ error: 'illegal action' }, 422);
        if (state.status === 'playing') return json({ error: 'game not finished' }, 422);

        // INSERT OR IGNORE makes a resent attempt (say, after a timeout) a no-op instead of a second attempt.
        insertAttempt.run(
          submission.playerId,
          submission.day,
          submission.attempt,
          submission.name,
          POT_SIZE - state.remaining,
          state.bestCombo,
          state.status,
          Date.now(),
        );
        return json(standingQuery.get(submission.day, submission.playerId)!);
      },
    },
  },
  fetch: () => json({ error: 'not found' }, 404),
});

console.log(`leaderboard on http://localhost:${PORT}`);
