-- Stable market ids (docs/world-onchain.md, "Market ids"):
--   up/down crypto markets: updown:<ASSET>:<start ISO>:<end ISO>  (both outcomes share it, independent of processing order)
--   all other markets: the on-chain mint authority
-- The on-chain authority is always kept alongside.
ALTER TABLE outcome_mints ADD COLUMN IF NOT EXISTS authority text;
ALTER TABLE markets ADD COLUMN IF NOT EXISTS onchain_id text;
CREATE INDEX IF NOT EXISTS markets_onchain_idx ON markets(onchain_id);
