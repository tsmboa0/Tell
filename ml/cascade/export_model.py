"""Fit the cascade-risk model in its shippable form: same features and settings as the evaluated model, refit on all
history after the held-out check, then written as plain trees (with the risk cuts and the wave rates behind them) to
cascade/results/cascade-v1-model.json for apps/api/src/cascade.ts.
Usage: python cascade/export_model.py data/perps.tsv.gz cascade/results
"""
import json
import sys

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import train as T  # noqa: E402


def frame(ppath):
    tr = pd.read_csv(ppath, sep="\t", compression="gzip", dtype={"venue": "category", "market": "category", "kind": "category", "side": "category"})
    tr = tr[np.isfinite(tr["price"]) & (tr["price"] > 0)]; tr["market"] = tr["market"].astype(str)
    op = tr[(tr["kind"] == "increase") & (tr["leverage"] > 1)].copy()
    op["liq_px"] = np.where(op["side"] == "long", op["price"] * (1 - 1 / op["leverage"]), op["price"] * (1 + 1 / op["leverage"]))
    bk = T.buckets(tr); n = tr[tr["kind"] == "liquidation"].groupby("market").size(); mkts = [m for m in n.index if n[m] >= 50]
    fr = []
    for mk in mkts:
        f = T.market_frame(bk[bk["market"] == mk].sort_values("b"), op[op["market"] == mk].sort_values("t")); f["market"] = mk; fr.append(f)
    d = pd.concat(fr, ignore_index=True); d["hour"] = (d["b"] // 3600) % 24
    return d.dropna(subset=["y", "ret_4h", "rv_4h"]).reset_index(drop=True), mkts


def params():
    return dict(max_iter=400, learning_rate=0.04, max_leaf_nodes=31, min_samples_leaf=300, l2_regularization=1.0, random_state=7)


def main(ppath, out):
    d, mkts = frame(ppath)
    X = d[T.FEATS].replace([np.inf, -np.inf], np.nan); y = d["y"].astype(int).to_numpy()
    cut = np.quantile(d["b"], 0.7); trn = (d["b"] < cut).to_numpy()
    held = HistGradientBoostingClassifier(**params()).fit(X[trn], y[trn])
    p = held.predict_proba(X[~trn])[:, 1]; yt = y[~trn]
    c95, c99 = float(np.quantile(p, 0.95)), float(np.quantile(p, 0.99))
    check = {"base_rate": float(yt.mean()), "elevated_cut": c95, "high_cut": c99,
             "wave_rate_elevated": float(yt[(p >= c95) & (p < c99)].mean()), "wave_rate_high": float(yt[p >= c99].mean()),
             "waves_caught_top5": float(yt[p >= c95].sum() / max(1, yt.sum()))}
    full = HistGradientBoostingClassifier(**params()).fit(X, y)
    trees = []
    for it in full._predictors:
        nd = it[0].nodes
        trees.append({"v": [round(float(x), 6) for x in nd["value"]], "f": nd["feature_idx"].astype(int).tolist(), "t": [round(float(x), 8) for x in nd["num_threshold"]],
                      "m": nd["missing_go_to_left"].astype(int).tolist(), "l": nd["left"].astype(int).tolist(), "r": nd["right"].astype(int).tolist(), "leaf": nd["is_leaf"].astype(int).tolist()})
    model = {"version": "cascade-v1", "features": T.FEATS, "markets": mkts, "baseline": float(np.ravel(full._baseline_prediction)[0]),
             "cuts": {"elevated": c95, "high": c99}, "check": check, "trees": trees}
    with open(f"{out}/cascade-v1-model.json", "w") as fh: json.dump(model, fh, separators=(",", ":"))
    # parity data for the TypeScript port: the last row per market, features and the full model's probability
    last = d.groupby("market").tail(1)
    parity = [{"market": r["market"], "b": int(r["b"]), "x": [None if pd.isna(r[f]) else float(r[f]) for f in T.FEATS],
               "p": float(full.predict_proba(pd.DataFrame([r[T.FEATS]]).replace([np.inf, -np.inf], np.nan))[:, 1][0])} for _, r in last.iterrows()]
    with open(f"{out}/cascade-v1-parity.json", "w") as fh: json.dump(parity, fh)
    print(json.dumps(check, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:3])
