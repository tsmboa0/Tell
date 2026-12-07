-- Fast Polymarket -> World matching: trigram index over World questions (apps/api/src/world.ts).
CREATE INDEX IF NOT EXISTS markets_world_question_trgm ON markets USING gin (question gin_trgm_ops) WHERE venue = 'world';
