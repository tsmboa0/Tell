"""Liquidation cascade risk: will the next hour bring a wave of liquidations?

Every perps market, in 15-minute steps (Jupiter, Phoenix and Velocity trades combined). At each step, using only what had
happened by then: returns over 15m / 1h / 4h, realised volatility, the price range, volume against the market's week,
liquidations in the last 15m and hour (and which side), and the "fuel": leveraged Jupiter positions opened in the last
48 hours whose liquidation price (entry x (1 -/+ 1/leverage)) sits within 2% or 5% of the current price.
Target: the next hour's liquidations reach 5x the market's average hour over the past week and at least $100k
(the same bar as Tell's live liquidation-wave signal).
Judged on the last 30% of time (never seen in training) against two baselines: "liquidations keep coming" (the last
hour's liquidations alone) and a small logistic model on liquidations, volume and volatility. AUC, average precision,
and how often a top-ranked hour really turned into a wave.
Usage: python cascade/train.py data/perps.tsv.gz cascade/results
"""
import json
import sys
import time

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, __file__.rsplit("/", 2)[0])
from common import write_json  # noqa: E402

B = 900            # 15 minutes
WEEK = 7 * 96      # buckets in a week
FUEL_WINDOW = 48 * 3600


def buckets(tr):
    tr["b"] = (tr["t"] // B) * B
    liq = tr["kind"] == "liquidation"
    g = tr.assign(liq=tr["usd"].where(liq, 0.0), liq_long=tr["usd"].where(liq & (tr["side"] == "long"), 0.0),
                  liq_short=tr["usd"].where(liq & (tr["side"] == "short"), 0.0)).groupby(["market", "b"])
    out = g.agg(vol=("usd", "sum"), liq=("liq", "sum"), liq_long=("liq_long", "sum"), liq_short=("liq_short", "sum"),
                close=("price", "last"), hi=("price", "max"), lo=("price", "min"), n=("usd", "size")).reset_index()
    return out


def market_frame(mb, opens):
    """Complete 15-minute grid for one market, with features and the target."""
    grid = pd.DataFrame({"b": np.arange(mb["b"].min(), mb["b"].max() + B, B)})
    f = grid.merge(mb, on="b", how="left")
    for k in ("vol", "liq", "liq_long", "liq_short", "n"):
        f[k] = f[k].fillna(0.0)
    f["close"] = f["close"].ffill(); f["hi"] = f["hi"].fillna(f["close"]); f["lo"] = f["lo"].fillna(f["close"])
    lc = np.log(f["close"])
    r15 = lc.diff()
    f["ret_15m"] = r15; f["ret_1h"] = lc.diff(4); f["ret_4h"] = lc.diff(16)
    f["rv_4h"] = r15.rolling(16, min_periods=8).std()
    f["range_1h"] = (f["hi"].rolling(4).max() - f["lo"].rolling(4).min()) / f["close"]
    liq_1h = f["liq"].rolling(4, min_periods=1).sum()
    wk_hour = f["liq"].rolling(WEEK, min_periods=96).mean().shift(1) * 4   # average hour over the past week
    f["liq_15m_log"] = np.log10(f["liq"] + 1); f["liq_1h_log"] = np.log10(liq_1h + 1)
    f["liq_1h_vs_week"] = np.log((liq_1h + 1000) / (wk_hour + 1000))
    f["liq_long_share_1h"] = f["liq_long"].rolling(4, min_periods=1).sum() / (liq_1h + 1)
    vol_1h = f["vol"].rolling(4, min_periods=1).sum()
    f["vol_1h_vs_week"] = np.log((vol_1h + 1000) / (f["vol"].rolling(WEEK, min_periods=96).mean().shift(1) * 4 + 1000))
    # fuel: leveraged opens from the last 48h with a liquidation price close to the current price
    fuel = {k: np.zeros(len(f)) for k in ("long2", "long5", "short2", "short5")}
    if len(opens):
        ot = opens["t"].to_numpy(); olv = opens["liq_px"].to_numpy(); ous = opens["usd"].to_numpy(); olong = (opens["side"] == "long").to_numpy()
        bt = f["b"].to_numpy() + B; px = f["close"].to_numpy()
        lo_i = np.searchsorted(ot, bt - FUEL_WINDOW); hi_i = np.searchsorted(ot, bt)
        for i in range(len(f)):
            a, z = lo_i[i], hi_i[i]
            if z <= a or not np.isfinite(px[i]):
                continue
            lv, us, lg = olv[a:z], ous[a:z], olong[a:z]; p = px[i]
            dl = (p - lv) / p   # longs: how far the price must fall to reach their liquidation
            ds = (lv - p) / p   # shorts: how far it must rise
            fuel["long2"][i] = us[lg & (dl >= 0) & (dl <= 0.02)].sum(); fuel["long5"][i] = us[lg & (dl >= 0) & (dl <= 0.05)].sum()
            fuel["short2"][i] = us[~lg & (ds >= 0) & (ds <= 0.02)].sum(); fuel["short5"][i] = us[~lg & (ds >= 0) & (ds <= 0.05)].sum()
    vol_day = f["vol"].rolling(96, min_periods=8).sum() + 10000
    for k, v in fuel.items():
        f[f"fuel_{k}"] = np.log10(v + 1); f[f"fuel_{k}_vs_day"] = v / vol_day
    # target: the next hour's liquidations
    nxt = f["liq"][::-1].rolling(4, min_periods=4).sum()[::-1].shift(-1)
    f["next_liq"] = nxt
    f["y"] = ((nxt >= 5 * wk_hour) & (nxt >= 100_000)).astype(float)
    f.loc[nxt.isna() | wk_hour.isna(), "y"] = np.nan
    return f


FEATS = ["ret_15m", "ret_1h", "ret_4h", "rv_4h", "range_1h", "liq_15m_log", "liq_1h_log", "liq_1h_vs_week", "liq_long_share_1h",
         "vol_1h_vs_week", "fuel_long2", "fuel_long5", "fuel_short2", "fuel_short5", "fuel_long2_vs_day", "fuel_long5_vs_day",
         "fuel_short2_vs_day", "fuel_short5_vs_day", "hour"]


def main(ppath, out):
    t0 = time.time()
    tr = pd.read_csv(ppath, sep="\t", compression="gzip", dtype={"venue": "category", "market": "category", "kind": "category", "side": "category"})
    tr = tr[np.isfinite(tr["price"]) & (tr["price"] > 0)]
    tr["market"] = tr["market"].astype(str)
    # opens with leverage (Jupiter): where each would be liquidated
    op = tr[(tr["kind"] == "increase") & (tr["leverage"] > 1)].copy()
    op["liq_px"] = np.where(op["side"] == "long", op["price"] * (1 - 1 / op["leverage"]), op["price"] * (1 + 1 / op["leverage"]))
    bk = buckets(tr)
    liq_by_mkt = tr[tr["kind"] == "liquidation"].groupby("market").size()
    mkts = [m for m in liq_by_mkt.index if liq_by_mkt[m] >= 50]
    frames = []
    for mk in mkts:
        f = market_frame(bk[bk["market"] == mk].sort_values("b"), op[op["market"] == mk].sort_values("t"))
        f["market"] = mk; frames.append(f)
    d = pd.concat(frames, ignore_index=True)
    d["hour"] = (d["b"] // 3600) % 24
    d = d.dropna(subset=["y", "ret_4h", "rv_4h"]).reset_index(drop=True)
    cut = np.quantile(d["b"], 0.7)
    trn, tst = d["b"] < cut, d["b"] >= cut
    X = d[FEATS].replace([np.inf, -np.inf], np.nan); y = d["y"].astype(int).to_numpy()
    print(f"markets {len(mkts)}, steps {len(d):,} (train {trn.sum():,}, test {tst.sum():,}), wave rate {y.mean():.3%}")

    hgb = HistGradientBoostingClassifier(max_iter=400, learning_rate=0.04, max_leaf_nodes=31, min_samples_leaf=300,
                                         l2_regularization=1.0, random_state=7).fit(X[trn], y[trn])
    small = ["liq_1h_log", "liq_1h_vs_week", "vol_1h_vs_week", "rv_4h"]
    lr = make_pipeline(StandardScaler(), LogisticRegression(C=0.5, max_iter=2000)).fit(X.loc[trn, small].fillna(0), y[trn])
    nofuel = [f for f in FEATS if not f.startswith("fuel_")]
    hgb_nofuel = HistGradientBoostingClassifier(max_iter=400, learning_rate=0.04, max_leaf_nodes=31, min_samples_leaf=300,
                                                l2_regularization=1.0, random_state=7).fit(X.loc[trn, nofuel], y[trn])
    yt = y[tst.to_numpy()]
    scores = {"model": hgb.predict_proba(X[tst])[:, 1], "model_without_fuel": hgb_nofuel.predict_proba(X.loc[tst, nofuel])[:, 1],
              "baseline_small_logistic": lr.predict_proba(X.loc[tst, small].fillna(0))[:, 1],
              "baseline_liquidations_keep_coming": X.loc[tst, "liq_1h_vs_week"].fillna(0).to_numpy()}
    res = {"version": "cascade-v1", "markets": mkts, "steps": {"train": int(trn.sum()), "test": int(tst.sum())},
           "wave_rate_test": float(yt.mean()), "waves_in_test": int(yt.sum()), "metrics": {}}
    for k, s in scores.items():
        top1 = s >= np.quantile(s, 0.99); top5 = s >= np.quantile(s, 0.95)
        res["metrics"][k] = {"auc": float(roc_auc_score(yt, s)), "average_precision": float(average_precision_score(yt, s)),
                             "precision_top_1pct": float(yt[top1].mean()), "precision_top_5pct": float(yt[top5].mean()),
                             "waves_caught_in_top_5pct": float(yt[top5].sum() / max(1, yt.sum()))}
    res["brier"] = {"model": float(brier_score_loss(yt, scores["model"])), "base_rate": float(brier_score_loss(yt, np.full(len(yt), y[trn.to_numpy()].mean())))}
    # per-market (does it hold beyond SOL?)
    mt = d.loc[tst, "market"].to_numpy()
    res["by_market"] = {mk: {"steps": int((mt == mk).sum()), "waves": int(yt[mt == mk].sum()),
                             "auc_model": float(roc_auc_score(yt[mt == mk], scores["model"][mt == mk])) if 0 < yt[mt == mk].sum() < (mt == mk).sum() else None,
                             "auc_keep_coming": float(roc_auc_score(yt[mt == mk], scores["baseline_liquidations_keep_coming"][mt == mk])) if 0 < yt[mt == mk].sum() < (mt == mk).sum() else None}
                        for mk in mkts}
    res["seconds"] = round(time.time() - t0)
    write_json(f"{out}/cascade-v1-results.json", res)
    print(json.dumps({k: res[k] for k in ("steps", "wave_rate_test", "waves_in_test", "metrics", "brier")}, indent=1, default=float))


if __name__ == "__main__":
    main(*sys.argv[1:3])
