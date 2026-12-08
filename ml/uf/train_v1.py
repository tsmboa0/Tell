"""Informed-flow classifier (uf) v1: P(this large buy wins), now knowing who the wallet was at the time.

v0 saw only the trade (price, size, rules parts, timing) and lost to the market price. v1 adds, strictly as of the
trade's time (no look-ahead):
  - the wallet's record on markets resolved before the trade: count, stake-weighted edge, shrunk skill, ROI, win rate,
    overall and in the trade's category (ml/common.py AsOfSkill)
  - wallet age (first Polymarket trade) and hours until the market's scheduled end
  - earlier large trades in the same market: how much skilled money had already gone the same way, and the crowd
Evaluation (same as v0, deliberately strict):
  - time split: train < 2026-07-01, calibrate 2026-07-01..2026-09-01, test >= 2026-09-01; markets seen in training are
    dropped from calibration and test
  - the model is chosen on the calibration set only; the test set is read once
  - baselines on the same test rows: the price paid (the market's own forecast) and the rules score
  - every edge carries a 95% band from a bootstrap over whole markets
Usage: python uf/train_v1.py data/candidates.tsv.gz data/positions.tsv.gz uf/results
"""
import json
import sys
import time

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.inspection import permutation_importance
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, __file__.rsplit("/", 2)[0])
from common import CATS, SPLIT_CAL, SPLIT_TEST, AsOfSkill, boot_edge, boot_metric_diff, logit, read_tsv, write_json  # noqa: E402

PARTS = ["size", "fresh", "character", "funding", "knowable", "timing"]


