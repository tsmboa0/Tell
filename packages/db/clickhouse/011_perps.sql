-- Perps across venues (Velocity = Drift v2 fork, Jupiter Perps, Phoenix Perps). One row per fill/position change.
-- side: the trader's (taker's) direction. account: venue-level account (subaccount/position); wallet: owner, when known.
CREATE TABLE IF NOT EXISTS perp_trades (
  venue        LowCardinality(String),       -- velocity | jupiter | phoenix
  market       LowCardinality(String),       -- SOL-PERP, BTC-PERP, ...
  block_time   DateTime64(3, 'UTC'),
  id           String,                       -- venue:tx:index
  tx           String,
  slot         UInt64,
  kind         LowCardinality(String),       -- fill | increase | decrease | liquidation | close
  side         Enum8('long' = 1, 'short' = 2),
  account      String,
  wallet       String DEFAULT '',
  counterparty String DEFAULT '',
  base         Float64,                      -- size in the base asset
  notional_usd Float64,
  price        Float64,
  oracle_price Float64 DEFAULT 0,
  fee_usd      Float64 DEFAULT 0,
  leverage     Float32 DEFAULT 0,
  pnl_usd      Nullable(Float64),
  ingested_at  DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(ingested_at)
PARTITION BY toYYYYMM(block_time)
ORDER BY (venue, market, block_time, id);

CREATE TABLE IF NOT EXISTS perp_funding (
  venue       LowCardinality(String),
  market      LowCardinality(String),
  ts          DateTime('UTC'),
  rate        Float64,                       -- funding rate for the period (fraction)
  rate_long   Float64 DEFAULT 0,
  rate_short  Float64 DEFAULT 0,
  oracle_twap Float64 DEFAULT 0,
  mark_twap   Float64 DEFAULT 0,
  ingested_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(ingested_at)
ORDER BY (venue, market, ts);

-- same trades by trader, for wallet pages and trader skill
CREATE TABLE IF NOT EXISTS perp_trades_by_account (
  account String, wallet String, venue LowCardinality(String), market LowCardinality(String), block_time DateTime64(3, 'UTC'),
  id String, kind LowCardinality(String), side Enum8('long' = 1, 'short' = 2), base Float64, notional_usd Float64, price Float64,
  leverage Float32, pnl_usd Nullable(Float64), ingested_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(ingested_at)
ORDER BY (account, block_time, id);

CREATE MATERIALIZED VIEW IF NOT EXISTS perp_trades_by_account_mv TO perp_trades_by_account AS
SELECT account, wallet, venue, market, block_time, id, kind, side, base, notional_usd, price, leverage, pnl_usd, ingested_at FROM perp_trades;
