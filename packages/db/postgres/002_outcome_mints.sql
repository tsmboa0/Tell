-- Registry of World outcome mints. Mints are closed after markets settle, so metadata is captured
-- the first time a mint is seen and kept forever. See docs/world-onchain.md.

CREATE TABLE IF NOT EXISTS outcome_mints (
  mint         text PRIMARY KEY,
  market_id    text,                 -- mint authority (= close authority = permanent delegate)
  label        text,                 -- metadata name, e.g. "BTC Up", "Real Madrid (Yes)"
  symbol       text,
  side         text NOT NULL DEFAULT 'OTHER',   -- YES (Yes/Up), NO (No/Down), OTHER
  decimals     int,
  uri          text,
  description  text,                 -- full market rule from the metadata URI
  image        text,
  source       text NOT NULL,        -- chain+uri, uri_only (mint already closed), unresolved
  first_seen   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS outcome_mints_market_idx ON outcome_mints(market_id);

-- Learned addresses (makers, fee wallets, vaults, pools), seeded from docs and grown by the ingester.
CREATE TABLE IF NOT EXISTS known_addresses (
  address    text PRIMARY KEY,
  role       text NOT NULL,          -- maker_wallet, maker_inventory, fee_wallet, vault, amm_pool, program
  label      text,
  source     text NOT NULL,          -- seed, learned
  seen_count bigint NOT NULL DEFAULT 1,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE markets ADD COLUMN IF NOT EXISTS series text;          -- e.g. "BTC 15m up/down"
ALTER TABLE markets ADD COLUMN IF NOT EXISTS settlement_spec jsonb; -- machine-readable rule (PLAN.md §15)
