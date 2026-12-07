-- venue account (subaccount / position / trader PDA) -> owning wallet
CREATE TABLE IF NOT EXISTS perp_accounts (
  venue LowCardinality(String), account String, wallet String, updated_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(updated_at) ORDER BY (venue, account);

-- per-wallet history backfill status (Phoenix: per-trader history API)
CREATE TABLE IF NOT EXISTS perp_history_progress (
  venue LowCardinality(String), wallet String, done UInt8, trades UInt32, updated_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(updated_at) ORDER BY (venue, wallet);

CREATE TABLE IF NOT EXISTS perp_candles (
  venue LowCardinality(String), market LowCardinality(String), resolution LowCardinality(String), ts DateTime('UTC'),
  open Float64, high Float64, low Float64, close Float64, volume_usd Float64, trades UInt32, ingested_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(ingested_at) ORDER BY (venue, market, resolution, ts);
