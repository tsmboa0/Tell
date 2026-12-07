#!/usr/bin/env bash
# Jupiter Perps history, newest-first, back N days (default 110 ~ 6M Helius credits). Starts gently while World history
# is still crawling, then a watcher raises the request rate to 40/s when World history finishes. Resumable.
#   nohup ~/tell/scripts/jupiter-history.sh 110 > ~/tell/logs/jupiter-history.log 2>&1 &
set -uo pipefail
DAYS="${1:-110}"
export LC_ALL=C.UTF-8 NVM_DIR=$HOME/.nvm; . "$NVM_DIR/nvm.sh"
RATE=~/tell/jup_rps
pm2 jlist 2>/dev/null | grep -q '"name":"world-history".*"status":"online"' && echo 6 > "$RATE" || echo 40 > "$RATE"
( until ! pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s).find(p=>p.name==="world-history");process.exit(p&&p.pm2_env.status==="online"?0:1)})'; do sleep 60; done
  echo 40 > "$RATE"; echo "$(date -u +%T) world history finished: jupiter crawl raised to 40 req/s" ) &
cd ~/tell/app/services/ingest-perps
for attempt in $(seq 1 50); do   # restart after a crash; the cursor makes it resume
  JUP_RPS_FILE="$RATE" JUP_CONCURRENCY=16 npx tsx --env-file=../../.env src/main.ts jupiter-history --days "$DAYS" && break
  echo "$(date -u +%T) crashed; restarting in 60s (attempt $attempt)"; sleep 60
done
