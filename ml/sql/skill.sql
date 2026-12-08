SELECT wallet, n_markets, round(edge, 4) AS edge, round(skill, 4) AS skill, round(skill_pct, 4) AS skill_pct FROM poly_skill_scored WHERE key = 'event'
FORMAT TSVWithNames
