-- Polymarket ingestion progress. Markets themselves live in `markets` with venue = 'polymarket', id = 'pm:<conditionId>'.
CREATE TABLE IF NOT EXISTS poly_history_progress (
  condition_id  text PRIMARY KEY,
  cursor        text,
  done          bool NOT NULL DEFAULT false,
  rows          int NOT NULL DEFAULT 0,
  volume_usd    numeric,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS markets_venue_idx ON markets(venue, status);
