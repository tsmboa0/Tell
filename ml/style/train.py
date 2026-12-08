"""Trader style clusters: what kind of trader is this wallet?

Unsupervised: wallets with 20+ Polymarket trades, described by how they trade (the prices they buy at, size, pace,
selling, category focus, timing). K-means on standardised, clipped features; k chosen by silhouette on a sample and
checked for stability (the same wallets re-clustered on bootstrap samples must land in the same groups: adjusted Rand).
Then the useful question: do the styles differ in skill? Skill comes from the live score (poly_skill_scored, event key),
reported per cluster as context, not used to form the clusters.
Usage: python style/train.py data/wallets.tsv.gz data/skill.tsv.gz style/results
"""
import sys
import time

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.metrics import adjusted_rand_score, silhouette_score
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, __file__.rsplit("/", 2)[0])
from common import read_tsv, write_json  # noqa: E402

FEATURES = ["med_px", "longshot", "fav", "lsz", "log_trades_per_day", "sell_share", "log_trades_per_mkt", "sh_sports",
            "sh_politics", "sh_crypto", "sh_econ", "sh_fast", "late_share", "log_markets", "hour_sd"]


def prepare(path):
    w = read_tsv(path, dtype={"wallet": str})
    w = w[(w["n"] >= 20) & (w["vol"] >= 200)].reset_index(drop=True)
    w["log_trades_per_day"] = np.log1p(w["n"] / w["days"].clip(lower=1))
    w["log_trades_per_mkt"] = np.log1p(w["trades_per_mkt"])
    w["log_markets"] = np.log1p(w["nm"])
    w["med_px"] = w["med_px"].fillna(0.5)
    w["hour_sd"] = w["hour_sd"].fillna(0)
    return w


def name_cluster(c, overall):
    """A plain-words label from what stands out in the cluster centre (relative to all wallets)."""
    z = (c - overall["mean"]) / overall["std"]
    if c["sh_fast"] > 0.5: return "5-minute crypto trader"
    if c["sell_share"] > 0.35 and c["log_trades_per_mkt"] > overall["mean"]["log_trades_per_mkt"]: return "Flipper"
    if c["longshot"] > 0.45: return "Long-shot hunter"
    if c["fav"] > 0.45: return "Favourite buyer"
    if z["lsz"] > 0.8: return "Whale"
    if c["late_share"] > 0.4: return "Late, near-resolution trader"
    if c["sh_politics"] > 0.5: return "Politics specialist"
    if c["sh_sports"] > 0.65: return "Sports bettor"
    if z["log_trades_per_day"] > 0.8: return "High-frequency trader"
    return "Generalist"


def main(wpath, spath, out):
    t0 = time.time()
    w = prepare(wpath)
    X = w[FEATURES].to_numpy(float)
    sc = StandardScaler().fit(X); Z = np.clip(sc.transform(X), -4, 4)
    rng = np.random.default_rng(5); samp = rng.choice(len(Z), size=min(30000, len(Z)), replace=False)
    sil = {}
    for k in range(5, 13):
        km = KMeans(n_clusters=k, n_init=4, random_state=5).fit(Z[samp])
        sil[k] = float(silhouette_score(Z[samp], km.labels_, sample_size=15000, random_state=5))
    # prefer the richer split when silhouettes are close (within 0.01 of the best)
    best = max(sil.values()); k = max(kk for kk, s in sil.items() if s >= best - 0.01)
    km = KMeans(n_clusters=k, n_init=8, random_state=5).fit(Z)
    labels = km.labels_
    # stability: re-fit on bootstrap samples, compare assignments of the same wallets
    aris = []
    for b in range(5):
        idx = rng.choice(len(Z), size=len(Z), replace=True)
        kb = KMeans(n_clusters=k, n_init=3, random_state=100 + b).fit(Z[idx])
        aris.append(adjusted_rand_score(labels[samp], kb.predict(Z[samp])))

    s = read_tsv(spath, dtype={"wallet": str})
    w = w.merge(s, on="wallet", how="left")
    overall = {"mean": w[FEATURES].mean(), "std": w[FEATURES].std().replace(0, 1)}
    clusters = []
    for c in range(k):
        m = labels == c; cw = w[m]
        centre = cw[FEATURES].mean()
        scored = cw[cw["n_markets"].fillna(0) >= 5]
        clusters.append({
            "id": c, "name": name_cluster(centre, overall), "wallets": int(m.sum()), "share": float(m.mean()),
            "centre": {f: round(float(centre[f]), 3) for f in FEATURES},
            "median_volume": float(cw["vol"].median()),
            "with_skill_score": int(len(scored)),
            "median_skill_pct": float(scored["skill_pct"].median()) if len(scored) else None,
            "share_top_decile": float((scored["skill_pct"] >= 0.9).mean()) if len(scored) else None,
            "median_edge": float(scored["edge"].median()) if len(scored) else None,
        })
    # names must be unique: number repeats
    seen = {}
    for c in sorted(clusters, key=lambda c: -c["wallets"]):
        seen[c["name"]] = seen.get(c["name"], 0) + 1
        if seen[c["name"]] > 1: c["name"] = f"{c['name']} {seen[c['name']]}"
    res = {"version": "style-v1", "wallets": int(len(w)), "k": k, "silhouette_by_k": sil, "stability_ari": [float(a) for a in aris],
           "features": FEATURES, "clusters": sorted(clusters, key=lambda c: -c["wallets"]), "seconds": round(time.time() - t0)}
    write_json(f"{out}/style-v1-results.json", res)
    pd.DataFrame({"wallet": w["wallet"], "cluster": labels, "style": [ {c["id"]: c["name"] for c in clusters}[l] for l in labels ]}).to_csv(
        f"{out}/style-v1-labels.tsv.gz", sep="\t", index=False, compression="gzip")
    print(f"k={k} silhouette={sil[k]:.3f} stability ARI={np.mean(aris):.3f} wallets={len(w):,}")
    for c in res["clusters"]:
        print(f"  {c['name']:<32} {c['wallets']:>7,} wallets  skill pct median {c['median_skill_pct']}  top-decile share {c['share_top_decile']}  edge {c['median_edge']}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
