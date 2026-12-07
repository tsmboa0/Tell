-- Event lookups (sibling outcomes on the market page, outcome counts in search) go by series (the event slug).
CREATE INDEX IF NOT EXISTS markets_series_idx ON markets (series) WHERE series IS NOT NULL;
