#!/bin/sh
# Sobe o produto inteiro (banco, migrações, seed e aplicação) e só volta quando ele responde.
set -eu
cd "$(dirname "$0")/.."

if ! docker compose up -d --build --wait --remove-orphans; then
  echo "A subida falhou. Últimas linhas dos serviços:" >&2
  docker compose logs --tail 40 >&2 || true
  exit 1
fi

endereco=$(docker compose port app 4700)
echo "Catraca no ar: http://$endereco"
