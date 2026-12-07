-- Smart-money lean per open market (PLAN.md §12.2). Rebuilt every few minutes by services/intel.
CREATE TABLE IF NOT EXISTS market_lean (
  market_id            text PRIMARY KEY REFERENCES markets(id) ON DELETE CASCADE,
  segment              text NOT NULL,          -- fast | event
  crowd_yes            real,                   -- last traded YES price
  lean_yes             real,                   -- skill-weighted YES share of skilled wallets' exposure
  disagreement         real,                   -- lean_yes - crowd_yes (cents / 100)
  n_skilled            int NOT NULL,
  skilled_exposure_usd real,
  updated_at           timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE wallet_scores ADD COLUMN IF NOT EXISTS segment text;
