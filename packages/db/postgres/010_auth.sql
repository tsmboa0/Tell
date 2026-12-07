-- Accounts: a user signs in with Google and/or a wallet (Solana or EVM). Identities attach to one user, so a wallet
-- connected after a Google sign-in lands on the same account. Sessions are opaque tokens; only their sha256 is stored.
ALTER TABLE users ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text;

CREATE TABLE IF NOT EXISTS user_identities (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL,                 -- google | solana | evm
  subject    text NOT NULL,                 -- Google "sub", or the wallet address (EVM lower-cased)
  email      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used  timestamptz,
  PRIMARY KEY (kind, subject)
);
CREATE INDEX IF NOT EXISTS user_identities_user_idx ON user_identities(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  user_agent text
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

-- one-time sign-in messages for wallets (10-minute life)
CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce      text PRIMARY KEY,
  address    text NOT NULL,
  chain      text NOT NULL,                 -- solana | evm
  message    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz
);
