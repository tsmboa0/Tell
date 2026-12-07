-- Scratch table the intel service fills each run, so co-trading can be computed inside ClickHouse.
CREATE TABLE IF NOT EXISTS family_members (family String, wallet String) ENGINE = MergeTree ORDER BY (wallet, family);
