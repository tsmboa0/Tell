-- market_lean compares skilled wallets with everyone else on the same measure: the share of each group's open-position
-- VALUE on YES. (The old lean counted shares, which favours cheap outcomes: a dollar buys many more 5¢ shares than
-- 95¢ shares.) The YES price moves to its own column.
COMMENT ON COLUMN market_lean.lean_yes IS 'share of top-decile skilled wallets'' open-position value on YES';
COMMENT ON COLUMN market_lean.crowd_yes IS 'share of everyone else''s open-position value on YES';
COMMENT ON COLUMN market_lean.disagreement IS 'lean_yes - crowd_yes';
ALTER TABLE market_lean ADD COLUMN IF NOT EXISTS price_yes real;   -- last traded YES price
