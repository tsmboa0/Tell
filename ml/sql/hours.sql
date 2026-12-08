-- market-hours, last 120 days, event markets with real volume: flow, participation, the biggest trade, price path
WITH mk AS (
  SELECT market_id FROM poly_trades WHERE block_time >= now() - INTERVAL 120 DAY
    AND NOT (dictGetOrDefault('markets_dict', 'category', tuple(market_id), 'other') = 'crypto' AND dictGetOrDefault('markets_dict', 'series', tuple(market_id), '') LIKE '%up-or-down%')
  GROUP BY market_id HAVING sum(notional_usd) >= 50000
)
SELECT market_id AS mkt, toUnixTimestamp(toStartOfHour(block_time)) AS h, count() AS n, uniqExact(wallet) AS w, round(sum(notional_usd)) AS vol,
       round(sumIf(notional_usd, (side = 'BUY' AND outcome_side = 'YES') OR (side = 'SELL' AND outcome_side = 'NO'))) AS yes_usd,
       round(max(notional_usd)) AS mx, argMin(implied_yes, block_time) AS p0, argMax(implied_yes, block_time) AS p1
FROM poly_trades
WHERE block_time >= now() - INTERVAL 120 DAY AND market_id IN (SELECT market_id FROM mk)
GROUP BY mkt, h
FORMAT TSVWithNames
