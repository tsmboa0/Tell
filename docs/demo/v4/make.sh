#!/bin/bash
# Rebuild video v4 for a voice-over: time the script to it, re-record the takes on those cues, render, mix.
# Usage: v4/make.sh <voice.mp3|wav> <name>      e.g. v4/make.sh ../out/audio/vo/my-voice.m4a v4-myvoice
set -euo pipefail
cd "$(dirname "$0")"
VOICE=$1; NAME=$2; PY=/Users/tsmboa/dev/tell/ml/.venv/bin/python
echo "== timing the script to the voice"; $PY align.py "$VOICE" > words.json
python3 cues.py words.json > cues.json && python3 timeline.py words.json
echo "== recording the takes on the new cues"; node shots.mjs all
echo "== rendering"; T=$(python3 -c "import json; print(json.load(open('timeline.json'))['total'])")
node render.mjs "http://127.0.0.1:8767/v4/film.html" "../out/v4/$NAME-silent.mp4" "$T"
echo "== mixing"; python3 assemble.py "../out/v4/$NAME-silent.mp4" "../out/v4/$NAME.mp4" "$VOICE"
echo "done: out/v4/$NAME.mp4"
