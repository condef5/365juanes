-- Web Push subscriptions for notifying players when new daily attempts open.
-- No FK on players so players can subscribe before choosing a ranking name.
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_notified_at INTEGER
);

CREATE INDEX push_subscriptions_by_player ON push_subscriptions (player_id);
