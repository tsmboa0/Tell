-- The exact payload each signal's payload_hash was computed from (canonical JSON, sorted keys), so anyone can
-- recompute the hash in the browser and walk it up the Merkle proof to the root committed on Solana.
ALTER TABLE signals ADD COLUMN IF NOT EXISTS payload jsonb;
CREATE INDEX IF NOT EXISTS signals_fired_idx ON signals(fired_at DESC);
CREATE INDEX IF NOT EXISTS signals_market_idx ON signals(market_id, fired_at DESC);
CREATE INDEX IF NOT EXISTS signals_wallet_idx ON signals(wallet, fired_at DESC);
