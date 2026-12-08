"""Tell estimate: what is this market really worth? (P(YES) a day before it settles)

One row per resolved Polymarket market with real trading, read 24 hours before its last trade. Inputs, all known at that
moment: the YES price, its 3- and 7-day drift, volume, category, and the large trades so far: how much money from
wallets with a proven record (as-of skill, ml/common.py) leaned YES vs NO, the crowd's lean, and fresh wallets' lean.
Judged against the price itself (the market's own forecast), which is hard to beat:
  - time split by the market's end: train < 2026-07-01, calibrate 2026-07-01..2026-09-01, test >= 2026-09-01
  - model chosen on calibration only; test read once
  - log loss / Brier vs price with bootstrap bands; and the money question: where the estimate and the price disagree
    by 5c+, does betting toward the estimate pay?
Usage: python est/train.py data/markets.tsv.gz data/candidates.tsv.gz data/positions.tsv.gz est/results
"""
import json
import sys
import time

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, __file__.rsplit("/", 2)[0])
from common import CATS, SPLIT_CAL, SPLIT_TEST, AsOfSkill, boot_edge, logit, read_tsv, write_json  # noqa: E402


def boot_diff(y, a, b, metric, n=400, seed=5):
    rng = np.random.default_rng(seed); est = []
    for _ in range(n):
        i = rng.integers(0, len(y), len(y)); est.append(metric(y[i], a[i]) - metric(y[i], b[i]))
    return {"diff": float(metric(y, a) - metric(y, b)), "lo": float(np.percentile(est, 2.5)), "hi": float(np.percentile(est, 97.5))}


def main(mpath, cpath, ppath, out):
    t0 = time.time()
    m = read_tsv(mpath, dtype={"mkt": str, "cat": str})
    m["snap"] = m["tl"] - 86400
    m = m[(m["n1"] >= 10) & (m["p1"] > 0.02) & (m["p1"] < 0.98)].reset_index(drop=True)
    m["cat"] = m["cat"].where(m["cat"].isin(CATS), "other")

    # large trades before each market's snapshot, with the trader's record as of the trade
    c = read_tsv(cpath, dtype={"mkt": str, "cat": str, "dir": str})
    c = c[c["mkt"].isin(set(m["mkt"]))].reset_index(drop=True)
    sk = AsOfSkill(ppath)
    W = sk.features(c["wh"].to_numpy(), c["cat"].to_numpy(), c["t"].to_numpy())
    c["snap"] = c["mkt"].map(m.drop_duplicates("mkt").set_index("mkt")["snap"])   # row order kept, so W stays aligned
    keep = c["t"] < c["snap"]
    c, W = c[keep].reset_index(drop=True), W[keep.to_numpy()].reset_index(drop=True)
    yes_usd = c["usd"] * np.where(c["dir"] == "YES", 1.0, -1.0)
    skilled = (W["w_n"] >= np.log1p(10)) & (W["w_skill"] > 0.02)
    fresh = (c["first_trade"] > 0) & (c["t"] - c["first_trade"] < 7 * 86400)
    agg = pd.DataFrame({"mkt": c["mkt"], "net": yes_usd, "abs": c["usd"], "sk_net": yes_usd * skilled, "sk_abs": c["usd"] * skilled,
                        "skw_net": yes_usd * W["w_skill"].clip(lower=0), "fr_net": yes_usd * fresh, "fr_abs": c["usd"] * fresh,
                        "one": 1.0}).groupby("mkt").sum()
    m = m.merge(agg, left_on="mkt", right_index=True, how="left").fillna({k: 0.0 for k in agg.columns})

    X = pd.DataFrame({"logit_p1": logit(m["p1"].to_numpy()), "drift3": m["p1"] - m["p3"].where(m["p3"] > 0, m["p1"]),
                      "drift7": m["p1"] - m["p7"].where(m["p7"] > 0, m["p1"]), "log_vol": np.log10(m["v1"] + 1),
                      "skilled_lean": m["sk_net"] / (m["sk_abs"] + 2000), "skilled_log_usd": np.log10(m["sk_abs"] + 1),
                      "skill_weighted_lean": m["skw_net"] / (m["abs"] + 2000), "crowd_lean": m["net"] / (m["abs"] + 2000),
                      "fresh_lean": m["fr_net"] / (m["fr_abs"] + 2000), "large_trades": np.log1p(m["one"])})
    for k in CATS:
        X[f"cat_{k}"] = (m["cat"] == k).astype(float)
    y = m["yes"].astype(int).to_numpy(); p = np.clip(m["p1"].to_numpy(), 1e-3, 1 - 1e-3); t = m["tl"].to_numpy()
    tr, ca, te = t < SPLIT_CAL, (t >= SPLIT_CAL) & (t < SPLIT_TEST), t >= SPLIT_TEST
    print(f"markets: train {tr.sum():,}, calibrate {ca.sum():,}, test {te.sum():,}; with skilled money before the snapshot: {(m['sk_abs'] > 0).mean():.0%}")

    models = {
        "logistic": make_pipeline(StandardScaler(), LogisticRegression(C=0.3, max_iter=3000)),
        "hgb": HistGradientBoostingClassifier(max_iter=300, learning_rate=0.04, max_leaf_nodes=15, min_samples_leaf=200, l2_regularization=1.0, random_state=7),
    }
    cal = {}
    for k, mdl in models.items():
        mdl.fit(X[tr], y[tr]); cal[k] = log_loss(y[ca], mdl.predict_proba(X[ca])[:, 1])
    pick = min(cal, key=cal.get); mdl = models[pick]
    # refit on train + calibrate before the one look at test
    mdl.fit(X[tr | ca], y[tr | ca])
    q = mdl.predict_proba(X[te])[:, 1]; yt, pt = y[te], p[te]
    gap = q - pt
    def bet(mask):  # bet toward the estimate at the market price
        side_yes = gap[mask] > 0
        pnl = np.where(side_yes, yt[mask] - pt[mask], (1 - yt[mask]) - (1 - pt[mask]))
        return boot_edge(pnl, m.loc[te, "mkt"].to_numpy()[mask])
    res = {"version": "est-v1", "chosen": pick, "calibration_logloss": cal, "calibration_logloss_price": float(log_loss(y[ca], p[ca])),
           "markets": {"train": int(tr.sum()), "calibrate": int(ca.sum()), "test": int(te.sum())},
           "test": {"logloss": {"estimate": float(log_loss(yt, q)), "price": float(log_loss(yt, pt))},
                    "brier": {"estimate": float(brier_score_loss(yt, q)), "price": float(brier_score_loss(yt, pt))},
                    "logloss_estimate_minus_price": boot_diff(yt, q, pt, log_loss),
                    "brier_estimate_minus_price": boot_diff(yt, q, pt, brier_score_loss)},
           "bet_toward_estimate": {"gap_5c_plus": bet(np.abs(gap) >= 0.05), "gap_10c_plus": bet(np.abs(gap) >= 0.10)},
           "share_with_gap_5c_plus": float((np.abs(gap) >= 0.05).mean()), "seconds": round(time.time() - t0)}
    if pick == "logistic":
        res["coefficients"] = dict(zip(X.columns, map(float, mdl[-1].coef_[0])))
    write_json(f"{out}/est-v1-results.json", res)
    print(json.dumps(res, indent=1, default=float))


if __name__ == "__main__":
    main(*sys.argv[1:5])
