"""uf v1b: the market price as the anchor, the wallet only nudges it.

v1 re-learned the price from scratch and came out worse than the price. Here the model is
    logit P(win) = logit(price paid) + b + X.beta        (an offset logistic regression, L2 on beta)
so with no signal it collapses to the price itself; beta only moves it where the features earn it. The penalty is chosen
on the calibration period; the test period is read once. Also reported, with no model at all: how trades by wallets with
a proven record (as of the trade) did against their price on the test period.
Usage: python uf/train_v1b.py data/candidates.tsv.gz data/positions.tsv.gz uf/results
"""
import json
import sys
import time

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from sklearn.metrics import brier_score_loss, log_loss

sys.path.insert(0, __file__.rsplit("/", 2)[0])
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from common import SPLIT_CAL, SPLIT_TEST, boot_edge, boot_metric_diff, logit, write_json  # noqa: E402
from train_v1 import build  # noqa: E402


def fit_offset(X, off, y, lam):
    n, k = X.shape
    def f(w):
        z = off + w[0] + X @ w[1:]
        p = 1 / (1 + np.exp(-z))
        ll = np.sum(np.logaddexp(0, z) - y * z) / n + lam * np.sum(w[1:] ** 2)
        g = np.r_[np.sum(p - y), X.T @ (p - y)] / n + np.r_[0, 2 * lam * w[1:]]
        return ll, g
    return minimize(f, np.zeros(k + 1), jac=True, method="L-BFGS-B", options={"maxiter": 500}).x


def main(cand, pos, out):
    t0 = time.time()
    d, X, _ = build(cand, pos)
    y = d["win"].astype(int).to_numpy(); px = np.clip(d["px"].to_numpy(), 1e-3, 1 - 1e-3); t = d["t"].to_numpy(); mk = d["mkt"].to_numpy()
    tr = t < SPLIT_CAL; unseen = ~pd.Series(mk).isin(set(mk[tr])).to_numpy()
    ca = (t >= SPLIT_CAL) & (t < SPLIT_TEST) & unseen; te = (t >= SPLIT_TEST) & unseen
    cols = [c for c in X.columns if c not in ("price", "logit_price")]
    mu, sd = X.loc[tr, cols].mean(), X.loc[tr, cols].std().replace(0, 1)
    Z = ((X[cols] - mu) / sd).fillna(0).clip(-6, 6).to_numpy()
    off = logit(px)
    cal = {}
    for lam in (1e-1, 3e-2, 1e-2, 3e-3, 1e-3, 3e-4):
        w = fit_offset(Z[tr], off[tr], y[tr], lam)
        q = 1 / (1 + np.exp(-(off[ca] + w[0] + Z[ca] @ w[1:])))
        cal[lam] = log_loss(y[ca], q)
    lam = min(cal, key=cal.get)
    w = fit_offset(Z[tr | ca], off[tr | ca], y[tr | ca], lam)
    q = 1 / (1 + np.exp(-(off[te] + w[0] + Z[te] @ w[1:]))); yt, pt, mt = y[te], px[te], mk[te]
    gap = q - pt; real = yt - pt
    sk = d.index[te]
    wn, ws, agree = X.loc[te, "w_n"].to_numpy(), X.loc[te, "w_skill"].to_numpy(), X.loc[te, "prior_skilled_agree"].to_numpy()
    proven = wn >= np.log1p(20)
    groups = {"no resolved record": wn == 0, "record < 20 markets": (wn > 0) & ~proven,
              "proven, skill < 0": proven & (ws < 0), "proven, skill 0-2c": proven & (ws >= 0) & (ws < 0.02),
              "proven, skill 2-5c": proven & (ws >= 0.02) & (ws < 0.05), "proven, skill 5c+": proven & (ws >= 0.05),
              "skilled money already agreed (>0.5)": agree > 0.5}
    res = {"version": "uf-v1b", "lambda": lam, "calibration_logloss": cal, "calibration_logloss_price": float(log_loss(y[ca], px[ca])),
           "test": {"logloss": {"model": float(log_loss(yt, q)), "price": float(log_loss(yt, pt))},
                    "logloss_model_minus_price": boot_metric_diff(yt, q, pt, mt, log_loss),
                    "brier_model_minus_price": boot_metric_diff(yt, q, pt, mt, brier_score_loss)},
           "realised_edge_when_model_adds": {k: boot_edge(real[m], mt[m]) for k, m in
                                             {"2c+": gap >= 0.02, "5c+": gap >= 0.05, "below price": gap < 0}.items() if m.sum()},
           "weights_top": sorted(zip(cols, map(float, w[1:])), key=lambda kv: -abs(kv[1]))[:12],
           "no_model_test_edge_by_wallet_record": {k: boot_edge(real[m], mt[m]) for k, m in groups.items() if m.sum()},
           "seconds": round(time.time() - t0)}
    write_json(f"{out}/uf-v1b-results.json", res)
    print(json.dumps(res, indent=1, default=float))


if __name__ == "__main__":
    main(*sys.argv[1:4])
