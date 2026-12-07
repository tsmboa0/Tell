-- Funding families and labelled services (docs/intel.md, "Entities").
--   entities.kind: cluster (same owner, high confidence) | family (one person-like funder + every wallet it seeded)
--                  | review (very large same-owner cluster: kept, flagged for a human look)
CREATE TABLE IF NOT EXISTS entity_members (
  entity_id  text NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  address    text NOT NULL,
  role       text NOT NULL DEFAULT 'member',   -- member | funder
  joined_at  timestamptz,                      -- for families: when the funder seeded this wallet
  PRIMARY KEY (entity_id, address)
);
CREATE INDEX IF NOT EXISTS entity_members_address_idx ON entity_members(address);

ALTER TABLE entities ADD COLUMN IF NOT EXISTS size int;
ALTER TABLE entities ADD COLUMN IF NOT EXISTS stats jsonb;          -- families: seeded count, span, fresh share, co-trading pairs

ALTER TABLE known_addresses ADD COLUMN IF NOT EXISTS name text;               -- e.g. "Binance 1" (Helius identity)
ALTER TABLE known_addresses ADD COLUMN IF NOT EXISTS category text;           -- e.g. "Centralized Exchange"
ALTER TABLE known_addresses ADD COLUMN IF NOT EXISTS identity_checked_at timestamptz;
ALTER TABLE known_addresses ADD COLUMN IF NOT EXISTS behaviour jsonb;         -- busyness, inbound senders, outbound recipients
