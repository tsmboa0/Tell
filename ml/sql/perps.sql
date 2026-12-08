-- every perps trade (Jupiter, Phoenix, Velocity): time, side, size, price, leverage, and whether it was a liquidation
SELECT venue, market, toUnixTimestamp(block_time) AS t, kind, toString(side) AS side, round(notional_usd, 2) AS usd, price, leverage
FROM perp_trades WHERE notional_usd > 0 AND price > 0
ORDER BY market, t
FORMAT TSVWithNames
