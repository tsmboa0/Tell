#!/bin/bash
# Load the style labels from the latest training run into Postgres (runs on the server, in one transaction).
set -euo pipefail
cd "$(dirname "$0")"
DB=$(grep -E "^DATABASE_URL=" ~/tell/app/.env | cut -d= -f2- | tr -d '"')
gzip -cd results/style-v1-labels.tsv.gz | psql "$DB" -v ON_ERROR_STOP=1 -q \
  -c "BEGIN" -c "CREATE TEMP TABLE s (wallet text, cluster smallint, style text)" \
  -c "\copy s FROM STDIN WITH (FORMAT csv, DELIMITER E'\t', HEADER true)" \
  -c "TRUNCATE wallet_style" -c "INSERT INTO wallet_style (wallet, style, cluster, model) SELECT lower(wallet), style, cluster, 'style-v1' FROM s ON CONFLICT (wallet) DO NOTHING" \
  -c "COMMIT"
psql "$DB" -Atc "SELECT style, count(*) FROM wallet_style GROUP BY style ORDER BY 2 DESC"
