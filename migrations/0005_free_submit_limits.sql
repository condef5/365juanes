-- Hourly free-mode submissions, keyed by player id or a hash of the client IP
-- (the IP itself is not stored). Used to cap ranking entries, not to punish local play.
CREATE TABLE free_submits (
  kind TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  submitted_at INTEGER NOT NULL
);

CREATE INDEX free_submits_window ON free_submits (kind, key_hash, submitted_at);
