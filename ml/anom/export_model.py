"""Fit the anomaly detector in its shippable form (Isolation Forest, 200 trees of 256 samples: the standard setting,
small enough to run in the API), re-check it against the rule on the held-out period, and write the trees + score cuts
to anom/results/anom-v1-model.json for apps/api/src/anomaly.ts.
Usage: python anom/export_model.py data/hours.tsv.gz data/mstatus.tsv.gz anom/results
"""
import json
import sys

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.metrics import roc_auc_score

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import train as T  # noqa: E402  (same features and data preparation as the evaluated model)


def main(hpath, spath, out):
    h = T.read_tsv(hpath, dtype={"mkt": str}).sort_values(["mkt", "h"]).reset_index(drop=True)
    h = h[(h["p1"] > 0) & (h["p1"] < 1)]
    h["lvol"] = np.log10(h["vol"] + 1); h["ln"] = np.log1p(h["n"]); h["lw"] = np.log1p(h["w"]); h["lmx"] = np.log10(h["mx"] + 1)
    h["dp"] = (h["p1"] - h["p0"]).abs(); h["imb"] = (2 * h["yes_usd"] - h["vol"]) / h["vol"].clip(lower=1)
    g = h.groupby("mkt", sort=False)
    for col, z in (("lvol", "z_vol"), ("ln", "z_n"), ("lw", "z_w"), ("lmx", "z_mx"), ("dp", "z_dp")):
        h[z] = g[col].transform(lambda s, col=col: T.robust_z(T.pd.DataFrame({col: s}), col))
    h["abs_imb"] = h["imb"].abs()
    codes = T.pd.factorize(h["mkt"].to_numpy())[0].astype(np.int64); hh = h["h"].to_numpy(np.int64)
    k = codes * (1 << 33) + hh; j = np.searchsorted(k, k + 6 * 3600, side="right") - 1
    h["move6"] = h["p1"].to_numpy()[j] - h["p1"]
    h = h.dropna(subset=T.FEATS).reset_index(drop=True)
    for f in T.FEATS: h[f] = h[f].clip(-10, 30)
    cut = np.quantile(h["h"], 0.6); fit, test = h[h["h"] < cut], h[h["h"] >= cut].copy()
    iso = IsolationForest(n_estimators=200, max_samples=256, random_state=7).fit(fit[T.FEATS].to_numpy())
    test["score"] = -iso.score_samples(test[T.FEATS].to_numpy())
    big = (test["move6"].abs() >= 0.05).astype(int)
    cuts = {q: float(np.quantile(test["score"], q)) for q in (0.95, 0.99)}
    rule99 = test["z_mx"] >= np.quantile(test["z_mx"], 0.99)
    check = {"auc_big_move_6h": {"model": float(roc_auc_score(big, test["score"])), "rule": float(roc_auc_score(big, test["z_mx"]))},
             "base_rate": float(big.mean()),
             "top5_p_big_move": float(big[test["score"] >= cuts[0.95]].mean()), "top1_p_big_move": float(big[test["score"] >= cuts[0.99]].mean()),
             "rule_top1_p_big_move": float(big[rule99].mean())}
    trees = []
    for est in iso.estimators_:
        t = est.tree_
        trees.append({"l": t.children_left.tolist(), "r": t.children_right.tolist(), "f": t.feature.tolist(),
                      "t": [round(float(x), 6) for x in t.threshold], "n": t.n_node_samples.tolist()})
    model = {"version": "anom-v1", "features": T.FEATS, "window": T.WIN, "min_hist": T.MIN_HIST, "clip": [-10, 30],
             "max_samples": int(iso.max_samples_), "cuts": {"elevated": cuts[0.95], "high": cuts[0.99]}, "check": check, "trees": trees}
    with open(f"{out}/anom-v1-model.json", "w") as fh: json.dump(model, fh, separators=(",", ":"))
    print(json.dumps(check, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:4])
