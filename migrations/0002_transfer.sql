-- One active transfer code per player. The plaintext code is never stored, only its hash.
-- Creating a new code replaces this row. Redeeming deletes it (single use, ~15 minutes).
CREATE TABLE transfer_codes (
  player_id TEXT PRIMARY KEY REFERENCES players (player_id),
  code_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- Failed redeem attempts, keyed by a hash of the client IP (the IP itself is not stored).
-- Used to lock out repeated guesses.
CREATE TABLE transfer_tries (
  ip_hash TEXT PRIMARY KEY,
  failures INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL
);
