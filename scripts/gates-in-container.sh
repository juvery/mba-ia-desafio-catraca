#!/bin/sh
# Executado dentro do container por scripts/gates.sh. Não chame direto.
set -eu
echo "== artefatos"; npm run --silent artifacts
echo "== tipos"; npm run --silent typecheck
echo "== lint"; npm run --silent lint
echo "== testes"; npm test --silent
