"""Final cut, timed to the voice-over (Brian, speed 1.0: out/audio/vo/brian-v2.mp3, cues in brian-v2-cues.json).
Each segment is placed at the moment its words start; a few product moments run slightly slower or faster so the
zoom lands on the line that describes it. Music (Coma-Media, "Minimal Technology Ambient_Soft Dawn", Pixabay licence)
is ducked under the voice; sound effects mark the cuts. Usage: python3 compose_v3.py [out.mp4]
"""
import json
import subprocess
import sys

OUT = sys.argv[1] if len(sys.argv) > 1 else "out/tell-demo-v3.mp4"
R, A = "out/raw/", "out/audio/"
VO = A + "vo/brian-v2.mp3"
MUSIC = A + "coma-media-minimal-technology-ambient_soft-dawn-12784.mp3"
TOTAL = 178.2

# (timeline start, file, source in, speed, transition into it, label, sound cues [(sfx, seconds after start)])
SEG = [
    (0.00, "out/card1.mp4", 0, 1, 0.0, None, [("hit", 0.0)]),
    (6.45, "out/card2.mp4", 0, 1, 0.04, None, [("hit", 0.0)]),
    (12.43, "out/card3.mp4", 0, 1, 0.04, None, [("hit", 0.0)]),
    (20.30, "out/statement.mp4", 0, 1, 0.45, None, [("whoosh", -0.3)]),
    (25.95, "out/intro.mp4", 0, 1, 0.45, None, [("hit", 0.1)]),
    (32.35, "out/replay.mp4", 0, 1, 0.45, None, [("whoosh", -0.3), ("chime", 11.15)]),
    (54.25, R + "market.mp4", 0.6, 1, 0.4, "01", [("whoosh", -0.3), ("click", 1.5)]),
    (56.55, R + "market.mp4", 5.6, 1, 0.15, None, [("click", 2.2)]),
    (58.85, R + "market.mp4", 13.6, 0.6, 0.25, None, []),          # the page loads, slowed so the zoom lands on its line
    (66.20, R + "market.mp4", 18.0, 1, 0.04, None, []),
    (73.40, R + "wallet.mp4", 1.3, 1.4, 0.35, "02", [("whoosh", -0.3), ("click", 0.5), ("click", 3.55)]),
    (77.40, R + "wallet.mp4", 11.4, 1, 0.25, None, []),
    (80.55, R + "world.mp4", 0.6, 1, 0.3, None, []),
    (83.55, R + "handoff.mp4", 0.2, 1, 0.35, None, [("whoosh", -0.3)]),
    (85.00, R + "dashboard.mp4", 2.0, 1, 0.3, "03", []),
    (89.75, "out/card4.mp4", 0, 1, 0.35, None, [("hit", 0.0)]),
    (96.00, R + "perps.mp4", 10.0, 1, 0.35, "04", [("whoosh", -0.3)]),
    (98.85, R + "perps.mp4", 2.3, 1, 0.3, None, []),
    (104.70, R + "ledger.mp4", 0.5, 1, 0.35, "05", [("whoosh", -0.3), ("click", 4.3)]),
    (111.85, R + "ledger.mp4", 8.0, 1, 0.2, None, [("click", 0.3), ("chime", 1.6)]),
    (117.50, "out/ml.mp4", 0, 1, 0.4, None, [("whoosh", -0.3), ("hit", 20.75)]),
    (155.70, R + "models.mp4", 0.5, 1, 0.4, None, [("whoosh", -0.3)]),
    (168.20, R + "api.mp4", 0.5, 1, 0.4, None, [("whoosh", -0.3)]),
    (171.80, "out/endcard.mp4", 0, 1, 0.5, None, [("hit", 0.15)]),
]
GAIN = {"hit": 0.55, "whoosh": 0.22, "click": 0.3, "chime": 0.25}


