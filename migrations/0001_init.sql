-- One row per player. The ranking reads names from here; name_key is the name without case, accents,
-- spaces or punctuation ("Fránk T" = "frank-t"), so only one player can hold a name (rules in src/names.ts).
CREATE TABLE players (
  player_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  last_seen INTEGER NOT NULL
);

-- One row per finished attempt, replayed and scored by the Worker. The ranking keeps each player's best of the day.
-- city is Cloudflare's approximate IP geolocation; the IP itself is never stored.
CREATE TABLE attempts (
  player_id TEXT NOT NULL REFERENCES players (player_id),
  day INTEGER NOT NULL,
  attempt INTEGER NOT NULL CHECK (attempt BETWEEN 1 AND 3),
  eaten INTEGER NOT NULL,
  best_combo INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('complete', 'blocked')),
  city TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, day, attempt)
);

-- Every ranking query filters by day; the primary key starts with player_id, so it can't serve that.
CREATE INDEX attempts_by_day ON attempts (day);
