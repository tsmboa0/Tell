SELECT market_id AS mkt, dictGetOrDefault('markets_dict', 'category', tuple(market_id), 'other') AS cat,
       dictGetOrDefault('markets_dict', 'status', tuple(market_id), '') AS status, dictGetOrDefault('markets_dict', 'resolved_outcome', tuple(market_id), '') AS outcome
FROM (SELECT DISTINCT market_id FROM poly_trades WHERE block_time >= now() - INTERVAL 120 DAY)
FORMAT TSVWithNames
