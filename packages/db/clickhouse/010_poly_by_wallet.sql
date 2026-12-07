-- Polymarket trades sorted by wallet, for wallet pages, wallet history and skill (poly_trades is sorted by market).
-- Kept current by a materialized view; the one-off backfill is run separately (scripts/server.sh backfill-poly-wallets).
CREATE TABLE IF NOT EXISTS poly_trades_by_wallet (
  wallet       String,
  block_time   DateTime('UTC'),
  id           String,
  market_id    String,
  side         Enum8('BUY' = 1, 'SELL' = 2),
  outcome_side Enum8('YES' = 1, 'NO' = 2, 'OTHER' = 3),
  outcome      LowCardinality(String),
  price        Float64,
  implied_yes  Float64,
  notional_usd Float64,
  size         Float64,
  tx_hash      String,
  ingested_at  DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(ingested_at)
ORDER BY (wallet, block_time, id);

CREATE MATERIALIZED VIEW IF NOT EXISTS poly_trades_by_wallet_mv TO poly_trades_by_wallet AS
SELECT wallet, block_time, id, market_id, side, outcome_side, outcome, price, implied_yes, notional_usd, size, tx_hash, ingested_at
FROM poly_trades;
