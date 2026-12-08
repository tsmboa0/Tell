"""Market anomaly detector: is this market behaving abnormally this hour?

Each market-hour is measured against the market's own recent normal (the previous 48 active hours: median and MAD,
never including the hour itself): money in, trade count, distinct wallets, the biggest single trade, and how far the
price moved. An Isolation Forest, fit on the first 60% of the period, scores how unusual the combination is.
What a useful anomaly should do, tested on the last 40% (never seen in fitting), at the same flag rate as the rule:
  1. warn of a big move: the price moves 5c+ over the next 6 hours
  2. point the right way: the side the anomalous money bought goes on to win more often than its price said
     (resolved markets only; 95% bands from a bootstrap over whole markets)
The rule it must beat is the live one: a trade far bigger than the market's usual large trade (z of the biggest trade).
Usage: python anom/train.py data/hours.tsv.gz data/mstatus.tsv.gz anom/results
"""
import sys
import time

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.metrics import roc_auc_score

sys.path.insert(0, __file__.rsplit("/", 2)[0])
from common import boot_edge, read_tsv, write_json  # noqa: E402

WIN = 48       # baseline: the previous 48 active hours of the same market
MIN_HIST = 24  # hours of history before a market-hour is scored
FEATS = ["z_vol", "z_n", "z_w", "z_mx", "abs_imb", "z_dp"]


def robust_z(g, col):
    prev = g[col].shift(1).rolling(WIN, min_periods=MIN_HIST)
    med = prev.median(); mad = (g[col].shift(1) - med).abs().rolling(WIN, min_periods=MIN_HIST).median()
    return (g[col] - med) / (1.4826 * mad + 0.25)


def main(hpath, spath, out):
    t0 = time.time()
    h = read_tsv(hpath, dtype={"mkt": str}).sort_values(["mkt", "h"]).reset_index(drop=True)
    h = h[(h["p1"] > 0) & (h["p1"] < 1)]
    h["lvol"] = np.log10(h["vol"] + 1); h["ln"] = np.log1p(h["n"]); h["lw"] = np.log1p(h["w"]); h["lmx"] = np.log10(h["mx"] + 1)
    h["dp"] = (h["p1"] - h["p0"]).abs()
    h["imb"] = (2 * h["yes_usd"] - h["vol"]) / h["vol"].clip(lower=1)
    g = h.groupby("mkt", sort=False)
    for col, z in (("lvol", "z_vol"), ("ln", "z_n"), ("lw", "z_w"), ("lmx", "z_mx"), ("dp", "z_dp")):
        h[z] = g[col].transform(lambda s, col=col: robust_z(pd.DataFrame({col: s}), col))
    h["abs_imb"] = h["imb"].abs()
    # the price 6 hours later (last trade at or before h+6h; unchanged if nothing traded)
    keys = h["mkt"].to_numpy(); hh = h["h"].to_numpy(np.int64)
    codes = pd.factorize(keys)[0].astype(np.int64)
    k = codes * (1 << 33) + hh
    j = np.searchsorted(k, codes * (1 << 33) + hh + 6 * 3600, side="right") - 1
    h["p6"] = h["p1"].to_numpy()[j]
    h["move6"] = h["p6"] - h["p1"]
    h = h.dropna(subset=FEATS).reset_index(drop=True)
    for f in FEATS:
        h[f] = h[f].clip(-10, 30)

    s = read_tsv(spath, dtype={"mkt": str, "outcome": str, "status": str})
    h = h.merge(s[["mkt", "cat", "status", "outcome"]], on="mkt", how="left")
    cut = np.quantile(h["h"], 0.6)
    fit, test = h[h["h"] < cut], h[h["h"] >= cut].copy()
    iso = IsolationForest(n_estimators=300, max_samples=50000, random_state=7, n_jobs=-1).fit(fit[FEATS].to_numpy())
    test["score"] = -iso.score_samples(test[FEATS].to_numpy())
    q = 0.99   # flag the top 1% of market-hours, for both the model and the rule
    test["flag_model"] = test["score"] >= np.quantile(test["score"], q)
    test["flag_rule"] = test["z_mx"] >= np.quantile(test["z_mx"], q)

    big = (test["move6"].abs() >= 0.05).astype(int)
    res = {"version": "anom-v1", "market_hours": {"fit": int(len(fit)), "test": int(len(test))}, "markets": int(h["mkt"].nunique()),
           "flag_rate": 1 - q, "base_rate_big_move_6h": float(big.mean()),
           "auc_big_move_6h": {"model": float(roc_auc_score(big, test["score"])), "rule_biggest_trade": float(roc_auc_score(big, test["z_mx"])),
                               "volume_only": float(roc_auc_score(big, test["z_vol"]))}}
    for name in ("model", "rule"):
        f = test[f"flag_{name}"]
        res[f"{name}_flagged"] = {"n": int(f.sum()), "p_big_move_6h": float(big[f].mean()), "mean_abs_move_6h": float(test.loc[f, "move6"].abs().mean()),
                                  "lift": float(big[f].mean() / max(big.mean(), 1e-9))}
        # direction: the side the hour's money favoured, on resolved markets
        r = test[f & (test["status"] == "resolved") & test["outcome"].isin(["YES", "NO"]) & (test["abs_imb"] >= 0.3)]
        fav_yes = r["imb"] > 0
        price_paid = np.where(fav_yes, r["p1"], 1 - r["p1"])
        won = np.where(fav_yes, r["outcome"] == "YES", r["outcome"] == "NO").astype(float)
        res[f"{name}_direction_edge"] = boot_edge(won - price_paid, r["mkt"].to_numpy())
        # does the price follow the money over the next 6h?
        rr = test[f & (test["abs_imb"] >= 0.3)]
        res[f"{name}_follow_through_6h_c"] = float((np.sign(rr["imb"]) * rr["move6"]).mean() * 100)
    res["seconds"] = round(time.time() - t0)
    write_json(f"{out}/anom-v1-results.json", res)
    import json; print(json.dumps(res, indent=1, default=float))


if __name__ == "__main__":
    main(*sys.argv[1:4])
