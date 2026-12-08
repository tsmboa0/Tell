-- resolved positions (aggregated: numeric wallet id x category x day) of every wallet that appears in the graded candidate trades, with the time their outcome was surely
-- known (rt: the later of the scheduled end and the wallet's last trade, plus a day). Feeds as-of skill: a trade at time t
-- may only use positions with rt < t.
SELECT toInt64(cityHash64(wallet) % 1000000000000000) AS wh, cat AS c, intDiv(rt, 86400) * 86400 + 86399 AS rt_day, count() AS n_pos,
       round(sum(bp), 2) AS bp_sum, round(sum(pnl), 2) AS pnl_sum, round(sum(ednum), 3) AS ednum_sum, sum(won) AS won_sum
FROM (SELECT wallet, seg, cat, bp, won * (bq - sq) + sr - bp AS pnl, bp * (won - ep) AS ednum, won, toUInt32(greatest(toUnixTimestamp(dictGetOrDefault('markets_dict', 'ends_at', tuple(market_id), toDateTime(0))), t1) + 86400) AS rt
FROM (
  SELECT f.wallet AS wallet, f.market_id AS market_id, f.outcome_side AS oside,
         dictGetOrDefault('markets_dict', 'category', tuple(f.market_id), 'other') AS cat,
         if(cat = 'crypto' AND dictGetOrDefault('markets_dict', 'series', tuple(f.market_id), '') LIKE '%up-or-down%', 'fast', 'event') AS seg,
         sumIf(f.size, f.side = 'BUY') AS bq, sumIf(f.size, f.side = 'SELL') AS sq,
         sumIf(f.size * f.price, f.side = 'BUY') AS bc, sumIf(f.notional_usd, f.side = 'BUY') AS bp, sumIf(f.notional_usd, f.side = 'SELL') AS sr,
         if(bq > 0, bc / bq, 0) AS ep, toUnixTimestamp(max(f.block_time)) AS t1,
         toUInt8(dictGetOrDefault('markets_dict', 'resolved_outcome', tuple(f.market_id), '') = toString(oside)) AS won
  FROM poly_trades_by_wallet AS f FINAL
  WHERE f.wallet >= '__LO__' AND f.wallet < '__HI__' AND f.outcome_side IN ('YES', 'NO')
    AND dictGetOrDefault('markets_dict', 'status', tuple(f.market_id), '') = 'resolved'
    AND f.wallet IN (SELECT DISTINCT wallet FROM signal_backtest WHERE run_id = 'bt-pm-202612062151' AND wallet >= '__LO__' AND wallet < '__HI__')
  GROUP BY f.wallet, f.market_id, f.outcome_side
) WHERE bq > 0 AND sq <= bq * 1.0001) WHERE seg = 'event'
GROUP BY wh, c, rt_day
FORMAT TSVWithNames
