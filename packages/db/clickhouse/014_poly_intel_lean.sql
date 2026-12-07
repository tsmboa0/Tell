-- Replaces 013's full Polymarket positions copy (~21M rows, too much disk for the shared server, twice during a swap).
-- Resolved positions are aggregated on the fly into per-wallet skill totals; only open positions are stored (for lean).
DROP TABLE IF EXISTS poly_wallet_positions;
DROP TABLE IF EXISTS poly_wallet_positions_stage;

CREATE TABLE IF NOT EXISTS poly_open_positions AS wallet_positions;

-- per wallet x score key totals over complete resolved positions (wallets with 5+ resolved markets for that key)
CREATE TABLE IF NOT EXISTS poly_skill_raw (
  wallet String, key LowCardinality(String), n_markets UInt32, n_trades UInt64, volume Float64, pnl Float64,
  edge Nullable(Float64), brier Nullable(Float64)
) ENGINE = MergeTree ORDER BY (key, wallet);

-- the same with skill (shrunk edge) and its percentile within the key
CREATE TABLE IF NOT EXISTS poly_skill_scored (
  wallet String, key LowCardinality(String), n_markets UInt32, n_trades UInt64, volume Float64, pnl Float64,
  roi Nullable(Float64), edge Nullable(Float64), brier Nullable(Float64), skill Float64, skill_pct Float64
) ENGINE = MergeTree ORDER BY (wallet, key);
