-- Tell: ClickHouse schema (events, time series, features). See PLAN.md §11.1.

CREATE TABLE IF NOT EXISTS world_fills (
  id               String,
  signature        String,
  slot             UInt64,
  block_time       DateTime64(3, 'UTC'),
  market_id        String,
  outcome          Enum8('YES' = 1, 'NO' = 2),
  side             Enum8('BUY' = 1, 'SELL' = 2),
  taker            String,
  maker            String,
  maker_label      LowCardinality(String),
  qty              Decimal(38, 6),
  price            Decimal(18, 8),
  effective_price  Decimal(18, 8),
  implied_yes      Decimal(18, 8),
  notional_usd     Decimal(38, 6),
  fee_usd          Decimal(38, 6),
  fee_ubps         UInt32,
  route            LowCardinality(String),
  reverted         UInt8 DEFAULT 0,
  ingested_at      DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(ingested_at)
PARTITION BY toYYYYMM(block_time)
ORDER BY (market_id, block_time, id);

CREATE TABLE IF NOT EXISTS world_market_events (
  id           String,
  signature    String,
  slot         UInt64,
  block_time   DateTime64(3, 'UTC'),
  market_id    String,
  kind         Enum8('initialize' = 1, 'split' = 2, 'merge' = 3, 'determine_outcome' = 4,
                     'redeem' = 5, 'close' = 6, 'delegate_transfer' = 7, 'other' = 8),
  wallet       String,
  amount       Decimal(38, 6),
  outcome_bps  Nullable(UInt16),
  signer       String,
  reverted     UInt8 DEFAULT 0,
  ingested_at  DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(ingested_at)
ORDER BY (market_id, block_time, id);

CREATE TABLE IF NOT EXISTS transfers (
  id          String,
  signature   String,
  block_time  DateTime64(3, 'UTC'),
  mint        LowCardinality(String),
  from_owner  String,
  to_owner    String,
  amount      Decimal(38, 9),
  amount_usd  Decimal(38, 6),
  ingested_at DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(ingested_at)
ORDER BY (to_owner, block_time, id);

CREATE TABLE IF NOT EXISTS world_positions (
  wallet     String,
  market_id  String,
  outcome    Enum8('YES' = 1, 'NO' = 2),
  as_of      DateTime64(3, 'UTC'),
  qty        Decimal(38, 6),
  avg_cost   Decimal(18, 8),
  realized   Decimal(38, 6)
) ENGINE = ReplacingMergeTree(as_of)
ORDER BY (wallet, market_id, outcome);

CREATE TABLE IF NOT EXISTS market_candles_1m (
  market_id    String,
  ts           DateTime('UTC'),
  open         AggregateFunction(argMin, Decimal(18, 8), DateTime64(3, 'UTC')),
  high         SimpleAggregateFunction(max, Decimal(18, 8)),
  low          SimpleAggregateFunction(min, Decimal(18, 8)),
  close        AggregateFunction(argMax, Decimal(18, 8), DateTime64(3, 'UTC')),
  volume_usd   SimpleAggregateFunction(sum, Decimal(38, 6)),
  trades       SimpleAggregateFunction(sum, UInt64),
  buy_yes_usd  SimpleAggregateFunction(sum, Decimal(38, 6)),
  buy_no_usd   SimpleAggregateFunction(sum, Decimal(38, 6))
) ENGINE = AggregatingMergeTree
ORDER BY (market_id, ts);

CREATE MATERIALIZED VIEW IF NOT EXISTS market_candles_1m_mv TO market_candles_1m AS
SELECT
  market_id,
  toStartOfMinute(block_time)                         AS ts,
  argMinState(implied_yes, block_time)                AS open,
  max(implied_yes)                                    AS high,
  min(implied_yes)                                    AS low,
  argMaxState(implied_yes, block_time)                AS close,
  sum(notional_usd)                                   AS volume_usd,
  toUInt64(count())                                   AS trades,
  sumIf(notional_usd, side = 'BUY' AND outcome = 'YES') AS buy_yes_usd,
  sumIf(notional_usd, side = 'BUY' AND outcome = 'NO')  AS buy_no_usd
FROM world_fills
WHERE reverted = 0
GROUP BY market_id, ts;

CREATE TABLE IF NOT EXISTS oracle_prices (
  feed String, ts DateTime64(3, 'UTC'), price Float64, conf Float64
) ENGINE = MergeTree ORDER BY (feed, ts);

CREATE TABLE IF NOT EXISTS ext_prices (
  venue LowCardinality(String), ext_market_id String, ts DateTime64(3, 'UTC'), yes_price Float64
) ENGINE = MergeTree ORDER BY (venue, ext_market_id, ts);

CREATE TABLE IF NOT EXISTS ext_trades (
  venue LowCardinality(String), ext_market_id String, ts DateTime64(3, 'UTC'),
  wallet Nullable(String), side String, outcome String, qty Float64, price Float64, notional_usd Float64
) ENGINE = MergeTree ORDER BY (venue, ext_market_id, ts);

CREATE TABLE IF NOT EXISTS news_events (
  id String, ts DateTime64(3, 'UTC'), source String, url String, title String,
  lang LowCardinality(String), embedding Array(Float32)
) ENGINE = ReplacingMergeTree ORDER BY (ts, id);

CREATE TABLE IF NOT EXISTS perps_fills (
  id String, venue LowCardinality(String), block_time DateTime64(3, 'UTC'),
  market LowCardinality(String), wallet String, side Enum8('LONG' = 1, 'SHORT' = 2),
  action LowCardinality(String), size_usd Decimal(38, 6), price Float64, leverage Float32, fee_usd Decimal(38, 6)
) ENGINE = ReplacingMergeTree ORDER BY (venue, market, block_time, id);

CREATE TABLE IF NOT EXISTS perps_positions (
  venue LowCardinality(String), wallet String, market LowCardinality(String), as_of DateTime64(3, 'UTC'),
  side Enum8('LONG' = 1, 'SHORT' = 2), size_usd Decimal(38, 6), entry Float64, liq_price Float64,
  leverage Float32, upnl_usd Decimal(38, 6)
) ENGINE = ReplacingMergeTree(as_of) ORDER BY (venue, market, wallet);

CREATE TABLE IF NOT EXISTS perps_liquidations (
  id String, venue LowCardinality(String), block_time DateTime64(3, 'UTC'), market LowCardinality(String),
  wallet String, side Enum8('LONG' = 1, 'SHORT' = 2), size_usd Decimal(38, 6), price Float64
) ENGINE = ReplacingMergeTree ORDER BY (venue, market, block_time, id);

CREATE TABLE IF NOT EXISTS perps_funding (
  venue LowCardinality(String), market LowCardinality(String), ts DateTime('UTC'),
  rate_hourly Float64, oi_long_usd Float64, oi_short_usd Float64, mark Float64, oracle Float64
) ENGINE = MergeTree ORDER BY (venue, market, ts);

CREATE TABLE IF NOT EXISTS trade_features (
  fill_id String, block_time DateTime64(3, 'UTC'), market_id String, wallet String, entity_id Nullable(String),
  notional_usd Float64, size_vs_liquidity Float64, price Float64, surprise Float64,
  wallet_age_hours Float64, wallet_prior_trades UInt32, funded_minutes_before Nullable(Float64),
  funder_entity_skill_pct Nullable(Float32), entity_skill_pct Nullable(Float32), category LowCardinality(String),
  hours_to_resolution Float64, knowability Float32, news_hits_24h UInt16, ext_price_gap Nullable(Float64),
  vol_zscore_1h Float64, concurrent_entity_wallets UInt16, maker_label LowCardinality(String),
  label_resolved_direction Nullable(UInt8), label_lead_minutes Nullable(Float64), label_informed Nullable(UInt8),
  ingested_at DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(ingested_at) ORDER BY (market_id, block_time, fill_id);

-- Ingestion bookkeeping: cursors per source so restarts resume exactly where they stopped
CREATE TABLE IF NOT EXISTS ingest_cursors (
  source String, cursor String, updated_at DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(updated_at) ORDER BY source;

-- RPC credit meter (PLAN.md §10 / Helius budget)
CREATE TABLE IF NOT EXISTS rpc_usage (
  ts DateTime('UTC'), method LowCardinality(String), calls UInt32, credits UInt32
) ENGINE = SummingMergeTree ORDER BY (ts, method);