def main():
    args = ["ffmpeg", "-y", "-loglevel", "error"]
    lens = []
    for i, (s, f, a, sp, tr, lab, cues) in enumerate(SEG):
        end = SEG[i + 1][0] + max(SEG[i + 1][4], 0.04) if i + 1 < len(SEG) else TOTAL
        L = end - s; lens.append(L)
        args += ["-ss", f"{a:.3f}", "-t", f"{L * sp + 0.1:.3f}", "-i", f]
    fc = []
    for i, (s, f, a, sp, *_r) in enumerate(SEG):
        fc.append(f"[{i}:v]setpts=(PTS-STARTPTS)/{sp},fps=30,scale=1920:1080:flags=lanczos,setsar=1,format=yuv420p,trim=duration={lens[i]:.3f},setpts=PTS-STARTPTS[v{i}]")
    prev = "v0"
    for i in range(1, len(SEG)):
        tr = max(SEG[i][4], 0.04)
        fc.append(f"[{prev}][v{i}]xfade=transition=fade:duration={tr:.3f}:offset={SEG[i][0]:.3f}[x{i}]"); prev = f"x{i}"
    n = len(SEG)
    for i, (s, f, a, sp, tr, lab, cues) in enumerate(SEG):
        if not lab: continue
        args += ["-loop", "1", "-t", "3.2", "-i", f"out/labels/{lab}.png"]
        fc.append(f"[{n}:v]format=rgba,fade=in:st=0:d=0.45:alpha=1,fade=out:st=2.7:d=0.5:alpha=1,setpts=PTS+{s + 0.6:.3f}/TB[l{n}]")
        fc.append(f"[{prev}][l{n}]overlay=0:0:eof_action=pass:format=auto[o{n}]"); prev = f"o{n}"; n += 1
    fc.append(f"[{prev}]fade=out:st={TOTAL - 1.2:.3f}:d=1.2,format=yuv420p[vout]")
    # voice: loudness-normalised, split to drive the music's ducking
    args += ["-i", VO]; vo = n; n += 1
    fc.append(f"[{vo}:a]loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000,asplit=2[vo][vok]")
    # music: the track in order to 117 s, then a slow crossfade back into its build (70 s) for the ML section
    args += ["-i", MUSIC, "-i", MUSIC]; m1, m2 = n, n + 1; n += 2
    fc.append(f"[{m1}:a]atrim=0:119,aresample=48000[ma]")
    fc.append(f"[{m2}:a]atrim=70,asetpts=PTS-STARTPTS,aresample=48000[mb]")
    fc.append(f"[ma][mb]acrossfade=d=4:c1=qsin:c2=qsin,atrim=0:{TOTAL:.3f},volume=-9dB,afade=in:d=1.5,afade=out:st={TOTAL - 3.5:.3f}:d=3.5[mus]")
    fc.append("[mus][vok]sidechaincompress=threshold=0.025:ratio=5:attack=60:release=900:makeup=1[duck]")
    mix = ["[vo]", "[duck]"]
    k = 0
    for i, (s, f, a, sp, tr, lab, cues) in enumerate(SEG):
        for sfx, at in cues:
            args += ["-i", A + f"{sfx}.wav"]; ms = int(max(0, s + at) * 1000)
            fc.append(f"[{n}:a]aresample=48000,volume={GAIN[sfx]},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]"); n += 1; k += 1
    fc.append(f"{''.join(mix)}amix=inputs={len(mix)}:normalize=0:duration=longest,atrim=0:{TOTAL:.3f},loudnorm=I=-15:TP=-2.0:LRA=11,alimiter=limit=0.79:level=disabled[aout]")
    args += ["-filter_complex", ";".join(fc), "-map", "[vout]", "-map", "[aout]", "-t", f"{TOTAL:.3f}",
             "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", OUT]
    subprocess.run(args, check=True)
    print(f"{OUT}: {TOTAL:.1f}s, {len(SEG)} segments, {k} sound cues")


main()
