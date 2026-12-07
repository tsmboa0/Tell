-- First trade we've seen per wallet and venue, kept current by materialized views (history backfills lower it).
CREATE TABLE IF NOT EXISTS wallet_first_trade (
  venue      LowCardinality(String),
  wallet     String,
  first_seen SimpleAggregateFunction(min, DateTime('UTC')),
  trades     SimpleAggregateFunction(sum, UInt64)
) ENGINE = AggregatingMergeTree ORDER BY (venue, wallet);

CREATE MATERIALIZED VIEW IF NOT EXISTS wallet_first_trade_world_mv TO wallet_first_trade AS
SELECT 'world' AS venue, taker AS wallet, min(toDateTime(block_time)) AS first_seen, toUInt64(count()) AS trades
FROM world_fills WHERE reverted = 0 GROUP BY wallet;

CREATE MATERIALIZED VIEW IF NOT EXISTS wallet_first_trade_poly_mv TO wallet_first_trade AS
SELECT 'polymarket' AS venue, wallet, min(block_time) AS first_seen, toUInt64(count()) AS trades
FROM poly_trades GROUP BY wallet;

INSERT INTO wallet_first_trade
SELECT 'world', taker, min(toDateTime(block_time)), toUInt64(count()) FROM world_fills FINAL WHERE reverted = 0 GROUP BY taker;

INSERT INTO wallet_first_trade
SELECT 'polymarket', wallet, min(block_time), toUInt64(count()) FROM poly_trades FINAL GROUP BY wallet;
