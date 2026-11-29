import type { FreeLeaderboardEntry, HallEntry, LeaderboardEntry } from '../src/leaderboard-types';

export const TOP_SIZE = 50;

// Best attempt per player that day, then a competitive rank (ties share a rank; the next rank skips).
export const BEST_PER_PLAYER = `
  WITH ranked AS (
    SELECT player_id, eaten, best_combo, status, created_at, city,
           ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY eaten DESC, best_combo DESC, created_at) AS pick,
           COUNT(*) OVER (PARTITION BY player_id) AS attempts
    FROM attempts WHERE day = ?1
  ),
  best AS (
    SELECT *, RANK() OVER (ORDER BY eaten DESC, best_combo DESC) AS rank FROM ranked WHERE pick = 1
  )`;

// Everyone whose competitive rank is at least as good as the player in position 50, so a tie at the
// cutoff isn't split; plus the viewer's own row (?2) when they fall below that group.
export const TOP = `${BEST_PER_PLAYER},
  listed AS (SELECT *, ROW_NUMBER() OVER (ORDER BY rank, created_at) AS position FROM best),
  cutoff AS (
    SELECT COALESCE(
      (SELECT rank FROM listed WHERE position = ${TOP_SIZE}),
      (SELECT MAX(rank) FROM listed)
    ) AS rank
  )
  SELECT p.name, l.city, l.eaten, l.best_combo AS bestCombo, l.status, l.attempts, l.rank, l.position,
         l.player_id = ?2 AS you
  FROM listed l JOIN players p ON p.player_id = l.player_id
  WHERE l.rank <= (SELECT rank FROM cutoff) OR l.player_id = ?2
  ORDER BY l.position`;

export const VIEWER_STANDING = `${BEST_PER_PLAYER}
  SELECT rank, (SELECT COUNT(*) FROM best) AS total, (SELECT COUNT(*) FROM best worse WHERE worse.rank > me.rank) AS below
  FROM best me WHERE player_id = ?2`;

// Everyone who emptied the olla (except players who later lost their name), most times first, ties
// going to whoever did it first. City comes from the most recent complete attempt, not MAX(city).
export const HALL = `
  WITH completes AS (
    SELECT player_id, day, city, created_at, attempt,
           ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY created_at DESC, day DESC, attempt DESC) AS recency
    FROM attempts WHERE status = 'complete'
  ),
  emptied AS (
    SELECT c.player_id, COUNT(DISTINCT c.day) AS times, MIN(c.day) AS first_day, MIN(c.created_at) AS first_at,
           MAX(CASE WHEN c.recency = 1 THEN c.city END) AS city
    FROM completes c
    JOIN players p ON p.player_id = c.player_id
    WHERE p.name_key NOT LIKE 'released:%'
    GROUP BY c.player_id
  ),
  listed AS (SELECT *, ROW_NUMBER() OVER (ORDER BY times DESC, first_at) AS position FROM emptied)
  SELECT l.position AS rank, p.name, l.city, l.times, l.first_day AS firstDay, l.position, l.player_id = ?1 AS you
  FROM listed l JOIN players p ON p.player_id = l.player_id
  WHERE l.position <= ${TOP_SIZE} OR l.player_id = ?1
  ORDER BY l.position`;

export const LAST_ATTEMPT = 'SELECT COALESCE(MAX(attempt), 0) AS last FROM attempts WHERE player_id = ? AND day = ?';

export const STANDING = `${BEST_PER_PLAYER}
  SELECT eaten, attempts, rank, (SELECT COUNT(*) FROM best) AS total FROM best WHERE player_id = ?2`;

export const INSERT_ATTEMPT = `INSERT OR IGNORE INTO attempts
  (player_id, day, attempt, eaten, best_combo, status, city, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

// Parks the unique name_key and replaces the public name so the hall and history don't keep showing
// a name someone else may now hold.
export const RELEASE_PLAYER = `UPDATE players SET name = ?, name_key = 'released:' || player_id WHERE player_id = ?`;

/**
 * A resend of a saved attempt replays to the same juanes and status; anything else is a different play.
 * best_combo is left out on purpose: a row repaired by hand may lack it, and the resend then fills it in.
 */
export function isSameResult(saved: { eaten: number; status: string }, eaten: number, status: string) {
  return saved.eaten === eaten && saved.status === status;
}

// A verified resend may carry a higher combo than a hand-repaired row; keep the higher one.
export const RAISE_BEST_COMBO = `UPDATE attempts SET best_combo = ?4
  WHERE player_id = ?1 AND day = ?2 AND attempt = ?3 AND best_combo < ?4`;

export type Listed = { you: number; position: number; rank: number };

// Rows come back as the cutoff group plus, maybe, the viewer below it; SQLite booleans arrive as 0/1.
export function splitTop<T extends Listed>(rows: T[]) {
  const entries = rows.map(({ position, ...row }) => ({
    position,
    rank: row.rank,
    entry: { ...row, you: row.you === 1 } as Omit<T, 'you' | 'position'> & { you: boolean },
  }));
  const cutoffRank = entries.find((e) => e.position === TOP_SIZE)?.rank ?? null;
  const inTop = (e: (typeof entries)[0]) => cutoffRank === null || e.rank <= cutoffRank;
  return {
    top: entries.filter(inTop).map((e) => e.entry),
    you: entries.find((e) => !inTop(e))?.entry ?? null,
  };
}

// Free mode: best run per active player (excluding released names), ties share a rank and earlier record orders first.
export const FREE_RANKED = `
  WITH ranked AS (
    SELECT f.player_id, f.eaten, f.pieces, f.city, f.created_at,
           RANK() OVER (ORDER BY f.eaten DESC) AS rank
    FROM free_best f
    JOIN players p ON p.player_id = f.player_id
    WHERE p.name_key NOT LIKE 'released:%'
  )`;

export const FREE_TOP = `${FREE_RANKED},
  listed AS (SELECT *, ROW_NUMBER() OVER (ORDER BY rank, created_at) AS position FROM ranked),
  cutoff AS (
    SELECT COALESCE(
      (SELECT rank FROM listed WHERE position = ${TOP_SIZE}),
      (SELECT MAX(rank) FROM listed)
    ) AS rank
  )
  SELECT p.name, l.city, l.eaten, l.pieces, l.rank, l.position,
         l.player_id = ?1 AS you
  FROM listed l JOIN players p ON p.player_id = l.player_id
  WHERE l.rank <= (SELECT rank FROM cutoff) OR l.player_id = ?1
  ORDER BY l.position`;

export const FREE_VIEWER_STANDING = `${FREE_RANKED}
  SELECT rank, (SELECT COUNT(*) FROM ranked) AS total, (SELECT COUNT(*) FROM ranked worse WHERE worse.rank > me.rank) AS below
  FROM ranked me WHERE player_id = ?1`;

export const FREE_STANDING = `${FREE_RANKED}
  SELECT eaten, pieces, rank, (SELECT COUNT(*) FROM ranked) AS total FROM ranked WHERE player_id = ?1`;

export const UPSERT_FREE_BEST = `INSERT INTO free_best (player_id, eaten, pieces, seed, city, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT (player_id) DO UPDATE SET
    eaten = excluded.eaten,
    pieces = excluded.pieces,
    seed = excluded.seed,
    city = excluded.city,
    created_at = excluded.created_at
  WHERE excluded.eaten > free_best.eaten`;

// Re-export the row types the worker uses when preparing these queries, so call sites stay typed.
export type { FreeLeaderboardEntry, HallEntry, LeaderboardEntry };
