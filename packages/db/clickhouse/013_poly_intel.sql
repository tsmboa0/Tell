-- Polymarket positions and skill inputs (World keeps wallet_positions, rebuilt every few minutes).
-- Polymarket positions are rebuilt every few hours into the stage table and swapped in atomically (EXCHANGE TABLES).
CREATE TABLE IF NOT EXISTS poly_wallet_positions AS wallet_positions;
CREATE TABLE IF NOT EXISTS poly_wallet_positions_stage AS wallet_positions;

-- last YES price of markets that haven't resolved (settles open positions at the current price)
CREATE TABLE IF NOT EXISTS poly_last_price (market_id String, p_yes Float64) ENGINE = MergeTree ORDER BY market_id;

-- skilled Polymarket wallets (top quartile per segment), for in-database lean aggregation
CREATE TABLE IF NOT EXISTS skilled_wallets_poly (
  wallet String, segment LowCardinality(String), skill Float64, skill_pct Float64
) ENGINE = MergeTree ORDER BY (wallet, segment);
