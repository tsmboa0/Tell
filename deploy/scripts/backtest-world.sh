#!/usr/bin/env bash
# World event-market backtest (crypto up/down excluded), two parallel workers sharing one run id; the summary goes to
# ~/tell/logs/backtest-world-results.txt.   nohup ~/tell/scripts/backtest-world.sh > ~/tell/logs/backtest-world.log 2>&1 &
set -uo pipefail
export LC_ALL=C.UTF-8 NVM_DIR=$HOME/.nvm; . "$NVM_DIR/nvm.sh"
cd ~/tell/app/services/signals
RUN="bt-world-$(date -u +%Y%m%d%H%M)"
echo "$(date -u +%T) run $RUN starting (2 workers, 64 buckets)"
for i in 0 1; do
  npx tsx --env-file=../../.env src/main.ts backtest --venues world --buckets 64 --run-id "$RUN" --part "$i/2" > ~/tell/logs/backtest-world-part$i.log 2>&1 &
done
wait
echo "$(date -u +%T) both workers finished; writing summary"
npx tsx --env-file=../../.env src/main.ts summary "$RUN" > ~/tell/logs/backtest-world-results.txt 2>&1
echo "$(date -u +%T) done: ~/tell/logs/backtest-world-results.txt"
