#!/usr/bin/env bash
[ -f "$(dirname "$0")/../.env.deploy" ] && . "$(dirname "$0")/../.env.deploy"   # TELL_SERVER lives outside the repo
# Forward the server's databases to this Mac for development (private, nothing exposed publicly):
#   Postgres 127.0.0.1:15433 -> server 5433, ClickHouse HTTP 127.0.0.1:18124 -> server 8124
# Use with .env.server-tunnel (created once; git-ignored). Stop with: pkill -f "tell-tunnel"
exec ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -i "$HOME/.ssh/tell_deploy_ed25519" -o IdentitiesOnly=yes \
  -L 15433:127.0.0.1:5433 -L 18124:127.0.0.1:8124 "${TELL_SERVER:?set TELL_SERVER=user@host in .env.deploy}" -o "SetEnv=TELL=tell-tunnel"
