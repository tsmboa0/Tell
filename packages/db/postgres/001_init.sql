-- Tell: Postgres schema (app, entities, signals, users). See PLAN.md §11.2.

CREATE TABLE IF NOT EXISTS markets (
  id                text PRIMARY KEY,
  venue             text NOT NULL DEFAULT 'world',
  question          text,
  rules             text,
  category          text,
  knowability       real,
  opens_at          timestamptz,
  ends_at           timestamptz,
  resolves_at       timestamptz,
  status            text NOT NULL DEFAULT 'open',
  resolved_outcome  text,
  resolved_tx       text,
  yes_mint          text UNIQUE,
  no_mint           text UNIQUE,
  settlement_source text,
  ext_matches       jsonb NOT NULL DEFAULT '[]',
  meta_source       text,             -- world_api, onchain, manual
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS entities (
  id            text PRIMARY KEY,
  display_name  text,
  kind          text NOT NULL DEFAULT 'cluster',
  confidence    real,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wallets (
  address       text PRIMARY KEY,
  first_seen    timestamptz,
  last_seen     timestamptz,
  entity_id     text REFERENCES entities(id),
  kind          text NOT NULL DEFAULT 'user',
  label         text,
  label_source  text,
  style         text,
  dna           jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallets_entity_idx ON wallets(entity_id);

CREATE TABLE IF NOT EXISTS entity_links (
  a text NOT NULL, b text NOT NULL, kind text NOT NULL,
  weight real, evidence jsonb, model_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (a, b, kind)
);

CREATE TABLE IF NOT EXISTS wallet_labels (
  address text NOT NULL, label text NOT NULL, kind text, source text, confidence real,
  PRIMARY KEY (address, label)
);

CREATE TABLE IF NOT EXISTS wallet_scores (
  address text NOT NULL, category text NOT NULL,
  n_markets int, n_trades int, volume_usd numeric, pnl_usd numeric, roi real,
  edge real, skill real, skill_pct real, calibration_brier real, avg_lead_minutes real,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (address, category)
);

CREATE TABLE IF NOT EXISTS entity_scores (
  entity_id text NOT NULL, category text NOT NULL, skill real, skill_pct real, n_markets int,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_id, category)
);

CREATE TABLE IF NOT EXISTS ledger_batches (
  id bigserial PRIMARY KEY,
  cluster text NOT NULL DEFAULT 'devnet',
  window_start timestamptz, window_end timestamptz,
  merkle_root text, n_leaves int, tx_signature text, slot bigint, committed_at timestamptz
);

CREATE TABLE IF NOT EXISTS signals (
  id             text PRIMARY KEY,
  type           text NOT NULL,
  fired_at       timestamptz NOT NULL,
  market_id      text REFERENCES markets(id),
  wallet         text,
  entity_id      text,
  venue          text NOT NULL DEFAULT 'world',
  score          int NOT NULL,
  model_prob     real,
  model_version  text,
  direction      text,
  price_at_fire  real,
  reasons        jsonb NOT NULL,
  sentence       text NOT NULL,
  payload_hash   text NOT NULL,
  batch_id       bigint REFERENCES ledger_batches(id),
  status         text NOT NULL DEFAULT 'live',
  public_at      timestamptz
);
CREATE INDEX IF NOT EXISTS signals_fired_idx ON signals(fired_at DESC);
CREATE INDEX IF NOT EXISTS signals_market_idx ON signals(market_id, fired_at DESC);

CREATE TABLE IF NOT EXISTS signal_grades (
  signal_id text PRIMARY KEY REFERENCES signals(id),
  graded_at timestamptz, outcome text, lead_minutes real, price_move real, method text, notes text
);

CREATE TABLE IF NOT EXISTS ledger_proofs (
  signal_id text PRIMARY KEY REFERENCES signals(id),
  batch_id bigint REFERENCES ledger_batches(id), leaf_index int, proof jsonb
);

CREATE TABLE IF NOT EXISTS settlement_checks (
  market_id text PRIMARY KEY REFERENCES markets(id),
  status text, expected_outcome text, onchain_outcome text, evidence jsonb,
  checked_at timestamptz, resolution_delay_minutes real
);

CREATE TABLE IF NOT EXISTS models (
  name text NOT NULL, version text NOT NULL, kind text, trained_at timestamptz,
  train_data jsonb, params jsonb, offline_metrics jsonb, artifact_uri text,
  status text NOT NULL DEFAULT 'shadow',
  PRIMARY KEY (name, version)
);

CREATE TABLE IF NOT EXISTS model_live_metrics (
  name text NOT NULL, version text NOT NULL, as_of date NOT NULL,
  n_graded int, precision_at_80 real, auc real, brier real,
  PRIMARY KEY (name, version, as_of)
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet text UNIQUE, email text UNIQUE, plan text NOT NULL DEFAULT 'free',
  created_at timestamptz NOT NULL DEFAULT now(), last_seen timestamptz
);

CREATE TABLE IF NOT EXISTS watchlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL, ref text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alert_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  name text, query jsonb NOT NULL, channels jsonb NOT NULL,
  cooldown_minutes int NOT NULL DEFAULT 15, enabled bool NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS alert_deliveries (
  id bigserial PRIMARY KEY, rule_id uuid REFERENCES alert_rules(id) ON DELETE CASCADE,
  signal_id text, channel text, status text, sent_at timestamptz, error text
);

CREATE TABLE IF NOT EXISTS watchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  name text, instruction text NOT NULL, compiled jsonb, schedule text, channels jsonb,
  enabled bool NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL, status text NOT NULL DEFAULT 'open', created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS case_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid REFERENCES cases(id) ON DELETE CASCADE,
  kind text NOT NULL, ref text NOT NULL, note text, pinned_at timestamptz NOT NULL DEFAULT now(), position jsonb
);

CREATE TABLE IF NOT EXISTS api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  prefix text NOT NULL, hash text NOT NULL, scopes text[] NOT NULL DEFAULT '{}',
  rate_limit int, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz
);
