"""Time the script's own words with a recording's transcript, so captions and cues use the exact wording.

Whisper writes numbers as digits ("16", "$20,000") while the script spells them out, so words are matched on letters
only; where the two disagree, script words take times spread evenly between the nearest matched neighbours.
Usage: python3 align.py <voice.mp3|wav> > words.json     (transcribes with faster-whisper, then aligns)
"""
import difflib
import json
import re
import sys

HERE = __file__.rsplit("/", 1)[0]
SCRIPT = open(f"{HERE}/../voiceover-v4.txt").read()
norm = lambda w: re.sub(r"[^a-z0-9]", "", w.lower())

from faster_whisper import WhisperModel   # noqa: E402

model = WhisperModel("small.en", device="cpu", compute_type="int8")
segs, _ = model.transcribe(sys.argv[1], word_timestamps=True, beam_size=5,
                           initial_prompt="Tell, Polymarket, World, Nvidia, Jensen Huang, perps, Solana, Jupiter, Phoenix, Velocity, tellanalytics.xyz")
heard = [{"w": w.word.strip(), "s": round(w.start, 3), "e": round(w.end, 3)} for s in segs for w in s.words]
script = SCRIPT.split()
a, b = [norm(w) for w in script], [norm(w["w"]) for w in heard]
times = [None] * len(script)
for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
    if op == "equal":
        for k in range(i2 - i1): times[i1 + k] = (heard[j1 + k]["s"], heard[j1 + k]["e"])
    elif op == "replace" and j2 > j1:   # e.g. "sixteen" vs "16": spread the heard span over the script words
        s0, e0 = heard[j1]["s"], heard[j2 - 1]["e"]; n = i2 - i1
        for k in range(n): times[i1 + k] = (s0 + (e0 - s0) * k / n, s0 + (e0 - s0) * (k + 1) / n)
# anything still untimed: between its neighbours
for i in range(len(times)):
    if times[i] is None:
        p = next((times[k] for k in range(i - 1, -1, -1) if times[k]), (0, 0)); q = next((times[k] for k in range(i + 1, len(times)) if times[k]), (p[1] + 0.4, p[1] + 0.4))
        times[i] = (p[1], q[0])
out = [{"w": w, "s": round(t[0], 3), "e": round(t[1], 3)} for w, t in zip(script, times)]
# where the reading differs from the script (numbers written as digits are expected; anything else is worth a listen)
for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
    if op != "equal": print(f"  {op:8} {heard[j1]['s'] if j1 < len(heard) else 0:6.1f}s  script: {' '.join(script[i1:i2])!r:48}  heard: {' '.join(h['w'] for h in heard[j1:j2])!r}", file=sys.stderr)
json.dump(out, sys.stdout)
print(f"aligned {len(out)} script words to {len(heard)} heard words; ends at {out[-1]['e']:.1f}s", file=sys.stderr)
