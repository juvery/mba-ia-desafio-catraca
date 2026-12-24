#!/bin/sh
# Relatório de avaliação é imutável: cada arquivo só pode aparecer no commit que o criou.
set -eu
falhas=0
for relatorio in $(git ls-files 'docs/features/*/reports/*.md'); do
  commits=$(git log --format=%h -- "$relatorio" | wc -l | tr -d ' ')
  if [ "$commits" -ne 1 ]; then
    echo "REPROVADO: $relatorio aparece em $commits commits (esperado: 1)" >&2
    falhas=1
  fi
  if ! git diff --quiet HEAD -- "$relatorio"; then
    echo "REPROVADO: $relatorio foi alterado e ainda não commitado" >&2
    falhas=1
  fi
done
[ "$falhas" -eq 0 ] || exit 1
echo "Histórico dos relatórios: nenhum foi alterado depois de criado."
