-- World outcomes are not always Yes/No (also Up/Down), and trades carry routing detail.
-- Tables were empty when this ran, so they are recreated. See docs/world-onchain.md.

DROP VIEW IF EXISTS market_candles_1m_mv;
DROP TABLE IF EXISTS market_candles_1m;
DROP TABLE IF EXISTS world_fills;
DROP TABLE IF EXISTS world_market_events;

CREATE TABLE world_fills (
  id               String,
  signature        String,
  slot             UInt64,
  block_time       DateTime64(3, 'UTC'),
  leg              UInt8,
  market_id        String,                       -- mint authority of the outcome mint; 'mint:<mint>' until resolved
  outcome_mint     String,
  outcome_label    LowCardinality(String),       -- e.g. "BTC Up", "Real Madrid (Yes)"
  outcome_side     Enum8('YES' = 1, 'NO' = 2, 'OTHER' = 3),
  side             Enum8('BUY' = 1, 'SELL' = 2),
  taker            String,                       -- position holder
  payer            String,                       -- CASH payer (buy) or proceeds destination (sell)
  maker            String,
  maker_program    LowCardinality(String),       -- janus, mint-maker, tri-maker
  route            LowCardinality(String),       -- inventory, mint, merge, hybrid
  qty              Decimal(38, 6),
  minted_qty       Decimal(38, 6),
  inventory_qty    Decimal(38, 6),
  price            Decimal(18, 8),               -- ex-fee
  effective_price  Decimal(18, 8),
  implied_yes      Decimal(18, 8),               -- price of the YES/Up side implied by this fill
  notional_usd     Decimal(38, 6),               -- CASH the user paid or received (CASH ~ USD)
  fee_usd          Decimal(38, 6),
  fee_bps          UInt32,
  paid_with_mint   LowCardinality(String),       -- '' when paid in CASH
  swap_source      String,
  needs_review     UInt8,
  reverted         UInt8 DEFAULT 0,
  ingested_at      DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(ingested_at)
PARTITION BY toYYYYMM(block_time)
ORDER BY (market_id, block_time, id);

CREATE TABLE world_market_events (
  id           String,
  signature    String,
  slot         UInt64,
  block_time   DateTime64(3, 'UTC'),
  market_id    String,
  kind         Enum8('initialize' = 1, 'split' = 2, 'merge' = 3, 'determine_outcome' = 4,
                     'redeem' = 5, 'close' = 6, 'delegate_transfer' = 7, 'burn' = 8, 'other' = 9),
  wallet       String,
  mint         String,
  amount       Decimal(38, 6),
  outcome_bps  Nullable(UInt16),
  reverted     UInt8 DEFAULT 0,
  ingested_at  DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(ingested_at)
ORDER BY (market_id, block_time, id);

CREATE TABLE market_candles_1m (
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

CREATE MATERIALIZED VIEW market_candles_1m_mv TO market_candles_1m AS
SELECT
  market_id,
  toStartOfMinute(block_time)                              AS ts,
  argMinState(implied_yes, block_time)                     AS open,
  max(implied_yes)                                         AS high,
  min(implied_yes)                                         AS low,
  argMaxState(implied_yes, block_time)                     AS close,
  sum(notional_usd)                                        AS volume_usd,
  toUInt64(count())                                        AS trades,
  sumIf(notional_usd, side = 'BUY' AND outcome_side = 'YES') AS buy_yes_usd,
  sumIf(notional_usd, side = 'BUY' AND outcome_side = 'NO')  AS buy_no_usd
FROM world_fills
WHERE reverted = 0
GROUP BY market_id, ts;
