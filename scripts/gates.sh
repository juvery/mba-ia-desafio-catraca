#!/bin/sh
# Roda todos os gates: histórico dos relatórios (precisa do Git, por isso roda aqui) e, em
# container com banco descartável, tipos, lint, artefatos e testes automatizados.
set -eu
cd "$(dirname "$0")/.."

sh scripts/check-reports-history.sh

limpar() {
  docker compose -f compose.gates.yaml down --remove-orphans --volumes >/dev/null 2>&1 || true
}
trap limpar EXIT INT TERM

docker compose -f compose.gates.yaml build --quiet gates
docker compose -f compose.gates.yaml run --rm gates
echo "Gates: tudo passou."
