import { Database } from 'bun:sqlite';
import { dayNumber } from '../src/engine/day';
import { ATTEMPTS_PER_DAY } from '../src/engine/attempts';
import { type Action, CELL_COUNT, MAX_PIECES, POT_SIZE, puzzleFor, replay } from '../src/engine/game';
import type { LeaderboardEntry, SubmitResponse } from '../src/leaderboard-types';

const PORT = Number(process.env.PORT ?? 8787);
const db = new Database(process.env.DB_PATH ?? 'selva.sqlite', { create: true });

db.run(`CREATE TABLE IF NOT EXISTS daily_best (
  player_id TEXT NOT NULL,
  name TEXT NOT NULL,
  day INTEGER NOT NULL,
  eaten INTEGER NOT NULL,
  best_combo INTEGER NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, day)
)`);
db.run('CREATE INDEX IF NOT EXISTS daily_best_rank ON daily_best (day, eaten DESC, best_combo DESC, updated_at)');

const topQuery = db.query<LeaderboardEntry, [number]>(
  `SELECT player_id AS playerId, name, eaten, best_combo AS bestCombo, status, attempts,
          RANK() OVER (ORDER BY eaten DESC, best_combo DESC) AS rank
   FROM daily_best WHERE day = ? ORDER BY eaten DESC, best_combo DESC, updated_at LIMIT 50`,
);
const rankQuery = db.query<{ rank: number; total: number }, [number, number, number]>(
  `SELECT (SELECT COUNT(*) FROM daily_best
           WHERE day = ?1 AND (eaten > ?2 OR (eaten = ?2 AND best_combo > ?3))) + 1 AS rank,
          (SELECT COUNT(*) FROM daily_best WHERE day = ?1) AS total`,
);
const existing = db.query<{ eaten: number; best_combo: number; attempts: number }, [string, number]>(
  'SELECT eaten, best_combo, attempts FROM daily_best WHERE player_id = ? AND day = ?',
);
const upsert = db.query(
  `INSERT INTO daily_best (player_id, name, day, eaten, best_combo, status, attempts, updated_at)
   VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7)
   ON CONFLICT (player_id, day) DO UPDATE SET
     name = ?2,
     attempts = attempts + 1,
     eaten = CASE WHEN ?8 THEN ?4 ELSE eaten END,
     best_combo = CASE WHEN ?8 THEN ?5 ELSE best_combo END,
     status = CASE WHEN ?8 THEN ?6 ELSE status END,
     updated_at = CASE WHEN ?8 THEN ?7 ELSE updated_at END`,
);

type Submission = { playerId: string; name: string; day: number; actions: Action[] };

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
  const { playerId, name, day, actions } = body as Record<string, unknown>;
  if (typeof playerId !== 'string' || !/^[\w-]{8,64}$/.test(playerId)) return null;
  if (typeof name !== 'string') return null;
  const cleanName = name.trim().slice(0, 16);
  if (cleanName.length < 2) return null;
  if (typeof day !== 'number' || !Array.isArray(actions) || actions.length > MAX_PIECES * 2) return null;
  const parsed: Action[] = [];
  for (const raw of actions) {
    const action = parseAction(raw);
    if (!action) return null;
    parsed.push(action);
  }
  return { playerId, name: cleanName, day, actions: parsed };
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

        const previous = existing.get(submission.playerId, submission.day);
        if (previous && previous.attempts >= ATTEMPTS_PER_DAY) return json({ error: 'no attempts left' }, 409);
        const ate = POT_SIZE - state.remaining;
        const improves = !previous || ate > previous.eaten || (ate === previous.eaten && state.bestCombo > previous.best_combo);
        upsert.run(
          submission.playerId,
          submission.name,
          submission.day,
          ate,
          state.bestCombo,
          state.status,
          Date.now(),
          improves ? 1 : 0,
        );
        const stored = existing.get(submission.playerId, submission.day)!;
        const { rank, total } = rankQuery.get(submission.day, stored.eaten, stored.best_combo)!;
        return json({ eaten: stored.eaten, attempts: stored.attempts, rank, total } satisfies SubmitResponse);
      },
    },
  },
  fetch: () => json({ error: 'not found' }, 404),
});

console.log(`leaderboard on http://localhost:${PORT}`);
