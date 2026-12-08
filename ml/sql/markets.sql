-- resolved binary markets with real trading: outcome, last trade, and the YES price 1, 3 and 7 days before the last trade
WITH m AS (
  SELECT market_id, max(block_time) AS tl, sum(notional_usd) AS vol FROM poly_trades
  WHERE dictGetOrDefault('markets_dict', 'status', tuple(market_id), '') = 'resolved'
    AND dictGetOrDefault('markets_dict', 'resolved_outcome', tuple(market_id), '') IN ('YES', 'NO')
  GROUP BY market_id HAVING count() >= 30 AND vol >= 5000
)
SELECT t.market_id AS mkt, dictGetOrDefault('markets_dict', 'category', tuple(t.market_id), 'other') AS cat,
       toUInt8(dictGetOrDefault('markets_dict', 'resolved_outcome', tuple(t.market_id), '') = 'YES') AS yes,
       toUnixTimestamp(m.tl) AS tl, round(m.vol) AS vol,
       argMaxIf(t.implied_yes, t.block_time, t.block_time <= m.tl - INTERVAL 1 DAY) AS p1,
       argMaxIf(t.implied_yes, t.block_time, t.block_time <= m.tl - INTERVAL 3 DAY) AS p3,
       argMaxIf(t.implied_yes, t.block_time, t.block_time <= m.tl - INTERVAL 7 DAY) AS p7,
       countIf(t.block_time <= m.tl - INTERVAL 1 DAY) AS n1, round(sumIf(t.notional_usd, t.block_time <= m.tl - INTERVAL 1 DAY)) AS v1
FROM poly_trades AS t INNER JOIN m ON m.market_id = t.market_id
GROUP BY t.market_id, m.tl, m.vol
FORMAT TSVWithNames
