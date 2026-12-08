-- how each wallet trades (wallets with 20+ trades): prices it buys at, size, pace, selling, categories, timing
SELECT wallet, count() AS n, uniqExact(market_id) AS nm, round(sum(notional_usd)) AS vol,
       countIf(side = 'SELL') / n AS sell_share,
       quantileIf(0.5)(price, side = 'BUY') AS med_px,
       countIf(side = 'BUY' AND price < 0.2) / greatest(1, countIf(side = 'BUY')) AS longshot,
       countIf(side = 'BUY' AND price > 0.8) / greatest(1, countIf(side = 'BUY')) AS fav,
       avg(log10(notional_usd + 1)) AS lsz, quantile(0.9)(notional_usd) AS p90,
       uniqExact(toDate(block_time)) AS days, (toUnixTimestamp(max(block_time)) - toUnixTimestamp(min(block_time))) / 86400 AS span,
       n / nm AS trades_per_mkt,
       countIf(c = 'sports') / n AS sh_sports, countIf(c = 'politics') / n AS sh_politics, countIf(c = 'crypto' AND NOT fast) / n AS sh_crypto,
       countIf(c = 'economics') / n AS sh_econ, countIf(fast) / n AS sh_fast,
       countIf(e > 0 AND e > toUnixTimestamp(block_time) AND e - toUnixTimestamp(block_time) < 86400) / n AS late_share,
       stddevPop(toHour(block_time)) AS hour_sd
FROM (
  SELECT wallet, market_id, side, price, notional_usd, block_time,
         dictGetOrDefault('markets_dict', 'category', tuple(market_id), 'other') AS c,
         c = 'crypto' AND dictGetOrDefault('markets_dict', 'series', tuple(market_id), '') LIKE '%up-or-down%' AS fast,
         toUnixTimestamp(dictGetOrDefault('markets_dict', 'ends_at', tuple(market_id), toDateTime(0))) AS e
  FROM poly_trades_by_wallet FINAL
  WHERE wallet >= '__LO__' AND wallet < '__HI__' AND outcome_side IN ('YES', 'NO')
)
GROUP BY wallet HAVING n >= 20
FORMAT TSVWithNames
