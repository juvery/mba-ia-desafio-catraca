#!/bin/sh
# Consulta o banco do produto no ar. Ex.: ./scripts/sql.sh "SELECT id, status FROM events"
set -eu
cd "$(dirname "$0")/.."
docker compose exec -T db psql -U catraca -d catraca -v ON_ERROR_STOP=1 -c "$1"
