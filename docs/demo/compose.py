"""Assemble the demo video from the rendered graphics and the recorded clips (docs/demo/out), with transitions,
section labels, music and sound effects. This is the visual preview cut (timed to the script); once the voice-over
arrives, its section timings replace the durations below and the voice track is mixed in.
Usage: python3 compose.py [out.mp4] [--voice voice.wav]
"""
import json
import subprocess
import sys

OUT = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "out/tell-demo-preview-v2.mp4"   # every version keeps its own file
VOICE = sys.argv[sys.argv.index("--voice") + 1] if "--voice" in sys.argv else None
R = "out/raw/"; A = "out/audio/"

# (file, in, out, transition into this segment [seconds; ~0 = cut], label, sound cues [(sfx, seconds into segment)])
SEG = [
    ("out/card1.mp4", 0, 6.0, 0.0, None, [("hit", 0.0)]),
    ("out/card2.mp4", 0, 6.0, 0.04, None, [("hit", 0.0)]),
    ("out/card3.mp4", 0, 6.5, 0.04, None, [("hit", 0.0)]),
    ("out/statement.mp4", 0, 6.0, 0.5, None, [("whoosh", -0.3)]),
    ("out/intro.mp4", 0, 5.5, 0.45, None, [("hit", 0.15)]),
    ("out/replay.mp4", 0, 20.0, 0.45, None, [("whoosh", -0.3), ("chime", 11.2)]),
    (R + "market.mp4", 0.3, 2.9, 0.45, "01", [("whoosh", -0.3), ("click", 1.8)]),
    (R + "market.mp4", 5.0, 7.9, 0.15, None, [("click", 2.75)]),
    (R + "market.mp4", 13.6, 24.0, 0.25, None, []),
    (R + "wallet.mp4", 0.5, 6.8, 0.4, "02", [("whoosh", -0.3), ("click", 1.9), ("click", 5.7)]),
    (R + "wallet.mp4", 9.0, 18.0, 0.25, None, []),
    (R + "world.mp4", 0.4, 4.6, 0.3, None, []),
    (R + "handoff.mp4", 0.0, 2.9, 0.4, None, [("whoosh", -0.3)]),
    (R + "dashboard.mp4", 0.5, 11.0, 0.35, "03", []),
    ("out/card4.mp4", 0, 5.5, 0.4, None, [("hit", 0.0)]),
    (R + "perps.mp4", 0.5, 9.5, 0.35, "04", [("whoosh", -0.3)]),
    (R + "perps.mp4", 10.0, 13.5, 0.25, None, []),
    (R + "ledger.mp4", 0.5, 15.8, 0.4, "05", [("whoosh", -0.3), ("click", 4.3), ("click", 7.8), ("chime", 9.2)]),
    (R + "models.mp4", 0.5, 15.4, 0.4, "06", [("whoosh", -0.3)]),
    (R + "api.mp4", 0.5, 7.0, 0.4, "07", [("whoosh", -0.3)]),
    ("out/endcard.mp4", 0, 6.0, 0.6, None, [("hit", 0.2)]),
]
SFX_GAIN = {"hit": 0.9, "whoosh": 0.35, "click": 0.45, "chime": 0.35}

def main():
    args = ["ffmpeg", "-y", "-loglevel", "error"]
    for f, a, b, *_ in SEG:
        args += ["-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", f]
    # timeline: each segment starts where the previous ends, minus its transition (overlap)
    starts, t = [], 0.0
    for i, (f, a, b, tr, *_rest) in enumerate(SEG):
        s = 0.0 if i == 0 else t - max(tr, 0.04); starts.append(s); t = s + (b - a)
    total = t
    fc = []
    for i in range(len(SEG)):
        fc.append(f"[{i}:v]fps=30,scale=1920:1080:flags=lanczos,setsar=1,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{i}]")
    prev, acc = "v0", SEG[0][2] - SEG[0][1]
    for i in range(1, len(SEG)):
        tr = max(SEG[i][3], 0.04); off = acc - tr
        fc.append(f"[{prev}][v{i}]xfade=transition=fade:duration={tr:.3f}:offset={off:.3f}[x{i}]")
        prev, acc = f"x{i}", off + (SEG[i][2] - SEG[i][1])
    # section labels: 3.2 s from 0.6 s into their segment, fading in and out
    n_in = len(SEG); labels = [(i, SEG[i][4]) for i in range(len(SEG)) if SEG[i][4]]
    for k, (i, lab) in enumerate(labels):
        args += ["-loop", "1", "-t", "3.2", "-i", f"out/labels/{lab}.png"]
        st = starts[i] + 0.6
        fc.append(f"[{n_in + k}:v]format=rgba,fade=in:st=0:d=0.45:alpha=1,fade=out:st=2.7:d=0.5:alpha=1,setpts=PTS+{st:.3f}/TB[l{k}]")
        fc.append(f"[{prev}][l{k}]overlay=0:0:eof_action=pass:format=auto[o{k}]"); prev = f"o{k}"
    fc.append(f"[{prev}]fade=out:st={total - 0.9:.3f}:d=0.9,format=yuv420p[vout]")
    # audio: the pad (or a chosen track), sound cues, the voice when there is one
    n = n_in + len(labels)
    args += ["-i", A + "pad.wav"]; music = n; n += 1
    music_gain = 0.32 if VOICE else 0.5
    fc.append(f"[{music}:a]atrim=0:{total:.3f},afade=in:d=2.5,afade=out:st={total - 3:.3f}:d=3,volume={music_gain}[mus]")
    mix = ["[mus]"]
    cues = []
    for i, seg in enumerate(SEG):
        for sfx, at in seg[5]:
            cues.append((sfx, max(0.0, starts[i] + at)))
    for k, (sfx, at) in enumerate(cues):
        args += ["-i", A + f"{sfx}.wav"]; idx = n; n += 1; ms = int(at * 1000)
        fc.append(f"[{idx}:a]volume={SFX_GAIN[sfx]},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]")
    if VOICE:
        args += ["-i", VOICE]; fc.append(f"[{n}:a]volume=1.0[vo]"); mix.append("[vo]"); n += 1
    fc.append(f"{''.join(mix)}amix=inputs={len(mix)}:normalize=0:duration=first,alimiter=limit=0.9[aout]")
    args += ["-filter_complex", ";".join(fc), "-map", "[vout]", "-map", "[aout]", "-t", f"{total:.3f}",
             "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", OUT]
    subprocess.run(args, check=True)
    json.dump({"total": total, "starts": [round(s, 2) for s in starts]}, open(OUT + ".timeline.json", "w"))
    print(f"{OUT}: {total:.1f}s, {len(SEG)} segments, {len(cues)} sound cues")

main()
