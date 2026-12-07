-- Fast "contains" search over market questions, event titles and outcome labels (search box typeahead).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS markets_search_trgm ON markets USING gin
  ((question || ' ' || coalesce(event_title, '') || ' ' || coalesce(outcome_label, '')) gin_trgm_ops);
