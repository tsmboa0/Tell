#!/usr/bin/env bash
# Operate the Tell server from your Mac (docs/deploy.md).
#
#   scripts/server.sh status              process list, memory, disk, latest progress lines
#   scripts/server.sh logs <process>      follow a process log (world-live, world-history, intel, poly-live, poly-history, clickhouse)
#   scripts/server.sh deploy [process]    upload code, install deps, run migrations, reload all apps (or only one)
#   scripts/server.sh restart <process>   restart one process
#   scripts/server.sh ssh                 open a shell on the server
#   scripts/server.sh open                tunnel the web app to http://localhost:8790 on this Mac (Ctrl-C to stop)
set -euo pipefail

# the server and its key live outside the repo: export them, or put them in .env.deploy (git-ignored)
if [ -f "$(dirname "$0")/../.env.deploy" ]; then set -a; . "$(dirname "$0")/../.env.deploy"; set +a; fi   # exported: the web build reads TELL_BASE
HOST="${TELL_SERVER:?set TELL_SERVER=user@host (in .env.deploy or your shell)}"
KEY="${TELL_SSH_KEY:-$HOME/.ssh/tell_deploy_ed25519}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SSH=(ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes "$HOST")
PRE='export LC_ALL=C.UTF-8 NVM_DIR=$HOME/.nvm; . $NVM_DIR/nvm.sh; cd ~/tell/app'

remote() { "${SSH[@]}" "$PRE; $1" 2>&1 | grep -v "perl: warning"; }

case "${1:-status}" in
  status)
    remote 'pm2 jlist 2>/dev/null | node -e "let s=\"\";process.stdin.on(\"data\",d=>s+=d).on(\"end\",()=>{for(const p of JSON.parse(s))console.log(p.name.padEnd(14),p.pm2_env.status.padEnd(8),(\"restarts=\"+p.pm2_env.restart_time).padEnd(12),\"mem=\"+Math.round((p.monit.memory||0)/1e6)+\"MB\")})";
      echo; free -h | awk "/Mem/{print \"server RAM available: \"\$7}"; df -h ~ | tail -1 | awk "{print \"disk free: \"\$4\" (\"\$5\" used)\"}";
      echo; for p in world-live world-history intel poly-live poly-history; do printf "%-14s " $p; grep -E "stats|history|intel:|live:|list:|markets:" ~/.pm2/logs/$p-out.log 2>/dev/null | tail -1 | cut -c1-170; echo; done' ;;
  logs)
    "${SSH[@]}" "tail -n 50 -f ~/.pm2/logs/${2:?process}-out.log ~/.pm2/logs/${2}-error.log" ;;
  deploy)
    # the web app is built here (fast, no dev dependencies needed on the server) and shipped as static files
    (cd "$ROOT" && pnpm --filter @tell/web build >/dev/null) || { echo "web build failed"; exit 1; }
    rsync -az --delete --exclude node_modules --exclude '.env' --exclude 'keys/' --exclude 'logs/' --exclude 'infra/data/' \
      --exclude '.turbo' --exclude '.git' \
      --exclude '/docs/demo/out/' --exclude '/docs/demo/ref/' --exclude '/ml/.venv/' -e "ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes" "$ROOT/" "$HOST:tell/app/"
    ONLY="${2:+--only $2}"   # long-running history jobs restart from saved progress, but don't bounce them needlessly
    remote "pnpm install --frozen-lockfile 2>&1 | tail -1 && npx tsx --env-file=.env packages/db/migrate.ts && pm2 startOrReload deploy/pm2.config.cjs --update-env $ONLY 2>&1 | tail -3 && pm2 save >/dev/null" ;;
  restart)
    remote "pm2 restart ${2:?process} && pm2 save >/dev/null" ;;
  ssh)
    exec ssh -i "$KEY" -o IdentitiesOnly=yes "$HOST" ;;
  open)
    echo "Tell is at http://localhost:8790 (Ctrl-C to close the tunnel)"
    exec ssh -N -o ExitOnForwardFailure=yes -i "$KEY" -o IdentitiesOnly=yes -L 8790:127.0.0.1:8790 "$HOST" ;;
  *) echo "usage: $0 status | logs <process> | deploy [process] | restart <process> | ssh | open"; exit 1 ;;
esac
