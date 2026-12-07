#!/usr/bin/env bash
# Run World ingestion in the background, detached from the terminal (it survives closing it),
# and keep the Mac awake while it runs. Everything resumes from saved progress after a restart.
#
#   scripts/ingest.sh start live                  live feed + 30s gap sweep
#   scripts/ingest.sh start history-recent        history segment A: last 60 days (credit cap 2.5M)
#   scripts/ingest.sh start history-older         history segment B: June 10 -> where A starts (cap 3.3M)
#   scripts/ingest.sh start intel                 positions, skill, lean, entities every 5 minutes
#   scripts/ingest.sh start poly-live             Polymarket: global trade feed every 3s + resolutions
#   scripts/ingest.sh start poly-history          Polymarket: trades of resolved event markets (>= $10 trades)
#   scripts/ingest.sh stop <name> | status | logs <name>
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOGS="$ROOT/logs"
SVC="$ROOT/services/ingest-world"
mkdir -p "$LOGS"

args_for() {
  case "$1" in
    live)           echo "live" ;;
    history-recent) echo "history --days 60 --credit-cap 2500000" ;;
    history-older)  echo "history --older --credit-cap 3300000" ;;
    intel)          echo "loop" ;;
    poly-live)      echo "live --venue polymarket" ;;
    poly-history)   echo "history --min-trade 10 --min-volume 50000" ;;
    *) echo "unknown process: $1 (live | history-recent | history-older | intel | poly-live | poly-history)" >&2; exit 1 ;;
  esac
}

pattern_for() {
  case "$1" in
    intel) echo "src/main.ts loop" ;;
    poly-live) echo "src/main.ts live --venue polymarket" ;;
    poly-history) echo "src/main.ts history --min-trade" ;;
    live) echo "src/main.ts live$" ;;
    *) echo "src/main.ts $(args_for "$1" | cut -d' ' -f1-2)" ;;
  esac
}
dir_for() {
  case "$1" in intel) echo "$ROOT/services/intel" ;; poly-*) echo "$ROOT/services/ingest-polymarket" ;; *) echo "$SVC" ;; esac
}

is_running() { pgrep -f "$(pattern_for "$1")" >/dev/null 2>&1; }

start() {
  local name="$1"
  if is_running "$name"; then echo "$name is already running"; return; fi
  local rps=35 conc=8
  case "$name" in history-*) rps=42; conc=12 ;; esac   # Helius Developer allows 50 req/s; leave room for live
  (
    cd "$(dir_for "$name")"
    # shellcheck disable=SC2046
    RPC_MAX_RPS=$rps RPC_CONCURRENCY=$conc nohup npx tsx --env-file=../../.env src/main.ts $(args_for "$name") \
      >>"$LOGS/$name.log" 2>&1 &
    local pid=$!
    nohup caffeinate -is -w "$pid" >/dev/null 2>&1 &   # keep the Mac awake until this process exits
    echo "$pid" >"$LOGS/$name.pid"
    echo "started $name (pid $pid), log: $LOGS/$name.log"
  )
}

stop() {
  local name="$1"
  if ! is_running "$name"; then echo "$name is not running"; return; fi
  pkill -INT -f "$(pattern_for "$name")" && echo "stopping $name (it finishes the current batch and saves progress)"
}

status() {
  for n in live history-recent history-older intel poly-live poly-history; do
    if is_running "$n"; then
      echo "$n: running | $(grep -E 'stats|history\[|history:|intel:|live:' "$LOGS/$n.log" 2>/dev/null | tail -1 | cut -c1-180)"
    else
      echo "$n: stopped"
    fi
  done
}

case "${1:-status}" in
  start)  start "${2:?name}" ;;
  stop)   stop "${2:?name}" ;;
  status) status ;;
  logs)   tail -f "$LOGS/${2:?name}.log" ;;
  *) echo "usage: $0 start|stop <name> | status | logs <name>"; exit 1 ;;
esac
