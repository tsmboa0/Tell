-- Operator instructions (docs/world-onchain.md, "Operator instructions").
ALTER TABLE world_market_events ADD COLUMN IF NOT EXISTS market_onchain String DEFAULT '';

CREATE TABLE IF NOT EXISTS world_price_posts (
  id              String,
  signature       String,
  block_time      DateTime64(3, 'UTC'),
  market_id       String,          -- canonical id when known at write time, else ''
  market_onchain  String,          -- on-chain market account (always set)
  feed_id         String,          -- 32-byte hex, starts 0002 (looks like Chainlink Data Streams)
  window_start    DateTime64(3, 'UTC'),
  window_end      DateTime64(3, 'UTC'),
  open_raw        Nullable(UInt64),
  close_raw       Nullable(UInt64),
  operator        String,
  ingested_at     DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(ingested_at)
ORDER BY (market_onchain, window_start, id);
