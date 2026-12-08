"""Mix the v4 film's sound: the voice-over (if given), the music ducked under it, and effects placed from the timeline
and the takes' logs (pins, highlighter, stamp, typing, clicks, chapter whooshes, the verify chime).
Usage: python3 assemble.py <film.mp4> <out.mp4> [voice.wav|mp3]"""
import json
import random
import re
import subprocess
import sys
from urllib.parse import parse_qs, urlparse

HERE = __file__.rsplit("/", 1)[0]
ARGS = [x for x in sys.argv[1:] if not x.startswith("--")]
FILM, OUT = ARGS[0], ARGS[1]; VOICE = ARGS[2] if len(ARGS) > 2 else None
TL = json.load(open(f"{HERE}/timeline.json")); TOTAL = TL["total"]
SFX = f"{HERE}/../out/v4/sfx/"; MUSIC = f"{HERE}/../out/audio/coma-media-minimal-technology-ambient_soft-dawn-12784.mp3"
random.seed(4)
SHOW = "--cues" in sys.argv
cues = []   # (time, file, gain)

def board_cues(seg):
    q = parse_qs(urlparse(seg["src"]).query); c = json.loads(q["cues"][0]); scene = q["scene"][0]; base = 0 if seg["clock"] == "global" else seg["start"]
    if scene == "open":
        for drop in (c["april"], c["eight"] - 0.15, c["feb"], c["nov"]): cues.append((base + drop + 0.32, "pin", 0.45))
        for m in (c["april"] + 1.0, c["april"] + 1.7, c["eight"] + 0.35, c["million"], c["hours"], c["nvHead"], c["nv20k"]): cues.append((base + m, "marker", 1.2))
        cues.append((base + c["spotted"], "stamp", 1.8))
    else:
        cues.append((base + c["drop"] + 0.32, "pin", 0.45)); cues.append((base + c["mark"], "marker", 1.2))

def shot_cues(seg):
    shot = parse_qs(urlparse(seg["src"]).query)["shot"][0]; M = json.load(open(f"{HERE}/../out/v4/raw/{shot}.json"))
    # the same time map as browser.html: recording time -> voice-over time
    anch, drift, skip = [[M["vo0"], 0.0]], 0.0, None
    for e in M["events"]:
        vo = M["vo0"] + e["t"] - drift
        if e["kind"] == "skip-start":
            if vo > anch[-1][0] + 0.01: anch.append([vo, e["t"]])
            skip = (vo, e["t"])
        elif e["kind"] == "skip-end" and skip:
            anch.append([skip[0] + 0.001, e["t"]]); drift = e["t"] - (skip[0] - M["vo0"]); skip = None
    anch.append([M["vo0"] + 1e4, 1e4 + drift])
    def vo_at(rec):
        i = 0
        while i < len(anch) - 2 and anch[i + 1][1] <= rec: i += 1
        (v0, r0), (v1, r1) = anch[i], anch[i + 1]
        return v0 + (rec - r0) * (v1 - v0) / max(1e-6, r1 - r0)
    for e in M["events"]:
        t = vo_at(e["t"])
        if not (seg["start"] <= t < seg["end"]): continue
        if e["kind"] == "click": cues.append((t, "click", 0.85))
        if e["kind"] == "key": cues.append((t, f"key{random.randint(1, 6)}", 1.1))
    if shot == "ledger":
        last = [e for e in M["events"] if e["kind"] == "hl" and "Root is in the Solana" in e["q"]]
        if last: cues.append((vo_at(last[0]["t"]) + 0.1, "chime", 0.7))
    if shot == "tour":   # the address bar typing, drawn by the composite before the first load
        start, end = M["vo0"] - 1.55, M["vo0"] - 0.35; n = len("tellanalytics.xyz")
        for i in range(n): cues.append((start + (end - start) * i / n, f"key{random.randint(1, 6)}", 1.1))
        cues.append((end + 0.08, "key1", 1.5))

