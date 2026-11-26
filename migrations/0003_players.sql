-- One row per player: the ranking reads names from here. name_key is the name without case, accents,
-- spaces or punctuation, so "Fránk T" and "frank-t" count as the same name and only one player can hold it.
CREATE TABLE IF NOT EXISTS players (
  player_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  last_seen INTEGER NOT NULL
);
