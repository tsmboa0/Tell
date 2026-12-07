"""Informed-flow classifier (uf) v0: P(this buy wins), trained on the graded Polymarket backtest.

Input: a TSV export of signal_backtest (one row per candidate trade, resolved only):
  trade_id, t, mkt, cat, dir, px, usd, sc, rs (score parts JSON), fresh_flag, win
Evaluation is deliberately strict:
  - time split: train < 2026-07-01, calibrate 2026-07-01..2026-09-01, test >= 2026-09-01
  - markets that appear in training are dropped from calibration and test (no learning a market's outcome)
  - baselines on the same test rows: the price paid as the probability (the market's own forecast), and the rules
    score (unusual_flow 70+, non-sports)
  - edges carry a 95% band from a bootstrap that resamples whole markets (trades in one market win or lose together)
Usage:  python train.py graded.tsv.gz out_dir
"""
import csv, gzip, json, math, sys, time
from collections import defaultdict

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import brier_score_loss, log_loss

SPLIT_CAL = 1782864000   # 2026-07-01
SPLIT_TEST = 1788220800  # 2026-09-01
CATS = ["sports", "politics", "economics", "awards", "other"]
PARTS = ["size", "fresh", "character", "funding", "knowable", "timing"]
FEATURES = ["price", "log_usd", "dir_yes", *[f"cat_{c}" for c in CATS], *[f"pt_{p}" for p in PARTS], "fresh_flag", "hour", "dow"]


def load(path):
    rows = []
    with gzip.open(path, "rt") as fh:
        for r in csv.DictReader(fh, delimiter="\t"):
            try:
                parts = json.loads(r["rs"])
                t = int(r["t"]); px = float(r["px"]); usd = float(r["usd"])
            except (ValueError, json.JSONDecodeError):
                continue
            if not (0.005 < px < 0.995) or usd <= 0:
                continue
            x = [px, math.log10(usd), 1.0 if r["dir"] == "YES" else 0.0, *[1.0 if r["cat"] == c else 0.0 for c in CATS],
                 *[float(parts.get(p, 0) or 0) for p in PARTS], float(r["fresh_flag"] or 0), (t // 3600) % 24, ((t // 86400) + 4) % 7]
            rows.append((t, r["mkt"], r["cat"], px, int(r["sc"]), int(r["win"]), x))
    return rows


def boot_edge(edges, markets, n=400, seed=7):
    """Mean edge with a 95% band, resampling whole markets."""
    if len(edges) == 0:
        return None
    by = defaultdict(list)
    for e, m in zip(edges, markets):
        by[m].append(e)
    keys = list(by); sums = np.array([sum(by[k]) for k in keys]); cnts = np.array([len(by[k]) for k in keys])
    rng = np.random.default_rng(seed); est = []
    for _ in range(n):
        idx = rng.integers(0, len(keys), len(keys))
        est.append(sums[idx].sum() / max(1, cnts[idx].sum()))
    return {"n": int(len(edges)), "markets": len(keys), "edge": float(np.mean(edges)), "lo": float(np.percentile(est, 2.5)), "hi": float(np.percentile(est, 97.5))}


def main(path, out):
    t0 = time.time()
    rows = load(path)
    print(f"loaded {len(rows):,} graded trades in {time.time() - t0:.0f}s")
    train = [r for r in rows if r[0] < SPLIT_CAL]
    seen = {r[1] for r in train}
    cal = [r for r in rows if SPLIT_CAL <= r[0] < SPLIT_TEST and r[1] not in seen]
    test = [r for r in rows if r[0] >= SPLIT_TEST and r[1] not in seen]
    print(f"train {len(train):,} | calibrate {len(cal):,} | test {len(test):,} (markets in train removed from cal/test)")
    X = lambda rs: np.array([r[6] for r in rs], dtype=np.float32)
    y = lambda rs: np.array([r[5] for r in rs], dtype=np.int8)

    model = HistGradientBoostingClassifier(max_iter=600, learning_rate=0.04, max_leaf_nodes=31, min_samples_leaf=200,
                                           l2_regularization=1.0, early_stopping=True, validation_fraction=0.1, n_iter_no_change=30, random_state=7)
    model.fit(X(train), y(train))
    print(f"trained {model.n_iter_} rounds in {time.time() - t0:.0f}s")
    iso = IsotonicRegression(out_of_bounds="clip", y_min=0.001, y_max=0.999).fit(model.predict_proba(X(cal))[:, 1], y(cal))
    p = iso.predict(model.predict_proba(X(test))[:, 1])
    yt = y(test); px = np.array([r[3] for r in test]); mk = [r[1] for r in test]
    pxc = np.clip(px, 0.001, 0.999)

    res = {"version": "uf-v0", "trained_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "rows": {"train": len(train), "calibrate": len(cal), "test": len(test)},
           "test_markets": len(set(mk)), "features": FEATURES,
           "logloss": {"model": float(log_loss(yt, p)), "price": float(log_loss(yt, pxc))},
           "brier": {"model": float(brier_score_loss(yt, p)), "price": float(brier_score_loss(yt, pxc))}}
    # economics: buy only when the model's probability beats the price paid by a margin
    edge_pred = p - px; realized = yt - px
    res["by_predicted_edge"] = {}
    for lo, hi, name in [(-1, 0, "model says overpriced"), (0, 0.05, "0-5c"), (0.05, 0.10, "5-10c"), (0.10, 1, "10c+")]:
        m = (edge_pred > lo) & (edge_pred <= hi)
        res["by_predicted_edge"][name] = boot_edge(realized[m], [mk[i] for i in np.where(m)[0]])
    top = edge_pred >= np.quantile(edge_pred, 0.9)
    res["model_top_decile"] = boot_edge(realized[top], [mk[i] for i in np.where(top)[0]])
    rules = np.array([r[4] >= 70 and r[2] != "sports" for r in test])
    res["rules_70plus_nonsports"] = boot_edge(realized[rules], [mk[i] for i in np.where(rules)[0]])
    res["all_test_candidates"] = boot_edge(realized, mk)
    with open(f"{out}/uf-v0-results.json", "w") as fh:
        json.dump(res, fh, indent=1)
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else ".")
