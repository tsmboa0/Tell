-- Intelligence layer: market metadata from Postgres, wallet positions. See PLAN.md §12.2.

-- markets_dict (live view of Postgres markets) is created at runtime by services/intel (ensureDictionary),
-- because its connection details depend on where Postgres runs (local Docker vs Railway private network).

-- One row per wallet x market x outcome. Rebuilt in full by the intel service (cheap at this scale,
-- and immune to duplicate inserts upstream because it reads world_fills FINAL).
CREATE TABLE IF NOT EXISTS wallet_positions (
  wallet          String,
  market_id       String,
  outcome_mint    String,
  outcome_side    Enum8('YES' = 1, 'NO' = 2, 'OTHER' = 3),
  category        LowCardinality(String),
  segment         LowCardinality(String),      -- 'fast' (crypto up/down) or 'event'
  buys_qty        Float64,
  sells_qty       Float64,
  net_qty         Float64,
  buy_cost        Float64,                     -- sum(qty * ex-fee price) on buys
  buy_paid        Float64,                     -- what the wallet actually paid, fees included
  sell_received   Float64,                     -- what the wallet actually received on sells
  fees            Float64,
  entry_price     Float64,                     -- volume-weighted ex-fee buy price
  first_entry     DateTime64(3, 'UTC'),
  last_trade      DateTime64(3, 'UTC'),
  n_trades        UInt32,
  resolved        UInt8,
  won             Nullable(UInt8),             -- 1 if this outcome won, NULL while unresolved
  settle_value    Float64,                     -- net_qty * 1 if won, 0 if lost, net_qty * last price if open
  pnl             Float64,                     -- settle_value + sell_received - buy_paid
  computed_at     DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(computed_at)
ORDER BY (wallet, market_id, outcome_mint);
