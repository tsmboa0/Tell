"""Build the v4 film timeline (timeline.json) from the cue sheet: which scene plays when, transitions, chapter cards,
and word-timed captions. Usage: python3 timeline.py [words.json]   (default: words.json, the estimated timings)"""
import functools
import json
import math
import re
import sys
from urllib.parse import quote

HERE = __file__.rsplit("/", 1)[0]
C = json.load(open(f"{HERE}/cues.json"))
sys.path.insert(0, HERE)
from cues import estimate   # noqa: E402
WORDS = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else [w for w in estimate() if w["w"]]
X = 0.35   # crossfade

board_open = {"april": C["April"], "eight": C["eight hours before"], "feb": C["February"], "million": C["a million dollars"],
              "hours": C["hours before the strikes"], "nov": C["November"], "nvHead": C["November"] + 1.3, "nv20k": C["twenty thousand dollars"],
              "nvNote": C["twenty thousand dollars"] + 2.2, "allOn": C["All on-chain"], "spotted": C["Spotted only after"], "end": C["So we built Tell"]}
s_perps = C["In October 2025"] - 0.25
board_perps = {"drop": 0.3, "mark": C["nineteen billion dollars"] - s_perps + 0.1, "note": C["nineteen billion dollars"] - s_perps + 2.3, "end": C["Tell maps where"] - s_perps}

def seg(id, src, start, end, clock):   # clock: "global" (voice-over time) or "local" (seconds from the segment's start)
    return {"id": id, "src": src, "start": round(start, 3), "end": round(end, 3), "clock": clock}

S = [
    seg("board", "board.html?scene=open&cues=" + quote(json.dumps(board_open)), 0, C["So we built Tell"] - 0.15, "global"),
    seg("built", "title.html?card=built", C["So we built Tell"] - 0.15, C["It reads every trade"] - 0.35, "local"),
    seg("tour", "browser.html?shot=tour", C["It reads every trade"] - 0.35, C["The dashboard is the live picture"] - 0.2, "global"),
    seg("dash", "browser.html?shot=dash", C["The dashboard is the live picture"] - 0.2, s_perps, "global"),
    seg("board2", "board.html?scene=perps&cues=" + quote(json.dumps(board_perps)), s_perps, C["Tell maps where"] - 0.3, "local"),
    seg("perps", "browser.html?shot=perps", C["Tell maps where"] - 0.3, C["A signal you can edit"] - 0.25, "global"),
    seg("ledger", "browser.html?shot=ledger", C["A signal you can edit"] - 0.25, C["Underneath Tell is machine learning"] - 0.25, "global"),
    seg("models", "browser.html?shot=models", C["Underneath Tell is machine learning"] - 0.25, C["The next time something big happens"] - 0.3, "global"),
    seg("close", "title.html?card=close", C["The next time something big happens"] - 0.3, C["Tell. Every market has a tell"] - 0.2, "local"),
    seg("end", "title.html?card=end", C["Tell. Every market has a tell"] - 0.2, C["_end"] + 2.2, "local"),
]
# chapter cards (1.15 s) start as the previous sentence ends, so they never cover the first action of their section
def chapter_at(cue):
    before = [w["e"] for w in WORDS if w.get("e", w["s"]) <= C[cue] - 0.05]
    return max(C[cue] - 1.3, (before[-1] if before else C[cue] - 0.75) - 0.1)


CHAPTERS = [{"t": chapter_at(cue), "num": num, "title": title} for cue, num, title in [
    ("Search any market", "01", "Read any market"), ("Click any wallet", "02", "Know the wallet"),
    ("The dashboard is the live picture", "03", "The live picture"), ("A signal you can edit", "04", "Receipts"),
    ("Underneath Tell is machine learning", "05", "The machine learning")]]

# captions: short chunks that break at punctuation, pauses or six words; numbers and names in teal
KEY = re.compile(r"(\d|\$|million|billion|thousand|hundred|nineteen|eleven|eighty|sixteen|forty|three quarters|Tell\b|World|Polymarket|Solana|Jupiter|Phoenix|Velocity|Nvidia|Iran|machine-learning|machine|cascade|Anomaly|styles|wins|losses|version one)", re.I)
# subtitle-style lines (one line each, at most 44 characters): split at punctuation and pauses; a longer phrase is cut
# into evenly sized lines at phrase boundaries (before a preposition, conjunction or verb), never right after a small word
SMALL = {"to", "its", "the", "a", "an", "of", "and", "on", "in", "for", "with", "from", "at", "by", "into", "that", "see", "every",
         "each", "what", "who's", "it's", "our", "their", "it", "is", "was", "were", "be", "if", "so", "then", "before", "big"}
