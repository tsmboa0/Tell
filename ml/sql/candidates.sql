-- the graded candidate trades (rules backtest over full Polymarket history), with the market's scheduled end and the
-- wallet's first Polymarket trade
SELECT toUnixTimestamp(b.fired_at) AS t, b.type AS type, b.market_id AS mkt, b.category AS cat, toInt64(cityHash64(b.wallet) % 1000000000000000) AS wh, toString(b.direction) AS dir,
       b.price AS px, round(b.notional_usd, 2) AS usd, b.score AS sc, b.reasons AS rs, b.won AS win,
       toUnixTimestamp(dictGetOrDefault('markets_dict', 'ends_at', tuple(b.market_id), toDateTime(0))) AS ends,
       toUnixTimestamp(ifNull(w.ft, toDateTime(0))) AS first_trade
FROM signal_backtest AS b
LEFT JOIN (SELECT wallet, min(first_seen) AS ft FROM wallet_first_trade WHERE venue = 'polymarket' GROUP BY wallet) AS w ON w.wallet = b.wallet
WHERE b.run_id = 'bt-pm-202612062151' AND b.resolved = 1 AND b.won IS NOT NULL
FORMAT TSVWithNames
