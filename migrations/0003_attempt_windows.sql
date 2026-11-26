-- Daily attempts are numbered 1-6 (two per 8-hour Lima window). The original
-- check only allowed 1-3; SQLite cannot alter a CHECK, so the table is rebuilt.
CREATE TABLE attempts_windows (
  player_id TEXT NOT NULL REFERENCES players (player_id),
  day INTEGER NOT NULL,
  attempt INTEGER NOT NULL CHECK (attempt BETWEEN 1 AND 6),
  eaten INTEGER NOT NULL,
  best_combo INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('complete', 'blocked')),
  city TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, day, attempt)
);

INSERT INTO attempts_windows SELECT * FROM attempts;
DROP TABLE attempts;
ALTER TABLE attempts_windows RENAME TO attempts;
CREATE INDEX attempts_by_day ON attempts (day);