for seg in TL["segments"]:
    if seg["src"].startswith("board.html"): board_cues(seg)
    if seg["src"].startswith("browser.html"): shot_cues(seg)
    if seg["id"] in ("built", "close", "end"): cues.append((seg["start"] + 0.05, "whoosh", 0.9))
for ch in TL["chapters"]: cues.append((ch["t"] - 0.1, "whoosh", 1.0))
if SHOW:
    from collections import Counter
    print(Counter(f for _, f, _ in cues).most_common())
    for t, f, g in sorted(cues):
        if not f.startswith("key"): print(f"  {t:7.2f} {f} {g}")

def loudness(path):   # integrated loudness (LUFS) and true peak (dBFS), measured with EBU R128
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    tail = r[r.rindex("Summary:"):]
    return float(re.search(r"I:\s+(-?[\d.]+) LUFS", tail).group(1)), float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", tail).group(1))


MIX = OUT.rsplit(".", 1)[0] + "-mix.wav"
args = ["ffmpeg", "-y", "-loglevel", "error"]; fc = []; mix = []; n = 0
if VOICE:   # the voice at -16 LUFS, by a fixed gain (no gain riding)
    vi, _ = loudness(VOICE)
    args += ["-i", VOICE]; fc.append(f"[{n}:a]aresample=48000,aformat=channel_layouts=stereo,volume={-16 - vi:.2f}dB,apad=whole_dur={TOTAL:.3f},asplit=2[vo][vok]"); mix.append("[vo]"); n += 1
args += ["-i", MUSIC, "-i", MUSIC]; m1, m2 = n, n + 1; n += 2
# the track runs from the start (its soft intro under the evidence board, swelling into the stamp); it ends at about
# 143 s, so at 136 s it crossfades back into its soft opening for the close and the end card
fc.append(f"[{m1}:a]atrim=0:140,aresample=48000,aformat=channel_layouts=stereo[ma]"); fc.append(f"[{m2}:a]atrim=2:60,asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo[mb]")
fc.append(f"[ma][mb]acrossfade=d=4:c1=qsin:c2=qsin,atrim=0:{TOTAL:.3f},volume={-8 if VOICE else -6}dB,afade=in:d=1.5,afade=out:st={TOTAL - 3.5:.3f}:d=3.5[mus]")
if VOICE: fc.append("[mus][vok]sidechaincompress=threshold=0.025:ratio=5:attack=60:release=900:makeup=1[bed]"); mix.append("[bed]")
else: mix.append("[mus]")
for k, (t, f, g) in enumerate(sorted(cues)):
    args += ["-i", f"{SFX}{f}.wav"]; ms = max(0, int(t * 1000))
    fc.append(f"[{n}:a]aresample=48000,aformat=channel_layouts=stereo,volume={g},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]"); n += 1
fc.append(f"{''.join(mix)}amix=inputs={len(mix)}:normalize=0:duration=longest,apad=whole_dur={TOTAL:.3f},atrim=0:{TOTAL:.3f}[aout]")
subprocess.run(args + ["-filter_complex", ";".join(fc), "-map", "[aout]", "-c:a", "pcm_s24le", MIX], check=True)
# master: a fixed gain to -15 LUFS, then a peak limiter at -1.5 dBFS
mi, mp = loudness(MIX)
if FILM == "-":   # audio only: report and stop
    print(f"mix only: {MIX}: {mi:.1f} LUFS, peak {mp:.1f} dBFS, {len(cues)} sound cues"); sys.exit(0)
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", FILM, "-i", MIX, "-filter_complex", f"[1:a]volume={-15 - mi:.2f}dB,alimiter=limit=0.84:attack=3:release=60:level=disabled[a]",
                "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest", "-movflags", "+faststart", OUT], check=True)
fi, fp = loudness(OUT)
print(f"{OUT}: {TOTAL:.1f}s, {len(cues)} sound cues{' + voice' if VOICE else ''}; mix {mi:.1f} LUFS -> {fi:.1f} LUFS, peak {fp:.1f} dBFS")