def build(cand_path, pos_path):
    d = read_tsv(cand_path, dtype={"mkt": str, "cat": str, "dir": str, "rs": str})
    d = d[(d["px"] > 0.005) & (d["px"] < 0.995) & (d["usd"] > 0)].reset_index(drop=True)
    d["cat"] = d["cat"].where(d["cat"].isin(CATS), "other")
    parts = d["rs"].map(lambda s: json.loads(s) if isinstance(s, str) and s.startswith("{") else {})
    X = pd.DataFrame({"price": d["px"], "logit_price": logit(d["px"].to_numpy()), "log_usd": np.log10(d["usd"]),
                      "dir_yes": (d["dir"] == "YES").astype(float), "fresh_type": (d["type"] == "fresh_wallet_large_bet").astype(float),
                      "hour": (d["t"] // 3600) % 24, "dow": ((d["t"] // 86400) + 4) % 7})
    for c in CATS:
        X[f"cat_{c}"] = (d["cat"] == c).astype(float)
    for p in PARTS:
        X[f"pt_{p}"] = parts.map(lambda r, p=p: float(r.get(p, 0) or 0))
    base = list(X.columns)

    t0 = time.time(); sk = AsOfSkill(pos_path)
    W = sk.features(d["wh"].to_numpy(), d["cat"].to_numpy(), d["t"].to_numpy())
    print(f"as-of skill: {sk.n_positions:,} resolved positions, {len(sk.wallet_ids):,} wallets, {time.time() - t0:.0f}s")
    X = pd.concat([X, W], axis=1)
    age = (d["t"] - d["first_trade"]) / 86400
    X["wallet_age_days"] = np.where(d["first_trade"] > 0, np.log1p(np.clip(age, 0, None)), np.nan)
    hte = (d["ends"] - d["t"]) / 3600
    X["hours_to_end"] = np.where(d["ends"] > 0, np.sign(hte) * np.log1p(np.abs(hte)), np.nan)

    # earlier large trades in the same market (strictly before this one): skilled money's direction, and the crowd's
    sign = np.where(d["dir"] == "YES", 1.0, -1.0)
    skilled = ((W["w_n"] >= np.log1p(10)) & (W["w_skill"] > 0.02)).to_numpy()
    order = np.lexsort((d["t"].to_numpy(), d["mkt"].to_numpy()))
    mk = d["mkt"].to_numpy()[order]
    first_of = np.r_[True, mk[1:] != mk[:-1]]; grp = np.cumsum(first_of) - 1
    def prior(v):  # running sum within market, excluding the row itself
        v = v[order]; cs = np.cumsum(v); start = np.repeat(cs[first_of] - v[first_of], np.bincount(grp))
        out = np.empty_like(v); out[order] = cs - v - start; return out
    usd = d["usd"].to_numpy(float)
    sk_net = prior(usd * sign * skilled); sk_tot = prior(usd * skilled)
    cr_net = prior(usd * sign); cr_tot = prior(usd); cnt = prior(np.ones(len(d)))
    X["prior_skilled_agree"] = sk_net * sign / (sk_tot + 1000)
    X["prior_skilled_log_usd"] = np.log10(sk_tot + 1)
    X["prior_crowd_agree"] = cr_net * sign / (cr_tot + 1000)
    X["prior_count"] = np.log1p(cnt)
    return d, X, base


def fit_hgb(X, y):
    m = HistGradientBoostingClassifier(max_iter=400, learning_rate=0.04, max_leaf_nodes=31, min_samples_leaf=400,
                                       l2_regularization=1.0, early_stopping=True, validation_fraction=0.1, random_state=7)
    return m.fit(X, y)


def fit_lr(X, y):
    return make_pipeline(StandardScaler(), LogisticRegression(C=0.5, max_iter=2000)).fit(X.fillna(0), y)


def main(cand, pos, out):
    d, X, base = build(cand, pos)
    y = d["win"].astype(int).to_numpy(); px = d["px"].to_numpy(); t = d["t"].to_numpy(); mkts = d["mkt"].to_numpy()
    tr = t < SPLIT_CAL
    seen = set(mkts[tr])
    unseen = ~pd.Series(mkts).isin(seen).to_numpy()
    ca = (t >= SPLIT_CAL) & (t < SPLIT_TEST) & unseen
    te = (t >= SPLIT_TEST) & unseen
    print(f"rows: train {tr.sum():,}, calibrate {ca.sum():,}, test {te.sum():,} ({len(set(mkts[te])):,} markets)")
    full = list(X.columns)

    # candidates, judged on the calibration period only
    cands = {}
    for name, cols, fit in (("v0-features hgb", base, fit_hgb), ("v1 hgb", full, fit_hgb), ("v1 logistic", full, fit_lr)):
        m = fit(X.loc[tr, cols], y[tr])
        raw = lambda rows, m=m, cols=cols, nm=name: m.predict_proba(X.loc[rows, cols] if "hgb" in nm else X.loc[rows, cols].fillna(0))[:, 1]
        # isotonic on the first half of calibration, scored on the second half (choose without touching the test set)
        cidx = np.flatnonzero(ca); half = cidx[t[cidx] < np.median(t[cidx])]; rest = np.setdiff1d(cidx, half)
        iso = IsotonicRegression(out_of_bounds="clip", y_min=0.001, y_max=0.999).fit(raw(half), y[half])
        ll = log_loss(y[rest], iso.predict(raw(rest)))
        cands[name] = {"model": m, "cols": cols, "raw": raw, "cal_logloss": ll}
        print(f"  {name}: calibration-period logloss {ll:.4f} (price {log_loss(y[rest], np.clip(px[rest], 1e-3, 1 - 1e-3)):.4f})")
    pick = min((k for k in cands if k != "v0-features hgb"), key=lambda k: cands[k]["cal_logloss"])
    c = cands[pick]
    iso = IsotonicRegression(out_of_bounds="clip", y_min=0.001, y_max=0.999).fit(c["raw"](ca), y[ca])

    # the test set, read once
    p = iso.predict(c["raw"](te)); yt = y[te]; pt = np.clip(px[te], 1e-3, 1 - 1e-3); mt = mkts[te]
    p0 = IsotonicRegression(out_of_bounds="clip", y_min=0.001, y_max=0.999).fit(cands["v0-features hgb"]["raw"](ca), y[ca]).predict(cands["v0-features hgb"]["raw"](te))
    edge_pred = p - pt; real = yt - pt
    buckets = {"model says overpriced": edge_pred < 0, "0-5c": (edge_pred >= 0) & (edge_pred < 0.05),
               "5-10c": (edge_pred >= 0.05) & (edge_pred < 0.10), "10c+": edge_pred >= 0.10}
    top = edge_pred >= np.quantile(edge_pred, 0.99)
    sc = d["sc"].to_numpy()[te]; cat = d["cat"].to_numpy()[te]
    res = {
        "version": "uf-v1", "chosen": pick, "trained_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "rows": {"train": int(tr.sum()), "calibrate": int(ca.sum()), "test": int(te.sum())}, "test_markets": int(len(set(mt))),
        "calibration_logloss": {k: v["cal_logloss"] for k, v in cands.items()},
        "test": {
            "logloss": {"model": log_loss(yt, p), "price": log_loss(yt, pt), "v0_features": log_loss(yt, p0)},
            "brier": {"model": brier_score_loss(yt, p), "price": brier_score_loss(yt, pt)},
            "logloss_model_minus_price": boot_metric_diff(yt, p, pt, mt, log_loss),
            "brier_model_minus_price": boot_metric_diff(yt, p, pt, mt, brier_score_loss),
        },
        "realised_edge_by_predicted_edge": {k: boot_edge(real[v], mt[v]) for k, v in buckets.items()},
        "model_top_1pct": boot_edge(real[top], mt[top]),
        "model_picks_5c_plus_nonsports": boot_edge(real[(edge_pred >= 0.05) & (cat != "sports")], mt[(edge_pred >= 0.05) & (cat != "sports")]),
        "baselines": {
            "all_candidates": boot_edge(real, mt),
            "rules_70plus": boot_edge(real[sc >= 70], mt[sc >= 70]),
            "rules_70plus_nonsports": boot_edge(real[(sc >= 70) & (cat != "sports")], mt[(sc >= 70) & (cat != "sports")]),
        },
    }
    # what the model leans on (permutation on a test sample, log loss)
    rng = np.random.default_rng(3); s = rng.choice(np.flatnonzero(te), size=min(40000, te.sum()), replace=False)
    if "hgb" in pick:
        imp = permutation_importance(c["model"], X.loc[s, c["cols"]], y[s], scoring="neg_log_loss", n_repeats=3, random_state=3)
        res["importance_top"] = sorted(zip(c["cols"], imp.importances_mean), key=lambda kv: -kv[1])[:12]
    write_json(f"{out}/uf-v1-results.json", res)
    print(json.dumps({k: res[k] for k in ("chosen", "rows", "test", "realised_edge_by_predicted_edge", "model_top_1pct", "model_picks_5c_plus_nonsports", "baselines")}, indent=1, default=float))
    if "importance_top" in res:
        print("importance:", [(k, round(v, 5)) for k, v in res["importance_top"]])


if __name__ == "__main__":
    main(*sys.argv[1:4])
