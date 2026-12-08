#!/bin/bash
# Stream training datasets from the server's ClickHouse straight to ml/data (gzip), nothing stored server-side.
# Usage: ml/export.sh <name> [chunked]
set -euo pipefail
cd "$(dirname "$0")"
[ -f ../.env.deploy ] && . ../.env.deploy
name=$1; chunks=${2:-}
run() {  # $1 = sql text
  if [ -n "${ON_SERVER:-}" ]; then
    P=$(grep -E "^CLICKHOUSE_PASSWORD=" ~/tell/app/.env | cut -d= -f2-)
    curl -sS --fail-with-body -u "tell:$P" "127.0.0.1:8124/?database=tell&max_execution_time=3600&max_memory_usage=1500000000&max_threads=2" --data-binary @- <<<"$1" | gzip -6
    return
  fi
  ssh -i ~/.ssh/tell_deploy_ed25519 -o IdentitiesOnly=yes -o BatchMode=yes "$TELL_SERVER" \
    'P=$(grep -E "^CLICKHOUSE_PASSWORD=" ~/tell/app/.env | cut -d= -f2-); curl -sS --fail-with-body -u "tell:$P" "127.0.0.1:8124/?database=tell&max_execution_time=3600&max_memory_usage=1500000000&max_threads=2" --data-binary @- | gzip -6' <<<"$1"
}
out=data/$name.tsv.gz; : > "$out"
if [ -n "$chunks" ]; then
  hex=(0 1 2 3 4 5 6 7 8 9 a b c d e f); first=1
  for i in "${!hex[@]}"; do
    lo="0x${hex[$i]}"; hi=$([ "$i" -lt 15 ] && echo "0x${hex[$((i+1))]}" || echo "0y")
    sql=$(sed "s/__LO__/$lo/g; s/__HI__/$hi/g" "sql/$name.sql")
    [ $first = 1 ] || sql=${sql/TSVWithNames/TSV}
    run "$sql" >> "$out"; first=0; echo "$name chunk $lo done $(date +%H:%M:%S)"
  done
else
  run "$(cat "sql/$name.sql")" > "$out"
fi
echo "$name: $(gzip -cd "$out" | wc -l | tr -d ' ') lines, $(du -h "$out" | cut -f1)"
