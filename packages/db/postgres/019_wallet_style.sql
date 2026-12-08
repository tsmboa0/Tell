-- Trader style clusters (ml/style): one label per Polymarket wallet with 20+ trades, refreshed by ml/style/load.sh.
CREATE TABLE IF NOT EXISTS wallet_style (
  wallet     text PRIMARY KEY,
  style      text NOT NULL,
  cluster    smallint NOT NULL,
  model      text NOT NULL DEFAULT 'style-v1',
  updated_at timestamptz NOT NULL DEFAULT now()
);
