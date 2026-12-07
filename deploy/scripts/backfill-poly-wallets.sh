#!/usr/bin/env bash
# One-off: copy Polymarket history into poly_trades_by_wallet, one month (partition) at a time with small blocks so
# memory stays low. Resumable: a month whose row count already matches is skipped. New trades arrive via the MV.
#   nohup ~/tell/scripts/backfill-poly-wallets.sh > ~/tell/logs/backfill-poly-wallets.log 2>&1 &
set -uo pipefail
P=$(grep -E "^CLICKHOUSE_PASSWORD=" ~/tell/app/.env | cut -d= -f2-)
S="max_threads=1&max_insert_threads=1&max_block_size=65536&max_insert_block_size=262144&min_insert_block_size_rows=262144&min_insert_block_size_bytes=0"
q() { echo "$1" | curl -sS --max-time 7200 -u "tell:$P" "http://127.0.0.1:8124/?database=tell&$S" --data-binary @-; }
echo "$(date -u +%T) start: $(q "SELECT count() FROM poly_trades") rows in poly_trades"
months=$(q "SELECT DISTINCT partition FROM system.parts WHERE database = currentDatabase() AND table = 'poly_trades' AND active ORDER BY partition")
if ! [[ "$months" =~ ^[0-9[:space:]]+$ ]]; then echo "could not list months: $months"; exit 1; fi
for m in $months; do
  src=$(q "SELECT count() FROM poly_trades WHERE toYYYYMM(block_time) = $m")
  dst=$(q "SELECT count() FROM poly_trades_by_wallet WHERE toYYYYMM(block_time) = $m")
  if [ "$dst" -ge "$src" ]; then echo "$(date -u +%T) $m: already done ($dst)"; continue; fi
  for attempt in 1 2 3 4 5; do
    out=$(q "INSERT INTO poly_trades_by_wallet (wallet, block_time, id, market_id, side, outcome_side, outcome, price, implied_yes, notional_usd, size, tx_hash, ingested_at)
             SELECT wallet, block_time, id, market_id, side, outcome_side, outcome, price, implied_yes, notional_usd, size, tx_hash, ingested_at
             FROM poly_trades WHERE toYYYYMM(block_time) = $m" 2>&1)
    if [ -z "$out" ]; then echo "$(date -u +%T) $m: $src rows copied"; break; fi
    echo "$(date -u +%T) $m: attempt $attempt failed: ${out:0:160}"; sleep $((attempt * 30))
  done
done
echo "$(date -u +%T) done: $(q "SELECT count() FROM poly_trades_by_wallet") rows in poly_trades_by_wallet"
