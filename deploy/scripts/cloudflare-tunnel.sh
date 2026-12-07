#!/usr/bin/env bash
# Cloudflare Tunnel: tellanalytics.xyz -> the API + web app on 127.0.0.1:8790. No root and no open ports: the connector
# dials out to Cloudflare. The token is read from the app's .env at start and handed over as an environment variable
# (TUNNEL_TOKEN), so it never appears in the process list or in pm2's saved config.
set -euo pipefail
cd "$(dirname "$0")/../.."
TUNNEL_TOKEN="$(grep -m1 '^CLOUDFLARE_TUNNEL_TOKEN=' .env | cut -d= -f2- | tr -d '"'"'"' \r')"
if [ -z "$TUNNEL_TOKEN" ]; then echo "CLOUDFLARE_TUNNEL_TOKEN is missing from .env"; sleep 300; exit 1; fi
export TUNNEL_TOKEN
exec "$HOME/bin/cloudflared" tunnel --no-autoupdate run
