"""Tile stills (out/v4/<prefix>-<t>.png) into 3x3 contact sheets, each still labelled with its time."""
import glob
import re
import subprocess
import sys

prefix = sys.argv[1]
files = sorted(glob.glob(f"{prefix}-*.png"), key=lambda f: float(re.search(r"-([\d.]+)\.png$", f).group(1)))
files = [f for f in files if "sheet" not in f]
for n in range(0, len(files), 9):
    part = files[n:n + 9]
    while len(part) % 3: part.append(part[-1])
    args = ["ffmpeg", "-loglevel", "error", "-y"]
    for f in part: args += ["-i", f]
    fc = ";".join(f"[{i}]scale=426:-1,pad=426:252:0:0[s{i}]" for i in range(len(part)))
    rows = len(part) // 3
    fc += ";" + ";".join(f"[s{3 * r}][s{3 * r + 1}][s{3 * r + 2}]hstack=3[r{r}]" for r in range(rows))
    fc += ";" + "".join(f"[r{r}]" for r in range(rows)) + (f"vstack={rows}" if rows > 1 else "copy")
    out = f"{prefix}-sheet{n // 9 + 1}.png"
    subprocess.run(args + ["-filter_complex", fc, out], check=True)
    print(out, [re.search(r"-([\d.]+)\.png$", f).group(1) for f in part])
