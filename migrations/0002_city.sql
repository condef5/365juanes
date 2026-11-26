-- Approximate city of the player when the attempt was sent (Cloudflare's IP geolocation). No IP is stored.
ALTER TABLE attempts ADD COLUMN city TEXT;
CREATE INDEX IF NOT EXISTS attempts_day_city ON attempts (day, city);
