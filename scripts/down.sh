#!/bin/sh
# Derruba tudo que a subida iniciou, inclusive sobras dos gates.
# Os dados ficam no volume. Use --clean para apagar também os dados.
set -eu
cd "$(dirname "$0")/.."

case "${1:-}" in
  "") extra="" ;;
  --clean) extra="--volumes" ;;
  *) echo "Uso: $0 [--clean]" >&2; exit 2 ;;
esac

docker compose down --remove-orphans $extra
docker compose -f compose.gates.yaml down --remove-orphans --volumes
echo "Catraca derrubada."
