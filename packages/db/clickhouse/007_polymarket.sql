-- Polymarket trades (Data API v2, taker rows with the taker's proxy wallet). docs/polymarket.md
CREATE TABLE IF NOT EXISTS poly_trades (
  id              String,                  -- sha256(tx_hash|wallet|token|side|size|price|ts), first 32 hex
  condition_id    String,
  market_id       String,                  -- 'pm:' || condition_id
  token_id        String,
  outcome         LowCardinality(String),
  outcome_index   UInt16,
  outcome_side    Enum8('YES' = 1, 'NO' = 2, 'OTHER' = 3),
  wallet          String,                  -- proxy wallet
  side            Enum8('BUY' = 1, 'SELL' = 2),
  size            Float64,                 -- shares
  price           Float64,                 -- USDC per share, 0..1
  notional_usd    Float64,
  implied_yes     Float64,
  block_time      DateTime('UTC'),
  tx_hash         String,
  event_slug      LowCardinality(String),
  ingested_at     DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(ingested_at)
PARTITION BY toYYYYMM(block_time)
ORDER BY (market_id, block_time, id);
