-- Best free-mode run per player (endless, no combos, unlimited attempts).
-- Kept separate from daily `attempts` so it never mixes with daily limits or "Olla vacía".
CREATE TABLE free_best (
  player_id TEXT PRIMARY KEY REFERENCES players (player_id),
  eaten INTEGER NOT NULL,
  pieces INTEGER NOT NULL,
  seed INTEGER NOT NULL,
  city TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX free_best_rank ON free_best (eaten DESC, created_at ASC);
