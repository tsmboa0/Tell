-- Funding trails and wallet profiles (PLAN.md §10.3, §12.1, §14.4).

-- How old and how active a wallet is on Solana (not just on World): drives the "fresh wallet" signal.
CREATE TABLE IF NOT EXISTS wallet_profile (
  address            text PRIMARY KEY,
  first_tx_at        timestamptz,          -- oldest transaction we found
  tx_count_est       int,                  -- capped at the pages we read
  established        bool NOT NULL DEFAULT false,  -- too many transactions to page to the start
  first_world_at     timestamptz,
  funding_checked_at timestamptz
);

-- Inbound funding: SOL, CASH, USDC or USDT sent to a wallet by someone else (not swaps, trades or redemptions).
CREATE TABLE IF NOT EXISTS wallet_funding (
  wallet      text NOT NULL,
  funder      text NOT NULL,
  asset       text NOT NULL,               -- SOL, CASH, USDC, USDT
  amount      numeric NOT NULL,
  signature   text NOT NULL,
  block_time  timestamptz NOT NULL,
  minutes_before_first_world real,         -- negative = after the first World trade
  PRIMARY KEY (wallet, signature, funder, asset)
);
CREATE INDEX IF NOT EXISTS wallet_funding_funder_idx ON wallet_funding(funder);

-- Wallets waiting for a funding lookup (written by the signal engine and batch jobs, drained by ingest-world).
CREATE TABLE IF NOT EXISTS funding_queue (
  address    text PRIMARY KEY,
  reason     text NOT NULL,
  priority   int NOT NULL DEFAULT 0,       -- higher first: live signals > batch
  queued_at  timestamptz NOT NULL DEFAULT now()
);
