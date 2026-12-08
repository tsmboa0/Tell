"""The cue sheet for video v4: when each key phrase is spoken.

With a voice-over transcript (word timings from faster-whisper, JSON list of {w, s, e}), times are exact. Without one,
they are estimated from the script at a natural pace, so every scene can be built and previewed before the voice exists.
Usage: python3 cues.py [words.json] > cues.json
"""
import json
import re
import sys

SCRIPT = open(__file__.rsplit("/", 2)[0] + "/voiceover-v4.txt").read()
PHRASES = [
    "Before the news breaks", "April", "eight hours before", "February", "a million dollars", "hours before the strikes", "November",
    "twenty thousand dollars", "All on-chain", "Spotted only after",
    "So we built Tell", "It reads every trade", "Eighty million trades", "One and a half million wallets",
    "Search any market", "The flow map shows", "its side, its skill", "When proven wallets", "And a machine-learning model",
    "Click any wallet", "its record", "its edge", "the wallets it moves with", "what kind of trader", "Then act on it",
    "The dashboard is the live picture", "money flowing from", "into each market", "every signal as it fires",
    "In October 2025", "nineteen billion dollars", "Tell maps where", "and a model reads", "A signal you can edit", "Every Tell signal is written",
    "graded in public", "Anyone can check it", "Underneath Tell is machine learning", "eleven million", "seven hundred thousand",
    "Every model is tested", "goes live only if", "Three did", "Cascade risk caught", "Anomaly alerts", "And trader styles",
    "Two didn't beat", "This is version one", "The next time something big happens", "This time, you'll see it", "Tell. Every market has a tell",
]
norm = lambda w: re.sub(r"[^a-z0-9]", "", w.lower())


def estimate():
    """Word start times at the pace of the last ElevenLabs take (about 0.39 s a word overall, pauses included)."""
    words, t = [], 0.3
    for para in [p for p in SCRIPT.split("\n\n") if p.strip()]:
        for tok in para.split():
            words.append({"w": tok, "s": round(t, 2)})
            t += 0.33 + (0.18 if tok.endswith((",", ":", "–")) else 0) + (0.35 if tok.endswith((".", "?")) else 0)
        t += 0.5
    words.append({"w": "", "s": round(t, 2)})
    return words


def main():
    words = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else estimate()
    toks = [norm(w["w"]) for w in words]
    out, last = {}, 0
    for ph in PHRASES:
        target = norm(ph)   # match on letters only, so "on-chain" / "on chain" / "onchain" all agree
        hit = None
        for i in range(last, len(toks)):
            acc = ""
            for k in range(i, min(len(toks), i + 12)):
                acc += toks[k]
                if acc == target or (acc.startswith(target) and k == i):
                    hit = i; break
                if len(acc) >= len(target): break
            if hit is not None: break
        if hit is None:
            raise SystemExit(f"cue not found: {ph}")
        out[ph] = words[hit]["s"]; last = hit
    out["_end"] = words[-1].get("e", words[-1]["s"])
    json.dump(out, sys.stdout, indent=1)


if __name__ == "__main__":
    main()
