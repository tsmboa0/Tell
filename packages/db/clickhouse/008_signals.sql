-- Signal engine (services/signals). docs/signals.md

-- First time each wallet traded on a venue (rebuilt by the engine; used for "fresh wallet").
CREATE TABLE IF NOT EXISTS wallet_first_seen (
  venue LowCardinality(String), wallet String, first_seen DateTime('UTC'), computed_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(computed_at) ORDER BY (venue, wallet);

-- Backtest output: every signal the engine would have fired on history, with how it turned out.
CREATE TABLE IF NOT EXISTS signal_backtest (
  run_id        String,
  type          LowCardinality(String),
  venue         LowCardinality(String),
  trade_id      String,
  fired_at      DateTime('UTC'),
  market_id     String,
  category      LowCardinality(String),
  wallet        String,
  direction     Enum8('YES' = 1, 'NO' = 2),
  price         Float64,           -- price paid for the outcome bought
  notional_usd  Float64,
  score         UInt8,
  reasons       String,            -- JSON
  resolved      UInt8,
  won           Nullable(UInt8)
) ENGINE = MergeTree ORDER BY (run_id, type, venue, fired_at);
