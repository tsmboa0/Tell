-- 001_init created an (empty, unused) api_keys table with another shape, so 016's CREATE TABLE IF NOT EXISTS was a
-- no-op. Bring it to the shape the API uses; scopes and rate_limit stay for later.
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS key_hash text;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS last_used_at timestamptz;
UPDATE api_keys SET key_hash = hash WHERE key_hash IS NULL;
UPDATE api_keys SET name = 'key' WHERE name IS NULL;
ALTER TABLE api_keys ALTER COLUMN name SET NOT NULL;
ALTER TABLE api_keys ALTER COLUMN key_hash SET NOT NULL;
ALTER TABLE api_keys ALTER COLUMN hash DROP NOT NULL;
ALTER TABLE api_keys ALTER COLUMN user_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS api_keys_key_hash ON api_keys (key_hash);
CREATE INDEX IF NOT EXISTS api_keys_user ON api_keys (user_id, created_at DESC);
