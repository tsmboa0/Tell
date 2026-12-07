-- Every World program signature, listed once (about 1 credit per 1,000) so the full-history
-- fetch can be costed exactly and processed oldest-first.
CREATE TABLE IF NOT EXISTS world_signatures (
  signature   String,
  slot        UInt64,
  block_time  DateTime('UTC'),
  failed      UInt8,
  listed_at   DateTime('UTC') DEFAULT now()
) ENGINE = ReplacingMergeTree(listed_at)
ORDER BY (slot, signature);
