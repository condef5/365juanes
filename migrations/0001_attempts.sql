-- One row per finished attempt; the ranking keeps each player's best of the day.
CREATE TABLE IF NOT EXISTS attempts (
  player_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  attempt INTEGER NOT NULL CHECK (attempt BETWEEN 1 AND 3),
  name TEXT NOT NULL,
  eaten INTEGER NOT NULL,
  best_combo INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, day, attempt)
);
