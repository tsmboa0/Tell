-- On-chain resolutions keyed by the market account, so they can be stored before the market itself is registered.
CREATE TABLE IF NOT EXISTS market_resolutions (
  onchain_id   text PRIMARY KEY,
  outcome_bps  int NOT NULL,          -- 10000 = YES/Up, 0 = NO/Down
  signature    text NOT NULL,
  operator     text,
  resolved_at  timestamptz NOT NULL
);
