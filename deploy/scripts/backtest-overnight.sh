#!/usr/bin/env bash
# Polymarket event-market backtest in two parallel workers sharing one run id; when both finish, the summary
# (signals by type and score band vs the baseline) is written to ~/tell/logs/backtest-results.txt.
#   nohup ~/tell/scripts/backtest-overnight.sh > ~/tell/logs/backtest-overnight.log 2>&1 &
set -uo pipefail
export LC_ALL=C.UTF-8 NVM_DIR=$HOME/.nvm; . "$NVM_DIR/nvm.sh"
cd ~/tell/app/services/signals
RUN="bt-pm-$(date -u +%Y%m%d%H%M)"
echo "$(date -u +%T) run $RUN starting (2 workers, 256 buckets)"
for i in 0 1; do
  npx tsx --env-file=../../.env src/main.ts backtest --venues polymarket --buckets 256 --run-id "$RUN" --part "$i/2" > ~/tell/logs/backtest-part$i.log 2>&1 &
done
wait
echo "$(date -u +%T) both workers finished; writing summary"
npx tsx --env-file=../../.env src/main.ts summary "$RUN" > ~/tell/logs/backtest-results.txt 2>&1
echo "$(date -u +%T) done: ~/tell/logs/backtest-results.txt"