BEFORE = {"to", "on", "in", "into", "of", "by", "before", "and", "who's", "from", "with", "for", "as", "that", "if", "across", "at",
          "made", "turned", "makes", "watches", "shows", "is", "was", "were", "reads", "maps", "caught", "get", "within", "hours",
          "every", "it", "almost"}
MAXC = 44
low = lambda w: re.sub(r"[^a-z']", "", w.lower())
text = lambda ws: " ".join(w["w"] for w in ws)


def split_phrase(ws):
    L = len(text(ws))
    if L <= MAXC: return [ws]
    k, n = math.ceil(L / MAXC), len(ws); target = L / k
    seg_cost = lambda a, b: (len(text(ws[a:b])) - target) ** 2 / 100 + (100 if len(text(ws[a:b])) > MAXC else 0)
    cut_cost = lambda j: 50 if low(ws[j - 1]["w"]) in SMALL else -2 if low(ws[j]["w"]) in BEFORE else 0

    @functools.lru_cache(None)
    def best(i, parts):   # cheapest way to cut ws[i:] into `parts` lines: (cost, cut positions)
        if parts == 1: return (seg_cost(i, n), ())
        return min(((seg_cost(i, j) + cut_cost(j) + best(j, parts - 1)[0], (j,) + best(j, parts - 1)[1]) for j in range(i + 1, n - parts + 2)),
                   default=(1e9, ()))
    b = [0, *best(0, k)[1], n]
    return [ws[x:y] for x, y in zip(b, b[1:])]


phrases, cur = [], []
for i, w in enumerate(WORDS):
    cur.append(w)
    nxt = WORDS[i + 1] if i + 1 < len(WORDS) else None
    gap = (nxt["s"] - w.get("e", w["s"] + 0.3)) if nxt else 9
    if w["w"].endswith((".", ",", ":", "?", "!")) or gap > 0.45 or nxt is None:
        phrases.append((cur, w["w"].endswith(","))); cur = []
merged = []   # a short phrase ending in a comma joins the next one when the two fit on a line
for ws, comma in phrases:
    if merged and merged[-1][1] and len(text(merged[-1][0])) < 12 and len(text(merged[-1][0] + ws)) <= MAXC: merged[-1] = (merged[-1][0] + ws, comma)
    else: merged.append((ws, comma))
chunks = [line for ws, _ in merged for line in split_phrase(ws)]
caps = []
for k, ch in enumerate(chunks):
    start = ch[0]["s"] - 0.06
    end = min(chunks[k + 1][0]["s"] - 0.06 if k + 1 < len(chunks) else 1e9, ch[-1].get("e", ch[-1]["s"] + 0.35) + 0.5)
    html = " ".join(f'<b>{w["w"]}</b>' if KEY.search(w["w"]) else w["w"] for w in ch).replace("tell analytics dot x y z", "tellanalytics.xyz")
    # karaoke: each word lights up as it's spoken (from s until the next word starts, or a beat after it ends)
    words = []
    for i, w in enumerate(ch):
        nxt = ch[i + 1] if i + 1 < len(ch) else None; held = max(w.get("e", w["s"] + 0.3), w["s"] + 0.12) + 0.25
        words.append({"w": w["w"], "s": round(w["s"], 3), "lit": round(min(nxt["s"], held) if nxt else held, 3), "k": bool(KEY.search(w["w"]))})
    caps.append({"s": round(start, 3), "e": round(end, 3), "html": html, "words": words})
NO_CAPS = [[s["start"], s["end"]] for s in S if s["id"] in ("built", "close", "end")]
caps = [c for c in caps if not any(a - 0.1 <= c["s"] < b for a, b in NO_CAPS)]

json.dump({"total": S[-1]["end"], "fade": X, "segments": S, "chapters": CHAPTERS, "captions": caps}, open(f"{HERE}/timeline.json", "w"), indent=1)
print(f"timeline: {S[-1]['end']:.1f}s, {len(S)} scenes, {len(CHAPTERS)} chapter cards, {len(caps)} captions")
