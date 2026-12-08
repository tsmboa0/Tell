"""Shared pieces for Tell's model training: data loading, as-of wallet skill, honest evaluation.

As-of skill: a wallet's record at time t uses only positions whose outcome was surely known before t
(rt = later of the market's scheduled end and the wallet's last trade there, plus a day). Event markets only
(the 5-minute crypto 'fast' markets are scored separately in the live system and excluded here).
"""
import gzip
import json
import math

import numpy as np
import pandas as pd

SPLIT_CAL = 1782864000   # 2026-07-01
SPLIT_TEST = 1788220800  # 2026-09-01
SHRINK_K = 30            # same prior strength as the live skill score (services/intel/src/skill.ts)
CATS = ["sports", "politics", "economics", "awards", "crypto", "other"]


def read_tsv(path, **kw):
    return pd.read_csv(path, sep="\t", compression="gzip", low_memory=False, **kw)


class AsOfSkill:
    """Cumulative per-wallet (and per wallet x category) records, queried at any time t without look-ahead."""

    def __init__(self, positions_path):
        # rows: numeric wallet id (wh) x category x day the outcomes were surely known, with sums (sql/positions.sql)
        p = read_tsv(positions_path, dtype={"c": str}).rename(columns={"c": "cat", "rt_day": "rt", "n_pos": "n", "bp_sum": "bp",
                                                                      "pnl_sum": "pnl", "ednum_sum": "ednum", "won_sum": "won"})
        p["cat"] = p["cat"].where(p["cat"].isin(CATS), "other")
        self.wallet_ids = pd.Series(np.arange(p["wh"].nunique()), index=pd.unique(p["wh"]))
        self.cat_ids = {c: i for i, c in enumerate(CATS)}
        p["wid"] = self.wallet_ids.reindex(p["wh"]).to_numpy(np.int64)
        p["cid"] = p["cat"].map(self.cat_ids).astype(np.int64)
        self.n_positions = int(p["n"].sum())
        self.all = self._index(p, p["wid"].to_numpy())
        self.bycat = self._index(p, p["wid"].to_numpy() * 8 + p["cid"].to_numpy())

    @staticmethod
    def _index(p, group):
        key = group.astype(np.int64) * (1 << 32) + p["rt"].to_numpy(np.int64)
        order = np.argsort(key, kind="stable")
        cols = {c: np.concatenate([[0.0], np.cumsum(p[c].to_numpy(float)[order])]) for c in ("bp", "pnl", "ednum", "won", "n")}
        return key[order], cols

    def _query(self, idx, group, t):
        keys, cols = idx
        lo = np.searchsorted(keys, group * (1 << 32), side="left")
        hi = np.searchsorted(keys, group * (1 << 32) + t, side="left")   # rt < t strictly
        return {c: v[hi] - v[lo] for c, v in cols.items()}

    def features(self, wallets, cats, t, prefix="w"):
        wid = self.wallet_ids.reindex(np.asarray(wallets)).fillna(-1).to_numpy(np.int64)
        cid = np.array([self.cat_ids.get(c if c in self.cat_ids else "other") for c in cats], dtype=np.int64)
        t = np.asarray(t, dtype=np.int64)
        known = wid >= 0
        g_all = np.where(known, wid, 0); g_cat = np.where(known, wid * 8 + cid, 0)
        a = self._query(self.all, g_all, t); c = self._query(self.bycat, g_cat, t)
        out = {}
        for name, r in (("", a), ("cat_", c)):
            n = np.where(known, r["n"], 0.0); bp = np.where(known, r["bp"], 0.0)
            edge = np.where(bp > 0, r["ednum"] / np.maximum(bp, 1e-9), 0.0)
            out[f"{prefix}_{name}n"] = np.log1p(n)
            out[f"{prefix}_{name}edge"] = np.clip(edge, -1, 1)
            out[f"{prefix}_{name}skill"] = np.clip(n / (n + SHRINK_K) * edge, -1, 1)
            out[f"{prefix}_{name}roi"] = np.clip(np.where(bp > 0, r["pnl"] / np.maximum(bp, 1e-9), 0.0), -1, 3)
            out[f"{prefix}_{name}winrate"] = np.where(n > 0, r["won"] / np.maximum(n, 1), np.nan)
            if not name:
                out[f"{prefix}_logvol"] = np.log10(bp + 1)
        return pd.DataFrame(out)


def boot_edge(edges, markets, n=400, seed=7):
    """Mean realised edge with a 95% band, resampling whole markets (trades in one market win or lose together)."""
    edges = np.asarray(edges, float); markets = np.asarray(markets)
    if len(edges) == 0:
        return None
    codes, inv = np.unique(markets, return_inverse=True)
    sums = np.bincount(inv, weights=edges); cnts = np.bincount(inv).astype(float)
    rng = np.random.default_rng(seed); est = []
    for _ in range(n):
        idx = rng.integers(0, len(codes), len(codes))
        est.append(sums[idx].sum() / max(1.0, cnts[idx].sum()))
    return {"n": int(len(edges)), "markets": int(len(codes)), "edge": float(edges.mean()),
            "lo": float(np.percentile(est, 2.5)), "hi": float(np.percentile(est, 97.5))}


def boot_metric_diff(y, p_a, p_b, markets, metric, n=300, seed=11):
    """metric(a) - metric(b) with a market-resampled 95% band (negative = a is better for losses)."""
    y = np.asarray(y); p_a = np.asarray(p_a); p_b = np.asarray(p_b)
    codes, inv = np.unique(np.asarray(markets), return_inverse=True)
    groups = np.argsort(inv, kind="stable"); bounds = np.searchsorted(inv[groups], np.arange(len(codes) + 1))
    rng = np.random.default_rng(seed); est = []
    for _ in range(n):
        pick = rng.integers(0, len(codes), len(codes))
        rows = np.concatenate([groups[bounds[k]:bounds[k + 1]] for k in pick])
        est.append(metric(y[rows], p_a[rows]) - metric(y[rows], p_b[rows]))
    full = metric(y, p_a) - metric(y, p_b)
    return {"diff": float(full), "lo": float(np.percentile(est, 2.5)), "hi": float(np.percentile(est, 97.5))}


def write_json(path, obj):
    with open(path, "w") as fh:
        json.dump(obj, fh, indent=1, default=lambda o: float(o) if isinstance(o, (np.floating,)) else int(o) if isinstance(o, np.integer) else str(o))


def logit(p):
    p = np.clip(p, 1e-4, 1 - 1e-4)
    return np.log(p / (1 - p))


def safe(x, default=0.0):
    try:
        v = float(x)
        return v if math.isfinite(v) else default
    except (TypeError, ValueError):
        return default
